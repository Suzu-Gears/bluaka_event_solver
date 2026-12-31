/**
 * 同期 API とショートカット用 API で共通のサーバー処理 (Cloudflare Pages Functions + D1)。
 *
 * 認証は「合言葉」(サーバーが発行する 16 文字 = 80bit のランダム文字列) だけで行う。
 *   - Authorization: Bearer <合言葉> で送る (URL には載せない)。ショートカット向けに合言葉だけでも受け付ける
 *   - D1 には合言葉そのものではなく SHA-256 のハッシュだけを保存する
 *   - 間違った合言葉が続いた IP は一定時間ブロックし、発行の回数にも上限を設ける
 *   - 環境変数 SYNC_INVITE を設定すると、発行にその招待コードが必要になる
 *
 * テーブルは最初のリクエストで自動的に作る (手動で SQL を流す必要はない)。
 */

export interface Env {
  DB: D1Database;
  SYNC_INVITE?: string;
}

export const MAX_DOC_LENGTH = 1_000_000;
/** 発行: 1 つの IP から 1 時間に 10 回まで */
export const CREATE_LIMIT = { count: 10, windowMs: 60 * 60 * 1000 };
/** 間違った合言葉: 1 つの IP から 10 分に 20 回まで */
const FAIL_LIMIT = { count: 20, windowMs: 10 * 60 * 1000 };

// Crockford Base32 から紛らわしい i/l/o と u を除いたもの
const KEY_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const KEY_LENGTH = 16;

let schemaReady = false;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS sync_docs (
        key_hash   TEXT PRIMARY KEY,
        rev        INTEGER NOT NULL DEFAULT 0,
        doc        TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS sync_rate (
        bucket   TEXT PRIMARY KEY,
        count    INTEGER NOT NULL,
        reset_at INTEGER NOT NULL
      )`,
    ),
  ]);
  schemaReady = true;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function error(status: number, code: string): Response {
  return json({ ok: false, error: code }, status);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH));
  let key = '';
  for (const b of bytes) key += KEY_ALPHABET[b % 32];
  return key;
}

/** 入力された合言葉を正規化する (ハイフン・空白・大文字小文字・o/i/l の打ち間違いを許す) */
function normalizeKey(raw: string): string | null {
  const key = raw
    .toLowerCase()
    .replace(/[\s-]/g, '')
    .replace(/o/g, '0')
    .replace(/[il]/g, '1');
  if (key.length !== KEY_LENGTH) return null;
  for (const ch of key) if (!KEY_ALPHABET.includes(ch)) return null;
  return key;
}

export function keyHash(key: string): Promise<string> {
  return sha256Hex(`bluaka-event-solver:${key}`);
}

export async function ipBucket(request: Request, kind: string): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  // IP アドレスそのものは保存しない
  return `${kind}:${(await sha256Hex(ip)).slice(0, 16)}`;
}

/** 回数を 1 つ数え、上限を超えていたら false */
export async function hit(
  db: D1Database,
  bucket: string,
  limit: { count: number; windowMs: number },
): Promise<boolean> {
  const now = Date.now();
  const row = await db
    .prepare(
      `INSERT INTO sync_rate (bucket, count, reset_at) VALUES (?1, 1, ?2)
       ON CONFLICT(bucket) DO UPDATE SET
         count    = CASE WHEN sync_rate.reset_at < ?3 THEN 1 ELSE sync_rate.count + 1 END,
         reset_at = CASE WHEN sync_rate.reset_at < ?3 THEN ?2 ELSE sync_rate.reset_at END
       RETURNING count`,
    )
    .bind(bucket, now + limit.windowMs, now)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= limit.count;
}

async function isBlocked(
  db: D1Database,
  bucket: string,
  limit: { count: number },
): Promise<boolean> {
  const row = await db
    .prepare('SELECT count, reset_at FROM sync_rate WHERE bucket = ?1')
    .bind(bucket)
    .first<{ count: number; reset_at: number }>();
  return !!row && row.reset_at >= Date.now() && row.count >= limit.count;
}

/** Authorization ヘッダーの合言葉を確かめ、文書の行のハッシュを返す */
export async function authorize(
  request: Request,
  db: D1Database,
): Promise<{ hash: string } | Response> {
  const failBucket = await ipBucket(request, 'fail');
  if (await isBlocked(db, failBucket, FAIL_LIMIT)) return error(429, 'too many attempts');

  const header = request.headers.get('Authorization') ?? '';
  // 「Bearer 合言葉」が決まった書き方だが、iPhone のショートカットでは前置きを付けるのが
  // 分かりにくいので、合言葉だけでも受け付ける
  const m = /^(?:Bearer\s+)?(\S.*)$/i.exec(header.trim());
  const key = m ? normalizeKey(m[1]) : null;
  if (key) {
    const hash = await keyHash(key);
    const row = await db
      .prepare('SELECT 1 AS found FROM sync_docs WHERE key_hash = ?1')
      .bind(hash)
      .first<{ found: number }>();
    if (row) return { hash };
  }
  await hit(db, failBucket, FAIL_LIMIT);
  return error(401, 'unauthorized');
}

export async function createKey(db: D1Database): Promise<string> {
  for (;;) {
    const key = generateKey();
    const now = Date.now();
    const result = await db
      .prepare(
        `INSERT INTO sync_docs (key_hash, rev, doc, created_at, updated_at)
         VALUES (?1, 0, '', ?2, ?2) ON CONFLICT(key_hash) DO NOTHING`,
      )
      .bind(await keyHash(key), now)
      .run();
    if (result.meta.changes === 1) return key;
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
