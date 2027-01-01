import type { CSSProperties } from 'react';
import { Item } from '../model/types';

/** 3 桁区切り */
export function fmt(n: number): string {
  return Math.round(n).toLocaleString('ja-JP');
}

export function isEventPt(item: Item | undefined): boolean {
  return item?.name.trim() === 'イベントPt';
}

/**
 * アイテムの色 (--c: 名前の前の丸やバーの色)。
 * イベントPt は決まった色 (#ff90ba。丸の代わりにアイコンを出す: ItemDot)。
 * ほかのアイテムは、イベントPt を除いた並び順で青から色を付ける
 */
export function itemStyle(items: Item[], index: number): CSSProperties {
  if (isEventPt(items[index])) return { ['--c' as string]: 'var(--pt)' };
  const n = items.slice(0, index).filter((it) => !isEventPt(it)).length;
  return { ['--c' as string]: `var(--i${n % 6})` };
}
