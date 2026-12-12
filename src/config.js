// ゲームの調整値はすべてここに置く（仕様の正は 企画ノート.md）

// 倍率の一覧（純利益の倍率。払戻は 賭け金 ×（倍率＋1））
export const MULTIPLIERS = Object.freeze([1, 3, 5, 10, 20]);

// 倍率ごとのマス数（合計25）
export const SEGMENT_COUNTS = Object.freeze({ 1: 12, 3: 6, 5: 4, 10: 2, 20: 1 });

// ホイールの配置順。インデックス0から時計回り。同じ倍率が隣り合わないよう散らしてある
export const WHEEL_LAYOUT = Object.freeze([
  20, 1, 3, 1, 5, 1, 3, 1, 10, 1, 3, 1, 5,
  1, 3, 1, 5, 1, 3, 1, 10, 1, 5, 3, 1,
]);

// 1ラウンドの合計ベット上限（仮）
export const MAX_TOTAL_BET = 5000;

// チップ（仮値）
export const STARTING_CHIPS = 1000;
export const CHIP_AMOUNTS = Object.freeze([10, 100, 1000]); // 「全額」ボタンは別扱い

// 借金返済（企画ノート 5.5。仮値）
export const DEBT_AMOUNT = 50_000; // 返せばクリア
export const DEADLINE_ROUNDS = 100; // このラウンド数を終えても返せなければ期限切れ
export const SCRAP_COOLDOWN_ROUNDS = 5; // 出稼ぎに行ってから、次に行けるまでのラウンド数

// 廃材ロボ（企画ノート 5.6。仮値）
export const ROBOT_BASE_PRICE = 400; // 1台目の値段。以降は1台ごとに1.5倍（切り捨て）
export const ROBOT_INCOME = 80; // 1台が精算ごとに稼ぐチップ
export const ROBOT_MAX = 8; // 組み立てられる上限

// 出稼ぎ（スクラップ拾い）。長さはフィールドの単位、速さは単位/秒
export const SCRAP_RUN_MS = 30_000; // 1回の長さ
export const SCRAP_CHIP_VALUE = 10; // スクラップ1個あたりのチップ
export const SCRAP_FIELD_WIDTH = 100;
export const SCRAP_FIELD_HEIGHT = 130;
export const SCRAP_PLAYER_Y = 120; // 台車の中心の高さ（上が0）
export const SCRAP_PLAYER_HALF_WIDTH = 9;
export const SCRAP_PLAYER_SPEED = 90;
export const SCRAP_SPAWN_INTERVAL_MS = 600; // 落ちてくる物の出現間隔
export const SCRAP_STORM_ONE_IN = 4; // 出現した物のうち、砂嵐になる割合（N個に1個）
// 砂嵐の横の動き：向き（左右）と速さ（MIN〜MAX の整数）を、TURN_MIN_MS〜TURN_MAX_MS のランダムな間隔で選び直す
export const SCRAP_STORM_DRIFT_MIN_SPEED = 35;
export const SCRAP_STORM_DRIFT_MAX_SPEED = 60;
export const SCRAP_STORM_TURN_MIN_MS = 400;
export const SCRAP_STORM_TURN_MAX_MS = 900;
export const SCRAP_ITEM_RADIUS = 4;
export const SCRAP_STORM_RADIUS = 6;
export const SCRAP_FALL_SPEED = 45;
export const SCRAP_STORM_FALL_SPEED = 60;

// ラウンドの時間配分（スピンは SPIN_DURATION_MS）
export const BET_PHASE_MS = 30_000;
export const RESULT_PHASE_MS = 3_000;

// 出目履歴に残す回数
export const HISTORY_LENGTH = 20;

// スピン演出：回転数の範囲（MIN以上MAX未満）と所要時間
export const SPIN_MIN_TURNS = 2;
export const SPIN_MAX_TURNS = 4;
export const SPIN_DURATION_MS = 10_000;

// 重いホイールの動き：最初のこの割合の時間で加速し、残りで減速する
export const SPIN_ACCEL_RATIO = 0.3;
// 動き出しの重さ。大きいほど回し始めの「ぐっ…」が長くなる（2以上）
export const SPIN_ACCEL_POWER = 4;
// 減速の粘り。大きいほど止まる直前の「じわじわ」が長くなる（2以上）
export const SPIN_DECEL_POWER = 5;

// 「視差効果を減らす」設定（prefers-reduced-motion）のときの回転：1周未満・短時間
export const REDUCED_MOTION_MIN_TURNS = 0;
export const REDUCED_MOTION_MAX_TURNS = 1;
export const REDUCED_MOTION_SPIN_DURATION_MS = 1500;

// 停止位置をマスの端から離す割合（0.15ならマス幅の中央70%のどこかで止まる）
export const SPIN_EDGE_MARGIN = 0.15;
