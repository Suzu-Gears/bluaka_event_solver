import type { CSSProperties } from 'react';
import { EventDoc } from '../model/types';
import { effectivePrefer, itemName } from '../model/derive';
import { stageAP } from '../model/stages';
import type { FixTab, SolveOutcome } from '../model/solve';
import SectionHead from '../ui/SectionHead';
import Sheet from '../ui/Sheet';
import { fmt, itemStyle } from '../ui/format';
import ItemDot from '../ui/ItemDot';
import { resultText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  result: SolveOutcome | null;
  onClose: () => void;
  onGo: (tab: FixTab) => void;
}

/** 足りないものを入れるタブへ移るボタンの文言 */
export const FIX_LABEL: Record<FixTab, string> = { stages: 'ステージタブへ', target: '目標タブへ' };

/** 数の幅 (数字 1 字を 1 とする。コンマは半分)。列のいちばん長い数に合わせて、全部の行で同じ幅にする */
const widest = (texts: string[]) =>
  Math.max(0, ...texts.map((t) => t.length - (t.match(/,/g)?.length ?? 0) / 2));

const surplusText = (n: number) => `(${n >= 0 ? '+' : ''}${fmt(n)})`;

export default function ResultSheet({ ev, result, onClose, onGo }: Props) {
  if (!result) return null;

  if (!result.ok || !result.plan) {
    const tab = result.tab;
    return (
      <Sheet
        open
        title={resultText.failed}
        onClose={onClose}
        footer={
          tab && (
            <button
              className="btn btn-do"
              onClick={() => {
                onClose();
                onGo(tab);
              }}
            >
              {FIX_LABEL[tab]}
            </button>
          )
        }
      >
        <p>
          <Phrases text={result.error ?? ''} />
        </p>
      </Sheet>
    );
  }

  const plan = result.plan;
  const items = result.items ?? [];
  const goals = items.filter((r) => r.target > 0);
  // 「/」が縦にそろうように、所持数・目標・余りの幅を行の間でそろえる
  const columns = {
    '--held': widest(items.map((r) => fmt(r.final))),
    '--goal': widest(goals.map((r) => fmt(r.target))),
    '--over': widest(goals.map((r) => surplusText(r.final - r.target))),
  } as CSSProperties;
  const totalRuns = Object.values(plan.runs).reduce((s, n) => s + n, 0);
  const prefer = effectivePrefer(ev);
  const preferIndex =
    prefer?.kind === 'item'
      ? ev.items.findIndex((i) => i.id === prefer.id)
      : prefer?.kind === 'stage'
        ? ev.stages.findIndex((s) => s.id === prefer.id)
        : -1;
  const preferText =
    preferIndex < 0
      ? null
      : prefer?.kind === 'item'
        ? resultText.preferredItem(itemName(ev.items[preferIndex], preferIndex))
        : plan.runs[ev.stages[preferIndex].id]
          ? resultText.preferredStage(ev.stages[preferIndex].id)
          : resultText.stageLeftOut(ev.stages[preferIndex].id);

  return (
    <Sheet
      open
      title="周回計画"
      onClose={onClose}
      footer={
        <button className="btn btn-do" onClick={onClose}>
          閉じる
        </button>
      }
    >
      <div className="facts">
        <span>
          <b>{fmt(totalRuns)}</b>周
        </span>
        <span>
          <b>{fmt(plan.totalAP)}</b>AP
        </span>
      </div>

      <div className="sheet-section">
        <SectionHead level={3} title="ステージごとの周回数" />
        <div className="rows">
          {ev.stages.map((stage) => {
            const n = plan.runs[stage.id] ?? 0;
            if (n === 0) return null;
            return (
              <div className="row" key={stage.id}>
                <span className="name">ステージ{stage.id}</span>
                <span className="v">{fmt(n)}周</span>
                <span className="s">{fmt(n * stageAP(stage.id))}AP</span>
              </div>
            );
          })}
          {totalRuns === 0 && (
            <div className="row">
              <span className="name">{resultText.done}</span>
            </div>
          )}
        </div>
      </div>

      <div className="sheet-section">
        <SectionHead level={3} title="周回後の所持数" />
        <div className="rows" style={columns}>
          {items.map((r, j) => {
            const item = ev.items.find((i) => i.id === r.id);
            return (
              <div className="row row-final" key={r.id}>
                <span className="name" style={itemStyle(ev.items, j)}>
                  <ItemDot item={ev.items[j]} />
                  {itemName(item, j)}
                </span>
                <span className="nums">
                  <span className="v">{fmt(r.final)}</span>
                  <span className="s">
                    {/* 目標が無い行も、所持数の位置がずれないよう幅は残す */}
                    <span>{r.target > 0 && '/'}</span> <span className="goal">{r.target > 0 && fmt(r.target)}</span>{' '}
                    <span className="over">{r.target > 0 && surplusText(r.final - r.target)}</span>
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        {result.maximized && preferText && <p className="help"><Phrases text={preferText} /></p>}
      </div>
    </Sheet>
  );
}
