import { useSyncExternalStore } from 'react';
import { Draft, produce } from 'immer';
import { AppDoc, COLLECTIONS, EventDoc } from '../model/types';
import { newId, tick } from '../model/ids';
import { mergeDocs, sameDoc, stampEvent } from '../model/merge';
import { isPristineDoc, liveEvents, makeDoc, withLiveEvent } from '../model/factory';
import { normalizeDoc } from '../model/normalize';
import { syncText, undoText } from '../text';

export type TabId = 'stages' | 'target' | 'farm';

export interface LocalState {
  activeEventId: string | null;
  tab: TabId;
}

interface HistoryEntry {
  label: string;
  before: AppDoc;
  /** 変更したイベント。別のイベントを表示しているときに、切り替えてから戻すのに使う */
  eventId: string | null;
  /** 操作の前に表示していたイベント。作ったイベントを取り消したときの戻り先 */
  shownId: string | null;
  /** 同じキーの連続した編集は 1 つの「元に戻す」にまとめる */
  key?: string;
  at: number;
}

export interface ToastState {
  id: number;
  message: string;
  undo: boolean;
}

export interface StoreState {
  doc: AppDoc;
  local: LocalState;
  history: HistoryEntry[];
  toast: ToastState | null;
  /**
   * 端末に保存できていない理由。failed は書き込みの失敗、newer は新しい版のアプリのデータがあるので
   * 上書きを控えている。操作しても消えないよう、トーストとは別に持つ
   */
  saveError: 'failed' | 'newer' | null;
  /** 起動時に読めなかったデータがあったか (all は全部、some は一部のイベント) */
  broken: 'all' | 'some' | null;
}

const DOC_KEY = 'bluaka-solver/doc';
const LOCAL_KEY = 'bluaka-solver/local';
/** 読めなかった保存データの控え。開くたびに増えないよう 1 件だけ */
const BROKEN_KEY = 'bluaka-solver/doc.broken';
const HISTORY_LIMIT = 50;
const COALESCE_MS = 4000;

// ── 読み込み ──────────────────────────────────────────────────────────────

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 書けたかどうかを返す。容量超過やプライベートモードで書けなくても、動作は続ける */
function safeSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

interface Stored {
  /** 読めた文書。読めなければ null */
  doc: AppDoc | null;
  /** 新しい版のアプリの保存形式 */
  newer: boolean;
  /** 読めずに落ちる中身がある (控えに残す) */
  lossy: boolean;
}

function parseStored(raw: string): Stored {
  try {
    const parsed = JSON.parse(raw) as { schema?: unknown; events?: object } | null;
    if (typeof parsed?.schema === 'number' && parsed.schema > 12) {
      return { doc: null, newer: true, lossy: false };
    }
    const doc = normalizeDoc(parsed);
    const lossy = Object.keys(doc.events).length < Object.keys(parsed?.events ?? {}).length;
    return { doc, newer: false, lossy };
  } catch {
    return { doc: null, newer: false, lossy: true };
  }
}

/** 最後に読み書きした保存データと、それに当たる文書。文書が同じ間は書かない */
let saved: { raw: string | null; doc: AppDoc | null } = { raw: null, doc: null };

function loadDoc(): Pick<StoreState, 'doc' | 'saveError' | 'broken'> {
  const raw = safeGet(DOC_KEY);
  const stored = raw === null ? null : parseStored(raw);
  const doc = stored?.doc ? withLiveEvent(stored.doc) : makeDoc();
  const newer = stored?.newer ?? false;
  const kept = raw === null || !stored?.lossy || safeSet(BROKEN_KEY, raw);
  // 控えを取れていないデータと新しい形式のデータは「まだ読んでいない」扱いにして、書く前にもう一度確かめる
  saved = { raw: newer || !kept ? null : raw, doc };
  return {
    doc,
    saveError: newer ? 'newer' : kept ? null : 'failed',
    broken: stored?.lossy ? (stored.doc ? 'some' : 'all') : null,
  };
}

function loadLocal(doc: AppDoc): LocalState {
  let local: Partial<LocalState> = {};
  try {
    local = JSON.parse(safeGet(LOCAL_KEY) ?? '{}') as Partial<LocalState>;
  } catch {
    local = {};
  }
  const tabs: TabId[] = ['stages', 'target', 'farm'];
  const activeId = typeof local.activeEventId === 'string' ? local.activeEventId : null;
  return {
    tab: tabs.includes(local.tab as TabId) ? (local.tab as TabId) : 'stages',
    ...fixActive(doc, activeId),
  };
}

