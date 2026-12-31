import { useMemo, useState } from 'react';
import { EventDoc, Stage } from '../model/types';
import type { FixTab, SolveOutcome } from '../model/solve';
import { periodEnd } from '../model/period';
import {
  StageProgress,
  dailySummary,
  effectiveTarget,
  estimatedHeld,
  itemName,
  liveRuns,
  planProgress,
  todayGuide,
} from '../model/derive';
import { stageAP } from '../model/stages';
import { formatShortDate } from '../model/time';
import { fmt, itemStyle } from '../ui/format';
import Bar from '../ui/Bar';
import HeldBar from '../ui/HeldBar';
import Icon from '../ui/Icon';
import ItemDot from '../ui/ItemDot';
import SectionHead from '../ui/SectionHead';
import Sheet from '../ui/Sheet';
import RecordSheet from '../sheets/RecordSheet';
import DaySheet from '../sheets/DaySheet';
import TodayCard from './TodayCard';
import PlanCard from './PlanCard';
import DayCard from './DayCard';
import { useGameDay } from '../ui/useGameDay';
import { farmText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  /** 足りないものを入れるタブへ移る。toStages なら、ステージの表まで送る */
  onGo: (tab: FixTab, toStages?: boolean) => void;
  onEditPeriod: () => void;
}

/** 周回タブ: 今日あと何周か・ステージごとの残りと記録・周回計画の計算・所持数・日別の記録 */
export default function FarmScreen({ ev, onGo, onEditPeriod }: Props) {
  const [recording, setRecording] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  // 計画の行に出ないステージを選ぶウィンドウ
  const [picking, setPicking] = useState(false);
  // 計算の結果。初めて計算すると下の並びが変わって PlanCard が作り直されるので、ここで持つ
  const [result, setResult] = useState<SolveOutcome | null>(null);

  const runs = useMemo(() => liveRuns(ev), [ev]);
  const progress = useMemo(() => planProgress(ev, runs), [ev, runs]);
  // 日付が変わったら (4 時をまたいだら) 今日の消費・目安を出し直す
  const today = useGameDay();
  const daily = useMemo(() => dailySummary(ev, Date.now(), runs), [ev, runs, today]);

  const guide = progress && todayGuide(daily, progress);
  const sheets = (
    <>
      <RecordSheet ev={ev} stageId={recording} today={today} guide={guide} onClose={() => setRecording(null)} />
      <DaySheet ev={ev} dayKey={day} today={today} onClose={() => setDay(null)} />
    </>
  );
  const dayCard = <DayCard ev={ev} daily={daily} onOpen={setDay} />;
  const shown = ev.stages.filter((s) => !s.off);

  if (!progress) {
    return (
      <div className="screen">
        <div className="farm-layout">
          <div className="farm-col">
            <PlanCard ev={ev} onGo={onGo} result={result} setResult={setResult} />
            {shown.length > 0 && (
              <section className="section">
                <SectionHead title="周回を記録" />
                <div className="panel">
                  <StageChips stages={shown} onPick={setRecording} />
                </div>
              </section>
            )}
          </div>
          <div className="farm-col">
            {/* 今日の目安・残り日数・ショートカットの記録先は期間で決まるので、計算の前に確かめられるようにする */}
            <section className="section">
              <SectionHead title="開催期間" />
              <button className="list-row" onClick={onEditPeriod}>
                <span className="main title">
                  {formatShortDate(ev.meta.start)}〜{formatShortDate(periodEnd(ev.meta))}
                </span>
                <span className="muted">{ev.meta.days}日間</span>
                <Icon name="right" size={18} strokeWidth={3} />
              </button>
            </section>
            {runs.length > 0 && dayCard}
          </div>
        </div>
        {sheets}
      </div>
    );
  }

  // 終わったステージもステージ順のまま並べる
  const rows = progress.stages.filter((p) => p.raw + p.done > 0);
  const others = shown.filter((s) => !rows.some((p) => p.stage.id === s.id));

  return (
    <div className="screen">
      <div className="farm-layout">
        <div className="farm-col">
          <TodayCard ev={ev} daily={daily} progress={progress} guide={guide} onEditPeriod={onEditPeriod} />

          <section className="section">
            <SectionHead title="ステージ" />
            {rows.length === 0 ? (
              <p className="panel"><Phrases text={farmText.noStages} /></p>
            ) : (
              <div className="list">
                {rows.map((p) => (
                  <StageRow key={p.stage.id} p={p} onRecord={setRecording} />
                ))}
              </div>
            )}
            {others.length > 0 && (
              <button className="btn btn-act" onClick={() => setPicking(true)}>
                ほかのステージを記録
              </button>
            )}
          </section>

          <PlanCard ev={ev} onGo={onGo} result={result} setResult={setResult} />
        </div>

        <div className="farm-col">
          <section className="section">
            <SectionHead title="所持数と目標" />
            <div className="panel held-list">
              {ev.items.map((item, j) => {
                const held = estimatedHeld(ev, item, runs);
                const target = effectiveTarget(item);
                return (
                  <div className="held-item" key={item.id} style={itemStyle(ev.items, j)}>
                    <div className="top">
                      <ItemDot item={item} />
                      <span className="name">{itemName(item, j)}</span>
                      {target > 0 &&
                        (held >= target ? (
                          <span className="tag tag-ok">達成 +{fmt(held - target)}</span>
                        ) : (
                          <span className="left">
                            あと<b>{fmt(target - held)}</b>
                          </span>
                        ))}
                    </div>
                    <HeldBar initial={item.held} current={held} target={target} />
                  </div>
                );
              })}
            </div>
          </section>

          {dayCard}
        </div>
      </div>

      <Sheet open={picking} title="ほかのステージを記録" onClose={() => setPicking(false)}>
        <StageChips
          stages={others}
          onPick={(id) => {
            setPicking(false);
            setRecording(id);
          }}
        />
      </Sheet>
      {sheets}
    </div>
  );
}

