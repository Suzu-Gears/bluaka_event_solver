import { ReactNode } from 'react';
import Icon, { IconName } from '../../ui/Icon';
import Phrases from '../../ui/Phrases';

interface Props {
  icon?: IconName;
  title: ReactNode;
  /** 題の横の「?」 */
  help?: ReactNode;
  /** 題の下の短い説明や、いまの状態 */
  sub?: ReactNode;
  /** うまくいっていない (赤くする) */
  bad?: boolean;
  /** ボタンや欄を、右ではなく下に置く */
  stacked?: boolean;
  /** 操作 (ボタンや欄) */
  children?: ReactNode;
}

/** 設定の 1 項目。左に題と説明、右に小さいボタン (ゲームの「音声一覧」の行と同じ並び) */
export default function SettingRow({ icon, title, help, sub, bad, stacked, children }: Props) {
  return (
    <div className={`list-row setting-row${stacked ? ' stacked' : ''}${bad ? ' bad' : ''}`}>
      {icon && <Icon name={icon} size={26} />}
      <div className="main">
        <div className="title">
          <h3>{title}</h3>
          {help}
        </div>
        {sub && <div className="sub">{typeof sub === 'string' ? <Phrases text={sub} /> : sub}</div>}
      </div>
      {children}
    </div>
  );
}
