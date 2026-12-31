import { ReactNode, useEffect, useState } from 'react';
import { formatDateTime } from '../model/time';
import { EventDoc } from '../model/types';
import { SyncStatus, useSyncStatus } from '../sync/engine';
import Icon, { IconName } from '../ui/Icon';
import Sheet from '../ui/Sheet';
import { appUpdater } from '../update/appUpdate';
import { useAppUpdate } from '../update/useAppUpdate';
import ShortcutPage from './settings/ShortcutPage';
import SyncPage, { PHASES } from './settings/SyncPage';
import TransferPage from './settings/TransferPage';
import UpdatePage, { useUpdateState } from './settings/UpdatePage';
import { useTask } from './settings/useTask';
import { shortcutPageText, transferText } from '../text';

type PageId = 'sync' | 'shortcut' | 'transfer' | 'update';
/** 神名文字カウンター (別のアプリ) */
const SHINMEI_URL = 'https://bluaka-shinmei.pages.dev/';

/** 設定で開く所。index は目次 */
export type SettingsPage = 'index' | PageId;

interface Props {
  ev: EventDoc | null;
  /** 開く所。null なら閉じている。目次を通さずに項目を開いたときは、× で設定ごと閉じる */
  page: SettingsPage | null;
  onClose: () => void;
}

interface Entry {
  id: PageId;
  icon: IconName;
  title: string;
  /** いまの状態か、何ができるか */
  sub: string;
  /** うまくいっていない (赤くする) */
  bad?: boolean;
  /** 知らせがある */
  dot?: boolean;
  body: ReactNode;
}

/** 設定。目次から選ぶと、その項目だけのウィンドウを重ねて開く */
export default function SettingsSheet({ ev, page, onClose }: Props) {
  const status = useSyncStatus();
  // 通信中に閉じて開き直しても続きが分かるよう、項目のウィンドウではなくここで持つ
  const { busy, run } = useTask();
  const [keyShown, setKeyShown] = useState(false);
  const [picked, setPicked] = useState<PageId | null>(null);
  const updateState = useUpdateState();
  const updateAvailable = useAppUpdate().available && appUpdater.isPwa;

  // 設定を開くたびに最新の情報にする (結果のメッセージは出さない)
  const open = page !== null;
  useEffect(() => {
    if (open && appUpdater.isPwa) void appUpdater.check();
  }, [open]);

  const entries: Entry[] = [
    {
      id: 'sync',
      icon: 'sync',
      title: '端末間の同期',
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
      id: 'update',
      icon: 'farm',
      title: appUpdater.messages.sectionTitle,
      sub: updateState,
      dot: updateAvailable,
      body: <UpdatePage />,
    },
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

  function closePage() {
    setPicked(null);
    // 開き直したときに、同期コードが見えたままにならないように
    setKeyShown(false);
    if (page !== 'index') onClose();
  }

  function closeAll() {
    closePage();
    onClose();
  }

  const current = entries.find((e) => e.id === (page === 'index' ? picked : page));
  return (
    <>
      <Sheet open={page === 'index'} title="設定" onClose={closeAll}>
        <div className="list">
          {entries.map((e) => (
            <button key={e.id} className={`list-row${e.bad ? ' bad' : ''}`} onClick={() => setPicked(e.id)}>
              <Row {...e} />
            </button>
          ))}
          <a className="list-row" href={SHINMEI_URL}>
            <Row icon="shop" title="神名文字を開く" sub="ほかのアプリ" />
          </a>
        </div>
      </Sheet>
      {current && open && (
        <Sheet key={current.id} open title={current.title} onClose={closePage}>
          {current.body}
        </Sheet>
      )}
    </>
  );
}

function Row({ icon, title, sub, dot }: Pick<Entry, 'icon' | 'title' | 'sub' | 'dot'>) {
  return (
    <>
      <span className="badge-host">
        <Icon name={icon} size={26} />
        {dot && <span className="badge-dot" aria-hidden />}
      </span>
      <span className="main">
        <span className="title">{title}</span> <span className="sub">{sub}</span>
      </span>
      <Icon name="right" size={18} strokeWidth={3} />
    </>
  );
}

function syncSummary({ phase, lastSyncAt }: SyncStatus): string {
  const { text } = PHASES[phase];
  return phase === 'idle' && lastSyncAt > 0 ? `${text} ${formatDateTime(lastSyncAt)}` : text;
}
