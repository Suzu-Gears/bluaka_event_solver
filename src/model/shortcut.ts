/**
 * iPhone のショートカットから周回を記録するための処理 (ショートカット用 API の /api/shortcut が使う)。
 * ショートカット側は「一覧を取る → 選ぶ → 周回数を入れる → 送る → 結果を出す」だけで済むよう、
 * どのイベントか・どのステージか・今日はいつか (ゲーム内の 1 日) はすべてこちらで決める。
 */
import { AppDoc, EventDoc } from './types';
import { planProgress } from './derive';
import { runDrops } from './bonus';
import { newId } from './ids';
import { shortcutText } from '../text';

const HOUR = 60 * 60 * 1000;
/** ゲーム内の日付は日本時間の午前 4 時で切り替わる (サーバーは UTC で動くので明示する) */
const JST_OFFSET = 9 * HOUR;
const DAY_START_HOUR = 4;
/**
 * 一覧の表示「12<タブ>:<タブ>残り445回」の区切り。タブは決まった位置まで進むので、
 * ステージ名の長さ (9 と 12 など) が違っても「残り」の位置がそろう (以前のショートカットと同じ)
 */
const SEP = '\t';

function fmt(n: number): string {
  return n.toLocaleString('ja-JP');
}

/** 日本時間でのゲーム内の日付 (YYYY-MM-DD) */
export function gameDayJst(ts: number): string {
  return new Date(ts + JST_OFFSET - DAY_START_HOUR * HOUR).toISOString().slice(0, 10);
}

