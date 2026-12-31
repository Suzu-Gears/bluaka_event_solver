/**
 * iPhone のショートカット専用の API (Cloudflare Pages Functions + D1)。
 * 返す内容はショートカットでそのまま使える形にしている (一覧の行・入力画面の説明・通知の文)。
 * 一般向けの API を作るときは、これとは別に項目名を整えたものを作る。
 *
 *   GET  /api/shortcut                         → { ok, event, menu: ["12<タブ>:<タブ>残り445回", ...],
 *                                                  prompts: { [menu の行]: 周回数を入れるときの説明 } }
 *   POST /api/shortcut { stage: 選んだ行, count } → { ok, text: "「夏」のステージ12を30周記録しました…", warning? }
 *
 * 認証は同期と同じ同期コード (Authorization ヘッダー。同期コードだけでもよい)。
 * 記録は同期の文書に周回を 1 件足して保存する (アプリは次の同期で取り込む)。
 * ショートカットは状態が 400 台の返事を JSON として読めない (「テキストを辞書に変換できない」になる)
 * ので、エラーでも状態は 200 で返し、失敗かどうかは error の有無で判断してもらう。
 * text には成功・失敗どちらでも通知にそのまま出せる文を入れる。
 * 残り周回数より多く記録したときは warning を付ける。
 */

import { normalizeDoc } from '../../src/model/normalize';
import { pickEvent, recordFromShortcut, stageMenu, stagePrompts } from '../../src/model/shortcut';
import { Env, authorize, docTooLarge, ensureSchema, error, json, readBody } from '../../server/sync';
import { shortcutText } from '../../src/text';

const fail = (text: string) => json({ ok: false, error: text, text });

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  // 同期コードの確認より前に弾く (違うメソッドを同期コードの失敗として数えない)
  if (method !== 'GET' && method !== 'POST') return error(405, 'method not allowed');
  try {
    return await handle(context.request, context.env, method);
  } catch {
    // 想定外の失敗でも JSON で返す (ショートカットが「テキストを辞書に変換できない」で止まらないように)
    return fail(shortcutText.serverError);
  }
};

async function handle(request: Request, env: Env, method: string): Promise<Response> {
  if (!env.DB) return error(500, 'D1 binding "DB" is not configured');
  const db = env.DB;
  await ensureSchema(db);

  const auth = await authorize(request, db);
  if (auth instanceof Response) {
    // 同期コードが通らないのは、打ち間違い・別の端末での再発行・同期をやめた、のどれもありうる
    return fail(
      auth.status === 429 ? shortcutText.blocked : shortcutText.badKey,
    );
  }
  const hash = auth.hash;
  const load = async () => {
    const row = await db
      .prepare('SELECT rev, doc FROM sync_docs WHERE key_hash = ?1')
      .bind(hash)
      .first<{ rev: number; doc: string }>();
    if (!row?.doc) return null;
    return { rev: row.rev, doc: normalizeDoc(JSON.parse(row.doc)) };
  };

  if (method === 'GET') {
    const state = await load();
    const now = Date.now();
    const ev = state && pickEvent(state.doc, now);
    if (!ev) return fail(shortcutText.notSynced);
    return json({ ok: true, event: ev.meta.name, menu: stageMenu(ev, now), prompts: stagePrompts(ev, now) });
  }

  // POST (ほかのメソッドは onRequest で弾いている)
  const body = await readBody(request);
  if (!body) return fail(shortcutText.tooLarge);
  const stage = String(body.stage ?? '');
  const count = Number(body.count);
  // 別の端末が同時に保存していたら (版が進んでいたら) 読み直して足し直す
  for (let attempt = 0; attempt < 3; attempt++) {
    const state = await load();
    if (!state) return fail(shortcutText.notSynced);
    const result = recordFromShortcut(state.doc, stage, count, Date.now());
    if (!result.ok) return fail(result.error);
    const doc = JSON.stringify(result.doc);
    if (docTooLarge(doc)) return fail(shortcutText.tooLarge);
    const saved = await db
      .prepare(
        `UPDATE sync_docs SET doc = ?1, rev = rev + 1, updated_at = ?2
         WHERE key_hash = ?3 AND rev = ?4`,
      )
      .bind(doc, Date.now(), hash, state.rev)
      .run();
    if (saved.meta.changes === 1) {
      return json({ ok: true, text: result.text, ...(result.warning ? { warning: result.warning } : {}) });
    }
  }
  return fail(shortcutText.conflict);
}
