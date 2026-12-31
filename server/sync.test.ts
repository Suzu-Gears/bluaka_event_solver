import { describe, expect, it } from 'vitest';
import { docTooLarge, keyHash, network, readBody } from './sync';

describe('回数制限の数え方', () => {
  it('IPv4 は番地ごとに数える', () => {
    expect(network('203.0.113.5')).toBe('203.0.113.5');
  });

  it('IPv6 は /64 ごとに数え、書き方の違いは同じとみなす', () => {
    const same = ['2001:db8:1:2::1', '2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd', '2001:DB8:1:2:ffff::'];
    for (const ip of same) expect(network(ip)).toBe('2001:db8:1:2');
    expect(network('2001:db8:1:3::1')).not.toBe('2001:db8:1:2');
    expect(network('2001:db8::1')).toBe('2001:db8:0:0');
    expect(network('::1')).toBe('0:0:0:0');
  });
});

describe('同期コードのハッシュ', () => {
  it('の作り方が変わっていない (変わると、発行済みの同期コードがどれも使えなくなる)', async () => {
    expect(await keyHash('0000000000000000')).toBe('3755b958fd664df8b28beff561e0e4611bc20d8f5296116987afc45fcc3c21a6');
  });
});

describe('本文の読み取り', () => {
  /** 大きさを申告しない (Content-Length の無い) 本文 */
  const chunked = (bytes: number) => {
    let left = bytes;
    const body = new ReadableStream({
      pull(c) {
        if (left <= 0) return c.close();
        const n = Math.min(left, 65536);
        left -= n;
        c.enqueue(new Uint8Array(n).fill(97));
      },
    });
    return new Request('http://localhost/', { method: 'POST', body, duplex: 'half' } as RequestInit);
  };
  const post = (body: string) => new Request('http://localhost/', { method: 'POST', body });

  it('大きさを申告しない本文も、上限で打ち切る', async () => {
    expect(await readBody(chunked(50_000_000))).toBeNull();
  });

  it('JSON を読み、読めないものと空の本文は空とみなす', async () => {
    expect(await readBody(post('{"doc":"神名文字"}'))).toEqual({ doc: '神名文字' });
    expect(await readBody(post('stage=12'))).toEqual({});
    expect(await readBody(new Request('http://localhost/', { method: 'POST' }))).toEqual({});
  });

  it('文書の大きさは、文字数ではなくバイト数で見る', () => {
    expect(docTooLarge('a'.repeat(1_000_000))).toBe(false);
    expect(docTooLarge('あ'.repeat(1_000_000 / 2))).toBe(true);
  });
});
