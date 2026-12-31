import { CSSProperties, useEffect, useState } from 'react';
import { EventDoc, Item, Stage } from '../../model/types';
import { bestIncrease, clearGains, clearOutcome, stageBonusState } from '../../model/bonus';
import { itemName } from '../../model/derive';
import { stageAP } from '../../model/stages';
import { clearStageWith, setBase, setBonus } from '../../store/actions';
import Icon from '../../ui/Icon';
import ItemDot from '../../ui/ItemDot';
import NumInput from '../../ui/NumInput';
import ScrollTable from '../../ui/ScrollTable';
import { refocusLost } from '../../ui/focus';
import { fmt, itemStyle } from '../../ui/format';
import { formationLabel, hasBonusValue } from './formations';
import { FormationName } from './breaks';
import { MaxNote, MaxedTag } from './StageMarks';
import { stageText } from '../../text';

interface Props {
  ev: EventDoc;
  /** アイテム名を押した (アイテムのウィンドウを開く) */
  onItem: (id: string) => void;
}

/**
 * ステージの表。スプレッドシートと同じ向きで、列 = ステージ、行 = アイテム
 * (名前の行の下に、基礎ドロップ数とボーナスの増加分)。
 * ドロップ数は過去の最大値で保持されるので、クリアでは大きくなるアイテムだけが上書きされる。
 */
