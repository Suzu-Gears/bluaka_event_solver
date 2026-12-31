import type { ReactNode } from 'react';

interface Props {
  title: string;
  /** 題の横の「?」(HelpButton) */
  help?: ReactNode;
  /** 右端に添える短い補足 */
  side?: ReactNode;
  /** 見出しの段。画面では 2、ウィンドウの中では 3 */
  level?: 2 | 3;
}

/** 見出しの帯。白い面の中には入れず、背景 (か、ウィンドウの地) に直接置く */
export default function SectionHead({ title, help, side, level = 2 }: Props) {
  const Heading = `h${level}` as const;
  return (
    <div className="section-head">
      <span className="section-title">
        <Heading>{title}</Heading>
        {help}
      </span>
      {side && <span className="section-side">{side}</span>}
    </div>
  );
}
