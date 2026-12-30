// 확장을 실제로 불러와서 "시작 → 링크 3번 → 목표 도착" 흐름을 확인한다.
// namu.wiki 요청은 모두 가짜 페이지로 응답하고, 그 밖의 외부 요청은 막는다.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SITE_URL, inviteFromSiteUrl, namuInviteUrl, siteInviteUrl } from '../../extension/lib/invite.js';
import { dailyNumber, kstDate } from '../../extension/lib/daily.js';
import { fakePageHtml } from './fake-namu.js';

const EXT = fileURLToPath(new URL('../../extension', import.meta.url));

const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));

let context;
let worker;
let extensionId;
const seen = { namu: [], blocked: [] };

before(async () => {
  execFileSync('node', [fileURLToPath(new URL('../../scripts/build-site.mjs', import.meta.url))]);
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', // 확장은 새 headless 모드가 있는 Chromium에서만 불러올 수 있다
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('https://namu.wiki/')) {
      seen.namu.push(url);
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fakePageHtml() });
    }
    if (url.startsWith(SITE_URL)) {
      const file = DIST + (decodeURIComponent(new URL(url).pathname.slice(new URL(SITE_URL).pathname.length)) || 'index.html');
      return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    }
    if (/^(chrome-extension|about|data|blob):/.test(url)) return route.continue();
    seen.blocked.push(url);
    return route.abort();
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
});

after(async () => {
  await context?.close();
});

async function storage(keys) {
  return worker.evaluate((k) => chrome.storage.local.get(k), keys);
}

async function storageSet(items) {
  return worker.evaluate((i) => chrome.storage.local.set(i), items);
}

async function startCustomGame(start, target) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  assert.equal(await popup.locator('#custom-start').isVisible(), false); // 직접 입력은 접혀 있다
  await popup.click('#custom summary');
  await popup.fill('#custom-start', start);
  await popup.fill('#custom-target', target);
  const [game] = await Promise.all([context.waitForEvent('page'), popup.click('#custom-form button[type=submit]')]);
  await game.waitForURL((u) => u.pathname.startsWith('/w/'));
  const hud = game.locator('#namu-speedrun-hud .hud');
  await hud.waitFor();
  return { game, hud };
}

// 찾기 단축키를 누르고, 확장이 기본 동작(브라우저 찾기 창)을 막았는지 돌려준다
async function pressFind(page) {
  await page.evaluate(() => {
    window.__findPrevented = null;
    const listen = (e) => {
      if (e.key.toLowerCase() !== 'f') return; // 먼저 오는 Ctrl/Meta 키는 건너뛴다
      window.__findPrevented = e.defaultPrevented;
      window.removeEventListener('keydown', listen, true);
    };
    window.addEventListener('keydown', listen, true);
  });
  await page.keyboard.press('ControlOrMeta+f');
  return page.evaluate(() => window.__findPrevented);
}

