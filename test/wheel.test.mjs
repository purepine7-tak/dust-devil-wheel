import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MULTIPLIERS, SEGMENT_COUNTS, WHEEL_LAYOUT } from '../src/config.js';
import { randomInt } from '../src/rng.js';
import {
  drawSegment,
  multiplierAt,
  settleRound,
  segmentAtRotation,
  computeSpinTarget,
  SEGMENT_ANGLE,
  createInitialState,
  totalBet,
  placeBet,
  clearBets,
  applySettlement,
} from '../src/wheel.js';
import {
  STARTING_CHIPS,
  MAX_TOTAL_BET,
  REDUCED_MOTION_MIN_TURNS,
  REDUCED_MOTION_MAX_TURNS,
  SPIN_MIN_TURNS,
  SPIN_MAX_TURNS,
} from '../src/config.js';
import { heavySpinEase } from '../src/render.js';

const DRAWS = 1_000_000;

// ---- 配置 ----

test('配置は25マスで、倍率ごとのマス数が仕様どおり', () => {
  assert.equal(WHEEL_LAYOUT.length, 25);
  for (const m of MULTIPLIERS) {
    const count = WHEEL_LAYOUT.filter((x) => x === m).length;
    assert.equal(count, SEGMENT_COUNTS[m], `${m}x のマス数`);
  }
});

test('同じ倍率のマスが隣り合わない（環状）', () => {
  for (let i = 0; i < WHEEL_LAYOUT.length; i++) {
    const next = WHEEL_LAYOUT[(i + 1) % WHEEL_LAYOUT.length];
    assert.notEqual(WHEEL_LAYOUT[i], next, `マス${i}と次のマス`);
  }
});

// ---- 乱数 ----

test('randomInt は範囲外の値を棄却して引き直す', () => {
  // n=3 のとき 2^32 = 4294967296、受理上限は 4294967295（3の倍数）
  const values = [4294967295, 4294967295, 7];
  const source = () => values.shift();
  assert.equal(randomInt(3, source), 7 % 3);
  assert.equal(values.length, 0, '棄却された2回分を読み飛ばしている');
});

test('randomInt は不正な上限でエラーを投げる', () => {
  assert.throws(() => randomInt(0), RangeError);
  assert.throws(() => randomInt(1.5), RangeError);
  assert.throws(() => randomInt(2 ** 32 + 1), RangeError);
});

test(`抽選${DRAWS}回：各マスの出現率が理論値 ±0.3pt、1x/3x/5xの還元率が 96% ±1pt`, () => {
  const hits = new Array(WHEEL_LAYOUT.length).fill(0);
  for (let i = 0; i < DRAWS; i++) {
    hits[drawSegment()]++;
  }

  const expected = 100 / WHEEL_LAYOUT.length; // 4%
  hits.forEach((h, i) => {
    const rate = (h / DRAWS) * 100;
    assert.ok(Math.abs(rate - expected) <= 0.3, `マス${i}: ${rate.toFixed(3)}%`);
  });

  // 各倍率に毎回1チップ賭けたときの還元率 = 総払戻 / 総ベット
  for (const m of [1, 3, 5]) {
    let payout = 0;
    hits.forEach((h, i) => {
      if (WHEEL_LAYOUT[i] === m) payout += h * (m + 1);
    });
    const rtp = (payout / DRAWS) * 100;
    assert.ok(Math.abs(rtp - 96) <= 1, `${m}x 還元率: ${rtp.toFixed(2)}%`);
  }
});

// ---- 精算 ----

const indexOf = (m) => WHEEL_LAYOUT.indexOf(m);

test('当たり：賭け金 ×（倍率＋1）が戻る', () => {
  const result = settleRound({ 5: 10 }, indexOf(5));
  assert.deepEqual(result, { segmentIndex: indexOf(5), multiplier: 5, totalBet: 10, payout: 60 });
});

test('外れ：払戻0', () => {
  const result = settleRound({ 20: 100 }, indexOf(1));
  assert.equal(result.payout, 0);
  assert.equal(result.totalBet, 100);
});

