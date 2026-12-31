/** キーボードが出ているあいだの、見えている範囲 (画面の上端からの位置と高さ) */
export interface KeyboardView {
  top: number;
  height: number;
}

/**
 * スマホのキーボードの出入りと、出ているあいだの見えている範囲を知らせる。出ていなければ null。
 * iPhone のキーボードは固定・sticky の配置を変えないので、置き場所を合わせる部品で使う
 */
export function watchKeyboard(onChange: (view: KeyboardView | null) => void): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  let height = 0;
  let reported = 0;
  let moved = false;
  const update = () => {
    // 指で拡大しているときと、バーの伸び縮み程度の差は、キーボードではない。
    // innerHeight は、ページの下端を越えてずれると一緒に縮むので使わない
    const open = vv.scale === 1 && document.documentElement.clientHeight - vv.height > 120;
    if (!open) {
      height = reported = 0;
      onChange(null);
      return;
    }
    if (vv.height !== reported) {
      // Safari は正しい高さのすぐ後に 100px 大きい値を届けることがあるので、小さい方を使い続ける。
      // 欄を移ったときは、キーボードの種類が変わったと見て選び直す
      height = height && !moved ? Math.min(height, vv.height) : vv.height;
      reported = vv.height;
      moved = false;
    }
    onChange({ top: vv.offsetTop, height });
  };
  const onFocus = () => {
    moved = true;
  };
  update();
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  document.addEventListener('focusin', onFocus);
  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
    document.removeEventListener('focusin', onFocus);
  };
}
