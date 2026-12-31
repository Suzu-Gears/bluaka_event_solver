import { ReactNode, useEffect, useRef, useState } from 'react';

interface Props {
  children: ReactNode;
  /** 1 回目に押したあとの文言 (もう一度押すと何が起きるか) */
  confirm: string;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
}

/** 2 回目を待つ長さ。iPhone の Safari はボタンを押してもフォーカスが移らず、onBlur では戻せないので時間で戻す */
const WAIT = 5000;
/** 二重タップで 2 回目まで通ってしまわないよう、押した直後は受け付けない */
const GUARD = 500;

/** 戻しにくい操作のボタン。2 回押しで確かめ、しばらく押さないか、ほかへ移ったら 1 回目に戻る */
export default function ConfirmButton({ children, confirm, onConfirm, className = 'btn btn-act', disabled }: Props) {
  const [asked, setAsked] = useState(false);
  const askedAt = useRef(0);

  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), WAIT);
    return () => clearTimeout(timer);
  }, [asked]);

  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      // role=status の中身はボタンの名前に数えられないので、別に付ける
      aria-label={asked ? confirm : undefined}
      onBlur={() => setAsked(false)}
      onClick={() => {
        if (!asked) {
          askedAt.current = Date.now();
          setAsked(true);
        } else if (Date.now() - askedAt.current >= GUARD) {
          setAsked(false);
          onConfirm();
        }
      }}
    >
      {/* ふだんの中身は包まない (包むと、絵と字が横に並ばない) */}
      {asked ? <span role="status">{confirm}</span> : children}
    </button>
  );
}
