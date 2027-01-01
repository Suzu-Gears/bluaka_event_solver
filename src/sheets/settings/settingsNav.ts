import { useSyncExternalStore } from 'react';

/**
 * 設定の画面を開いているか。履歴に 1 つ積むので、端末の「戻る」で元の画面に戻る。
 * URL は変えない (読み込み直しても、履歴に残った印から同じ画面を開く)
 */
const MARK = 'settings';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

const isOpen = () => (history.state as { screen?: string } | null)?.screen === MARK;

/** 戻っている途中か。続けて押されても、2 つ戻ってアプリの外へ出ないようにする */
let leaving = false;

window.addEventListener('popstate', () => {
  leaving = false;
  emit();
});

export function openSettings(): void {
  if (isOpen()) return;
  // 元の画面の位置はそのまま残るので、戻ったときにブラウザに動かさせない
  history.scrollRestoration = 'manual';
  history.pushState({ screen: MARK }, '');
  emit();
}

export function closeSettings(): void {
  if (!isOpen() || leaving) return;
  leaving = true;
  history.back();
}

export const useSettingsOpen = (): boolean =>
  useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, isOpen);
