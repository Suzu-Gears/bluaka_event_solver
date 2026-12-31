/**
 * 同期の実行役のテスト。fetch を模擬サーバーに差し替え、ストアから通信まで通して確かめる。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDoc, EventDoc } from '../model/types';
import { duplicateEvent, isPristineDoc, makeDoc, makeEvent, makeItem } from '../model/factory';
import { itemsHeldBeforeRuns, mergeDocs, sameDoc } from '../model/merge';
import { normalizeDoc } from '../model/normalize';
import { DAY_MS } from '../model/time';

const KEY_A = 'aaaaaaaaaaaaaaaa';
const KEY_B = 'bbbbbbbbbbbbbbbb';
const KEY_C = 'cccccccccccccccc';

const roundTrip = (doc: AppDoc): AppDoc => normalizeDoc(JSON.parse(JSON.stringify(doc)));

/** 同期 API の代わり。同期コードごとに文書と版を持つ */
class FakeServer {
  rows = new Map<string, { rev: number; doc: string }>();
  log: string[] = [];
  nextKey = KEY_C;
  /** 名前にこれを含む要求は、サーバーに届かず失敗する */
  down = '';
  /** 指定すると、サーバーで処理した後の返事をこれが済むまで遅らせる */
  hold: ((call: string) => Promise<void> | undefined) | null = null;

  put(key: string, doc: AppDoc) {
    this.rows.set(key, { rev: (this.rows.get(key)?.rev ?? 0) + 1, doc: JSON.stringify(doc) });
  }

  doc(key: string): AppDoc {
    return normalizeDoc(JSON.parse(this.rows.get(key)!.doc));
  }

  puts(): number {
    return this.log.filter((c) => c.startsWith('PUT')).length;
  }

  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const key = (init.headers as Record<string, string>).Authorization?.replace('Bearer ', '') ?? '';
    const path = url.replace('/api/sync', '');
    const call = `${init.method} ${path || '/'} ${key.slice(0, 1)}`;
    this.log.push(call);
    if (this.down && call.includes(this.down)) throw new Error('通信できない');
    const response = this.handle(init.method ?? 'GET', path, key, init.body as string | undefined);
    await this.hold?.(call);
    return response;
  };

  private handle(method: string, path: string, key: string, body: string | undefined): Response {
    const row = this.rows.get(key);
    if (!row) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
    if (path === '/rotate') {
      this.rows.delete(key);
      this.rows.set(this.nextKey, row);
      return Response.json({ ok: true, key: this.nextKey });
    }
    if (method === 'PUT') {
      const { rev, doc } = JSON.parse(body!) as { rev: number; doc: string };
      if (rev !== row.rev) return Response.json({ ok: false, ...row }, { status: 409 });
      row.rev++;
      row.doc = doc;
      return Response.json({ ok: true, rev: row.rev });
    }
    return Response.json({ ok: true, ...row });
  }
}

/** 外から開けるまで待たせる門 */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { open, wait };
}

let server: FakeServer;

/** アプリ 1 台分のモジュールを読み込む (呼ぶたびに別の端末になる) */
async function device(doc?: AppDoc) {
  const storage = new Map<string, string>();
  if (doc) storage.set('bluaka-solver/doc', JSON.stringify(doc));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
  });
  vi.resetModules();
  const store = await import('../store/store');
  const actions = await import('../store/actions');
  const engine = await import('../sync/engine');
  const client = await import('../sync/client');
  return { store, actions, engine, client, phase: () => engine.getSyncStatus().phase };
}

