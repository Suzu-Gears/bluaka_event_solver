import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BONUS_OPTIONS } from '../model/types';
import { plainNumber } from '../model/table';
import Stepper from './Stepper';
import { isImeKey } from './ime';

interface Props {
  value: number;
  onChange: (value: number) => void;
  /** 読み上げの名前 (どのアイテムのボーナス値か) */
  label: string;
}

const FINE_POINTER = '(hover: hover) and (pointer: fine)';
const MIN = BONUS_OPTIONS[0];
const MAX = BONUS_OPTIONS[BONUS_OPTIONS.length - 1];

/** マウスで操作する端末か (PC)。つないだり外したりしたら追う */
function useFinePointer(): boolean {
  const [fine, setFine] = useState(() => window.matchMedia(FINE_POINTER).matches);
  useEffect(() => {
    const mq = window.matchMedia(FINE_POINTER);
    const update = () => setFine(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return fine;
}

/** 選べるボーナス値のうち、いちばん近いもの (同じ近さなら大きい方) */
function nearestOption(n: number): number {
  return BONUS_OPTIONS.reduce((best, o) => (Math.abs(o - n) <= Math.abs(best - n) ? o : best));
}

/** 1 段上 (下) の選べる値。端ではそのまま */
function nextOption(value: number, dir: -1 | 1): number {
  return BONUS_OPTIONS[BONUS_OPTIONS.indexOf(nearestOption(value)) + dir] ?? value;
}

/**
 * 編成のボーナス値。− ＋ は、選べる値を 1 段ずつ動く。
 * 真ん中の数字は、スマホでは押すと一覧から選べ、PC では打てる
 */
export default function BonusInput({ value, onChange, label }: Props) {
  const fine = useFinePointer();
  return (
    <Stepper label={label} value={value} min={MIN} max={MAX} onChange={onChange} next={nextOption}>
      {fine ? (
        <TypedBonus value={value} onChange={onChange} label={label} />
      ) : (
        <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}>
          {BONUS_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {o}%
            </option>
          ))}
        </select>
      )}
    </Stepper>
  );
}

/** 打った文字から、選べる値のいちばん近いもの。数字でなければ null */
export function typedBonus(text: string): number | null {
  const raw = plainNumber(text).replace(/%$/, '');
  return /^\d+$/.test(raw) ? nearestOption(Number(raw)) : null;
}

/**
 * 打つ欄。離れたとき (Enter) に、選べる値のいちばん近いものに合わせる。↑↓ でも 1 段ずつ動く。
 * Esc でウィンドウごと閉じると blur が来ないので、消えるときにも確定する
 */
function TypedBonus({ value, onChange, label }: Props) {
  // 打っている途中の文字。null なら打っていない
  const [text, setText] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);

  const commit = () => {
    if (text === null) return;
    setText(null);
    const next = typedBonus(text);
    if (next !== null && next !== value) onChange(next);
  };
  const latest = useRef(commit);
  useLayoutEffect(() => {
    latest.current = commit;
  });
  useEffect(() => () => latest.current(), []);

  return (
    <input
      ref={box}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={text ?? `${value}%`}
      aria-label={label}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (isImeKey(e.nativeEvent)) return;
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          setText(null);
          const next = nextOption(value, e.key === 'ArrowUp' ? 1 : -1);
          if (next !== value) onChange(next);
          requestAnimationFrame(() => box.current?.select());
        }
      }}
    />
  );
}
