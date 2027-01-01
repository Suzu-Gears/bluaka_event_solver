import { useRef, useState } from 'react';
import { EventDoc } from '../model/types';
import { COMMON_ITEMS, formationsNamedAfter } from '../model/bonus';
import { itemName } from '../model/derive';
import { addItem, deleteItem, moveItem, updateItem } from '../store/actions';
import Sheet from '../ui/Sheet';
import Icon from '../ui/Icon';
import TextInput from '../ui/TextInput';
import Segment from '../ui/Segment';
import ConfirmSheet from '../ui/ConfirmSheet';
import ItemDot from '../ui/ItemDot';
import { itemStyle } from '../ui/format';
import { afterIme, isImeKey } from '../ui/ime';
import { itemText } from '../text';

interface Props {
  ev: EventDoc;
  /** 編集するアイテムの ID。'new' なら追加 */
  target: string | 'new' | null;
  onClose: () => void;
}

/** ドロップボーナスが乗るか */
function BonusField({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="field">
      <span className="field-label">{itemText.bonus}</span>
      <Segment
        label="ドロップボーナス"
        options={[
          { value: 'on', label: 'あり' },
          { value: 'off', label: 'なし' },
        ]}
        value={value ? 'on' : 'off'}
        onChange={(v) => onChange(v === 'on')}
      />
    </div>
  );
}

export default function ItemSheet({ ev, target, onClose }: Props) {
  return target === 'new' ? (
    <AddItem ev={ev} onClose={onClose} />
  ) : (
    <EditItem ev={ev} id={target} onClose={onClose} />
  );
}

/** 追加。イベントの始めに何種類も入れるので、追加しても閉じずに続けて入れられるようにする */
function AddItem({ ev, onClose }: Omit<Props, 'target'>) {
  const [name, setName] = useState('');
  const [bonus, setBonus] = useState(true);
  const box = useRef<HTMLInputElement>(null);

  const submit = () => {
    // 変換の確定を待つ間に描き直されるので、欄の字をその場で読む
    const n = (box.current?.value ?? name).trim();
    if (!n) return;
    addItem(n, bonus);
    setName('');
    setBonus(true);
    box.current?.focus();
  };
  const common = COMMON_ITEMS.filter((c) => !ev.items.some((i) => i.name === c.name));

  return (
    <Sheet
      open
      title="アイテムを追加"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-act" onClick={onClose}>
            閉じる
          </button>
          <button className="btn btn-primary" onClick={() => afterIme(submit)} disabled={!name.trim()}>
            追加
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">アイテム名</span>
        <TextInput
          ref={box}
          value={name}
          placeholder="例: 銅の欠片"
          enterKeyHint="next"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            // 変換を確定する Enter では追加しない
            if (e.key !== 'Enter' || isImeKey(e.nativeEvent)) return;
            e.preventDefault();
            submit();
          }}
        />
      </label>
      {common.length > 0 && (
        <div className="chips">
          {common.map((c) => (
            <button
              key={c.name}
              className="chip"
              onClick={() => {
                setName(c.name);
                setBonus(c.bonus);
              }}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      <BonusField value={bonus} onChange={setBonus} />
      {ev.items.length > 0 && (
        <div className="field">
          <span className="field-label">追加ずみ</span>
          <ul className="item-names" aria-live="polite">
            {ev.items.map((item, j) => (
              <li key={item.id} style={itemStyle(ev.items, j)}>
                <ItemDot item={item} />
                {itemName(item, j)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}

function EditItem({ ev, id, onClose }: { ev: EventDoc; id: string | null; onClose: () => void }) {
  const index = ev.items.findIndex((i) => i.id === id);
  const item = ev.items[index];
  // 名前を打っている間、一緒に名前を変える編成。打つ途中でほかのアイテムと同じ名前になっても
  // 巻き込まないよう、欄に入ったときに決める
  const following = useRef<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  if (!item) return null;
  // 端のボタンを disabled にすると、着いたときにフォーカスが外れるので aria-disabled にする
  const last = ev.items.length - 1;

  return (
    <Sheet open title={itemName(item, index)} onClose={onClose}>
      <label className="field">
        <span className="field-label">アイテム名</span>
        <TextInput
          value={item.name}
          onFocus={() => {
            following.current = formationsNamedAfter(ev, item.id);
          }}
          onChange={(e) => updateItem(item.id, { name: e.target.value }, undefined, following.current)}
        />
      </label>
      <label className="field">
        <span className="field-label">{itemText.short}</span>
        <TextInput
          value={item.short ?? ''}
          placeholder={itemName(item, index)}
          onChange={(e) => updateItem(item.id, { short: e.target.value }, `short:${item.id}`)}
        />
      </label>
      <BonusField value={item.bonus} onChange={(v) => updateItem(item.id, { bonus: v }, `itembonus:${item.id}`)} />
      <div className="field">
        <span className="field-label">並び順</span>
        <div className="btn-row">
          <button className="btn" onClick={() => index > 0 && moveItem(item.id, -1)} aria-disabled={index === 0}>
            <Icon name="up" size={18} strokeWidth={3} />
            前へ
          </button>
          <button
            className="btn"
            onClick={() => index < last && moveItem(item.id, 1)}
            aria-disabled={index === last}
          >
            後ろへ
            <Icon name="down" size={18} strokeWidth={3} />
          </button>
        </div>
      </div>
      <button className="btn btn-act btn-danger" onClick={() => setDeleting(true)}>
        このアイテムを削除
      </button>
      {deleting && (
        <ConfirmSheet
          title="アイテムを削除"
          text={itemText.deleteConfirm(itemName(item, index))}
          action="削除"
          onConfirm={() => {
            deleteItem(item.id);
            onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </Sheet>
  );
}
