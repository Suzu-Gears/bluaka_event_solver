/**
 * 同期の実行役。
 *
 * 手元の localStorage が常に正で、同期は裏で追いかける (オフラインでもすべての操作ができる)。
 * - 起動時・画面に戻ったとき・オンラインに戻ったとき・変更の 2 秒後に同期する
 * - 取得 → マージ → (変わっていれば) 保存 → 手元に反映、の順で行う
 * - 保存時にサーバーの版が進んでいたら、返ってきた内容とマージし直して保存し直す
 * - マージはレジスタ単位・周回記録単位なので、オフライン中の変更も失われない
 */
import { useSyncExternalStore } from 'react';
import { AppDoc } from '../model/types';
import { itemsHeldBeforeRuns, mergeDocs, sameDoc } from '../model/merge';
import { isPristineDoc } from '../model/factory';
import { normalizeDoc } from '../model/normalize';
import { getState, onDocChange, replaceDocFromSync } from '../store/store';
import {
  RemoteDoc,
  SyncError,
  fetchRemote,
  getSyncSettings,
  putRemote,
  requestNewKey,
  rotateKey,
  setSyncSettings,
} from './client';
import { syncErrorText, syncText } from '../text';

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'error' | 'offline' | 'unauthorized';

export interface SyncStatus {
  phase: SyncPhase;
  lastSyncAt: number;
  error: string | null;
  key: string;
}

let status: SyncStatus = {
  phase: 'off',
  lastSyncAt: getSyncSettings().lastSyncAt,
  error: null,
  key: getSyncSettings().key,
};
const listeners = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  for (const l of listeners) l();
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSyncStatus,
  );
}

/** 同期する状態か。同期コードが拒否されたら、入れ直すまで自動では同期しない */
function canSync(): boolean {
  return getSyncSettings().key !== '' && status.phase !== 'unauthorized' && !rotating;
}

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
/** 失敗が続いた回数 (再試行の間隔を延ばすのに使う) */
let failures = 0;
/**
 * 同期コードを変えるたびに進める番号。通信を始めたときと違っていたら、その結果は捨てる
 * (やめた後に「同期済み」へ戻ったり、古い同期コードの 401 で新しい同期コードの同期が止まったりしないように)
 */
let generation = 0;
/** 同期コードを作り直している間は同期しない (サーバーでは古い同期コードがもう使えないことがあるので) */
let rotating = false;

/** 実行中・予約済みの同期を無かったことにし、新しい世代の番号を返す */
function dropCurrentSync(): number {
  if (timer) clearTimeout(timer);
  timer = null;
  running = null;
  again = false;
  failures = 0;
  return ++generation;
}

/** 使う同期コードを変える。空ならこの端末での同期をやめる */
function switchKey(key: string, lastSyncAt: number): void {
  dropCurrentSync();
  setSyncSettings({ key, lastSyncAt });
  setStatus({ phase: key ? 'idle' : 'off', error: null, lastSyncAt, key });
}

/**
 * 所持数を合わせる前の記録が届いたときの知らせ。無ければ空。
 * トーストは 2 行で切れるので、してほしいことを先に書く
 */
function heldNote(before: AppDoc, after: AppDoc): string {
  const names = itemsHeldBeforeRuns(before, after);
  if (names.length === 0) return '';
  const which = names.length > 2 ? `${names[0]}など${names.length}種類` : names.join('・');
  return syncText.checkHeld(which);
}

async function runOnce(key: string, stale: () => boolean): Promise<void> {
  let remote: RemoteDoc | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    remote = remote ?? (await fetchRemote(key));
    if (stale()) return;
    // 届いた文書は normalizeDoc を通っているので、手元も同じ形にそろえてから比べる
    // (そろえないと、中身が同じでも「違う」と判定されて毎回保存してしまう)
    const base = getState().doc;
    const local = normalizeDoc(base);
    // 手元が何も入力していない空のイベントだけなら持ち込まない
    // (新しい端末で参加したとき、保存形式が変わって手元のデータを読み直したとき)
    const merged =
      remote.doc && isPristineDoc(local)
        ? remote.doc
        : remote.doc
          ? normalizeDoc(mergeDocs(local, remote.doc))
          : local;

    if (!remote.doc || !sameDoc(merged, remote.doc)) {
      const put = await putRemote(key, remote.rev, merged);
      if (stale()) return;
      if (!put.ok) {
        remote = put.remote; // 別の端末が先に保存した。その内容とマージし直す
        continue;
      }
    }

    // 通信中に手元で変更があっても失わないよう、最新の手元とさらに合わせる
    const changed = getState().doc !== base;
    const latest = changed ? normalizeDoc(getState().doc) : local;
    const final = changed ? normalizeDoc(mergeDocs(latest, merged)) : merged;
    if (!sameDoc(final, latest)) replaceDocFromSync(final, heldNote(latest, final));
    if (!sameDoc(final, merged)) again = true;
    return;
  }
  throw new SyncError(syncErrorText.busy, 0);
}

