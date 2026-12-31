import { EventDoc } from '../../model/types';

export function formationLabel(ev: EventDoc, index: number): string {
  return ev.formations[index].name || `編成${index + 1}`;
}

/** ボーナス値を 1 つでも入れたか */
export function hasBonusValue(ev: EventDoc): boolean {
  return ev.items.some((item) => item.bonus && ev.formations.some((f) => (f.bonus[item.id] ?? 0) > 0));
}

/** 表に出しているステージに、基礎ドロップ数を 1 つでも入れたか */
export function hasDrops(ev: EventDoc): boolean {
  return ev.stages.some((s) => !s.off && ev.items.some((item) => (s.base[item.id] ?? 0) > 0));
}
