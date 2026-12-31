import { showToast } from '../../store/store';
import { clipboardText } from '../../text';

/** クリップボードに写し、結果をトーストで知らせる。what は「同期コード」など */
export async function copyText(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(clipboardText.copied(what));
  } catch {
    showToast(clipboardText.failed);
  }
}
