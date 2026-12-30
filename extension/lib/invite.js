// 도전장 링크. 문제(시작·목표)와 보낸 사람 기록을 주소의 # 뒤에 담는다.
//
// 흐름: 결과 공유 → https://withwhom.github.io/namuwiki-speedrun/#c=<코드>   (사이트가 문제와 기록을 보여준다)
//       사이트에서 시작 → https://namu.wiki/w/<시작 문서>#speedrun=<코드>     (확장이 코드를 읽고 도전장을 띄운다)
//
// # 뒤는 서버로 전송되지 않으므로 사이트에도 나무위키에도 코드가 남지 않는다.
// 코드는 누구나 만들 수 있으니 decodeInvite가 형식을 검사한다. 화면에는 textContent로만 넣는다.
//
// 가정 목록. 맥북에서 실제로 확인한 것은 '확인됨'으로 표시한다:
// [I1] 나무위키가 처음 열릴 때 webNavigation.onCommitted의 url에 # 뒤가 그대로 들어온다.
//      페이지 스크립트가 나중에 #를 지워도 상관없다.
//      확인됨 2026-12-25: 일반 문서(짜장면)와 리다이렉트 문서(BTS) 모두 시작 창이 뜬다.

import { dailyChallenge } from './daily.js';
import { namespaceOf } from './rules.js';
import { docUrl, normalizeTitle, parseNamuUrl, sameTitle } from './title.js';
import { parseVersion } from './version.js';

export const SITE_URL = 'https://withwhom.github.io/namuwiki-speedrun/';
export const SITE_PARAM = 'c';
export const NAMU_PARAM = 'speedrun';
export const VERSION_PARAM = 'v'; // 링크를 만든 사이트의 버전 (version.js)

const MAX_TITLE = 100;
const MAX_CODE = 2000;
const MAX_CLICKS = 9999;
const MAX_SECONDS = 99 * 3600;

function toBase64Url(text) {
  const bin = Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join('');
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code) {
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function validTitle(title) {
  return !!title && title.length <= MAX_TITLE && !namespaceOf(title);
}

function toInt(text, max) {
  if (!/^\d{1,9}$/.test(text ?? '')) return null;
  const n = Number(text);
  return n <= max ? n : null;
}

// 기록이나 문제로 코드를 만든다. 규칙 위반·포기 기록은 문제만 담고 점수는 뺀다.
export function encodeInvite({ start, target, challengeId = null, clicks = null, durationMs = null, status, violated }) {
  const scored = clicks != null && durationMs != null && !violated && (status === undefined || status === 'finished');
  const fields = [
    normalizeTitle(start),
    normalizeTitle(target),
    challengeId ?? '',
    scored ? clicks : '',
    scored ? Math.floor(durationMs / 1000) : '',
  ];
  return toBase64Url(fields.join('\n').trimEnd());
}

// 반환: { start, target, challengeId, rival: { clicks, durationMs } | null } 또는 잘못된 코드면 null
export function decodeInvite(code) {
  if (!code || code.length > MAX_CODE) return null;
  let fields;
  try {
    fields = fromBase64Url(code).split('\n');
  } catch {
    return null;
  }
  const start = normalizeTitle(fields[0]);
  const target = normalizeTitle(fields[1]);
  if (!validTitle(start) || !validTitle(target) || sameTitle(start, target)) return null;
  const clicks = toInt(fields[3], MAX_CLICKS);
  const seconds = toInt(fields[4], MAX_SECONDS);
  return {
    start,
    target,
    challengeId: toInt(fields[2], 1e6),
    rival: clicks != null && seconds != null ? { clicks, durationMs: seconds * 1000 } : null,
  };
}

function hashParam(url, name) {
  try {
    return new URLSearchParams(new URL(url).hash.slice(1)).get(name);
  } catch {
    return null;
  }
}

export function siteInviteUrl(problem) {
  return `${SITE_URL}#${SITE_PARAM}=${encodeInvite(problem)}`;
}

export function namuInviteUrl(problem, siteVersion = null) {
  const version = parseVersion(siteVersion) ? `&${VERSION_PARAM}=${siteVersion}` : '';
  return `${docUrl(problem.start)}#${NAMU_PARAM}=${encodeInvite(problem)}${version}`;
}

export function siteVersionFromNamuUrl(url) {
  return parseVersion(hashParam(url, VERSION_PARAM));
}

export function hasSiteInvite(url) {
  return hashParam(url, SITE_PARAM) != null;
}

export function inviteFromSiteUrl(url) {
  return decodeInvite(hashParam(url, SITE_PARAM));
}

export function inviteFromNamuUrl(url) {
  if (parseNamuUrl(url).kind !== 'doc') return null;
  return decodeInvite(hashParam(url, NAMU_PARAM));
}

// 도전장으로 시작할 게임 설정. 문제 목록에 있는 문제면 별칭을 붙이고, 오늘의 문제면 번호까지 붙인다.
export function inviteSetup({ start, target, challengeId, rival }, challenges, today) {
  const setup = { mode: 'link', start, target, rival };
  const known = challenges.find((c) => c.id === challengeId);
  if (!known || !sameTitle(known.start, start) || !sameTitle(known.target, target)) return setup;
  Object.assign(setup, { challengeId, aliases: known.aliases ?? [], exactSpacing: known.exactSpacing ?? false });
  const daily = dailyChallenge(challenges, today);
  if (daily?.challenge.id === challengeId) Object.assign(setup, { mode: 'daily', dailyNo: daily.number });
  return setup;
}
