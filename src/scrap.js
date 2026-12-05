// 出稼ぎ（スクラップ拾い）の純粋ロジック。DOMに依存しない（企画ノート 5.5）
// 座標はフィールドの単位（左上が0、右・下が正）。1フレームごとに stepScrapRun で新しい状態を作る

import {
  SCRAP_RUN_MS,
  SCRAP_CHIP_VALUE,
  SCRAP_FIELD_WIDTH,
  SCRAP_FIELD_HEIGHT,
  SCRAP_PLAYER_Y,
  SCRAP_PLAYER_HALF_WIDTH,
  SCRAP_PLAYER_SPEED,
  SCRAP_SPAWN_INTERVAL_MS,
  SCRAP_STORM_ONE_IN,
  SCRAP_ITEM_RADIUS,
  SCRAP_STORM_RADIUS,
  SCRAP_FALL_SPEED,
  SCRAP_STORM_FALL_SPEED,
  SCRAP_STORM_DRIFT_MIN_SPEED,
  SCRAP_STORM_DRIFT_MAX_SPEED,
  SCRAP_STORM_TURN_MIN_MS,
  SCRAP_STORM_TURN_MAX_MS,
} from './config.js';
import { randomInt } from './rng.js';

// 台車の当たり判定の上下の厚み（中心からの距離）
export const CART_HALF_HEIGHT = 3;

const ITEM_KINDS = {
  scrap: { radius: SCRAP_ITEM_RADIUS, speed: SCRAP_FALL_SPEED },
  storm: { radius: SCRAP_STORM_RADIUS, speed: SCRAP_STORM_FALL_SPEED },
};

export function itemRadius(kind) {
  return ITEM_KINDS[kind].radius;
}

export function createScrapRun() {
  return {
    timeLeftMs: SCRAP_RUN_MS,
    playerX: SCRAP_FIELD_WIDTH / 2,
    items: [], // { kind: 'scrap' | 'storm', x, y, 砂嵐だけ vx（横の速さ）と turnInMs（選び直すまでの時間） }
    collected: 0,
    sinceSpawnMs: 0,
    isOver: false,
    hitStorm: false,
  };
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// 台車を動かす。input.targetX（ドラッグ位置）があればそこへ向かい、なければ input.dir（-1/0/1）の向きへ
function movePlayer(x, dtMs, input) {
  const step = (SCRAP_PLAYER_SPEED * dtMs) / 1000;
  let next = x;
  if (input.targetX !== null) {
    next = x + clamp(input.targetX - x, -step, step);
  } else {
    next = x + input.dir * step;
  }
  return clamp(next, SCRAP_PLAYER_HALF_WIDTH, SCRAP_FIELD_WIDTH - SCRAP_PLAYER_HALF_WIDTH);
}

// 砂嵐の横の動きを選ぶ。乱数は「向き（0なら左）」→「速さ」→「次に選び直すまでの時間」の順に引く。
// 速さに下限があるので、選び直しのたびに左右が打ち消し合って、その場で揺れるだけになることはない
function rollDrift(rand) {
  const sign = rand(2) === 0 ? -1 : 1;
  const speed = SCRAP_STORM_DRIFT_MIN_SPEED + rand(SCRAP_STORM_DRIFT_MAX_SPEED - SCRAP_STORM_DRIFT_MIN_SPEED + 1);
  const turnInMs = SCRAP_STORM_TURN_MIN_MS + rand(SCRAP_STORM_TURN_MAX_MS - SCRAP_STORM_TURN_MIN_MS + 1);
  return { vx: sign * speed, turnInMs };
}

// 上端の外に1つ出す。乱数は「種類」→「横位置」→（砂嵐だけ）rollDrift の順に引く
function spawnItem(rand) {
  const kind = rand(SCRAP_STORM_ONE_IN) === 0 ? 'storm' : 'scrap';
  const r = ITEM_KINDS[kind].radius;
  const x = r + rand(SCRAP_FIELD_WIDTH - 2 * r + 1);
  if (kind === 'scrap') return { kind, x, y: -r };
  return { kind, x, y: -r, ...rollDrift(rand) };
}

// 落とす。砂嵐は時間が来たら横の向き・速さを選び直して左右にうねり、フィールドの端で跳ね返る
function moveItem(item, dtMs, rand) {
  const { radius, speed } = ITEM_KINDS[item.kind];
  const y = item.y + (speed * dtMs) / 1000;
  if (item.vx === undefined) return { ...item, y };

  let vx = item.vx;
  let turnInMs = item.turnInMs - dtMs;
  if (turnInMs <= 0) {
    const next = rollDrift(rand);
    vx = next.vx;
    turnInMs += next.turnInMs;
  }
  const x = item.x + (vx * dtMs) / 1000;
  if (x < radius) return { ...item, x: radius, y, vx: Math.abs(vx), turnInMs };
  if (x > SCRAP_FIELD_WIDTH - radius) return { ...item, x: SCRAP_FIELD_WIDTH - radius, y, vx: -Math.abs(vx), turnInMs };
  return { ...item, x, y, vx, turnInMs };
}

function touchesCart(item, playerX) {
  const r = ITEM_KINDS[item.kind].radius;
  return (
    Math.abs(item.y - SCRAP_PLAYER_Y) <= CART_HALF_HEIGHT + r &&
    Math.abs(item.x - playerX) <= SCRAP_PLAYER_HALF_WIDTH + r
  );
}

// dtMs 進めた新しい状態を返す。終わっていたら同じ状態を返す
export function stepScrapRun(run, dtMs, input, rand = randomInt) {
  if (run.isOver) return run;

  const playerX = movePlayer(run.playerX, dtMs, input);

  // 落ちてくる物を動かし、台車に触れたものを拾う
  let collected = run.collected;
  let hitStorm = false;
  const items = [];
  for (const item of run.items) {
    const moved = moveItem(item, dtMs, rand);
    if (touchesCart(moved, playerX)) {
      if (moved.kind === 'storm') hitStorm = true;
      else collected += 1;
    } else if (moved.y - ITEM_KINDS[moved.kind].radius <= SCRAP_FIELD_HEIGHT) {
      items.push(moved);
    }
  }

  // 出現間隔ごとに新しい物を出す
  let sinceSpawnMs = run.sinceSpawnMs + dtMs;
  while (sinceSpawnMs >= SCRAP_SPAWN_INTERVAL_MS) {
    sinceSpawnMs -= SCRAP_SPAWN_INTERVAL_MS;
    items.push(spawnItem(rand));
  }

  const timeLeftMs = Math.max(0, run.timeLeftMs - dtMs);
  return {
    timeLeftMs,
    playerX,
    items,
    collected,
    sinceSpawnMs,
    isOver: hitStorm || timeLeftMs === 0,
    hitStorm,
  };
}

// 稼いだチップ
export function scrapChips(run) {
  return run.collected * SCRAP_CHIP_VALUE;
}
