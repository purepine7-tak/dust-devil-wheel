import { test } from 'node:test';
import assert from 'node:assert/strict';

import { WHEEL_LAYOUT, HISTORY_LENGTH, ROBOT_MAX } from '../src/config.js';
import { createInitialStats, createInitialState, recordRound, settleRound } from '../src/wheel.js';
import { serializeSave, deserializeSave } from '../src/save.js';
import { createRun } from '../src/run.js';

const indexOf = (m) => WHEEL_LAYOUT.indexOf(m);

// ---- 統計 ----

test('初期統計：すべて0、履歴なし', () => {
  assert.deepEqual(createInitialStats(), {
    rounds: 0,
    totalBet: 0,
    totalPayout: 0,
    hits: { 1: 0, 3: 0, 5: 0, 10: 0, 20: 0 },
    history: [],
  });
});

test('recordRound：ラウンド数・総ベット・総払戻・出現回数・履歴を更新し、元は変えない', () => {
  const before = createInitialStats();
  const s1 = recordRound(before, settleRound({ 5: 100, 1: 50 }, indexOf(5)));
  const s2 = recordRound(s1, settleRound({}, indexOf(20)));
  assert.deepEqual(s2, {
    rounds: 2,
    totalBet: 150,
    totalPayout: 600,
    hits: { 1: 0, 3: 0, 5: 1, 10: 0, 20: 1 },
    history: [5, 20],
  });
  assert.deepEqual(before, createInitialStats());
});

test(`recordRound：履歴は新しい順に末尾へ追加し、直近${HISTORY_LENGTH}回だけ残す`, () => {
  let stats = createInitialStats();
  for (let i = 0; i < HISTORY_LENGTH + 5; i++) {
    stats = recordRound(stats, settleRound({}, i % WHEEL_LAYOUT.length));
  }
  assert.equal(stats.history.length, HISTORY_LENGTH);
  assert.equal(stats.history.at(-1), WHEEL_LAYOUT[(HISTORY_LENGTH + 4) % WHEEL_LAYOUT.length]);
  assert.equal(stats.rounds, HISTORY_LENGTH + 5);
});

// ---- 保存データ ----

const stats = recordRound(createInitialStats(), settleRound({ 3: 10 }, indexOf(3)));
const run = { round: 12, nextScrapRound: 15, status: 'playing', robots: 3 };

test('保存→読み込みで所持・統計・返済の進み具合が戻る', () => {
  const loaded = deserializeSave(serializeSave({ balance: 1230, bets: {} }, stats, run));
  assert.deepEqual(loaded, { state: { balance: 1230, bets: {} }, stats, run });
  for (const status of ['cleared', 'bankrupt', 'overdue']) {
    const ended = { ...createRun(), status };
    assert.deepEqual(deserializeSave(serializeSave({ balance: 0, bets: {} }, stats, ended)).run, ended);
  }
});

test('旧ルールの保存（バージョン2）は、統計だけ引き継いで最初から始める', () => {
  const v3 = JSON.parse(serializeSave({ balance: 500, bets: {} }, stats, run));
  const { robots, ...oldRun } = v3.run;
  const v2 = JSON.stringify({ ...v3, version: 2, run: { ...oldRun, status: 'cleared' } });
  assert.deepEqual(deserializeSave(v2), { state: createInitialState(), stats, run: createRun() });
  // 統計が壊れていれば、バージョン2でも読み込まない
  assert.equal(deserializeSave(JSON.stringify({ ...JSON.parse(v2), stats: undefined })), null);
});

test('ベット中に保存すると、置いたベットは所持に戻した額で保存される', () => {
  const loaded = deserializeSave(serializeSave({ balance: 700, bets: { 1: 200, 20: 100 } }, stats, run));
  assert.deepEqual(loaded.state, { balance: 1000, bets: {} });
});

test('保存データがない・壊れている・不正な値なら null', () => {
  const valid = JSON.parse(serializeSave({ balance: 100, bets: {} }, stats, run));
  const broken = (patch) => JSON.stringify({ ...valid, ...patch });
  const cases = {
    'なし': null,
    '空文字': '',
    'JSONでない': '{oops',
    '配列': '[]',
    'バージョン違い': broken({ version: 999 }),
    '借金返済を入れる前の保存（バージョン1）': broken({ version: 1 }),
    '返済の進み具合なし': broken({ run: undefined }),
    'ラウンドが負': broken({ run: { ...run, round: -1 } }),
    '出稼ぎのラウンドが小数': broken({ run: { ...run, nextScrapRound: 1.5 } }),
    '存在しない状態': broken({ run: { ...run, status: 'won' } }),
    'ロボの台数なし': broken({ run: { ...run, robots: undefined } }),
    'ロボの台数が負': broken({ run: { ...run, robots: -1 } }),
    'ロボの台数が上限超え': broken({ run: { ...run, robots: ROBOT_MAX + 1 } }),
    '所持が負': broken({ balance: -1 }),
    '所持が小数': broken({ balance: 1.5 }),
    '所持が文字列': broken({ balance: '100' }),
    '統計なし': broken({ stats: undefined }),
    'ラウンド数が負': broken({ stats: { ...valid.stats, rounds: -1 } }),
    '出現回数の倍率が欠けている': broken({ stats: { ...valid.stats, hits: { 1: 0 } } }),
    '履歴に存在しない倍率': broken({ stats: { ...valid.stats, history: [2] } }),
    '履歴が長すぎる': broken({ stats: { ...valid.stats, history: new Array(HISTORY_LENGTH + 1).fill(1) } }),
  };
  for (const [name, text] of Object.entries(cases)) {
    assert.equal(deserializeSave(text), null, name);
  }
});
