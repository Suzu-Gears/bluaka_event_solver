import { brokenData, dismissBroken, showToast, useStore } from '../store/store';
import { clipboardText, saveText } from '../text';
import Phrases from './Phrases';

interface Props {
  /** 同期が動いているか */
  synced: boolean;
  /** 設定の「アプリの更新」を開く */
  onOpenUpdate: () => void;
}

async function copyBroken() {
  try {
    await navigator.clipboard.writeText(brokenData());
    showToast(clipboardText.copied('元のデータ'));
  } catch {
    showToast(clipboardText.failed);
  }
}

/** 端末への保存がうまくいっていないときの知らせ。操作で消えるトーストと違い、直るまで残す */
export default function SaveNotice({ synced, onOpenUpdate }: Props) {
  const saveError = useStore((s) => s.saveError);
  const broken = useStore((s) => s.broken);

  if (saveError === 'newer') {
    return (
      <div className="notice error save-notice" role="alert">
        <p><Phrases text={saveText.newer} /></p>
        <button className="btn btn-act" onClick={onOpenUpdate}>
          更新を開く
        </button>
      </div>
    );
  }
  if (saveError === 'failed') {
    return (
      <div className="notice error save-notice" role="alert">
        <p>
          <Phrases text={synced ? saveText.failedSynced : saveText.failed} />
        </p>
      </div>
    );
  }
  if (broken) {
    return (
      <div className="notice error save-notice" role="alert">
        <p>
          <Phrases text={broken === 'all' ? saveText.brokenAll : saveText.brokenSome} />
        </p>
        <div className="btn-row">
          <button className="btn btn-act" onClick={() => void copyBroken()}>
            元のデータをコピー
          </button>
          <button className="btn btn-act" onClick={dismissBroken}>
            閉じる
          </button>
        </div>
      </div>
    );
  }
  return null;
}
