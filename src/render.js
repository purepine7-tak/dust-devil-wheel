// Canvas描画と回転アニメーション

import { WHEEL_LAYOUT, SPIN_ACCEL_RATIO, SPIN_ACCEL_POWER, SPIN_DECEL_POWER } from './config.js';
import { SEGMENT_ANGLE } from './wheel.js';

// 倍率ごとの色（荒野のテーマ：くすんだ鉄・オリーブ・緑青・錆・真鍮）
export const SEGMENT_COLORS = Object.freeze({
  1: '#6b6256',
  3: '#5f7a45',
  5: '#3f6f7a',
  10: '#9a3f2a',
  20: '#c9951c',
});

const IRON_DARK = '#1e1812'; // マスの境目・ハブ・ポインターの縁
const RIM_COLOR = '#3a2f25'; // 外周の鉄枠
const RIVET_COLOR = '#8a7660'; // 鉄枠の鋲
const LABEL_COLOR = '#f4ead6'; // マスの倍率表示とポインター

// Canvasの見た目サイズに合わせて内部解像度を設定し（高DPI対応）、描画用コンテキストと一辺の長さを返す
export function setupCanvas(canvas) {
  const size = canvas.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, size };
}

// ホイールを回転角 rotation（時計回り・ラジアン）で描く。ポインターは上端に固定
export function drawWheel(ctx, size, rotation) {
  const center = size / 2;
  const radius = center * 0.9;

  ctx.clearRect(0, 0, size, size);

  // Canvasの角度0は右（3時方向）なので、上端を起点にするため -90度ずらす
  const base = -Math.PI / 2 + rotation;
  WHEEL_LAYOUT.forEach((multiplier, i) => {
    drawSegment(ctx, center, radius, base + i * SEGMENT_ANGLE, multiplier);
  });

  drawRim(ctx, center, radius, base);

  // 中央のハブ
  ctx.beginPath();
  ctx.arc(center, center, radius * 0.18, 0, 2 * Math.PI);
  ctx.fillStyle = IRON_DARK;
  ctx.fill();
  ctx.strokeStyle = RIM_COLOR;
  ctx.lineWidth = 3;
  ctx.stroke();

  drawPointer(ctx, center, center - radius);
}

// 外周の鉄枠と、マスの境目ごとの鋲（ホイールと一緒に回る）
function drawRim(ctx, center, radius, base) {
  ctx.beginPath();
  ctx.arc(center, center, radius, 0, 2 * Math.PI);
  ctx.strokeStyle = RIM_COLOR;
  ctx.lineWidth = radius * 0.06;
  ctx.stroke();

  ctx.fillStyle = RIVET_COLOR;
  WHEEL_LAYOUT.forEach((_, i) => {
    const angle = base + i * SEGMENT_ANGLE;
    ctx.beginPath();
    ctx.arc(
      center + Math.cos(angle) * radius,
      center + Math.sin(angle) * radius,
      radius * 0.015,
      0,
      2 * Math.PI,
    );
    ctx.fill();
  });
}

// マス1つ（扇形と倍率ラベル）を描く
function drawSegment(ctx, center, radius, startAngle, multiplier) {
  ctx.beginPath();
  ctx.moveTo(center, center);
  ctx.arc(center, center, radius, startAngle, startAngle + SEGMENT_ANGLE);
  ctx.closePath();
  ctx.fillStyle = SEGMENT_COLORS[multiplier];
  ctx.fill();
  ctx.strokeStyle = IRON_DARK;
  ctx.lineWidth = 2;
  ctx.stroke();

  // ラベルはマスの中央、外周寄りに、外向きを上にして置く
  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(startAngle + SEGMENT_ANGLE / 2);
  ctx.translate(radius * 0.8, 0);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = LABEL_COLOR;
  ctx.font = `bold ${Math.round(radius * 0.09)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${multiplier}x`, 0, 0);
  ctx.restore();
}

// 上端のポインター（下向きの三角形）。先端がホイールの外周に触れる
function drawPointer(ctx, x, tipY) {
  const w = 14;
  const h = 22;
  ctx.beginPath();
  ctx.moveTo(x, tipY + 6);
  ctx.lineTo(x - w, tipY - h + 6);
  ctx.lineTo(x + w, tipY - h + 6);
  ctx.closePath();
  ctx.fillStyle = LABEL_COLOR;
  ctx.fill();
  ctx.strokeStyle = IRON_DARK;
  ctx.lineWidth = 2;
  ctx.stroke();
}

// 重いホイールの進み具合（t: 経過時間の割合 0→1、戻り値: 回転量の割合 0→1）。
// 速さは、加速区間では 0 から最高速まで s^(ACCEL_POWER-1) で重々しく上がり、
// 減速区間では最高速から (1-u)^(DECEL_POWER-1) で長く尾を引いて 0 になる。
// 区間の境目で速さがつながるよう、両区間の回転量を合計で割って 1 にそろえる
export function heavySpinEase(t) {
  const a = SPIN_ACCEL_RATIO;
  const m = SPIN_ACCEL_POWER;
  const k = SPIN_DECEL_POWER;
  const accelPart = a / m; // 加速区間で進む量（最高速を1としたとき）
  const total = accelPart + (1 - a) / k;
  if (t <= a) {
    return (accelPart * (t / a) ** m) / total;
  }
  const u = (t - a) / (1 - a);
  return (accelPart + ((1 - a) * (1 - (1 - u) ** k)) / k) / total;
}

// from から to まで durationMs かけて回す。最後のフレームは必ず to ちょうどで描く。
// draw(rotation) は毎フレーム呼ばれる描画関数（回転中に画面サイズが変わっても最新のサイズで描けるように）
export function animateSpin(draw, from, to, durationMs) {
  return new Promise((resolve) => {
    const start = performance.now();
    function frame(now) {
      const t = Math.min((now - start) / durationMs, 1);
      draw(from + (to - from) * heavySpinEase(t));
      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }
    requestAnimationFrame(frame);
  });
}
