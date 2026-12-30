// 오늘의 문제 연속 기록. 규칙을 지켜 완주한 것만 센다.
// 상태: { lastNo, streak, longest }  lastNo는 마지막으로 완주한 문제 번호

import { isValidForBest } from './score.js';

function counts(record) {
  return record.mode === 'daily' && record.dailyNo != null && isValidForBest(record);
}

// 같은 문제를 다시 풀거나 지난 번호를 뒤늦게 끝내면 그대로 둔다.
export function updateStreak(state, record) {
  if (!counts(record) || (state && record.dailyNo <= state.lastNo)) return state;
  const streak = state?.lastNo === record.dailyNo - 1 ? state.streak + 1 : 1;
  return { lastNo: record.dailyNo, streak, longest: Math.max(streak, state?.longest ?? 0) };
}

// 연속 기록이 생기기 전 버전의 기록(최신순)으로 상태를 만든다.
export function streakFromRecords(records) {
  return records
    .filter(counts)
    .sort((a, b) => a.dailyNo - b.dailyNo)
    .reduce(updateStreak, null);
}

// 오늘 기준으로 보여줄 값. 어제나 오늘 완주하지 않았으면 연속은 끊긴 것이다.
export function streakToday(state, todayNo) {
  const alive = !!state && state.lastNo >= todayNo - 1;
  return { days: alive ? state.streak : 0, doneToday: !!state && state.lastNo >= todayNo, longest: state?.longest ?? 0 };
}
