import { AppDoc, EventDoc, Formation, Item, Stage } from './types';
import { newId, tick } from './ids';
import { gameDay } from './time';
import { fullClock } from './merge';
import { SHOWN_BY_DEFAULT, STAGE_IDS } from './stages';

export function makeItem(name = '', partial: Partial<Item> = {}): Item {
  return {
    id: newId(),
    name,
    bonus: true,
    held: 0,
    target: 0,
    shop: [],
    ...partial,
  };
}

export function makeStage(id: string, partial: Partial<Stage> = {}): Stage {
  return { id, base: {}, bonus: {}, off: false, ...partial };
}

export function makeFormation(name = '', partial: Partial<Formation> = {}): Formation {
  return { id: newId(), name, bonus: {}, ...partial };
}

/** 新しいイベント。今日から 14 日間で、中身は空 */
export function makeEvent(name = '新しいイベント'): EventDoc {
  const now = Date.now();
  const ev: EventDoc = {
    id: newId(),
    meta: {
      name,
      start: gameDay(now),
      days: 14,
      prefer: null,
      createdAt: now,
    },
    items: [],
    stages: STAGE_IDS.map((id) => makeStage(id, { off: !SHOWN_BY_DEFAULT.has(id) })),
    formations: [],
    plan: null,
    runs: {},
    clock: {},
    gone: {},
  };
  ev.clock = fullClock(ev, tick());
  return ev;
}

/**
 * イベントの構成 (アイテム・ステージ・編成) だけを写した新しいイベント。
 * 所持数・計画・周回記録は引き継がない。ID は振り直す。
 */
export function duplicateEvent(src: EventDoc, name: string): EventDoc {
  const ev = makeEvent(name);
  const itemMap = new Map<string, string>();
  const items = src.items.map((it) => {
    const id = newId();
    itemMap.set(it.id, id);
    return {
      ...it,
      id,
      held: 0,
      shop: it.shop.map((e) => ({ ...e, id: newId() })),
    };
  });
  const remap = (rec: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(rec)
        .filter(([k]) => itemMap.has(k))
        .map(([k, v]) => [itemMap.get(k)!, v]),
    );
  const copy: EventDoc = {
    ...ev,
    meta: { ...ev.meta, days: src.meta.days, prefer: null },
    items,
    stages: src.stages.map((s) => ({ ...s, base: remap(s.base), bonus: {} })),
    formations: src.formations.map((f) => ({ ...f, id: newId(), bonus: remap(f.bonus) })),
  };
  copy.clock = fullClock(copy, tick());
  return copy;
}

export function makeDoc(events: EventDoc[] = [makeEvent()]): AppDoc {
  return { schema: 12, events: Object.fromEntries(events.map((e) => [e.id, e])) };
}

/** 作ったばかりで何も入力していないイベントか */
function isPristineEvent(ev: EventDoc): boolean {
  return (
    ev.items.length === 0 &&
    ev.stages.every((s) => Object.keys(s.base).length === 0 && Object.keys(s.bonus).length === 0) &&
    ev.formations.length === 0 &&
    ev.plan === null &&
    Object.keys(ev.runs).length === 0 &&
    // 作ったときの時刻はどの項目も同じ。名前・期間・ステージの表示などを変えると、その項目だけ新しくなる
    new Set(Object.values(ev.clock)).size <= 1
  );
}

/**
 * 手元に何も入力していないか (同期先の内容でそのまま置き換えてよいか)。
 * アプリが自動で作るイベントは 1 つだけなので、2 つ以上あれば自分で作ったものがある。
 * 削除したイベントがあれば、その削除を同期先に伝えるため空とみなさない
 */
export function isPristineDoc(doc: AppDoc): boolean {
  const events = Object.values(doc.events);
  return events.length === 1 && !events[0].meta.deleted && isPristineEvent(events[0]);
}

/**
 * 削除されていないイベントが 1 つも無ければ、新しいイベントを足した文書を返す。
 * 削除したイベント (削除の印) は残すので、同期先から戻ってくることはない
 */
export function withLiveEvent(doc: AppDoc): AppDoc {
  if (liveEvents(doc).length > 0) return doc;
  const ev = makeEvent();
  return { ...doc, events: { ...doc.events, [ev.id]: ev } };
}

/** 画面に出す (削除されていない) イベントを新しい順に並べる */
export function liveEvents(doc: AppDoc): EventDoc[] {
  return Object.values(doc.events)
    .filter((e) => !e.meta.deleted)
    .sort((a, b) => b.meta.createdAt - a.meta.createdAt);
}
