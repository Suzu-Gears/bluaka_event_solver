import { CSSProperties, MouseEvent, PointerEvent, ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import Icon from './Icon';
import NumInput from './NumInput';
import { fmt } from './format';

interface Props {
  /** 読み上げの名前 (何の数か) */
  label: string;
  value: number;
  min: number;
  max: number;
  /** MAX の行き先。無ければ max (＋ はここを超えて max まで動く) */
  maxTo?: number;
  onChange: (value: number) => void;
  /** − / ＋ で移る先。無ければ 1 ずつ */
  next?: (value: number, dir: -1 | 1) => number;
  /** 両端の MIN / MAX を出すか */
  ends?: boolean;
  /** 数字の後ろに添える単位 */
  unit?: string;
  /** 真ん中に置くもの。無ければ数字を直接打てる欄 */
  children?: ReactNode;
  className?: string;
}

const HOLD_DELAY = 400;
const HOLD_INTERVAL = 80;

/**
 * 数字の入力。MIN / − / 数字 / ＋ / MAX の平行四辺形
 * (タイトルコールクイズの問題数と同じ見た目)。− と ＋ は押し続けると続けて動く。
 */
export default function Stepper({
  label,
  value,
  min,
  max,
  maxTo = max,
  onChange,
  next = (v, dir) => v + dir,
  ends = true,
  unit,
  children,
  className,
}: Props) {
  // 押し続けている途中で描き直しても、いつも最新の値から動かす
  const latest = useRef({ value, min, max, onChange, next });
  useLayoutEffect(() => {
    latest.current = { value, min, max, onChange, next };
  });
  const timer = useRef<number>();
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  const set = (to: number) => {
    if (to !== latest.current.value) latest.current.onChange(to);
  };
  /** 1 段動かす。値が動いたら true。端にいて動かなければ false */
  const move = (dir: -1 | 1) => {
    const now = latest.current;
    // 打って max を超えた値からは、超えたところから 1 ずつ下げる
    const to = Math.min(Math.max(now.max, now.value), Math.max(now.min, now.next(now.value, dir)));
    if (to === now.value || (dir > 0 && now.value >= now.max)) return false;
    now.onChange(to);
    return true;
  };

  const holdProps = (dir: -1 | 1) => {
    const repeat = () => {
      held.current = true;
      timer.current = window.setTimeout(repeat, HOLD_INTERVAL);
      if (!move(dir)) stop();
    };
    return {
      onPointerDown: (e: PointerEvent) => {
        stop();
        held.current = false;
        if (e.button !== 0) return;
        // 指は離すまで触れた要素に結び付く。解かないと、指が外れても pointerleave が来ない
        (e.target as Element).releasePointerCapture?.(e.pointerId);
        timer.current = window.setTimeout(repeat, HOLD_DELAY);
      },
      onPointerUp: stop,
      onPointerLeave: stop,
      onPointerCancel: stop,
      // 長押しでメニューが出ると、指を離した知らせが来ない
      onContextMenu: (e: MouseEvent) => e.preventDefault(),
      onClick: (e: MouseEvent) => {
        // 押し続けて離したときの click では動かさない。キーボードの click (detail が 0) はいつも動かす
        if (!held.current || e.detail === 0) move(dir);
      },
    };
  };

  // disabled にすると、端に着いたときにフォーカスが外れるので aria-disabled にする
  const atMin = value <= min;
  const atMax = value >= max;
  return (
    <div className={`step${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      {ends && (
        <button type="button" aria-disabled={atMin} aria-label={`${label}を最小にする`} onClick={() => set(min)}>
          MIN
        </button>
      )}
      <button type="button" className="step-minus" aria-disabled={atMin} aria-label={`${label}を減らす`} {...holdProps(-1)}>
        <Icon name="minus" size={18} strokeWidth={3} />
      </button>
      <div className="step-value" style={{ '--len': fmt(value).length } as CSSProperties}>
        {children ?? (
          <>
            <NumInput
              value={value}
              onChange={(v) => v >= min && set(v)}
              ariaLabel={label}
              blankZero={false}
              max={max}
            />
            {unit && <small>{unit}</small>}
          </>
        )}
      </div>
      <button type="button" className="step-plus" aria-disabled={atMax} aria-label={`${label}を増やす`} {...holdProps(1)}>
        <Icon name="plus" size={18} strokeWidth={3} />
      </button>
      {ends && (
        <button type="button" aria-disabled={value === maxTo} aria-label={`${label}を最大にする`} onClick={() => set(maxTo)}>
          MAX
        </button>
      )}
    </div>
  );
}
