import { Draft } from 'immer';
import { EventDoc, Formation, Item, Plan, Prefer, ShopEntry, Stage } from '../model/types';
import {
  duplicateEvent,
  makeEvent,
  makeFormation,
  makeItem,
} from '../model/factory';
import { COMMON_ITEMS, applyClear, clearGains, runDrops } from '../model/bonus';
import { blockingAdjusts, inDayRange, itemName, liveRuns, recordDays, runDayRange, runGains } from '../model/derive';
import { newId, tick } from '../model/ids';
import { StageTableResult, matchColumns } from '../model/stageTable';
import { exchangeCount } from '../model/shop';
import { formatDay, gameDay, gameDayStart } from '../model/time';
import { activeEvent, commit, commitEvent, dropLastHistory, setLocal, showToast } from './store';
import { pasteStagesText, shopText } from '../text';

type D = Draft<EventDoc>;

function findItem(ev: D, id: string) {
  return ev.items.find((i) => i.id === id);
}

function findStage(ev: D, id: string) {
  return ev.stages.find((s) => s.id === id);
}

function move<T>(list: T[], index: number, dir: -1 | 1): void {
  const to = index + dir;
  if (index < 0 || to < 0 || to >= list.length) return;
  const [x] = list.splice(index, 1);
  list.splice(to, 0, x);
}

// ── イベント ───────────────────────────────────────────────────────────────

export function createEvent(name: string, copyFrom?: EventDoc): void {
  const ev = copyFrom ? duplicateEvent(copyFrom, name) : makeEvent(name);
  commit(`イベント「${name}」を作成`, (draft) => {
    draft.events[ev.id] = ev as Draft<EventDoc>;
  });
  setLocal({ activeEventId: ev.id, tab: 'stages' });
}

export function switchEvent(id: string): void {
  const ev = activeEvent();
  if (ev?.id === id) return;
  setLocal({ activeEventId: id });
}

/** イベントの設定を変える。id を渡せば、表示していないイベントも切り替えずに直せる */
export function updateMeta(patch: Partial<EventDoc['meta']>, key?: string, id = activeEvent()?.id): void {
  commit('イベントの設定を変更', (draft) => {
    const ev = id ? draft.events[id] : undefined;
    if (ev) Object.assign(ev.meta, patch);
  }, { key });
}

/** イベントを削除する。最後の 1 つを消したときは、空の画面にしないよう新しいイベントを作る */
export function deleteEvent(id: string, name: string): void {
  commit(`イベント「${name}」を削除`, (draft) => {
    const ev = draft.events[id];
    if (ev) ev.meta.deleted = true;
    if (Object.values(draft.events).every((e) => e.meta.deleted)) {
      const fresh = makeEvent();
      draft.events[fresh.id] = fresh as Draft<EventDoc>;
    }
  }, { toast: true });
}

// ── アイテム ───────────────────────────────────────────────────────────────

/** アイテムを追加する。ボーナス対象なら、そのアイテム用の編成も一緒に作る */
export function addItem(name: string, bonus = true): string {
  const item = makeItem(name, { bonus });
  commitEvent(`アイテム「${name}」を追加`, (ev) => {
    ev.items.push(item);
    if (bonus) ev.formations.push(makeFormation(`${name}編成`));
  });
  return item.id;
}

/** アイテムを変更する。名前を変えるときは、following の編成 (formationsNamedAfter) の名前も合わせる */
export function updateItem(id: string, patch: Partial<Item>, key = `item:${id}`, following: string[] = []): void {
  commitEvent('アイテムを変更', (ev) => {
    const item = findItem(ev, id);
    if (!item) return;
    Object.assign(item, patch);
    if (patch.name === undefined) return;
    for (const f of ev.formations) if (following.includes(f.id)) f.name = `${patch.name}編成`;
  }, { key });
}

export function moveItem(id: string, dir: -1 | 1): void {
  commitEvent('アイテムの並べ替え', (ev) => {
    move(ev.items, ev.items.findIndex((i) => i.id === id), dir);
    // アイテム名から作った「○○編成」も、アイテムの順に並べ直す (ほかの編成の位置はそのまま)
    const rank = new Map<string, number>(ev.items.flatMap((it, k) => (it.name ? [[`${it.name}編成`, k]] : [])));
    const slots = ev.formations.flatMap((f, i) => (rank.has(f.name) ? [i] : []));
    const sorted = slots.map((i) => ev.formations[i]).sort((a, b) => rank.get(a.name)! - rank.get(b.name)!);
    slots.forEach((i, k) => {
      ev.formations[i] = sorted[k];
    });
  });
}