async function waitForGame(predicate) {
  for (let i = 0; i < 50; i++) {
    const { game } = await storage('game');
    if (predicate(game)) return game;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('게임 상태가 기대한 대로 바뀌지 않았어요');
}

test('시작 → 링크 3번(일반 로드, pushState, 리다이렉트) → 목표 도착', async () => {
  const { game: page, hud } = await startCustomGame('짜장면', '아이작 뉴턴');

  await assert.doesNotReject(hud.getByText('아이작 뉴턴').waitFor());
  // 게임 중에는 찾기 단축키가 막힌다
  assert.equal(await pressFind(page), true);
  await hud.locator('.warn').filter({ hasText: '찾기' }).waitFor();
  // 게임 중에는 검색창이 숨겨진다 (selectors.js의 추정 선택자가 가짜 페이지에 맞는 경우)
  assert.equal(await page.locator('form.fake-search').isVisible(), false);

  await page.click('a[href="/w/' + encodeURIComponent('중국') + '"]'); // 일반 로드
  await page.waitForURL('**/w/' + encodeURIComponent('중국'));
  await waitForGame((g) => g.clicks === 1);

  await page.locator('#namu-speedrun-hud .hud').waitFor();
  await page.click('a[data-spa]'); // pushState
  await page.waitForURL('**/w/' + encodeURIComponent('영국'));
  await waitForGame((g) => g.clicks === 2);

  await page.click('a[href="/w/' + encodeURIComponent('뉴턴') + '"]'); // 리다이렉트 문서
  await page.waitForURL((u) => u.searchParams.get('from') === '뉴턴');

  const result = page.locator('#namu-speedrun-hud .result');
  await result.waitFor();
  assert.match(await result.innerText(), /목표 도착!/);
  const share = await result.locator('textarea').inputValue();
  assert.match(share, /^나무위키 스피드런 \(직접 입력\)\n짜장면 → 아이작 뉴턴\n3클릭 · \d+:\d\d\nhttps:/);
  assert.equal(inviteFromSiteUrl(share.split('\n').at(-1)).rival.clicks, 3);

  const { game, records } = await storage(['game', 'records']);
  assert.equal(game.status, 'finished');
  assert.equal(game.clicks, 3);
  assert.deepEqual(game.path.map((p) => p.title), ['짜장면', '중국', '영국', '아이작 뉴턴']);
  assert.equal(records[0].status, 'finished');
  assert.equal(records[0].violated, false);

  // 결과를 닫으면 HUD가 사라지고 검색창이 돌아온다
  await result.getByText('닫기').click();
  await page.locator('#namu-speedrun-hud').waitFor({ state: 'detached' });
  assert.equal(await page.locator('form.fake-search').isVisible(), true);
  assert.equal(await pressFind(page), false);
});

test('이름공간 문서는 규칙 위반, 뒤로 가기도 1클릭, 포기하면 기록에 남는다', async () => {
  const { game: page } = await startCustomGame('짜장면', '아이작 뉴턴');

  await page.click('a[href="/w/' + encodeURIComponent('분류:중국 요리') + '"]');
  await waitForGame((g) => g.violations.length === 1);
  await page.locator('#namu-speedrun-hud .warn').waitFor();

  await page.goBack();
  const game = await waitForGame((g) => g.clicks === 2);
  assert.equal(game.path[2].via, 'history');

  page.once('dialog', (d) => d.accept());
  await page.locator('#namu-speedrun-hud').getByText('포기').click();
  await page.locator('#namu-speedrun-hud').waitFor({ state: 'detached' });

  const { records } = await storage('records');
  assert.equal(records[0].status, 'abandoned');
  assert.equal(records[0].violated, true);
  assert.equal(records[0].clicks, 2);
});

test('랜덤 도전은 문서 모음에서 시작과 목표를 뽑는다', async () => {
  const { docs } = JSON.parse(readFileSync(new URL('../../extension/data/pool.json', import.meta.url)));
  const titles = new Set(docs.map((d) => d.title));
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);

  const route = popup.locator('#random-route');
  await route.filter({ hasText: '→' }).waitFor();
  await popup.click('#random-reroll');
  const [start, target] = (await route.textContent()).split(' → ');
  assert.ok(titles.has(start) && titles.has(target) && start !== target, `${start} → ${target}`);

  const [page] = await Promise.all([context.waitForEvent('page'), popup.click('#random-start')]);
  await page.waitForURL((u) => u.pathname.startsWith('/w/'));
  const game = await waitForGame((g) => g?.status === 'running');
  assert.equal(game.mode, 'random');
  assert.equal(game.challengeId, null);
  assert.equal(game.start, start);
  assert.equal(game.target, target);

  page.once('dialog', (d) => d.accept());
  await page.locator('#namu-speedrun-hud').getByText('포기').click();
});

test('도전장 링크: 사이트 → 나무위키 → 시작 → 승리', async () => {
  const page = await context.newPage();
  await page.goto(siteInviteUrl({ start: '짜장면', target: '아이작 뉴턴', clicks: 9, durationMs: 60_000 }));
  await page.locator('#bib-title').filter({ hasText: '도전장이 왔어요' }).waitFor();
  assert.equal(await page.locator('#score-clicks').textContent(), '9');
  await page.click('#bib-go');

  const dialog = page.locator('#namu-speedrun-hud .result');
  await dialog.filter({ hasText: '도전장이 왔어요' }).waitFor();
  assert.equal((await storage('game')).game?.status === 'running', false); // 시작 전에는 시간이 가지 않는다
  await dialog.getByRole('button', { name: '시작' }).click();
  const started = await waitForGame((g) => g?.status === 'running');
  assert.equal(started.clicks, 0);
  assert.equal(started.violations.length, 0);
  await page.locator('#namu-speedrun-hud .rival').filter({ hasText: '9클릭' }).waitFor();

  await page.click('a[href="/w/' + encodeURIComponent('중국') + '"]');
  await waitForGame((g) => g.clicks === 1);
  await page.click('a[data-spa]');
  await waitForGame((g) => g.clicks === 2);
  await page.click('a[href="/w/' + encodeURIComponent('뉴턴') + '"]');
  await dialog.filter({ hasText: '이겼어요!' }).waitFor();
  await dialog.getByRole('button', { name: '닫기' }).click();
  await page.locator('#namu-speedrun-hud').waitFor({ state: 'detached' });
});

