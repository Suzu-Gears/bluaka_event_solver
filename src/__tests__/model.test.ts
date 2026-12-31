import { describe, it, expect } from 'vitest';
import {
  bestIncrease,
  bonusIncrease,
  clearGains,
  clearOutcome,
  runDrops,
  effectiveDrop,
  formationFloor,
  minBonusPercentFor,
  applyClear,
  snapToBonusOption,
  stageBonusState,
} from '../model/bonus';
import { BONUS_OPTIONS, MAX_BONUS_PERCENT } from '../model/types';
import { STAGE_IDS } from '../model/stages';
import { exchangeCount, parseShopTable, shopTotal, subtotal } from '../model/shop';
import { makeEvent, makeFormation, makeItem, makeStage } from '../model/factory';
import {
  dailySummary,
  effectivePrefer,
  effectiveTarget,
  estimatedHeld,
  liveRuns,
  planProgress,
  runGains,
  solverInputKey,
} from '../model/derive';
import { daysBetween, eventDays, gameDay, gameDayStart } from '../model/time';
import { solveEvent } from '../model/solve';
import { normalizeDoc, normalizeEvent } from '../model/normalize';
import { shortNames } from '../ui/format';
import { parseStageTable } from '../model/stageTable';

// ── ボーナス ─────────────────────────────────────────────────────────────

describe('effectiveDrop / bonusIncrease', () => {
  it('rounds up fractional results', () => {
    expect(effectiveDrop(3, 20)).toBe(4); // 3.6
    expect(effectiveDrop(36, 90)).toBe(69); // 68.4
    expect(bonusIncrease(36, 90)).toBe(33);
    expect(bonusIncrease(36, 15)).toBe(6); // 5.4
  });

  it('keeps exact results unchanged (no floating point error)', () => {
    expect(effectiveDrop(10, 30)).toBe(13);
    expect(effectiveDrop(20, 5)).toBe(21);
    expect(effectiveDrop(100, 100)).toBe(200);
  });

  it('returns 0 for no drop', () => {
    expect(effectiveDrop(0, 50)).toBe(0);
    expect(bonusIncrease(0, 50)).toBe(0);
  });
});

describe('BONUS_OPTIONS', () => {
  it('is 0 and 10..130 in 5% steps (5% is impossible)', () => {
    expect(BONUS_OPTIONS[0]).toBe(0);
    expect(BONUS_OPTIONS).not.toContain(5);
    expect(BONUS_OPTIONS).toContain(10);
    expect(BONUS_OPTIONS[BONUS_OPTIONS.length - 1]).toBe(MAX_BONUS_PERCENT);
    expect(BONUS_OPTIONS).toHaveLength(26);
  });

  it('snaps to the nearest option', () => {
    expect(snapToBonusOption(7)).toBe(10);
    expect(snapToBonusOption(999)).toBe(130);
  });
});

describe('minBonusPercentFor / formationFloor', () => {
  it('finds the lowest bonus that gives the same increase', () => {
    // 36 × 0.9 = 32.4 → 33。85% だと 30.6 → 31 なので 90% が必要
    expect(minBonusPercentFor(36, 33)).toBe(90);
    // 4 × 1.2 = 4.8 → 5。4 × 1.05 = 4.2 → 5 なので 105% で足りる
    expect(minBonusPercentFor(4, 5)).toBe(105);
    expect(minBonusPercentFor(0, 3)).toBeNull();
  });

  it('takes the strictest stage for a formation', () => {
    const item = makeItem('A');
    const s1 = makeStage('1', { base: { [item.id]: 4 } });
    const s2 = makeStage('2', { base: { [item.id]: 36 } });
    const f = makeFormation('f', { bonus: { [item.id]: 120 } });
    // s1: 4 → +5 (105% で足りる) / s2: 36 × 1.2 = 43.2 → +44 (120% 必要)
    expect(formationFloor(f, item.id, [s1])).toBe(105);
    expect(formationFloor(f, item.id, [s1, s2])).toBe(120);
  });
});

