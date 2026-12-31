/**
 * 同期 API (Cloudflare Pages Functions + D1)。認証などの共通処理は server/sync.ts。
 *
 *   POST   /api/sync/create   同期コードを発行する            → { key }
 *   GET    /api/sync          保存されている文書を取る    → { rev, doc }
 *   PUT    /api/sync          文書を保存する { rev, doc } → { rev } / 409 { rev, doc }
 *   POST   /api/sync/rotate   同期コードを新しくする (古い同期コードは使えなくなる) → { key }
 *   DELETE /api/sync          保存されている文書を消す
 *
 * 保存の衝突は版番号 (rev) で検出する。版が進んでいたら 409 で今の内容を返し、
 * クライアントがマージし直してから保存し直す。
 * iPhone のショートカット用の API は /api/shortcut (functions/api/shortcut.ts)。
 */

import {
  Env,
  allowCreate,
  authorize,
  createKey,
  docTooLarge,
  ensureSchema,
  error,
  generateKey,
  json,
  keyHash,
  readBody,
} from '../../../server/sync';

export const onRequest: PagesFunction<Env> = async (context) => {
  try {
    return await handle(context);
  } catch {
    // D1 の 1 日の枠を使い切ったときなど。想定外の失敗でも JSON で返す
    return error(500, 'server error');
  }
};

const handle: PagesFunction<Env> = async ({ request, env, params }) => {
  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  const action = segments.join('/');
  const method = request.method.toUpperCase();

  // ── パスワード保存の合図 ──
  // ブラウザは「送信 (fetch) が成功してからフォームが消えた」ことを見てパスワードの保存を提案する。
  // 設定の「パスワードに保存」が fetch する先で、何もせず 204 を返す (同期コードは送られてこない)
  if (action === 'saved' && method === 'POST') return new Response(null, { status: 204 });

  if (!env.DB) return error(500, 'D1 binding "DB" is not configured');
  const db = env.DB;
  await ensureSchema(db);

  // ── 発行 ──
  if (action === 'create' && method === 'POST') {
    // 断る相手の本文は読まない
    if (!(await allowCreate(request, db))) return error(429, 'too many attempts');
    if (env.SYNC_INVITE && (await readBody(request))?.invite !== env.SYNC_INVITE) {
      return error(403, 'invite required');
    }
    // ついでに期限切れの回数記録を掃除する
    await db.prepare('DELETE FROM sync_rate WHERE reset_at < ?1').bind(Date.now()).run();
    return json({ ok: true, key: await createKey(db) });
  }

  if (action !== '' && action !== 'rotate') return error(404, 'not found');

  const auth = await authorize(request, db);
  if (auth instanceof Response) return auth;

  // ── 同期コードの更新 ──
  if (action === 'rotate' && method === 'POST') {
    const key = generateKey();
    const newHash = await keyHash(key);
    await db
      .prepare('UPDATE sync_docs SET key_hash = ?1, updated_at = ?2 WHERE key_hash = ?3')
      .bind(newHash, Date.now(), auth.hash)
      .run();
    return json({ ok: true, key });
  }

  if (action !== '') return error(405, 'method not allowed');

  // ── 取得 ──
  if (method === 'GET') {
    const row = await db
      .prepare('SELECT rev, doc FROM sync_docs WHERE key_hash = ?1')
      .bind(auth.hash)
      .first<{ rev: number; doc: string }>();
    return json({ ok: true, rev: row?.rev ?? 0, doc: row?.doc ?? '' });
  }

  // ── 保存 ──
  if (method === 'PUT') {
    const body = await readBody(request);
    if (!body) return error(413, 'payload too large');
    const doc = typeof body.doc === 'string' ? body.doc : '';
    const rev = typeof body.rev === 'number' ? body.rev : -1;
    if (!doc) return error(400, 'doc required');
    if (docTooLarge(doc)) return error(413, 'payload too large');
    const result = await db
      .prepare(
        `UPDATE sync_docs SET doc = ?1, rev = rev + 1, updated_at = ?2
         WHERE key_hash = ?3 AND rev = ?4`,
      )
      .bind(doc, Date.now(), auth.hash, rev)
      .run();
    if (result.meta.changes === 1) return json({ ok: true, rev: rev + 1 });
    // 別の端末が先に保存していた
    const row = await db
      .prepare('SELECT rev, doc FROM sync_docs WHERE key_hash = ?1')
      .bind(auth.hash)
      .first<{ rev: number; doc: string }>();
    return json({ ok: false, error: 'conflict', rev: row?.rev ?? 0, doc: row?.doc ?? '' }, 409);
  }

  // ── 削除 ──
  if (method === 'DELETE') {
    await db.prepare('DELETE FROM sync_docs WHERE key_hash = ?1').bind(auth.hash).run();
    return json({ ok: true });
  }

  return error(405, 'method not allowed');
};
