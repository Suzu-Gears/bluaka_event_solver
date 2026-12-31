/**
 * 端末への保存と「元に戻す」のテスト。
 * ストアは読み込んだときに保存データを読むので、偽の localStorage を置いて毎回 import し直す。
 * 同じ localStorage のまま 2 回 import すると、同じ端末のタブ 2 枚になる。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDoc, makeEvent, makeItem } from '../model/factory';
import { fullClock } from '../model/merge';
import { liveRuns } from '../model/derive';
import { AppDoc } from '../model/types';

const DOC_KEY = 'bluaka-solver/doc';
const BROKEN_KEY = 'bluaka-solver/doc.broken';

let storage: Map<string, string>;
/** DOC_KEY に書いた回数 */
let docWrites: number;
/** 書き込みを失敗させるキー */
let failing: Set<string>;
let tabs: { handlers: Map<string, (e: unknown) => void> }[];
let writer: number;

const settle = () => vi.advanceTimersByTime(200);

async function openTab() {
  const index = tabs.length;
  const handlers = new Map<string, (e: unknown) => void>();
  tabs.push({ handlers });
  const listen = { addEventListener: (type: string, fn: (e: unknown) => void) => handlers.set(type, fn) };
  vi.stubGlobal('window', listen);
  vi.stubGlobal('document', { ...listen, visibilityState: 'visible' });
  vi.resetModules();
  const store = await import('../store/store');
  const actions = await import('../store/actions');
  const io = await import('../store/io');
  /** このタブで操作し、保存が済むまで待つ */
  const act = (fn: () => void) => {
    writer = index;
    fn();
    settle();
  };
  const event = (name: string) =>
    Object.values(store.getState().doc.events).find((e) => e.meta.name === name)!;
  return { store, actions, io, act, event, handlers };
}

/** 保存されたことを、書いたタブ以外に伝える */
function notifyOthers(times = 1) {
  for (let i = 0; i < times; i++) {
    tabs.forEach((t, k) => k !== writer && t.handlers.get('storage')?.({ key: DOC_KEY }));
    settle();
  }
}

const savedDoc = () => JSON.parse(storage.get(DOC_KEY)!) as AppDoc;
const savedRuns = () => Object.values(savedDoc().events).flatMap((e) => liveRuns(e)).length;

/** アイテム 1 つとステージ 9 を入れたイベント */
function sampleEvent(name: string) {
  const ev = makeEvent(name);
  ev.items = [makeItem('A', { held: 100 })];
  ev.stages.find((s) => s.id === '9')!.base = { [ev.items[0].id]: 10 };
  ev.clock = fullClock(ev, Date.now() - 1000);
  return ev;
}

