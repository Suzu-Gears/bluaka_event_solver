import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dailySummary,
  planProgress,
  recordDays,
  solverInputKey,
  todayGuide,
} from '../model/derive';
import { makeEvent, makeItem, makeStage } from '../model/factory';
import { planSteps, solveEvent, validateForSolve } from '../model/solve';
import { EventDoc } from '../model/types';
import { dayRows } from '../screens/dayRows';
import { checkPlan, planCheckOf, planGainOf } from '../screens/usePlanCheck';
import { moveRun, recordRun } from '../store/actions';
import { activeEvent, commit, setLocal } from '../store/store';
import { solveILP } from '../solver/ilpSolver';

vi.mock('../solver/ilpSolver', async (load) => {
  const real = await load<typeof import('../solver/ilpSolver')>();
  return { ...real, solveILP: vi.fn(real.solveILP) };
});

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();

/** 12/19〜12/28 (10 日間)。9 を 100 周、1 を 40 周する計画 */
function sample(): EventDoc {
  const ev = makeEvent('テスト');
  ev.meta.start = '2026-12-19';
  ev.meta.days = 10;
  const a = makeItem('A', { target: 1000 });
  const b = makeItem('B', { target: 400 });
  ev.items = [a, b];
  ev.stages = [
    makeStage('1', { base: { [b.id]: 10 } }),
    makeStage('9', { base: { [a.id]: 10 } }),
    makeStage('12', { base: { [a.id]: 1 } }),
  ];
  ev.plan = { solvedAt: at(19), runs: { 9: 100, 1: 40 }, done: {}, totalAP: 2400, inputKey: '' };
  ev.plan.inputKey = solverInputKey(ev);
  return ev;
}

function add(ev: EventDoc, id: string, stageId: string, count: number, time: number) {
  const stage = ev.stages.find((s) => s.id === stageId)!;
  ev.runs[id] = { id, at: time, stageId, count, drops: { ...stage.base }, t: 1 };
}

describe('今日の消費と目安', () => {
  it('今日あと何周かを、残りのステージの平均 AP で出す', () => {
    const ev = sample();
    add(ev, 'a', '9', 5, at(19));
    const guide = () => todayGuide(dailySummary(ev, at(19)), planProgress(ev)!);
    // 目安 240 AP のうち 100 AP。残りは 135 周で 2,300 AP
    expect(guide()).toEqual({ kind: 'left', ap: 140, runs: 9 });
    add(ev, 'b', '9', 7, at(19));
    expect(guide()).toMatchObject({ kind: 'done' });
  });

  it('開催前は始まってからの 1 日分、終了後は目安を出さない', () => {
    const ev = sample();
    const before = dailySummary(ev, at(9));
    expect(before).toMatchObject({ phase: 'before', daysUntil: 10, daysLeft: 0, todayPace: null });
    expect(todayGuide(before, planProgress(ev)!)).toEqual({ kind: 'before', ap: 240, runs: 14 });
    const after = dailySummary(ev, at(30));
    expect(after).toMatchObject({ phase: 'after', daysLeft: 0 });
    expect(todayGuide(after, planProgress(ev)!)).toBeNull();
    expect(dailySummary(ev, at(28)).phase).toBe('open');
  });

  it('これからの日も 1 日ずつ日付順に並べ、どの日にも同じ目安を出す', () => {
    const { days } = dailySummary(sample(), at(21));
    expect(days.map((d) => d.key.slice(-2))).toEqual(['19', '20', '21', '22', '23', '24', '25', '26', '27', '28']);
    // 今日の目安 (2,400 / 8 = 300) を回り終えた後の 2,100 AP を 7 日で割る
    expect(days.slice(3).map((d) => [d.pace, d.remainingAP])).toEqual(Array(7).fill([300, null]));
  });
});

