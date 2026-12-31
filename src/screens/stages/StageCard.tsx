import { useId, useRef, useState } from 'react';
import { EventDoc } from '../../model/types';
import PasteStagesSheet from '../../sheets/PasteStagesSheet';
import SectionHead from '../../ui/SectionHead';
import { useNavOrder } from '../../ui/useNavOrder';
import StageHelp from './StageHelp';
import StagePicker from './StagePicker';
import StageTable from './StageTable';
import { stageText } from '../../text';
import Phrases from '../../ui/Phrases';

/** 周回タブの「ドロップ数」から、ここまで送るための目印 (App.tsx の goTab) */
export const STAGE_CARD_ID = 'stage-card';

interface Props {
  ev: EventDoc;
  /** 表の中のアイテム名を押した */
  onItem: (id: string) => void;
}

/** ステージのカード: 見出し・表・表に出すステージの選択 */
export default function StageCard({ ev, onItem }: Props) {
  const [paste, setPaste] = useState(false);
  const [picking, setPicking] = useState(false);
  const picker = useId();
  // ステージは 1 つずつ進めながら入れるので、Tab や iOS の ∧∨ は列 (ステージ) ごとに縦へ動かす。
  // 基礎ドロップ数をすべて回ってから、ボーナスの増加分 (ふだんは「クリア」で入る) を同じ順で回る
  const card = useRef<HTMLElement>(null);
  useNavOrder(card);

  return (
    <section className="section" id={STAGE_CARD_ID} tabIndex={-1} ref={card}>
      <SectionHead title="ステージ" help={<StageHelp />} />
      <div className="panel stage-panel">
        {ev.stages.some((s) => !s.off) ? (
          <StageTable ev={ev} onItem={onItem} />
        ) : (
          <p className="help"><Phrases text={stageText.empty} /></p>
        )}
      </div>
      <div className="btn-row">
        <button className="btn btn-act" onClick={() => setPaste(true)}>
          表を貼り付け
        </button>
        <button
          className="btn"
          onClick={() => setPicking(!picking)}
          aria-expanded={picking}
          aria-controls={picking ? picker : undefined}
        >
          表示するステージ
        </button>
      </div>
      {picking && <StagePicker id={picker} stages={ev.stages} />}
      <PasteStagesSheet ev={ev} open={paste} onClose={() => setPaste(false)} />
    </section>
  );
}
