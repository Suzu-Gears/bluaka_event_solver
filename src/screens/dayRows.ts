import type { DayStat } from '../model/derive';

export type DayRow =
  /** 1 日分の行 */
  | { kind: 'day'; day: DayStat }
  /** これからの日。どの日も目安が同じなので 1 行にする (days は日付順) */
  | { kind: 'future'; days: DayStat[] }
  /** 記録の無い日が続いたところ。1 行に畳み、押すと 1 日ずつ開く (days は日付順) */
  | { kind: 'none'; days: DayStat[] };

/**
 * 日別の記録を日付順に並べ、記録の無い日をまとめる。days は日付順に渡す。
 * 今日を先頭にした新しい順は読みにくかったので、日付順から変えない
 */
export function dayRows(days: DayStat[], today: string): DayRow[] {
  const rows: DayRow[] = [];
  let none: DayStat[] = [];
  const flush = () => {
    // 1 日だけなら、畳んでも行は減らない
    if (none.length > 1) rows.push({ kind: 'none', days: none });
    else if (none.length === 1) rows.push({ kind: 'day', day: none[0] });
    none = [];
  };
  for (const day of days) {
    if (day.entries.length === 0) {
      if (day.key > today) continue;
      // 今日は記録が無くても 1 行で見せる
      if (day.key !== today) {
        none.push(day);
        continue;
      }
    }
    flush();
    rows.push({ kind: 'day', day });
  }
  flush();
  const future = days.filter((d) => d.key > today && d.entries.length === 0);
  if (future.length > 0) rows.push({ kind: 'future', days: future });
  return rows;
}
