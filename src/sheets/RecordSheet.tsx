import { useEffect, useId, useRef, useState } from 'react';
import { EventDoc } from '../model/types';
import { TodayGuide, countForRemaining, liveRuns, planProgress, recordDays } from '../model/derive';
import { addDays, formatDay, formatShortDate } from '../model/time';
import { recordRun } from '../store/actions';
import Sheet from '../ui/Sheet';
import ChangeBalloon, { LeftChange } from '../ui/ChangeBalloon';
import Icon from '../ui/Icon';
import Segment from '../ui/Segment';
import Stepper from '../ui/Stepper';
import { fmt } from '../ui/format';
import { recordText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  stageId: string | null;
  /** 今のゲーム内の日付 */
  today: string;
  /** 今日あとどれだけ回ればよいか (後ろの画面が隠れるので、ここにも出す) */
  guide: TodayGuide | null;
  onClose: () => void;
}

type Mode = 'done' | 'remaining';

const MODES: { value: Mode; label: string }[] = [
  { value: 'done', label: '周回した数' },
  { value: 'remaining', label: '残り周回数' },
];

/** フォーカスをボタンや欄から外して、ウィンドウに移す */
const focusWindow = (from: HTMLElement) =>
  from.closest<HTMLElement>('[role=dialog]')?.focus({ preventScroll: true });

/** 続けて足すボタン (1 周は ＋、残り全部は MAX) */
const QUICK = [5, 10, 20, 50];

/**
 * 周回の記録。ゲームの掃討と同じ MIN − 数字 ＋ MAX で入れる (MAX は残り全部)。
 * キーボードを出さずに済むよう、テンキーも画面内に置く。
 * PC ではキーボードの数字・Backspace・Delete (クリア)・Enter (記録) も使える。
 * 「残り周回数」モードでは、ゲーム内で数えた残りを直接入れて補正できる。
 * 残りを増やす (= 記録を減らす) のは、そのステージで記録済みの周回数までにする。
 * 計画に無いステージでは残りが無いので、回った数だけを記録する。
 */
