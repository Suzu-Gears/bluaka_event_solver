import { useEffect, useState } from 'react';
import { formatDateTime } from '../model/time';
import { EventDoc } from '../model/types';
import { SyncStatus, useSyncStatus } from '../sync/engine';
import { appUpdater } from '../update/appUpdate';
import { useAppUpdate } from '../update/useAppUpdate';
import SettingsPages, { SettingsEntry } from './settings/SettingsPages';
import RepairPage, { useCanRepair } from './settings/RepairPage';
import ShortcutPage from './settings/ShortcutPage';
import SyncPage, { PHASES } from './settings/SyncPage';
import TransferPage from './settings/TransferPage';
import VersionPage from './settings/VersionPage';
import { closeSettings, useSettingsOpen } from './settings/settingsNav';
import { useTask } from './settings/useTask';
import { shortcutPageText, transferText } from '../text';

/** 神名文字カウンター (別のアプリ) */
const SHINMEI_URL = 'https://bluaka-shinmei.pages.dev/';

interface Props {
  ev: EventDoc | null;
  /** 開いている項目のウィンドウ */
  item: string | null;
  onItem: (id: string | null) => void;
}

/** 設定。項目を選ぶと、その項目だけのウィンドウを開く */
export default function Settings({ ev, item, onItem }: Props) {
  const status = useSyncStatus();
  // 通信中に閉じて開き直しても続きが分かるよう、項目のウィンドウではなくここで持つ
  const { busy, run } = useTask();
  const [keyShown, setKeyShown] = useState(false);
  const canRepair = useCanRepair();
  const { available, offered, versionNote } = useAppUpdate();

  // 設定を開くたびに最新の情報にする (結果のメッセージは出さない)
  const open = useSettingsOpen() || item !== null;
  useEffect(() => {
    if (open && appUpdater.isPwa) void appUpdater.check();
  }, [open]);

  // 開き直したときに、同期コードが見えたままにならないように
  useEffect(() => {
    if (item === null) setKeyShown(false);
  }, [item]);

  const closeAll = () => {
    onItem(null);
    closeSettings();
  };

  const entries: SettingsEntry[] = [
    {
      id: 'sync',
      icon: 'sync',
      title: '同期',
      sub: syncSummary(status),
      bad: PHASES[status.phase].bad,
      body: <SyncPage status={status} busy={busy} run={run} keyShown={keyShown} onShowKey={setKeyShown} />,
    },
    {
      id: 'transfer',
      icon: 'list',
      title: 'イベントデータの共有',
      sub: transferText.summary,
      body: <TransferPage ev={ev} onDone={closeAll} />,
    },
    {
      id: 'version',
      icon: 'farm',
      title: 'バージョン',
      sub: versionNote,
      // 更新があるときは上に知らせが出る。出ない通常のタブでだけ、ここに印を付ける
      dot: available && !offered,
      body: <VersionPage />,
    },
    ...(canRepair
      ? [{ id: 'repair', icon: 'help', title: '困ったとき', sub: 'キャッシュクリア', body: <RepairPage /> }]
      : []),
    { id: 'shinmei', icon: 'shop', title: '神名文字を開く', sub: 'ほかのアプリ', href: SHINMEI_URL },
  ];
  // ショートカットには同期コードが要る
  if (status.key !== '') {
    entries.splice(1, 0, {
      id: 'shortcut',
      icon: 'phone',
      title: 'iPhoneのショートカット',
      sub: shortcutPageText.summary,
      body: <ShortcutPage syncKey={status.key} />,
    });
  }

  return <SettingsPages entries={entries} item={item} onItem={onItem} />;
}

function syncSummary({ phase, lastSyncAt }: SyncStatus): string {
  const { text } = PHASES[phase];
  return phase === 'idle' && lastSyncAt > 0 ? `${text} ${formatDateTime(lastSyncAt)}` : text;
}
