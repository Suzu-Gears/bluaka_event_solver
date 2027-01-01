import { useStore } from '../store/store';
import { saveText } from '../text';
import Phrases from './Phrases';

interface Props {
  /** 同期が動いているか */
  synced: boolean;
}

/** 端末に保存できていないときの知らせ。操作で消えるトーストと違い、直るまで残す */
export default function SaveNotice({ synced }: Props) {
  if (!useStore((s) => s.saveFailed)) return null;
  return (
    <div className="notice error save-notice" role="alert">
      <p>
        <Phrases text={synced ? saveText.failedSynced : saveText.failed} />
      </p>
    </div>
  );
}
