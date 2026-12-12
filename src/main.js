// ラウンド進行とUI：ベット → スピン → 精算 を繰り返す（時間は config.js）

import {
  MULTIPLIERS,
  SEGMENT_COUNTS,
  WHEEL_LAYOUT,
  MAX_TOTAL_BET,
  CHIP_AMOUNTS,
  DEBT_AMOUNT,
  DEADLINE_ROUNDS,
  ROBOT_MAX,
  BET_PHASE_MS,
  RESULT_PHASE_MS,
  SPIN_DURATION_MS,
  SPIN_MIN_TURNS,
  SPIN_MAX_TURNS,
  REDUCED_MOTION_MIN_TURNS,
  REDUCED_MOTION_MAX_TURNS,
  REDUCED_MOTION_SPIN_DURATION_MS,
} from './config.js';
import {
  SEGMENT_ANGLE,
  drawSegment,
  settleRound,
  computeSpinTarget,
  createInitialState,
  totalBet,
  placeBet,
  clearBets,
  createInitialStats,
  recordRound,
} from './wheel.js';
import { SEGMENT_COLORS, setupCanvas, drawWheel, animateSpin } from './render.js';
import { loadGame, saveGame } from './save.js';
import {
  createRun,
  roundsLeft,
  canScrap,
  useScrapRun,
  addChips,
  checkRunEnd,
  finishRound,
  robotPrice,
  robotSellPrice,
  robotIncome,
  canBuyRobot,
  buyRobot,
  sellRobot,
} from './run.js';
import { scrapChips } from './scrap.js';
import { playScrapRun } from './scrap-game.js';

const TICK_MS = 200; // 画面表示（カウントダウン等）の更新間隔
const ALL_IN = 'all'; // 「全額」チップの識別子

const $ = (id) => document.getElementById(id);
const el = {
  canvas: $('wheel'),
  balance: $('balance'),
  total: $('total'),
  phase: $('phase'),
  message: $('message'),
  bets: $('bets'),
  chips: $('chips'),
  clear: $('clear'),
  debt: $('debt'),
  scrapOpen: $('scrap-open'),
  robots: $('robots'),
  robotBuy: $('robot-buy'),
  robotSell: $('robot-sell'),
  scrapDialog: $('scrap'),
  scrapField: $('scrap-field'),
  scrapTime: $('scrap-time'),
  scrapCount: $('scrap-count'),
  scrapResult: $('scrap-result'),
  scrapClose: $('scrap-close'),
  endDialog: $('end'),
  endTitle: $('end-title'),
  endDetail: $('end-detail'),
  restart: $('restart'),
  history: $('history'),
  statRounds: $('stat-rounds'),
  statBet: $('stat-bet'),
  statPayout: $('stat-payout'),
  statRtp: $('stat-rtp'),
  statHits: $('stat-hits'),
  saveNotice: $('save-notice'),
};

// ---- 状態（保存データがあればそこから再開） ----
const saved = loadGame();
let state = saved?.state ?? createInitialState();
let stats = saved?.stats ?? createInitialStats();
let run = saved?.run ?? createRun(); // 借金返済の進み具合
let phase = 'betting'; // 'betting' | 'spinning' | 'result'
let phaseEndsAt = 0; // ベット・結果フェーズの終了時刻（Date.now 基準）
let isScrapping = false; // 出稼ぎ中はベットのカウントダウンを止める
let selectedChip = CHIP_AMOUNTS[0];
let rotation = -SEGMENT_ANGLE / 2; // 今表示している回転角。初期表示はマス0の中央がポインター位置
let { ctx, size } = setupCanvas(el.canvas);

// ---- 画面の組み立て（ボタンは一度だけ作り、以後は表示を更新する） ----

const betButtons = new Map();
for (const m of MULTIPLIERS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'bet';
  button.style.setProperty('--seg-color', SEGMENT_COLORS[m]);
  const chance = (SEGMENT_COUNTS[m] * 100) / WHEEL_LAYOUT.length;
  const name = document.createElement('span');
  name.className = 'bet-name';
  name.textContent = `${m}x`;
  const info = document.createElement('span');
  info.className = 'bet-info';
  info.textContent = `当選 ${chance}% ・ 払戻 ${m + 1}倍`;
  const amount = document.createElement('span');
  amount.className = 'bet-amount';
  button.append(name, info, amount);
  button.addEventListener('click', () => onBet(m));
  el.bets.append(button);
  betButtons.set(m, { button, amount });
}