describe('clearing a stage with a formation', () => {
  const a = makeItem('A');
  const b = makeItem('B');
  const enemy = makeItem('敵', { bonus: false });
  const items = [a, b, enemy];
  const stage = makeStage('12', {
    base: { [a.id]: 36, [b.id]: 10, [enemy.id]: 5 },
    bonus: { [b.id]: 3 },
  });
  const fa = makeFormation('A編成', { bonus: { [a.id]: 90, [b.id]: 10, [enemy.id]: 50 } });
  const fb = makeFormation('B編成', { bonus: { [b.id]: 60 } });

  it('only overwrites when the new value is larger', () => {
    const next = applyClear(stage, fa, items);
    expect(next[a.id]).toBe(33);
    expect(next[b.id]).toBe(3); // 10% → +1 は今の +3 より小さいので残らない
    expect(next[enemy.id]).toBeUndefined(); // ボーナス対象外
  });

  it('tells whether a clear brings the items it raises to their maximum', () => {
    // A は A編成 (+33)、B は B編成 (+6) が最大。どちらも、上がるアイテムは最大になる
    expect(clearOutcome(stage, fa, [fa, fb], items)).toBe('max');
    expect(clearOutcome(stage, fb, [fa, fb], items)).toBe('max');
    // A を 40% で上げても +15 で、A編成の +33 には届かない
    const weak = makeFormation('控え', { bonus: { [a.id]: 40 } });
    expect(clearOutcome(stage, weak, [fa, fb, weak], items)).toBe('up');
    // A編成でクリアした後は、A編成でも控えでも上がらない
    const afterA = { ...stage, bonus: applyClear(stage, fa, items) };
    expect(clearOutcome(afterA, fa, [fa, fb, weak], items)).toBe('none');
    expect(clearOutcome(afterA, weak, [fa, fb, weak], items)).toBe('none');
    expect(clearOutcome(afterA, fb, [fa, fb, weak], items)).toBe('max');
  });

  it('returns the same object when nothing changes', () => {
    const maxed = { ...stage, bonus: { [a.id]: 33, [b.id]: 6 } };
    expect(applyClear(maxed, fa, items)).toBe(maxed.bonus);
    expect(clearGains(maxed, fb, items)).toEqual([]);
  });

  it('reports gains and the maxed state', () => {
    expect(clearGains(stage, fb, items)).toEqual([{ itemId: b.id, from: 3, to: 6 }]);
    expect(bestIncrease(stage, [fa, fb], b.id)).toBe(6);
    expect(stageBonusState(stage, [fa, fb], items)).toBe('todo');
    const maxed = { ...stage, bonus: { [a.id]: 33, [b.id]: 6 } };
    expect(stageBonusState(maxed, [fa, fb], items)).toBe('maxed');
    // 編成のボーナス値が未入力なら「最大」とは言わない
    expect(stageBonusState(stage, [makeFormation('空')], items)).toBe('none');
  });
});

// ── 交換所 ───────────────────────────────────────────────────────────────

describe('shop', () => {
  it('computes counts and totals', () => {
    const all = { id: '1', name: 'x', price: 200, stock: 10, all: true, count: 0 };
    const some = { id: '2', name: 'y', price: 30, stock: 18, all: false, count: 5 };
    const over = { id: '3', name: 'z', price: 1, stock: 3, all: false, count: 9 };
    expect(exchangeCount(all)).toBe(10);
    expect(subtotal(some)).toBe(150);
    expect(exchangeCount(over)).toBe(3); // 在庫を超えない
    expect(shopTotal([all, some, over])).toBe(2000 + 150 + 3);
  });

  it('parses a pasted table with headers, commas and optional counts', () => {
    const { entries, skipped } = parseShopTable(
      'アイテム名\t単価\t在庫\n百科事典\t200\t10\t10\n初級レポートx5\t1\t90\n機械工学作業台\t2,000\t1\t1',
    );
    expect(skipped).toBe(1);
    // 4 列目 (表によっては合計など) は読まず、すべて未選択で取り込む
    expect(entries.map((e) => [e.name, e.price, e.stock, exchangeCount(e)])).toEqual([
      ['百科事典', 200, 10, 0],
      ['初級レポートx5', 1, 90, 0],
      ['機械工学作業台', 2000, 1, 0],
    ]);
    expect(entries.every((e) => !e.all)).toBe(true);
  });

  it('uses the shop total as the target when a list exists', () => {
    const item = makeItem('銅', { target: 999 });
    expect(effectiveTarget(item)).toBe(999);
    item.shop = [{ id: 'e', name: 'x', price: 300, stock: 1, all: true, count: 0 }];
    expect(effectiveTarget(item)).toBe(300);
  });
});