export function deleteItem(id: string): void {
  const ev0 = activeEvent();
  const index = ev0?.items.findIndex((i) => i.id === id) ?? -1;
  const name = itemName(ev0?.items[index], index);
  commitEvent(`アイテム「${name}」を削除`, (ev) => {
    ev.items = ev.items.filter((i) => i.id !== id);
    for (const s of ev.stages) {
      delete s.base[id];
      delete s.bonus[id];
    }
    for (const f of ev.formations) delete f.bonus[id];
    ev.formations = ev.formations.filter(
      (f) => !(f.name === `${name}編成` && Object.keys(f.bonus).length === 0),
    );
    if (ev.meta.prefer?.kind === 'item' && ev.meta.prefer.id === id) ev.meta.prefer = null;
  }, { toast: true });
}

/** ゲームの現在所持数を入れる。初期所持数は「入れた数 - 周回記録で得た数」として持つ */
export function setCurrentHeld(id: string, current: number): void {
  commitEvent('所持数を変更', (ev) => {
    const item = findItem(ev, id);
    if (!item) return;
    item.held = current - runGains(item as Item, liveRuns(ev as EventDoc));
  }, { key: `held:${id}` });
}

/**
 * 所持数の入力を取りやめ、初期所持数を打つ前に戻す。
 * 打っている間に取り込んだ周回の分が消えないよう、現在所持数ではなく初期所持数で戻す
 */
export function restoreInitialHeld(id: string, initial: number): void {
  updateItem(id, { held: initial }, `held:${id}`);
}

/** 消費 AP が同じ組み合わせの中で優先するもの (アイテムの余り / ステージの周回数) を選ぶ */
export function setPrefer(prefer: Prefer): void {
  commitEvent('計算で優先するものを変更', (ev) => {
    ev.meta.prefer = prefer;
  });
}

// ── 交換所 ─────────────────────────────────────────────────────────────────

export function addShopEntries(itemId: string, entries: ShopEntry[], replace: boolean): void {
  commitEvent(replace ? '交換所リストを入れ替え' : '交換所リストに追加', (ev) => {
    const item = findItem(ev, itemId);
    if (!item) return;
    item.shop = replace ? entries : [...item.shop, ...entries];
  }, { toast: true });
}

export function updateShopEntry(itemId: string, entryId: string, patch: Partial<ShopEntry>): void {
  commitEvent('交換所の景品を変更', (ev) => {
    const entry = findItem(ev, itemId)?.shop.find((e) => e.id === entryId);
    if (entry) Object.assign(entry, patch);
  }, { key: `shop:${entryId}` });
}

export function deleteShopEntry(itemId: string, entryId: string): void {
  const shop = activeEvent()?.items.find((i) => i.id === itemId)?.shop;
  const name = shop?.find((e) => e.id === entryId)?.name;
  commitEvent(`景品「${name || '名前なし'}」を削除`, (ev) => {
    const item = findItem(ev, itemId);
    if (item) item.shop = item.shop.filter((e) => e.id !== entryId);
  }, { toast: true });
}

/**
 * 何も入れないまま閉じた景品を片付ける (「景品を追加」は先に空の景品を作ってから開くので)。
 * 残すと交換所リストがあることになり、直接入れた目標数が使われなくなる
 */
export function discardEmptyShopEntry(itemId: string, entryId: string): void {
  const removed = commitEvent(null, (ev) => {
    const item = findItem(ev, itemId);
    if (!item) return;
    item.shop = item.shop.filter(
      (e) => e.id !== entryId || e.name.trim() !== '' || e.price > 0 || e.stock > 0,
    );
  });
  // 残すと、押しても何も変わらない「元に戻す」になる
  if (removed) dropLastHistory('交換所リストに追加');
}

