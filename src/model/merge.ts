/**
 * 同期のための時刻の刻印とマージ。
 *
 * 値をレジスタ (meta の各項目・計画・並び順・アイテム等の各項目) に分け、
 * レジスタごとに「最後に書いた方が勝つ」でマージする。周回記録は 1 件ずつ足し合わせる。
 * オフラインで編集した端末が後から同期しても、別々の項目の変更はどちらも残る。
 */
import {
  AppDoc,
  COLLECTIONS,
  CollectionKey,
  EventDoc,
  EventMeta,
  META_FIELDS,
  RunEntry,
} from './types';
import { itemName } from './derive';

type Entity = { id: string } & Record<string, unknown>;

export function metaKey(field: string): string {
  return `meta.${field}`;
}

export function orderKey(coll: CollectionKey): string {
  return `order.${coll}`;
}

export function fieldKey(coll: CollectionKey, id: string, field: string): string {
  return `${coll}.${id}.${field}`;
}

function fieldsOf(entity: object): string[] {
  return Object.keys(entity).filter((k) => k !== 'id');
}

function entities(ev: EventDoc, coll: CollectionKey): Entity[] {
  return ev[coll] as unknown as Entity[];
}

function sameOrder(a: Entity[], b: Entity[]): boolean {
  return a.length === b.length && a.every((e, i) => e.id === b[i].id);
}

// ── 刻印 ──────────────────────────────────────────────────────────────────

/** イベントのすべてのレジスタに時刻 t を刻んだ clock */
export function fullClock(ev: EventDoc, t: number): Record<string, number> {
  const clock: Record<string, number> = {};
  for (const f of META_FIELDS) clock[metaKey(f)] = t;
  clock.plan = t;
  for (const coll of COLLECTIONS) {
    clock[orderKey(coll)] = t;
    for (const e of entities(ev, coll)) {
      for (const f of fieldsOf(e)) clock[fieldKey(coll, e.id, f)] = t;
    }
  }
  return clock;
}

/**
 * prev から next への変更を調べ、変わったレジスタと周回記録に新しい時刻を刻む。
 * next は書き換え可能な下書き (immer の Draft) を渡す。
 */
export function stampEvent(
  prev: EventDoc | undefined,
  after: EventDoc,
  draft: EventDoc,
  tick: () => number,
): void {
  if (!prev) {
    draft.clock = fullClock(after, tick());
    for (const id of Object.keys(after.runs)) draft.runs[id].t = tick();
    return;
  }
  if (prev === after) return;

  if (prev.meta !== after.meta) {
    for (const f of META_FIELDS) {
      if (prev.meta[f] !== after.meta[f]) draft.clock[metaKey(f)] = tick();
    }
  }
  if (prev.plan !== after.plan) draft.clock.plan = tick();

  for (const coll of COLLECTIONS) {
    const before = entities(prev, coll);
    const now = entities(after, coll);
    if (before === now) continue;
    if (!sameOrder(before, now)) draft.clock[orderKey(coll)] = tick();
    const prevMap = new Map(before.map((e) => [e.id, e]));
    const nowIds = new Set(now.map((e) => e.id));
    for (const e of now) {
      const p = prevMap.get(e.id);
      if (p === e) continue;
      for (const f of fieldsOf(e)) {
        if (!p || p[f] !== e[f]) draft.clock[fieldKey(coll, e.id, f)] = tick();
      }
    }
    for (const p of before) {
      if (nowIds.has(p.id)) continue;
      draft.gone[p.id] = tick();
      // マージでは消したものの時刻を残さない。手元だけに残すと、自分の削除を同期しただけで
      // 「違う内容が届いた」とみなされ、「元に戻す」の履歴が消える
      const prefix = fieldKey(coll, p.id, '');
      for (const key of Object.keys(after.clock)) {
        if (key.startsWith(prefix)) delete draft.clock[key];
      }
    }
  }

  if (prev.runs !== after.runs) {
    for (const [id, run] of Object.entries(after.runs)) {
      if (prev.runs[id] !== run) draft.runs[id].t = tick();
    }
  }
}