describe('parseStageTable', () => {
  it('reads item names from the header row', () => {
    const { rows, itemNames } = parseStageTable(
      'ステージ\tAP\t銅\tチタン\n9\t20\t36\t0\n10\t20\t\t36',
    );
    expect(itemNames).toEqual(['銅', 'チタン']);
    expect(rows).toEqual([
      { name: '9', drops: [36, 0] },
      { name: '10', drops: [0, 36] },
    ]);
  });
});

describe('shortNames', () => {
  it('uses the item name as is', () => {
    const items = ['イベントPt', 'チタンの欠片'].map((n) => makeItem(n));
    expect(shortNames(items)).toEqual(['イベントPt', 'チタンの欠片']);
  });

  it('uses the short name set on the item', () => {
    const items = [makeItem('チタンの欠片'), makeItem('イベントPt')];
    items[0].short = 'チタン';
    items[1].short = '  ';
    expect(shortNames(items)).toEqual(['チタン', 'イベントPt']);
  });
});

// ── 時刻・日付 ───────────────────────────────────────────────────────────

describe('game day', () => {
  it('switches at 4 AM', () => {
    expect(gameDay(new Date(2026, 8, 25, 3, 59).getTime())).toBe('2026-09-24');
    expect(gameDay(new Date(2026, 8, 25, 4, 0).getTime())).toBe('2026-09-25');
    expect(gameDayStart('2026-09-25')).toBe(new Date(2026, 8, 25, 4, 0).getTime());
  });

  it('lists event days across month boundaries', () => {
    const days = eventDays('2026-09-24', 14);
    expect(days[0]).toBe('2026-09-24');
    expect(days[13]).toBe('2026-10-07');
    expect(daysBetween('2026-09-24', '2026-10-07')).toBe(14);
    expect(daysBetween('2026-09-24', '2026-09-24')).toBe(1);
  });
});

// ── 実際のイベント (シート版と同じ結果になるか) ──────────────────────────

/** 2026/9/24〜のイベント。シート版で 9: 61 / 10: 61 / 12: 686 周、16,160 AP */
function sampleEvent() {
  const ev = makeEvent('テスト');
  ev.meta.start = '2026-09-24';
  ev.meta.days = 14;
  const pt = makeItem('イベントPT', { held: 2724, target: 50000 });
  const cu = makeItem('銅の欠片', { held: 2134, target: 6300 });
  const ti = makeItem('チタンの欠片', { held: 2134, target: 6300 });
  const gl = makeItem('ガラスの欠片', { held: 2724, target: 2200 });
  ev.items = [pt, cu, ti, gl];
  const drop = (id: string) => ({ base: { [id]: 36 }, bonus: { [id]: 33 } });
  ev.stages = [
    makeStage('9', drop(cu.id)),
    makeStage('10', drop(ti.id)),
    makeStage('11', drop(gl.id)),
    makeStage('12', drop(pt.id)),
  ];
  ev.meta.prefer = { kind: 'item', id: ti.id };
  return { ev, pt, cu, ti, gl };
}

