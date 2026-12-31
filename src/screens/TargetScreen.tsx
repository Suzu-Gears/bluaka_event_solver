import { useEffect, useMemo, useRef, useState } from 'react';
import { EventDoc } from '../model/types';
import { effectiveTarget, estimatedHeld, itemName, liveRuns } from '../model/derive';
import { restoreInitialHeld, setCurrentHeld, updateItem } from '../store/actions';
import { pullBeforeHeldEdit } from '../sync/engine';
import HelpButton from '../ui/HelpButton';
import NumInput from '../ui/NumInput';
import Bar from '../ui/Bar';
import { focusRowButton } from '../ui/focus';
import { fmt, itemStyle } from '../ui/format';
import ItemDot from '../ui/ItemDot';
import SectionHead from '../ui/SectionHead';
import TargetSheet from '../sheets/TargetSheet';
import ShopEntrySheet from '../sheets/ShopEntrySheet';
import PasteShopSheet from '../sheets/PasteShopSheet';
import { targetText } from '../text';

/** 7 桁からは字を小さくして欄に収める */
const isLong = (n: number) => n >= 1_000_000 || undefined;

interface Props {
  ev: EventDoc;
}

/**
 * 目標タブ: アイテムごとの所持数と目標数。
 * 所持数と目標はその場で入れる。交換所の景品で決めるときは、「交換所」を押してウィンドウで開く。
 * 周回数の計算は「周回」タブで行う。
 */
export default function TargetScreen({ ev }: Props) {
  const [targetFor, setTargetFor] = useState<string | null>(null);
  const [entrySheet, setEntrySheet] = useState<{ itemId: string; entryId: string } | null>(null);
  const [pasteFor, setPasteFor] = useState<string | null>(null);

  const runs = useMemo(() => liveRuns(ev), [ev]);
  // 入力中の現在所持数 (打ち始めてから欄を離れるまで)。initial は打つ前の初期所持数
  const typing = useRef<{ itemId: string; value: number; initial: number } | null>(null);

  // 所持数を打っているあいだに、ほかの端末やショートカットの記録が同期で入ってきたら、打った数で入れ直す。
  // 初期所持数は「打った数 - 記録の合計」なので、入ってきた記録の分だけ二重に数えないように
  useEffect(() => {
    const t = typing.current;
    if (t) setCurrentHeld(t.itemId, t.value);
  }, [ev.runs]);

  if (ev.items.length === 0) {
    return (
      <div className="screen">
        <div className="panel empty">
          <h2 className="empty-title">{targetText.noItems}</h2>
          <p>
            {targetText.addItems[0]}
            <wbr />
            {targetText.addItems[1]}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <section className="section">
        <SectionHead
          title="所持数と目標"
          help={<HelpButton title="所持数と目標" text={targetText.help} />}
        />
        <ul className="list target-list">
          {ev.items.map((item, j) => {
            const name = itemName(item, j);
            const held = estimatedHeld(ev, item, runs);
            const target = effectiveTarget(item);
            const done = target > 0 && held >= target;
            // 交換所リストがあると目標はその合計になるので、数を直接は入れない
            const direct = item.shop.length === 0;
            return (
              <li
                key={item.id}
                className="target-row"
                style={itemStyle(ev.items, j)}
                // 「交換所」のほか、名前や棒を押しても目標のウィンドウを開く。
                // 数字の欄を押し損ねて開かないよう、欄の並ぶ段では「交換所」と、打てない目標だけで開く
                onClick={(e) => {
                  const at = e.target as HTMLElement;
                  if (at.closest('.target-edit') && !at.closest('.target-shop, .target-sum')) return;
                  focusRowButton(e);
                  setTargetFor(item.id);
                }}
              >
                <div className="target-top">
                  <ItemDot item={item} />
                  <span className="target-name">{name}</span>
                  <span className="target-left">
                    {target > 0 &&
                      (done ? (
                        <span className="tag tag-ok">達成 +{fmt(held - target)}</span>
                      ) : (
                        <>
                          あと<b>{fmt(target - held)}</b>
                        </>
                      ))}
                  </span>
                </div>
                {/* 目標が無いのに棒を出すと、集め終わったように見える */}
                {target > 0 && (
                  <Bar ratio={held / target} first={Math.max(0, Math.min(item.held, held)) / target} />
                )}
                <div className="target-edit">
                  <label className="cell target-cell target-held" data-long={isLong(held)}>
                    <span className="k">現在</span>
                    <NumInput
                      value={held}
                      onChange={(v) => {
                        typing.current = {
                          itemId: item.id,
                          value: v,
                          initial: typing.current?.initial ?? item.held,
                        };
                        setCurrentHeld(item.id, v);
                      }}
                      ariaLabel={`${name}の現在所持数`}
                      blankZero={false}
                      // 打つ前に、ほかの端末やショートカットの記録を取り込んでおく
                      onFocus={pullBeforeHeldEdit}
                      onRestore={() => typing.current && restoreInitialHeld(item.id, typing.current.initial)}
                      onBlur={() => {
                        typing.current = null;
                      }}
                    />
                  </label>
                  {direct ? (
                    <label className="cell target-cell" data-long={isLong(item.target)}>
                      <span className="k">目標</span>
                      <NumInput
                        value={item.target}
                        onChange={(v) => updateItem(item.id, { target: v }, `target:${item.id}`)}
                        ariaLabel={`${name}の目標数`}
                        placeholder="未設定"
                      />
                    </label>
                  ) : (
                    // 交換所の合計で決まる目標は打てないので、欄の形にしない
                    <span className="target-sum" data-long={isLong(target)}>
                      <span className="k">目標</span>
                      <span className="v">{target > 0 ? fmt(target) : '未設定'}</span>
                    </span>
                  )}
                  <button className="btn btn-act target-shop" aria-label={`${name}の交換所`}>
                    交換所
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <TargetSheet
        ev={ev}
        itemId={targetFor}
        onClose={() => setTargetFor(null)}
        onEditEntry={(entryId) => targetFor && setEntrySheet({ itemId: targetFor, entryId })}
        onPaste={() => setPasteFor(targetFor)}
      />
      {entrySheet && (
        <ShopEntrySheet
          ev={ev}
          itemId={entrySheet.itemId}
          entryId={entrySheet.entryId}
          onClose={() => setEntrySheet(null)}
        />
      )}
      <PasteShopSheet ev={ev} itemId={pasteFor} onClose={() => setPasteFor(null)} />
    </div>
  );
}
