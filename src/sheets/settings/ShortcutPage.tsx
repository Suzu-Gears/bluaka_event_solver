import { formatKey } from '../../sync/client';
import HelpButton from '../../ui/HelpButton';
import Icon from '../../ui/Icon';
import SettingRow from './SettingRow';
import { copyText } from './copyText';
import { shortcutPageText } from '../../text';
import Phrases from '../../ui/Phrases';

/**
 * 配布している iPhone のショートカット (本番の /api/shortcut を呼ぶ)。
 * 同期コードは入っておらず、追加するときに「読み込み時の質問」で各自が入れる
 */
const SHORTCUT_LINK = 'https://www.icloud.com/shortcuts/bad3bf6c5cae4234abc5195a36dd23cb';

/** iPhone のショートカットの入手と、入れる同期コードのコピー。ボタンは手順の順に並べる */
export default function ShortcutPage({ syncKey }: { syncKey: string }) {
  return (
    <div className="list">
      <SettingRow
        title="使い始めるまで"
        help={<HelpButton title="iPhoneのショートカット" text={shortcutPageText.help} />}
        stacked
      >
        <ol className="setting-steps">
          {shortcutPageText.steps.map((step) => (
            <li key={step}>
              <Phrases text={step} />
            </li>
          ))}
        </ol>
        <div className="btn-row">
          <button type="button" className="btn btn-act btn-block" onClick={() => copyText(formatKey(syncKey), '同期コード')}>
            <Icon name="copy" size={18} />
            同期コードをコピー
          </button>
          <a className="btn btn-do btn-block" href={SHORTCUT_LINK} target="_blank" rel="noopener noreferrer">
            ショートカットを開く
          </a>
        </div>
      </SettingRow>
    </div>
  );
}