describe('solveEvent', () => {
  it('matches the spreadsheet version', async () => {
    const { ev } = sampleEvent();
    const out = await solveEvent(ev, 1000);
    expect(out.ok).toBe(true);
    const runs = ev.stages.map((s) => out.plan!.runs[s.id] ?? 0);
    expect(runs).toEqual([61, 61, 0, 686]);
    expect(out.plan!.totalAP).toBe(16160);
    expect(out.items!.map((i) => i.final)).toEqual([50058, 6343, 6343, 2724]);
  });

  it('leaves hidden stages out of the plan', async () => {
    const { ev } = sampleEvent();
    const key = solverInputKey(ev);
    // 11 (計画では 0 周) を隠しても結果は同じ。入力の指紋は変わる (計算し直しの印が付く)
    ev.stages[2].off = true;
    expect(solverInputKey(ev)).not.toBe(key);
    const out = await solveEvent(ev, 1000);
    expect(out.plan!.totalAP).toBe(16160);
    expect(Object.keys(out.plan!.runs)).not.toContain(ev.stages[2].id);
    // 12 (イベントPT が落ちる唯一のステージ) を隠すと計算できない
    ev.stages[3].off = true;
    const bad = await solveEvent(ev, 1000);
    expect(bad.ok).toBe(false);
  });

  it('reports a missing drop source', async () => {
    const { ev } = sampleEvent();
    ev.stages = ev.stages.slice(0, 3); // イベントPT が落ちるステージを消す
    const out = await solveEvent(ev);
    expect(out.ok).toBe(false);
    expect(out.error).toContain('イベントPT');
  });
});

