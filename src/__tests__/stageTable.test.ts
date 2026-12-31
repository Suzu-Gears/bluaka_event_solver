import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeEvent, makeFormation, makeItem } from '../model/factory';
import { EventDoc } from '../model/types';
import StageTable from '../screens/stages/StageTable';
import { hasDrops } from '../screens/stages/formations';

/** 9・10 の 2 ステージ。ボーナスあり 2 つと、なし 1 つ */
function sample(): EventDoc {
  const ev = makeEvent();
  ev.items = [
    makeItem('ボール', { id: 'a' }),
    makeItem('券', { id: 'b' }),
    makeItem('倒した敵の数', { id: 'c', bonus: false }),
  ];
  ev.formations = [
    makeFormation('ボール編成', { id: 'fa', bonus: { a: 100, b: 10 } }),
    makeFormation('券編成', { id: 'fb', bonus: { a: 0, b: 100 } }),
  ];
  for (const s of ev.stages) s.off = s.id !== '9' && s.id !== '10';
  for (const s of ev.stages.filter((x) => !x.off)) s.base = { a: 10, b: 20, c: 5 };
  return ev;
}
const render = (ev: EventDoc) => renderToStaticMarkup(createElement(StageTable, { ev, onItem: () => {} }));

describe('ステージの表', () => {
  it('入力欄の順番は、ステージごとに上から下。基礎を全部回ってからボーナス', () => {
    const fields = [...render(sample()).matchAll(/<input[^>]*>/g)].map(([tag]) => ({
      label: /aria-label="([^"]*)"/.exec(tag)![1],
      order: /data-nav-order="([^"]*)"/.exec(tag)![1].split(' ').map(Number),
    }));
    fields.sort((x, y) => x.order[0] - y.order[0] || x.order[1] - y.order[1] || x.order[2] - y.order[2]);
    expect(fields.map((f) => f.label)).toEqual([
      'ステージ9のボールの基礎ドロップ数',
      'ステージ9の券の基礎ドロップ数',
      'ステージ9の倒した敵の数の基礎ドロップ数',
      'ステージ10のボールの基礎ドロップ数',
      'ステージ10の券の基礎ドロップ数',
      'ステージ10の倒した敵の数の基礎ドロップ数',
      'ステージ9のボールのボーナス増加分',
      'ステージ9の券のボーナス増加分',
      'ステージ10のボールのボーナス増加分',
      'ステージ10の券のボーナス増加分',
    ]);
  });

  it('クリアの注記は、その編成で最大になるアイテムだけ', () => {
    const labels = [...render(sample()).matchAll(/aria-label="(ステージ9を[^"]*)"/g)].map((m) => m[1]);
    expect(labels).toEqual([
      'ステージ9をボール編成でクリアした (ボールが最大になる)',
      'ステージ9を券編成でクリアした (券が最大になる)',
    ]);
  });

  it('上がるが最大にならない編成には、注記を付けない', () => {
    const ev = sample();
    ev.formations.push(makeFormation('途中', { id: 'fc', bonus: { a: 50, b: 50 } }));
    expect(render(ev)).toContain('aria-label="ステージ9を途中でクリアした"');
  });
});

describe('hasDrops', () => {
  it('表に出しているステージに基礎ドロップ数があるときだけ、入力ずみとみなす', () => {
    const ev = sample();
    expect(hasDrops(ev)).toBe(true);
    for (const s of ev.stages) s.off = true;
    expect(hasDrops(ev)).toBe(false);
    expect(hasDrops(makeEvent())).toBe(false);
  });
});
