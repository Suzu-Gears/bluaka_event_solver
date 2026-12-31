import { ShopEntry } from './types';
import { newId } from './ids';
import { plainNumber } from './table';

/** 在庫のすべてを交換するか。在庫が無制限 (0) の景品には「すべて」が無い */
export function isExchangeAll(entry: ShopEntry): boolean {
  return entry.all && entry.stock > 0;
}

/** 実際に交換する個数 */
export function exchangeCount(entry: ShopEntry): number {
  if (isExchangeAll(entry)) return entry.stock;
  const count = Math.max(0, entry.count);
  return entry.stock > 0 ? Math.min(count, entry.stock) : count;
}

/**
 * チェックを押したときの変更。「すべて交換」だけを切り替え、入れた個数は残す (外すと元の個数に戻る)。
 * 在庫が無制限の景品は「すべて」にできないので、個数を入れてもらう必要があれば null
 */
export function toggleExchange(entry: ShopEntry): Partial<ShopEntry> | null {
  if (entry.stock <= 0) return exchangeCount(entry) > 0 ? { all: false, count: 0 } : null;
  if (!entry.all) return { all: true };
  // 個数が在庫と同じだと、外しても「すべて」のままに見えるので、そのときだけ 0 にする
  return { all: false, ...(entry.count >= entry.stock ? { count: 0 } : {}) };
}

/** この行の交換に必要なイベント通貨の数 */
export function subtotal(entry: ShopEntry): number {
  return Math.max(0, entry.price) * exchangeCount(entry);
}

/** 交換所リスト全体で必要なイベント通貨の数 */
export function shopTotal(entries: ShopEntry[]): number {
  return entries.reduce((sum, e) => sum + subtotal(e), 0);
}

/** "1,200" や "３０"、"x30" のような表記を数値にする。数値でなければ null */
function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const cleaned = plainNumber(raw).replace(/^[x×*]/i, '');
  if (cleaned === '') return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Math.trunc(Number(cleaned));
}

export interface ShopParseResult {
  entries: ShopEntry[];
  /** 数値として読めず取り込まなかった行数 (見出し行など) */
  skipped: number;
}

/**
 * スプレッドシートや攻略 Wiki からコピーした表を取り込む。
 *
 * 列は「景品名・単価・在庫・(個数)」の順。タブ区切りを優先し、
 * タブが無ければカンマ区切りとして読む。
 * 個数の列が無い行は、交換しない (チェックを外した) 状態で取り込む。
 */
export function parseShopTable(text: string): ShopParseResult {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) return { entries: [], skipped: 0 };

  const delimiter = lines.some((l) => l.includes('\t')) ? '\t' : /[,，]/;
  const entries: ShopEntry[] = [];
  let skipped = 0;

  for (const line of lines) {
    const cells = line.split(delimiter).map((c) => c.trim());
    const price = parseNumber(cells[1]);
    if (price === null || cells[0] === '') {
      skipped++;
      continue;
    }
    // 4 列目以降は読まない。攻略 Wiki やシートの表では「合計」などの数字が入っていることが多く、
    // 交換する数とみなすと勝手にチェックが付いてしまう。交換するものは取り込んだ後にチェックで選ぶ
    entries.push(makeShopEntry({ name: cells[0], price, stock: parseNumber(cells[2]) ?? 0 }));
  }

  return { entries, skipped };
}

export function makeShopEntry(partial: Partial<ShopEntry> = {}): ShopEntry {
  return { id: newId(), name: '', price: 0, stock: 0, all: false, count: 0, ...partial };
}
