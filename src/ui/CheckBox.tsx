import type { MouseEvent, ReactNode } from 'react';

interface Props {
  /** 'mixed' は一部だけ (横線) */
  checked: boolean | 'mixed';
  onChange: (e: MouseEvent<HTMLButtonElement>) => void;
  /** 四角の横の文字。無ければ label で読み上げの名前を渡す */
  children?: ReactNode;
  label?: string;
  disabled?: boolean;
}

/** 印を付ける四角。文字を添えると、文字を押しても切り替わる */
export default function CheckBox({ checked, onChange, children, label, disabled }: Props) {
  const mark = checked === 'mixed' ? 'M9 16h14' : 'M8 15l6 8L27 6';
  return (
    <button
      type="button"
      className="check"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
    >
      <span className="check-box">
        {checked && (
          <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
            <path className="check-rim" d={mark} />
            <path className="check-fill" d={mark} />
          </svg>
        )}
      </span>
      {children}
    </button>
  );
}
