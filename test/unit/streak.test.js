import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streakFromRecords, streakToday, updateStreak } from '../../extension/lib/streak.js';

const daily = (dailyNo, extra = {}) => ({ mode: 'daily', dailyNo, status: 'finished', violated: false, ...extra });
const run = (...records) => records.reduce(updateStreak, null);

test('날마다 완주하면 이어지고 하루 빠지면 1부터 다시 센다', () => {
  assert.deepEqual(run(daily(5), daily(6), daily(7)), { lastNo: 7, streak: 3, longest: 3 });
  assert.deepEqual(run(daily(5), daily(6), daily(8)), { lastNo: 8, streak: 1, longest: 2 });
});

test('같은 문제를 다시 풀거나 지난 문제를 늦게 끝내도 바뀌지 않는다', () => {
  assert.deepEqual(run(daily(5), daily(6), daily(6), daily(5)), { lastNo: 6, streak: 2, longest: 2 });
});

test('규칙 위반, 포기, 랜덤 기록은 세지 않는다', () => {
  assert.equal(run(daily(5, { violated: true }), daily(5, { status: 'abandoned' }), daily(5, { mode: 'random', dailyNo: null })), null);
});

test('예전 기록(최신순)에서 연속 기록을 만든다', () => {
  assert.deepEqual(streakFromRecords([daily(9), daily(8), daily(8), daily(3)]), { lastNo: 9, streak: 2, longest: 2 });
  assert.equal(streakFromRecords([]), null);
});

test('어제까지 이었으면 살아 있고, 이틀 지나면 끊긴다', () => {
  const state = run(daily(5), daily(6));
  assert.deepEqual(streakToday(state, 6), { days: 2, doneToday: true, longest: 2 });
  assert.deepEqual(streakToday(state, 7), { days: 2, doneToday: false, longest: 2 });
  assert.deepEqual(streakToday(state, 8), { days: 0, doneToday: false, longest: 2 });
  assert.deepEqual(streakToday(null, 8), { days: 0, doneToday: false, longest: 0 });
});
