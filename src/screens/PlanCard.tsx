import { useId, useRef, useState } from 'react';
import { EventDoc, Prefer } from '../model/types';
import { activeStages, effectivePrefer, effectiveTarget, itemName } from '../model/derive';
import { planGainOf, usePlanCheck } from './usePlanCheck';
import { FixTab, SolveOutcome, planSteps, solveEvent, validateForSolve } from '../model/solve';
import { formatDateTime } from '../model/time';
import { applyPlan, setPrefer } from '../store/actions';
import { showToast } from '../store/store';
import Icon from '../ui/Icon';
import ChangeBalloon, { LeftChange } from '../ui/ChangeBalloon';
import HelpButton from '../ui/HelpButton';
import Segment from '../ui/Segment';
import SectionHead from '../ui/SectionHead';
import { fmt, itemStyle } from '../ui/format';
import ItemDot from '../ui/ItemDot';
import ResultSheet from '../sheets/ResultSheet';
import { planText, solveText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  /** 足りないものを入れるタブへ移る。toStages なら、ステージの表まで送る */
  onGo: (tab: FixTab, toStages?: boolean) => void;
  /** 計算の結果。ある間、結果のウィンドウを開く */
  result: SolveOutcome | null;
  setResult: (result: SolveOutcome | null) => void;
}

/** 足りないものを入れるタブへ移るボタンの文言 */
const FIX_LABEL: Record<FixTab, string> = { stages: 'ステージタブへ', target: '目標タブへ' };

const KINDS: { value: Prefer['kind']; label: string }[] = [
  { value: 'item', label: '余りを最大化' },
  { value: 'stage', label: '多く周回する' },
];

/**
 * 周回計画の計算。所持数・目標・ドロップ数が変わったら、周回タブのこの場で計算し直せる。
 * 「同じ AP の中で優先するもの」は、アイテムの余りを最大化するかステージを多く回るかの排他。
 */
