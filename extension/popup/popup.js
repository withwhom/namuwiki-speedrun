import { dailyChallenge, kstDate } from '../lib/daily.js';
import { SITE_URL } from '../lib/invite.js';
import { pickPair } from '../lib/pool.js';
import { buildShareText, challengeKey, formatDuration, matchResult, shareHeading } from '../lib/score.js';
import { namespaceOf } from '../lib/rules.js';
import { streakFromRecords, streakToday } from '../lib/streak.js';
import { normalizeTitle, sameTitle } from '../lib/title.js';
import { isNewer } from '../lib/version.js';

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) if (child) node.append(child);
  return node;
}

async function loadData(file) {
  const res = await fetch(chrome.runtime.getURL(`data/${file}`));
  return res.json();
}

async function startGame(setup, current) {
  if (current && (current.status === 'pending' || current.status === 'running')) {
    if (!window.confirm('진행 중인 게임이 있어요. 포기하고 새로 시작할까요?')) return;
  }
  const res = await chrome.runtime.sendMessage({ type: 'game:start', setup });
  if (res?.ok) window.close();
  else window.alert(res?.error ?? '게임을 시작하지 못했어요.');
}

function challengeSetup(mode, challenge, dailyNo = null) {
  return {
    mode,
    challengeId: challenge.id,
    dailyNo,
    start: challenge.start,
    target: challenge.target,
    aliases: challenge.aliases ?? [],
    exactSpacing: challenge.exactSpacing ?? false,
  };
}

function recordLine(record, { showCopy }) {
  const badges = [];
  if (record.mode === 'daily') badges.push(el('span', { class: 'badge', text: `#${record.dailyNo}` }));
  if (record.mode === 'random') badges.push(el('span', { class: 'badge', text: '랜덤' }));
  if (record.mode === 'link') badges.push(el('span', { class: 'badge', text: record.rival ? '도전장' : '링크' }));
  if (record.mode === 'custom') badges.push(el('span', { class: 'badge', text: '직접' }));
  if (record.status === 'abandoned') badges.push(el('span', { class: 'badge', text: '포기' }));
  const match = matchResult(record);
  if (match) badges.push(el('span', { class: `badge ${match}`, text: { win: '승리', lose: '패배', tie: '무승부' }[match] }));
  if (record.violated) badges.push(el('span', { class: 'badge bad', text: '규칙 위반' }));
  const date = new Date(record.endedAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
  const sub = `${record.clicks}클릭, ${formatDuration(record.durationMs)} (${date})`;
  const copy =
    showCopy && record.status === 'finished'
      ? el('button', {
          class: 'btn small',
          text: '도전장 복사',
          title: `${shareHeading(record)} 도전장 복사`,
          onclick: async (e) => {
            await navigator.clipboard.writeText(buildShareText(record));
            e.target.textContent = '복사됨';
          },
        })
      : null;
  return el('li', {}, [
    el('span', { class: 'title' }, [`${record.start} → ${record.target}`, ...badges]),
    el('span', { class: 'sub', text: sub }),
    copy,
  ]);
}

function showRoute(node, start, target) {
  node.replaceChildren(`${start} → `, el('span', { class: 'goal', text: target }));
}

function renderList(list, records, opts) {
  list.replaceChildren();
  if (!records.length) {
    list.append(el('li', { class: 'empty', text: '아직 기록이 없어요.' }));
    return;
  }
  for (const r of records) list.append(recordLine(r, opts));
}

async function main() {
  const [{ challenges }, { docs }, stored] = await Promise.all([
    loadData('challenges.json'),
    loadData('pool.json'),
    chrome.storage.local.get(['game', 'records', 'best', 'streak', 'siteVersion']),
  ]);
  const { game = null, records = [], best = {}, streak = streakFromRecords(records), siteVersion = null } = stored;
  const today = kstDate(Date.now());

  if (isNewer(siteVersion, chrome.runtime.getManifest().version)) {
    $('update-version').textContent = siteVersion;
    $('update-link').href = `${SITE_URL}#install`;
    $('update').hidden = false;
  }

  // 진행 중 게임
  if (game && (game.status === 'pending' || game.status === 'running')) {
    $('current').hidden = false;
    $('current-route').textContent = `${game.start} → ${game.target}`;
    $('current-meta').textContent = `${game.clicks}클릭, 지금 문서: ${game.currentTitle ?? '시작 전'}`;
    $('resume').addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'game:resume' });
      window.close();
    });
    $('abandon').addEventListener('click', async () => {
      if (!window.confirm('이번 도전을 포기할까요?')) return;
      await chrome.runtime.sendMessage({ type: 'game:abandon' });
      window.close();
    });
  }

  // 오늘의 문제
  const daily = dailyChallenge(challenges, today);
  if (daily) {
    $('daily-no').textContent = daily.number;
    showRoute($('daily-route'), daily.challenge.start, daily.challenge.target);
    const myBest = best[challengeKey({ challengeId: daily.challenge.id })];
    $('daily-best').textContent = myBest
      ? `내 최고 기록: ${myBest.clicks}클릭, ${formatDuration(myBest.durationMs)}`
      : '아직 도전하지 않았어요.';
    const { days, doneToday } = streakToday(streak, daily.number);
    $('daily-streak').hidden = !days;
    if (doneToday) $('daily-streak').textContent = days > 1 ? `오늘 완주, ${days}일 연속!` : '오늘 완주했어요!';
    else $('daily-streak').textContent = `${days}일 연속 완주 중. 오늘도 이어 가세요.`;
    $('daily-start').addEventListener('click', () =>
      startGame(challengeSetup('daily', daily.challenge, daily.number), game),
    );
  } else {
    $('daily-start').disabled = true;
  }

  // 랜덤 도전: 문서 모음에서 시작 문서와 목표 문서를 따로 뽑는다.
  let pick = pickPair(docs);
  const showPick = () => pick && showRoute($('random-route'), pick.start.title, pick.target.title);
  showPick();
  $('random-reroll').addEventListener('click', () => {
    pick = pickPair(docs);
    showPick();
  });
  $('random-start').addEventListener('click', () => {
    if (pick) startGame({ mode: 'random', start: pick.start.title, target: pick.target.title }, game);
  });

  // 직접 입력: 잘 쓰지 않아 접어 두고, 펼치면 시작 문서 칸으로 간다
  $('custom').addEventListener('toggle', () => {
    if ($('custom').open) $('custom-start').focus();
  });
  $('custom-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const start = normalizeTitle($('custom-start').value);
    const target = normalizeTitle($('custom-target').value);
    const error = $('custom-error');
    if (!start || !target) error.textContent = '시작 문서와 목표 문서를 모두 입력해 주세요.';
    else if (sameTitle(start, target)) error.textContent = '시작 문서와 목표 문서가 같아요.';
    else if (namespaceOf(start) || namespaceOf(target)) error.textContent = '분류:, 틀: 같은 이름공간 문서는 쓸 수 없어요.';
    else {
      error.textContent = '';
      startGame({ mode: 'custom', start, target }, game);
    }
  });

  // 기록
  renderList($('recent'), records.slice(0, 10), { showCopy: true });
  const bestList = Object.values(best).sort((a, b) => b.endedAt - a.endedAt).slice(0, 15);
  renderList($('best'), bestList, { showCopy: true });
}

main();
