import { CSSProperties, ReactNode } from 'react';
import HelpButton, { Paragraphs } from '../../ui/HelpButton';
import SectionHead from '../../ui/SectionHead';
import { MaxNote, MaxedTag } from './StageMarks';
import { stageText } from '../../text';
import Phrases from '../../ui/Phrases';

const color = (c: string) => ({ '--c': c }) as CSSProperties;

/** 印と意味。印は表とまったく同じ見た目で見せる */
const LEGEND: { id: keyof typeof stageText.legend; mark: ReactNode }[] = [
  { id: 'base', mark: <span className="cell">14</span> },
  { id: 'bonus', mark: <span className="cell cell-add">12</span> },
  {
    id: 'up',
    mark: (
      <span className="cell cell-add up">
        5<span className="cell-next">→13</span>
      </span>
    ),
  },
  {
    id: 'clear',
    mark: <span className="btn btn-do clear-btn">クリア</span>,
  },
  {
    id: 'max',
    mark: (
      <MaxNote
        items={[
          { id: 'a', style: color('var(--i0)') },
          { id: 'b', style: color('var(--i1)') },
        ]}
      />
    ),
  },
  { id: 'maxed', mark: <MaxedTag /> },
  { id: 'none', mark: <span className="clear-none">―</span> },
];

export default function StageHelp() {
  return (
    <HelpButton title="ステージ">
      <dl className="legend">
        {LEGEND.map(({ id, mark }) => (
          <div key={id}>
            <dt>{mark}</dt>
            <dd><Phrases text={stageText.legend[id]} /></dd>
          </div>
        ))}
      </dl>
      <SectionHead level={3} title="入力方法" />
      <Paragraphs text={stageText.helpInput} />
      <SectionHead level={3} title="間違えたとき" />
      <Paragraphs text={stageText.helpMistake} />
    </HelpButton>
  );
}
