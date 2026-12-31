import { beforeEach, describe, expect, it } from 'vitest';
import { makeDoc, makeEvent, makeItem } from '../model/factory';
import { effectiveTarget, estimatedHeld } from '../model/derive';
import { MAX_DAYS, moveStart, periodEnd } from '../model/period';
import { exchangeCount, isExchangeAll, makeShopEntry, shopTotal, toggleExchange } from '../model/shop';
import {
  addShopEntries,
  applyPlan,
  createEvent,
  discardEmptyShopEntry,
  recordRun,
  restoreInitialHeld,
  setAllShop,
  setCurrentHeld,
  updateMeta,
} from '../store/actions';
import { activeEvent, clearToast, getState, replaceDocFromSync } from '../store/store';

describe('在庫が無制限の景品', () => {
  const credit = makeShopEntry({ name: 'クレジットポイント', price: 5, stock: 0, count: 100 });

  it('前の版で「すべて交換」が付いていても、入れた個数で数える', () => {
    const entry = { ...credit, all: true };
    expect(isExchangeAll(entry)).toBe(false);
    expect(exchangeCount(entry)).toBe(100);
    expect(shopTotal([entry])).toBe(500);
  });

  it('チェックは、個数があれば外し、無ければ個数を入れてもらう', () => {
    expect(toggleExchange(credit)).toEqual({ all: false, count: 0 });
    expect(toggleExchange({ ...credit, count: 0 })).toBeNull();
    expect(toggleExchange({ ...credit, count: 0, all: true })).toBeNull();
  });

  it('在庫がある景品は「すべて交換」を切り替え、入れた個数を残す', () => {
    const entry = makeShopEntry({ price: 10, stock: 30, count: 5 });
    expect(toggleExchange(entry)).toEqual({ all: true });
    expect(toggleExchange({ ...entry, all: true })).toEqual({ all: false });
    expect(toggleExchange({ ...entry, all: true, count: 30 })).toEqual({ all: false, count: 0 });
  });
});

describe('開始日の変更', () => {
  const meta = { start: '2026-10-08', days: 14 };

  it('終了日で決めているときは終了日を保つ', () => {
    const next = moveStart(meta, '2026-10-10', true);
    expect(next).toEqual({ start: '2026-10-10', days: 12 });
    expect(periodEnd({ ...meta, ...next })).toBe('2026-10-21');
  });

  it('日数で決めているときは日数を保つ', () => {
    expect(moveStart(meta, '2026-10-10', false)).toEqual({ start: '2026-10-10' });
  });

  it('1〜60 日に収まらないときは日数を保つ', () => {
    expect(moveStart(meta, '2026-10-21', true)).toEqual({ start: '2026-10-21', days: 1 });
    expect(moveStart(meta, '2026-10-22', true)).toEqual({ start: '2026-10-22' });
    expect(moveStart(meta, '2026-08-23', true)).toEqual({ start: '2026-08-23', days: MAX_DAYS });
    expect(moveStart(meta, '2026-08-22', true)).toEqual({ start: '2026-08-22' });
  });
});

describe('ストアの操作', () => {
  const item = () => activeEvent()!.items[0];
  const setup = (shop = [] as ReturnType<typeof makeShopEntry>[]) => {
    const ev = makeEvent('テスト');
    ev.items = [makeItem('A', { held: 100, shop })];
    ev.stages.find((s) => s.id === '9')!.base = { [ev.items[0].id]: 36 };
    replaceDocFromSync(makeDoc([ev]));
    clearToast();
  };
  beforeEach(() => setup());

  it('所持数の入力を取りやめても、打っている間に入った周回の分は残る', () => {
    const initial = item().held;
    setCurrentHeld(item().id, 5);
    recordRun('9', 10, '9を10周');
    restoreInitialHeld(item().id, initial);
    expect(estimatedHeld(activeEvent()!, item())).toBe(460);
  });

  it('計算を待つ間に別のイベントへ切り替えても、計算したイベントに計画が入る', () => {
    const solved = activeEvent()!.id;
    createEvent('別のイベント');
    applyPlan(solved, { solvedAt: 1, runs: { '9': 5 }, done: { '9': 0 }, totalAP: 75, inputKey: 'k' });
    expect(activeEvent()!.plan ?? null).toBeNull();
    expect(getState().doc.events[solved].plan?.runs).toEqual({ '9': 5 });
  });

  it('何も入れずに閉じた景品は、追加の履歴も残さない', () => {
    const before = getState().history.length;
    const empty = makeShopEntry();
    addShopEntries(item().id, [empty], false);
    discardEmptyShopEntry(item().id, empty.id);
    expect(item().shop).toHaveLength(0);
    expect(getState().history).toHaveLength(before);
  });

  it('「すべて交換」は、無制限の景品の個数を残す', () => {
    setup([
      makeShopEntry({ price: 10, stock: 30 }),
      makeShopEntry({ price: 5, stock: 0, count: 100 }),
      makeShopEntry({ price: 1, stock: 0 }),
    ]);
    setAllShop(item().id, true);
    expect(item().shop.map((e) => [e.all, exchangeCount(e)])).toEqual([[true, 30], [false, 100], [false, 0]]);
    expect(effectiveTarget(item())).toBe(800);
    expect(getState().toast?.message).toContain('1件は個数を入力してください');
    setAllShop(item().id, false);
    expect(effectiveTarget(item())).toBe(0);
  });

  it('変えるものが無くても、個数が要ることは伝える', () => {
    setup([makeShopEntry({ price: 1, stock: 0 })]);
    setAllShop(item().id, true);
    expect(getState().history).toHaveLength(0);
    expect(getState().toast).toMatchObject({ undo: false, message: '∞の1件は個数を入力してください' });
  });

  it('作ったイベントに切り替わり、続けて名前を直すのでトーストは出さない', () => {
    createEvent('新しいイベント');
    expect(activeEvent()!.meta.name).toBe('新しいイベント');
    expect(getState().toast).toBeNull();
  });
});

describe('イベントの設定', () => {
  it('表示していないイベントを、切り替えずに直せる', () => {
    createEvent('夏');
    const summer = activeEvent()!;
    createEvent('冬');
    updateMeta({ name: '夏の復刻', days: 7 }, undefined, summer.id);
    expect(activeEvent()!.meta.name).toBe('冬');
    expect(getState().doc.events[summer.id].meta).toMatchObject({ name: '夏の復刻', days: 7 });
  });
});
