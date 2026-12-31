import { InputHTMLAttributes, forwardRef } from 'react';

type TextInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>;

/**
 * 名前などを入れる 1 行の文字入力欄。
 * iOS Safari は autocomplete="off" を無視し、見出し (label) などの文言から人名欄と
 * 推測して連絡先の自動入力を提案してくる。見出しが「名前」だと出るが、
 * 「ステージ名」「アイテム名」のようにすれば出ない (iOS 18 の実機で確認)。
 * 見出しや placeholder、欄のすぐ上の説明に「名前」を入れないこと。
 */
const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={`text-input${className ? ` ${className}` : ''}`}
      type="text"
      autoComplete="off"
      enterKeyHint="done"
      {...props}
    />
  );
});

export default TextInput;