/** アイテム 2 つとステージ 9・12 を入れた端末を、同期済みにする */
async function syncedDevice() {
  const d = await device();
  server.rows.set(KEY_A, { rev: 0, doc: '' });
  const a = d.actions.addItem('A');
  const b = d.actions.addItem('B');
  d.actions.setBase('9', a, 10);
  d.actions.setBase('12', b, 5);
  await d.engine.joinWithKey(KEY_A);
  expect(d.phase()).toBe('idle');
  server.log = [];
  return { ...d, a, b };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  server = new FakeServer();
  vi.stubGlobal('fetch', server.fetch);
  vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('使い始めの同期', () => {
  it('作ったばかりの文書だけを空とみなす', () => {
    const doc = makeDoc();
    expect(isPristineDoc(doc)).toBe(true);
    expect(isPristineDoc(roundTrip(doc))).toBe(true);
    expect(isPristineDoc(makeDoc([makeEvent(), makeEvent('二つ目')]))).toBe(false);
  });

  it('アイテムを足す前に入れた名前・期間・表示・2 つ目のイベントが残る', async () => {
    const d = await device();
    server.rows.set(KEY_A, { rev: 0, doc: '' });
    await d.engine.joinWithKey(KEY_A);

    d.actions.updateMeta({ name: '夏イベント', start: '2026-12-01' });
    await d.engine.syncNow();
    expect(d.store.activeEvent()!.meta).toMatchObject({ name: '夏イベント', start: '2026-12-01' });

    const first = d.store.activeEvent()!.id;
    d.actions.createEvent('二つ目');
    await d.engine.syncNow();
    d.actions.setStageOff('8', false);
    await d.engine.syncNow();
    expect(d.store.activeEvent()!.meta.name).toBe('二つ目');
    const sent = server.doc(KEY_A);
    expect(sent.events[first].meta.name).toBe('夏イベント');
    expect(sent.events[d.store.activeEvent()!.id].stages[7].off).toBe(false);
  });

  it('何も入力していない端末で参加したら、空のイベントを持ち込まない', async () => {
    const remote = makeDoc([makeEvent('先にあった')]);
    server.put(KEY_A, remote);
    const d = await device();
    await d.engine.joinWithKey(KEY_A);
    expect(Object.keys(d.store.getState().doc.events)).toEqual(Object.keys(remote.events));
    expect(server.puts()).toBe(0);
  });
});

describe('自分の変更だけを同期したとき', () => {
  it('アイテム・編成を消しても「元に戻す」が残り、戻した内容も同期される', async () => {
    const d = await syncedDevice();
    const formation = d.store.activeEvent()!.formations[1];
    const remove = [
      () => d.actions.deleteItem(d.a),
      () => d.actions.deleteFormation(formation.id, formation.name),
    ];
    for (const run of remove) {
      const before = d.store.activeEvent()!;
      const depth = d.store.getState().history.length;
      run();
      await d.engine.syncNow();
      expect(d.store.getState().history).toHaveLength(depth + 1);
      expect(d.store.getState().toast?.undo).toBe(true);

      d.store.undo();
      await d.engine.syncNow();
      const sent = server.doc(KEY_A).events[before.id];
      expect(sent.items).toEqual(before.items);
      expect(sent.stages).toEqual(before.stages);
      expect(sent.formations).toEqual(before.formations);
    }
  });

  it('記録のあるアイテムを消した後、変更が無ければ保存しない', async () => {
    const d = await syncedDevice();
    d.actions.recordRun('9', 3, '9を3周');
    d.actions.deleteItem(d.a);
    await d.engine.syncNow();
    const puts = server.puts();
    for (let i = 0; i < 3; i++) await d.engine.syncNow();
    expect(server.puts()).toBe(puts);
    expect(d.store.canUndo(d.store.getState())).toBe(true);
    // 入手数は残るので、元に戻せば所持数に数え直せる
    d.store.undo();
    await d.engine.syncNow();
    const run = Object.values(server.doc(KEY_A).events[d.store.activeEvent()!.id].runs)[0];
    expect(run.drops).toEqual({ [d.a]: 10 });
  });

  it('記録の合計が 0 のステージが計画にあっても、変更が無ければ保存しない', async () => {
    const d = await syncedDevice();
    d.actions.applyPlan(d.store.getState().local.activeEventId!, { solvedAt: 1, runs: { '9': 5 }, done: { '9': 0 }, totalAP: 75, inputKey: 'k' });
    await d.engine.syncNow();
    const puts = server.puts();
    await d.engine.syncNow();
    expect(server.puts()).toBe(puts);
    expect(d.store.canUndo(d.store.getState())).toBe(true);
  });
});

describe('通信中に同期コードを変えたとき', () => {
  it('同期をやめたら、後から届いた結果を捨てる', async () => {
    const d = await syncedDevice();
    const other = server.doc(KEY_A);
    Object.values(other.events)[0].meta.name = '届いてはいけない';
    Object.values(other.events)[0].clock['meta.name'] += 1000;
    server.put(KEY_A, other);
    const g = gate();
    server.hold = () => g.wait;
    const old = d.engine.syncNow();
    d.engine.stopSync();
    g.open();
    await old;
    expect(d.engine.getSyncStatus()).toMatchObject({ phase: 'off', key: '', lastSyncAt: 0 });
    expect(d.client.getSyncSettings()).toEqual({ key: '', lastSyncAt: 0 });
    expect(d.store.activeEvent()!.meta.name).not.toBe('届いてはいけない');
  });

  it('やめた後に古い通信が失敗しても、再試行しない', async () => {
    const d = await syncedDevice();
    const g = gate();
    server.hold = async () => {
      await g.wait;
      throw new Error('通信できない');
    };
    const old = d.engine.syncNow();
    d.engine.stopSync();
    g.open();
    await old;
    server.log = [];
    await vi.advanceTimersByTimeAsync(600_000);
    expect(server.log).toEqual([]);
    expect(d.phase()).toBe('off');
  });

  it('別の同期コードで参加したら、その同期コードで同期する', async () => {
    const d = await syncedDevice();
    server.put(KEY_B, makeDoc([makeEvent('Bのイベント')]));
    const g = gate();
    server.hold = (call) => (call.endsWith(' a') ? g.wait : undefined);
    const old = d.engine.syncNow();
    await d.engine.joinWithKey(KEY_B);
    expect(d.engine.getSyncStatus()).toMatchObject({ phase: 'idle', key: KEY_B });
    const names = () => Object.values(d.store.getState().doc.events).map((e) => e.meta.name);
    expect(names()).toContain('Bのイベント');
    g.open();
    await old;
    // 古い同期コードでは、始めていた取得のほかに何も送らない
    expect(server.log.filter((c) => c.endsWith(' a'))).toEqual(['GET / a']);

    // 使えない同期コードなら、使えないと分かる
    await d.engine.joinWithKey('dddddddddddddddd');
    expect(d.phase()).toBe('unauthorized');
  });

  it('作り直しの最中に古い同期コードが 401 になっても、新しい同期コードで同期が続く', async () => {
    const d = await syncedDevice();
    const g = gate();
    // 古い同期コードの取得は、作り直しが済んだ後に保存へ進んで 401 になる
    server.hold = (call) => (call === 'GET / a' ? g.wait : undefined);
    d.actions.updateMeta({ name: '通信中に変えた' });
    const old = d.engine.syncNow();
    expect(await d.engine.rotateSyncKey()).toBe(KEY_C);
    g.open();
    await old;
    await d.engine.syncNow();
    expect(d.engine.getSyncStatus()).toMatchObject({ phase: 'idle', key: KEY_C, error: null });
    expect(d.client.getSyncSettings().key).toBe(KEY_C);
    expect(Object.values(server.doc(KEY_C).events)[0].meta.name).toBe('通信中に変えた');
  });

  it('作り直しの返事を待つ間は、古い同期コードで同期しない', async () => {
    const d = await syncedDevice();
    const g = gate();
    server.hold = (call) => (call.includes('/rotate') ? g.wait : undefined);
    const rotating = d.engine.rotateSyncKey();
    await d.engine.syncNow();
    expect(server.log).toEqual(['POST /rotate a']);
    g.open();
    await rotating;
    await d.engine.syncNow();
    expect(d.engine.getSyncStatus()).toMatchObject({ phase: 'idle', key: KEY_C });
  });

  it('作り直しの返事を待つ間にやめたら、同期は始まらない', async () => {
    const d = await syncedDevice();
    const g = gate();
    server.hold = () => g.wait;
    const rotating = d.engine.rotateSyncKey();
    d.engine.stopSync();
    g.open();
    await expect(rotating).rejects.toThrow('新しい同期コードは適用されていません');
    expect(d.phase()).toBe('off');
    expect(d.client.getSyncSettings().key).toBe('');
  });

  it('作り直せなかったら、元の同期コードで同期を続ける', async () => {
    const d = await syncedDevice();
    server.down = '/rotate';
    await expect(d.engine.rotateSyncKey()).rejects.toThrow('接続できませんでした');
    await d.engine.syncNow();
    expect(d.engine.getSyncStatus()).toMatchObject({ phase: 'idle', key: KEY_A });
  });
});

describe('所持数を合わせる前の記録', () => {
  it('オフラインで付けた記録が後から届いたら、確かめるアイテムを知らせる', async () => {
    const one = await syncedDevice();
    const two = await device();
    await two.engine.joinWithKey(KEY_A);

    one.actions.recordRun('9', 10, '9を10周');
    // 端末 2 は記録を知らないまま、ゲームの数を入れる
    const recordedAt = Object.values(one.store.activeEvent()!.runs)[0].t;
    while (Date.now() <= recordedAt);
    two.actions.setCurrentHeld(two.store.activeEvent()!.items[0].id, 460);
    await two.engine.syncNow();
    await one.engine.syncNow();
    await two.engine.syncNow();
    expect(two.store.getState().toast?.message).toBe(
      'Aの所持数を確認してください。所持数を合わせる前の記録が届きました',
    );
  });

  it('記録と所持数が一緒に届いたときは知らせない', () => {
    const ev = makeEvent('x');
    const item = makeItem('A');
    ev.items = [item];
    ev.clock[`items.${item.id}.held`] = 100;
    const runs = { r: { id: 'r', at: 1, stageId: '9', count: 1, drops: { [item.id]: 2 }, t: 50 } };
    const after = makeDoc([{ ...ev, runs }]);
    expect(itemsHeldBeforeRuns(makeDoc([ev]), after)).toEqual(['A']);
    // 所持数を合わせたことも知らなかった端末・初めて参加した端末
    const older = { ...ev, clock: { ...ev.clock, [`items.${item.id}.held`]: 10 } };
    expect(itemsHeldBeforeRuns(makeDoc([older]), after)).toEqual([]);
    expect(itemsHeldBeforeRuns(makeDoc(), after)).toEqual([]);
    // 合わせた後の記録
    const later = makeDoc([{ ...ev, runs: { r: { ...runs.r, t: 101 } } }]);
    expect(itemsHeldBeforeRuns(makeDoc([ev]), later)).toEqual([]);
  });
});

describe('normalizeDoc', () => {
  it('計画の「計算した時点の周回数」が負でも残す', () => {
    const ev = makeEvent();
    ev.plan = { solvedAt: 1, runs: { '9': 131 }, done: { '9': -20, '12': 3, '99': 1 }, totalAP: 1, inputKey: '' };
    expect(roundTrip(makeDoc([ev])).events[ev.id].plan!.done).toEqual({ '9': -20, '12': 3 });
  });

  it('入手数の欠けた古い記録と混ざっても、どちらの端末でも残っている方を採る', () => {
    const ev = makeEvent();
    const run = { id: 'r', at: 1, stageId: '9', count: 1, drops: { gone: 2 }, t: 5 };
    const full = makeDoc([{ ...ev, runs: { r: run } }]);
    const cut = makeDoc([{ ...ev, runs: { r: { ...run, drops: {} } } }]);
    expect(sameDoc(mergeDocs(full, cut), full)).toBe(true);
    expect(sameDoc(mergeDocs(cut, full), full)).toBe(true);
  });
});

/** 中身を入れて、days 日前に削除したイベント */
function deletedEvent(days: number): EventDoc {
  const src = makeEvent('消した');
  src.items = [makeItem('A', { shop: [{ id: 's', name: '景品', price: 1, stock: 1, all: true, count: 0 }] })];
  const ev = duplicateEvent(src, '消した');
  const id = ev.items[0].id;
  ev.stages[8].base = { [id]: 5 };
  ev.runs = { r: { id: 'r', at: 1, stageId: '9', count: 1, drops: { [id]: 5 }, t: 1 } };
  ev.meta.prefer = { kind: 'item', id };
  ev.gone = { old: 1 };
  ev.meta.deleted = true;
  ev.clock['meta.deleted'] = Date.now() - days * DAY_MS;
  return ev;
}

describe('削除したイベント', () => {
  it('30 日たったら削除の印だけに縮め、直近のものは残す', () => {
    const old = deletedEvent(31);
    const recent = deletedEvent(29);
    const live = { ...deletedEvent(31), meta: makeEvent('使用中').meta };
    const doc = roundTrip(makeDoc([old, recent, live]));
    const shrunk = doc.events[old.id];
    expect(shrunk.meta).toMatchObject({ name: '消した', deleted: true, prefer: null });
    expect(shrunk).toMatchObject({ items: [], formations: [], plan: null, runs: {}, gone: {} });
    expect(shrunk.stages.every((s) => Object.keys(s.base).length === 0)).toBe(true);
    expect(Object.keys(shrunk.clock).every((k) => k.startsWith('meta.'))).toBe(true);
    expect(doc.events[recent.id].items).toHaveLength(1);
    expect(doc.events[live.id].items).toHaveLength(1);
    expect(sameDoc(roundTrip(doc), doc)).toBe(true);
  });

  it('古いコピーから中身が戻っても、また縮む', () => {
    const old = makeDoc([deletedEvent(31)]);
    const shrunk = roundTrip(old);
    expect(sameDoc(roundTrip(mergeDocs(old, shrunk)), shrunk)).toBe(true);
    expect(sameDoc(roundTrip(mergeDocs(shrunk, old)), shrunk)).toBe(true);
  });

  it('縮んだ後も、同期のたびに保存し直さない', async () => {
    const old = deletedEvent(31);
    server.put(KEY_A, makeDoc([old, makeEvent('使用中')]));
    const d = await device(makeDoc([old, makeEvent('手元')]));
    await d.engine.joinWithKey(KEY_A);
    const puts = server.puts();
    await d.engine.syncNow();
    await d.engine.syncNow();
    expect(server.puts()).toBe(puts);
    expect(server.doc(KEY_A).events[old.id].meta.deleted).toBe(true);
    expect(server.rows.get(KEY_A)!.doc).not.toContain('景品');
  });

  it('ショートカットの API で記録したときも縮んで保存される', async () => {
    // functions/ は Workers の型で検査するので、型を持ち込まないよう glob で読む
    const [load] = Object.values(import.meta.glob('../../functions/api/shortcut.ts'));
    const { onRequest } = (await load()) as { onRequest: (context: unknown) => Promise<Response> };
    const old = deletedEvent(31);
    const ev = makeEvent('使用中');
    const row = { rev: 1, doc: JSON.stringify(makeDoc([old, ev])) };
    const db = {
      batch: async () => [],
      prepare: (sql: string) => {
        let args: unknown[] = [];
        const statement = {
          bind: (...values: unknown[]) => {
            args = values;
            return statement;
          },
          first: async () => (sql.includes('AS found') ? { found: 1 } : sql.includes('sync_docs') ? row : null),
          run: async () => {
            row.doc = args[0] as string;
            return { meta: { changes: 1 } };
          },
        };
        return statement;
      },
    };
    const request = new Request('https://example.test/api/shortcut', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY_A}` },
      body: JSON.stringify({ stage: '9', count: 3 }),
    });
    const answer = (await (await onRequest({ request, env: { DB: db } })).json()) as { ok: boolean };
    expect(answer.ok).toBe(true);
    const saved = JSON.parse(row.doc) as AppDoc;
    expect(saved.events[old.id]).toMatchObject({ items: [], runs: {}, meta: { deleted: true } });
    expect(Object.values(saved.events[ev.id].runs)[0].count).toBe(3);
  });
});
