import { useEffect, useRef, useState } from 'react';
import { formatVersionLabel } from 'pwa-app-update';
import HelpButton from '../../ui/HelpButton';
import { appUpdater } from '../../update/appUpdate';
import { useAppUpdate } from '../../update/useAppUpdate';
import SettingRow from './SettingRow';
import { updateText } from '../../text';
import Phrases from '../../ui/Phrases';

const { messages, isPwa } = appUpdater;

/** 「更新を確認」が「更新を適用」に変わった直後は、続けて押した分を受け付けない */
const GUARD = 500;

/** 題は messages.latestVersion と同じ。幅の狭い画面で「バージョ/ン」と折れないようにする */
const LATEST_TITLE = <>最新の<wbr />バージョン</>;

/** 更新の状態を短く言う (設定の目次に出す) */
export function useUpdateState(): string {
  const { available, latest, checked } = useAppUpdate();
  if (!isPwa) return updateText.auto;
  if (available) return messages.badgeLabel;
  if (latest) return updateText.latest;
  return checked ? messages.latestUnknown : messages.latestChecking;
}

/** アプリの更新。PWA では手動で更新し、通常のタブでは起動時に自動で更新される */
export default function UpdatePage() {
  const update = useAppUpdate();
  const [showCache, setShowCache] = useState(isPwa);
  const [cacheNote, setCacheNote] = useState('');
  const [clearing, setClearing] = useState(false);
  const checkedAt = useRef(0);

  const check = async () => {
    await appUpdater.check({ showResult: true });
    checkedAt.current = Date.now();
  };
  // 成功するとリロードされる。失敗の文言は状態の note に入る
  const apply = () => {
    if (Date.now() - checkedAt.current >= GUARD) void appUpdater.apply();
  };

  // 通常のタブでもキャッシュが残っている (過去に PWA で開いた) ときだけ消す手段を出す
  useEffect(() => {
    if (!isPwa) void appUpdater.hasServiceWorkerOrCaches().then(setShowCache);
  }, []);

  const clearCache = async () => {
    setClearing(true);
    setCacheNote(messages.clearingCache);
    // PWA ではオフラインで起動できるよう、その場で SW を登録し直す (通常のタブは残骸の掃除なので登録しない)
    await appUpdater.clearCaches();
    setCacheNote(messages.cacheCleared);
    setClearing(false);
  };

  const latest = update.latest
    ? formatVersionLabel(update.latest.appVersion, update.latest.version)
    : update.checked
      ? messages.latestUnknown
      : messages.latestChecking;

  return (
    <div className="list">
      <SettingRow
        title={messages.currentVersion}
        sub={appUpdater.runningVersionLabel}
        help={<HelpButton title={messages.sectionTitle} text={updateText.help} />}
      />
      {/* 開いたままの古いタブでは、読み込み直すまで変わらない */}
      {!isPwa && (
        <SettingRow title={LATEST_TITLE} sub={updateText.autoNote}>
          <button className="btn btn-do" onClick={() => location.reload()}>
            今すぐ更新
          </button>
        </SettingRow>
      )}
      {isPwa && (
        <SettingRow
          title={LATEST_TITLE}
          sub={
            <>
              <span>{latest}</span>
              <div role="status">{update.note}</div>
            </>
          }
        >
          {update.available ? (
            <button
              className="btn btn-primary"
              disabled={update.checking || update.applying}
              onClick={apply}
            >
              {messages.applyButton}
            </button>
          ) : (
            <button
              className="btn btn-do"
              disabled={update.checking || update.applying}
              onClick={() => void check()}
            >
              {messages.checkButton}
            </button>
          )}
        </SettingRow>
      )}
      {showCache && (
        <SettingRow
          title={<>表示が<wbr />おかしいとき</>}
          sub={<div role="status"><Phrases text={cacheNote || updateText.cache} /></div>}
        >
          <button className="btn btn-act" disabled={clearing} onClick={() => void clearCache()}>
            {messages.clearCacheButton}
          </button>
        </SettingRow>
      )}
    </div>
  );
}
