/**
 * 同期 API (Cloudflare Pages Functions + D1, functions/api/sync) との通信。
 * 端末は「同期コード」だけで結び付ける。同期コードは Authorization ヘッダーで送り、URL には載せない。
 */
import { AppDoc } from '../model/types';
import { normalizeDoc } from '../model/normalize';
import { syncErrorText } from '../text';

const SETTINGS_KEY = 'bluaka-solver/sync';
const KEY_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const KEY_LENGTH = 16;

/** 同期 API の場所。開発時は VITE_SYNC_ENDPOINT で別のサーバーを指せる */
export const SYNC_ENDPOINT: string =
  (import.meta.env.VITE_SYNC_ENDPOINT as string | undefined)?.trim() || '/api/sync';

export interface SyncSettings {
  /** 同期コード (正規化済み、ハイフン無し) */
  key: string;
  lastSyncAt: number;
}

/**
 * 入力された同期コードを正規化する。ハイフン・空白・大文字小文字の違いと、
 * o と 0、i/l と 1 の打ち間違いを許す。形式が違えば null。
 */
export function normalizeKey(raw: string): string | null {
  const key = raw
    .toLowerCase()
    .replace(/[\s-]/g, '')
    .replace(/o/g, '0')
    .replace(/[il]/g, '1');
  if (key.length !== KEY_LENGTH) return null;
  for (const ch of key) if (!KEY_ALPHABET.includes(ch)) return null;
  return key;
}

/** 表示用: XXXX-XXXX-XXXX-XXXX */
export function formatKey(key: string): string {
  return key.toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
}

export function getSyncSettings(): SyncSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<SyncSettings>;
    return {
      key: typeof raw.key === 'string' ? (normalizeKey(raw.key) ?? '') : '',
      lastSyncAt: typeof raw.lastSyncAt === 'number' ? raw.lastSyncAt : 0,
    };
  } catch {
    return { key: '', lastSyncAt: 0 };
  }
}

export function setSyncSettings(patch: Partial<SyncSettings>): SyncSettings {
  const next = { ...getSyncSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // 保存できなくても今回の起動中は使える
  }
  return next;
}

/** 同期 API のエラー。status は HTTP ステータス (通信できなかったときは 0) */
export class SyncError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function messageFor(status: number, code: string | undefined): string {
  if (status === 401) return syncErrorText.unauthorized;
  if (status === 403) return syncErrorText.needInvite;
  if (status === 429) return syncErrorText.tooManyTries;
  if (status === 413) return syncErrorText.tooLarge;
  if (status === 500 && code?.includes('D1')) return syncErrorText.noDatabase;
  return syncErrorText.failed(`${status}${code ? ` ${code}` : ''}`);
}

async function request<T>(
  method: string,
  path: string,
  key: string | null,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch(`${SYNC_ENDPOINT}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch {
    throw new SyncError(syncErrorText.unreachable, 0);
  } finally {
    clearTimeout(timer);
  }
  let data: T & { error?: string };
  try {
    data = (await response.json()) as T & { error?: string };
  } catch {
    throw new SyncError(syncErrorText.badResponse(response.status), response.status);
  }
  if (!response.ok && response.status !== 409) {
    throw new SyncError(messageFor(response.status, data.error), response.status);
  }
  return { status: response.status, data };
}

/** 新しい同期コードを発行する */
export async function requestNewKey(invite?: string): Promise<string> {
  const { data } = await request<{ key?: string }>('POST', '/create', null, { invite });
  const key = normalizeKey(data.key ?? '');
  if (!key) throw new SyncError(syncErrorText.notIssued, 0);
  return key;
}

/** 同期コードを新しくする。古い同期コードはこの時点で使えなくなる */
export async function rotateKey(key: string): Promise<string> {
  const { data } = await request<{ key?: string }>('POST', '/rotate', key);
  const next = normalizeKey(data.key ?? '');
  if (!next) throw new SyncError(syncErrorText.notRotated, 0);
  return next;
}

export interface RemoteDoc {
  rev: number;
  doc: AppDoc | null;
}

function parseRemote(data: { rev?: unknown; doc?: unknown }): RemoteDoc {
  const rev = typeof data.rev === 'number' ? data.rev : 0;
  const text = typeof data.doc === 'string' ? data.doc : '';
  if (!text) return { rev, doc: null };
  try {
    return { rev, doc: normalizeDoc(JSON.parse(text)) };
  } catch {
    throw new SyncError(syncErrorText.badRemote, 0);
  }
}

export async function fetchRemote(key: string): Promise<RemoteDoc> {
  const { data } = await request<{ rev?: number; doc?: string }>('GET', '', key);
  return parseRemote(data);
}

export type PutResult = { ok: true; rev: number } | { ok: false; remote: RemoteDoc };

/**
 * 文書を保存する。サーバーの版が baseRev から進んでいたら保存せず、
 * いまのサーバーの内容を返す (呼び出し側でマージし直す)。
 */
export async function putRemote(key: string, baseRev: number, doc: AppDoc): Promise<PutResult> {
  const { status, data } = await request<{ rev?: number; doc?: string }>('PUT', '', key, {
    rev: baseRev,
    doc: JSON.stringify(doc),
  });
  if (status === 409) return { ok: false, remote: parseRemote(data) };
  return { ok: true, rev: typeof data.rev === 'number' ? data.rev : baseRev + 1 };
}
