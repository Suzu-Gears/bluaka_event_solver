import { EventDoc, Plan, Stage } from './types';
import { dropOf } from './bonus';
import {
  activeStages,
  effectivePrefer,
  effectiveTarget,
  estimatedHeld,
  itemName,
  liveRuns,
  solverInputKey,
} from './derive';
import { stageAP } from './stages';
import { solveText } from '../text';

/** 計算できない原因を直すタブ */
export type FixTab = 'stages' | 'target';

export interface SolveProblem {
  message: string;
  tab: FixTab;
}

export interface SolveOutcome {
  ok: boolean;
  error?: string;
  /** 直す場所が分かっていれば、そのタブ */
  tab?: FixTab;
  plan?: Plan;
  /** アイテムごとの 見込み所持数 / 計算後の所持数 / 目標 */
  items?: { id: string; held: number; final: number; target: number }[];
  maximized?: boolean;
}

/** 計算の前に分かる入力の問題。無ければ null */
export function validateForSolve(ev: EventDoc): SolveProblem | null {
  if (ev.items.length === 0) return { message: solveText.noItems, tab: 'stages' };
  const active = activeStages(ev);
  if (active.length === 0) return { message: solveText.noStages, tab: 'stages' };
  const noDrops: SolveProblem | null = active.some((s) => hasDrops(ev, s))
    ? null
    : { message: solveText.noDrops, tab: 'stages' };
  // 目標の入れ忘れを「目標達成済み」と見せないよう、計算の前に止める
  if (ev.items.every((item) => effectiveTarget(item) === 0)) {
    return noDrops ?? { message: solveText.noTargets, tab: 'target' };
  }
  const missing = missingDrop(ev);
  if (missing < 0) return null;
  return (
    noDrops ?? {
      message: solveText.noDropOf(itemName(ev.items[missing], missing)),
      tab: 'stages',
    }
  );
}

function hasDrops(ev: EventDoc, stage: Stage): boolean {
  return ev.items.some((item) => dropOf(stage, item.id) > 0);
}

/** 目標に足りないのに、使うステージのどこでも落ちないアイテムの番号。無ければ -1 */
function missingDrop(ev: EventDoc): number {
  const runs = liveRuns(ev);
  const active = activeStages(ev);
  return ev.items.findIndex(
    (item) =>
      effectiveTarget(item) > estimatedHeld(ev, item, runs) && !active.some((s) => dropOf(s, item.id) > 0),
  );
}

export interface PlanStep {
  label: string;
  value: string;
  ok: boolean;
  tab: FixTab;
}

/** 計算するまでに入れるもの。順番に埋めれば計算できる */
export function planSteps(ev: EventDoc): PlanStep[] {
  const stages = activeStages(ev).filter((s) => hasDrops(ev, s)).length;
  const targets = ev.items.filter((item) => effectiveTarget(item) > 0).length;
  const items = ev.items.length;
  return [
    { label: 'アイテム', value: `${items}種`, ok: items > 0, tab: 'stages' },
    { label: 'ドロップ数', value: `${stages}ステージ`, ok: stages > 0 && missingDrop(ev) < 0, tab: 'stages' },
    { label: '目標', value: items > 0 ? `${targets}/${items}種` : '0種', ok: targets > 0, tab: 'target' },
  ];
}

/**
 * 周回計画を計算する。
 * 所持数は「入力した所持数 + その後の周回」の見込みを使うので、
 * 途中で計算し直しても周回した分が二重に数えられたり消えたりしない。
 */
export async function solveEvent(ev: EventDoc, now = Date.now()): Promise<SolveOutcome> {
  const problem = validateForSolve(ev);
  if (problem) return { ok: false, error: problem.message, tab: problem.tab };

  const runs = liveRuns(ev);
  const held = ev.items.map((it) => estimatedHeld(ev, it, runs));
  const targets = ev.items.map(effectiveTarget);

  // HiGHS (WebAssembly) は重いので、計算するときに初めて読み込む
  const { solveILP } = await import('../solver/ilpSolver');
  const prefer = effectivePrefer(ev);
  const maximizeItem = prefer?.kind === 'item' ? ev.items.findIndex((it) => it.id === prefer.id) : -1;
  // 無効にしたステージは計算に入れない
  const active = activeStages(ev);
  const maximizeStage = prefer?.kind === 'stage' ? active.findIndex((s) => s.id === prefer.id) : -1;
  const result = await solveILP(
    active.map((s) => ({
      name: s.id,
      ap: stageAP(s.id),
      drops: ev.items.map((it) => dropOf(s, it.id)),
    })),
    ev.items.map((it, j) => ({ name: it.name, initial: held[j], target: targets[j] })),
    { maximizeItem, maximizeStage },
  );

  if (!result.feasible) return { ok: false, error: result.error ?? solveText.failed };

  const planRuns: Record<string, number> = {};
  active.forEach((s, i) => {
    if (result.runs[i] > 0) planRuns[s.id] = result.runs[i];
  });
  // 計算した時点で記録済みの周回数 (所持数の見込みに入っている分)
  const done: Record<string, number> = {};
  for (const r of runs) done[r.stageId] = (done[r.stageId] ?? 0) + r.count;

  return {
    ok: true,
    plan: {
      solvedAt: now,
      runs: planRuns,
      done,
      totalAP: result.totalAP,
      inputKey: solverInputKey(ev),
    },
    items: ev.items.map((it, j) => ({
      id: it.id,
      held: held[j],
      final: held[j] + result.collectedItems[j],
      target: targets[j],
    })),
    maximized: result.maximized,
  };
}
