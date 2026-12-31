import { CSSProperties, useState } from 'react';
import { EventDoc } from '../model/types';
import ItemSheet from '../sheets/ItemSheet';
import FormationsCard from './stages/FormationsCard';
import ItemsCard from './stages/ItemsCard';
import StageCard from './stages/StageCard';
import { hasDrops } from './stages/formations';

/**
 * ステージタブ: アイテム・ボーナス編成・ステージをまとめて入力する。
 * ステージは進めながら 1 つずつ分かるので、基礎ドロップ数を入れたその場で
 * 「クリア」を押せるよう、ボーナスの増加分とクリアボタンもステージの表に置く。
 */
export default function StagesScreen({ ev }: { ev: EventDoc }) {
  return <Layout key={ev.id} ev={ev} />;
}

/**
 * ドロップ数を入れたあとは、毎回さわるステージの表を先頭に置く (アイテムは表の名前の行から開く)。
 * まだ何も入れていないうちは、入れる順 (アイテム → 編成 → ステージ) に並べる。
 * 打っている途中で並びが入れ替わらないよう、どちらにするかは画面を開いたときに決める
 */
function Layout({ ev }: { ev: EventDoc }) {
  const [started] = useState(() => hasDrops(ev));
  const [item, setItem] = useState<string | 'new' | null>(null);
  // アイテムを全部消したら、足すところから見せる
  const stageFirst = started && ev.items.length > 0;

  const stages = (
    <div key="stages" className="stages-col table">
      <StageCard ev={ev} onItem={setItem} />
    </div>
  );
  const setup = (
    <div key="setup" className="stages-col">
      {!stageFirst && <ItemsCard ev={ev} onItem={setItem} />}
      <FormationsCard ev={ev} onAddItem={stageFirst ? () => setItem('new') : undefined} />
    </div>
  );

  // 広い画面で、表とボーナス編成を横に並べるか上下に分けるかを、ステージの数で決める (CSS)
  const columns = { '--n': ev.stages.filter((s) => !s.off).length } as CSSProperties;

  return (
    <div className="screen stages-screen">
      <div className="stages-layout" style={columns}>
        {stageFirst ? [stages, setup] : [setup, stages]}
      </div>
      <ItemSheet ev={ev} target={item} onClose={() => setItem(null)} />
    </div>
  );
}