export default function StageTable({ ev, onItem }: Props) {
  const [flash, setFlash] = useState<{ stageId: string; at: number } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [flash]);
  const flashOf = (stageId: string) => (flash?.stageId === stageId ? 'flash' : '');

  const shown = ev.stages.filter((s) => !s.off);
  const maxed = shown.map((s) => stageBonusState(s, ev.formations, ev.items) === 'maxed');
  // クリアの行は編成ごと。どの編成でどのステージをクリアすればよいかが、行を見るだけで分かるようにする。
  // どのステージでも上がらない編成の行は出さない (ゲームで使っていない編成が並ばないように)
  const clearRows = ev.formations
    .map((formation, k) => ({
      formation,
      label: formationLabel(ev, k),
      outcomes: shown.map((stage) => clearOutcome(stage, formation, ev.formations, ev.items)),
    }))
    .filter((row) => row.outcomes.some((o) => o !== 'none'));

  const clear = (button: HTMLElement, stageId: string, formationId: string) => {
    // 押したボタンは消えるので、フォーカスを後ろ (無ければ前) に残ったボタンへ移す。
    // 全部最大になると複数が一度に消えるので、押す前の並びから探す
    const all = [...(button.closest('table')?.querySelectorAll('.clear-btn') ?? [])];
    const at = all.indexOf(button);
    const focused = document.activeElement === button;
    if (!clearStageWith(stageId, formationId)) return;
    setFlash({ stageId, at: Date.now() });
    if (focused) refocusLost(() => [...all.slice(at), ...all.slice(0, at).reverse()].find((b) => b.isConnected));
  };

  // どれかの編成でクリアすると届くいちばん大きい値 (上がる見込みが無ければ 0)
  const nextOf = (stage: Stage, item: Item) =>
    item.bonus && (stage.base[item.id] ?? 0) > 0 ? bestIncrease(stage, ev.formations, item.id) : 0;
  // 「+47→173」の数字の字数。まだ上がらない欄は 0
  const lengthOf = (add: number, next: number) => (next > add ? fmt(add).length + String(next).length : 0);
  const long = Math.max(
    0,
    ...shown.flatMap((s) => ev.items.map((it) => lengthOf(s.bonus[it.id] ?? 0, nextOf(s, it)))),
  );

  // --long で、いちばん字数の多い欄に合わせて列の幅を決める (CSS)
  const style = { '--n': shown.length, '--long': long } as CSSProperties;

  return (
    <ScrollTable
      head={
        <table className="grid stage-grid" style={style}>
          <thead>
            <tr>
              <th className="col-head" />
              {shown.map((stage) => (
                <th key={stage.id} className={flashOf(stage.id)}>
                  <span className="stage-no">{stage.id}</span>
                  <span className="stage-ap">{stageAP(stage.id)}AP</span>
                </th>
              ))}
            </tr>
          </thead>
        </table>
      }
    >
      <table className="grid stage-grid" style={style}>
        <thead>
          {/* 番号は上の帯 (head) で見せる。ここは列の幅と読み上げのために、高さ 0 で置く */}
          <tr className="stage-nos">
            <th className="col-head">
              <span className="sr-only">ステージ</span>
            </th>
            {shown.map((stage) => (
              <th key={stage.id}>
                <span className="sr-only">{`${stage.id} (${stageAP(stage.id)}AP)`}</span>
              </th>
            ))}
          </tr>
          {/* ボーナス値をまだ 1 つも入れていないうちは、クリアの行を出さない (押せるものが無いのに用語だけが並ぶので) */}
          {hasBonusValue(ev) &&
            // 上がる編成が 1 つも無いとき (全部最大など) も、「✓ 最大」を出す行を 1 つは置く
            (clearRows.length > 0 ? clearRows : [null]).map((row, r) => (
              <tr key={row?.formation.id ?? 'none'} className="clear-row">
                <th className="col-head clear-head">
                  <span>{row ? <FormationName label={row.label} /> : 'ボーナス'}</span>
                </th>
                {shown.map((stage, c) => {
                  // もう全部最大のステージは、編成の行をまたいで 1 つだけ「✓ 最大」(今の状態)
                  if (maxed[c]) {
                    return r === 0 ? (
                      <td
                        key={stage.id}
                        rowSpan={Math.max(1, clearRows.length)}
                        className={`maxed ${flashOf(stage.id)}`}
                      >
                        <MaxedTag />
                      </td>
                    ) : null;
                  }
                  const outcome = row ? row.outcomes[c] : 'none';
                  // この編成でクリアすると、いちばん大きい値まで上がるアイテム
                  const tops = (row ? clearGains(stage, row.formation, ev.items) : [])
                    .filter((g) => g.to >= bestIncrease(stage, ev.formations, g.itemId))
                    .map((g) => {
                      const j = ev.items.findIndex((it) => it.id === g.itemId);
                      return { id: g.itemId, item: ev.items[j], name: itemName(ev.items[j], j), style: itemStyle(ev.items, j) };
                    });
                  return (
                    <td key={stage.id} className={flashOf(stage.id)}>
                      {row && outcome !== 'none' ? (
                        <>
                          <button
                            className="btn btn-do clear-btn"
                            onClick={(e) => clear(e.currentTarget, stage.id, row.formation.id)}
                            aria-label={`ステージ${stage.id}を${row.label}でクリアした${
                              tops.length > 0 ? ` (${tops.map((t) => t.name).join('・')}が最大になる)` : ''
                            }`}
                          >
                            クリア
                          </button>
                          {tops.length > 0 && <MaxNote items={tops} />}
                        </>
                      ) : (
                        <span className="clear-none" aria-label={stageText.legend.none}>
                          ―
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
        </thead>
        {ev.items.map((item, j) => {
          const name = itemName(item, j);
          const cells = shown.map((stage, c) => {
            const base = stage.base[item.id] ?? 0;
            const add = stage.bonus[item.id] ?? 0;
            const next = nextOf(stage, item);
            return { stage, base, add, next, gain: next > add, c };
          });
          return (
            <tbody key={item.id}>
              <tr>
                <th className="item-head" colSpan={shown.length + 1} scope="rowgroup">
                  {/* 名前は、表を横へ送っても左に残す */}
                  <button
                    type="button"
                    className="item-open"
                    style={itemStyle(ev.items, j)}
                    onClick={() => onItem(item.id)}
                  >
                    <ItemDot item={item} />
                    <span>{name}</span>
                    <Icon name="right" size={13} strokeWidth={3.4} />
                  </button>
                </th>
              </tr>
              <tr className="base-row">
                <th className="col-head row-label" scope="row">
                  基礎
                </th>
                {cells.map((c) => (
                  <td key={c.stage.id} className={flashOf(c.stage.id)}>
                    <label className="cell">
                      <NumInput
                        value={c.base}
                        onChange={(v) => setBase(c.stage.id, item.id, v)}
                        ariaLabel={`ステージ${c.stage.id}の${name}の基礎ドロップ数`}
                        navOrder={`0 ${c.c} ${j}`}
                      />
                    </label>
                  </td>
                ))}
              </tr>
              {item.bonus && (
                <tr className="bonus-row">
                  <th className="col-head row-label" scope="row">
                    ボーナス
                  </th>
                  {cells.map((c) => (
                    <td key={c.stage.id} className={flashOf(c.stage.id)}>
                      {/* 枠のどこを押しても入力できるよう label で包む。--len は欄の幅 (コンマを含む字数)、
                          data-long は「→◯」を小さくする欄 */}
                      <label
                        className={`cell cell-add${c.gain ? ' up' : ''}`}
                        data-long={lengthOf(c.add, c.next) >= 4 || undefined}
                        style={{ '--len': fmt(c.add).length } as CSSProperties}
                      >
                        <NumInput
                          value={c.add}
                          onChange={(v) => setBonus(c.stage.id, item.id, v)}
                          ariaLabel={`ステージ${c.stage.id}の${name}のボーナス増加分`}
                          disabled={c.base <= 0}
                          navOrder={`1 ${c.c} ${j}`}
                        />
                        {c.gain && <span className="cell-next">→{c.next}</span>}
                      </label>
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    </ScrollTable>
  );
}