test('複数同時ベット：当たった倍率の分だけ払い戻す', () => {
  const bets = { 1: 100, 3: 50, 10: 20, 20: 5 };
  const result = settleRound(bets, indexOf(10));
  assert.equal(result.totalBet, 175);
  assert.equal(result.payout, 20 * 11);
});

test('ベット0：払戻0・合計0', () => {
  assert.deepEqual(settleRound({}, 0), { segmentIndex: 0, multiplier: 20, totalBet: 0, payout: 0 });
});

test('精算は入力のベットを書き換えない', () => {
  const bets = Object.freeze({ 1: 10 });
  settleRound(bets, indexOf(1));
  assert.deepEqual(bets, { 1: 10 });
});

test('不正なベット・マス番号はエラー', () => {
  assert.throws(() => settleRound({ 2: 10 }, 0), /倍率/);
  assert.throws(() => settleRound({ ' 1': 10 }, 0), /倍率/);
  assert.throws(() => settleRound({ 1: -1 }, 0), /ベット額/);
  assert.throws(() => settleRound({ 1: 1.5 }, 0), /ベット額/);
  assert.throws(() => settleRound({ 1: MAX_TOTAL_BET - 400, 3: 401 }, 0), /上限/);
  assert.throws(() => settleRound({}, 25), /マス番号/);
});

test('multiplierAt は配置どおりの倍率を返す', () => {
  WHEEL_LAYOUT.forEach((m, i) => assert.equal(multiplierAt(i), m));
});

// ---- 停止角度（M2） ----

const FULL_TURN = 2 * Math.PI;

test('segmentAtRotation：回転0ではマス0、1マス分戻すとマス1がポインター位置に来る', () => {
  assert.equal(segmentAtRotation(-SEGMENT_ANGLE / 2), 0);
  assert.equal(segmentAtRotation(-SEGMENT_ANGLE * 1.5), 1);
  assert.equal(segmentAtRotation(SEGMENT_ANGLE / 2), 24);
  assert.equal(segmentAtRotation(-SEGMENT_ANGLE / 2 + 10 * FULL_TURN), 0);
});

test('computeSpinTarget：乱数の両端・任意の開始角度でも、必ず抽選したマスで止まり設定の回転数に収まる', () => {
  const minRand = () => 0;
  const maxRand = (n) => n - 1;
  const starts = [0, 1.234, -3, 100.5, -SEGMENT_ANGLE / 2];
  for (const rand of [minRand, maxRand]) {
    for (const start of starts) {
      for (let s = 0; s < WHEEL_LAYOUT.length; s++) {
        const target = computeSpinTarget(s, start, rand);
        assert.equal(segmentAtRotation(target), s, `マス${s} 開始${start}`);
        const turns = (target - start) / FULL_TURN;
        assert.ok(turns >= SPIN_MIN_TURNS && turns < SPIN_MAX_TURNS, `回転数 ${turns}`);
      }
    }
  }
});

test('heavySpinEase：0で始まり1で終わり、途中で戻らず、ゆっくり動き出してゆっくり止まる', () => {
  assert.equal(heavySpinEase(0), 0);
  assert.ok(Math.abs(heavySpinEase(1) - 1) < 1e-12);

  // 1000分割して、進み具合が一度も戻らないこと
  const STEPS = 1000;
  let prev = 0;
  let maxStep = 0;
  for (let i = 1; i <= STEPS; i++) {
    const p = heavySpinEase(i / STEPS);
    assert.ok(p >= prev, `t=${i / STEPS} で戻った`);
    maxStep = Math.max(maxStep, p - prev);
    prev = p;
  }

  // 最初と最後の1刻みは、最高速の1刻みよりずっと小さい（急発進・急停止しない）
  const firstStep = heavySpinEase(1 / STEPS);
  const lastStep = 1 - heavySpinEase(1 - 1 / STEPS);
  assert.ok(firstStep < maxStep * 0.01, `動き出しが速すぎる ${firstStep}`);
  assert.ok(lastStep < maxStep * 0.01, `止まり際が速すぎる ${lastStep}`);
});

