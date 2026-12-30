// 오늘의 문제 선택.
//
// 지난 날짜의 문제가 바뀌지 않는 이유:
//   어떤 날짜 D의 후보는 since <= D 인 문제들뿐이다. 새 문제는 항상 추가한 날보다 뒤의 since를 달기 때문에
//   이미 지난 날짜의 후보 목록은 늘어나지 않는다. 후보 안에서는 id 순으로 정렬한 뒤 날짜 해시로 하나를 고른다.
//   그래서 기존 문제의 id·since를 바꾸거나 지우면 안 된다 (CLAUDE.md 참고).
//
// NO_REPEAT_FROM부터는 최근에 나온 문제를 후보에서 뺀다. 첫날부터 하루씩 순서대로 골라 보므로
// 어떤 날짜의 결과는 그 날짜까지의 후보에만 달려 있고, 위의 규칙은 그대로 지켜진다.
// 그 전 날짜는 이미 공개된 문제라 예전 방식을 그대로 쓴다. NO_REPEAT_FROM과 RECENT_SHARE는 바꾸지 않는다.
//
// 날짜는 한국 시간(KST, UTC+9) 기준이다.

export const DAILY_EPOCH = '2026-10-30'; // #1이 되는 날
export const NO_REPEAT_FROM = '2027-01-10';
const RECENT_SHARE = 0.75; // 후보의 이만큼이 지나갈 때까지 같은 문제를 다시 내지 않는다
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function kstDate(now) {
  return new Date(now + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function dayIndex(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function dailyNumber(dateStr) {
  return dayIndex(dateStr) - dayIndex(DAILY_EPOCH) + 1;
}

// FNV-1a 32비트. 날짜 문자열을 고르게 섞는 용도라 암호학적 성질은 필요 없다.
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function dateAt(index) {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

export function poolFor(challenges, dateStr) {
  return challenges.filter((c) => c.since <= dateStr).sort((a, b) => a.id - b.id);
}

function pickByHash(pool, date) {
  return pool.length ? pool[hash32(`namu-speedrun:${date}`) % pool.length] : null;
}

function pickAny(challenges, date) {
  return pickByHash(poolFor(challenges, date), date);
}

// 첫날부터 date까지 차례로 고르면서 최근에 나온 문제를 뺀다.
function pickFresh(challenges, date) {
  const lastSeen = new Map(); // id → 마지막으로 나온 날
  const end = dayIndex(date);
  let picked = null;
  for (let day = dayIndex(DAILY_EPOCH); day <= end; day++) {
    const d = dateAt(day);
    const pool = poolFor(challenges, d);
    const gap = Math.floor(pool.length * RECENT_SHARE);
    const fresh = pool.filter((c) => !lastSeen.has(c.id) || day - lastSeen.get(c.id) > gap);
    picked = pickByHash(d < NO_REPEAT_FROM ? pool : fresh, d);
    if (picked) lastSeen.set(picked.id, day);
  }
  return picked;
}

// 반환: { challenge, number, date } 또는 후보가 없으면 null
export function dailyChallenge(challenges, dateStr) {
  const date = dateStr < DAILY_EPOCH ? DAILY_EPOCH : dateStr;
  const challenge = date < NO_REPEAT_FROM ? pickAny(challenges, date) : pickFresh(challenges, date);
  if (!challenge) return null;
  return { challenge, number: dailyNumber(date), date };
}
