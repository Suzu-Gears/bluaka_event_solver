import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { EventDoc } from '../model/types';
import { blockingAdjusts, isAdjust, liveRuns, runDayRange } from '../model/derive';
import { stageAP } from '../model/stages';
import { formatDay, formatShortDate, formatTime, gameDay } from '../model/time';
import { deleteRun, moveRun, updateRunCount } from '../store/actions';
import Sheet from '../ui/Sheet';
import DateInput from '../ui/DateInput';
import Icon from '../ui/Icon';
import Stepper from '../ui/Stepper';
import { focusOr, refocusLost } from '../ui/focus';
import { fmt } from '../ui/format';
import { dayText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  dayKey: string | null;
  /** 今のゲーム内の日付 */
  today: string;
  onClose: () => void;
}

/** その日の周回記録の一覧。間違えた記録は周回数や日付を直すか消せる */
export default function DaySheet({ ev, dayKey, today, onClose }: Props) {
  // 補正が残っていて、減らしたり消したりできなかった記録
  const [blocked, setBlocked] = useState<string | null>(null);
  useEffect(() => setBlocked(null), [dayKey]);
  const list = useRef<HTMLDivElement>(null);
  if (!dayKey) return null;
  const range = runDayRange(ev, dayKey, today);
  const entries = liveRuns(ev).filter((r) => gameDay(r.at) === dayKey);

  // 消した行のボタンは無くなるので、フォーカスを次の行 (最後なら前の行) の削除ボタンへ移す
  const remove = (id: string, index: number) => {
    let done = false;
    flushSync(() => {
      done = deleteRun(id);
      setBlocked(done ? null : id);
    });
    if (!done) return;
    const buttons = list.current?.querySelectorAll('.run-delete') ?? [];
    focusOr(buttons[Math.min(index, buttons.length - 1)]);
  };

  // 日付を変えた行は一覧から消えるので、次の行 (最後なら前の行) へ移す。
  // 削除ボタンへ移すと、続けて Enter を押したときに次の記録を消してしまう
  const move = (id: string, key: string, index: number) => {
    moveRun(id, key);
    refocusLost(() => {
      const rows = list.current?.querySelectorAll('.run-row') ?? [];
      return rows[Math.min(index, rows.length - 1)];
    });
  };

  return (
    <Sheet open title={`${formatDay(dayKey)}の記録`} onClose={onClose}>
      {entries.length === 0 ? (
        <p className="muted">{dayText.empty}</p>
      ) : (
        <div className="list" ref={list}>
          {entries.map((r, i) => {
            const label = `ステージ${r.stageId}`;
            const adjusts = blocked === r.id ? blockingAdjusts(ev, r.id, 0) : [];
            return (
              <div className="run-row" key={r.id} tabIndex={-1}>
                <div className="run-top">
                  <b>{label}</b>
                  <span className="sub">
                    {formatTime(r.at)}
                    {!isAdjust(r) && `・${fmt(r.count * stageAP(r.stageId))}AP`}
                  </span>
                  <button
                    className="icon-btn run-delete"
                    onClick={() => remove(r.id, i)}
                    aria-label={`${label}の記録を削除`}
                  >
                    <Icon name="trash" size={22} />
                  </button>
                </div>
                <div className="run-edit">
                  <DateInput
                    value={dayKey}
                    min={range.min}
                    max={range.max}
                    onChange={(key) => move(r.id, key, i)}
                    ariaLabel={`${label}の記録の日付`}
                  />
                  {/* 補正 (マイナス) の記録は直さず、消すだけにする */}
                  {r.count > 0 ? (
                    <Stepper
                      label={`${label}の周回数`}
                      value={r.count}
                      min={1}
                      max={99999}
                      ends={false}
                      unit="周"
                      onChange={(v) => setBlocked(updateRunCount(r.id, v) ? null : r.id)}
                    />
                  ) : (
                    <span className="run-minus">{dayText.reduced(fmt(-r.count))}</span>
                  )}
                </div>
                {adjusts.length > 0 && (
                  <p className="notice" role="status">
                    <Phrases
                      text={dayText.reducedFirst(
                        adjusts.map((a) => `${formatShortDate(gameDay(a.at))}の「${dayText.reduced(fmt(-a.count))}」`).join('、'),
                      )}
                    />
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {entries.length > 0 && (
        <p className="help">
          <Phrases text={dayText.move(formatShortDate(range.min), formatShortDate(range.max))} />
        </p>
      )}
    </Sheet>
  );
}