/** 在庫が無制限の景品は「すべて」が決まらないので、入っている個数のまま残し、空なら入れるよう伝える */
export function setAllShop(itemId: string, all: boolean): void {
  const shop = activeEvent()?.items.find((i) => i.id === itemId)?.shop ?? [];
  const rest = all ? shop.filter((e) => e.stock <= 0 && exchangeCount(e) === 0).length : 0;
  const note = shopText.unlimitedRest(rest);
  const label = all ? '景品をすべて交換' : '景品の選択をすべて解除';
  const changed = commitEvent(rest > 0 ? `${label} (${note})` : label, (ev) => {
    const item = findItem(ev, itemId);
    if (!item) return;
    for (const e of item.shop) {
      e.all = all && e.stock > 0;
      if (!all) e.count = 0;
    }
  }, { toast: true });
  if (!changed && rest > 0) showToast(note);
}

// ── ステージ ───────────────────────────────────────────────────────────────

/** ステージを表示する / 隠す (隠したステージは表・計算・ショートカットの一覧から外れる) */
export function setStageOff(id: string, off: boolean): void {
  commitEvent(off ? 'ステージを非表示' : 'ステージを表示', (ev) => {
    const stage = findStage(ev, id);
    // 表示に戻すときも項目は消さずに false を残す。同期のマージは項目ごとの新旧で決めるので、
    // 消してしまうと別の端末に残っている「隠す」が勝って隠れた状態に戻ってしまう
    if (stage) stage.off = off;
  });
}

export function setBase(stageId: string, itemId: string, value: number): void {
  commitEvent('基礎ドロップ数を変更', (ev) => {
    const stage = findStage(ev, stageId);
    if (!stage) return;
    if (value > 0) stage.base[itemId] = value;
    else delete stage.base[itemId];
  }, { key: `base:${stageId}:${itemId}` });
}

export function setBonus(stageId: string, itemId: string, value: number): void {
  commitEvent('ボーナス増加分を変更', (ev) => {
    const stage = findStage(ev, stageId);
    if (!stage) return;
    if (value > 0) stage.bonus[itemId] = value;
    else delete stage.bonus[itemId];
  }, { key: `bonus:${stageId}:${itemId}` });
}

/**
 * 貼り付けた表の基礎ドロップ数を取り込み、そのステージを表示にする。表にあって無いアイテムは作る。
 * ボーナスの増加分は変えない
 */
export function importStages(table: Pick<StageTableResult, 'rows' | 'itemNames'>): void {
  const changed = commitEvent(`ステージを${table.rows.length}件取り込み`, (ev) => {
    const ids = matchColumns(ev.items, table).map(({ index, name }) => {
      if (index >= 0) return ev.items[index].id;
      const bonus = !COMMON_ITEMS.some((c) => c.name === name && !c.bonus);
      const item = makeItem(name, { bonus });
      ev.items.push(item);
      if (bonus) ev.formations.push(makeFormation(`${name}編成`));
      return item.id;
    });
    for (const row of table.rows) {
      const stage = findStage(ev, row.name);
      if (!stage) continue;
      stage.off = false;
      row.drops.forEach((v, j) => {
        if (v > 0) stage.base[ids[j]] = v;
        else delete stage.base[ids[j]];
      });
    }
  }, { toast: true });
  if (!changed) showToast(pasteStagesText.same);
}

// ── 編成とボーナス ─────────────────────────────────────────────────────────

export function addFormation(): string {
  const f = makeFormation('');
  commitEvent('編成を追加', (ev) => {
    f.name = `編成${ev.formations.length + 1}`;
    ev.formations.push(f);
  });
  return f.id;
}

export function updateFormation(id: string, patch: Partial<Formation>): void {
  commitEvent('編成を変更', (ev) => {
    const f = ev.formations.find((x) => x.id === id);
    if (f) Object.assign(f, patch);
  }, { key: `formation:${id}` });
}

export function setFormationBonus(id: string, itemId: string, percent: number): void {
  commitEvent('編成のボーナス値を変更', (ev) => {
    const f = ev.formations.find((x) => x.id === id);
    if (!f) return;
    if (percent > 0) f.bonus[itemId] = percent;
    else delete f.bonus[itemId];
  }, { key: `fbonus:${id}:${itemId}` });
}

export function deleteFormation(id: string, name: string): void {
  commitEvent(`${name}を削除`, (ev) => {
    ev.formations = ev.formations.filter((f) => f.id !== id);
  }, { toast: true });
}

/**
 * ステージを編成でクリアした。ドロップ数は大きいときだけ上書きされる。
 * 変化があれば true を返す。
 */
