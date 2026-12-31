import { useEffect, useRef, useState } from 'react';
import { wholeNumber } from '../model/table';
import { fmt } from './format';
import { isImeKey } from './ime';

interface NumInputProps {
  value: number;
  onChange: (value: number) => void;
  className?: string;
  placeholder?: string;
  ariaLabel: string;
  /** 0 のときは空欄で表示する */
  blankZero?: boolean;
  max?: number;
  disabled?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  /** 0 も数字で見せる欄を空のまま離れたときの戻し方。無ければ、打つ前の値を onChange で入れ直す */
  onRestore?: () => void;
  /** 表の中での移動の順番 (useNavOrder) */
  navOrder?: string;
}

/**
 * 0 以上の整数の入力欄。
 * - iOS でテンキーが出るよう inputMode=numeric
 * - フォーカスしたら全選択して、そのまま打ち直せるようにする
 *   (PC ではクリックで入ったとき、マウスを離した時点で選択が外れてカーソルになるので、それを止める)
 * - 打っていないときは 3 桁区切りで見せる
 * - 入力中は文字列のまま持ち、空欄も許す。0 を空欄で見せる欄 (blankZero) では空欄 = 0、
 *   0 も数字で見せる欄 (所持数など) では空欄のまま離れると元の値に戻す
 *   (全選択から Backspace 1 回で 0 になって、所持数が狂うのを防ぐ)
 * - 日本語の変換中は打たれた字をそのまま見せ、確定したときに半角へ直して入れる
 *   (変換中に欄の字を書き換えると、前の字が残ったまま足される)
 */
export default function NumInput({
  value,
  onChange,
  className,
  placeholder,
  ariaLabel,
  blankZero = true,
  max,
  disabled,
  onFocus,
  onBlur,
  onRestore,
  navOrder,
}: NumInputProps) {
  const shown = blankZero && value === 0 ? '' : String(value);
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  const [editing, setEditing] = useState(false);
  const clickedIn = useRef(false);
  // 打つ直前の値 (空欄のまま離れたら戻す先)。まだ値を変えていなければ null で、
  // フォーカス中に同期で value が変わっても、離れるときに古い値へ戻さない
  const beforeEdit = useRef<number | null>(null);
  // 最後に受け付けた字 (数字でない字が確定したら戻す先)
  const accepted = useRef(shown);
  const composing = useRef(false);

  const accept = (typed: string) => {
    const raw = wholeNumber(typed);
    if (raw !== null) accepted.current = raw;
    setText(accepted.current);
    if (raw === null || (raw === '' && !blankZero)) return;
    let n = raw === '' ? 0 : Number(raw);
    if (max !== undefined) n = Math.min(n, max);
    if (n === value) return;
    beforeEdit.current ??= value;
    onChange(n);
  };

  // 外から値が変わったら表示を合わせる (入力中は邪魔しない)
  useEffect(() => {
    if (!focused.current) setText(shown);
  }, [shown]);

  return (
    <input
      className={`num-input${className ? ` ${className}` : ''}`}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      enterKeyHint="done"
      value={editing || shown === '' ? text : fmt(value)}
      placeholder={placeholder ?? (blankZero ? '0' : '')}
      aria-label={ariaLabel}
      disabled={disabled}
      data-nav-order={navOrder}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isImeKey(e.nativeEvent)) e.currentTarget.blur();
      }}
      onMouseDown={() => {
        clickedIn.current = !focused.current;
      }}
      onMouseUp={(e) => {
        if (clickedIn.current) e.preventDefault();
        clickedIn.current = false;
      }}
      onFocus={(e) => {
        focused.current = true;
        setEditing(true);
        setText(shown);
        accepted.current = shown;
        beforeEdit.current = null;
        onFocus?.();
        const el = e.currentTarget;
        el.select();
        // iOS Safari はフォーカス直後の select() を無視することがあるので次のフレームでもう一度
        requestAnimationFrame(() => el.setSelectionRange(0, el.value.length));
      }}
      onBlur={(e) => {
        // 変換を確定しないまま離れても、打った数を失わない
        if (composing.current) accept(e.currentTarget.value);
        composing.current = false;
        focused.current = false;
        setEditing(false);
        const before = beforeEdit.current;
        if (accepted.current === '' && !blankZero && before !== null) {
          if (onRestore) onRestore();
          else if (value !== before) onChange(before);
        }
        setText(shown);
        onBlur?.();
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={(e) => {
        composing.current = false;
        accept(e.currentTarget.value);
      }}
      onChange={(e) => {
        if (composing.current) setText(e.target.value);
        else accept(e.target.value);
      }}
    />
  );
}
