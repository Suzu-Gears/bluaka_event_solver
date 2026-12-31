import { useMemo, useState } from 'react';
import { EventDoc } from '../model/types';
import { StageTableResult, matchColumns, parseStageTable } from '../model/stageTable';
import { importStages } from '../store/actions';
import ItemDot from '../ui/ItemDot';
import ScrollTable from '../ui/ScrollTable';
import SectionHead from '../ui/SectionHead';
import Sheet from '../ui/Sheet';
import { itemStyle } from '../ui/format';
import { pasteStagesText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  open: boolean;
  onClose: () => void;
}

const PLACEHOLDER = `ステージ\tAP\tイベントPt\t銅の欠片
9\t20\t14\t36
10\t20\t14\t0`;

export default function PasteStagesSheet({ ev, open, onClose }: Props) {
  const [text, setText] = useState('');
  const table = useMemo(() => parseStageTable(text), [text]);
  const { rows, problems } = table;

  return (
    <Sheet
      open={open}
      title="表の貼り付け"
      onClose={onClose}
      footer={
        <button
          className="btn btn-primary"
          disabled={rows.length === 0}
          onClick={() => {
            importStages(table);
            setText('');
            onClose();
          }}
        >
          {rows.length > 0 ? `${rows.length}ステージを取り込む` : '取り込む'}
        </button>
      }
    >
      <p className="help">
        <Phrases text={pasteStagesText.guide} />
      </p>
      <textarea
        aria-label="貼り付ける表"
        className="paste-area"
        value={text}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
      {rows.length > 0 && <Preview ev={ev} table={table} />}
      {text.trim() !== '' && (problems.length > 0 || rows.length === 0) && (
        <div className="notice" role="status">
          <div>
            <b>{rows.length > 0 ? '読めなかった所' : pasteStagesText.unreadable}</b>
            {problems.map((p) => (
              <p key={p}>
                <Phrases text={p} />
              </p>
            ))}
            {problems.length === 0 && <p><Phrases text={pasteStagesText.unreadableHint} /></p>}
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** 取り込む中身。どのステージの、どのアイテムに、いくつ入るか */
function Preview({ ev, table }: { ev: EventDoc; table: StageTableResult }) {
  const columns = matchColumns(ev.items, table);
  return (
    <div className="sheet-section">
      <SectionHead level={3} title="取り込む内容" />
      <ScrollTable>
        <table className="grid formation-grid paste-grid">
          <thead>
            <tr>
              <th className="col-head">ステージ</th>
              {columns.map(({ index, name }, j) => (
                <th key={j} className="item-col">
                  <span className="th-item" style={index >= 0 ? itemStyle(ev.items, index) : undefined}>
                    {index >= 0 ? <ItemDot item={ev.items[index]} /> : <span className="tag tag-new">新規</span>}
                    <span>{name}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.name}>
                <th className="col-head">{row.name}</th>
                {row.drops.map((n, j) => (
                  <td key={j} className={`item-col pct${n === 0 ? ' zero' : ''}`}>
                    {n}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
      <p className="help">
        <Phrases text={pasteStagesText.overwrite(columns.some((c) => c.index < 0))} />
      </p>
    </div>
  );
}
