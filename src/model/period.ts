import { EventDoc } from './types';
import { addDays, daysBetween } from './time';

/** 開催期間の上限 (日数) */
export const MAX_DAYS = 60;

type Period = Pick<EventDoc['meta'], 'start' | 'days'>;

/** 終了日 (持つのは開始日と日数だけ) */
export function periodEnd({ start, days }: Period): string {
  return addDays(start, days - 1);
}

/**
 * 開始日を変える。終了日で期間を決めているとき (keepEnd) は、終了日を保って日数を直す。
 * 次のイベントの時期へ大きく動かしたときなど、1〜60 日に収まらなければ日数の方を保つ
 */
export function moveStart(meta: Period, start: string, keepEnd: boolean): Partial<Period> {
  const days = daysBetween(start, periodEnd(meta));
  return keepEnd && days >= 1 && days <= MAX_DAYS ? { start, days } : { start };
}
