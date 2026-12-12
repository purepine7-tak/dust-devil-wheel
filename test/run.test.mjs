import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEBT_AMOUNT,
  DEADLINE_ROUNDS,
  SCRAP_COOLDOWN_ROUNDS,
  ROBOT_INCOME,
  ROBOT_MAX,
} from '../src/config.js';
import {
  createRun,
  roundsLeft,
  canScrap,
  useScrapRun,
  addChips,
  endRound,
  checkRunEnd,
  finishRound,
  robotPrice,
  robotSellPrice,
  robotIncome,
  canBuyRobot,
  buyRobot,
  sellRobot,
} from '../src/run.js';

test('createRun：0ラウンド目・出稼ぎはすぐ行ける・プレイ中・ロボ0台', () => {
  assert.deepEqual(createRun(), { round: 0, nextScrapRound: 0, status: 'playing', robots: 0 });
  assert.equal(roundsLeft(createRun()), DEADLINE_ROUNDS);
});

test('出稼ぎ：行くと SCRAP_COOLDOWN_ROUNDS ラウンド後まで行けない', () => {
  const used = useScrapRun(createRun());
  assert.equal(used.nextScrapRound, SCRAP_COOLDOWN_ROUNDS);
  assert.equal(canScrap(used), false);
  let run = used;
  for (let i = 0; i < SCRAP_COOLDOWN_ROUNDS - 1; i++) run = endRound(run);
  assert.equal(canScrap(run), false);
  assert.equal(canScrap(endRound(run)), true);
});

test('出稼ぎ：プレイ中でなければ行けない', () => {
  assert.equal(canScrap({ ...createRun(), status: 'cleared' }), false);
});

test('useScrapRun・endRound は元の状態を変えない', () => {
  const run = createRun();
  useScrapRun(run);
  endRound(run);
  assert.deepEqual(run, createRun());
});

test('addChips：所持に足す。不正な額はエラー', () => {
  const state = { balance: 100, bets: { 1: 10 } };
  assert.deepEqual(addChips(state, 50), { balance: 150, bets: { 1: 10 } });
  assert.deepEqual(state, { balance: 100, bets: { 1: 10 } });
  assert.throws(() => addChips(state, -1), RangeError);
  assert.throws(() => addChips(state, 1.5), RangeError);
});

test('checkRunEnd：所持（ベット込み）が借金に届けば返済してクリア', () => {
  const run = createRun();
  const result = checkRunEnd({ balance: DEBT_AMOUNT - 100 + 30, bets: { 3: 100 } }, run);
  assert.deepEqual(result, {
    state: { balance: 30, bets: {} },
    run: { ...run, status: 'cleared' },
  });
});

test('checkRunEnd：所持0でロボもいなければ破産', () => {
  const { state, run } = checkRunEnd({ balance: 0, bets: {} }, createRun());
  assert.equal(run.status, 'bankrupt');
  assert.deepEqual(state, { balance: 0, bets: {} });
});

test('checkRunEnd：所持0でもロボがいれば破産しない', () => {
  const run = { ...createRun(), robots: 1 };
  assert.deepEqual(checkRunEnd({ balance: 0, bets: {} }, run).run, run);
});

// ---- ラウンドの締め（精算 → ロボの稼ぎ → 判定） ----

const missAll = { multiplier: 1, totalBet: 100, payout: 0 };

test('finishRound：所持0・ロボ1台で外れても、稼ぎが入って破産しない', () => {
  const { state, run } = finishRound({ balance: 0, bets: { 20: 100 } }, { ...createRun(), robots: 1 }, missAll);
  assert.deepEqual(state, { balance: ROBOT_INCOME, bets: {} });
  assert.equal(run.status, 'playing');
  assert.equal(run.round, 1);
});

test('finishRound：ロボ0台で全額外れたら破産', () => {
  const { run } = finishRound({ balance: 0, bets: { 20: 100 } }, createRun(), missAll);
  assert.equal(run.status, 'bankrupt');
});