/** 表示中のイベントが消えていたら別のイベントに切り替える */
function fixActive(doc: AppDoc, activeId: string | null): { activeEventId: string | null } {
  const live = liveEvents(doc);
  if (activeId && live.some((e) => e.id === activeId)) return { activeEventId: activeId };
  return { activeEventId: live[0]?.id ?? null };
}

// ── ストア本体 ─────────────────────────────────────────────────────────────

let state: StoreState = (() => {
  const loaded = loadDoc();
  const { doc } = loaded;
  const local = loadLocal(doc);
  // 記録が始まっているイベントなら周回タブから開く
  const active = local.activeEventId ? doc.events[local.activeEventId] : undefined;
  if (active?.plan) local.tab = 'farm';
  return { ...loaded, local, history: [], toast: null };
})();

const listeners = new Set<() => void>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const docListeners = new Set<(doc: AppDoc, fromSync: boolean) => void>();

function emit() {
  for (const l of listeners) l();
}

function setSaveError(saveError: StoreState['saveError']) {
  if (state.saveError === saveError) return;
  state = { ...state, saveError };
  emit();
}

/** ほかのタブの文書と合わせる。空で開いたタブが作った空のイベントは持ち込まない */
function joinDocs(mine: AppDoc, theirs: AppDoc): AppDoc {
  if (isPristineDoc(mine)) return theirs;
  if (isPristineDoc(theirs)) return mine;
  // 整えないと、読み直したときに形が変わり「違う」と判定されて、タブ同士の書き合いが止まらない
  return normalizeDoc(mergeDocs(mine, theirs));
}

/**
 * 文書を端末に保存する。保存データは複数のタブ (と PWA) で共有しているので、
 * 書く直前に読み直し、ほかのタブが書いていたら混ぜてから書く。中身が同じなら書かない。
 */
function saveDoc() {
  const raw = safeGet(DOC_KEY);
  if (raw !== null && raw !== saved.raw) {
    const stored = parseStored(raw);
    if (stored.newer) return setSaveError('newer');
    if (stored.lossy && !safeSet(BROKEN_KEY, raw)) return setSaveError('failed');
    let same = false;
    if (stored.doc) {
      const mine = normalizeDoc(state.doc);
      const merged = joinDocs(mine, stored.doc);
      if (!sameDoc(merged, mine)) adoptDoc(merged, 'tab');
      same = sameDoc(merged, stored.doc);
    }
    saved = { raw, doc: same ? state.doc : null };
  }
  if (state.doc !== saved.doc) {
    const text = JSON.stringify(state.doc);
    if (!safeSet(DOC_KEY, text)) return setSaveError('failed');
    saved = { raw: text, doc: state.doc };
  }
  setSaveError(null);
}

function persistNow() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  saveDoc();
  safeSet(LOCAL_KEY, JSON.stringify(state.local));
}

function schedulePersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(persistNow, 150);
}

