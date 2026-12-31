import { Draft } from 'immer';
import { EventDoc } from '../model/types';
import { normalizeEvent } from '../model/normalize';
import { makeFormation } from '../model/factory';
import { newId, tick } from '../model/ids';
import { fullClock } from '../model/merge';
import { commit, setLocal } from './store';
import { transferText } from '../text';

const KIND = 'bluaka-event-solver/event';

/**
 * 誰が使っても同じ内容 (名前と期間・アイテム・交換所の景品・ステージの基礎ドロップ数) だけを残す。
 * 所持数・目標・交換する景品・編成・増加分・優先条件・計画・記録は、人によって違うので空にする。
 * 編成は、アイテムを追加したときと同じように、アイテムごとに空のものを作る
 */
function sharedPart(ev: EventDoc): EventDoc {
  return {
    ...ev,
    meta: { ...ev.meta, prefer: null },
    items: ev.items.map((it) => ({
      ...it,
      held: 0,
      target: 0,
      shop: it.shop.map((e) => ({ ...e, all: false, count: 0 })),
    })),
    stages: ev.stages.map((s) => ({ ...s, bonus: {} })),
    formations: ev.items.filter((it) => it.bonus).map((it) => makeFormation(`${it.name}編成`)),
    plan: null,
    runs: {},
    clock: {},
    gone: {},
  };
}

/** イベントを共有用の JSON にする */
export function exportEvent(ev: EventDoc): string {
  return JSON.stringify({ kind: KIND, event: sharedPart(ev) });
}

/** 書き出した JSON を新しいイベントとして読み込む。読み込んだイベント名を返す */
export function importEvent(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    throw new Error(transferText.badData);
  }
  const raw = (parsed as { kind?: unknown; event?: unknown })?.event ?? parsed;
  // 以前の版の書き出しには、相手の所持数や目標なども入っている
  const ev = sharedPart(normalizeEvent(raw, newId()));
  ev.meta.createdAt = Date.now();
  delete ev.meta.deleted;
  ev.clock = fullClock(ev, tick());
  commit(`イベント「${ev.meta.name}」を読み込み`, (draft) => {
    draft.events[ev.id] = ev as Draft<EventDoc>;
  });
  setLocal({ activeEventId: ev.id, tab: 'stages' });
  return ev.meta.name;
}
