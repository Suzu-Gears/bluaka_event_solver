import { useEffect, useReducer } from 'react';
import { EventDoc, Plan } from '../model/types';
import { PlanProgress, liveRuns, planProgress, solverInputKey } from '../model/derive';
import { solveEvent } from '../model/solve';

/**
 * 計画を立てた後に条件 (所持数・目標・ドロップ数など) が変わったか、変わったなら計算し直すと結果が変わるか。
 * - current:  計画を立てたときの条件のまま
 * - checking: 条件が変わったので、裏で計算して確かめている
 * - same:     計算し直しても残り周回数は変わらない (印は出さない)
 * - changed:  計算し直すと残り周回数が変わる (または計算できない)。計算し直しを促す
 * - unknown:  計算の部品を読み込めず、確かめられなかった (印は出さない)
 */
export type PlanCheck = 'current' | 'checking' | 'same' | 'changed' | 'unknown';

/** 計算し直したときに減る残り。周回数が減らないとき (AP だけ減るとき) は AP で比べる */
export interface PlanGain {
  unit: '周' | 'AP';
  from: number;
  to: number;
}

interface Checked {
  state: 'same' | 'changed';
  gain: PlanGain | null;
}

/** 確かめた結果。条件と周回記録の組み合わせごとに持つ (画面を開いているあいだだけ) */
const results = new Map<string, Checked>();
/**
 * 計画ごとの最後に確かめた結果。記録を足すたびに確かめ直すが、そのあいだは前の結果を見せる
 * (「確かめています」に戻ると計画のカードが畳まれては開き、記録のボタンの位置がずれるので)
 */
const lastResult = new Map<string, 'same' | 'changed'>();
const running = new Set<string>();
/** 確かめられなかったもの。通信が戻ったときや画面に戻ったときに空にして、やり直す */
const failed = new Set<string>();
const listeners = new Set<() => void>();

function planKey(ev: EventDoc): string {
  return `${ev.id}|${ev.plan?.solvedAt}`;
}

function checkKey(ev: EventDoc): string {
  const runs = liveRuns(ev).map((r) => `${r.id}:${r.count}`);
  return `${ev.id}|${ev.plan?.solvedAt}|${solverInputKey(ev)}|${runs.join(',')}`;
}

function notify(): void {
  listeners.forEach((l) => l());
}

export function retryFailed(): void {
  if (failed.size === 0) return;
  failed.clear();
  notify();
}

/** 覚えている結果から、今の状態を出す */
export function planCheckOf(ev: EventDoc): PlanCheck {
  if (!ev.plan || ev.plan.inputKey === solverInputKey(ev)) return 'current';
  const key = checkKey(ev);
  return results.get(key)?.state ?? (failed.has(key) ? 'unknown' : (lastResult.get(planKey(ev)) ?? 'checking'));
}

/** 計画より多く回ったステージがあるか。条件が同じでも、計算し直すと残りが減ることがある */
function overRun(ev: EventDoc): boolean {
  return !!planProgress(ev)?.stages.some((p) => p.raw < 0);
}

/** 裏で計算して確かめておくか */
function needsCheck(ev: EventDoc): boolean {
  return planCheckOf(ev) !== 'current' || overRun(ev);
}

/**
 * 計画より多く回ったことで、計算し直すと残りがどれだけ減るか。
 * 条件が変わっているとき (planCheckOf が知らせる)、減らないとき、今の記録でまだ確かめていないときは null
 */
export function planGainOf(ev: EventDoc): PlanGain | null {
  if (planCheckOf(ev) !== 'current' || !overRun(ev)) return null;
  return results.get(checkKey(ev))?.gain ?? null;
}

/** 計算し直した計画のほうが消費 AP が少ないときだけ、減る分を返す */
function gainOf(progress: PlanProgress, plan: Plan): PlanGain | null {
  if (plan.totalAP >= progress.remainingAP) return null;
  const runs = Object.values(plan.runs).reduce((s, n) => s + n, 0);
  return runs < progress.totalRemaining
    ? { unit: '周', from: progress.totalRemaining, to: runs }
    : { unit: 'AP', from: progress.remainingAP, to: plan.totalAP };
}

/** 今の条件で計算した周回数が、今の計画の残り周回数と同じか確かめて覚える */
export async function checkPlan(ev: EventDoc): Promise<void> {
  const key = checkKey(ev);
  if (results.has(key) || running.has(key) || failed.has(key)) return;
  running.add(key);
  try {
    const outcome = await solveEvent(ev);
    const progress = planProgress(ev);
    const same =
      outcome.ok &&
      !!outcome.plan &&
      !!progress &&
      progress.stages.every((p) => (outcome.plan!.runs[p.stage.id] ?? 0) === p.remaining);
    const state = same ? 'same' : 'changed';
    results.set(key, { state, gain: outcome.plan && progress ? gainOf(progress, outcome.plan) : null });
    // 多く回っただけで条件が同じときの結果は、後で条件を変えたときの「前の結果」にしない
    if (planCheckOf(ev) !== 'current') lastResult.set(planKey(ev), state);
  } catch {
    // オフラインで計算の部品を読めないなど。変わるかどうかは分からないので、結果としては覚えない
    failed.add(key);
  } finally {
    running.delete(key);
    notify();
  }
}

export function usePlanCheck(ev: EventDoc | null | undefined): PlanCheck {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') retryFailed();
    };
    listeners.add(rerender);
    window.addEventListener('online', retryFailed);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      listeners.delete(rerender);
      window.removeEventListener('online', retryFailed);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const state = ev ? planCheckOf(ev) : 'current';
  const key = ev && needsCheck(ev) ? checkKey(ev) : null;
  const giveUp = key !== null && failed.has(key);

  useEffect(() => {
    if (!key || !ev || giveUp || results.has(key)) return;
    // 入力の途中で何度も計算しないよう、変更が落ち着いてから計算する
    const timer = setTimeout(() => void checkPlan(ev), 600);
    return () => clearTimeout(timer);
    // key に ev の中身が入っているので、ev そのものは依存に入れない
  }, [key, giveUp]);

  return state;
}
