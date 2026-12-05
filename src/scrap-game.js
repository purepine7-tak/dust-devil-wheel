// 出稼ぎ（スクラップ拾い）の画面：入力・毎フレームの進行・Canvas描画。ルールは scrap.js

import { SCRAP_FIELD_WIDTH, SCRAP_FIELD_HEIGHT, SCRAP_PLAYER_Y, SCRAP_PLAYER_HALF_WIDTH } from './config.js';
import { CART_HALF_HEIGHT, createScrapRun, stepScrapRun, itemRadius } from './scrap.js';

// 1フレームで進める最大時間。重いフレームやタブ復帰で物がすり抜けないようにする
const MAX_FRAME_MS = 50;

const SAND_TOP = '#5a4630';
const SAND_BOTTOM = '#2a221a';
const SCRAP_FILL = '#8a7660';
const SCRAP_EDGE = '#1e1812';
const STORM_COLOR = 'rgba(214, 190, 140, 0.85)';
const CART_COLOR = '#c8642a';
const WHEEL_COLOR = '#1e1812';

const LEFT_KEYS = new Set(['ArrowLeft', 'a', 'A']);
const RIGHT_KEYS = new Set(['ArrowRight', 'd', 'D']);

// Canvasの見た目の幅に合わせて内部解像度を設定し、フィールドの単位で描けるよう拡大しておく
function setupField(canvas) {
  const width = canvas.clientWidth;
  const height = (width * SCRAP_FIELD_HEIGHT) / SCRAP_FIELD_WIDTH;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  const scale = (width * dpr) / SCRAP_FIELD_WIDTH;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return ctx;
}

function drawScrap(ctx, item) {
  const r = itemRadius(item.kind);
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.y / 15); // 落ちながら回る錆びた鉄片
  ctx.fillStyle = SCRAP_FILL;
  ctx.strokeStyle = SCRAP_EDGE;
  ctx.lineWidth = 0.8;
  ctx.fillRect(-r, -r * 0.7, 2 * r, 1.4 * r);
  ctx.strokeRect(-r, -r * 0.7, 2 * r, 1.4 * r);
  ctx.restore();
}

function drawStorm(ctx, item) {
  const r = itemRadius(item.kind);
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.y / 4); // 渦が回って見えるように
  ctx.strokeStyle = STORM_COLOR;
  ctx.lineWidth = 1.2;
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, (r * i) / 3, i, i + Math.PI * 1.3);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCart(ctx, x) {
  const w = SCRAP_PLAYER_HALF_WIDTH;
  const h = CART_HALF_HEIGHT;
  ctx.fillStyle = CART_COLOR;
  ctx.fillRect(x - w, SCRAP_PLAYER_Y - h, 2 * w, 2 * h);
  ctx.fillStyle = WHEEL_COLOR;
  for (const dx of [-w * 0.6, w * 0.6]) {
    ctx.beginPath();
    ctx.arc(x + dx, SCRAP_PLAYER_Y + h, 1.8, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function drawField(ctx, run) {
  const sand = ctx.createLinearGradient(0, 0, 0, SCRAP_FIELD_HEIGHT);
  sand.addColorStop(0, SAND_TOP);
  sand.addColorStop(1, SAND_BOTTOM);
  ctx.fillStyle = sand;
  ctx.fillRect(0, 0, SCRAP_FIELD_WIDTH, SCRAP_FIELD_HEIGHT);
  for (const item of run.items) {
    if (item.kind === 'storm') drawStorm(ctx, item);
    else drawScrap(ctx, item);
  }
  drawCart(ctx, run.playerX);
}

// 1回分を遊ぶ。onFrame(run) は毎フレーム呼ばれる（残り時間などの表示用）。終わったら最後の状態で resolve する
export function playScrapRun(canvas, onFrame) {
  return new Promise((resolve) => {
    let ctx = setupField(canvas);
    let run = createScrapRun();
    const pressed = new Set(); // 押している向き（'left' / 'right'）
    let targetX = null; // ドラッグ中の位置（フィールドの単位）。キーを押したら解除

    function onKeyDown(event) {
      const dir = LEFT_KEYS.has(event.key) ? 'left' : RIGHT_KEYS.has(event.key) ? 'right' : null;
      if (!dir) return;
      event.preventDefault(); // 矢印キーでページがスクロールしないように
      pressed.add(dir);
      targetX = null;
    }
    function onKeyUp(event) {
      if (LEFT_KEYS.has(event.key)) pressed.delete('left');
      if (RIGHT_KEYS.has(event.key)) pressed.delete('right');
    }
    function onPointer(event) {
      if (event.type === 'pointermove' && event.buttons === 0 && event.pointerType === 'mouse') return;
      const rect = canvas.getBoundingClientRect();
      targetX = ((event.clientX - rect.left) / rect.width) * SCRAP_FIELD_WIDTH;
    }
    function onResize() {
      ctx = setupField(canvas);
    }

    const listeners = [
      [window, 'keydown', onKeyDown],
      [window, 'keyup', onKeyUp],
      [window, 'resize', onResize],
      [canvas, 'pointerdown', onPointer],
      [canvas, 'pointermove', onPointer],
    ];
    for (const [target, type, fn] of listeners) target.addEventListener(type, fn);

    let last = performance.now();
    function frame(now) {
      const dtMs = Math.min(now - last, MAX_FRAME_MS);
      last = now;
      const dir = (pressed.has('right') ? 1 : 0) - (pressed.has('left') ? 1 : 0);
      run = stepScrapRun(run, dtMs, { dir, targetX });
      drawField(ctx, run);
      onFrame(run);
      if (run.isOver) {
        for (const [target, type, fn] of listeners) target.removeEventListener(type, fn);
        resolve(run);
      } else {
        requestAnimationFrame(frame);
      }
    }
    requestAnimationFrame(frame);
  });
}
