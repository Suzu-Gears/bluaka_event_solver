/**
 * 同期のマージのテスト。
 * 2 台の端末がそれぞれオフラインで編集してから同期する場面を再現する。
 */
import { describe, it, expect } from 'vitest';
import { produce, Draft } from 'immer';
import { AppDoc, EventDoc } from '../model/types';
import { makeDoc, makeEvent, makeItem } from '../model/factory';
import { mergeDocs, sameDoc, stampEvent } from '../model/merge';
import { normalizeDoc } from '../model/normalize';
import { tick } from '../model/ids';

/** ストアの commit と同じく、変更してから時刻を刻む */
function edit(doc: AppDoc, id: string, recipe: (ev: Draft<EventDoc>) => void): AppDoc {
  const after = produce(doc, (d) => recipe(d.events[id]));
  return produce(after, (d) => {
    stampEvent(doc.events[id], after.events[id], d.events[id] as EventDoc, tick);
  });
}

/** 同期サーバーを通したときと同じく JSON を経由させる */
function roundTrip(doc: AppDoc): AppDoc {
  return normalizeDoc(JSON.parse(JSON.stringify(doc)));
}

function setup() {
  const ev = makeEvent('テスト');
  const a = makeItem('A', { held: 10 });
  const b = makeItem('B', { held: 20 });
  const base = makeDoc([ev]);
  const doc = edit(base, ev.id, (e) => {
    e.items.push(a, b);
    e.stages[0].base = { [a.id]: 3 };
    e.stages[1].base = { [b.id]: 4 };
  });
  const [s1, s2] = doc.events[ev.id].stages;
  return { doc: roundTrip(doc), id: ev.id, a, b, s1, s2 };
}

