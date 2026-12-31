const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** 短いランダム ID。同期で端末をまたいでも衝突しない程度の長さにしてある */
export function newId(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let id = '';
  for (let i = 0; i < length; i++) id += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  return id;
}

let lastTick = 0;

/**
 * 同期の新旧比較に使う時刻 (ms)。同じミリ秒に 2 回呼ばれても必ず増えるようにする。
 * 別の端末から受け取った時刻より小さくならないよう observe() で底上げできる。
 */
export function tick(): number {
  lastTick = Math.max(Date.now(), lastTick + 1);
  return lastTick;
}

export function observeTick(t: number): void {
  if (Number.isFinite(t) && t > lastTick) lastTick = t;
}
