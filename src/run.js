// 借金返済の進み具合（企画ノート 5.5・5.6）。DOMに依存しない純粋ロジック
// run = { round: 終えたラウンド数, nextScrapRound: 次に出稼ぎに行けるラウンド, status, robots: 廃材ロボの台数 }
// status は 'playing'（プレイ中）| 'cleared'（返済）| 'bankrupt'（破産）| 'overdue'（期限切れ）

import {
  DEBT_AMOUNT,
  DEADLINE_ROUNDS,
  SCRAP_COOLDOWN_ROUNDS,
  ROBOT_BASE_PRICE,
  ROBOT_INCOME,
  ROBOT_MAX,
} from './config.js';
import { totalBet, applySettlement } from './wheel.js';

export const RUN_STATUSES = Object.freeze(['playing', 'cleared', 'bankrupt', 'overdue']);

export function createRun() {
  return { round: 0, nextScrapRound: 0, status: 'playing', robots: 0 };
}

// ---- 廃材ロボ（企画ノート 5.6） ----

// owned 台持っているときに、次の1台を組み立てる値段。1台ごとに1.5倍（整数のまま切り捨て）
export function robotPrice(owned) {
  let price = ROBOT_BASE_PRICE;
  for (let i = 0; i < owned; i++) price = Math.floor((price * 3) / 2);
  return price;
}

// owned 台持っているときに、1台売って戻る額（最後に組み立てた1台の半額）
export function robotSellPrice(owned) {
  return owned > 0 ? Math.floor(robotPrice(owned - 1) / 2) : 0;
}

// 精算ごとにロボが稼ぐチップ
export function robotIncome(run) {
  return run.robots * ROBOT_INCOME;
}

export function canBuyRobot(state, run) {
  return run.status === 'playing' && run.robots < ROBOT_MAX && state.balance >= robotPrice(run.robots);
}

export function buyRobot(state, run) {
  if (!canBuyRobot(state, run)) {
    throw new RangeError(`ロボを組み立てられません（所持 ${state.balance}・${run.robots}台）`);
  }
  return {
    state: { ...state, balance: state.balance - robotPrice(run.robots) },
    run: { ...run, robots: run.robots + 1 },
  };
}

export function sellRobot(state, run) {
  if (run.status !== 'playing' || run.robots === 0) {
    throw new RangeError(`売れるロボがありません（${run.robots}台）`);
  }
  return {
    state: { ...state, balance: state.balance + robotSellPrice(run.robots) },
    run: { ...run, robots: run.robots - 1 },
  };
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
  // ロボがいれば次の稼ぎで立て直せるので、破産にしない
  if (total === 0 && run.robots === 0) return { state, run: { ...run, status: 'bankrupt' } };
  if (run.round >= DEADLINE_ROUNDS) return { state, run: { ...run, status: 'overdue' } };
  return { state, run };
}

// ラウンドを締める：精算の払戻 → 廃材ロボの稼ぎ → ラウンドを進める → 返済・破産・期限切れの判定。
// 稼ぎは判定より先に足す（ロボの稼ぎで破産を免れたり、返済に届いたりする）
export function finishRound(state, run, result) {
  const settled = addChips(applySettlement(state, result), robotIncome(run));
  return checkRunEnd(settled, endRound(run));
}
