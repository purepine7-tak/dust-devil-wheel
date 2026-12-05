// 抽選・精算の純粋ロジック（DOMに依存しない）

import {
  MULTIPLIERS,
  WHEEL_LAYOUT,
  MAX_TOTAL_BET,
  SPIN_MIN_TURNS,
  SPIN_MAX_TURNS,
  SPIN_EDGE_MARGIN,
  STARTING_CHIPS,
  HISTORY_LENGTH,
} from './config.js';
import { randomInt } from './rng.js';

const FULL_TURN = 2 * Math.PI;

// 1マスが占める角度（ラジアン）
export const SEGMENT_ANGLE = FULL_TURN / WHEEL_LAYOUT.length;

// 角度の座標系：
// - マス i はホイール上で [i, i+1) × SEGMENT_ANGLE の範囲を占める（上端から時計回り）
// - rotation はホイール全体を時計回りに回した角度
// - ポインターは上端に固定。rotation だけ回すと、ホイール上の角度 -rotation の位置がポインターに来る

// 正の剰余（結果は 0 以上 n 未満）
function positiveMod(a, n) {
  return ((a % n) + n) % n;
}

// 当たりのマス番号（0〜24）を一様に引く。演出より先に呼び、精算もこの値で行う
export function drawSegment() {
  return randomInt(WHEEL_LAYOUT.length);
}

export function multiplierAt(segmentIndex) {
  if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= WHEEL_LAYOUT.length) {
    throw new RangeError(`マス番号が不正です: ${segmentIndex}`);
  }
  return WHEEL_LAYOUT[segmentIndex];
}

// ベット（{ 倍率: 額 }）を検証し、合計額を返す
function validateBets(bets) {
  let total = 0;
  for (const [key, amount] of Object.entries(bets)) {
    // キーは文字列で照合する（Number(' 1') === 1 のような緩い一致で払戻漏れを起こさないため）
    if (!MULTIPLIERS.map(String).includes(key)) {
      throw new RangeError(`存在しない倍率へのベットです: ${key}`);
    }
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError(`ベット額は0以上の整数で指定してください: ${amount}`);
    }
    total += amount;
  }
  if (total > MAX_TOTAL_BET) {
    throw new RangeError(`合計ベットが上限 ${MAX_TOTAL_BET} を超えています: ${total}`);
  }
  return total;
}

// 引いたマス番号で精算する。当たった倍率へのベットに 賭け金 ×（倍率＋1）を払い戻し、他は没収。
// 入力は書き換えず、新しい結果オブジェクトを返す
export function settleRound(bets, segmentIndex) {
  const multiplier = multiplierAt(segmentIndex);
  const totalBet = validateBets(bets);
  const payout = (bets[multiplier] ?? 0) * (multiplier + 1);
  return { segmentIndex, multiplier, totalBet, payout };
}

// 回転角 rotation のとき、ポインターが指しているマス番号
export function segmentAtRotation(rotation) {
  const angleUnderPointer = positiveMod(-rotation, FULL_TURN);
  return Math.floor(angleUnderPointer / SEGMENT_ANGLE) % WHEEL_LAYOUT.length;
}

// 抽選済みのマス番号 segmentIndex で止まる最終回転角を逆算する。
// 停止位置はマス内でランダムにずらし、回転数は turns.min 以上 turns.max 未満。
// rand はテスト用に差し替えられる整数乱数（randomInt と同じ形）
export function computeSpinTarget(
  segmentIndex,
  currentRotation,
  rand = randomInt,
  turns = { min: SPIN_MIN_TURNS, max: SPIN_MAX_TURNS },
) {
  multiplierAt(segmentIndex); // マス番号の検証

  // マス内の停止位置（端の SPIN_EDGE_MARGIN を避ける）
  const offsetRatio = SPIN_EDGE_MARGIN + (1 - 2 * SPIN_EDGE_MARGIN) * (rand(1001) / 1000);
  const targetAngle = (segmentIndex + offsetRatio) * SEGMENT_ANGLE;

  // 今の角度から、ホイール上の targetAngle がポインターに来るまでの追加回転（1周未満）
  const remainder = positiveMod(-targetAngle - currentRotation, FULL_TURN);

  // 整数回転数は min〜max-1。残りの1周未満を足しても max 未満に収まる
  const fullTurns = turns.min + rand(turns.max - turns.min);
  return currentRotation + fullTurns * FULL_TURN + remainder;
}

// ---- プレイヤーの状態 { balance: 所持チップ, bets: { 倍率: 額 } } ----
// ベットした時点で所持から引き、精算で払戻を足す。どの関数も新しい状態を返す

export function createInitialState() {
  return { balance: STARTING_CHIPS, bets: {} };
}

export function totalBet(bets) {
  return Object.values(bets).reduce((sum, amount) => sum + amount, 0);
}

// multiplier に amount を置く。所持・合計上限を超える分は切り詰め、置けなければ同じ状態を返す
export function placeBet(state, multiplier, amount) {
  if (!MULTIPLIERS.includes(multiplier)) {
    throw new RangeError(`存在しない倍率へのベットです: ${multiplier}`);
  }
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new RangeError(`ベット額は1以上の整数で指定してください: ${amount}`);
  }
  const placed = Math.min(amount, state.balance, MAX_TOTAL_BET - totalBet(state.bets));
  if (placed <= 0) return state;
  return {
    balance: state.balance - placed,
    bets: { ...state.bets, [multiplier]: (state.bets[multiplier] ?? 0) + placed },
  };
}

// 置いたベットをすべて所持に戻す
export function clearBets(state) {
  return { balance: state.balance + totalBet(state.bets), bets: {} };
}

// settleRound の結果を反映する（賭け金は置いた時点で引いてあるので、払戻を足すだけ）
export function applySettlement(state, result) {
  return { balance: state.balance + result.payout, bets: {} };
}

// ---- 統計 { rounds, totalBet, totalPayout, hits: { 倍率: 出現回数 }, history: [倍率…（古い順）] } ----

export function createInitialStats() {
  return {
    rounds: 0,
    totalBet: 0,
    totalPayout: 0,
    hits: Object.fromEntries(MULTIPLIERS.map((m) => [m, 0])),
    history: [],
  };
}

// settleRound の結果を統計に加える。履歴は直近 HISTORY_LENGTH 回だけ残す
export function recordRound(stats, result) {
  return {
    rounds: stats.rounds + 1,
    totalBet: stats.totalBet + result.totalBet,
    totalPayout: stats.totalPayout + result.payout,
    hits: { ...stats.hits, [result.multiplier]: stats.hits[result.multiplier] + 1 },
    history: [...stats.history, result.multiplier].slice(-HISTORY_LENGTH),
  };
}
