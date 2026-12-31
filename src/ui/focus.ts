import { MouseEvent } from 'react';
import { topSheet } from './sheetStack';

/**
 * フォーカスを to に移す。to が無い・消えた・押せないときは、いちばん上のウィンドウ、それも無ければ画面の中身へ。
 * 行き先を決めないと body に落ち、キーボードと読み上げが画面の先頭からやり直しになる
 */
export function focusOr(to?: Element | null): void {
  if (to instanceof HTMLElement && to.isConnected) to.focus({ preventScroll: true });
  keepFocus();
}

/** 押したものが消えてフォーカスが body に落ちていたら、いちばん上のウィンドウか画面の中身へ移す */
export function keepFocus(): void {
  if (document.activeElement && document.activeElement !== document.body) return;
  (topSheet() ?? document.querySelector('main'))?.focus({ preventScroll: true });
}

/**
 * 押したものや打っていた行が描き直しで消えて、フォーカスが body に落ちたら、pick の返すものへ移す。
 * 別の所へ移っていたら、そのままにする
 */
export function refocusLost(pick: () => Element | null | undefined): void {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const to = pick();
    focusOr(to);
    // 指で操作しているときは、見ている位置を動かさない
    if (to?.matches(':focus-visible')) to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

/**
 * 行のどこを押しても開く所で、開く前に行の中のボタンへフォーカスする
 * (ウィンドウを閉じたときに、開いた行へ戻れるように)
 */
export function focusRowButton(e: MouseEvent<HTMLElement>): void {
  const pressed = (e.target as Element).closest('button');
  (pressed ?? e.currentTarget.querySelector('button'))?.focus({ preventScroll: true });
}
