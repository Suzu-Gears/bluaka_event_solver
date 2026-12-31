/**
 * 貼り付けた表の数字の表記をそろえる。全角は半角に、桁区切りと空白は除く。
 * 空欄や「-」をどう読むかは表によって違うので、ここでは決めない
 */
export function plainNumber(raw: string): string {
  return raw.normalize('NFKC').replace(/[,、\s]/g, '');
}

/** 名前の比較用。全角・半角と前後の空白の違いを無視する */
export function sameName(a: string, b: string): boolean {
  return a.normalize('NFKC').trim() === b.normalize('NFKC').trim();
}

/** 欄に打たれた 0 以上の整数を、半角の数字だけにしたもの。空欄は ''、数字でなければ null */
export function wholeNumber(raw: string): string | null {
  const text = plainNumber(raw);
  return /^\d*$/.test(text) ? text : null;
}
