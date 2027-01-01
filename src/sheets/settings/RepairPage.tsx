import { useEffect, useState } from 'react';
import Phrases from '../../ui/Phrases';
import { appUpdater, clearCaches } from '../../update/appUpdate';
import SettingRow from './SettingRow';
import { updateText } from '../../text';

const { messages, isPwa } = appUpdater;

/** 「困ったとき」を出すか。通常のタブでは、キャッシュが残っている (過去に PWA で開いた) ときだけ出す */
export function useCanRepair(): boolean {
  const [can, setCan] = useState(isPwa);
  useEffect(() => {
    if (!isPwa) void appUpdater.hasServiceWorkerOrCaches().then(setCan);
  }, []);
  return can;
}

/** 困ったとき。表示がおかしいときに、アプリのファイルを取り直す */
export default function RepairPage() {
  const [note, setNote] = useState('');
  const [clearing, setClearing] = useState(false);

  const clearCache = async () => {
    setClearing(true);
    setNote(messages.clearingCache);
    // PWA ではオフラインで起動できるよう、その場で SW を登録し直す (通常のタブは残骸の掃除なので登録しない)
    setNote((await clearCaches()) ? messages.cacheCleared : updateText.cacheOffline);
    setClearing(false);
  };

  return (
    <div className="list">
      <SettingRow
        title={<>表示が<wbr />おかしいとき</>}
        sub={<div role="status"><Phrases text={note || updateText.cache} /></div>}
      >
        <button className="btn btn-act" disabled={clearing} onClick={() => void clearCache()}>
          キャッシュクリア
        </button>
      </SettingRow>
    </div>
  );
}
