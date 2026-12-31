import { useState } from 'react';
import { EventDoc } from '../../model/types';
import { exportEvent, importEvent } from '../../store/io';
import { showToast } from '../../store/store';
import HelpButton from '../../ui/HelpButton';
import Icon from '../../ui/Icon';
import Sheet from '../../ui/Sheet';
import SettingRow from './SettingRow';
import { copyText } from './copyText';
import { transferText } from '../../text';

/** イベントデータの共有 (コピーと読み込み)。読み込んだら onDone で設定を閉じる */
export default function TransferPage({ ev, onDone }: { ev: EventDoc | null; onDone: () => void }) {
  const [pasting, setPasting] = useState(false);
  return (
    <div className="list">
      {ev && (
        <SettingRow
          title="データをコピー"
          sub={<span className="shared-name">{`表示中の「${ev.meta.name || '(名前なし)'}」`}</span>}
          help={<HelpButton title="データをコピー" text={transferText.help} />}
        >
          <button className="btn btn-do" onClick={() => copyText(exportEvent(ev), 'イベントデータ')}>
            <Icon name="copy" size={16} />
            コピー
          </button>
        </SettingRow>
      )}
      <SettingRow title="データを読み込む" sub={transferText.receive}>
        <button className="btn btn-do" onClick={() => setPasting(true)}>
          <Icon name="paste" size={16} />
          貼り付け
        </button>
      </SettingRow>
      {pasting && <PasteEventSheet onClose={() => setPasting(false)} onDone={onDone} />}
    </div>
  );
}

function PasteEventSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const load = () => {
    try {
      const name = importEvent(text);
      showToast(transferText.received(name));
      onDone();
    } catch (e) {
      showToast(e instanceof Error ? e.message : transferText.failed);
    }
  };
  return (
    <Sheet
      open
      title="データを読み込む"
      onClose={onClose}
      footer={
        <button className="btn btn-primary" disabled={!text.trim()} onClick={load}>
          新しいイベントにする
        </button>
      }
    >
      <textarea
        aria-label="イベントデータ"
        className="paste-area"
        value={text}
        placeholder="コピーしたデータを貼り付け"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
    </Sheet>
  );
}
