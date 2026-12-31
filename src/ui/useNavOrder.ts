import { RefObject, useEffect } from 'react';
import { isImeKey } from './ime';

/**
 * 表の中の入力欄を、並び (DOM) の順ではなく data-nav-order の順に移動させる。
 * 表は行ごとに並ぶので、そのままだと Tab や iOS のキーボードの ∧∨ が Z 字に動く。
 * 列ごとに縦へ入れていく表で、移動も列ごとの縦の順にするために使う。
 *
 * - PC の Tab / Shift+Tab: キーを受けて、順番の次 (前) の欄へ移す
 * - iOS の ∧∨: キーイベントが来ず、ブラウザが並びの隣の欄へフォーカスを移す。
 *   欄へ移ったところで、元の欄から見た順番の次 (前) の欄へ移し直す
 * - タップ・クリックで入った欄はそのまま (移し直さない)
 * - 押せない欄 (disabled) は飛ばす。順番の最後で Tab を押すと、表の外へ出る
 *
 * data-nav-order は数の並び ("0 3 1" のように空白区切り) で、左から順に比べる。
 */
export function useNavOrder(containerRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const key = (el: Element) => (el.getAttribute('data-nav-order') ?? '').split(' ').map(Number);
    const compare = (a: number[], b: number[]) => {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] ?? 0) - (b[i] ?? 0);
        if (d !== 0) return d;
      }
      return 0;
    };
    /** 移動できる欄。順番に並べたものと、並び (DOM) のままのもの */
    const fields = () => {
      const inDom = Array.from(container.querySelectorAll<HTMLInputElement>('input[data-nav-order]')).filter(
        (el) => !el.disabled,
      );
      return { inDom, ordered: [...inDom].sort((a, b) => compare(key(a), key(b))) };
    };
    const isField = (el: EventTarget | null): el is HTMLInputElement =>
      el instanceof HTMLInputElement && el.hasAttribute('data-nav-order') && container.contains(el);

    // 移し直している最中のフォーカスは、もう一度移し直さない
    let moving = false;
    const moveTo = (el: HTMLElement) => {
      moving = true;
      try {
        el.focus();
      } finally {
        moving = false;
      }
    };
    // タップ・クリックで入った欄は移し直さない。iOS ではフォーカスがポインターを離したあとに来るので、
    // 直前に押した場所がその欄 (を包む枠) かで見分ける
    let pressed: { el: Element; at: number } | null = null;
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Element) pressed = { el: e.target, at: performance.now() };
    };
    const pressedOn = (field: HTMLInputElement) => {
      const p = pressed;
      pressed = null;
      if (!p || performance.now() - p.at > 1500) return false;
      const cell = field.closest('td, th') ?? field;
      return cell.contains(p.el) || p.el.contains(field);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || isImeKey(e) || e.altKey || e.ctrlKey || e.metaKey || !isField(e.target)) return;
      const { inDom, ordered } = fields();
      const next = ordered[ordered.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
      if (!next) {
        // 順番の最後が並びの最後とは限らない。並びの最後からブラウザに任せないと、また表の中へ入る
        if (!e.shiftKey) moveTo(inDom[inDom.length - 1]);
        return;
      }
      e.preventDefault();
      moveTo(next);
    };

    // iOS の ∧∨ は、こちらが移し直したあとで、もう一度並びの隣へフォーカスを戻してくる。
    // しばらくは、その欄へ戻されたら順番の欄へ移し直す
    let redirect: { wrong: HTMLInputElement; right: HTMLInputElement; until: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const moveLater = (el: HTMLElement) => {
      clearTimeout(timer);
      // フォーカスの処理の途中で移すと、ブラウザの動きに上書きされるので、終わってから移す
      timer = setTimeout(() => moveTo(el), 0);
    };

    // iOS の ∧∨ は横に隠れた欄へは進まない。列のいちばん下に来たら、次の列も見えるところまで表を送る
    const showNextColumn = (el: HTMLInputElement) => {
      const { ordered } = fields();
      const next = ordered[ordered.indexOf(el) + 1];
      const box = el.closest('.table-wrap');
      if (!next || !box || !window.matchMedia('(pointer: coarse)').matches) return;
      box.scrollLeft += Math.max(0, next.getBoundingClientRect().right - box.getBoundingClientRect().right);
    };

    const onFocusIn = (e: FocusEvent) => {
      const to = e.target;
      const from = e.relatedTarget;
      if (isField(to)) showNextColumn(to);
      if (moving || !isField(to)) return;
      if (pressedOn(to)) {
        redirect = null;
        return;
      }
      if (redirect && performance.now() < redirect.until) {
        if (to === redirect.wrong) moveLater(redirect.right);
        if (to === redirect.wrong || to === redirect.right) return;
      }
      redirect = null;
      if (!isField(from)) return;
      const { inDom, ordered } = fields();
      const fromAt = inDom.indexOf(from);
      if (fromAt < 0) return;
      // iOS は横に隠れた欄を飛ばすので、並びの隣とは限らない。前後だけを見る
      const next = ordered[ordered.indexOf(from) + (inDom.indexOf(to) > fromAt ? 1 : -1)];
      if (!next || next === to) return;
      redirect = { wrong: to, right: next, until: performance.now() + 600 };
      moveLater(next);
    };

    container.addEventListener('pointerdown', onPointer, true);
    // 長押しでは、離してからフォーカスが来る
    container.addEventListener('pointerup', onPointer, true);
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('focusin', onFocusIn);
    return () => {
      container.removeEventListener('pointerdown', onPointer, true);
      container.removeEventListener('pointerup', onPointer, true);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('focusin', onFocusIn);
      clearTimeout(timer);
    };
  }, [containerRef]);
}
