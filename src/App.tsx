import { KeyboardEvent, useEffect, useState } from 'react';
import { focusOr, keepFocus } from './ui/focus';
import { TabId, canUndo, setTab, undo, undoLabel, useActiveEvent, useStore } from './store/store';
import { usePlanCheck } from './screens/usePlanCheck';
import { SyncPhase, startSyncEngine, useSyncStatus } from './sync/engine';
import { appUpdater } from './update/appUpdate';
import { useAppUpdate } from './update/useAppUpdate';
import Icon, { IconName } from './ui/Icon';
import SaveNotice from './ui/SaveNotice';
import Toast from './ui/Toast';
import StagesScreen from './screens/StagesScreen';
import { STAGE_CARD_ID } from './screens/stages/StageCard';
import TargetScreen from './screens/TargetScreen';
import FarmScreen from './screens/FarmScreen';
import EventSheet, { EventPage } from './sheets/EventSheet';
import Settings from './sheets/Settings';
import { openSettings } from './sheets/settings/settingsNav';
import { syncText } from './text';

const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: 'stages', label: 'ステージ', icon: 'stages' },
  { id: 'target', label: '目標', icon: 'target' },
  { id: 'farm', label: '周回', icon: 'farm' },
];

type ShownPhase = Exclude<SyncPhase, 'off'>;

const SYNC_ICON: Record<ShownPhase, IconName> = {
  idle: 'cloudOk',
  syncing: 'cloud',
  error: 'cloudErr',
  offline: 'cloudOff',
  unauthorized: 'cloudErr',
};

/** 左右の矢印キーで隣のタブへ移る (端まで行ったら反対の端へ) */
function moveTab(e: KeyboardEvent<HTMLElement>) {
  const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (dir === 0) return;
  e.preventDefault();
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const next = (tabs.indexOf(e.target as HTMLElement) + dir + tabs.length) % tabs.length;
  tabs[next].focus();
  setTab(TABS[next].id);
}

/**
 * 画面の中のボタンからタブを移る。押したボタンは画面ごと消えるので、フォーカスを新しい画面に移す。
 * toStages なら、下に隠れているステージのカードまで送る
 * (数字の欄にはフォーカスしない。iPhone でキーボードが出てしまうので)
 */
function goTab(tab: TabId, toStages = false) {
  setTab(tab);
  requestAnimationFrame(() => {
    const card = toStages ? document.getElementById(STAGE_CARD_ID) : null;
    if (!card) return keepFocus();
    card.scrollIntoView();
    focusOr(card);
  });
}

export default function App() {
  const ev = useActiveEvent();
  const tab = useStore((s) => s.local.tab);
  const undoable = useStore(canUndo);
  const undoName = useStore(undoLabel);
  const sync = useSyncStatus();
  const updateAvailable = useAppUpdate().available;
  // 計画を立てた後に条件が変わり、計算し直すと結果が変わるときだけ「周回」タブに印を出す
  const planStale = usePlanCheck(ev) === 'changed';
  const [eventPage, setEventPage] = useState<EventPage | null>(null);
  /** 設定の、開いている項目のウィンドウ */
  const [settingsItem, setSettingsItem] = useState<string | null>(null);

  useEffect(() => {
    appUpdater.start();
    startSyncEngine();
  }, []);

  // タブを切り替えたら先頭から見せる
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, ev?.id]);

  return (
    <div className="app">
      {/* main より先に置く (開いている間、フォーカスの戻り先の main を設定の画面にするため) */}
      <Settings ev={ev} item={settingsItem} onItem={setSettingsItem} />
      <header className="topbar">
        <h1>
          <button className="event-switch" onClick={() => setEventPage('list')}>
            <span className="event-name">{ev?.meta.name || 'イベント'}</span>
            <Icon name="down" size={18} strokeWidth={3} />
          </button>
        </h1>
        <button
          className="icon-btn"
          onClick={() => undo()}
          disabled={!undoable}
          aria-label={undoName ? `元に戻す: ${undoName}` : '元に戻す'}
          title={undoName ? `元に戻す: ${undoName}` : '元に戻す'}
        >
          <Icon name="undo" size={24} strokeWidth={2.4} />
        </button>
        {/* 同期を使っていないときは出さない (斜線の雲がエラーに見えるので) */}
        {sync.phase !== 'off' && (
          <button
            className="icon-btn sync-btn"
            data-phase={sync.phase}
            onClick={() => setSettingsItem('sync')}
            aria-label={`同期: ${syncText.phase[sync.phase]} (同期の設定を開く)`}
            title={syncText.phase[sync.phase]}
          >
            <Icon name={SYNC_ICON[sync.phase]} size={26} />
          </button>
        )}
        <button
          className="icon-btn badge-host"
          onClick={openSettings}
          aria-label={updateAvailable ? `設定 (${appUpdater.messages.badgeLabel})` : '設定'}
        >
          <Icon name="gear" size={24} />
          {updateAvailable && <span className="badge-dot" aria-hidden />}
        </button>
      </header>

      <SaveNotice synced={sync.phase === 'idle' || sync.phase === 'syncing'} onOpenUpdate={() => (appUpdater.isPwa ? openSettings() : setSettingsItem('version'))} />

      {/* tabIndex は、フォーカスの戻り先が無くなったときに受けるため (ui/focus.ts) */}
      <main tabIndex={-1}>
        <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
          {ev && tab === 'stages' && <StagesScreen ev={ev} />}
          {ev && tab === 'target' && <TargetScreen ev={ev} />}
          {/* イベントが変わったら作り直す (開いていた記録や結果のウィンドウを、別のイベントに持ち越さない) */}
          {ev && tab === 'farm' && (
            <FarmScreen key={ev.id} ev={ev} onGo={goTab} onEditPeriod={() => setEventPage('edit')} />
          )}
        </div>
      </main>

      <div className="tabbar" role="tablist" aria-label="画面" onKeyDown={moveTab}>
        {TABS.map((t) => (
          <button
            key={t.id}
            className="tab"
            role="tab"
            id={`tab-${t.id}`}
            aria-controls="tab-panel"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            <span className="tab-icon">
              <Icon name={t.icon} size={24} strokeWidth={2.2} />
              {t.id === 'farm' && planStale && <span className="badge-dot" role="img" aria-label="計画の更新が必要" />}
            </span>
            {t.label}
          </button>
        ))}
      </div>

      <Toast />
      <EventSheet ev={ev} page={eventPage} onPage={setEventPage} />
    </div>
  );
}
