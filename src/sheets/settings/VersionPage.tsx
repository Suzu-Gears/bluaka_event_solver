import HelpButton from '../../ui/HelpButton';
import { appUpdater } from '../../update/appUpdate';
import SettingRow from './SettingRow';
import { updateText } from '../../text';

/** バージョン。見るだけで、更新は設定の一番上の知らせから行う (UpdateCard) */
export default function VersionPage() {
  return (
    <div className="list">
      <SettingRow
        title="アプリ"
        sub={appUpdater.runningVersionLabel}
        help={<HelpButton title="バージョン" text={updateText.help} />}
      />
      {/* 開いたままの古いタブでは、読み込み直すまで変わらない */}
      {!appUpdater.isPwa && (
        <SettingRow title={<>最新の<wbr />バージョン</>} sub={updateText.autoNote}>
          <button className="btn btn-do" onClick={() => location.reload()}>
            今すぐ更新
          </button>
        </SettingRow>
      )}
    </div>
  );
}
