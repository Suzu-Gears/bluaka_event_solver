import { describe, expect, it } from 'vitest';
import { makeDoc, makeEvent, makeStage } from '../model/factory';
import {
  findStage,
  gameDayJst,
  pickEvent,
  recordFromShortcut,
  stageMenu,
  stagePrompts,
} from '../model/shortcut';
import { EventDoc } from '../model/types';

/** 日本時間の日時 → タイムスタンプ */
const jst = (y: number, mo: number, d: number, h: number, mi = 0) =>
  Date.UTC(y, mo - 1, d, h - 9, mi);

function eventWithPlan(name: string, start: string): EventDoc {
  const ev = makeEvent(name);
  ev.meta.start = start;
  ev.meta.days = 14;
  ev.stages = [makeStage('9'), makeStage('12')];
  ev.plan = {
    solvedAt: jst(2026, 9, 24, 12),
    runs: { [ev.stages[0].id]: 61, [ev.stages[1].id]: 686 },
    done: {},
    totalAP: (61 + 686) * 20,
    inputKey: 'k',
  };
  return ev;
}

describe('shortcut', () => {
  it('counts the game day in Japan time, switching at 4 AM', () => {
    expect(gameDayJst(jst(2026, 9, 26, 3, 59))).toBe('2026-09-25');
    expect(gameDayJst(jst(2026, 9, 26, 4, 0))).toBe('2026-09-26');
  });

  it('picks the event running today, else the newest one', () => {
    const old = eventWithPlan('前のイベント', '2026-09-01');
    const now = eventWithPlan('今のイベント', '2026-09-24');
    old.meta.createdAt = 2;
    now.meta.createdAt = 1;
    const doc = makeDoc([old, now]);
    expect(pickEvent(doc, jst(2026, 9, 27, 12))?.meta.name).toBe('今のイベント');
    // どちらの期間でもなければ、最後に作ったもの
    expect(pickEvent(doc, jst(2026, 12, 1, 12))?.meta.name).toBe('前のイベント');
  });

  it('lists stages with the remaining runs and finds them back', () => {
    const ev = eventWithPlan('今のイベント', '2026-09-24');
    ev.runs = { a: { id: 'a', at: jst(2026, 9, 25, 12), stageId: ev.stages[0].id, count: 61, drops: {}, t: 1 } };
    const now = jst(2026, 9, 27, 12);
    const menu = stageMenu(ev, now);
    // 以前のショートカットと同じ「9<タブ>:<タブ>残り0回」
    expect(menu).toEqual(['9\t:\t残り0回', '12\t:\t残り686回']);
    expect(findStage(ev, menu[0])).toBe(0);
    expect(findStage(ev, menu[1])).toBe(1);
    expect(findStage(ev, '12')).toBe(1);
    expect(findStage(ev, '99')).toBe(-1);
    // 周回数を入れるときの説明 (選んだ行をキーにして取り出す)。1 行目は記録先のイベント
    expect(stagePrompts(ev, now)[menu[1]]).toBe('イベント：今のイベント\nステージ：12\n進捗：0 / 686\n残り周回数：686回');
    expect(stagePrompts(ev, now)[menu[0]]).toBe('イベント：今のイベント\nステージ：9\n進捗：61 / 61\n残り周回数：0回');
    // 期間外なら書き添える
    expect(stagePrompts(ev, jst(2026, 10, 9, 12))[menu[1]].split('\n')[0]).toBe(
      'イベント：今のイベント (開催期間外：9/24〜10/7)',
    );
  });

  it('leaves hidden stages out of the menu', () => {
    const ev = eventWithPlan('今のイベント', '2026-09-24');
    ev.stages[0].off = true;
    expect(stageMenu(ev, jst(2026, 9, 27, 12))).toEqual(['12\t:\t残り686回']);
    expect(findStage(ev, '9')).toBe(-1);
  });

  it('records a run and reports the progress', () => {
    const ev = eventWithPlan('今のイベント', '2026-09-24');
    ev.runs = { a: { id: 'a', at: jst(2026, 9, 25, 12), stageId: ev.stages[1].id, count: 30, drops: {}, t: 500 } };
    const doc = makeDoc([ev]);
    const now = jst(2026, 9, 27, 12);

    const result = recordFromShortcut(doc, '12\t:\t残り656回', 20, now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const runs = Object.values(result.doc.events[ev.id].runs);
    expect(runs).toHaveLength(2);
    const added = runs.find((r) => r.id !== 'a')!;
    expect(added).toMatchObject({ stageId: ev.stages[1].id, count: 20, at: now });
    expect(added.t).toBeGreaterThan(Math.max(500, now) - 1);
    expect(result.text).toBe(
      ['「今のイベント」のステージ12を20周記録しました', '12: 50 / 686周 (残り636周)', '全体: 残り697周・13,940AP'].join(
        '\n',
      ),
    );
    // 元の文書は変えない
    expect(Object.keys(doc.events[ev.id].runs)).toEqual(['a']);
  });

  it('warns when recording more runs than remain', () => {
    const ev = eventWithPlan('今のイベント', '2026-09-24');
    ev.runs = { a: { id: 'a', at: jst(2026, 9, 25, 12), stageId: ev.stages[0].id, count: 50, drops: {}, t: 1 } };
    const doc = makeDoc([ev]);
    const now = jst(2026, 9, 27, 12);

    // 9 は残り 11 周。ちょうどなら警告しない
    const exact = recordFromShortcut(doc, '9', 11, now);
    expect(exact.ok && exact.warning).toBeUndefined();

    const over = recordFromShortcut(doc, '9', 30, now);
    expect(over.ok).toBe(true);
    if (!over.ok) return;
    expect(over.warning).toBe(
      'ステージ9は残り11周でしたが30周記録しました (19周超過)。修正はアプリの周回タブ →「日別の記録」から行えます',
    );
    expect(over.text.startsWith(over.warning!)).toBe(true);
    // 記録はする
    expect(Object.keys(over.doc.events[ev.id].runs)).toHaveLength(2);
  });

  it('warns when recording into an event outside its period', () => {
    const doc = makeDoc([eventWithPlan('今のイベント', '2026-09-24')]);
    const inside = recordFromShortcut(doc, '12', 1, jst(2026, 10, 7, 12));
    expect(inside.ok && inside.warning).toBeUndefined();
    const outside = recordFromShortcut(doc, '12', 1, jst(2026, 10, 8, 12));
    expect(outside.ok && outside.warning).toBe(
      '「今のイベント」は開催期間外 (9/24〜10/7) です。記録先が違う場合は、アプリでイベントの期間を確認してください',
    );
  });

  it('rejects bad counts and unknown stages', () => {
    const doc = makeDoc([eventWithPlan('今のイベント', '2026-09-24')]);
    const now = jst(2026, 9, 27, 12);
    expect(recordFromShortcut(doc, '12', 0, now)).toMatchObject({ ok: false, status: 400 });
    expect(recordFromShortcut(doc, '12', 1.5, now)).toMatchObject({ ok: false, status: 400 });
    expect(recordFromShortcut(doc, '99', 1, now)).toMatchObject({ ok: false, status: 404 });
  });
});
