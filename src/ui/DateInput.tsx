import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isImeKey } from './ime';

interface Props {
  /** 日付 (YYYY-MM-DD) */
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  min?: string;
  max?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 日付の欄。type=date は 1 文字打つごとに途中の日付 (12 月の「1」で 1 月など) を知らせてくるので、
 * 打っている間は手元に持ち、離れたとき・Enter・ウィンドウを閉じたときに決める。
 * カレンダーで選んだとき (キーを打っていないとき) は、その場で決める。範囲の外の日付は元に戻す
 */
export default function DateInput({ value, onChange, ariaLabel, min, max = '9999-12-31' }: Props) {
  // 打っている途中の値。null なら打っていない
  const [draft, setDraft] = useState<string | null>(null);
  const typing = useRef(false);

  const accept = (next: string | null) => {
    if (next !== null && next !== value && DATE.test(next) && (!min || next >= min) && next <= max) onChange(next);
  };
  const commit = () => {
    typing.current = false;
    accept(draft);
    setDraft(null);
  };

  // 打ったままウィンドウを閉じても、入れた日付を失わない
  const flush = useRef(() => {});
  useLayoutEffect(() => {
    flush.current = () => accept(draft);
  });
  useEffect(() => () => flush.current(), []);

  return (
    <input
      className="text-input"
      type="date"
      value={draft ?? value}
      min={min}
      max={max}
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (!isImeKey(e.nativeEvent)) e.currentTarget.blur();
        }
        else if (e.key !== 'Tab' && e.key !== 'Escape') typing.current = true;
      }}
      onPointerDown={() => {
        typing.current = false;
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (typing.current) setDraft(next);
        else {
          setDraft(null);
          accept(next);
        }
      }}
      onBlur={commit}
    />
  );
}
