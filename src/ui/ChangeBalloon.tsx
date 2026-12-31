import type { ReactNode } from 'react';

interface Props {
  /** 吹き出しの中身。null なら出さない */
  children: ReactNode;
  /** 読み上げのための id。ボタンの aria-describedby に渡す */
  id: string;
  /** 吹き出しを付けるボタン */
  button: ReactNode;
  /** あとから出る内容を、読み上げにも知らせる */
  live?: boolean;
}

/** 押すと何がどう変わるかを、ボタンの右上に重ねて見せる吹き出し (ゲームの「掃討開始」の AP と同じ) */
export default function ChangeBalloon({ children, id, button, live }: Props) {
  return (
    <div className="balloon-host">
      <span className="balloon" id={id} role={live ? 'status' : undefined}>
        {children}
      </span>
      {button}
    </div>
  );
}

/** 「残り108→72周」。変わったあとの数だけ濃くする */
export function LeftChange({ from, to, unit }: { from: string; to: string; unit: string }) {
  return (
    <>
      残り{from}→<b>{to}{unit}</b>
    </>
  );
}
