/**
 * ゲーム内の 1 日は午前 4 時に切り替わる。記録の日付はこの境界で数える。
 */
export const DAY_START_HOUR = 4;

export const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Date → YYYY-MM-DD (ローカル時刻) */
export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD → その日の 0 時 (ローカル時刻)。形式が違えば null */
export function parseDateKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 時刻が属するゲーム内の日付 (4 時より前は前日扱い) */
export function gameDay(ts: number): string {
  const d = new Date(ts);
  d.setHours(d.getHours() - DAY_START_HOUR);
  return toDateKey(d);
}

/** ゲーム内の日付が始まる時刻 (その日の 4 時) */
export function gameDayStart(key: string): number {
  const d = parseDateKey(key);
  if (!d) return 0;
  d.setHours(DAY_START_HOUR, 0, 0, 0);
  return d.getTime();
}

/** start から days 日分の日付の一覧 */
export function eventDays(start: string, days: number): string[] {
  const d = parseDateKey(start);
  if (!d || days <= 0) return [];
  const out: string[] = [];
  for (let i = 0; i < Math.min(days, 60); i++) {
    const cur = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
    out.push(toDateKey(cur));
  }
  return out;
}

/** start から end までの日数 (両端を含む) */
export function daysBetween(start: string, end: string): number {
  const a = parseDateKey(start);
  const b = parseDateKey(end);
  if (!a || !b) return 0;
  // 夏時間などで 1 日が 24 時間でなくても合うよう、丸める
  return Math.round((b.getTime() - a.getTime()) / DAY_MS) + 1;
}

/** 日付に日数を足す */
export function addDays(key: string, n: number): string {
  const d = parseDateKey(key);
  if (!d) return key;
  return toDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 9/24(水) のような短い表記 */
export function formatDay(key: string): string {
  const d = parseDateKey(key);
  if (!d) return key;
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay()]})`;
}

/** 9/24 のような短い表記 */
export function formatShortDate(key: string): string {
  const d = parseDateKey(key);
  if (!d) return key;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 時刻を 9/24 12:34 の形にする */
export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 時刻を 12:34 の形にする */
export function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