export default function RecordSheet({ ev, stageId, today, guide, onClose }: Props) {
  const [mode, setMode] = useState<Mode>('done');
  const [text, setText] = useState('');
  // 回った日。null なら今日 (開いたまま 4 時をまたいでも今日に付いていく)
  const [day, setDay] = useState<string | null>(null);
  const changeId = useId();

  useEffect(() => {
    setText('');
    setDay(null);
    setMode('done');
  }, [stageId]);

  // キーボードからの入力 (描画のたびに付け直して、最新の値で記録する)
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    if (!stageId) return;
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stageId]);

  const index = ev.stages.findIndex((s) => s.id === stageId);
  const stage = index >= 0 ? ev.stages[index] : null;
  if (!stage) return null;
  const progress = planProgress(ev);
  const row = progress?.stages.find((p) => p.stage.id === stageId && p.inPlan);
  const remainingAll = progress?.totalRemaining ?? 0;
  const recorded = liveRuns(ev).reduce((sum, r) => sum + (r.stageId === stageId ? r.count : 0), 0);

  const label = stage.id;
  const remaining = row?.remaining ?? 0;
  const value = text === '' ? null : Number(text);
  const count = value === null ? 0 : mode === 'remaining' && row ? countForRemaining(row, value) : value;
  // 記録済みより多く取り消すことはできない。残りに入れられるのは、記録を全部取り消したときの残りまで
  const tooMany = count < 0 && recorded + count < 0;
  const maxRemaining = row ? Math.max(row.remaining, row.raw + recorded) : 0;
  const before = row ? remaining : recorded;
  const after = !row ? recorded + count : mode === 'done' ? Math.max(0, row.raw - count) : (value ?? remaining);
  const days = recordDays(ev, today);
  const dayName = (d: string) =>
    `${d === today ? '今日 ' : d === addDays(today, -1) ? '昨日 ' : ''}${formatDay(d)}`;
  // まだ何も入れていないときに見せる数 (補正は今の残りから動かす)
  const shown = value ?? (mode === 'done' ? 0 : remaining);
  const canSubmit = value !== null && count !== 0 && !tooMany;

  const press = (d: string) => setText((t) => (t === '0' ? d : (t + d).slice(0, 5)));
  const backspace = () => setText((t) => t.slice(0, -1));
  const add = (n: number) => setText(String(Math.min(99999, shown + n)));
  // 周回した数で入れた値を、残りの数として引き継がない
  const changeMode = (m: Mode) => {
    setText('');
    setMode(m);
  };

  const submit = () => {
    if (!canSubmit) return;
    const notes = [
      day && day !== today ? `${formatShortDate(day)}の分` : '',
      row ? `残り${fmt(remaining)} → ${fmt(after)}` : '',
    ].filter(Boolean);
    const msg =
      mode === 'remaining'
        ? `ステージ${label}の残りを${fmt(remaining)}周から${fmt(after)}周に変更`
        : `ステージ${label}を${fmt(count)}周記録${notes.length > 0 ? ` (${notes.join('、')})` : ''}`;
    recordRun(stage.id, count, msg, day ?? undefined);
    onClose();
  };

  // 押せないときは、何をすれば押せるかを書く
  const submitLabel =
    mode === 'done'
      ? value
        ? `${fmt(value)}周を記録する`
        : recordText.needRuns
      : value === null
        ? recordText.needRemaining
        : count < 0 && !tooMany
          ? `記録を${fmt(-count)}周減らす`
          : count === 0
            ? recordText.unchanged
            : `残りを${fmt(value)}周にする`;

  keyRef.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    // ほかの入力欄に打っているときは横取りしない
    if (target.matches('input, textarea, select')) return;
    if (/^[0-9]$/.test(e.key)) {
      press(e.key);
      // 切り替えなどのボタンに残ったフォーカスを外し、続く Enter を記録にする
      focusWindow(target);
    }
    else if (e.key === 'Backspace') backspace();
    else if (e.key === 'Delete') setText('');
    else if (e.key === 'Enter') {
      // Tab で選んだボタン (枠が見えている) の Enter はそのボタンを押す。
      // マウスで押したテンキーにフォーカスが残っているだけなら、Enter は記録にする
      if (target.matches('button:focus-visible')) return;
      submit();
    } else return;
    e.preventDefault();
  };

  const submitButton = (
    <button
      className="btn btn-primary record-submit"
      onClick={submit}
      disabled={!canSubmit}
      aria-describedby={row ? changeId : undefined}
    >
      {submitLabel}
    </button>
  );

  return (
    <Sheet
      open
      title={`ステージ${label}を記録`}
      onClose={onClose}
      footer={
        // 残りのある計画内のステージでは、押すと残りがどう変わるかを出す
        row ? (
          // 残りを直接入れるときは、打つたびに変わる残りを読み上げにも知らせる
          <ChangeBalloon id={changeId} button={submitButton} live={mode === 'remaining'}>
            {canSubmit && before !== after && <LeftChange from={fmt(before)} to={fmt(after)} unit="周" />}
          </ChangeBalloon>
        ) : (
          submitButton
        )
      }
    >
      {row && <Segment label="入力の種類" options={MODES} value={mode} onChange={changeMode} />}
      {ev.plan && !row && <p className="help"><Phrases text={recordText.offPlan} /></p>}

      <div className="record-line">
        <p className={`record-now${tooMany ? ' error' : ''}`} aria-live="polite">
          {tooMany ? (
            <Phrases text={recordText.tooMany(fmt(maxRemaining), fmt(recorded))} />
          ) : (
            <>
              {row ? '残り' : '記録済み'}
              <b>{fmt(before)}</b>周
            </>
          )}
        </p>
        {!tooMany && guide?.kind === 'left' && remainingAll > 0 && (
          <p className="muted">今日はあと約{fmt(guide.runs)}周</p>
        )}
        {!tooMany && guide?.kind === 'done' && <p className="muted">今日の目安を達成</p>}
      </div>

      <Stepper
        label={mode === 'done' ? '周回した数' : '残り周回数'}
        value={shown}
        min={0}
        // 計画より多く回った分も ＋ で足せるようにし、残り全部は MAX だけで決める
        max={row && mode === 'remaining' ? maxRemaining : 99999}
        maxTo={row && mode === 'done' ? remaining : undefined}
        ends={!!row}
        onChange={(n) => setText(String(n))}
      >
        {fmt(shown)}
      </Stepper>

      <div>
        {mode === 'done' && (
          <div className="quick">
            {QUICK.map((n) => (
              <button key={n} onClick={() => add(n)}>
                +{n}
              </button>
            ))}
          </div>
        )}

        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} onClick={() => press(d)}>
              {d}
            </button>
          ))}
          <button className="fn" onClick={() => setText('')} aria-label="入力を消す">
            消す
          </button>
          <button onClick={() => press('0')}>0</button>
          <button className="fn" onClick={backspace} aria-label="1文字消す">
            <Icon name="backspace" size={26} />
          </button>
        </div>
      </div>

      {/* 前の日に記録し忘れた分は、その日の記録として入れる。選ぶ欄は見せずに、行の全体に重ねる */}
      {days.length > 1 && (
        <div className="record-day">
          <span className="label">記録する日</span>
          <span className="record-day-value" aria-hidden>
            {dayName(day ?? today)}
            <Icon name="down" size={18} strokeWidth={3} />
          </span>
          <select
            value={day ?? today}
            aria-label="記録する日"
            onChange={(e) => {
              setDay(e.target.value === today ? null : e.target.value);
              // 続けてキーボードの数字で打てるようにする
              focusWindow(e.currentTarget);
            }}
          >
            {days.map((d) => (
              <option key={d} value={d}>
                {dayName(d)}
              </option>
            ))}
          </select>
        </div>
      )}
    </Sheet>
  );
}
