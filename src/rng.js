// 偏りのない整数乱数（棄却サンプリング）

const UINT32_RANGE = 2 ** 32;

// crypto から32bit符号なし整数を1つ取り出す
function cryptoUint32() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

// 0 以上 maxExclusive 未満の整数を一様に返す。
// 2^32 を maxExclusive で割り切れる範囲だけ受理し、はみ出た値は引き直すことで剰余の偏りを消す。
// source はテスト用に差し替えられる32bit乱数源。
export function randomInt(maxExclusive, source = cryptoUint32) {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > UINT32_RANGE) {
    throw new RangeError(`randomInt の上限は 1〜2^32 の整数で指定してください: ${maxExclusive}`);
  }
  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  let x = source();
  while (x >= limit) {
    x = source();
  }
  return x % maxExclusive;
}
