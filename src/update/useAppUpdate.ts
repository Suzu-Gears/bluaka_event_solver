import { useSyncExternalStore } from 'react';
import type { UpdateState } from 'pwa-app-update';
import { appUpdater } from './appUpdate';

/** アプリの更新の状態 (最新のバージョン・更新があるか・結果のメッセージなど) */
export function useAppUpdate(): UpdateState {
  return useSyncExternalStore(appUpdater.subscribe, appUpdater.getState);
}