function seed(...names: string[]): AppDoc {
  const doc = makeDoc(names.map(sampleEvent));
  storage.set(DOC_KEY, JSON.stringify(doc));
  return doc;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  storage = new Map();
  docWrites = 0;
  failing = new Set();
  tabs = [];
  writer = 0;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failing.has(k)) throw new Error('QuotaExceededError');
      if (k === DOC_KEY) docWrites++;
      storage.set(k, v);
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('2 つのタブ', () => {
  it('古いタブで見るだけ・タブを切り替えるだけでは、文書を書かない', async () => {
    seed('夏');
    const one = await openTab();
    const two = await openTab();
    one.act(() => one.actions.recordRun('9', 7, '9を7周 記録'));
    expect(docWrites).toBe(1);
    // storage イベントが届かなくても消えない
    two.act(() => two.store.setTab('target'));
    two.act(() => two.store.showToast('知らせ'));
    expect(savedRuns()).toBe(1);
    expect(docWrites).toBe(1);
  });

  it('古いタブで編集しても、書く直前に混ぜるので両方残る', async () => {
    const id = Object.keys(seed('夏').events)[0];
    const one = await openTab();
    const two = await openTab();
    one.act(() => one.actions.recordRun('9', 7, '9を7周 記録'));
    two.act(() => two.actions.setBase('9', two.event('夏').items[0].id, 77));
    expect(savedRuns()).toBe(1);
    expect(Object.values(savedDoc().events[id].stages[8].base)).toEqual([77]);
  });

  it('storage イベントで表示が追いつき、書き合いは続かない', async () => {
    seed('夏');
    const one = await openTab();
    const two = await openTab();
    one.act(() => one.actions.recordRun('9', 7, '9を7周 記録'));
    notifyOthers();
    expect(liveRuns(two.event('夏'))).toHaveLength(1);
    expect(two.store.getState().toast?.message).toBe('ほかのタブから周回記録を1件取り込みました');
    notifyOthers(5);
    writer = 1;
    notifyOthers(5);
    expect(docWrites).toBe(1);
    expect(one.store.canUndo(one.store.getState())).toBe(true);
  });

  it('混ぜたら履歴を消し、「元に戻す」でほかのタブの記録を消さない', async () => {
    seed('夏');
    const one = await openTab();
    const two = await openTab();
    two.act(() => two.actions.updateMeta({ days: 10 }));
    one.act(() => one.actions.recordRun('9', 7, '9を7周 記録'));
    writer = 0;
    notifyOthers();
    expect(two.store.canUndo(two.store.getState())).toBe(false);
    two.act(() => two.store.undo());
    expect(savedRuns()).toBe(1);
    expect(Object.values(savedDoc().events)[0].meta.days).toBe(10);
  });

  it('空で開いた 2 つのタブの、自動で作ったイベントは並ばない', async () => {
    const one = await openTab();
    const two = await openTab();
    one.act(() => one.actions.addItem('A'));
    notifyOthers();
    two.act(() => two.actions.addItem('B'));
    const events = Object.values(savedDoc().events);
    expect(events).toHaveLength(1);
    expect(events[0].items.map((i) => i.name)).toEqual(['A', 'B']);
  });
});

describe('読めない保存データ', () => {
  it('壊れた JSON は 1 件だけ控えて知らせる', async () => {
    seed('夏');
    const raw = storage.get(DOC_KEY)!.slice(0, -20);
    storage.set(DOC_KEY, raw);
    const { store, actions, act } = await openTab();
    expect(store.getState().broken).toBe('all');
    expect(store.brokenData()).toBe(raw);
    act(() => store.setTab('target'));
    expect(storage.get(DOC_KEY)).toBe(raw);
    act(() => actions.addItem('A'));
    expect(Object.values(savedDoc().events)[0].items).toHaveLength(1);
    expect(store.brokenData()).toBe(raw);
    expect([...storage.keys()].filter((k) => k.includes('broken'))).toEqual([BROKEN_KEY]);
  });

  it('一部のイベントだけ壊れていれば、残りを開いて元のデータを控える', async () => {
    const doc = seed('夏', '冬');
    const bad = Object.values(doc.events).find((e) => e.meta.name === '冬')!;
    const raw = JSON.stringify({ ...doc, events: { ...doc.events, [bad.id]: { id: bad.id } } });
    storage.set(DOC_KEY, raw);
    const { store, event } = await openTab();
    expect(event('夏').items).toHaveLength(1);
    expect(store.getState().broken).toBe('some');
    expect(storage.get(BROKEN_KEY)).toBe(raw);
  });

  it('控えを書けない間は、元のデータを上書きしない', async () => {
    storage.set(DOC_KEY, '{壊れた');
    failing.add(BROKEN_KEY);
    const { store, actions, act } = await openTab();
    act(() => actions.addItem('A'));
    expect(storage.get(DOC_KEY)).toBe('{壊れた');
    expect(store.getState().saveError).toBe('failed');
    failing.clear();
    act(() => store.setTab('target'));
    expect(storage.get(BROKEN_KEY)).toBe('{壊れた');
    expect(Object.values(savedDoc().events)[0].items).toHaveLength(1);
    expect(store.getState().saveError).toBeNull();
  });

  it('新しい形式のデータには書かず、控えも作らない', async () => {
    const raw = JSON.stringify({ ...seed('夏'), schema: 13 });
    storage.set(DOC_KEY, raw);
    const { store, actions, act, handlers } = await openTab();
    expect(store.getState().saveError).toBe('newer');
    act(() => actions.addItem('A'));
    handlers.get('pagehide')!({});
    expect(storage.get(DOC_KEY)).toBe(raw);
    expect(storage.has(BROKEN_KEY)).toBe(false);
  });

  it('開いている間にほかのタブが新しい形式で書いたときも、上書きしない', async () => {
    seed('夏');
    const { store, actions, act } = await openTab();
    const raw = JSON.stringify({ schema: 13, events: {} });
    storage.set(DOC_KEY, raw);
    act(() => actions.addItem('B'));
    expect(storage.get(DOC_KEY)).toBe(raw);
    expect(store.getState().saveError).toBe('newer');
  });
});