test('computeSpinTarget：本物の乱数で1万回、必ず抽選したマスで止まる', () => {
  let rotation = 0;
  for (let i = 0; i < 10_000; i++) {
    const s = drawSegment();
    rotation = computeSpinTarget(s, rotation);
    assert.equal(segmentAtRotation(rotation), s);
  }
});

test('computeSpinTarget：動きを減らす設定の回転数範囲でも、必ず抽選したマスで止まり1周未満で終わる', () => {
  const reduced = { min: REDUCED_MOTION_MIN_TURNS, max: REDUCED_MOTION_MAX_TURNS };
  for (const rand of [() => 0, (n) => n - 1]) {
    for (const start of [0, 1.234, -3, 100.5]) {
      for (let s = 0; s < WHEEL_LAYOUT.length; s++) {
        const target = computeSpinTarget(s, start, rand, reduced);
        assert.equal(segmentAtRotation(target), s, `マス${s} 開始${start}`);
        const turns = (target - start) / FULL_TURN;
        assert.ok(turns >= 0 && turns < 1, `回転数 ${turns}`);
      }
    }
  }
});

test('computeSpinTarget：不正なマス番号はエラー', () => {
  assert.throws(() => computeSpinTarget(25, 0), /マス番号/);
});

// ---- ベット状態（M3） ----

test('初期状態：所持は STARTING_CHIPS、ベットなし', () => {
  assert.deepEqual(createInitialState(), { balance: STARTING_CHIPS, bets: {} });
});

test('placeBet：所持から引いてベットに積み、元の状態は変えない', () => {
  const before = Object.freeze({ balance: 1000, bets: Object.freeze({}) });
  const s1 = placeBet(before, 5, 100);
  const s2 = placeBet(s1, 5, 10);
  const s3 = placeBet(s2, 20, 1);
  assert.deepEqual(s3, { balance: 889, bets: { 5: 110, 20: 1 } });
  assert.deepEqual(before, { balance: 1000, bets: {} });
  assert.equal(totalBet(s3.bets), 111);
});

test('placeBet：所持を超える分は切り詰める', () => {
  const s = placeBet({ balance: 50, bets: {} }, 1, 100);
  assert.deepEqual(s, { balance: 0, bets: { 1: 50 } });
});

test('placeBet：合計ベット上限を超える分は切り詰める', () => {
  const s = placeBet({ balance: 2000, bets: { 1: MAX_TOTAL_BET - 50 } }, 3, 100);
  assert.deepEqual(s, { balance: 1950, bets: { 1: MAX_TOTAL_BET - 50, 3: 50 } });
});

test('placeBet：置ける額が0なら同じ状態を返す', () => {
  const full = { balance: 500, bets: { 1: MAX_TOTAL_BET } };
  assert.equal(placeBet(full, 3, 10), full);
  const broke = { balance: 0, bets: {} };
  assert.equal(placeBet(broke, 3, 10), broke);
});

test('placeBet：不正な倍率・額はエラー', () => {
  const s = createInitialState();
  assert.throws(() => placeBet(s, 2, 10), /倍率/);
  assert.throws(() => placeBet(s, 1, 0), /ベット額/);
  assert.throws(() => placeBet(s, 1, 1.5), /ベット額/);
});

test('clearBets：置いたベットを全額所持に戻す', () => {
  const s = clearBets({ balance: 700, bets: { 1: 200, 20: 100 } });
  assert.deepEqual(s, { balance: 1000, bets: {} });
});

test('applySettlement：払戻を所持に足し、ベットを空にする', () => {
  const state = { balance: 880, bets: { 5: 100, 20: 20 } };
  const win = applySettlement(state, settleRound(state.bets, WHEEL_LAYOUT.indexOf(5)));
  assert.deepEqual(win, { balance: 880 + 600, bets: {} });
  const lose = applySettlement(state, settleRound(state.bets, WHEEL_LAYOUT.indexOf(1)));
  assert.deepEqual(lose, { balance: 880, bets: {} });
});