describe('mergeDocs', () => {
  it('is idempotent and order independent', () => {
    const { doc, id, a } = setup();
    const x = edit(doc, id, (e) => {
      e.items[0].held = 99;
    });
    const y = edit(doc, id, (e) => {
      e.meta.name = '別名';
    });
    const xy = mergeDocs(x, y);
    const yx = mergeDocs(y, x);
    expect(sameDoc(xy, yx)).toBe(true);
    expect(sameDoc(mergeDocs(xy, xy), xy)).toBe(true);
    expect(xy.events[id].items.find((i) => i.id === a.id)!.held).toBe(99);
    expect(xy.events[id].meta.name).toBe('別名');
  });

  it('keeps edits to different fields of the same item from both devices', () => {
    const { doc, id, a } = setup();
    // 端末 X はオフラインで所持数を変え、端末 Y は目標を変えた
    const x = edit(doc, id, (e) => {
      e.items[0].held = 111;
    });
    const y = edit(doc, id, (e) => {
      e.items[0].target = 5000;
    });
    const merged = mergeDocs(roundTrip(x), roundTrip(y));
    const item = merged.events[id].items.find((i) => i.id === a.id)!;
    expect(item.held).toBe(111);
    expect(item.target).toBe(5000);
  });

  it('lets the later edit win on the same field', () => {
    const { doc, id } = setup();
    const x = edit(doc, id, (e) => {
      e.items[0].held = 1;
    });
    const y = edit(doc, id, (e) => {
      e.items[0].held = 2; // こちらが後
    });
    expect(mergeDocs(x, y).events[id].items[0].held).toBe(2);
    expect(mergeDocs(y, x).events[id].items[0].held).toBe(2);
  });

  it('adds run records from both devices (offline recording)', () => {
    const { doc, id, s1, s2 } = setup();
    const x = edit(doc, id, (e) => {
      e.runs.r1 = { id: 'r1', at: 1, stageId: s1.id, count: 10, drops: {}, t: 0 };
    });
    const y = edit(doc, id, (e) => {
      e.runs.r2 = { id: 'r2', at: 2, stageId: s2.id, count: 5, drops: {}, t: 0 };
    });
    const merged = mergeDocs(roundTrip(x), roundTrip(y));
    expect(Object.keys(merged.events[id].runs).sort()).toEqual(['r1', 'r2']);
  });

  it('keeps a deleted run deleted after merging with an old copy', () => {
    const { doc, id, s1 } = setup();
    const withRun = edit(doc, id, (e) => {
      e.runs.r1 = { id: 'r1', at: 1, stageId: s1.id, count: 10, drops: {}, t: 0 };
    });
    const deleted = edit(withRun, id, (e) => {
      e.runs.r1.del = true;
    });
    // 削除を知らない端末の古いコピーとマージしても復活しない
    expect(mergeDocs(withRun, deleted).events[id].runs.r1.del).toBe(true);
    expect(mergeDocs(deleted, withRun).events[id].runs.r1.del).toBe(true);
  });

  it('keeps a run deleted even if another device edited it later', () => {
    const { doc, id, s1 } = setup();
    const withRun = edit(doc, id, (e) => {
      e.runs.r1 = { id: 'r1', at: 1, stageId: s1.id, count: 10, drops: {}, t: 0 };
    });
    const deleted = edit(withRun, id, (e) => {
      e.runs.r1.del = true;
    });
    // 削除の後に、削除を知らない端末で周回数を直した
    const edited = edit(withRun, id, (e) => {
      e.runs.r1.count = 12;
    });
    expect(edited.events[id].runs.r1.t).toBeGreaterThan(deleted.events[id].runs.r1.t);
    expect(mergeDocs(deleted, edited).events[id].runs.r1.del).toBe(true);
    expect(mergeDocs(edited, deleted).events[id].runs.r1.del).toBe(true);
  });

  it('keeps items added on both devices and follows the newer order', () => {
    const { doc, id } = setup();
    const c = makeItem('C');
    const d = makeItem('D');
    const x = edit(doc, id, (e) => {
      e.items.push(c);
    });
    const y = edit(doc, id, (e) => {
      e.items.push(d);
    });
    const names = mergeDocs(x, y).events[id].items.map((i) => i.name);
    expect(names.slice(0, 2)).toEqual(['A', 'B']);
    expect(names.slice(2).sort()).toEqual(['C', 'D']);
  });

  it('removes an item deleted on one device unless it was edited later', () => {
    const { doc, id, b } = setup();
    const removed = edit(doc, id, (e) => {
      e.items = e.items.filter((i) => i.id !== b.id);
    });
    // 古いコピーとマージしても削除は残る
    expect(mergeDocs(doc, removed).events[id].items.map((i) => i.name)).toEqual(['A']);

    // 削除より後に別の端末で編集されていれば、その編集が残る
    const editedLater = edit(doc, id, (e) => {
      e.items[1].held = 30;
    });
    const merged = mergeDocs(removed, editedLater);
    expect(merged.events[id].items.map((i) => i.name)).toEqual(['A', 'B']);
  });

  it('passes on showing a hidden stage again', () => {
    const { doc, id } = setup();
    // 端末 A で隠し、その後で端末 B (A の内容を受け取った後) で表示に戻す
    const hidden = edit(doc, id, (e) => {
      e.stages[0].off = true;
    });
    const shown = edit(roundTrip(hidden), id, (e) => {
      e.stages[0].off = false;
    });
    expect(mergeDocs(hidden, shown).events[id].stages[0].off).toBe(false);
    expect(mergeDocs(shown, hidden).events[id].stages[0].off).toBe(false);
    // サーバーを通しても false が残る
    expect(roundTrip(shown).events[id].stages[0].off).toBe(false);
  });

  it('restores an item when a deletion is undone', () => {
    const { doc, id, b } = setup();
    const removed = edit(doc, id, (e) => {
      e.items = e.items.filter((i) => i.id !== b.id);
    });
    // 元に戻す = 同じ ID のアイテムを戻す (全項目に新しい時刻が刻まれる)
    const restored = edit(removed, id, (e) => {
      e.items.push(doc.events[id].items[1] as Draft<EventDoc>['items'][number]);
    });
    const merged = mergeDocs(removed, restored);
    expect(merged.events[id].items.map((i) => i.name)).toEqual(['A', 'B']);
  });

  it('keeps events that exist on only one side', () => {
    const { doc } = setup();
    const other = makeDoc([makeEvent('別のイベント')]);
    const merged = mergeDocs(doc, other);
    expect(Object.keys(merged.events)).toHaveLength(2);
  });

  it('survives a JSON round trip through the server', () => {
    const { doc, id } = setup();
    const x = edit(doc, id, (e) => {
      e.stages[0].bonus = { [e.items[0].id]: 2 };
      e.plan = { solvedAt: 5, runs: { [e.stages[0].id]: 3 }, done: {}, totalAP: 60, inputKey: 'k' };
    });
    expect(sameDoc(roundTrip(x), x)).toBe(true);
    expect(sameDoc(mergeDocs(x, roundTrip(x)), x)).toBe(true);
  });
});
