import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ToastState, dismissToast, undo, useStore } from '../store/store';
import { keepFocus } from './focus';
import { useTopSheet } from './sheetStack';
import Phrases from './Phrases';

/** 上部バーの下に伸びる帯の高さ (styles/shell.css の .toast と合わせる) */
const RIBBON_H = 44;

/**
 * 操作の結果を帯で出す。「元に戻す」が付いたものは押せば取り消せる。
 * ふだんは上部バーの下に、ウィンドウが開いているあいだは、いちばん上のウィンドウの見出しの下に出す
 * (後ろの画面は inert で押せず、画面の下はキーボードに隠れるので)。
 * どちらも、見えている中身の位置を動かさずに出し入れする
 */
export default function Toast() {
  const toast = useStore((s) => s.toast);
  const shown = toast !== null;
  const slot = useTopSheet()?.querySelector<HTMLElement>('.sheet-note') ?? null;
  // 出したときの位置合わせの戻し方。出す場所が変わったら、前の場所を戻してから新しい場所で合わせる
  const restore = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    restore.current?.();
    restore.current = shown ? (slot ? holdSheet(slot) : holdPage()) : null;
  }, [shown, slot]);

  const spoken = useSpoken(toast, slot);
  const live = slot?.querySelector('[role="status"]');
  return (
    <>
      {/* 読み上げの領域は常に置いておき、文だけを入れ替える (領域ごと差し込むと読まれないことがある) */}
      <div className="sr-only" role="status">
        {!live && spoken}
      </div>
      {live && createPortal(spoken, live)}
      {toast && place(<Ribbon key={toast.id} toast={toast} />, slot)}
    </>
  );
}

const place = (node: ReactNode, slot: HTMLElement | null) => (slot ? createPortal(node, slot) : node);

/**
 * ページの上の余白を帯の高さだけ増やし、同じだけスクロールをずらす。
 * 見えている中身の位置は動かず、上にスクロールすれば帯の下になった部分も見て触れる
 */
function holdPage() {
  const root = document.documentElement;
  const y = window.scrollY;
  root.style.setProperty('--ribbon-h', `${RIBBON_H}px`);
  window.scrollTo(0, y + RIBBON_H);
  // ページが短いとずらせないことがあるので、実際にずれた分を戻す
  const shifted = window.scrollY - y;
  return () => {
    const now = window.scrollY;
    root.style.removeProperty('--ribbon-h');
    window.scrollTo(0, now - shifted);
  };
}

/**
 * ウィンドウは、余裕があれば上へ伸びて帯の場所を空ける (window.css)。
 * 伸びきれずに中身が下がった分は、中身のスクロールで打ち消す
 */
function holdSheet(slot: HTMLElement) {
  const body = slot.nextElementSibling as HTMLElement | null;
  const first = body?.firstElementChild;
  const last = body?.lastElementChild;
  if (!body || !first || !last) return null;
  const top = () => first.getBoundingClientRect().top;
  slot.hidden = true;
  const before = top();
  slot.hidden = false;
  let y = body.scrollTop;
  const moved = top() - before;
  body.scrollTop = y + moved;
  const rest = top() - before;
  if (rest > 0.5) {
    // 中身が短くて送りきれないときは、足りない分だけ下に余白を足す
    const pad = parseFloat(getComputedStyle(body).paddingBottom);
    const empty = body.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom - pad;
    body.style.paddingBottom = `${pad + Math.max(0, empty) + rest}px`;
    body.scrollTop += rest;
  }
  const shifted = body.scrollTop - y;
  y = body.scrollTop;
  // 帯が消えると、下端の近くではブラウザが先にスクロールを詰めるので、消える前の位置を控えておく
  const track = () => {
    y = body.scrollTop;
  };
  body.addEventListener('scroll', track, { passive: true });
  return () => {
    body.removeEventListener('scroll', track);
    body.style.paddingBottom = '';
    body.scrollTop = y - shifted;
  };
}

/** 読み上げの領域に入れる文。いったん空にしてから入れ、同じ文が続いても読まれるようにする */
function useSpoken(toast: ToastState | null, slot: HTMLElement | null): string {
  const [spoken, setSpoken] = useState('');
  const done = useRef<number | null>(null);
  useEffect(() => {
    setSpoken('');
    // 読んだ後にウィンドウが閉じて場所が変わっても、もう一度は読まない
    if (!toast || done.current === toast.id) return;
    const timer = setTimeout(() => {
      done.current = toast.id;
      setSpoken(toast.message);
    }, 100);
    return () => clearTimeout(timer);
  }, [toast, slot]);
  return spoken;
}

function Ribbon({ toast }: { toast: ToastState }) {
  // フォーカスかポインターがあるあいだは消さない (読んでいる途中や、押そうとしたところで消えないように)
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const held = focused || hovered;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (held) return;
    // 「元に戻す」は上部のボタンでも使えるので、長くは残さない (読んで押せるだけの長さにする)
    const timer = setTimeout(() => dismissToast(toast.id), toast.undo ? 5000 : 3500);
    return () => clearTimeout(timer);
  }, [toast, held]);

  // 「元に戻す」を押すと帯が入れ替わるので、フォーカスを失わないように移す
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el?.contains(document.activeElement)) requestAnimationFrame(keepFocus);
    };
  }, []);

  return (
    <div
      ref={box}
      className="toast"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <span className="toast-msg">
        <Phrases text={toast.message} />
      </span>
      {toast.undo && (
        <button className="toast-undo" onClick={() => undo()}>
          元に戻す
        </button>
      )}
    </div>
  );
}