function addDays(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 今日 (日本時間のゲーム内の日付) がイベントの開催期間に入っているか */
function inPeriod(ev: EventDoc, today: string): boolean {
  return ev.meta.start <= today && today < addDays(ev.meta.start, ev.meta.days);
}

/** 「9/24〜10/7」 */
function periodText(ev: EventDoc): string {
  const md = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
  return `${md(ev.meta.start)}〜${md(addDays(ev.meta.start, ev.meta.days - 1))}`;
}

/** 入力画面と通知の 1 行目に出すイベント名 (期間外なら書き添える) */
function eventLine(ev: EventDoc, now: number): string {
  return `イベント：${ev.meta.name}${inPeriod(ev, gameDayJst(now)) ? '' : ` (開催期間外：${periodText(ev)})`}`;
}

/**
 * 記録先のイベント。アプリで開いているイベントは端末ごとの設定でサーバーには分からないので、
 * 今日が開催期間に入っているもの (複数なら開始日が新しいもの)、無ければ最後に作ったものにする。
 */
export function pickEvent(doc: AppDoc, now: number): EventDoc | null {
  const events = Object.values(doc.events).filter((e) => !e.meta.deleted);
  if (events.length === 0) return null;
  const today = gameDayJst(now);
  const running = events
    .filter((e) => inPeriod(e, today))
    .sort((a, b) => b.meta.start.localeCompare(a.meta.start));
  if (running.length > 0) return running[0];
  return events.sort((a, b) => b.meta.createdAt - a.meta.createdAt)[0];
}

interface MenuEntry {
  /** 「リストから選択」に出す 1 行 */
  line: string;
  /** そのステージを選んだ後の「数字を要求」に出す文 */
  prompt: string;
}

/**
 * 表示しているステージごとの一覧の行と、周回数を入れるときの説明 (ステージの並び順)。
 * 説明の 1 行目は記録先のイベント (どのイベントに入るかを入力の前に確かめられるように)
 */
function menuEntries(ev: EventDoc, now: number): MenuEntry[] {
  const progress = planProgress(ev);
  const head = eventLine(ev, now);
  return ev.stages.flatMap((stage, i) => {
    if (stage.off) return [];
    const p = progress?.stages[i];
    if (!p) return [{ line: stage.id, prompt: `${head}\nステージ：${stage.id}\n${shortcutText.noPlan}` }];
    return [
      {
        // 以前のショートカットと同じ「9<タブ>:<タブ>残り0回」。タブで「:」と「残り」の位置がそろう
        line: `${stage.id}${SEP}:${SEP}残り${p.remaining}回`,
        // スプレッドシート版のショートカットと同じ形
        prompt: `${head}\nステージ：${stage.id}\n進捗：${fmt(p.done)} / ${fmt(p.planned)}\n残り周回数：${fmt(p.remaining)}回`,
      },
    ];
  });
}

/** ショートカットの「リストから選択」に出す一覧。無効にしたステージは出さない */
export function stageMenu(ev: EventDoc, now: number): string[] {
  return menuEntries(ev, now).map((e) => e.line);
}

/** 一覧の行 → 周回数を入れるときの説明。ショートカットは選んだ行をキーにして取り出す */
export function stagePrompts(ev: EventDoc, now: number): Record<string, string> {
  return Object.fromEntries(menuEntries(ev, now).map((e) => [e.line, e.prompt]));
}

/** 一覧で選ばれた文字 (「9<タブ>:<タブ>残り0回」) からステージを探す */
export function findStage(ev: EventDoc, choice: string): number {
  const id = choice.split(SEP)[0];
  return ev.stages.findIndex((s) => !s.off && s.id === id);
}

/**
 * 記録した結果を 1 つの文にする (ショートカットの通知にそのまま出す)。
 * 通知は 1〜2 行しか見えないので、1 行目にイベント名・ステージ・周回数を集める
 */
export function progressText(ev: EventDoc, stageIndex: number, count: number): string {
  const stage = ev.stages[stageIndex];
  const name = stage.id;
  const head = shortcutText.recorded(ev.meta.name, name, fmt(count));
  const progress = planProgress(ev);
  if (!progress) return `${head}\n${shortcutText.noPlan}`;
  const p = progress.stages[stageIndex];
  return [
    head,
    `${name}: ${fmt(p.done)} / ${fmt(p.planned)}周 (残り${fmt(p.remaining)}周)`,
    `全体: 残り${fmt(progress.totalRemaining)}周・${fmt(progress.remainingAP)}AP`,
  ].join('\n');
}

export type RecordResult =
  /**
   * warning: 残り周回数より多く記録したとき・開催期間外のイベントに記録したとき (記録はする)。
   * ショートカットはこれがあれば通知する
   */
  | { ok: true; doc: AppDoc; text: string; warning?: string }
  | { ok: false; status: number; error: string };

/** 周回を 1 件足した文書と、結果の文を返す (元の文書は変えない) */
export function recordFromShortcut(
  doc: AppDoc,
  choice: string,
  count: number,
  now: number,
): RecordResult {
  if (!Number.isInteger(count) || count <= 0 || count > 99999) {
    return { ok: false, status: 400, error: shortcutText.badCount };
  }
  const ev = pickEvent(doc, now);
  if (!ev) return { ok: false, status: 404, error: shortcutText.noEvent };
  const index = findStage(ev, choice);
  if (index < 0) {
    return {
      ok: false,
      status: 404,
      error: shortcutText.noStage(choice.split(SEP)[0]),
    };
  }

  // 同期のマージで新しい方と判断されるよう、文書の中のどの時刻よりも後の時刻を付ける
  let latest = now;
  for (const e of Object.values(doc.events)) {
    for (const r of Object.values(e.runs)) latest = Math.max(latest, r.t);
  }
  const id = newId();
  const stage = ev.stages[index];
  const run = { id, at: now, stageId: stage.id, count, drops: runDrops(stage, ev.items), t: latest + 1 };
  const next: EventDoc = { ...ev, runs: { ...ev.runs, [id]: run } };

  // 計画の残りより多く記録したら警告する (入力の打ち間違いに気付けるように)
  const remaining = planProgress(ev)?.stages[index].remaining;
  const warnings: string[] = [];
  if (remaining !== undefined && count > remaining) {
    warnings.push(
      shortcutText.over(ev.stages[index].id, fmt(remaining), fmt(count), fmt(count - remaining)),
    );
  }
  // 期間外のイベントにしか当たらなかったとき (期間の入れ間違い・次のイベントを先に作った など)
  if (!inPeriod(ev, gameDayJst(now))) {
    warnings.push(shortcutText.outOfPeriod(ev.meta.name, periodText(ev)));
  }
  const warning = warnings.length > 0 ? warnings.join('\n') : undefined;
  const text = progressText(next, index, count);
  return {
    ok: true,
    doc: { ...doc, events: { ...doc.events, [ev.id]: next } },
    text: warning ? `${warning}\n${text}` : text,
    ...(warning ? { warning } : {}),
  };
}
