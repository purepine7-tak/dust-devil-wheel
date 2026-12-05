// 所持チップと統計の保存（localStorage）。読み書きの失敗やデータの破損があっても遊べるようにする

import { MULTIPLIERS, HISTORY_LENGTH } from './config.js';
import { totalBet } from './wheel.js';
import { RUN_STATUSES } from './run.js';

const SAVE_KEY = 'multiplierWheel.save';
// 2：借金返済の進み具合（run）を追加。1の保存は読み込まず、最初から始める
const SAVE_VERSION = 2;

// 0以上の安全な整数か
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// 保存用の文字列を作る。ベット中なら、置いたベットを所持に戻した額で保存する
export function serializeSave(state, stats, run) {
  return JSON.stringify({
    version: SAVE_VERSION,
    balance: state.balance + totalBet(state.bets),
    stats,
    run,
  });
}

function isValidRun(run) {
  return isObject(run) && isCount(run.round) && isCount(run.nextScrapRound) && RUN_STATUSES.includes(run.status);
}

function isValidStats(stats) {
  return (
    isObject(stats) &&
    isCount(stats.rounds) &&
    isCount(stats.totalBet) &&
    isCount(stats.totalPayout) &&
    isObject(stats.hits) &&
    MULTIPLIERS.every((m) => isCount(stats.hits[m])) &&
    Array.isArray(stats.history) &&
    stats.history.length <= HISTORY_LENGTH &&
    stats.history.every((m) => MULTIPLIERS.includes(m))
  );
}

// 保存文字列を { state, stats } に戻す。なし・壊れている・不正な値なら null
export function deserializeSave(text) {
  if (!text) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !isObject(data) ||
    data.version !== SAVE_VERSION ||
    !isCount(data.balance) ||
    !isValidStats(data.stats) ||
    !isValidRun(data.run)
  ) {
    return null;
  }
  const { rounds, totalBet: bet, totalPayout, hits, history } = data.stats;
  return {
    state: { balance: data.balance, bets: {} },
    // 余計なキーを持ち込まないよう、必要な項目だけで組み立て直す
    stats: {
      rounds,
      totalBet: bet,
      totalPayout,
      hits: Object.fromEntries(MULTIPLIERS.map((m) => [m, hits[m]])),
      history: [...history],
    },
    run: { round: data.run.round, nextScrapRound: data.run.nextScrapRound, status: data.run.status },
  };
}

// 読み込み。localStorage が使えない環境（プライベートモード等）では null
export function loadGame() {
  try {
    return deserializeSave(localStorage.getItem(SAVE_KEY));
  } catch {
    return null;
  }
}

// 保存。成功したら true、使えない・容量超過などで失敗したら false
export function saveGame(state, stats, run) {
  try {
    localStorage.setItem(SAVE_KEY, serializeSave(state, stats, run));
    return true;
  } catch {
    return false;
  }
}