/** 今すぐ同期する。実行中なら、終わったあとにもう一度実行する */
export function syncNow(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const { key } = getSyncSettings();
  if (!key) {
    setStatus({ phase: 'off', error: null, key: '' });
    return Promise.resolve();
  }
  // 作り直しが終わったら rotateSyncKey が同期する
  if (rotating) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus({ phase: 'offline' });
    return Promise.resolve();
  }
  setStatus({ phase: 'syncing', error: null, key });
  const gen = generation;
  const stale = () => gen !== generation;
  running = (async () => {
    try {
      do {
        again = false;
        await runOnce(key, stale);
        if (stale()) return;
      } while (again);
      const lastSyncAt = Date.now();
      failures = 0;
      setSyncSettings({ lastSyncAt });
      setStatus({ phase: 'idle', lastSyncAt, error: null });
    } catch (e) {
      if (stale()) return;
      const err = e instanceof SyncError ? e : new SyncError(String(e), 0);
      const offline = err.status === 0 && typeof navigator !== 'undefined' && !navigator.onLine;
      setStatus({
        phase: err.status === 401 ? 'unauthorized' : offline ? 'offline' : 'error',
        error: err.message,
      });
      // 同期コードが拒否されたとき以外は、間隔を延ばしながら自動で再試行する (10 秒 → 最大 5 分)
      if (err.status !== 401) {
        failures++;
        scheduleSync(Math.min(300_000, 10_000 * 2 ** (failures - 1)));
      }
    } finally {
      // 同期コードを変えた後なら、running はもう新しい同期を指している
      if (!stale()) running = null;
    }
  })();
  return running;
}

/** 少し待ってから同期する (連続した変更をまとめる) */
export function scheduleSync(delay = 2000): void {
  if (!canSync()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, delay);
}

let started = false;
/** 画面を開いているあいだ、ほかの端末の変更を取り込む間隔 */
const POLL_MS = 60_000;

/** 直前に同期したばかりなら飛ばす (フォーカスの出入りで連打しないように) */
function pullIfStale(minGapMs = 10_000): void {
  if (!canSync() || running) return;
  if (Date.now() - status.lastSyncAt < minGapMs) return;
  void syncNow();
}

/**
 * 所持数を入れる前に、ほかの端末やショートカットの記録を取り込む。
 * 取り込む前に入れると、ゲームの数にすでに入っている周回を二重に数えてしまうので
 */
export function pullBeforeHeldEdit(): void {
  if (canSync()) void syncNow();
}

export function startSyncEngine(): void {
  if (started) return;
  started = true;
  onDocChange((_doc, fromSync) => {
    if (!fromSync) scheduleSync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pullIfStale(3000);
  });
  window.addEventListener('focus', () => pullIfStale());
  window.addEventListener('pageshow', () => pullIfStale(3000));
  window.addEventListener('online', () => canSync() && void syncNow());
  window.addEventListener('offline', () => {
    if (canSync()) setStatus({ phase: 'offline' });
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') pullIfStale(POLL_MS - 5000);
  }, POLL_MS);
  if (canSync()) void syncNow();
}

// ── 同期コードの操作 ───────────────────────────────────────────────────────────

/** 同期コードを発行して同期を始める (この端末のデータを送る) */
export async function startWithNewKey(invite?: string): Promise<string> {
  const key = await requestNewKey(invite);
  switchKey(key, 0);
  await syncNow();
  return key;
}

/** 別の端末で発行した同期コードで参加する */
export async function joinWithKey(key: string): Promise<void> {
  switchKey(key, 0);
  await syncNow();
}

/** 同期コードを新しくする。ほかの端末では新しい同期コードを入れ直す必要がある */
export async function rotateSyncKey(): Promise<string> {
  const { key, lastSyncAt } = getSyncSettings();
  const gen = dropCurrentSync();
  rotating = true;
  try {
    const next = await rotateKey(key);
    if (gen !== generation) throw new SyncError(syncErrorText.settingsChanged, 0);
    switchKey(next, lastSyncAt);
    return next;
  } finally {
    rotating = false;
    // 新しい同期コードで通ることを確かめる。作り直せなかったときは、止めた同期を元の同期コードで続ける
    void syncNow();
  }
}

/** この端末での同期をやめる (データは手元とサーバーの両方に残る) */
export function stopSync(): void {
  switchKey('', 0);
}
