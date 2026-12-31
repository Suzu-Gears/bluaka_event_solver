import { useRef } from 'react';
import { EventDoc, ShopEntry } from '../model/types';
import { effectiveTarget, estimatedHeld, itemName } from '../model/derive';
import { exchangeCount, isExchangeAll, makeShopEntry, shopTotal, subtotal, toggleExchange } from '../model/shop';
import { showToast } from '../store/store';
import { addShopEntries, deleteShopEntry, setAllShop, updateItem, updateShopEntry } from '../store/actions';
import CheckBox from '../ui/CheckBox';
import SectionHead from '../ui/SectionHead';
import Sheet from '../ui/Sheet';
import Icon from '../ui/Icon';
import NumInput from '../ui/NumInput';
import HelpButton from '../ui/HelpButton';
import { refocusLost } from '../ui/focus';
import { fmt, itemStyle } from '../ui/format';
import ItemDot from '../ui/ItemDot';
import { shopText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  itemId: string | null;
  onClose: () => void;
  onEditEntry: (entryId: string) => void;
  onPaste: () => void;
}

/**
 * 1 つのアイテムの目標。交換所リストがあればその合計が目標になり、
 * 無ければ目標数を直接入れる (目標タブの一覧でも入れられる)。一覧でアイテムを押すと開く。
 */
export default function TargetSheet({ ev, itemId, onClose, onEditEntry, onPaste }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const index = ev.items.findIndex((i) => i.id === itemId);
  const item = index >= 0 ? ev.items[index] : null;
  if (!item) return null;

  const hasShop = item.shop.length > 0;
  const target = effectiveTarget(item);
  const held = estimatedHeld(ev, item);
  const name = itemName(item, index);

  const addEntry = () => {
    const entry = makeShopEntry();
    addShopEntries(item.id, [entry], false);
    onEditEntry(entry.id);
  };

  // 押したボタンは行ごと消えるので、次の行 (最後なら前の行) のボタンへ移す
  const remove = (entryId: string, at: number) => {
    deleteShopEntry(item.id, entryId);
    refocusLost(() => {
      const buttons = list.current?.querySelectorAll('.shop-delete') ?? [];
      return buttons[Math.min(at, buttons.length - 1)];
    });
  };

  const toggle = (entry: ShopEntry, row: HTMLElement | null) => {
    const patch = toggleExchange(entry);
    if (patch) {
      updateShopEntry(item.id, entry.id, patch);
      return;
    }
    row?.querySelector('input')?.focus();
    showToast(shopText.unlimited);
  };

  return (
    <Sheet
      open
      title={
        <span className="target-sheet-title" style={itemStyle(ev.items, index)}>
          <ItemDot item={ev.items[index]} />
          <span>{name}の目標</span>
        </span>
      }
      onClose={onClose}
      tall={hasShop}
    >
      <div className="sheet-section">
        <div className="facts">
          <span>
            現在 <b>{fmt(held)}</b>
          </span>
          <span>
            目標 <b>{fmt(target)}</b>
          </span>
        </div>
        <p className="target-note">
          初期 {fmt(item.held)}
          <span className="spacer" />
          {target > 0 &&
            (held >= target ? (
              <b className="ok">達成 (+{fmt(held - target)})</b>
            ) : (
              <span>
                あと<b>{fmt(target - held)}</b>
              </span>
            ))}
        </p>
      </div>

      {!hasShop && (
        <label className="field">
          <span className="field-label">目標数</span>
          <NumInput
            value={item.target}
            onChange={(v) => updateItem(item.id, { target: v }, `target:${item.id}`)}
            ariaLabel={`${name}の目標数`}
          />
        </label>
      )}

      <div className="sheet-section">
        <SectionHead
          level={3}
          title="交換所リスト"
          help={<HelpButton title="交換所リスト" text={shopText.help} />}
        />
        {/* 景品を足すと目標数の欄が消えるので、前に入れた数が黙って使われなくなったと分かるようにする */}
        {hasShop && item.target > 0 && (
          <p className="help">
            <Phrases text={shopText.targetUnused(fmt(item.target))} />
          </p>
        )}
        {hasShop ? (
          <div className="shop">
            <div className="shop-tools">
              <button className="btn" onClick={() => setAllShop(item.id, true)}>
                すべて交換
              </button>
              <button className="btn" onClick={() => setAllShop(item.id, false)}>
                すべて外す
              </button>
              <span className="shop-total">
                合計 <b className="num">{fmt(shopTotal(item.shop))}</b>
              </span>
            </div>
            <ul className="shop-list" ref={list}>
              {item.shop.map((entry, at) => {
                const count = exchangeCount(entry);
                const limited = entry.stock > 0;
                const state = count > 0 && limited && !isExchangeAll(entry) ? 'mixed' : count > 0;
                return (
                  <li key={entry.id} className={`shop-row${count === 0 ? ' off' : ''}`}>
                    <CheckBox
                      checked={state}
                      label={`${entry.name}を交換する`}
                      onChange={(e) => toggle(entry, e.currentTarget.closest('li'))}
                    />
                    <button className="shop-name" onClick={() => onEditEntry(entry.id)}>
                      <span>{entry.name || '(名前なし)'}</span>
                      <Icon name="right" size={16} strokeWidth={3} />
                    </button>
                    <button
                      className="icon-btn shop-delete"
                      onClick={() => remove(entry.id, at)}
                      aria-label={`${entry.name || '名前なしの景品'}を削除`}
                    >
                      <Icon name="trash" size={22} />
                    </button>
                    <div className="shop-calc">
                      <span>{fmt(entry.price)} ×</span>
                      <label className="cell">
                        <NumInput
                          value={count}
                          onChange={(v) =>
                            updateShopEntry(item.id, entry.id, {
                              all: limited && v >= entry.stock,
                              count: v,
                            })
                          }
                          ariaLabel={`${entry.name}の交換数`}
                          max={limited ? entry.stock : undefined}
                          placeholder={limited ? undefined : '個数'}
                        />
                      </label>
                      <span>/ {limited ? fmt(entry.stock) : '∞'}</span>
                      <b className="shop-sub">{fmt(subtotal(entry))}</b>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className="help">
            <Phrases text={shopText.empty} />
          </p>
        )}
        <div className="btn-row">
          <button className="btn btn-act" onClick={onPaste}>
            <Icon name="paste" size={18} />
            表を貼り付け
          </button>
          <button className="btn btn-act" onClick={addEntry}>
            <Icon name="plus" size={16} strokeWidth={3.4} />
            景品を追加
          </button>
        </div>
      </div>
    </Sheet>
  );
}
