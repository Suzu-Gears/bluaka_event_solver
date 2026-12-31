import { EventDoc, PER_STUDENT_BONUS, TEAM_SIZE } from '../model/types';
import { formationFloor } from '../model/bonus';
import { itemName } from '../model/derive';
import { deleteFormation, setFormationBonus, updateFormation } from '../store/actions';
import SectionHead from '../ui/SectionHead';
import Sheet from '../ui/Sheet';
import Icon from '../ui/Icon';
import TextInput from '../ui/TextInput';
import { itemStyle } from '../ui/format';
import ItemDot from '../ui/ItemDot';
import BonusInput from '../ui/BonusInput';
import { formationText } from '../text';
import Phrases from '../ui/Phrases';

interface Props {
  ev: EventDoc;
  formationId: string | null;
  /** 前後の編成へ移る */
  onSelect: (id: string) => void;
  onClose: () => void;
}

/** 編成のボーナス値 (ゲームの編成画面に出ている合計値) を入れる */
export default function FormationSheet({ ev, formationId, onSelect, onClose }: Props) {
  const index = ev.formations.findIndex((f) => f.id === formationId);
  const formation = index >= 0 ? ev.formations[index] : null;
  if (!formation) return null;
  // 端のボタンを disabled にすると、着いたときにフォーカスが外れるので aria-disabled にする
  const prev = ev.formations[index - 1];
  const next = ev.formations[index + 1];

  return (
    <Sheet
      open
      title={formation.name || `編成${index + 1}`}
      onClose={onClose}
      footer={
        ev.formations.length > 1 && (
          <>
            <button className="btn" onClick={() => prev && onSelect(prev.id)} aria-disabled={!prev}>
              <Icon name="left" size={18} strokeWidth={3} />
              前の編成
            </button>
            <button className="btn" onClick={() => next && onSelect(next.id)} aria-disabled={!next}>
              次の編成
              <Icon name="right" size={18} strokeWidth={3} />
            </button>
          </>
        )
      }
    >
      <label className="field">
        <span className="field-label">編成名</span>
        <TextInput
          value={formation.name}
          onChange={(e) => updateFormation(formation.id, { name: e.target.value })}
        />
      </label>

      <div className="sheet-section">
        <SectionHead level={3} title="ボーナス値" />
        {ev.items.some((item) => item.bonus) && (
          <div className="bonus-list">
            {ev.items.map((item, j) => {
              if (!item.bonus) return null;
              const value = formation.bonus[item.id] ?? 0;
              const floor = formationFloor(formation, item.id, ev.stages);
              return (
                // 編成を移ったとき、打ちかけの値を次の編成へ持ち越さない
                <div className="bonus-edit" key={`${formation.id} ${item.id}`} style={itemStyle(ev.items, j)}>
                  <div className="bonus-edit-name">
                    <ItemDot item={item} />
                    <span>{itemName(item, j)}</span>
                    {floor !== null && floor < value && (
                      <span className="sub">{floor}%でも同じ数</span>
                    )}
                  </div>
                  <BonusInput
                    value={value}
                    onChange={(v) => setFormationBonus(formation.id, item.id, v)}
                    label={`${itemName(item, j)}のボーナス値`}
                  />
                </div>
              );
            })}
          </div>
        )}
        <p className="help">
          <Phrases text={formationText.range(PER_STUDENT_BONUS.join(' / '), TEAM_SIZE)} />
        </p>
      </div>

      <button
        className="btn btn-act btn-danger"
        onClick={() => {
          deleteFormation(formation.id, formation.name || `編成${index + 1}`);
          onClose();
        }}
      >
        この編成を削除
      </button>
    </Sheet>
  );
}