if (typeof window !== 'undefined') {
  // 閉じる直前に書ききる。前に失敗していれば、ここでもう一度試す
  const flush = () => {
    if (persistTimer || state.saveError) persistNow();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  // ほかのタブが書いたら、表示も追いつかせる
  window.addEventListener('storage', (e) => {
    if (e.key === DOC_KEY) saveDoc();
  });
}

function setState(next: StoreState, docChanged: boolean, fromSync = false) {
  state = next;
  schedulePersist();
  emit();
  if (docChanged) for (const l of docListeners) l(next.doc, fromSync);
}

export function getState(): StoreState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStore<T>(selector: (s: StoreState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

/** 文書が変わったときに呼ばれる (同期用) */
export function onDocChange(listener: (doc: AppDoc, fromSync: boolean) => void): () => void {
  docListeners.add(listener);
  return () => docListeners.delete(listener);
}

// ── 時刻の刻印 ─────────────────────────────────────────────────────────────

/** 変わったレジスタと周回記録に新しい時刻を刻む */
function stamp(before: AppDoc, after: AppDoc): AppDoc {
  if (before === after) return after;
  return produce(after, (draft) => {
    for (const [id, ev] of Object.entries(after.events)) {
      const prev = before.events[id];
      if (prev === ev) continue;
      stampEvent(prev, ev, draft.events[id] as EventDoc, tick);
    }
  });
}

// ── 変更 ──────────────────────────────────────────────────────────────────

export interface CommitOptions {
  /** 「元に戻す」付きのトーストを出す */
  toast?: boolean;
  /** 同じキーの連続した編集は 1 つの履歴にまとめる */
  key?: string;
}

/**
 * 文書を変更する。label を付けると「元に戻す」の対象になる。
 */
export function commit(
  label: string | null,
  recipe: (draft: Draft<AppDoc>) => void,
  options: CommitOptions = {},
): boolean {
  const before = state.doc;
  const next = stamp(before, produce(before, recipe));
  if (next === before) return false;

  let history = state.history;
  if (label) {
    // 最後の 1 つを消したときは代わりのイベントも増えるので、前からあった方を選ぶ
    const changed = Object.keys(next.events).filter((id) => next.events[id] !== before.events[id]);
    const eventId = changed.find((id) => before.events[id]) ?? changed[0] ?? null;
    const top = history[history.length - 1];
    const now = Date.now();
    const shownId = state.local.activeEventId;
    const merge = options.key && top?.key === options.key && top.eventId === eventId && now - top.at < COALESCE_MS;
    if (merge) {
      history = [...history.slice(0, -1), { ...top, at: now }];
    } else {
      history = [...history, { label, before, eventId, shownId, key: options.key, at: now }].slice(-HISTORY_LIMIT);
    }
  }

  const local = { ...state.local, ...fixActive(next, state.local.activeEventId) };
  // 前の操作のトーストが残っていると、その「元に戻す」が今回の変更を取り消してしまうので消す
  const kept = label && state.toast?.undo ? null : state.toast;
  const toast = options.toast && label ? { id: Date.now(), message: label, undo: true } : kept;
  setState({ ...state, doc: next, history, local, toast }, true);
  return true;
}

/** 表示中のイベントを変更する */
export function commitEvent(
  label: string | null,
  recipe: (ev: Draft<EventDoc>) => void,
  options: CommitOptions = {},
): boolean {
  const id = state.local.activeEventId;
  if (!id) return false;
  return commit(
    label,
    (draft) => {
      const ev = draft.events[id];
      if (ev) recipe(ev);
    },
    options,
  );
}

/** 直前の操作を無かったことにしたとき、その履歴も外す */
export function dropLastHistory(label: string): void {
  if (state.history[state.history.length - 1]?.label !== label) return;
  setState({ ...state, history: state.history.slice(0, -1) }, false);
}

/** 「元に戻す」で取り消す操作の名前。表示していないイベントの操作なら、イベント名を付ける */
export function undoLabel(s: StoreState): string | null {
  const entry = s.history[s.history.length - 1];
  if (!entry) return null;
  const { label, eventId } = entry;
  const name = eventId && eventId !== s.local.activeEventId && s.doc.events[eventId]?.meta.name;
  return name && !label.includes(name) ? `「${name}」の${label}` : label;
}

/** 直前の変更を取り消す。別のイベントの変更なら、何が戻ったか見えるようにそのイベントへ切り替える */
export function undo(): void {
  const entry = state.history[state.history.length - 1];
  if (!entry) return;
  const current = state.doc;
  const restored = produce(current, (draft) => {
    const ids = new Set([...Object.keys(entry.before.events), ...Object.keys(current.events)]);
    for (const id of ids) {
      const b = entry.before.events[id];
      const c = current.events[id];
      if (!b && c) {
        // あとから作ったイベントは削除の印を付ける (同期先でも消えるように)
        draft.events[id].meta.deleted = true;
        continue;
      }
      if (b && !c) {
        draft.events[id] = b as Draft<EventDoc>;
        continue;
      }
      if (!b || !c || b === c) continue;
      const d = draft.events[id];
      if (b.meta !== c.meta) d.meta = b.meta;
      if (b.plan !== c.plan) d.plan = b.plan as Draft<EventDoc>['plan'];
      for (const coll of COLLECTIONS) {
        if (b[coll] !== c[coll]) (d as unknown as Record<string, unknown>)[coll] = b[coll];
      }
      if (b.runs !== c.runs) {
        const runIds = new Set([...Object.keys(b.runs), ...Object.keys(c.runs)]);
        for (const rid of runIds) {
          const rb = b.runs[rid];
          const rc = c.runs[rid];
          if (rb === rc) continue;
          if (!rb) d.runs[rid].del = true;
          else if (rc?.del && !rb.del) {
            // 消した記録を戻すときは新しい ID で作り直す (同期では削除が優先されるので、同じ ID だと戻らない)
            const restoredId = newId();
            d.runs[restoredId] = { ...rb, id: restoredId };
          } else d.runs[rid] = { ...rb };
        }
      }
    }
  });
  const next = stamp(current, restored);
  const target = entry.eventId ? next.events[entry.eventId] : undefined;
  const shown = state.local.activeEventId;
  // 作ったイベントを見ていたなら、作る前のイベントへ戻す。別のイベントへ切り替えた後なら、そのまま
  const back = entry.eventId === shown ? entry.shownId : shown;
  const activeId = target && !target.meta.deleted ? target.id : back;
  const local = { ...state.local, ...fixActive(next, activeId) };
  setState(
    {
      ...state,
      doc: next,
      local,
      history: state.history.slice(0, -1),
      toast: { id: Date.now(), message: undoText.done(undoLabel(state) ?? entry.label), undo: false },
    },
    true,
  );
}

export function canUndo(s: StoreState): boolean {
  return s.history.length > 0;
}

/** 同期で受け取った文書に差し替える。note があれば、取り込んだ件数の代わりに出す */
export function replaceDocFromSync(received: AppDoc, note = ''): void {
  adoptDoc(received, 'sync', note);
}

/** 手元の変更以外で文書を差し替える。相手側の変更が混ざったので履歴は消す */
function adoptDoc(received: AppDoc, from: 'sync' | 'tab', note = ''): void {
  // ほかの端末で最後のイベントが消されていても、空の画面にしない
  const doc = withLiveEvent(received);
  const local = { ...state.local, ...fixActive(doc, state.local.activeEventId) };
  // ショートカットやほかの端末で記録した周回が入ってきたら知らせる (アプリに戻ったときに増えた理由が分かるように)
  const known = new Set(Object.values(state.doc.events).flatMap((e) => Object.keys(e.runs)));
  const added = Object.values(doc.events)
    .flatMap((e) => Object.values(e.runs))
    .filter((r) => !r.del && !known.has(r.id)).length;
  const source = from === 'sync' ? 'ショートカットやほかの端末' : 'ほかのタブ';
  const message = note || (added > 0 ? syncText.arrived(source, added) : '');
  // 履歴を消すので、出ているトーストの「元に戻す」も外す (押しても何も起きないので)
  const toast = message
    ? { id: Date.now(), message, undo: false }
    : state.toast && { ...state.toast, undo: false };
  setState({ ...state, doc, local, history: [], toast }, true, true);
}

// ── 画面の状態 ─────────────────────────────────────────────────────────────

export function setLocal(patch: Partial<LocalState>): void {
  const local = { ...state.local, ...patch };
  setState({ ...state, local: { ...local, ...fixActive(state.doc, local.activeEventId) } }, false);
}

export function setTab(tab: TabId): void {
  if (state.local.tab === tab) return;
  setLocal({ tab });
  clearToast();
}

export function showToast(message: string): void {
  setState({ ...state, toast: { id: Date.now(), message, undo: false } }, false);
}

export function dismissToast(id: number): void {
  if (state.toast?.id === id) setState({ ...state, toast: null }, false);
}

/**
 * 出ているトーストを消す。次のシートや画面を開いたときに、直前の操作の結果が
 * 下のボタンにかぶらないようにする (「元に戻す」は上部のボタンでも使える)
 */
export function clearToast(): void {
  if (state.toast) setState({ ...state, toast: null }, false);
}

/** 読めなかった保存データの控え */
export function brokenData(): string {
  return safeGet(BROKEN_KEY) ?? '';
}

export function dismissBroken(): void {
  setState({ ...state, broken: null }, false);
}

// ── 便利なセレクタ ─────────────────────────────────────────────────────────

export function useActiveEvent(): EventDoc | null {
  return useStore((s) =>
    s.local.activeEventId ? (s.doc.events[s.local.activeEventId] ?? null) : null,
  );
}

export function activeEvent(): EventDoc | null {
  const id = state.local.activeEventId;
  return id ? (state.doc.events[id] ?? null) : null;
}
