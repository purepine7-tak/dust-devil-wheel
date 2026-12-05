import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCRAP_RUN_MS,
  SCRAP_CHIP_VALUE,
  SCRAP_FIELD_WIDTH,
  SCRAP_FIELD_HEIGHT,
  SCRAP_PLAYER_Y,
  SCRAP_PLAYER_SPEED,
  SCRAP_SPAWN_INTERVAL_MS,
  SCRAP_STORM_ONE_IN,
  SCRAP_ITEM_RADIUS,
  SCRAP_FALL_SPEED,
  SCRAP_STORM_RADIUS,
  SCRAP_STORM_FALL_SPEED,
  SCRAP_STORM_DRIFT_MIN_SPEED,
  SCRAP_STORM_DRIFT_MAX_SPEED,
  SCRAP_STORM_TURN_MIN_MS,
  SCRAP_STORM_TURN_MAX_MS,
} from '../src/config.js';
import { createScrapRun, stepScrapRun, scrapChips } from '../src/scrap.js';

const STILL = { dir: 0, targetX: null };

// 決まった値を順に返す乱数（randomInt と同じ形）。範囲外の値を返したらテストの書き間違い
function fixedRand(values) {
  const queue = [...values];
  return (n) => {
    const v = queue.shift();
    assert.ok(Number.isInteger(v) && v >= 0 && v < n, `乱数の値 ${v} が範囲 0〜${n - 1} の外です`);
    return v;
  };
}

// 乱数を使わないはずの場面で呼ばれたら失敗させる
const noRand = () => assert.fail('乱数は使わないはず');

test('createScrapRun：時間いっぱい・台車は中央・何もない', () => {
  assert.deepEqual(createScrapRun(), {
    timeLeftMs: SCRAP_RUN_MS,
    playerX: SCRAP_FIELD_WIDTH / 2,
    items: [],
    collected: 0,
    sinceSpawnMs: 0,
    isOver: false,
    hitStorm: false,
  });
});

test('キー操作：向きに SCRAP_PLAYER_SPEED で動き、フィールドの端で止まる', () => {
  const start = createScrapRun();
  const moved = stepScrapRun(start, 100, { dir: 1, targetX: null }, noRand);
  assert.equal(moved.playerX, SCRAP_FIELD_WIDTH / 2 + (SCRAP_PLAYER_SPEED * 100) / 1000);

  let run = start;
  for (let i = 0; i < 5; i++) run = stepScrapRun(run, 100, { dir: -1, targetX: null }, noRand);
  assert.ok(run.playerX >= 0 && run.playerX < SCRAP_FIELD_WIDTH / 2);
  const far = stepScrapRun({ ...start, playerX: 1 }, 100, { dir: -1, targetX: null }, noRand);
  assert.ok(far.playerX > 0, '台車が画面の外にはみ出さない');
});

test('ドラッグ操作：目標の位置へ向かい、行き過ぎない', () => {
  const start = createScrapRun();
  const near = stepScrapRun(start, 100, { dir: 0, targetX: start.playerX + 3 }, noRand);
  assert.equal(near.playerX, start.playerX + 3);
  const far = stepScrapRun(start, 100, { dir: 0, targetX: 0 }, noRand);
  assert.equal(far.playerX, start.playerX - (SCRAP_PLAYER_SPEED * 100) / 1000);
});