describe('progress and daily pace', () => {
  it('tracks runs after the plan and estimates holdings', async () => {
    const { ev, cu } = sampleEvent();
    const day1 = new Date(2026, 8, 24, 12).getTime();
    const day2 = new Date(2026, 8, 25, 12).getTime();
    const out = await solveEvent(ev, day1 - 1000);
    ev.plan = out.plan!;
    const s9 = ev.stages[0];
    const s10 = ev.stages[1];
    ev.runs = {
      a: { id: 'a', at: day1, stageId: s9.id, count: 60, drops: runDrops(s9, ev.items), t: 1 },
      b: { id: 'b', at: day2, stageId: s9.id, count: 1, drops: runDrops(s9, ev.items), t: 2 },
      c: { id: 'c', at: day2 + 1, stageId: s10.id, count: 61, drops: runDrops(s10, ev.items), t: 3 },
      d: { id: 'd', at: day2 + 2, stageId: s10.id, count: 5, drops: runDrops(s10, ev.items), t: 4, del: true },
    };

    const p = planProgress(ev)!;
    expect(p.stages.map((s) => s.remaining)).toEqual([0, 0, 0, 686]);
    expect(p.remainingAP).toBe(13720);
    expect(estimatedHeld(ev, cu)).toBe(2134 + 61 * 69);

    // シート版の「消費AP / 目安AP / 残りAP」と同じ
    const d = dailySummary(ev, new Date(2026, 8, 26, 12).getTime());
    const byKey = new Map(d.days.map((x) => [x.key, x]));
    expect(byKey.get('2026-09-24')).toMatchObject({ ap: 1200, pace: 1155, remainingAP: 14960 });
    expect(byKey.get('2026-09-25')).toMatchObject({ ap: 1240, pace: 1151, remainingAP: 13720 });
    expect(byKey.get('2026-09-26')?.pace).toBe(1144);
    expect(d.daysLeft).toBe(12);
    expect(d.lastDay).toBe('2026-10-07');
    // これからの日は、今日の目安 (1,144) を回り終えた後の残り 12,576 を 11 日で割った値 (どの日も同じ)
    expect(byKey.get('2026-09-27')?.pace).toBe(1144);
    expect(byKey.get('2026-10-07')?.pace).toBe(1144);
    // 今日の目安より多く回った (100 周 = 2,000 AP) なら、回った分を引く: (13,720 - 2,000) / 11
    const s10b = ev.stages[1];
    ev.runs.e = { id: 'e', at: new Date(2026, 8, 26, 10).getTime(), stageId: s10b.id, count: 100, drops: runDrops(s10b, ev.items), t: 5 };
    const more = new Map(dailySummary(ev, new Date(2026, 8, 26, 12).getTime()).days.map((x) => [x.key, x]));
    expect(more.get('2026-09-26')?.pace).toBe(1144);
    expect(more.get('2026-09-27')?.pace).toBe(1066);
  });

  it('keeps progress and past days when re-solving mid-event', async () => {
    const { ev } = sampleEvent();
    const day1 = new Date(2026, 8, 24, 12).getTime();
    const day2 = new Date(2026, 8, 25, 12).getTime();
    ev.plan = (await solveEvent(ev, day1 - 1000)).plan!;
    const [s9, s10] = ev.stages;
    ev.runs = {
      a: { id: 'a', at: day1, stageId: s9.id, count: 60, drops: runDrops(s9, ev.items), t: 1 },
      b: { id: 'b', at: day2, stageId: s9.id, count: 1, drops: runDrops(s9, ev.items), t: 2 },
      c: { id: 'c', at: day2 + 1, stageId: s10.id, count: 61, drops: runDrops(s10, ev.items), t: 3 },
    };
    const now = new Date(2026, 8, 26, 12).getTime();
    const before = planProgress(ev)!;
    const daysBefore = dailySummary(ev, now).days.map((d) => [d.key, d.remainingAP, d.pace]);

    // 何も変えずに計算し直す (周回の後で計画を立て直した状態)
    ev.plan = (await solveEvent(ev, day2 + 10)).plan!;
    const after = planProgress(ev)!;

    expect(after.totalRemaining).toBe(before.totalRemaining);
    expect(after.remainingAP).toBe(before.remainingAP);
    // 済んだ分は計画の前の周回も数える
    expect(after.totalDone).toBe(122);
    expect(after.stages[0]).toMatchObject({ done: 61, remaining: 0, planned: 61 });
    expect(after.doneAP).toBe(122 * 20);
    expect(after.totalAP).toBe(after.doneAP + after.remainingAP);
    // 過去の日の残り AP と目安も変わらない
    expect(dailySummary(ev, now).days.map((d) => [d.key, d.remainingAP, d.pace])).toEqual(daysBefore);
  });

  it('keeps what past runs earned when the drops change later', () => {
    const { ev, cu } = sampleEvent();
    const s9 = ev.stages[0];
    // 36 + 33 のときに 10 周した
    ev.runs = { a: { id: 'a', at: 100, stageId: s9.id, count: 10, drops: runDrops(s9, ev.items), t: 1 } };
    expect(estimatedHeld(ev, cu)).toBe(2134 + 10 * 69);
    // 後からボーナス生徒が増えて +40 になっても、済んだ 10 周の分は変わらない
    s9.bonus = { [cu.id]: 40 };
    expect(estimatedHeld(ev, cu)).toBe(2134 + 10 * 69);
    // 周回数を直すと、1 周あたりの入手数 × 周回数で数え直す
    ev.runs.a.count = 12;
    expect(estimatedHeld(ev, cu)).toBe(2134 + 12 * 69);
  });

  it('enters the current count and keeps the initial count', () => {
    const { ev, cu } = sampleEvent();
    const s9 = ev.stages[0];
    ev.runs = { a: { id: 'a', at: 100, stageId: s9.id, count: 10, drops: runDrops(s9, ev.items), t: 1 } };
    // ゲームの現在所持数 3000 を入れると、初期所持数は 3000 - 690
    cu.held = 3000 - runGains(cu, liveRuns(ev));
    expect(cu.held).toBe(2310);
    expect(estimatedHeld(ev, cu)).toBe(3000);
    // その後の周回は足される。記録を消せばその分だけ減る
    ev.runs.b = { id: 'b', at: 200, stageId: s9.id, count: 1, drops: runDrops(s9, ev.items), t: 2 };
    expect(estimatedHeld(ev, cu)).toBe(3069);
    ev.runs.a.del = true;
    expect(estimatedHeld(ev, cu)).toBe(3069 - 690);
  });

  it('prefers the last item unless chosen', () => {
    const { ev, gl } = sampleEvent();
    ev.meta.prefer = null;
    expect(effectivePrefer(ev)).toEqual({ kind: 'item', id: gl.id });
    ev.meta.prefer = { kind: 'stage', id: '12' };
    expect(effectivePrefer(ev)).toEqual({ kind: 'stage', id: '12' });
  });

  it('keeps runs on a stage that was hidden afterwards', async () => {
    const { ev, cu } = sampleEvent();
    const day1 = new Date(2026, 8, 24, 12).getTime();
    ev.plan = (await solveEvent(ev, day1 - 1000)).plan!;
    const s9 = ev.stages[0];
    ev.runs = { a: { id: 'a', at: day1, stageId: s9.id, count: 61, drops: runDrops(s9, ev.items), t: 1 } };
    const held = estimatedHeld(ev, cu);
    // 9 を回り終えてから隠しても、得た数と済んだ周回数はそのまま
    s9.off = true;
    expect(estimatedHeld(ev, cu)).toBe(held);
    expect(planProgress(ev)!.stages[0]).toMatchObject({ done: 61, remaining: 0 });
    // 計算し直すと、隠したステージは計画から外れる (銅の欠片は目標に届いているので計算できる)
    const out = await solveEvent(ev, day1 + 1000);
    expect(out.ok).toBe(true);
    expect(out.plan!.runs[s9.id]).toBeUndefined();
    // 表示に戻せば、また計画に入れられる
    s9.off = false;
    expect(estimatedHeld(ev, cu)).toBe(held);
  });

  it('keeps the plan progress when a run is moved to another day', async () => {
    const { ev } = sampleEvent();
    const day1 = new Date(2026, 8, 24, 12).getTime();
    const day2 = new Date(2026, 8, 25, 12).getTime();
    const s9 = ev.stages[0];
    // 9/25 に計画を立て、その後で 60 周を記録した
    ev.plan = (await solveEvent(ev, day2)).plan!;
    ev.runs = { a: { id: 'a', at: day2 + 1000, stageId: s9.id, count: 60, drops: runDrops(s9, ev.items), t: 1 } };
    const before = planProgress(ev)!;
    expect(before.stages[0].remaining).toBe(1);
    const held = estimatedHeld(ev, ev.items[1]);
    expect(held).toBe(2134 + 60 * 69);
    // 本当は 9/24 に回っていたので、記録を計画より前の日に動かしても、残りと所持数は同じ
    ev.runs.a.at = day1;
    expect(planProgress(ev)!.stages[0].remaining).toBe(1);
    expect(estimatedHeld(ev, ev.items[1])).toBe(held);
    const days = new Map(dailySummary(ev, day2 + 5000).days.map((d) => [d.key, d]));
    expect(days.get('2026-09-24')?.ap).toBe(1200);
    expect(days.get('2026-09-25')?.ap).toBe(0);
  });

  it('solver input key ignores run records', async () => {
    const { ev } = sampleEvent();
    const key = solverInputKey(ev);
    ev.runs = { a: { id: 'a', at: 1, stageId: ev.stages[0].id, count: 1, drops: {}, t: 1 } };
    expect(solverInputKey(ev)).toBe(key);
    ev.items[0].target = 1;
    expect(solverInputKey(ev)).not.toBe(key);
  });
});