const chipButtons = new Map();
for (const chip of [...CHIP_AMOUNTS, ALL_IN]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip';
  button.textContent = chip === ALL_IN ? '全額' : String(chip);
  button.addEventListener('click', () => {
    selectedChip = chip;
    updateView();
  });
  el.chips.append(button);
  chipButtons.set(chip, button);
}

// 統計表の行（倍率ごと）。セルは renderStats で更新する
const hitCells = new Map();
for (const m of MULTIPLIERS) {
  const row = document.createElement('tr');
  const name = document.createElement('th');
  name.scope = 'row';
  name.textContent = `${m}x`;
  name.style.setProperty('--seg-color', SEGMENT_COLORS[m]);
  const count = document.createElement('td');
  const actual = document.createElement('td');
  const theory = document.createElement('td');
  theory.textContent = `${(SEGMENT_COUNTS[m] * 100) / WHEEL_LAYOUT.length}%`;
  row.append(name, count, actual, theory);
  el.statHits.append(row);
  hitCells.set(m, { count, actual });
}

el.clear.addEventListener('click', () => {
  if (phase !== 'betting') return;
  state = clearBets(state);
  updateView();
});

// 回転角 r でホイールを描き、表示中の角度として覚えておく（リサイズ時の描き直しに使う）
function showWheel(r) {
  rotation = r;
  drawWheel(ctx, size, r);
}

window.addEventListener('resize', () => {
  ({ ctx, size } = setupCanvas(el.canvas));
  drawWheel(ctx, size, rotation);
});

// ---- 操作 ----

// 廃材ロボの組み立て・売却。ベット受付中（出稼ぎ中を除く）だけ。台数は保存しておく
function onRobot(action) {
  if (phase !== 'betting' || isScrapping) return;
  ({ state, run } = action(state, run));
  persist(state, stats, run);
  updateView();
}

el.robotBuy.addEventListener('click', () => {
  if (canBuyRobot(state, run)) onRobot(buyRobot);
});
el.robotSell.addEventListener('click', () => {
  if (run.robots > 0) onRobot(sellRobot);
});

function onBet(multiplier) {
  if (phase !== 'betting') return;
  const amount = selectedChip === ALL_IN ? state.balance : selectedChip;
  if (amount < 1) return;
  state = placeBet(state, multiplier, amount);
  updateView();
}

// ---- 表示 ----

