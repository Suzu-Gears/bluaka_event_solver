import { EventDoc } from '../../model/types';
import { itemName } from '../../model/derive';
import HelpButton from '../../ui/HelpButton';
import Icon from '../../ui/Icon';
import ItemDot from '../../ui/ItemDot';
import SectionHead from '../../ui/SectionHead';
import { itemStyle } from '../../ui/format';
import { itemText } from '../../text';
import Phrases from '../../ui/Phrases';

interface Props {
  ev: EventDoc;
  /** アイテムのウィンドウを開く ('new' なら追加) */
  onItem: (id: string | 'new') => void;
}

/** 集めるアイテムの一覧。押すと名前などを変え、「追加」で増やす */
export default function ItemsCard({ ev, onItem }: Props) {
  return (
    <section className="section">
      <SectionHead
        title="アイテム"
        help={<HelpButton title="アイテム" text={itemText.help} />}
      />
      <div className="panel">
        <div className="chips">
          {ev.items.map((item, j) => (
            <button
              key={item.id}
              className="chip"
              onClick={() => onItem(item.id)}
              style={itemStyle(ev.items, j)}
            >
              <ItemDot item={ev.items[j]} />
              {itemName(item, j)}
              {!item.bonus && <span className="chip-tag">ボーナスなし</span>}
            </button>
          ))}
          <button className="chip chip-add" onClick={() => onItem('new')}>
            <Icon name="plus" size={16} />
            追加
          </button>
        </div>
        {ev.items.length === 0 && <p className="help"><Phrases text={itemText.empty} /></p>}
      </div>
    </section>
  );
}
