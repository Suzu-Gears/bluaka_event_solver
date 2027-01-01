import Phrases from '../../ui/Phrases';
import { appUpdater } from '../../update/appUpdate';
import { useAppUpdate } from '../../update/useAppUpdate';

const { messages } = appUpdater;

/** 設定の一番上に出す、新しいバージョンの知らせ。無ければ何も出さない */
export default function UpdateCard() {
  const { offered, applying, latest, note } = useAppUpdate();
  if (!offered) return null;
  return (
    <div className="list-row update-card">
      <div>
        <p role="status">
          <Phrases text={!note || note === messages.available ? messages.badgeLabel : note} />
        </p>
        {/* 番号を変えずに出し直したときは、同じ番号が並ぶので出さない */}
        {latest?.appVersion && latest.appVersion !== __APP_VERSION__ && (
          <p>
            {__APP_VERSION__} → {latest.appVersion}
          </p>
        )}
      </div>
      {/* 成功するとリロードされ、失敗の文言は note に入る */}
      <button className="btn btn-primary" disabled={applying} onClick={() => void appUpdater.apply()}>
        更新する
      </button>
    </div>
  );
}
