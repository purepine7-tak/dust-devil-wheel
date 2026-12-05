import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEBT_AMOUNT, DEADLINE_ROUNDS, SCRAP_COOLDOWN_ROUNDS } from '../src/config.js';
import {
  createRun,
  roundsLeft,
  canScrap,
  useScrapRun,
  addChips,
  endRound,
  checkRunEnd,
} from '../src/run.js';

test('createRun：0ラウンド目・出稼ぎはすぐ行ける・プレイ中', () => {
  assert.deepEqual(createRun(), { round: 0, nextScrapRound: 0, status: 'playing' });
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

test('checkRunEnd：所持0なら破産', () => {
  const { state, run } = checkRunEnd({ balance: 0, bets: {} }, createRun());
  assert.equal(run.status, 'bankrupt');
  assert.deepEqual(state, { balance: 0, bets: {} });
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