export function clearStageWith(stageId: string, formationId: string): boolean {
  const ev0 = activeEvent();
  if (!ev0) return false;
  const stageIndex = ev0.stages.findIndex((s) => s.id === stageId);
  const stage = ev0.stages[stageIndex];
  const formation = ev0.formations.find((f) => f.id === formationId);
  if (!stage || !formation) return false;
  const gains = clearGains(stage, formation, ev0.items);
  if (gains.length === 0) return false;
  const detail = gains
    .map((g) => {
      const j = ev0.items.findIndex((i) => i.id === g.itemId);
      return `${itemName(ev0.items[j], j)} +${g.from}→+${g.to}`;
    })
    .join('、');
  return commitEvent(`ステージ${stage.id}をクリア: ${detail}`, (ev) => {
    const s = findStage(ev, stageId);
    if (s) s.bonus = applyClear(s as Stage, formation, ev0.items);
  }, { toast: true });
}

// ── 計画と周回記録 ─────────────────────────────────────────────────────────

/** 計算を待つ間に別のイベントへ切り替えても、計算したイベントの方に入れる */
export function applyPlan(eventId: string, plan: Plan): void {
  commit('周回計画を更新', (draft) => {
    const ev = draft.events[eventId];
    if (ev && !ev.meta.deleted) ev.plan = plan;
  });
}

/** 時刻 ts を、時刻はそのままで別の日 (4 時切り替え) に動かす */
function onDay(ts: number, dayKey: string): number {
  return gameDayStart(dayKey) + (ts - gameDayStart(gameDay(ts)));
}

/**
 * 周回を記録する。count が負なら残り周回数の補正。
 * dayKey は回った日 (前の日の記録し忘れを入れるとき)。記録できない日なら今日にする
 */
export function recordRun(stageId: string, count: number, label: string, dayKey?: string): void {
  const ev0 = activeEvent();
  if (count === 0 || !ev0) return;
  const id = newId();
  const now = Date.now();
  const at = dayKey && recordDays(ev0, gameDay(now)).includes(dayKey) ? onDay(now, dayKey) : now;
  commitEvent(label, (ev) => {
    const stage = findStage(ev, stageId);
    if (!stage) return;
    // 今のドロップ数を残す (後でボーナスなどが変わっても、この周回で得た数は変えない)
    ev.runs[id] = { id, at, stageId, count, drops: runDrops(stage as Stage, ev.items as Item[]), t: tick() };
  }, { toast: true });
}

/**
 * 記録した周回数を直す (打ち間違い・テストで送った数など)。0 以下にはしない (消すときは deleteRun)。
 * 残りの補正があって合計が負になるときは、変えずに false を返す
 */
export function updateRunCount(id: string, count: number): boolean {
  const ev0 = activeEvent();
  if (!ev0 || count <= 0 || blockingAdjusts(ev0, id, count).length > 0) return false;
  return commitEvent('周回記録を変更', (ev) => {
    const r = ev.runs[id];
    if (r) r.count = count;
  }, { key: `run:${id}` });
}

/**
 * 記録の日付を動かす (その日の中の時刻はそのまま)。記録し忘れを後から入れたときなどに使う。
 * 変わるのは日別の記録だけ。計画の進み具合 (記録の数) と現在所持数 (記録の入手数) は変わらない。
 * 開始日より前や、これからの日には動かさない
 */
export function moveRun(id: string, dayKey: string): void {
  const ev0 = activeEvent();
  const run = ev0?.runs[id];
  if (!ev0 || !run) return;
  const from = gameDay(run.at);
  if (from === dayKey || !inDayRange(dayKey, runDayRange(ev0, from, gameDay(Date.now())))) return;
  const at = onDay(run.at, dayKey);
  commitEvent(`記録を${formatDay(dayKey)}に移動`, (ev) => {
    const r = ev.runs[id];
    if (r) r.at = at;
  }, { toast: true });
}

/** 記録を消す。残りの補正があって合計が負になるときは、消さずに false を返す */
export function deleteRun(id: string): boolean {
  const ev0 = activeEvent();
  if (!ev0 || blockingAdjusts(ev0, id, 0).length > 0) return false;
  return commitEvent('周回記録を削除', (ev) => {
    const r = ev.runs[id];
    if (r) r.del = true;
  }, { toast: true });
}
