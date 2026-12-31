import { Stage } from '../../model/types';
import { stageAP } from '../../model/stages';
import { setStageOff } from '../../store/actions';

/** 表に出すステージを選ぶ。チェックを外すと隠す */
export default function StagePicker({ id, stages }: { id: string; stages: Stage[] }) {
  return (
    <div className="panel stage-picker" id={id}>
      {stages.map((stage) => {
        const on = !stage.off;
        return (
          <label key={stage.id} className={`stage-pick${on ? ' on' : ''}`}>
            <input type="checkbox" checked={on} onChange={() => setStageOff(stage.id, on)} />
            <span className="stage-pick-name">{stage.id}</span>
            <small>{stageAP(stage.id)}AP</small>
          </label>
        );
      })}
    </div>
  );
}
