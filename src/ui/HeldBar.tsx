import Bar from './Bar';
import { fmt } from './format';

interface Props {
  /** 入力した初期所持数 */
  initial: number;
  /** 現在所持数 (初期所持数 + その後の周回で集めた数) */
  current: number;
  target: number;
}

/**
 * 目標に対する所持数の棒 (ゲームのイベントPt の棒と同じ)。中央に「8,192 / 15,000」。
 * 初期所持数の分は薄い色、その後に周回で集めた分はアイテムの色で塗り分ける (色は親の --c を使う)
 */
export default function HeldBar({ initial, current, target }: Props) {
  if (target <= 0) return <Bar ratio={0} text={fmt(current)} />;
  return (
    <Bar
      ratio={current / target}
      first={Math.max(0, Math.min(initial, current)) / target}
      text={
        <span className="bar-pair">
          <span>{fmt(current)}</span> <span>/</span> <span>{fmt(target)}</span>
        </span>
      }
    />
  );
}