// ── マージ ────────────────────────────────────────────────────────────────

/**
 * 2 つの文書を合わせる。同じ入力なら引数の順番に関係なく同じ結果になる。
 * 片方にしか無いイベントはそのまま残す (削除は meta.deleted で伝わる)。
 */
export function mergeDocs(a: AppDoc, b: AppDoc): AppDoc {
  const ids = new Set([...Object.keys(a.events), ...Object.keys(b.events)]);
  const events: Record<string, EventDoc> = {};
  for (const id of [...ids].sort()) {
    const ea = a.events[id];
    const eb = b.events[id];
    events[id] = ea && eb ? mergeEvent(ea, eb) : (ea ?? eb)!;
  }
  return { schema: 12, events };
}

/** 同時刻で値が違うときに、どちらの端末でも同じ方を選ぶための比較 */
function preferB(ta: number, tb: number, va: unknown, vb: unknown): boolean {
  if (tb !== ta) return tb > ta;
  return stableStringify(vb) > stableStringify(va);
}

export function mergeEvent(a: EventDoc, b: EventDoc): EventDoc {
  const clock: Record<string, number> = {};
  const pick = <T>(key: string, va: T, vb: T): T => {
    const ta = a.clock[key] ?? 0;
    const tb = b.clock[key] ?? 0;
    const useB = preferB(ta, tb, va, vb);
    const t = useB ? tb : ta;
    if (t > 0) clock[key] = t;
    return useB ? vb : va;
  };

  // meta
  const meta = { ...a.meta } as EventMeta;
  for (const f of META_FIELDS) {
    const v = pick(metaKey(f), a.meta[f], b.meta[f]);
    if (v === undefined) delete (meta as Partial<EventMeta>)[f];
    else (meta as unknown as Record<string, unknown>)[f] = v;
  }
  meta.createdAt = Math.min(a.meta.createdAt, b.meta.createdAt);

  const plan = pick('plan', a.plan, b.plan);

  // 削除の記録は両方の遅い方
  const gone: Record<string, number> = { ...a.gone };
  for (const [id, t] of Object.entries(b.gone)) gone[id] = Math.max(gone[id] ?? 0, t);

  const out = { id: a.id, meta, plan, gone, clock } as EventDoc;
  for (const coll of COLLECTIONS) {
    (out as unknown as Record<string, unknown>)[coll] = mergeCollection(a, b, coll, clock, gone);
  }
  out.runs = mergeRuns(a.runs, b.runs);
  return out;
}