test('出現：間隔ごとに上端へ1つ出る。種類の乱数が0なら砂嵐', () => {
  const start = createScrapRun();
  const before = stepScrapRun(start, SCRAP_SPAWN_INTERVAL_MS - 1, STILL, noRand);
  assert.equal(before.items.length, 0);

  // 乱数は「種類（0なら砂嵐）」→「横位置」→（砂嵐だけ）「横の向き（0なら左）」→「横の速さ」→「選び直すまでの時間」の順に引く
  const scrap = stepScrapRun(start, SCRAP_SPAWN_INTERVAL_MS, STILL, fixedRand([1, 10]));
  assert.equal(scrap.items.length, 1);
  assert.equal(scrap.items[0].kind, 'scrap');
  assert.ok(scrap.items[0].y < 0, '画面の上の外から落ちてくる');

  assert.equal(scrap.items[0].vx, undefined, 'スクラップはまっすぐ落ちる');

  const storm = stepScrapRun(start, SCRAP_SPAWN_INTERVAL_MS, STILL, fixedRand([0, 10, 0, 0, 0]));
  assert.equal(storm.items[0].kind, 'storm');
  assert.equal(storm.items[0].vx, -SCRAP_STORM_DRIFT_MIN_SPEED, '左向き・いちばん遅い');
  assert.equal(storm.items[0].turnInMs, SCRAP_STORM_TURN_MIN_MS);
  const right = stepScrapRun(
    start,
    SCRAP_SPAWN_INTERVAL_MS,
    STILL,
    fixedRand([0, 10, 1, SCRAP_STORM_DRIFT_MAX_SPEED - SCRAP_STORM_DRIFT_MIN_SPEED, SCRAP_STORM_TURN_MAX_MS - SCRAP_STORM_TURN_MIN_MS]),
  );
  assert.equal(right.items[0].vx, SCRAP_STORM_DRIFT_MAX_SPEED, '右向き・いちばん速い');
  assert.equal(right.items[0].turnInMs, SCRAP_STORM_TURN_MAX_MS);
  assert.ok(SCRAP_STORM_ONE_IN > 1);
});

test('出現：横位置はフィールドの中に収まる', () => {
  const start = createScrapRun();
  for (const x of [0, SCRAP_FIELD_WIDTH - 2 * SCRAP_ITEM_RADIUS]) {
    const run = stepScrapRun(start, SCRAP_SPAWN_INTERVAL_MS, STILL, fixedRand([1, x]));
    const item = run.items[0];
    assert.ok(item.x - SCRAP_ITEM_RADIUS >= 0 && item.x + SCRAP_ITEM_RADIUS <= SCRAP_FIELD_WIDTH);
  }
});

test('スクラップを台車で受けると拾った数が増え、消える', () => {
  const start = { ...createScrapRun(), items: [{ kind: 'scrap', x: SCRAP_FIELD_WIDTH / 2, y: SCRAP_PLAYER_Y }] };
  const run = stepScrapRun(start, 10, STILL, noRand);
  assert.equal(run.collected, 1);
  assert.equal(run.items.length, 0);
  assert.equal(run.isOver, false);
  assert.equal(scrapChips(run), SCRAP_CHIP_VALUE);
});

test('台車から離れたスクラップは拾えず、下に落ちきったら消える', () => {
  const start = { ...createScrapRun(), items: [{ kind: 'scrap', x: 2, y: SCRAP_PLAYER_Y }] };
  const passing = stepScrapRun(start, 10, STILL, noRand);
  assert.equal(passing.collected, 0);
  assert.equal(passing.items.length, 1);
  assert.equal(passing.items[0].y, SCRAP_PLAYER_Y + (SCRAP_FALL_SPEED * 10) / 1000);

  const gone = stepScrapRun({ ...start, items: [{ kind: 'scrap', x: 2, y: SCRAP_FIELD_HEIGHT + 10 }] }, 10, STILL, noRand);
  assert.equal(gone.items.length, 0);
});

test('砂嵐に当たるとその場で終了。拾った分は残る', () => {
  const start = {
    ...createScrapRun(),
    collected: 7,
    items: [{ kind: 'storm', x: SCRAP_FIELD_WIDTH / 2, y: SCRAP_PLAYER_Y }],
  };
  const run = stepScrapRun(start, 10, STILL, noRand);
  assert.equal(run.isOver, true);
  assert.equal(run.hitStorm, true);
  assert.equal(scrapChips(run), 7 * SCRAP_CHIP_VALUE);
});

test('時間切れで終了し、終わったあとは何も変わらない', () => {
  const start = { ...createScrapRun(), timeLeftMs: 50, sinceSpawnMs: -10_000 };
  const run = stepScrapRun(start, 100, STILL, noRand);
  assert.equal(run.isOver, true);
  assert.equal(run.timeLeftMs, 0);
  assert.equal(run.hitStorm, false);
  assert.equal(stepScrapRun(run, 100, { dir: 1, targetX: null }, noRand), run);
});

