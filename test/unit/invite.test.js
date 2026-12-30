import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE_URL,
  decodeInvite,
  encodeInvite,
  hasSiteInvite,
  inviteFromNamuUrl,
  inviteFromSiteUrl,
  inviteSetup,
  namuInviteUrl,
  siteInviteUrl,
  siteVersionFromNamuUrl,
} from '../../extension/lib/invite.js';
import { DAILY_EPOCH, dailyChallenge } from '../../extension/lib/daily.js';

const record = { start: '짜장면', target: '아이작 뉴턴', challengeId: 1, clicks: 5, durationMs: 133_900, status: 'finished', violated: false };
const raw = (text) => Buffer.from(text).toString('base64url');

test('기록을 링크에 담았다가 그대로 꺼낸다', () => {
  const expected = { start: '짜장면', target: '아이작 뉴턴', challengeId: 1, rival: { clicks: 5, durationMs: 133_000 } };
  assert.deepEqual(inviteFromSiteUrl(siteInviteUrl(record)), expected);
  assert.deepEqual(inviteFromNamuUrl(namuInviteUrl(record)), expected);
  assert.ok(siteInviteUrl(record).startsWith(`${SITE_URL}#c=`));
  assert.match(encodeInvite(record), /^[A-Za-z0-9_-]+$/);
});

test('나무위키 링크에 사이트 버전을 담아도 도전장은 그대로 읽힌다', () => {
  const url = namuInviteUrl(record, '0.3.0');
  assert.deepEqual(inviteFromNamuUrl(url), inviteFromNamuUrl(namuInviteUrl(record)));
  assert.equal(siteVersionFromNamuUrl(url), '0.3.0');
  assert.equal(siteVersionFromNamuUrl(namuInviteUrl(record)), null);
  assert.equal(siteVersionFromNamuUrl(namuInviteUrl(record, '{{VERSION}}')), null);
});

test('문제만 담으면 상대 기록은 없다. 0클릭은 기록으로 친다', () => {
  assert.equal(decodeInvite(encodeInvite({ start: 'C++', target: 'AC/DC' })).rival, null);
  assert.equal(decodeInvite(encodeInvite({ start: 'C++', target: 'AC/DC' })).challengeId, null);
  assert.deepEqual(decodeInvite(encodeInvite({ ...record, clicks: 0, durationMs: 0 })).rival, { clicks: 0, durationMs: 0 });
});

test('규칙 위반이나 포기 기록은 점수를 담지 않는다', () => {
  assert.equal(decodeInvite(encodeInvite({ ...record, violated: true })).rival, null);
  assert.equal(decodeInvite(encodeInvite({ ...record, status: 'abandoned' })).rival, null);
});

test('잘못된 코드는 null', () => {
  for (const code of ['', null, '!!!', 'YQ', raw('짜장면'), raw('짜장면\n짜장면'), raw('분류:음식\n달'), raw(`${'가'.repeat(101)}\n달`), 'A'.repeat(3000)]) {
    assert.equal(decodeInvite(code), null, String(code).slice(0, 20));
  }
  assert.equal(decodeInvite(raw('달\n별\n1\n-3\nabc')).rival, null);
});

test('링크가 아닌 주소', () => {
  assert.equal(inviteFromNamuUrl('https://namu.wiki/w/짜장면#s-1'), null);
  assert.equal(inviteFromNamuUrl(`https://example.com/w/a#speedrun=${encodeInvite(record)}`), null);
  assert.equal(hasSiteInvite(`${SITE_URL}#install`), false);
  assert.equal(hasSiteInvite(`${SITE_URL}#c=깨진링크`), true);
});

test('게임 설정: 목록에 있는 문제면 별칭과 오늘의 문제 번호를 붙인다', () => {
  const list = [{ id: 1, since: DAILY_EPOCH, start: '짜장면', target: '아이작 뉴턴', aliases: ['뉴턴'] }];
  const invite = decodeInvite(encodeInvite(record));
  assert.equal(dailyChallenge(list, '2026-10-31').challenge.id, 1);
  const daily = inviteSetup(invite, list, '2026-10-31');
  assert.equal(daily.mode, 'daily');
  assert.equal(daily.dailyNo, 2);
  assert.deepEqual(daily.aliases, ['뉴턴']);
  // id만 맞고 문서가 다르면 목록의 문제로 치지 않는다
  const fake = inviteSetup({ ...invite, target: '달' }, list, '2026-10-31');
  assert.equal(fake.mode, 'link');
  assert.equal(fake.challengeId, undefined);
});