describe('normalize', () => {
  it('drops unknown item ids and snaps bonus values', () => {
    const { ev } = sampleEvent();
    const raw = JSON.parse(JSON.stringify(ev));
    raw.formations = [{ id: 'f', name: 'x', bonus: { [ev.items[0].id]: 92, ghost: 50 } }];
    raw.stages[0].base.ghost = 3;
    const n = normalizeEvent(raw);
    expect(n.formations[0].bonus).toEqual({ [ev.items[0].id]: 90 });
    expect(n.stages.find((s) => s.id === ev.stages[0].id)!.base).toEqual(ev.stages[0].base);
  });

  it('always has stages 1 to 12 in order and drops runs on other stages', () => {
    const { ev } = sampleEvent(); // 9〜12 だけを持つ
    const raw = JSON.parse(JSON.stringify(ev));
    raw.stages.reverse();
    raw.runs = {
      a: { id: 'a', at: 1, stageId: '9', count: 1, drops: {}, t: 1 },
      b: { id: 'b', at: 1, stageId: '13', count: 1, drops: {}, t: 1 },
    };
    const n = normalizeEvent(raw);
    expect(n.stages.map((s) => s.id)).toEqual(STAGE_IDS);
    expect(n.stages.map((s) => s.off)).toEqual([...Array(8).fill(true), false, false, false, false]);
    expect(n.stages[8].base).toEqual(ev.stages[0].base);
    expect(Object.keys(n.runs)).toEqual(['a']);
  });

  it('rejects other formats', () => {
    expect(() => normalizeDoc({ schema: 1 })).toThrow();
  });
});
