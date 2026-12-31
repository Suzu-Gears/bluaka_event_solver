import { useState } from 'react';
import { EventDoc } from '../../model/types';
import { itemName } from '../../model/derive';
import FormationSheet from '../../sheets/FormationSheet';
import { addFormation } from '../../store/actions';
import HelpButton from '../../ui/HelpButton';
import Icon from '../../ui/Icon';
import ItemDot from '../../ui/ItemDot';
import ScrollTable from '../../ui/ScrollTable';
import SectionHead from '../../ui/SectionHead';
import { focusRowButton } from '../../ui/focus';
import { itemStyle, shortNames } from '../../ui/format';
import { FormationName, HeadName } from './breaks';
import { formationLabel, hasBonusValue } from './formations';
import { formationText } from '../../text';
import Phrases from '../../ui/Phrases';

interface Props {
  ev: EventDoc;
  /** 渡すと、下に「アイテム」を足すボタンも置く (アイテムの一覧を出していないとき) */
  onAddItem?: () => void;
}

/** ボーナス編成の一覧。値は見せるだけで、行を押すと編成のウィンドウで入れる */
export default function FormationsCard({ ev, onAddItem }: Props) {
  const [sheet, setSheet] = useState<string | null>(null);
  const names = shortNames(ev.items);
  const bonusItems = ev.items.map((item, j) => ({ item, j })).filter(({ item }) => item.bonus);
  const addItem = onAddItem && (
    <button className="btn btn-act" onClick={onAddItem} aria-label="アイテムを追加">
      <Icon name="plus" size={16} strokeWidth={3} />
      アイテム
    </button>
  );
  if (bonusItems.length === 0) return addItem ?? null;
  /** アイテムごとの、いちばん高いボーナス値 (その編成の値を目立たせる) */
  const topOf = (itemId: string) => Math.max(0, ...ev.formations.map((f) => f.bonus[itemId] ?? 0));

  return (
    <>
      <section className="section">
        <SectionHead
          title="ボーナス編成"
          help={<HelpButton title="ボーナス編成" text={formationText.help} />}
        />

        <div className="panel formation-panel">
          {ev.formations.length > 0 && (
            <ScrollTable>
              <table className="grid formation-grid">
                <thead>
                  <tr>
                    <th className="col-head">
                      <span className="sr-only">編成</span>
                    </th>
                    {bonusItems.map(({ item, j }) => (
                      <th key={item.id} className="item-col" title={itemName(item, j)}>
                        <span className="th-item" style={itemStyle(ev.items, j)}>
                          <ItemDot item={ev.items[j]} />
                          <HeadName name={names[j]} />
                        </span>
                      </th>
                    ))}
                    <th aria-hidden />
                  </tr>
                </thead>
                <tbody>
                  {/* 一覧ではボーナス値を見せるだけにし、行を押すと編成のシートで入力する */}
                  {ev.formations.map((f, k) => (
                    <tr
                      key={f.id}
                      className="formation-row"
                      onClick={(e) => {
                        focusRowButton(e);
                        setSheet(f.id);
                      }}
                    >
                      <th className="col-head">
                        {/* 押す処理は行に任せる (キーボードではこのボタンから行を押す) */}
                        <button
                          type="button"
                          className="formation-name"
                          aria-label={`${formationLabel(ev, k)}のボーナス値を入力`}
                        >
                          <FormationName label={formationLabel(ev, k)} />
                        </button>
                      </th>
                      {bonusItems.map(({ item }) => {
                        const v = f.bonus[item.id] ?? 0;
                        return (
                          <td key={item.id} className={`item-col pct${v === 0 ? ' zero' : v === topOf(item.id) ? ' top' : ''}`}>
                            {v}%
                          </td>
                        );
                      })}
                      <td className="row-chevron" aria-hidden>
                        <Icon name="right" size={14} strokeWidth={3.4} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollTable>
          )}

          {(ev.formations.length === 0 || !hasBonusValue(ev)) && (
            <p className="help"><Phrases text={formationText.guide} /></p>
          )}
        </div>
        <div className="btn-row">
          <button
            className="btn btn-act"
            onClick={() => {
              // 追加したらすぐボーナス値を入れられるよう、その編成のシートを開く
              setSheet(addFormation());
            }}
            aria-label="編成を追加"
          >
            <Icon name="plus" size={16} strokeWidth={3} />
            編成
          </button>
          {addItem}
        </div>
      </section>
      <FormationSheet ev={ev} formationId={sheet} onSelect={setSheet} onClose={() => setSheet(null)} />
    </>
  );
}
