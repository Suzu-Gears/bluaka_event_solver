import { useMemo, useState } from 'react';
import { EventDoc } from '../model/types';
import { parseShopTable, shopTotal } from '../model/shop';
import { addShopEntries } from '../store/actions';
import Sheet from '../ui/Sheet';
import { fmt } from '../ui/format';
import { pasteShopText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  itemId: string | null;
  onClose: () => void;
}

const PLACEHOLDER = `景品名\t単価\t在庫
百科事典\t200\t10
ストリートオブヤンキー1巻\t300\t1
初級レポートx5\t1\t90`;

/** 攻略 Wiki やスプレッドシートの交換所の表を貼り付けて取り込む */
export default function PasteShopSheet({ ev, itemId, onClose }: Props) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => parseShopTable(text), [text]);
  const item = ev.items.find((i) => i.id === itemId);
  if (!item) return null;

  const entries = parsed.entries;

  const submit = (replace: boolean) => {
    addShopEntries(item.id, entries, replace);
    setText('');
    onClose();
  };

  return (
    <Sheet
      open
      title={`${item.name}の交換所`}
      onClose={onClose}
      footer={
        <>
          {item.shop.length > 0 && (
            <button className="btn btn-act" onClick={() => submit(false)} disabled={!entries.length}>
              後ろに追加
            </button>
          )}
          <button
            className="btn btn-primary"
            onClick={() => submit(true)}
            disabled={!entries.length}
          >
            {item.shop.length > 0 ? '入れ替える' : '取り込む'}
          </button>
        </>
      }
    >
      <p className="help">
        <Phrases text={pasteShopText.guide} />
      </p>
      <textarea
        aria-label="貼り付ける交換所の表"
        className="paste-area"
        value={text}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
      {parsed.entries.length > 0 && (
        <p className="help">
          <Phrases
            text={pasteShopText.read(
              parsed.entries.length,
              parsed.skipped,
              fmt(shopTotal(entries.map((e) => ({ ...e, all: e.stock > 0 })))),
            )}
          />
        </p>
      )}
      {parsed.entries.length === 0 && text.trim() !== '' && (
        <div className="notice" role="status">
          <div>
            <b>{pasteShopText.unreadable}</b>
            <p><Phrases text={pasteShopText.unreadableHint} /></p>
          </div>
        </div>
      )}
    </Sheet>
  );
}