test('도전장을 거절하면 게임 없이 문서만 남는다', async () => {
  const page = await context.newPage();
  await page.goto(siteInviteUrl({ start: '짜장면', target: '아이작 뉴턴' }));
  await page.locator('#bib-title').filter({ hasText: '친구가 보낸 문제' }).waitFor();
  await page.click('#bib-go');
  const hud = page.locator('#namu-speedrun-hud');
  await hud.getByRole('button', { name: '그냥 문서 보기' }).click();
  await hud.waitFor({ state: 'detached' });
  const { game, invite } = await storage(['game', 'invite']);
  assert.equal(game ?? null, null);
  assert.equal(invite, null);
});

test('도전장을 받고 설치 안내로 내려가도 도전장이 남는다', async () => {
  const page = await context.newPage();
  await page.goto(siteInviteUrl({ start: '짜장면', target: '아이작 뉴턴', clicks: 9, durationMs: 60_000 }));
  await page.locator('#bib-title').filter({ hasText: '도전장이 왔어요' }).waitFor();
  await page.click('nav a[href="#install"]');
  assert.match(page.url(), /#c=/);
  await page.reload();
  await page.locator('#install-go').filter({ hasText: '짜장면 → 아이작 뉴턴 도전 받기' }).waitFor();
  assert.equal(await page.locator('#install-go').getAttribute('href'), await page.locator('#bib-go').getAttribute('href'));
});

test('사이트가 더 새 버전이면 시작 창과 팝업에서 알려 준다', async () => {
  const page = await context.newPage();
  const installed = await worker.evaluate(() => chrome.runtime.getManifest().version);
  const url = namuInviteUrl({ start: '짜장면', target: '아이작 뉴턴' }, installed);
  const hud = page.locator('#namu-speedrun-hud');
  await page.goto(url);
  await hud.getByRole('button', { name: '그냥 문서 보기' }).waitFor();
  assert.equal(await hud.getByText('새 버전').count(), 0);
  await hud.getByRole('button', { name: '그냥 문서 보기' }).click();
  await hud.waitFor({ state: 'detached' });

  await page.goto('about:blank');
  await page.goto(url.replace(/v=.*$/, 'v=99.0.0'));
  await hud.getByText('새 버전(99.0.0)이 나왔어요.').waitFor();
  await hud.getByRole('button', { name: '그냥 문서 보기' }).click();
  await hud.waitFor({ state: 'detached' });

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup.locator('#update').filter({ hasText: '99.0.0' }).waitFor();
  await storageSet({ siteVersion: installed });
});

test('오늘의 문제를 이틀째 완주하면 연속 기록이 나온다', async () => {
  const today = dailyNumber(kstDate(Date.now()));
  await storageSet({ streak: { lastNo: today - 1, streak: 1, longest: 1 } });
  const page = await context.newPage();
  await page.goto('https://namu.wiki/w/' + encodeURIComponent('영국'));
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  await storageSet({
    game: {
      id: 'daily-test', mode: 'daily', challengeId: 1, dailyNo: today, start: '영국', target: '아이작 뉴턴', aliases: [],
      exactSpacing: false, rival: null, tabId, status: 'running', createdAt: Date.now(), startedAt: Date.now(), finishedAt: null,
      clicks: 0, currentTitle: '영국', path: [{ title: '영국', via: 'start', at: 0, violations: [] }], violations: [],
    },
  });
  await page.locator('#namu-speedrun-hud .hud').waitFor();
  await page.click('a[href="/w/' + encodeURIComponent('뉴턴') + '"]');
  const result = page.locator('#namu-speedrun-hud .result');
  await result.filter({ hasText: '오늘의 문제 2일 연속 완주!' }).waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/result.png` });

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup.locator('#daily-streak').filter({ hasText: '오늘 완주, 2일 연속!' }).waitFor();
  if (process.env.SHOTS) await popup.screenshot({ path: `${process.env.SHOTS}/popup.png` });
  await result.getByRole('button', { name: '닫기' }).click();
});

test('사이트: 오늘의 문제, 랜덤, 깨진 링크', async () => {
  const page = await context.newPage();
  await page.goto(SITE_URL);
  await page.locator('#bib-number').filter({ hasText: /^\d+$/ }).waitFor();
  const before = await page.locator('#bib-start').textContent();
  await page.click('#bib-random');
  await page.locator('#bib-title').filter({ hasText: '랜덤 문제' }).waitFor();
  assert.notEqual(before, '');
  await page.goto(`${SITE_URL}?x#c=broken`);
  await page.locator('#bib-note').filter({ hasText: '잘려서' }).waitFor();
  assert.ok(existsSync(DIST + 'namuwiki-speedrun.zip'));
});

test('외부로 나간 요청이 없다', () => {
  assert.deepEqual(seen.blocked, []);
  assert.ok(seen.namu.length > 0);
});