export default function PlanCard({ ev, onGo, result, setResult }: Props) {
  const [solving, setSolving] = useState(false);
  const [open, setOpen] = useState(false);
  // 計算のボタン。計画ができると、黄色の「周回計画を作成」が水色の「周回計画を更新」に入れ替わるので、
  // 結果のウィンドウを閉じたら今あるほうに戻す (キーボードで使うとき、フォーカスが行方不明にならないように)
  const solveRef = useRef<HTMLButtonElement>(null);
  const gainId = useId();
  const closeResult = () => {
    setResult(null);
    requestAnimationFrame(() => solveRef.current?.focus({ preventScroll: true }));
  };
  const plan = ev.plan;
  // 条件が変わったら裏で計算しておき、結果が変わるときだけ計算し直しを促す
  const check = usePlanCheck(ev);
  // 計画より多く回った分で残りを減らせるときは、計算し直す前に知らせる
  const gain = planGainOf(ev);
  // 計算できないうちは、計算し直しを促さずに足りないものを伝える
  const problem = validateForSolve(ev);
  // 表に入れる欄があるときだけ表まで送る。アイテムが無ければ、アイテムのある先頭を見せる
  const goFix = (tab: FixTab) => onGo(tab, tab === 'stages' && ev.items.length > 0);
  const stale = check === 'changed' && !problem;
  const prefer = effectivePrefer(ev);
  const stages = activeStages(ev);
  // 計算を促すときだけ、黄色の大きいボタンにする (毎日見るのは上の今日の目安と記録なので)
  const urge = !plan || stale;

  const solve = async () => {
    setSolving(true);
    try {
      const outcome = await solveEvent(ev);
      if (outcome.ok && outcome.plan) applyPlan(ev.id, outcome.plan);
      setResult(outcome);
    } catch (e) {
      showToast(solveText.crashed(e instanceof Error ? e.message : String(e)));
    } finally {
      setSolving(false);
    }
  };

  // 種類を切り替えたら、最後のもの (最後のアイテム / いちばん後ろのステージ) を選んだ状態にする
  const chooseKind = (kind: Prefer['kind']) => {
    if (prefer?.kind === kind) return;
    const list = kind === 'item' ? ev.items : stages;
    if (list.length === 0) return;
    setPrefer({ kind, id: list[list.length - 1].id });
  };

  const preferName = (() => {
    if (prefer?.kind === 'item') {
      const j = ev.items.findIndex((i) => i.id === prefer.id);
      return j >= 0 ? itemName(ev.items[j], j) : null;
    }
    if (prefer?.kind === 'stage') {
      const i = ev.stages.findIndex((st) => st.id === prefer.id);
      return i >= 0 ? `ステージ${ev.stages[i].id}` : null;
    }
    return null;
  })();
  // 目標がどれにも無いうちは、どれの余りを最大化するかを見せても意味が無い
  const showPrefer = ev.meta.prefer !== null || ev.items.some((item) => effectiveTarget(item) > 0);
  const preferLabel =
    preferName && (prefer?.kind === 'item' ? `${preferName}の余りを最大化` : `${preferName}を多く周回`);

  return (
    <section className="section">
      <SectionHead
        title="周回計画"
        help={<HelpButton title="周回計画" text={planText.help} />}
      />

      {/* 計算するまでに入れるもの。押すとそのタブへ移る */}
      {!plan && (
        <div className="list">
          {planSteps(ev).map((step, i) => (
            <button key={step.label} className="list-row" onClick={() => (i === 0 ? onGo(step.tab) : goFix(step.tab))}>
              <span className="main title">
                {i + 1} {step.label}
              </span>
              <span className={step.ok ? 'ok' : 'muted'}>{step.value}</span>
              <Icon name={step.ok ? 'check' : 'right'} size={22} strokeWidth={3} className={step.ok ? 'ok' : undefined} />
              <span className="sr-only">{step.ok ? '入力済み' : '未入力'}</span>
            </button>
          ))}
        </div>
      )}

      {(plan || problem || showPrefer) && (
        <div className="panel plan-info">
          {stale && (
            <p className="notice">
              <Icon name="farm" size={18} />
              <Phrases text={planText.changed} />
            </p>
          )}
          {plan && problem && <p className="notice"><Phrases text={planText.unsolvable(problem.message)} /></p>}
          {!plan && !problem && <p><Phrases text={planText.goal} /></p>}
          {showPrefer && preferLabel && <p className="plan-prefer">{preferLabel}</p>}
          {plan && <p className="muted">{formatDateTime(plan.solvedAt)}に更新</p>}
          {!plan && problem && <p>
              <Phrases text={problem.message} />
            </p>}
          {/* 裏で確かめ終わってから出るので、読み上げにも知らせる */}
          <div role="status">
            {!problem && check === 'same' && <p className="muted"><Phrases text={planText.same} /></p>}
            {!problem && check === 'checking' && <p className="muted"><Phrases text={planText.checking} /></p>}
          </div>
        </div>
      )}

      {/* 計算を促すときは黄色で 1 行に広げ、ふだんは「詳細設定」と並べる */}
      {urge && (
        <button
          ref={solveRef}
          className="btn btn-primary btn-block badge-host"
          onClick={solve}
          disabled={solving || !!problem}
        >
          {solving ? '計算中…' : plan ? '周回計画を更新' : '周回計画を作成'}
          {stale && <span className="badge-dot" role="img" aria-label="計画の更新が必要" />}
        </button>
      )}
      <div className="btn-row">
        {plan && problem && (
          <button className="btn btn-do" onClick={() => goFix(problem.tab)}>
            {FIX_LABEL[problem.tab]}
          </button>
        )}
        {!urge && !problem && (
          // 残りを減らせるかは裏で確かめ終わってから出るので、読み上げにも知らせる
          <ChangeBalloon
            id={gainId}
            live
            button={
              <button
                ref={solveRef}
                className="btn btn-do"
                onClick={solve}
                disabled={solving}
                aria-describedby={gainId}
              >
                {solving ? '計算中…' : '周回計画を更新'}
              </button>
            }
          >
            {gain && <LeftChange from={fmt(gain.from)} to={fmt(gain.to)} unit={gain.unit} />}
          </ChangeBalloon>
        )}
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '詳細設定を閉じる' : '詳細設定'}
        </button>
      </div>

      {/* 決めなくてよい設定なので、開いたときだけ出す */}
      {open && (
        <div className="panel">
          <p><Phrases text={planText.prefer} /></p>
          <Segment label="優先のしかた" options={KINDS} value={prefer?.kind ?? null} onChange={chooseKind} />
          {prefer?.kind === 'item' && (
            <div className="chips" role="group" aria-label="余りを最大化するアイテム">
              {ev.items.map((item, j) => (
                <button
                  key={item.id}
                  className="chip"
                  aria-pressed={prefer.id === item.id}
                  onClick={() => setPrefer({ kind: 'item', id: item.id })}
                  style={itemStyle(ev.items, j)}
                >
                  <ItemDot item={item} />
                  {itemName(item, j)}
                </button>
              ))}
            </div>
          )}
          {prefer?.kind === 'stage' && (
            <div className="chips" role="group" aria-label="多く周回するステージ">
              {stages.map((stage) => (
                <button
                  key={stage.id}
                  className="chip"
                  aria-pressed={prefer.id === stage.id}
                  onClick={() => setPrefer({ kind: 'stage', id: stage.id })}
                >
                  {stage.id}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <ResultSheet ev={ev} result={result} onClose={closeResult} />
    </section>
  );
}