describe('日別の記録の並び', () => {
  const rows = (ev: EventDoc, now: number) =>
    dayRows(dailySummary(ev, at(now)).days, `2026-12-${String(now).padStart(2, '0')}`).map((r) =>
      r.kind === 'day' ? r.day.key.slice(-2) : `${r.kind} ${r.days.map((d) => d.key.slice(-2)).join(' ')}`,
    );

  it('日付順に並べ、これからの日と記録の無い日を 1 行にまとめる', () => {
    const ev = sample();
    add(ev, 'a', '9', 3, at(21));
    add(ev, 'b', '9', 3, at(23));
    expect(rows(ev, 26)).toEqual(['none 19 20', '21', '22', '23', 'none 24 25', '26', 'future 27 28']);
  });

  it('開催前・終了後', () => {
    const ev = sample();
    expect(rows(ev, 10)).toEqual(['future 19 20 21 22 23 24 25 26 27 28']);
    add(ev, 'a', '9', 3, at(27));
    add(ev, 'b', '9', 3, at(28));
    expect(rows(ev, 30)).toEqual(['none 19 20 21 22 23 24 25 26', '27', '28']);
    // 期間より後の記録も、日付の順に入る
    add(ev, 'c', '9', 3, at(30));
    expect(rows(ev, 30).slice(-1)).toEqual(['30']);
  });
});

describe('計算できるか', () => {
  it('足りないものと、直すタブを順に返す', () => {
    const ev = makeEvent();
    ev.stages.forEach((s) => (s.off = true));
    expect(validateForSolve(ev)).toMatchObject({ tab: 'stages', message: expect.stringContaining('アイテム') });
    const item = makeItem('A');
    ev.items = [item];
    expect(validateForSolve(ev)?.message).toContain('使用するステージ');
    ev.stages[8].off = false;
    expect(validateForSolve(ev)?.message).toContain('ドロップ数');
    ev.stages[8].base[item.id] = 10;
    expect(validateForSolve(ev)).toMatchObject({ tab: 'target' });
    expect(planSteps(ev).map((s) => [s.value, s.ok])).toEqual([['1種', true], ['1ステージ', true], ['0/1種', false]]);
    item.target = 100;
    expect(validateForSolve(ev)).toBeNull();
    ev.items.push(makeItem('B', { target: 5 }));
    expect(validateForSolve(ev)).toMatchObject({ tab: 'stages', message: expect.stringContaining('「B」') });
    expect(planSteps(ev)[1].ok).toBe(false);
  });

  it('計算の部品を読めなかったときは「変わる」とせず、条件が変わったら確かめ直す', async () => {
    const ev = sample();
    const plan = (await solveEvent(ev, at(19))).plan!;
    ev.plan = plan;
    expect(planCheckOf(ev)).toBe('current');
    ev.items[0].held = 1;
    expect(planCheckOf(ev)).toBe('checking');
    vi.mocked(solveILP).mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
    await checkPlan(ev);
    expect(planCheckOf(ev)).toBe('unknown');
    ev.items[0].held = 2;
    expect(planCheckOf(ev)).toBe('checking');
    await checkPlan(ev);
    expect(planCheckOf(ev)).toBe('same');
    // 本当に計算できないときは、計算し直しを促す側にする
    ev.items[1].target = 0;
    ev.items[0].target = 0;
    await checkPlan(ev);
    expect(planCheckOf(ev)).toBe('changed');
  });
});

