import { EventDoc } from '../model/types';
import { exchangeCount, subtotal } from '../model/shop';
import { deleteShopEntry, discardEmptyShopEntry, updateShopEntry } from '../store/actions';
import Sheet from '../ui/Sheet';
import NumInput from '../ui/NumInput';
import Stepper from '../ui/Stepper';
import TextInput from '../ui/TextInput';
import { fmt } from '../ui/format';

interface Props {
  ev: EventDoc;
  itemId: string;
  entryId: string;
  onClose: () => void;
}

export default function ShopEntrySheet({ ev, itemId, entryId, onClose }: Props) {
  const item = ev.items.find((i) => i.id === itemId);
  const entry = item?.shop.find((e) => e.id === entryId);
  if (!item || !entry) return null;
  const set = (patch: Parameters<typeof updateShopEntry>[2]) =>
    updateShopEntry(itemId, entryId, patch);
  const close = () => {
    discardEmptyShopEntry(itemId, entryId);
    onClose();
  };

  return (
    <Sheet open title={entry.name || '景品'} onClose={close}>
      <label className="field">
        <span className="field-label">景品名</span>
        <TextInput
          value={entry.name}
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <div className="field-row">
        <label className="field">
          <span className="field-label">単価 ({item.name})</span>
          <NumInput value={entry.price} onChange={(v) => set({ price: v })} ariaLabel="単価" />
        </label>
        <label className="field">
          <span className="field-label">在庫 (交換上限)</span>
          <NumInput
            value={entry.stock}
            onChange={(v) => set({ stock: v })}
            ariaLabel="在庫 (空なら無制限)"
            placeholder="無制限"
          />
        </label>
      </div>
      <div className="field">
        <span className="field-label">交換する数</span>
        {/* MAX は在庫のすべて。在庫が増えても「すべて」のまま追う */}
        <Stepper
          label="交換する数"
          value={exchangeCount(entry)}
          min={0}
          max={entry.stock > 0 ? entry.stock : 99999}
          ends={entry.stock > 0}
          onChange={(v) => set({ count: v, all: entry.stock > 0 && v >= entry.stock })}
        />
      </div>
      <div className="facts">
        <span>
          小計 <b>{fmt(subtotal(entry))}</b>
        </span>
      </div>
      <button
        className="btn btn-act btn-danger"
        onClick={() => {
          deleteShopEntry(itemId, entryId);
          onClose();
        }}
      >
        この景品を削除
      </button>
    </Sheet>
  );
}
