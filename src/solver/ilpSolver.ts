import loadHighs, { type Highs } from 'highs';
import { solveText } from '../text';

/** 整数計画問題を解く部品 (HiGHS の WebAssembly 版)。初めて計算するときに読み込み、使い回す */
let highsLoading: Promise<Highs> | null = null;

function getHighs(): Promise<Highs> {
  highsLoading ??= loadHighs().catch((e: unknown) => {
    // 読み込みに失敗したら、次に計算するときにもう一度読み込む
    highsLoading = null;
    throw e;
  });
  return highsLoading;
}

export interface StageData {
  name: string;
  ap: number;
  drops: number[];
}

export interface ItemData {
  name: string;
  initial: number;
  target: number;
}

export interface SolveOptions {
  /**
   * 最小 AP を保ったまま獲得数を最大化するアイテムの index。
   * -1 / undefined で無効 (AP 最小化のみ)。
   */
  maximizeItem?: number;
  /**
   * 最小 AP を保ったまま周回数を最大化するステージの index (maximizeItem とは排他)。
   * -1 / undefined で無効。
   */
  maximizeStage?: number;
}

export interface SolverResult {
  feasible: boolean;
  runs: number[];
  totalAP: number;
  collectedItems: number[];
  /** 余剰最大化の 2 段階目が実際に適用されたか */
  maximized: boolean;
  error?: string;
}

/** 必要数 = 目標 - 初期 (0 未満は 0) */
export function requiredAmounts(items: ItemData[]): number[] {
  return items.map((item) =>
    Math.max(0, Math.trunc(item.target - item.initial)),
  );
}

/**
 * ステージ周回数の整数計画問題を解く。
 *
 * 1 段階目 — 最小化: Σ ap[i] * x[i]
 *            制約:   Σ drop[j][i] * x[i] >= required[j]  (required[j] > 0 の各アイテム j)
 *                    x[i] >= 0, 整数
 *
 * 2 段階目 (maximizeItem / maximizeStage 指定時) — 同じ制約に
 *            「Σ ap[i] * x[i] <= 1 段階目の最小 AP」を加えたうえで、指定アイテムの獲得数
 *            (または指定ステージの周回数) を最大化する。消費 AP を増やさずに、
 *            余剰の多い (または好きなステージを多く回る) 組み合わせが得られる。
 */
export async function solveILP(
  stages: StageData[],
  items: ItemData[],
  options: SolveOptions = {},
): Promise<SolverResult> {
  const highs = await getHighs();

  // 必要数のあるアイテムだけを制約にする
  const constraints: Row[] = requiredAmounts(items).flatMap((need, j) =>
    need > 0 ? [{ coefs: stages.map((s) => s.drops[j] ?? 0), lower: need, upper: highs.infinity }] : [],
  );
  const ap = stages.map((s) => s.ap);

  // ── 1 段階目: AP 最小化 ────────────────────────────────────────────────
  const least = solveInteger(highs, 'min', ap, constraints);
  if (!least.runs) {
    return {
      feasible: false,
      runs: [],
      totalAP: 0,
      collectedItems: [],
      maximized: false,
      error: least.status === INFEASIBLE ? solveText.infeasible : solveText.solverError(least.status),
    };
  }

  let runs = least.runs;
  let maximized = false;

  // ── 2 段階目: 最小 AP を保ったまま指定アイテム (またはステージ) を最大化 ──────
  const target = options.maximizeItem ?? -1;
  const stageTarget = options.maximizeStage ?? -1;
  const canMaximizeItem =
    target >= 0 &&
    target < items.length &&
    stages.some((s) => (s.drops[target] ?? 0) > 0);
  // AP 0 のステージは上限に掛からず周回数が発散するので対象にしない
  const canMaximizeStage =
    !canMaximizeItem &&
    stageTarget >= 0 &&
    stageTarget < stages.length &&
    stages[stageTarget].ap > 0;

  if (canMaximizeItem || canMaximizeStage) {
    const most = solveInteger(
      highs,
      'max',
      stages.map((s, i) => (canMaximizeItem ? (s.drops[target] ?? 0) : i === stageTarget ? 1 : 0)),
      [...constraints, { coefs: ap, lower: -highs.infinity, upper: dot(ap, runs) }],
    );
    // 2 段階目が解けなかった場合は 1 段階目の解をそのまま使う
    if (most.runs) {
      runs = most.runs;
      maximized = true;
    }
  }

  return {
    feasible: true,
    runs,
    totalAP: dot(ap, runs),
    collectedItems: items.map((_, j) => dot(stages.map((s) => s.drops[j] ?? 0), runs)),
    maximized,
  };
}

/** lower <= Σ coefs[i] * x[i] <= upper */
interface Row {
  coefs: number[];
  lower: number;
  upper: number;
}

/** HiGHS の解の状態 */
const OPTIMAL = 7;
const INFEASIBLE = 8;

/** x[i] >= 0 の整数で、制約を満たしながら Σ cost[i] * x[i] を最小 (最大) にする */
function solveInteger(
  highs: Highs,
  sense: 'min' | 'max',
  cost: number[],
  rows: Row[],
): { status: number; runs?: number[] } {
  const entries = rows.map((r) => r.coefs.flatMap((value, i) => (value === 0 ? [] : [{ i, value }])));
  const starts = [0];
  for (const e of entries) starts.push(starts[starts.length - 1] + e.length);

  return highs.withModel(
    {
      numCols: cost.length,
      numRows: rows.length,
      sense: highs.constants.objectiveSense[sense === 'min' ? 'minimize' : 'maximize'],
      colCost: cost,
      colLower: cost.map(() => 0),
      colUpper: cost.map(() => highs.infinity),
      rowLower: rows.map((r) => r.lower),
      rowUpper: rows.map((r) => r.upper),
      matrix: {
        format: 'csr',
        numRows: rows.length,
        numCols: cost.length,
        starts,
        indices: entries.flatMap((e) => e.map((x) => x.i)),
        values: entries.flatMap((e) => e.map((x) => x.value)),
      },
      integrality: cost.map(() => highs.constants.variableType.integer),
    },
    (model) => {
      // 既定では最適に近い解 (差 0.01% 以内) で止まるので、差 0 まで調べさせる
      model.options.set({ output_flag: false, mip_rel_gap: 0, mip_abs_gap: 0 });
      model.run();
      const status = model.getModelStatus();
      if (status !== OPTIMAL) return { status };
      // 誤差で -0 になった値は 0 にそろえる
      return { status, runs: Array.from(model.getSolution().colValue, (x) => Math.round(x) || 0) };
    },
  );
}

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
