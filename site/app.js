// 웹사이트: 오늘의 문제와 도전장을 보여주고, 나무위키로 보내는 링크를 만든다.
// lib/와 data/는 scripts/build-site.mjs가 extension/에서 그대로 복사한다.

import { dailyChallenge, kstDate } from './lib/daily.js';
import { hasSiteInvite, inviteFromSiteUrl, namuInviteUrl, siteInviteUrl } from './lib/invite.js';
import { pickPair } from './lib/pool.js';
import { formatDuration } from './lib/score.js';

const $ = (id) => document.getElementById(id);
// 화면 폭이 아니라 기기 종류로 본다. 확장 프로그램은 PC에서만 쓸 수 있다.
const isMobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const load = async (file) => (await fetch(`data/${file}`)).json();

let docs = null;
let current = null;

function show({ title, number = null, note = '', problem }) {
  current = problem;
  const { rival = null } = problem;
  $('bib-title').textContent = title;
  $('bib-number').hidden = number == null;
  $('bib-number').textContent = number ?? '';
  $('bib-score').hidden = !rival;
  if (rival) {
    $('score-clicks').textContent = rival.clicks;
    $('score-time').textContent = formatDuration(rival.durationMs);
  }
  $('bib-start').textContent = problem.start;
  $('bib-target').textContent = problem.target;
  $('bib-note').textContent = isMobile ? '게임은 PC용 크롬에서 할 수 있어요. 링크를 복사해 PC에서 열어 주세요.' : note;
  $('bib-go').hidden = isMobile;
  $('help').hidden = isMobile;
  $('bib-go').textContent = rival ? '도전 받기' : '나무위키에서 시작하기';
  $('bib-go').href = namuInviteUrl(shareable(problem));
  $('bib-copy').textContent = '친구에게 보낼 링크 복사';
}

// 받은 도전장을 다시 보낼 때도 상대 기록을 그대로 담는다.
function shareable({ rival, ...problem }) {
  return rival ? { ...problem, ...rival } : problem;
}

async function copy(button, text) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = '복사했어요';
    setTimeout(() => button.textContent === '복사했어요' && (button.textContent = label), 2000);
  } catch {
    window.prompt('아래 내용을 복사해 주세요.', text);
  }
}

async function showDaily(note = '') {
  const { challenges } = await load('challenges.json');
  const { challenge, number } = dailyChallenge(challenges, kstDate(Date.now()));
  show({ title: '오늘의 문제', number, note, problem: { start: challenge.start, target: challenge.target, challengeId: challenge.id } });
}

async function render() {
  const invited = hasSiteInvite(location.href);
  const invite = inviteFromSiteUrl(location.href);
  document.body.classList.toggle('invited', !!invite);
  if (invite) {
    show({
      title: invite.rival ? '도전장이 왔어요' : '친구가 보낸 문제',
      note: invite.rival ? '이 기록을 이겨 보세요. 클릭 수가 적은 쪽이 이기고, 같으면 빠른 쪽이 이겨요.' : '',
      problem: invite,
    });
  } else {
    await showDaily(invited ? '받은 링크가 잘려서 읽을 수 없어요. 친구에게 다시 보내 달라고 하거나 오늘의 문제를 풀어 보세요.' : '');
  }
}

$('bib-copy').addEventListener('click', (e) => current && copy(e.currentTarget, siteInviteUrl(shareable(current))));
$('copy-url').addEventListener('click', (e) => copy(e.currentTarget, 'chrome://extensions'));
$('bib-random').addEventListener('click', async () => {
  docs ??= (await load('pool.json')).docs;
  const { start, target } = pickPair(docs);
  show({ title: '랜덤 문제', problem: { start: start.title, target: target.title } });
});
// #install 같은 메뉴 이동에는 문제를 바꾸지 않는다.
window.addEventListener('hashchange', () => hasSiteInvite(location.href) && render());
render();
