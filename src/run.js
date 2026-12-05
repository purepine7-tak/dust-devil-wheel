// 借金返済の進み具合（企画ノート 5.5）。DOMに依存しない純粋ロジック
// run = { round: 終えたラウンド数, nextScrapRound: 次に出稼ぎに行けるラウンド, status }
// status は 'playing'（プレイ中）| 'cleared'（返済）| 'bankrupt'（破産）| 'overdue'（期限切れ）

import { DEBT_AMOUNT, DEADLINE_ROUNDS, SCRAP_COOLDOWN_ROUNDS } from './config.js';
import { totalBet } from './wheel.js';

export const RUN_STATUSES = Object.freeze(['playing', 'cleared', 'bankrupt', 'overdue']);

export function createRun() {
  return { round: 0, nextScrapRound: 0, status: 'playing' };
}

// 期限までに残っているラウンド数
export function roundsLeft(run) {
  return Math.max(0, DEADLINE_ROUNDS - run.round);
}

export function canScrap(run) {
  return run.status === 'playing' && run.round >= run.nextScrapRound;
}

// 出稼ぎに出たことを記録する。稼ぎを足す前に呼んで保存し、途中で閉じても回数は戻らないようにする
export function useScrapRun(run) {
  return { ...run, nextScrapRound: run.round + SCRAP_COOLDOWN_ROUNDS };
}

// 出稼ぎで稼いだチップを所持に足す
export function addChips(state, chips) {
  if (!Number.isSafeInteger(chips) || chips < 0) {
    throw new RangeError(`稼いだチップは0以上の整数で指定してください: ${chips}`);
  }
  return { ...state, balance: state.balance + chips };
}

// ラウンドを1つ終えた
export function endRound(run) {
  return { ...run, round: run.round + 1 };
}

// 返済・破産・期限切れを判定する。返済できるなら卓上のベットも戻して返し、残りを所持にする。
// 届いていれば期限のラウンドでもクリアを優先する
export function checkRunEnd(state, run) {
  if (run.status !== 'playing') return { state, run };
  const total = state.balance + totalBet(state.bets);
  if (total >= DEBT_AMOUNT) {
    return { state: { balance: total - DEBT_AMOUNT, bets: {} }, run: { ...run, status: 'cleared' } };
  }
  if (total === 0) return { state, run: { ...run, status: 'bankrupt' } };
  if (run.round >= DEADLINE_ROUNDS) return { state, run: { ...run, status: 'overdue' } };
  return { state, run };
}
