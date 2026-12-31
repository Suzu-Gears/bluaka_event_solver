import type { CSSProperties, ReactNode } from 'react';

interface Props {
  /** 満ちた割合 (0〜1) */
  ratio: number;
  /** そのうち、初めから持っていた分の割合 (0〜1)。薄い色で塗る */
  first?: number;
  /** 棒の高さ (px)。無ければ 12、数字を重ねる棒は 24 */
  height?: number;
  /** 棒の中央に重ねる数字。あれば太い棒にする */
  text?: ReactNode;
  /** 読み上げの名前。数字や文がそばにあるときは省き、読み上げから外す */
  label?: string;
}

const pct = (n: number) => `${Math.min(100, Math.max(0, n * 100))}%`;

/** 進み具合の棒。満ちた部分の色は、親の --c (アイテムの色) か、無ければ画面の色 */
export default function Bar({ ratio, first = 0, height, text, label }: Props) {
  const role = label
    ? {
        role: 'progressbar',
        'aria-label': label,
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': Math.floor(Math.min(1, Math.max(0, ratio)) * 100),
        'aria-valuetext': typeof text === 'string' ? text : undefined,
      }
    : { 'aria-hidden': text === undefined ? true : undefined };
  return (
    <span
      className={`bar${text === undefined ? '' : ' bar-lg'}`}
      style={
        {
          '--full': pct(ratio),
          '--first': pct(Math.min(first, ratio)),
          '--h': height === undefined ? undefined : `${height}px`,
        } as CSSProperties
      }
      {...role}
    >
      {text !== undefined && <span className="bar-num">{text}</span>}
    </span>
  );
}