describe('計画より多く回ったとき', () => {
  /** 9 は A と B の両方、1 は B だけが落ちる。A に 10 周、残りの B に 1 で 10 周いる */
  const planned = async () => {
    const ev = sample();
    const [a, b] = ev.items;
    a.target = 100;
    b.target = 150;
    ev.stages[1].base = { [a.id]: 10, [b.id]: 5 };
    ev.plan = (await solveEvent(ev, at(19))).plan!;
    expect(ev.plan.runs).toEqual({ 1: 10, 9: 10 });
    return ev;
  };

  it('計算し直すと残りが減ることを、計画は変えずに確かめる', async () => {
    const ev = await planned();
    add(ev, 'a', '9', 14, at(20));
    const plan = structuredClone(ev.plan);
    // 確かめ終わるまでは何も言わない
    expect(planGainOf(ev)).toBeNull();
    await checkPlan(ev);
    // B は 70 個あるので、残り 80 個は 8 周で足りる
    expect(planGainOf(ev)).toEqual({ unit: '周', from: 10, to: 8 });
    // 条件は同じなので、「条件が変わった」の印は出さない
    expect(planCheckOf(ev)).toBe('current');
    expect(ev.plan).toEqual(plan);
  });

  it('記録が増えたら、前の結果は見せない', async () => {
    const ev = await planned();
    add(ev, 'a', '9', 14, at(20));
    await checkPlan(ev);
    add(ev, 'b', '9', 2, at(20));
    expect(planGainOf(ev)).toBeNull();
    await checkPlan(ev);
    expect(planGainOf(ev)).toMatchObject({ from: 10, to: 7 });
    // 計算し直した計画では、多く回った分は残らない
    ev.plan = (await solveEvent(ev, at(20))).plan!;
    expect(planGainOf(ev)).toBeNull();
    expect(planProgress(ev)!.totalRemaining).toBe(7);
  });

  it('減らないとき・計画の中のとき・計算できなかったときは出さない', async () => {
    const ev = await planned();
    add(ev, 'a', '9', 10, at(20));
    await checkPlan(ev);
    expect(planGainOf(ev)).toBeNull();
    // 1 周多く回っても、残り 95 個には 10 周いる
    add(ev, 'b', '9', 1, at(20));
    await checkPlan(ev);
    expect(planGainOf(ev)).toBeNull();
    add(ev, 'c', '9', 3, at(20));
    vi.mocked(solveILP).mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
    await checkPlan(ev);
    expect(planGainOf(ev)).toBeNull();
  });

  it('条件も変わったときは「条件が変わった」のほうだけを出し、前の結果を使わない', async () => {
    const ev = await planned();
    add(ev, 'a', '9', 14, at(20));
    await checkPlan(ev);
    ev.items[0].held = 1;
    expect(planGainOf(ev)).toBeNull();
    expect(planCheckOf(ev)).toBe('checking');
  });

  it('周回数が減らず AP だけ減るときは、AP で比べる', async () => {
    const ev = sample();
    const [a, b] = ev.items;
    a.target = 1;
    b.target = 5;
    ev.stages[0].base = { [b.id]: 5 };
    ev.stages[1].base = { [a.id]: 1, [b.id]: 5 };
    ev.stages[2].base = { [a.id]: 1 };
    ev.plan = (await solveEvent(ev, at(19))).plan!;
    expect(ev.plan.runs).toEqual({ 9: 1 });
    // 計画に無い 12 を回って A がそろったので、9 (20AP) の代わりに 1 (10AP) を 1 周でよい
    add(ev, 'a', '12', 1, at(20));
    await checkPlan(ev);
    expect(planGainOf(ev)).toEqual({ unit: 'AP', from: 20, to: 10 });
  });
});

describe('周回の記録', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: at(23) });
    const ev = sample();
    commit(null, (d) => {
      d.events[ev.id] = ev;
    });
    setLocal({ activeEventId: ev.id });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const runs = () => Object.values(activeEvent()!.runs).filter((r) => !r.del);

  it('記録できる日は、今日から開始日まで', () => {
    const ev = sample();
    expect(recordDays(ev, '2026-12-21')).toEqual(['2026-12-21', '2026-12-20', '2026-12-19']);
    expect(recordDays(ev, '2026-12-10')).toEqual(['2026-12-10']);
    expect(recordDays(ev, '2027-02-01')).toHaveLength(11);
  });

  it('前の日の分として記録できる。範囲の外の日なら今日にする', () => {
    recordRun('9', 3, '', '2026-12-22');
    recordRun('9', 4, '', '2026-12-18');
    recordRun('9', 5, '', '2026-12-24');
    expect(runs().map((r) => [r.count, r.at])).toEqual([[3, at(22)], [4, at(23)], [5, at(23)]]);
  });

  it('午前 4 時より前でも、前の日の同じ時刻に入れる', () => {
    vi.setSystemTime(at(24, 2)); // ゲームでは 12/23
    recordRun('9', 3, '', '2026-12-22');
    expect(runs()[0].at).toBe(at(23, 2));
  });

  it('開始日より前・これからの日・壊れた日付には動かさない', () => {
    recordRun('9', 3, '');
    const { id } = runs()[0];
    for (const key of ['2026-12-01', '1902-12-23', '2026-12-24', '2026-12-2', '2026-11-31', '']) moveRun(id, key);
    expect(runs()[0].at).toBe(at(23));
    moveRun(id, '2026-12-19');
    expect(runs()[0].at).toBe(at(19));
  });
});