describe('保存の失敗', () => {
  it('失敗を操作で消えない形で持ち、次に書けたら消す', async () => {
    seed('夏');
    const { store, actions, act } = await openTab();
    failing.add(DOC_KEY);
    act(() => actions.recordRun('9', 7, '9を7周 記録'));
    act(() => store.clearToast());
    expect(store.getState().saveError).toBe('failed');
    expect(savedRuns()).toBe(0);
    failing.clear();
    act(() => store.setTab('target'));
    expect(store.getState().saveError).toBeNull();
    expect(savedRuns()).toBe(1);
  });
});

describe('元に戻す', () => {
  it('トーストを出さない変更をしたら、前の操作の「元に戻す」を消す', async () => {
    seed('夏');
    const { store, actions, act, event } = await openTab();
    act(() => actions.recordRun('9', 7, '9を7周 記録'));
    expect(store.getState().toast?.undo).toBe(true);
    act(() => actions.setBase('9', event('夏').items[0].id, 77));
    expect(store.getState().toast).toBeNull();
  });

  it('「元に戻す」の無い知らせと、履歴に入らない片付けでは消さない', async () => {
    seed('夏');
    const { store, actions, act, event } = await openTab();
    act(() => store.showToast('取り込みました'));
    act(() => actions.updateMeta({ days: 10 }));
    expect(store.getState().toast?.message).toBe('取り込みました');
    act(() => actions.recordRun('9', 7, '9を7周 記録'));
    act(() => store.commit(null, (d) => void (d.events[event('夏').id].items[0].target = 5)));
    expect(store.getState().toast?.message).toBe('9を7周 記録');
  });

  it('別のイベントの変更は、そのイベントに切り替えてから戻す', async () => {
    seed('夏', '冬');
    const { store, actions, act, event } = await openTab();
    act(() => actions.switchEvent(event('夏').id));
    act(() => actions.setCurrentHeld(event('夏').items[0].id, 999));
    expect(store.undoLabel(store.getState())).toBe('所持数を変更');
    act(() => actions.switchEvent(event('冬').id));
    expect(store.undoLabel(store.getState())).toBe('「夏」の所持数を変更');
    act(() => store.undo());
    expect(store.activeEvent()!.meta.name).toBe('夏');
    expect(store.activeEvent()!.items[0].held).toBe(100);
    expect(store.getState().toast?.message).toBe('元に戻しました: 「夏」の所持数を変更');
  });

  it('削除したイベントを戻すと、そのイベントを表示する', async () => {
    seed('夏');
    const { store, actions, act, event } = await openTab();
    act(() => actions.deleteEvent(event('夏').id, '夏'));
    expect(store.activeEvent()!.meta.name).toBe('新しいイベント');
    act(() => store.undo());
    expect(store.activeEvent()!.meta.name).toBe('夏');
    expect(store.getState().toast?.message).toBe('元に戻しました: イベント「夏」を削除');
  });

  it('イベントの作成を戻しても、消したイベントには切り替えない', async () => {
    seed('夏');
    const { store, actions, act } = await openTab();
    act(() => actions.createEvent('冬'));
    act(() => store.undo());
    expect(store.activeEvent()!.meta.name).toBe('夏');
  });

  it('イベントの作成を戻すと、作る前に見ていたイベントに戻る', async () => {
    seed('夏', '冬');
    const { store, actions, act, event } = await openTab();
    // 並びの先頭でない方から作る (先頭だと、行き先が無いときの切り替えと見分けられない)
    const first = store.activeEvent()!.meta.name;
    const other = first === '夏' ? '冬' : '夏';
    act(() => actions.switchEvent(event(other).id));
    act(() => actions.createEvent('秋'));
    act(() => store.undo());
    expect(store.activeEvent()!.meta.name).toBe(other);
    // 作った後に自分で切り替えていたら、そのまま
    act(() => actions.createEvent('春'));
    act(() => actions.switchEvent(event(first).id));
    act(() => store.undo());
    expect(store.activeEvent()!.meta.name).toBe(first);
  });

  it('消した記録を戻せて、保存し直しても残る', async () => {
    seed('夏');
    const { store, actions, act, event } = await openTab();
    act(() => actions.recordRun('9', 7, '9を7周 記録'));
    act(() => actions.deleteRun(liveRuns(event('夏'))[0].id));
    expect(savedRuns()).toBe(0);
    act(() => store.undo());
    expect(savedRuns()).toBe(1);
    act(() => store.undo());
    expect(savedRuns()).toBe(0);
  });

  it('続けて打った値は 1 回で戻る', async () => {
    seed('夏');
    const { store, actions, act, event } = await openTab();
    const item = event('夏').items[0].id;
    act(() => actions.setBase('9', item, 2));
    act(() => actions.setBase('9', item, 25));
    act(() => store.undo());
    expect(event('夏').stages[8].base[item]).toBe(10);
  });
});

