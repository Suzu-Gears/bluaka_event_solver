import { createAppUpdater } from 'pwa-app-update';
import { appUpdateConfig } from '../../pwa-app-update.config';

/**
 * アプリの更新 (pwa-app-update)。
 *
 * - ビルドごとのビルド識別子を JS (__BUILD_STAMP__) と version.json の両方に入れ、
 *   いま動いているビルドとサーバー上のビルドを直接比べる
 * - 通常のタブでは起動時に黙って最新へ切り替える (Service Worker は使わない)
 * - PWA (ホーム画面から起動) では SW を登録してキャッシュ優先で動かし、
 *   起動時と設定を開いたときに確認して歯車にバッジを出す。適用は設定の「更新する」でだけ行う
 * - 更新は新しいアプリシェルを先に Cache Storage へ揃えてから入口を差し替える。
 *   SW は解除しないので、PWA がオフラインで起動できなくなる時間がない
 * - オフライン・取得失敗のときは何も変えない (手元のキャッシュのまま動き続ける)
 *
 * 入力内容は localStorage にあり、リロード前の pagehide で書き出されるので消えない。
 * 画面からは useAppUpdate() (src/update/useAppUpdate.ts) で状態を読む。
 */
export const appUpdater = createAppUpdater({
  ...appUpdateConfig,
  buildStamp: __BUILD_STAMP__,
  appVersion: __APP_VERSION__,
  base: import.meta.env.BASE_URL,
  dev: import.meta.env.DEV,
});

/** サーバーに届くか。version.json は SW を通らないので、キャッシュからは返らない */
async function isReachable(): Promise<boolean> {
  // AbortSignal.timeout は iOS 15 に無い
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const url = `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`;
    const response = await fetch(url, { cache: 'no-store', signal: abort.signal });
    // ログインを求める Wi-Fi は、代わりに HTML を返す
    await response.json();
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * キャッシュを消して、アプリを取り直す。通信できないときに消すと次から開けなくなるので、
 * 何もせずに false を返す
 */
export async function clearCaches(): Promise<boolean> {
  if (!(await isReachable())) return false;
  await appUpdater.clearCaches();
  return true;
}
