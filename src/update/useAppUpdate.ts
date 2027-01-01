import { useSyncExternalStore } from 'react';
import type { UpdateState } from 'pwa-app-update';
import { appUpdater } from './appUpdate';
import { updateText } from '../text';

const { messages, isPwa } = appUpdater;

interface AppUpdate extends UpdateState {
  /** 「更新する」を出すか (ホーム画面から開いたときだけ。通常のタブは起動時に自動で替わる) */
  offered: boolean;
  /** 設定の「バージョン」の行に出す番号。最新だと確かめられたときだけ、そう書く */
  versionNote: string;
}

/** アプリの更新の状態 (最新のバージョン・更新があるか・結果のメッセージなど) */
export function useAppUpdate(): AppUpdate {
  const state = useSyncExternalStore(appUpdater.subscribe, appUpdater.getState);
  // 通信できないと available が下りるので、押した後は知らせとボタンを残す
  const offered = isPwa && (state.available || state.applying || state.note === messages.applyFailed);
  return {
    ...state,
    offered,
    versionNote: isPwa && state.latest && !offered ? `${__APP_VERSION__} (最新)` : __APP_VERSION__,
    // 元の文は、このアプリに無い名前のボタンを案内する
    note: state.note === messages.applyStuck ? updateText.stuck : state.note,
  };
}
