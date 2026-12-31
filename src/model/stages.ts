/**
 * イベントのクエストのステージ。2022 年以降の通常イベントは 1〜12 の 12 ステージで決まっているので、
 * ステージ番号をそのまま ID にし、消費 AP も番号から決める。
 */
import { Id } from './types';

export const STAGE_IDS: Id[] = Array.from({ length: 12 }, (_, i) => String(i + 1));

/** 新しいイベントで最初から表示するステージ (周回の主力。ほかは隠しておく) */
export const SHOWN_BY_DEFAULT: ReadonlySet<Id> = new Set(['9', '10', '11', '12']);

/**
 * 消費 AP。1〜4 が 10、5〜8 が 15、9〜12 が 20
 * (ドロップも 1 / 1.5 / 2 倍なので AP あたりの効率は同じ)
 */
export function stageAP(id: Id): number {
  const n = Number(id);
  return n <= 4 ? 10 : n <= 8 ? 15 : 20;
}
