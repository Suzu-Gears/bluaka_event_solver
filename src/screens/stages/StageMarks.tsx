import { CSSProperties } from 'react';
import { Item } from '../../model/types';
import ItemDot from '../../ui/ItemDot';

/* ステージの表の印。表と「?」の凡例で同じものを使う */

/** そのステージは、もう全部最大 */
export function MaxedTag() {
  return <span className="tag tag-ok max-badge">最大</span>;
}

/** この編成でクリアすると最大になるアイテム。印が多いときは重ねて、欄の幅に収める (--n) */
export function MaxNote({ items }: { items: { id: string; item?: Item; style: CSSProperties }[] }) {
  return (
    <span className="clear-note" aria-hidden>
      <span className="note-dots" style={{ '--n': items.length } as CSSProperties}>
        {items.map(({ id, item, style }) => (
          <i key={id} style={style}>
            <ItemDot item={item} />
          </i>
        ))}
      </span>
      最大
    </span>
  );
}
