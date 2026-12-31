import { useState } from 'react';
import { showToast } from '../../store/store';
import { keepFocus } from '../../ui/focus';

/** 通信する処理を実行する。失敗したら文言をトーストに出し、onError にも渡す */
export type RunTask = (task: () => Promise<unknown>, onError?: (error: unknown) => void) => Promise<void>;

/** 同期の操作を 1 つずつ実行する。実行中 (busy) はほかの操作のボタンを止める */
export function useTask(): { busy: boolean; run: RunTask } {
  const [busy, setBusy] = useState(false);
  const run: RunTask = async (task, onError) => {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      onError?.(e);
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      // 待つ間に押せなくしたボタンや、済んで消えた欄にあったフォーカスを、ウィンドウに戻す
      requestAnimationFrame(keepFocus);
    }
  };
  return { busy, run };
}
