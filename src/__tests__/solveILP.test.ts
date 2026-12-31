import { describe, it, expect } from 'vitest';
import { solveILP, requiredAmounts, StageData, ItemData } from '../solver/ilpSolver';

/** 基礎ドロップ数にボーナス増加分を足す */
function resolveDrops(stages: StageData[], bonusAdd: number[][]): StageData[] {
  return stages.map((s, i) => ({
    ...s,
    drops: s.drops.map((d, j) => d + (bonusAdd[i]?.[j] ?? 0)),
  }));
}

describe('requiredAmounts', () => {
  it('subtracts what is already held', () => {
    expect(
      requiredAmounts([
        { name: 'A', initial: 10, target: 100 },
        { name: 'B', initial: 0, target: 50 },
      ]),
    ).toEqual([90, 50]);
  });

  it('never goes below zero', () => {
    expect(requiredAmounts([{ name: 'A', initial: 200, target: 100 }])).toEqual([0]);
  });
});

describe('solveILP', () => {
  it('minimises AP for a simple single-item goal', async () => {
    const stages: StageData[] = [
      { name: 'S1', ap: 30, drops: [3] }, // 0.10 drops/AP
      { name: 'S2', ap: 20, drops: [4] }, // 0.20 drops/AP — better
    ];
    const items: ItemData[] = [{ name: 'A', initial: 0, target: 20 }];

    const result = await solveILP(stages, items);

    expect(result.feasible).toBe(true);
    expect(result.collectedItems[0]).toBeGreaterThanOrEqual(20);
    // 5 runs of the efficient stage = 100 AP
    expect(result.totalAP).toBe(100);
    expect(result.runs).toEqual([0, 5]);
  });

  it('reports infeasibility when no stage drops a required item', async () => {
    const stages: StageData[] = [{ name: 'S1', ap: 30, drops: [3, 0] }];
    const items: ItemData[] = [
      { name: 'A', initial: 0, target: 10 },
      { name: 'B', initial: 0, target: 10 },
    ];

    const result = await solveILP(stages, items);

    expect(result.feasible).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('requires no runs when the goal is already met', async () => {
    const stages: StageData[] = [{ name: 'S1', ap: 30, drops: [3] }];
    const items: ItemData[] = [{ name: 'A', initial: 10, target: 10 }];

    const result = await solveILP(stages, items);

    expect(result.feasible).toBe(true);
    expect(result.runs).toEqual([0]);
    expect(result.totalAP).toBe(0);
  });

  // 2 段階目: 消費 AP を増やさずに余剰を最大化する
  it('maximises the chosen item without spending more AP', async () => {
    const stages: StageData[] = [
      { name: 'S1', ap: 10, drops: [5, 0] },
      { name: 'S2', ap: 10, drops: [5, 2] }, // A は同率、B も落ちる
    ];
    const items: ItemData[] = [
      { name: 'A', initial: 0, target: 10 },
      { name: 'B', initial: 0, target: 0 },
    ];

    const plain = await solveILP(stages, items);
    const maximized = await solveILP(stages, items, { maximizeItem: 1 });

    // どちらも同じ最小 AP
    expect(maximized.totalAP).toBe(plain.totalAP);
    expect(maximized.totalAP).toBe(20);
    // 最大化した側は S2 に寄せて B を 4 個拾う
    expect(maximized.maximized).toBe(true);
    expect(maximized.runs).toEqual([0, 2]);
    expect(maximized.collectedItems[1]).toBe(4);
  });

  // 2 段階目: 消費 AP を増やさずに指定ステージを多く周回する
  it('runs the chosen stage as much as possible without spending more AP', async () => {
    const stages: StageData[] = [
      { name: 'S1', ap: 10, drops: [5] },
      { name: 'S2', ap: 10, drops: [5] }, // 同じ効率
    ];
    const items: ItemData[] = [{ name: 'A', initial: 0, target: 20 }];

    const toS1 = await solveILP(stages, items, { maximizeStage: 0 });
    const toS2 = await solveILP(stages, items, { maximizeStage: 1 });

    expect(toS1.totalAP).toBe(40);
    expect(toS2.totalAP).toBe(40);
    expect(toS1.maximized).toBe(true);
    expect(toS1.runs).toEqual([4, 0]);
    expect(toS2.runs).toEqual([0, 4]);
  });

  it('does not spend more AP to favour a less efficient stage', async () => {
    const stages: StageData[] = [
      { name: 'S1', ap: 20, drops: [4] }, // 効率が悪い
      { name: 'S2', ap: 10, drops: [4] },
    ];
    const items: ItemData[] = [{ name: 'A', initial: 0, target: 40 }];

    const result = await solveILP(stages, items, { maximizeStage: 0 });

    expect(result.totalAP).toBe(100);
    expect(result.runs).toEqual([0, 10]);
  });

  it('leaves the plan untouched when the maximised item drops nowhere', async () => {
    const stages: StageData[] = [{ name: 'S1', ap: 10, drops: [5, 0] }];
    const items: ItemData[] = [
      { name: 'A', initial: 0, target: 10 },
      { name: 'B', initial: 0, target: 0 },
    ];

    const result = await solveILP(stages, items, { maximizeItem: 1 });

    expect(result.feasible).toBe(true);
    expect(result.maximized).toBe(false);
    expect(result.runs).toEqual([2]);
  });

  // 実際のワークフロー: ボーナス数が入った状態で周回する
  it('solves with the bonus drop counts entered per stage', async () => {
    const baseStages: StageData[] = [{ name: 'S1', ap: 20, drops: [4] }];
    const items: ItemData[] = [{ name: 'A', initial: 0, target: 100 }];

    // 25% 編成で反映した状態: ceil(4 * 1.25) - 4 = +1 → 5
    const boosted = resolveDrops(baseStages, [[1]]);
    expect(boosted[0].drops).toEqual([5]);

    const before = await solveILP(baseStages, items);
    const after = await solveILP(boosted, items);

    expect(before.runs[0]).toBe(25); // 100 / 4
    expect(after.runs[0]).toBe(20); // 100 / 5
    expect(after.totalAP).toBeLessThan(before.totalAP);
  });

  // ボーナス数はステージごとに独立しているので、周回先の選択そのものが変わる
  it('lets a stage with a bonus applied win over one without', async () => {
    const baseStages: StageData[] = [
      { name: 'S1', ap: 10, drops: [2] },
      { name: 'S2', ap: 10, drops: [2] },
    ];
    const items: ItemData[] = [{ name: 'A', initial: 0, target: 100 }];

    // S2 だけ +1 して 3 個にした状態
    const stages = resolveDrops(baseStages, [[0], [1]]);

    const plain = await solveILP(baseStages, items);
    const result = await solveILP(stages, items);

    // ボーナスの無い S1 だけなら 50 周 500AP、S2 に寄せれば 340AP で済む
    expect(plain.totalAP).toBe(500);
    expect(result.totalAP).toBe(340);
    // 周回の大半はボーナスの乗った S2 に寄る
    expect(result.runs[1]).toBeGreaterThanOrEqual(33);
  });
});