function mergeCollection(
  a: EventDoc,
  b: EventDoc,
  coll: CollectionKey,
  clock: Record<string, number>,
  gone: Record<string, number>,
): Entity[] {
  const listA = entities(a, coll);
  const listB = entities(b, coll);
  const mapA = new Map(listA.map((e) => [e.id, e]));
  const mapB = new Map(listB.map((e) => [e.id, e]));

  const merged = new Map<string, Entity>();
  for (const id of new Set([...mapA.keys(), ...mapB.keys()])) {
    const ea = mapA.get(id);
    const eb = mapB.get(id);
    let result: Entity;
    let latest = 0;
    if (ea && eb) {
      result = { id } as Entity;
      for (const f of new Set([...fieldsOf(ea), ...fieldsOf(eb)])) {
        const key = fieldKey(coll, id, f);
        const ta = a.clock[key] ?? 0;
        const tb = b.clock[key] ?? 0;
        const useB = f in eb && (!(f in ea) || preferB(ta, tb, ea[f], eb[f]));
        result[f] = useB ? eb[f] : ea[f];
        const t = useB ? tb : ta;
        if (t > 0) clock[key] = t;
        latest = Math.max(latest, t);
      }
    } else {
      const src = (ea ? a : b).clock;
      result = (ea ?? eb)!;
      for (const f of fieldsOf(result)) {
        const t = src[fieldKey(coll, id, f)] ?? 0;
        if (t > 0) clock[fieldKey(coll, id, f)] = t;
        latest = Math.max(latest, t);
      }
    }
    // 削除より後に編集されていなければ削除を採る
    const deletedAt = gone[id] ?? 0;
    if (deletedAt > 0 && deletedAt >= latest) {
      for (const f of fieldsOf(result)) delete clock[fieldKey(coll, id, f)];
      continue;
    }
    merged.set(id, result);
  }

  // 並び順は新しい方を採り、そこに無いものは古い方の順番で後ろに足す
  const key = orderKey(coll);
  const ta = a.clock[key] ?? 0;
  const tb = b.clock[key] ?? 0;
  const useB = preferB(ta, tb, listA.map((e) => e.id), listB.map((e) => e.id));
  const primary = useB ? listB : listA;
  const secondary = useB ? listA : listB;
  const t = useB ? tb : ta;
  if (t > 0) clock[key] = t;

  const out: Entity[] = [];
  const seen = new Set<string>();
  for (const e of [...primary, ...secondary]) {
    const m = merged.get(e.id);
    if (!m || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(m);
  }
  return out;
}

function mergeRuns(
  a: Record<string, RunEntry>,
  b: Record<string, RunEntry>,
): Record<string, RunEntry> {
  const out: Record<string, RunEntry> = {};
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const ra = a[id];
    const rb = b[id];
    if (!ra || !rb) {
      out[id] = (ra ?? rb)!;
      continue;
    }
    // 消した記録は戻さない (別の端末で同じ記録の周回数を後から直していても、削除を優先する)。
    // 「元に戻す」で消した記録を戻すときは新しい ID で作り直すので、ここで削除が勝っても戻せる
    if (ra.del !== rb.del) out[id] = ra.del ? ra : rb;
    else out[id] = newerRun(ra, rb);
  }
  return out;
}

/** 新しい方の記録。同時刻で中身が違っても、どちらの端末でも同じ方を選ぶ (選び方が違うと送り合いが止まらない) */
function newerRun(a: RunEntry, b: RunEntry): RunEntry {
  if (a.t !== b.t) return b.t > a.t ? b : a;
  // 以前の版は、消したアイテムの入手数を記録から落とすことがある。残っている方を採る
  const extra = Object.keys(b.drops).length - Object.keys(a.drops).length;
  if (extra !== 0) return extra > 0 ? b : a;
  return stableStringify(b) > stableStringify(a) ? b : a;
}

/**
 * 同期で届いた記録に、手元の所持数を合わせるより前のもの (別の端末がオフラインで付けたなど) があれば、
 * そのアイテムの名前を返す。合わせた数にその周回の分がもう入っていて、二重に数えているかもしれない。
 * 所持数と記録が一緒に届いたとき (新しい端末で参加したなど) は、合わせた端末が記録を知っていたので数えない
 */
export function itemsHeldBeforeRuns(before: AppDoc, after: AppDoc): string[] {
  const names = new Set<string>();
  for (const [id, ev] of Object.entries(after.events)) {
    const prev = before.events[id];
    if (!prev || ev.meta.deleted) continue;
    const added = Object.values(ev.runs).filter((r) => !r.del && !prev.runs[r.id]);
    ev.items.forEach((item, i) => {
      const key = fieldKey('items', item.id, 'held');
      const heldAt = ev.clock[key] ?? 0;
      if (heldAt !== prev.clock[key]) return;
      if (added.some((r) => r.t < heldAt && (r.drops[item.id] ?? 0) > 0)) names.add(itemName(item, i));
    });
  }
  return [...names];
}

// ── 比較 ──────────────────────────────────────────────────────────────────

/** キーを並べ替えた JSON。中身が同じかどうかの比較に使う */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value)) ?? 'undefined';
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .filter((k) => obj[k] !== undefined)
        .map((k) => [k, sortKeys(obj[k])]),
    );
  }
  return value;
}

export function sameDoc(a: AppDoc, b: AppDoc): boolean {
  return a === b || stableStringify(a) === stableStringify(b);
}
