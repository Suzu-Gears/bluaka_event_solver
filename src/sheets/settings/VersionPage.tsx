import { formatVersionLabel } from 'pwa-app-update';
import HelpButton from '../../ui/HelpButton';
import Phrases from '../../ui/Phrases';
import { appUpdater } from '../../update/appUpdate';
import { useAppUpdate } from '../../update/useAppUpdate';
import SettingRow from './SettingRow';
import { UpdateButton } from './UpdateCard';
import { updateText } from '../../text';

const { messages, isPwa } = appUpdater;

/** 題は messages.latestVersion と同じ。幅の狭い画面で「バージョ/ン」と折れないようにする */
const LATEST_TITLE = <>最新の<wbr />バージョン</>;

/** バージョン。PWA では手動で更新し、通常のタブでは起動時に自動で更新される */
export default function VersionPage() {
  const update = useAppUpdate();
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
        help={<HelpButton title="バージョン" text={updateText.help} />}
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
        <SettingRow title={LATEST_TITLE} sub={<span>{latest}</span>}>
          {update.offered ? (
            <UpdateButton />
          ) : (
            <button
              className="btn btn-do"
              disabled={update.checking}
              onClick={() => void appUpdater.check({ showResult: true })}
            >
              {messages.checkButton}
            </button>
          )}
        </SettingRow>
      )}
      {/* 読み上げは、先に置いてある所に文が入ったときだけ働くので、空でも置く */}
      {isPwa && (
        <p role="status" className="update-note">
          <Phrases text={update.note} />
        </p>
      )}
    </div>
  );
}
