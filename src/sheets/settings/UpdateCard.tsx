import Phrases from '../../ui/Phrases';
import { useShownGuard } from '../../ui/useShownGuard';
import { appUpdater } from '../../update/appUpdate';
import { useAppUpdate } from '../../update/useAppUpdate';

const { messages } = appUpdater;

/** 新しいバージョンに替えるボタン。成功するとリロードされ、失敗の文言は状態の note に入る */
export function UpdateButton() {
  const { applying } = useAppUpdate();
  // 「更新を確認」を押していた所に、このボタンが出る
  const ready = useShownGuard();
  return (
    <button
      className="btn btn-primary"
      disabled={applying}
      onClick={() => ready() && void appUpdater.apply()}
    >
      更新する
    </button>
  );
}

/** 設定の一番上に出す、新しいバージョンの知らせ。無ければ何も出さない */
export default function UpdateCard() {
  const { offered, note } = useAppUpdate();
  if (!offered) return null;
  return (
    <div className="list-row update-card">
      <p role="status">
        <Phrases text={!note || note === messages.available ? messages.badgeLabel : note} />
      </p>
      <UpdateButton />
    </div>
  );
}
