/**
 * アプリ全体のデータモデル。
 *
 * 1 つのイベント (EventDoc) にステージ・アイテム・編成・計画・周回記録をまとめて持つ。
 *
 * 端末間の同期 (オフラインで編集してから復帰した場合も含む) のため、
 * 値を細かい「レジスタ」に分けて、それぞれの最終更新時刻を clock に持つ。
 *   - meta.<項目>              イベント名・期間など
 *   - plan                     周回計画
 *   - order.<items|stages|formations>   並び順
 *   - <items|stages|formations>.<id>.<項目>   アイテム・ステージ・編成の各項目
 * マージでは、レジスタごとに新しい方を採る。削除したアイテム等は gone に時刻を残す。
 * 周回記録 (runs) は 1 件ずつ足し合わせ、消すときは del の印を付ける。
 */

export type Id = string;

/** 交換所の景品 1 行 */
export interface ShopEntry {
  id: Id;
  name: string;
  /** 交換 1 回に必要なイベント通貨の数 */
  price: number;
  /** 在庫 (交換上限) */
  stock: number;
  /** true なら在庫をすべて交換する */
  all: boolean;
  /** 交換する個数 (all が false のとき) */
  count: number;
}

export interface Item {
  id: Id;
  name: string;
  /** 表の見出しに使う略称。空なら名前をそのまま使う */
  short?: string;
  /** false なら編成ボーナスの対象外 (倒した敵の数など) */
  bonus: boolean;
  /**
   * 初期所持数 = 現在所持数 - 周回記録で得た数の合計。
   * 画面ではゲームの現在所持数を入れ、ここは逆算して持つ (記録を誤って多く入れていると負になることもある)
   */
  held: number;
  /** 目標数。交換所のリストがあるときはそちらの合計を使う */
  target: number;
  shop: ShopEntry[];
}

/** イベントのクエストのステージ。どのイベントも 1〜12 の 12 個を番号順に持つ (stages.ts) */
export interface Stage {
  /** ステージ番号 '1'〜'12'。消費 AP は番号で決まる (stageAP) */
  id: Id;
  /** 基礎ドロップ数 [itemId] */
  base: Record<Id, number>;
  /** ボーナスによる増加分。ゲーム内で保持されている最大値 [itemId] */
  bonus: Record<Id, number>;
  /** 使わないステージ (周回しない 1〜8 など)。ステージの表・計算・ショートカットの一覧から外す */
  off: boolean;
}

/** ボーナス生徒の編成。アイテムごとのボーナス値 (%) を持つ */
export interface Formation {
  id: Id;
  name: string;
  bonus: Record<Id, number>;
}

/** ソルバーが出した周回計画 */
export interface Plan {
  /** 計算した時刻 */
  solvedAt: number;
  /** 必要周回数 [stageId] */
  runs: Record<Id, number>;
  /**
   * 計算した時点で記録済みだった周回数 [stageId]。記録がこれより増えた分を計画の進み具合として数える
   * (記録の日付を動かしても進み具合は変わらない。計算より前の記録を消せば、そのぶん残りが増える)
   */
  done: Record<Id, number>;
  totalAP: number;
  /** 計算に使った条件の指紋。条件が変わったら再計算を促す */
  inputKey: string;
}

/**
 * 周回の記録 1 件。記録した時点の 1 周あたりの入手数を持つので、後からボーナスや
 * ドロップ数が変わっても、済んだ周回で得た数は変わらない。消費 AP は周回数 × ステージの AP で出す
 */
export interface RunEntry {
  id: Id;
  /** 周回した日時 (日別の記録にだけ使う。後から日付を動かせる) */
  at: number;
  stageId: Id;
  /** 周回数。残り周回数の補正では負になることもある */
  count: number;
  /** 1 周あたりの入手数 [itemId] (記録した時点の基礎ドロップ数 + ボーナス) */
  drops: Record<Id, number>;
  /** 削除済み。同期で復活しないよう、消さずに印を付ける */
  del?: boolean;
  /** 最終更新時刻 (同期のマージ用) */
  t: number;
}

export interface EventMeta {
  name: string;
  /** 開始日 (YYYY-MM-DD) */
  start: string;
  /** 開催日数 */
  days: number;
  /** 最小 AP を保ったまま優先するもの (アイテムの余り か ステージの周回数)。null なら目標のある最後のアイテムの余り (effectivePrefer) */
  prefer: Prefer | null;
  createdAt: number;
  deleted?: boolean;
}

/**
 * 消費 AP が同じ組み合わせの中で優先するもの。
 * item: そのアイテムの余りを最大化する / stage: そのステージを多く周回する。
 * 排他なので 1 つの値で持つ (同期しても両方が選ばれた状態にならない)
 */
export interface Prefer {
  kind: 'item' | 'stage';
  id: Id;
}

export const META_FIELDS = ['name', 'start', 'days', 'prefer', 'deleted'] as const;
export const COLLECTIONS = ['items', 'stages', 'formations'] as const;
export type CollectionKey = (typeof COLLECTIONS)[number];

export interface EventDoc {
  id: Id;
  meta: EventMeta;
  items: Item[];
  stages: Stage[];
  formations: Formation[];
  plan: Plan | null;
  runs: Record<Id, RunEntry>;
  /** レジスタごとの最終更新時刻 (上の説明を参照) */
  clock: Record<string, number>;
  /** 削除したアイテム・ステージ・編成の ID → 削除した時刻 */
  gone: Record<Id, number>;
}

/** 同期される文書全体 */
export interface AppDoc {
  schema: 12;
  events: Record<Id, EventDoc>;
}

// ── ボーナス値 ─────────────────────────────────────────────────────────────

/** ボーナス生徒 1 人あたりのドロップボーナス値 (%) */
export const PER_STUDENT_BONUS = [10, 15, 20, 25, 30] as const;
/** 1 編成に入れられる生徒の数 (ストライカー 4 + スペシャル 2) */
export const TEAM_SIZE = 6;
/**
 * 選択肢として出すボーナス値の上限 (%)。
 * 規則上は 6 人 × 30% = 180% だが、高倍率の生徒はイベントごとに数人しか居ないので
 * 実際には届かない。攻略 Wiki の「最大ボーナス値」欄で確認できた最大値を採用している
 * (陽ひらく彼女たちの小夜曲 復刻のイベントPt 130%)。
 */
export const MAX_BONUS_PERCENT = 130;

/**
 * 選べるボーナス値 (%)。生徒ごとの値の合計として作れる値だけを並べる。
 * 生徒 1 人の最小が 10% なので 5% は作れない。
 */
export const BONUS_OPTIONS: number[] = (() => {
  const reachable = new Set<number>([0]);
  let current = new Set<number>([0]);
  for (let slot = 0; slot < TEAM_SIZE; slot++) {
    const next = new Set<number>();
    for (const sum of current) {
      for (const bonus of PER_STUDENT_BONUS) {
        const total = sum + bonus;
        if (total > MAX_BONUS_PERCENT) continue;
        next.add(total);
        reachable.add(total);
      }
    }
    current = next;
  }
  return [...reachable].sort((a, b) => a - b);
})();
