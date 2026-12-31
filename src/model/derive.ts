import { EventDoc, Item, Plan, Prefer, RunEntry, Stage } from './types';
import { dropOf } from './bonus';
import { shopTotal } from './shop';
import { DAY_MS, daysBetween, eventDays, gameDay, gameDayStart, parseDateKey, toDateKey } from './time';
import { stageAP } from './stages';

/** 削除されていない周回記録を古い順に */
export function liveRuns(ev: EventDoc): RunEntry[] {
  return Object.values(ev.runs)
    .filter((r) => !r.del)
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** 使うステージ (無効にしたものを除く) */
export function activeStages(ev: EventDoc): Stage[] {
  return ev.stages.filter((s) => !s.off);
}

/** 目標数。交換所のリストがあればその合計 */
export function effectiveTarget(item: Item): number {
  return item.shop.length > 0 ? shopTotal(item.shop) : Math.max(0, item.target);
}

/** 周回記録で得た数の合計 */
export function runGains(item: Item, runs: RunEntry[]): number {
  return runs.reduce((sum, r) => sum + r.count * (r.drops[item.id] ?? 0), 0);
}

/** 現在所持数 = 初期所持数 + 周回記録で得た数 (日付によらず、すべての記録を足す) */
export function estimatedHeld(ev: EventDoc, item: Item, runs: RunEntry[] = liveRuns(ev)): number {
  return Math.max(0, item.held + runGains(item, runs));
}

/**
 * 同じ AP のときに優先するもの。指定が無ければ、目標のある最後のアイテムの余りを最大化する
 * (目標の無いアイテムを「いちばん多く余る」と見せても意味が無いので)。目標がどれにも無ければ最後のアイテム
 */
export function effectivePrefer(ev: EventDoc): Prefer | null {
  if (ev.meta.prefer) return ev.meta.prefer;
  const last = [...ev.items].reverse().find((item) => effectiveTarget(item) > 0) ?? ev.items[ev.items.length - 1];
  return last ? { kind: 'item', id: last.id } : null;
}

/** 残り周回数の補正 (残りを増やすために、記録を減らすもの) */
export function isAdjust(r: RunEntry): boolean {
  return r.count < 0;
}

/**
 * 補正を、同じステージの記録から差し引いた一覧 (日別の消費と目安の計算用。元の記録は変えない)。
 * 補正はその前までの数え過ぎを直すものなので、補正より前の記録を新しい順に減らす。
 * 記録の日付を補正より後へ動かしたときだけ、後の記録から引く。それでも余る分は 0 で止める
 * (残りを数えるときは、dailySummary が足し直す)。
 * runs は古い順に渡す
 */
export function netRuns(runs: RunEntry[]): RunEntry[] {
  const net: RunEntry[] = [];
  /** 前の記録だけでは引ききれなかった数 [stageId] */
  const debt = new Map<string, number>();
  for (const r of runs) {
    let owed = debt.get(r.stageId) ?? 0;
    if (!isAdjust(r)) {
      const cut = Math.min(owed, r.count);
      debt.set(r.stageId, owed - cut);
      net.push({ ...r, count: r.count - cut });
      continue;
    }
    owed -= r.count;
    for (let i = net.length - 1; i >= 0 && owed > 0; i--) {
      if (net[i].stageId !== r.stageId) continue;
      const cut = Math.min(owed, net[i].count);
      net[i].count -= cut;
      owed -= cut;
    }
    debt.set(r.stageId, owed);
  }
  return net.filter((r) => r.count > 0);
}

/** 計画の残り周回数 = 計画の周回数 - (今の記録 - 計算した時点の記録)。計画より多く回っていれば負 */
function rawRemaining(plan: Plan, stageId: string, done: number): number {
  return (plan.runs[stageId] ?? 0) + (plan.done[stageId] ?? 0) - done;
}

export interface StageProgress {
  stage: Stage;
  /** イベント中にこのステージを回った数 (計画の前も含む) */
  done: number;
  /** 今の計画での残り周回数 */
  remaining: number;
  /** 0 で切る前の残り。計画より多く回った分は負 */
  raw: number;
  /** 今の計画で回るステージか */
  inPlan: boolean;
  /** done + remaining。計算し直しても、済んだ分は数え直さない */
  planned: number;
}

export interface PlanProgress {
  stages: StageProgress[];
  totalDone: number;
  totalRemaining: number;
  /** doneAP + remainingAP */
  totalAP: number;
  doneAP: number;
  remainingAP: number;
}

/**
 * 計画に対する進み具合。計画が無ければ null。
 * 残りは「計画の周回数 - 計画を立てた後の周回」、済みはイベント中のすべての周回で数える。
 * イベントの途中で目標を変えたり計算し直したりしても、進み具合が 0 に戻らない。
 */
export function planProgress(ev: EventDoc, runs: RunEntry[] = liveRuns(ev)): PlanProgress | null {
  const plan = ev.plan;
  if (!plan) return null;
  const doneAll = new Map<string, number>();
  for (const r of runs) doneAll.set(r.stageId, (doneAll.get(r.stageId) ?? 0) + r.count);
  const stages = ev.stages.map((stage) => {
    const done = doneAll.get(stage.id) ?? 0;
    const raw = rawRemaining(plan, stage.id, done);
    const remaining = Math.max(0, raw);
    return { stage, done, remaining, raw, inPlan: (plan.runs[stage.id] ?? 0) > 0, planned: done + remaining };
  });
  const sum = (f: (p: StageProgress) => number) => stages.reduce((s, p) => s + f(p), 0);
  const remainingAP = sum((p) => p.remaining * stageAP(p.stage.id));
  const doneAP = sum((p) => p.done * stageAP(p.stage.id));
  return {
    stages,
    totalDone: sum((p) => p.done),
    totalRemaining: sum((p) => p.remaining),
    totalAP: doneAP + remainingAP,
    doneAP,
    remainingAP,
  };
}

/**
 * 残り周回数を value に合わせるために記録する数 (負なら、記録を減らす補正)。
 * 計画より多く回っていると画面の残りは 0 で止まっているので、切る前の残りから数える。
 * 画面の残りと同じ数なら何もしない (多く回った分の記録を黙って減らさない)
 */
export function countForRemaining(p: StageProgress, value: number): number {
  return value === p.remaining ? 0 : p.raw - value;
}

/**
 * 記録を count 周に変えると (0 なら消すと) ステージの合計が負になるとき、先に消してもらう補正の記録。
 * 変えてよければ空
 */
export function blockingAdjusts(ev: EventDoc, id: string, count: number): RunEntry[] {
  const run = ev.runs[id];
  if (!run || count >= run.count) return [];
  const same = liveRuns(ev).filter((r) => r.stageId === run.stageId);
  const total = same.reduce((s, r) => s + r.count, 0) - run.count + count;
  return total < 0 ? same.filter(isAdjust) : [];
}

/** 記録できる日 (新しい順): 今日と、開始日から今日までの開催日 */
export function recordDays(ev: EventDoc, today: string): string[] {
  const past = eventDays(ev.meta.start, ev.meta.days).filter((d) => d < today);
  return [today, ...past.reverse()];
}

/** 記録を移せる日の範囲。期間を後から縮めて範囲を外れた記録も、元の日には置けるようにする */
export function runDayRange(ev: EventDoc, from: string, today: string): { min: string; max: string } {
  return { min: from < ev.meta.start ? from : ev.meta.start, max: from > today ? from : today };
}

/** 実在する日付で、範囲の中か */
export function inDayRange(key: string, range: { min: string; max: string }): boolean {
  const d = parseDateKey(key);
  return d !== null && toDateKey(d) === key && key >= range.min && key <= range.max;
}

export interface DayStat {
  key: string;
  /** その日の周回数 [stageId] (補正の分は差し引いてある) */
  runs: Record<string, number>;
  /** その日に入れた記録 (補正も含めて、元のまま) */
  entries: RunEntry[];
  /** その日に使った AP (補正の分は差し引いてある) */
  ap: number;
  /**
   * 1 日あたりの目安 AP (日割り、切り上げ)。今日までは、その日の始まりの残りから。
   * これからの日は、今日の目安を回り終えた後の残りから (どの日も同じ値)
   */
  pace: number | null;
  /** その日の終わりの時点での残り AP */
  remainingAP: number | null;
  inEvent: boolean;
}

export interface DailySummary {
  days: DayStat[];
  today: string;
  /** 開催前・開催中・終了後。期間が決まっていなければ null */
  phase: 'before' | 'open' | 'after' | null;
  /** 今日を含めた残り日数 (開催中でなければ 0) */
  daysLeft: number;
  /** 開始までの日数 (開催前でなければ 0) */
  daysUntil: number;
  todayAP: number;
  todayPace: number | null;
  /** これからの日の目安。開催前なら、始まってからの 1 日分 */
  futurePace: number | null;
  /** 期間の最終日 */
  lastDay: string | null;
}

/**
 * 日別の記録と日割りの目安。シート版の「消費AP / 目安AP / 残りAP」と同じ考え方で、
 * 目安 AP はその日の始まりの残り AP を、その日を含めた残り日数で割って切り上げる。
 * 残りの補正は、周回として数えず、前の記録から差し引く (netRuns)。
 */
export function dailySummary(
  ev: EventDoc,
  now: number = Date.now(),
  runs: RunEntry[] = liveRuns(ev),
): DailySummary {
  const today = gameDay(now);
  const period = eventDays(ev.meta.start, ev.meta.days);
  const plan = ev.plan;

  // 記録のある日と開催期間をまとめて日付順に
  const byDay = new Map<string, RunEntry[]>();
  for (const r of runs) {
    const key = gameDay(r.at);
    const list = byDay.get(key) ?? [];
    list.push(r);
    byDay.set(key, list);
  }
  const keys = [...new Set([...period, ...byDay.keys()])].sort();
  const inPeriod = new Set(period);

  const net = netRuns(runs);
  // 引ききれずに余った補正 [stageId]。合計が負のステージだけ負になる (別々の端末で補正と元の記録の削除が重なったとき)。
  // 進み具合 (planProgress) と同じ残りになるよう、どの時点の残りにも足す
  const owed = new Map<string, number>();
  for (const r of runs) owed.set(r.stageId, (owed.get(r.stageId) ?? 0) + r.count);
  for (const r of net) owed.set(r.stageId, (owed.get(r.stageId) ?? 0) - r.count);
  const netByDay = new Map<string, RunEntry[]>();
  for (const r of net) {
    const key = gameDay(r.at);
    const list = netByDay.get(key);
    if (list) list.push(r);
    else netByDay.set(key, [r]);
  }

  /**
   * time より前の記録までを数えた残り AP。その時点までに回った数で、今の計画の残りを数え直す
   * (計画より前の日なら、計算した時点の記録より少ない分が残りに足される。
   *  途中で計算し直しても、過去の日の残りが新しい計画の値に飛ばない)。
   */
  const remainingAPBefore = (time: number): number | null => {
    if (!plan) return null;
    const done = new Map(owed);
    for (const r of net) {
      if (r.at < time) done.set(r.stageId, (done.get(r.stageId) ?? 0) + r.count);
    }
    let rem = 0;
    for (const stage of ev.stages) {
      rem += Math.max(0, rawRemaining(plan, stage.id, done.get(stage.id) ?? 0)) * stageAP(stage.id);
    }
    return rem;
  };
  const runsAP = (list: RunEntry[] = []) => list.reduce((s, r) => s + r.count * stageAP(r.stageId), 0);

  /**
   * これからの日の目安。「今日の目安を回り終えた後の残り」を、明日からの日数で割る
   * (今日の目安より多く回っていれば、回った分を引く)。どの日も同じ値で、今日の目安どおりに回れば期間内に終わる。
   * 開催前なら、今の残りを期間の日数で割る。
   */
  const futurePace = (() => {
    if (!plan) return null;
    const todayIdx = period.indexOf(today);
    if (todayIdx < 0) {
      if (period.length === 0 || today > period[0]) return null;
      return Math.ceil((remainingAPBefore(Infinity) ?? 0) / period.length);
    }
    const daysAfter = period.length - todayIdx - 1;
    if (daysAfter <= 0) return null;
    const startRem = remainingAPBefore(gameDayStart(today)) ?? 0;
    const todayPace = Math.ceil(startRem / (period.length - todayIdx));
    const todayAP = runsAP(netByDay.get(today));
    return Math.ceil(Math.max(0, startRem - Math.max(todayAP, todayPace)) / daysAfter);
  })();

  const days: DayStat[] = keys.map((key) => {
    const counted = netByDay.get(key) ?? [];
    const perStage: Record<string, number> = {};
    for (const r of counted) perStage[r.stageId] = (perStage[r.stageId] ?? 0) + r.count;
    const idx = period.indexOf(key);
    const daysLeft = idx >= 0 ? period.length - idx : 0;
    const startRem = remainingAPBefore(gameDayStart(key));
    return {
      key,
      runs: perStage,
      entries: byDay.get(key) ?? [],
      ap: runsAP(counted),
      pace:
        key > today
          ? daysLeft > 0
            ? futurePace
            : null
          : startRem !== null && daysLeft > 0
            ? Math.ceil(startRem / daysLeft)
            : null,
      remainingAP: key <= today ? remainingAPBefore(gameDayStart(key) + DAY_MS) : null,
      inEvent: inPeriod.has(key),
    };
  });

  const todayStat = days.find((d) => d.key === today);
  const idx = period.indexOf(today);
  const phase = period.length === 0 ? null : idx >= 0 ? 'open' : today < period[0] ? 'before' : 'after';
  return {
    days,
    today,
    phase,
    daysLeft: idx >= 0 ? period.length - idx : 0,
    daysUntil: phase === 'before' ? daysBetween(today, period[0]) - 1 : 0,
    todayAP: todayStat?.ap ?? 0,
    todayPace: todayStat?.pace ?? null,
    futurePace,
    lastDay: period.length > 0 ? period[period.length - 1] : null,
  };
}

export interface TodayGuide {
  /** left: 今日はあと / done: 今日の目安を達成 / before: 始まったら 1 日 */
  kind: 'left' | 'done' | 'before';
  ap: number;
  /** 周回数の目安。残りのステージの 1 周の AP を、残り周回数で平均して割る */
  runs: number;
}

/** 今日あとどれだけ回ればよいか。目安が無い (期間外・もう残っていない) ときは null */
export function todayGuide(daily: DailySummary, progress: PlanProgress): TodayGuide | null {
  const before = daily.phase === 'before';
  const pace = before ? daily.futurePace : daily.todayPace;
  if (!pace) return null;
  const ap = before ? pace : pace - daily.todayAP;
  if (ap <= 0) return { kind: 'done', ap: 0, runs: 0 };
  const runs = progress.remainingAP > 0 ? Math.ceil((ap * progress.totalRemaining) / progress.remainingAP) : 0;
  return { kind: before ? 'before' : 'left', ap, runs };
}

/**
 * ソルバーに渡す条件の指紋。周回の記録では変わらない値だけで作る。
 * 計画を作ったときと変わっていれば「再計算」を促す。
 */
export function solverInputKey(ev: EventDoc): string {
  return JSON.stringify([
    ev.items.map((it) => [it.id, it.held, effectiveTarget(it)]),
    ev.stages.map((s) => [s.id, s.off ? 1 : 0, ev.items.map((it) => dropOf(s, it.id))]),
    effectivePrefer(ev),
  ]);
}

/** 表示用のアイテム名 */
export function itemName(item: Item | undefined, index = 0): string {
  return item?.name.trim() || `アイテム${index + 1}`;
}