/** ステージの行。終わったステージは細い行にする。押すと記録のウィンドウを開く */
function StageRow({ p, onRecord }: { p: StageProgress; onRecord: (id: string) => void }) {
  const { id, off } = p.stage;
  const record = () => onRecord(id);
  if (p.remaining === 0) {
    const over = Math.max(0, -p.raw);
    const body = (
      <>
        <span className="farm-stage">{id}</span>
        <span className="tag tag-ok">完了{over > 0 && ` +${fmt(over)}周`}</span>
        {/* 多く回った分は札に出すので、右は計画の数にする */}
        <span className="sub">
          {fmt(p.done)}/{fmt(p.planned - over)}周{off && '・非表示'}
        </span>
      </>
    );
    // 計算したあとに非表示にしたステージは記録できない (下の行と同じ)
    if (off) return <div className="farm-row done off">{body}</div>;
    return (
      <button className="farm-row done" onClick={record} aria-label={`ステージ${id}を記録 (完了)`}>
        {body}
        <Icon name="right" size={16} strokeWidth={3} />
      </button>
    );
  }
  // 計算したあとに非表示にしたステージは、記録できないようにして計算し直しを促す
  // (ショートカットの一覧にも出ないので、どちらで見ても同じにする)。
  // 押せない行は、案内の文を読めるようボタンにしない
  const Row = off ? 'div' : 'button';
  return (
    <Row className={`farm-row${off ? ' off' : ''}`} onClick={off ? undefined : record}>
      <span className="farm-stage">
        {id}
        <small>{stageAP(id)}AP</small>
      </span>
      <span className="farm-mid">
        <span className="farm-rem">
          残り<b>{fmt(p.remaining)}</b>周
        </span>
        <Bar ratio={p.done / p.planned} height={10} />
        <span className="sub">
          {off ? (
            <Phrases text={farmText.hiddenStage} />
          ) : (
            <>
              <span>
                {fmt(p.done)}/{fmt(p.planned)}周
              </span>
              ・<span>{fmt(p.remaining * stageAP(id))}AP</span>
            </>
          )}
        </span>
      </span>
      {!off && <span className="btn btn-md btn-do">記録</span>}
    </Row>
  );
}

/** 計画の行に出ないステージを、番号で選んで記録する */
function StageChips({ stages, onPick }: { stages: Stage[]; onPick: (id: string) => void }) {
  return (
    <div className="chips">
      {stages.map((s) => (
        <button key={s.id} className="chip" onClick={() => onPick(s.id)} aria-label={`ステージ${s.id}を記録`}>
          {s.id}
          <span className="chip-tag">{stageAP(s.id)}AP</span>
        </button>
      ))}
    </div>
  );
}