test('finishRound：期限のラウンドでも、ロボの稼ぎで借金に届けばクリア', () => {
  const run = { ...createRun(), round: DEADLINE_ROUNDS - 1, robots: 1 };
  const ended = finishRound({ balance: DEBT_AMOUNT - ROBOT_INCOME, bets: {} }, run, { ...missAll, totalBet: 0 });
  assert.equal(ended.run.status, 'cleared');
  assert.equal(ended.state.balance, 0);
});

// ---- 廃材ロボ ----

test('robotPrice：1台目400、以降1.5倍ずつ（切り捨て）', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map(robotPrice),
    [400, 600, 900, 1350, 2025, 3037, 4555, 6832],
  );
});

test('robotSellPrice：最後に組み立てた1台の半額（切り捨て）。0台なら0', () => {
  assert.equal(robotSellPrice(0), 0);
  assert.equal(robotSellPrice(1), 200);
  assert.equal(robotSellPrice(6), 1518); // 6台目は3037
});

test('robotIncome：台数 × ROBOT_INCOME', () => {
  assert.equal(robotIncome(createRun()), 0);
  assert.equal(robotIncome({ ...createRun(), robots: 3 }), 3 * ROBOT_INCOME);
});

test('buyRobot：所持から値段を引いて1台増やす。元の状態は変えない', () => {
  const state = { balance: 1000, bets: { 1: 50 } };
  const run = { ...createRun(), robots: 1 };
  assert.deepEqual(buyRobot(state, run), {
    state: { balance: 400, bets: { 1: 50 } },
    run: { ...run, robots: 2 },
  });
  assert.deepEqual(state, { balance: 1000, bets: { 1: 50 } });
  assert.equal(run.robots, 1);
});

test('canBuyRobot / buyRobot：所持不足・上限・プレイ中でなければ組み立てられない', () => {
  const state = { balance: 400, bets: {} };
  assert.equal(canBuyRobot(state, createRun()), true);
  assert.equal(canBuyRobot({ balance: 399, bets: {} }, createRun()), false);
  const full = { ...createRun(), robots: ROBOT_MAX };
  assert.equal(canBuyRobot({ balance: 1_000_000, bets: {} }, full), false);
  assert.equal(canBuyRobot(state, { ...createRun(), status: 'cleared' }), false);
  assert.throws(() => buyRobot({ balance: 399, bets: {} }, createRun()), RangeError);
});

test('sellRobot：1台減らして半額を所持に戻す。0台・プレイ中でなければエラー', () => {
  const state = { balance: 10, bets: {} };
  const run = { ...createRun(), robots: 2 };
  assert.deepEqual(sellRobot(state, run), {
    state: { balance: 310, bets: {} },
    run: { ...run, robots: 1 },
  });
  assert.throws(() => sellRobot(state, createRun()), RangeError);
  assert.throws(() => sellRobot(state, { ...run, status: 'bankrupt' }), RangeError);
});

test('checkRunEnd：期限のラウンドを終えて返せなければ期限切れ、届いていればクリア', () => {
  const last = { ...createRun(), round: DEADLINE_ROUNDS };
  assert.equal(checkRunEnd({ balance: 500, bets: {} }, last).run.status, 'overdue');
  assert.equal(checkRunEnd({ balance: DEBT_AMOUNT, bets: {} }, last).run.status, 'cleared');
  assert.equal(roundsLeft(last), 0);
});

test('checkRunEnd：どれにも当たらなければ同じ状態のまま、終わったあとは変えない', () => {
  const state = { balance: 500, bets: {} };
  const run = { ...createRun(), round: DEADLINE_ROUNDS - 1 };
  assert.deepEqual(checkRunEnd(state, run), { state, run });

  const over = { ...createRun(), status: 'bankrupt' };
  const rich = { balance: DEBT_AMOUNT * 2, bets: {} };
  assert.deepEqual(checkRunEnd(rich, over), { state: rich, run: over });
});