function secondsLeft(until) {
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

function updateView() {
  const isBetting = phase === 'betting';
  el.balance.textContent = state.balance.toLocaleString();
  el.total.textContent = `${totalBet(state.bets).toLocaleString()} / ${MAX_TOTAL_BET.toLocaleString()}`;
  el.phase.textContent = {
    betting: isScrapping ? '出稼ぎ中' : `ベット受付中 あと${secondsLeft(phaseEndsAt)}秒`,
    spinning: 'スピン中',
    result: '結果',
  }[phase];

  for (const [m, { button, amount }] of betButtons) {
    const bet = state.bets[m] ?? 0;
    // 狭い画面でも1行に収まるよう数字だけを出す（折り返すとベット欄の高さが変わって画面がずれる）
    amount.textContent = bet > 0 ? bet.toLocaleString() : '';
    button.disabled = !isBetting;
  }
  for (const [chip, button] of chipButtons) {
    button.setAttribute('aria-pressed', String(chip === selectedChip));
  }
  el.clear.disabled = !isBetting || totalBet(state.bets) === 0;
  el.debt.textContent = `借金 ${DEBT_AMOUNT.toLocaleString()} ・ 期限まで あと${roundsLeft(run)}ラウンド`;
  el.scrapOpen.disabled = !isBetting || isScrapping || !canScrap(run);
  el.scrapOpen.textContent = canScrap(run)
    ? '出稼ぎに行く'
    : `出稼ぎ：あと${run.nextScrapRound - run.round}ラウンド`;

  const canUseRobots = isBetting && !isScrapping && run.status === 'playing';
  el.robots.textContent = `廃材ロボ ${run.robots}/${ROBOT_MAX}台 ・ 毎ラウンド +${robotIncome(run).toLocaleString()}`;
  el.robotBuy.disabled = !canUseRobots || !canBuyRobot(state, run);
  el.robotBuy.textContent =
    run.robots < ROBOT_MAX ? `組み立てる −${robotPrice(run.robots).toLocaleString()}` : '組み立て上限';
  el.robotSell.disabled = !canUseRobots || run.robots === 0;
  el.robotSell.textContent = `ばらして売る +${robotSellPrice(run.robots).toLocaleString()}`;
}

// 出目履歴と統計パネル（ラウンド終了時と起動時だけ描き直す）
function renderStats() {
  el.history.replaceChildren(
    ...stats.history.map((m) => {
      const dot = document.createElement('li');
      dot.className = 'dot';
      dot.style.setProperty('--seg-color', SEGMENT_COLORS[m]);
      dot.textContent = String(m);
      dot.title = `${m}x`;
      return dot;
    }),
  );

  el.statRounds.textContent = stats.rounds.toLocaleString();
  el.statBet.textContent = stats.totalBet.toLocaleString();
  el.statPayout.textContent = stats.totalPayout.toLocaleString();
  el.statRtp.textContent =
    stats.totalBet === 0 ? '—' : `${((stats.totalPayout / stats.totalBet) * 100).toFixed(1)}%`;
  for (const [m, { count, actual }] of hitCells) {
    count.textContent = stats.hits[m].toLocaleString();
    actual.textContent = stats.rounds === 0 ? '—' : `${((stats.hits[m] / stats.rounds) * 100).toFixed(1)}%`;
  }
}

// 保存。失敗しても遊べるが、そのことは画面に出しておく
function persist(nextState, nextStats, nextRun) {
  if (!saveGame(nextState, nextStats, nextRun)) {
    el.saveNotice.textContent = 'この環境では保存できません（遊ぶことはできます）';
  }
}

// ---- 出稼ぎ（スクラップ拾い） ----

// ダイアログは Esc で閉じられないようにする（出稼ぎ途中・結果画面を飛ばせないように）。
// ブラウザによっては Esc を続けて押すと cancel を止めても閉じるので、閉じられたら開き直す。
// こちらから閉じるときは closeDialog を使う
const lockedDialogs = new Set();
for (const dialog of [el.scrapDialog, el.endDialog]) {
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  dialog.addEventListener('close', () => {
    if (lockedDialogs.has(dialog)) dialog.showModal();
  });
}

function openDialog(dialog) {
  lockedDialogs.add(dialog);
  dialog.showModal();
}

function closeDialog(dialog) {
  lockedDialogs.delete(dialog);
  dialog.close();
}

const nextClick = (button) => new Promise((resolve) => button.addEventListener('click', resolve, { once: true }));

function showScrapHud(scrapRun) {
  el.scrapTime.textContent = `${Math.ceil(scrapRun.timeLeftMs / 1000)}秒`;
  el.scrapCount.textContent = `${scrapRun.collected}個`;
}

// ベット受付中だけ行ける。その間はカウントダウンを止め、戻ったら残り時間から再開する
async function goScrapping() {
  // ベット時間を過ぎた直後（待機ループが次に見るまでの間）も受け付けない
  if (phase !== 'betting' || isScrapping || !canScrap(run) || Date.now() >= phaseEndsAt) return;
  isScrapping = true;
  const pausedMs = Math.max(0, phaseEndsAt - Date.now());
  // 行った回数は先に保存する（途中で閉じて稼ぎ直すことはできない）
  run = useScrapRun(run);
  persist(state, stats, run);
  updateView();

  el.scrapResult.textContent = '';
  el.scrapClose.hidden = true;
  openDialog(el.scrapDialog);
  try {
    const finished = await playScrapRun(el.scrapField, showScrapHud);
    const chips = scrapChips(finished);
    ({ state, run } = checkRunEnd(addChips(state, chips), run));
    persist(state, stats, run);
    const reason = finished.hitStorm ? '砂嵐に巻き込まれた！' : '日が暮れた。';
    el.scrapResult.textContent = `${reason} スクラップ ${finished.collected}個 → +${chips.toLocaleString()} チップ`;
    el.scrapClose.hidden = false;
    el.scrapClose.focus();
    await nextClick(el.scrapClose);
  } finally {
    closeDialog(el.scrapDialog);
    phaseEndsAt = Date.now() + pausedMs;
    isScrapping = false;
    updateView();
  }
}

el.scrapOpen.addEventListener('click', () => {
  goScrapping().catch((error) => {
    el.message.textContent = `出稼ぎでエラーが発生しました：${error.message}`;
  });
});

// ---- クリア・ゲームオーバー ----

function endText() {
  const balance = state.balance.toLocaleString();
  const debt = DEBT_AMOUNT.toLocaleString();
  switch (run.status) {
    case 'cleared':
      return ['返済完了！', `${run.round}ラウンドで借金 ${debt} を返し切った。手元に残ったチップ：${balance}`];
    case 'bankrupt':
      return ['破産', `${run.round}ラウンド目でチップが尽きた。借金 ${debt} は返せなかった。`];
    default:
      return ['期限切れ', `${DEADLINE_ROUNDS}ラウンドで返し切れなかった。所持 ${balance} ／ 借金 ${debt}`];
  }
}

// 結果を見せ、「最初からやり直す」で所持・借金・ラウンドを初期状態に戻す（統計は引き継ぐ）
async function showEnd() {
  const [title, detail] = endText();
  el.endTitle.textContent = title;
  el.endDetail.textContent = detail;
  openDialog(el.endDialog);
  await nextClick(el.restart);
  closeDialog(el.endDialog);
  state = createInitialState();
  run = createRun();
  persist(state, stats, run);
}

// ---- ラウンド進行 ----

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 「視差効果を減らす」設定。遊んでいる途中でも切り替えられるので、スピンのたびに確認する
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

function spinSettings() {
  if (reducedMotionQuery.matches) {
    return {
      turns: { min: REDUCED_MOTION_MIN_TURNS, max: REDUCED_MOTION_MAX_TURNS },
      durationMs: REDUCED_MOTION_SPIN_DURATION_MS,
    };
  }
  return { turns: { min: SPIN_MIN_TURNS, max: SPIN_MAX_TURNS }, durationMs: SPIN_DURATION_MS };
}

function betMessage(result) {
  const head = `${result.multiplier}x`;
  if (result.totalBet === 0) return `${head}（ベットなし）`;
  if (result.payout === 0) return `${head}：外れ −${result.totalBet.toLocaleString()}`;
  return `${head}：当たり！ 払戻 ${result.payout.toLocaleString()}（収支 +${(result.payout - result.totalBet).toLocaleString()}）`;
}

function resultMessage(result, income) {
  const bet = betMessage(result);
  return income > 0 ? `${bet} ・ ロボの稼ぎ +${income.toLocaleString()}` : bet;
}

async function playRound() {
  // ベット
  phase = 'betting';
  phaseEndsAt = Date.now() + BET_PHASE_MS;
  el.message.textContent = 'チップを選んで倍率に賭けてください';
  updateView();
  // 出稼ぎ中は phaseEndsAt が戻ったときに延びるので、時刻を見ながら待つ
  while (isScrapping || Date.now() < phaseEndsAt) {
    await wait(TICK_MS);
  }
  if (run.status !== 'playing') return; // 出稼ぎの稼ぎで返済できた

  // スピン：結果を先に決めて精算額も確定させ、そのマスで止まるように回す
  phase = 'spinning';
  el.message.textContent = '';
  updateView();
  const segmentIndex = drawSegment();
  const result = settleRound(state.bets, segmentIndex);
  const { turns, durationMs } = spinSettings();
  const target = computeSpinTarget(segmentIndex, rotation, undefined, turns);
  // 精算後の状態（返済・破産・期限切れの判定まで）を回す前に保存する（回転中のリロードで結果を取り消せないように）。
  // 画面への反映は止まってから
  const income = robotIncome(run); // 結果の表示用（足すのは finishRound）
  const ended = finishRound(state, run, result);
  const nextStats = recordRound(stats, result);
  persist(ended.state, nextStats, ended.run);
  // ponytail: タブが裏にあると rAF が止まり、回転と進行もそこで一時停止する（一人用なので許容）
  await animateSpin(showWheel, rotation, target, durationMs);

  // 精算
  state = ended.state;
  run = ended.run;
  stats = nextStats;
  renderStats();
  phase = 'result';
  phaseEndsAt = Date.now() + RESULT_PHASE_MS;
  el.message.textContent = resultMessage(result, income);
  updateView();
  await wait(RESULT_PHASE_MS);
}

async function main() {
  drawWheel(ctx, size, rotation);
  renderStats();
  setInterval(updateView, TICK_MS);
  try {
    for (;;) {
      if (run.status !== 'playing') {
        await showEnd();
        continue;
      }
      await playRound();
    }
  } catch (error) {
    el.message.textContent = `エラーが発生したため停止しました：${error.message}`;
  }
}

main();