describe('構成の書き出し', () => {
  it('所持数・増加分・記録・計画を入れない', async () => {
    seed('夏');
    const { store, actions, io, act, event } = await openTab();
    const item = event('夏').items[0].id;
    act(() => actions.setBonus('9', item, 5));
    act(() => actions.recordRun('9', 7, '9を7周 記録'));
    act(() => void io.importEvent(io.exportEvent(event('夏'))));
    const got = store.activeEvent()!;
    expect(got.id).not.toBe(event('夏').id);
    expect(got.items[0]).toMatchObject({ name: 'A', held: 0 });
    expect(got.stages[8]).toMatchObject({ base: { [got.items[0].id]: 10 }, bonus: {} });
    expect(got.runs).toEqual({});
    expect(got.plan).toBeNull();
  });

  it('目標・交換する景品・編成・優先条件は、人によって違うので渡さない', async () => {
    const doc = seed('夏');
    const src = Object.values(doc.events)[0];
    const [item] = src.items;
    item.target = 500;
    item.shop = [{ id: 's1', name: '石', price: 10, stock: 5, all: true, count: 3 }];
    src.formations = [{ id: 'f1', name: '自分の編成', bonus: { [item.id]: 80 } }];
    src.meta.prefer = { kind: 'item', id: item.id };
    storage.set(DOC_KEY, JSON.stringify(doc));
    const { store, io, act, event } = await openTab();
    const old = JSON.stringify({ kind: 'bluaka-event-solver/event', event: event('夏') });
    const text = io.exportEvent(event('夏'));
    expect(text).not.toContain('自分の編成');
    for (const data of [text, old]) {
      act(() => void io.importEvent(data));
      const got = store.activeEvent()!;
      expect(got.items[0]).toMatchObject({ target: 0, shop: [{ name: '石', price: 10, stock: 5, all: false, count: 0 }] });
      expect(got.formations.map((f) => [f.name, f.bonus])).toEqual(
        got.items.filter((it) => it.bonus).map((it) => [`${it.name}編成`, {}]),
      );
      expect(got.meta.prefer).toBeNull();
    }
    // 元のイベントは変わらない
    expect(event('夏').items[0].target).toBe(500);
  });

  it('以前の版で書き出したデータも、所持数と増加分を空にして読み込む', async () => {
    seed('夏');
    const { store, actions, io, act, event } = await openTab();
    act(() => actions.setBonus('9', event('夏').items[0].id, 5));
    // 以前の版は、イベントをそのまま書き出していた
    const old = JSON.stringify({ kind: 'bluaka-event-solver/event', event: event('夏') });
    act(() => void io.importEvent(old));
    const got = store.activeEvent()!;
    expect(got.id).not.toBe(event('夏').id);
    expect(got.items[0]).toMatchObject({ name: 'A', held: 0 });
    expect(got.stages[8]).toMatchObject({ base: { [got.items[0].id]: 10 }, bonus: {} });
  });
});
