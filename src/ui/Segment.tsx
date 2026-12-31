import type { KeyboardEvent } from 'react';

interface Props<T extends string> {
  /** 読み上げの名前 (何を選ぶか) */
  label: string;
  options: readonly { value: T; label: string }[];
  /** 選んでいるもの。どれも選んでいなければ null */
  value: T | null;
  onChange: (value: T) => void;
}

/** 1 つだけ選ぶ切り替え。Tab で入り、矢印キーで選び直す */
export default function Segment<T extends string>({ label, options, value, onChange }: Props<T>) {
  // どれも選んでいなくても、先頭には Tab で入れるようにする
  const current = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    // 修飾キー付きの矢印は、ブラウザの「戻る」などに使われる
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const next = (current + step + options.length) % options.length;
    onChange(options[next].value);
    e.currentTarget.querySelectorAll('button')[next].focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={i === current ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
