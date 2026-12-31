import { useSyncExternalStore } from 'react';

/** 開いているウィンドウの並び (後に開いたものが上)。Esc と Tab はいちばん上のものだけが扱う */
let stack: HTMLElement[] = [];
const listeners = new Set<() => void>();

const setStack = (next: HTMLElement[]) => {
  stack = next;
  document.documentElement.classList.toggle('sheet-open', stack.length > 0);
  // いちばん上のウィンドウの後ろは、触れず読み上げもしない (ウィンドウは #root の外の body に描いている)
  document.getElementById('root')?.toggleAttribute('inert', stack.length > 0);
  stack.forEach((el, i) => el.parentElement?.toggleAttribute('inert', i < stack.length - 1));
  listeners.forEach((fn) => fn());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const pushSheet = (el: HTMLElement) => setStack([...stack, el]);
export const popSheet = (el: HTMLElement) => setStack(stack.filter((x) => x !== el));

/** いちばん上に開いているウィンドウ。無ければ undefined */
export const topSheet = (): HTMLElement | undefined => stack[stack.length - 1];

/** topSheet と同じもの。変わったら描き直す (操作の結果を、その中に出すために使う) */
export const useTopSheet = () => useSyncExternalStore(subscribe, topSheet);