test('stepScrapRun は元の状態を変えない', () => {
  const start = { ...createScrapRun(), items: [{ kind: 'scrap', x: SCRAP_FIELD_WIDTH / 2, y: SCRAP_PLAYER_Y }] };
  const copy = structuredClone(start);
  stepScrapRun(start, SCRAP_SPAWN_INTERVAL_MS, { dir: 1, targetX: null }, fixedRand([1, 10]));
  assert.deepEqual(start, copy);
});

test('砂嵐は横にも動き、フィールドの端で跳ね返る', () => {
  const start = { ...createScrapRun(), sinceSpawnMs: -10_000 };
  const drifting = stepScrapRun({ ...start, items: [{ kind: 'storm', x: 30, y: 10, vx: 20, turnInMs: 10_000 }] }, 100, STILL, noRand);
  assert.equal(drifting.items[0].x, 30 + (20 * 100) / 1000);
  assert.equal(drifting.items[0].y, 10 + (SCRAP_STORM_FALL_SPEED * 100) / 1000);
  assert.equal(drifting.items[0].vx, 20);

  const right = stepScrapRun({ ...start, items: [{ kind: 'storm', x: SCRAP_FIELD_WIDTH - SCRAP_STORM_RADIUS, y: 10, vx: 20, turnInMs: 10_000 }] }, 100, STILL, noRand);
  assert.equal(right.items[0].x, SCRAP_FIELD_WIDTH - SCRAP_STORM_RADIUS, '右端を越えない');
  assert.equal(right.items[0].vx, -20, '右端で左向きに変わる');

  const left = stepScrapRun({ ...start, items: [{ kind: 'storm', x: SCRAP_STORM_RADIUS, y: 10, vx: -20, turnInMs: 10_000 }] }, 100, STILL, noRand);
  assert.equal(left.items[0].x, SCRAP_STORM_RADIUS, '左端を越えない');
  assert.equal(left.items[0].vx, 20, '左端で右向きに変わる');
});
test('砂嵐は時間が来たら横の向き・速さと次までの時間を選び直す', () => {
  const start = { ...createScrapRun(), sinceSpawnMs: -10_000 };
  const storm = { kind: 'storm', x: 50, y: 10, vx: 20, turnInMs: 100 };

  const before = stepScrapRun({ ...start, items: [storm] }, 99, STILL, noRand);
  assert.equal(before.items[0].vx, 20);
  assert.equal(before.items[0].turnInMs, 1);

  // 左向き・いちばん速い・次までいちばん短い。選び直した向きでそのフレームから動く
  const fastest = SCRAP_STORM_DRIFT_MAX_SPEED - SCRAP_STORM_DRIFT_MIN_SPEED;
  const turned = stepScrapRun({ ...start, items: [storm] }, 100, STILL, fixedRand([0, fastest, 0]));
  assert.equal(turned.items[0].vx, -SCRAP_STORM_DRIFT_MAX_SPEED);
  assert.equal(turned.items[0].turnInMs, SCRAP_STORM_TURN_MIN_MS);
  assert.equal(turned.items[0].x, 50 - (SCRAP_STORM_DRIFT_MAX_SPEED * 100) / 1000);
});
test('砂嵐の横の速さは常に下限以上（左右が打ち消し合ってその場で揺れるだけにならない）', () => {
  // 本物の乱数で何度も選び直させ、毎回 MIN〜MAX の速さになっていることを確かめる
  let run = { ...createScrapRun(), sinceSpawnMs: -1e9, timeLeftMs: 1e9, items: [{ kind: 'storm', x: 50, y: -1e6, vx: 40, turnInMs: 0 }] };
  for (let i = 0; i < 2000; i++) {
    run = stepScrapRun(run, 50, STILL);
    const speed = Math.abs(run.items[0].vx);
    assert.ok(speed >= SCRAP_STORM_DRIFT_MIN_SPEED && speed <= SCRAP_STORM_DRIFT_MAX_SPEED, `速さ ${speed}`);
    assert.ok(run.items[0].turnInMs > 0 && run.items[0].turnInMs <= SCRAP_STORM_TURN_MAX_MS);
  }
});