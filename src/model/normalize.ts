import {
  AppDoc,
  EventDoc,
  EventMeta,
  Formation,
  Item,
  Plan,
  Prefer,
  RunEntry,
  ShopEntry,
  Stage,
} from './types';
import { newId, observeTick } from './ids';
import { snapToBonusOption } from './bonus';
import { DAY_MS, gameDay } from './time';
import { STAGE_IDS } from './stages';
import { transferText } from '../text';

/** 削除したイベントの中身を残しておく期間 */
const KEEP_DELETED_MS = 30 * DAY_MS;

// ── 値の検査 ───────────────────────────────────────────────────────────────

function int(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER, fallback = 0): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 数の表に整える。0 は書かない。keys があれば、そこに無いキーは捨てる */
function numRecord(value: unknown, keys: Set<string> | null, max = Number.MAX_SAFE_INTEGER, min = 0) {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(value))) {
    if (keys && !keys.has(k)) continue;
    const n = int(v, min, max);
    if (n !== 0) out[k] = n;
  }
  return out;
}

function normalizeShopEntry(raw: unknown): ShopEntry {
  const e = obj(raw);
  return {
    id: str(e.id) || newId(),
    name: str(e.name),
    price: int(e.price),
    stock: int(e.stock),
    all: e.all === true,
    count: int(e.count),
  };
}

function normalizeItem(raw: unknown): Item {
  const it = obj(raw);
  return {
    id: str(it.id) || newId(),
    name: str(it.name),
    // 空にした略称も残す (空にしたことを同期で伝えるため)
    ...(typeof it.short === 'string' ? { short: it.short } : {}),
    bonus: it.bonus !== false,
    held: int(it.held, -Number.MAX_SAFE_INTEGER),
    target: int(it.target),
    shop: arr(it.shop).map(normalizeShopEntry),
  };
}

/** ステージは 1〜12 を番号順にそろえる。無い番号は空で隠したステージにする */
function normalizeStages(raw: unknown[], itemIds: Set<string>): Stage[] {
  const byId = new Map(raw.map((r) => [str(obj(r).id), obj(r)]));
  return STAGE_IDS.map((id) => {
    const s = byId.get(id);
    return {
      id,
      base: numRecord(s?.base, itemIds),
      bonus: numRecord(s?.bonus, itemIds),
      off: s ? s.off === true : true,
    };
  });
}

function normalizeFormation(raw: unknown, itemIds: Set<string>): Formation {
  const f = obj(raw);
  const bonus: Record<string, number> = {};
  for (const [k, v] of Object.entries(numRecord(f.bonus, itemIds, 1000))) {
    bonus[k] = snapToBonusOption(v);
  }
  return { id: str(f.id) || newId(), name: str(f.name), bonus };
}

function normalizePlan(raw: unknown, stageIds: Set<string>): Plan | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = obj(raw);
  return {
    solvedAt: int(p.solvedAt),
    runs: numRecord(p.runs, stageIds),
    // 残りの補正の記録があると負になることもある
    done: numRecord(p.done, stageIds, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER),
    totalAP: int(p.totalAP),
    inputKey: str(p.inputKey),
  };
}

function normalizeRun(raw: unknown): RunEntry | null {
  const r = obj(raw);
  const id = str(r.id);
  const stageId = str(r.stageId);
  if (!id || !STAGE_IDS.includes(stageId)) return null;
  const entry: RunEntry = {
    id,
    at: int(r.at),
    stageId,
    count: int(r.count, -100000, 100000),
    // 消したアイテムの分も残す。アイテムの削除を元に戻したとき、所持数に数え直せるように
    drops: numRecord(r.drops, null),
    t: int(r.t),
  };
  if (r.del === true) entry.del = true;
  observeTick(entry.t);
  return entry;
}

function normalizePrefer(m: Record<string, unknown>): Prefer | null {
  const p = obj(m.prefer);
  if ((p.kind === 'item' || p.kind === 'stage') && typeof p.id === 'string' && p.id) {
    return { kind: p.kind, id: p.id };
  }
  return null;
}

function normalizeMeta(raw: unknown): EventMeta {
  const m = obj(raw);
  const meta: EventMeta = {
    name: str(m.name, 'イベント'),
    start: /^\d{4}-\d{2}-\d{2}$/.test(str(m.start)) ? str(m.start) : gameDay(Date.now()),
    days: int(m.days, 1, 60, 14),
    prefer: normalizePrefer(m),
    createdAt: int(m.createdAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
  };
  if (m.deleted === true) meta.deleted = true;
  return meta;
}

/** 任意の値をイベントに整える。読めなければ例外 */
export function normalizeEvent(raw: unknown, idOverride?: string): EventDoc {
  const e = obj(raw);
  if (!e.meta || !Array.isArray(e.items) || !Array.isArray(e.stages)) {
    throw new Error(transferText.notEvent);
  }
  const items = arr(e.items).map(normalizeItem);
  const itemIds = new Set(items.map((i) => i.id));
  const stages = normalizeStages(arr(e.stages), itemIds);
  const stageIds = new Set(stages.map((s) => s.id));
  const meta = normalizeMeta(e.meta);
  if (meta.prefer && !(meta.prefer.kind === 'item' ? itemIds : stageIds).has(meta.prefer.id)) {
    meta.prefer = null;
  }

  const runs: Record<string, RunEntry> = {};
  for (const r of Object.values(obj(e.runs))) {
    const entry = normalizeRun(r);
    if (entry) runs[entry.id] = entry;
  }

  const clock: Record<string, number> = {};
  for (const [key, t] of Object.entries(obj(e.clock))) {
    const n = int(t);
    if (n > 0) {
      clock[key] = n;
      observeTick(n);
    }
  }
  const gone: Record<string, number> = {};
  for (const [id, t] of Object.entries(obj(e.gone))) {
    const n = int(t);
    if (n > 0) gone[id] = n;
  }

  return {
    id: idOverride ?? (str(e.id) || newId()),
    meta,
    items,
    stages,
    formations: arr(e.formations).map((f) => normalizeFormation(f, itemIds)),
    plan: normalizePlan(e.plan, stageIds),
    runs,
    clock,
    gone,
  };
}

/**
 * 削除してから時間のたったイベントを、削除の印だけに縮める (文書の大きさには上限があるので)。
 * 削除した直後は「元に戻す」ために中身を残す
 */
function shrinkDeleted(ev: EventDoc, now: number): EventDoc {
  const deletedAt = ev.clock['meta.deleted'] ?? 0;
  if (!ev.meta.deleted || deletedAt === 0 || now - deletedAt < KEEP_DELETED_MS) return ev;
  return {
    id: ev.id,
    meta: { ...ev.meta, prefer: null },
    items: [],
    stages: normalizeStages([], new Set()),
    formations: [],
    plan: null,
    runs: {},
    clock: Object.fromEntries(Object.entries(ev.clock).filter(([key]) => key.startsWith('meta.'))),
    gone: {},
  };
}

/** 任意の値を文書に整える。読めなければ例外 */
export function normalizeDoc(raw: unknown, now = Date.now()): AppDoc {
  const d = obj(raw);
  // 読む側が受け止めるので、画面には出ない
  if (d.schema !== 12) throw new Error('対応していない形式です。');
  const events: Record<string, EventDoc> = {};
  for (const [id, ev] of Object.entries(obj(d.events))) {
    try {
      events[id] = shrinkDeleted(normalizeEvent(ev, id), now);
    } catch {
      // 壊れたイベントは読み飛ばす
    }
  }
  return { schema: 12, events };
}
