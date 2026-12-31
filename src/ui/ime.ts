/**
 * 日本語の変換中のキーか。変換を確定する Enter や、候補を選ぶ矢印を、欄の操作として扱わないために使う。
 * Safari は確定の Enter で isComposing が false のまま、キー番号 229 で届く
 */
export const isImeKey = (e: { isComposing: boolean; keyCode: number }): boolean => e.isComposing || e.keyCode === 229;

let composing: EventTarget | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('compositionstart', (e) => (composing = e.target), true);
  document.addEventListener('compositionend', () => (composing = null), true);
}

/**
 * 変換中なら確定させてから、run をする。欄を空にしたり入り直したりするボタンで使う。
 * iOS はボタンを押した時点で欄を離れるが、変換を片付けるのはその後なので、
 * 同じ処理の中で欄に入り直すと、次に打った字が入らなくなる。
 * 確定の知らせ (compositionend) は押してから 30ms ほど後に届くので、それを待つ。
 * 変換中でなければ、その場でする (後回しにすると、iOS がキーボードを出さない)
 */
export function afterIme(run: () => void): void {
  // 変換中のまま欄が消えると確定の知らせが来ない。残った印は数えない
  if (!(composing instanceof Node && composing.isConnected)) {
    composing = null;
    run();
    return;
  }
  const go = () => {
    clearTimeout(timer);
    document.removeEventListener('compositionend', go);
    setTimeout(run, 0);
  };
  document.addEventListener('compositionend', go);
  // 知らせが来なかったときのため
  const timer = setTimeout(go, 300);
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
}
