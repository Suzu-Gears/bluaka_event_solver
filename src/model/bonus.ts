import { BONUS_OPTIONS, EventDoc, Formation, Item, Stage } from './types';

/** どのイベントにもよくあるアイテム。倒した敵の数にはボーナスが乗らない */
export const COMMON_ITEMS: { name: string; bonus: boolean }[] = [
  { name: 'イベントPt', bonus: true },
  { name: '倒した敵の数', bonus: false },
];

/**
 * アイテムと一緒に作られた「◯◯編成」の ID。アイテム名を打ち直す間、名前を追従させるために使う。
 * 同じ名前のアイテムがほかにあるときは、どちらの編成か分からないので追従させない
 */
export function formationsNamedAfter(ev: EventDoc, itemId: string): string[] {
  const name = ev.items.find((i) => i.id === itemId)?.name;
  if (name === undefined || ev.items.some((i) => i.id !== itemId && i.name === name)) return [];
  return ev.formations.filter((f) => f.name === `${name}編成`).map((f) => f.id);
}

/**
 * ボーナス適用後のドロップ数。端数は切り上げ。
 *
 * base と percent が整数なら base * (100 + percent) も整数になるため、
 * 100 で割った商の切り上げは浮動小数点誤差の影響を受けない。
 */
export function effectiveDrop(base: number, percent: number): number {
  const b = Math.trunc(base);
  if (!Number.isFinite(b) || b <= 0) return 0;
  const p = Math.max(0, Math.trunc(percent) || 0);
  return Math.ceil((b * (100 + p)) / 100);
}

/** ボーナスによるドロップ数の増加分。ゲーム内表示と同じく基礎数とは別に数える */
export function bonusIncrease(base: number, percent: number): number {
  const b = Math.trunc(base);
  if (!Number.isFinite(b) || b <= 0) return 0;
  return effectiveDrop(b, percent) - b;
}

/**
 * その増加分を生む最小のボーナス値 (%)。
 * 切り上げのため同じ増加分になるボーナス値には幅があり、編成をどこまで
 * 妥協できるかの目安になる。基礎数が 0 のときや作れない増加分のときは null。
 */
export function minBonusPercentFor(base: number, increase: number): number | null {
  const b = Math.trunc(base);
  if (b <= 0 || increase <= 0) return null;
  for (const percent of BONUS_OPTIONS) {
    if (bonusIncrease(b, percent) >= increase) return percent;
  }
  return null;
}

/** 与えられた値を、選べるボーナス値のうち最も近いものに丸める */
export function snapToBonusOption(value: number): number {
  return BONUS_OPTIONS.reduce((best, option) =>
    Math.abs(option - value) < Math.abs(best - value) ? option : best,
  );
}

/** ステージのドロップ数 = 基礎数 + ボーナス増加分 */
export function dropOf(stage: Stage, itemId: string): number {
  return Math.max(0, stage.base[itemId] ?? 0) + Math.max(0, stage.bonus[itemId] ?? 0);
}

/** 今のステージを 1 周したときの入手数 [itemId] (周回記録に残す) */
export function runDrops(stage: Stage, items: Item[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    const n = dropOf(stage, item.id);
    if (n > 0) out[item.id] = n;
  }
  return out;
}

/** 編成 f でステージをクリアしたときのアイテムごとの増加分 */
export function increaseWith(stage: Stage, formation: Formation, itemId: string): number {
  return bonusIncrease(stage.base[itemId] ?? 0, formation.bonus[itemId] ?? 0);
}

/**
 * 編成でクリアしたあとのボーナス増加分。
 * ドロップ数は過去の最大値で上書き保持されるので、大きい方だけが残る。
 * 変化が無ければ元のオブジェクトをそのまま返す。
 */
export function applyClear(
  stage: Stage,
  formation: Formation,
  items: Item[],
): Record<string, number> {
  let changed = false;
  const next: Record<string, number> = { ...stage.bonus };
  for (const item of items) {
    if (!item.bonus) continue;
    const inc = increaseWith(stage, formation, item.id);
    if (inc > (stage.bonus[item.id] ?? 0)) {
      next[item.id] = inc;
      changed = true;
    }
  }
  return changed ? next : stage.bonus;
}

/** 編成でクリアすると増えるアイテムの一覧 (from → to) */
export function clearGains(
  stage: Stage,
  formation: Formation,
  items: Item[],
): { itemId: string; from: number; to: number }[] {
  const gains: { itemId: string; from: number; to: number }[] = [];
  for (const item of items) {
    if (!item.bonus) continue;
    const from = stage.bonus[item.id] ?? 0;
    const to = increaseWith(stage, formation, item.id);
    if (to > from) gains.push({ itemId: item.id, from, to });
  }
  return gains;
}

/** どの編成でクリアしたときの増加分がいちばん大きいか (その値) */
export function bestIncrease(stage: Stage, formations: Formation[], itemId: string): number {
  return formations.reduce((best, f) => Math.max(best, increaseWith(stage, f, itemId)), 0);
}

/**
 * 編成でクリアしたときどうなるか。
 * - none: 何も上がらない
 * - up:   上がるが、最大 (どれかの編成で届くいちばん大きい値) にならないものがある
 * - max:  上がるアイテムがすべて最大になる (ほかのアイテムは、ほかの編成で上げる)
 */
export function clearOutcome(
  stage: Stage,
  formation: Formation,
  formations: Formation[],
  items: Item[],
): 'none' | 'up' | 'max' {
  const gains = clearGains(stage, formation, items);
  if (gains.length === 0) return 'none';
  return gains.every((g) => g.to >= bestIncrease(stage, formations, g.itemId)) ? 'max' : 'up';
}

/**
 * ステージのボーナスの状態。
 * - none:  どの編成でクリアしても増えるアイテムが無い (編成のボーナス値が未入力など)
 * - todo:  まだ増やせるアイテムがある
 * - maxed: 編成で届く最大値に達した
 */
export function stageBonusState(
  stage: Stage,
  formations: Formation[],
  items: Item[],
): 'none' | 'todo' | 'maxed' {
  let reachable = false;
  for (const item of items) {
    if (!item.bonus || (stage.base[item.id] ?? 0) <= 0) continue;
    const best = bestIncrease(stage, formations, item.id);
    if (best <= 0) continue;
    reachable = true;
    if ((stage.bonus[item.id] ?? 0) < best) return 'todo';
  }
  return reachable ? 'maxed' : 'none';
}

/**
 * 編成のあるアイテムのボーナス値を、結果を変えずにどこまで下げられるか。
 * すべてのステージで同じ増加分になる最小のボーナス値を返す。
 */
export function formationFloor(
  formation: Formation,
  itemId: string,
  stages: Stage[],
): number | null {
  const percent = formation.bonus[itemId] ?? 0;
  if (percent <= 0) return null;
  let floor: number | null = null;
  for (const stage of stages) {
    const base = stage.base[itemId] ?? 0;
    if (base <= 0) continue;
    const min = minBonusPercentFor(base, bonusIncrease(base, percent));
    if (min === null) continue;
    floor = floor === null ? min : Math.max(floor, min);
  }
  return floor;
}
