// 게임 화면(HUD, 결과 화면). Shadow DOM 안에 그려서 나무위키 스타일과 섞이지 않게 한다.
// 상태는 background.js가 chrome.storage.local의 'game'과 'invite'에 쓰고, 여기서는 그 값을 보여주기만 한다.
// 나무위키 DOM에 닿는 부분은 selectors.js에만 있다.

import { HUD_HOST_ID, isSiteDarkMode, setSearchHidden } from './selectors.js';
import { buildShareText, formatDuration, matchResult } from '../lib/score.js';
import { elapsedMs } from '../lib/navigation.js';
import { SITE_URL } from '../lib/invite.js';
import { streakToday } from '../lib/streak.js';
import { isNewer } from '../lib/version.js';
import { isFindShortcut } from '../lib/shortcuts.js';

const IS_MAC = /mac/i.test(navigator.userAgentData?.platform ?? navigator.platform ?? '');

const LIGHT = `
  --bg: #ffffff; --fg: #12203f; --muted: #55617c; --line: #cdd6e6; --chip: #edf1f8;
  --band: #1c3faa; --band-fg: #ffffff; --accent: #1c3faa; --accent-fg: #ffffff;
  --tape: #ffcf33; --tape-fg: #12203f; --warn-bg: #fdeaea; --warn-fg: #9b1c1c; --bad: #b3202a;
`;
const DARK = `
  --bg: #151d30; --fg: #e8edf8; --muted: #a3afc8; --line: #34405b; --chip: #222c44;
  --band: #2a4fc4; --band-fg: #ffffff; --accent: #8fb0ff; --accent-fg: #0f1a33;
  --tape: #ffcf33; --tape-fg: #12203f; --warn-bg: #41202a; --warn-fg: #ffb9bb; --bad: #ff9a9d;
`;

const STYLE = `
:host { all: initial; }
.hud, .backdrop {
  ${LIGHT}
  font: 13px/1.5 system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
  color: var(--fg); word-break: keep-all; overflow-wrap: anywhere;
}
@media (prefers-color-scheme: dark) { .hud, .backdrop { ${DARK} } }
:host([data-theme="dark"]) .hud, :host([data-theme="dark"]) .backdrop { ${DARK} }
* { box-sizing: border-box; }
button { font: inherit; color: inherit; cursor: pointer; }
button:focus-visible, textarea:focus-visible { outline: 3px solid var(--tape); outline-offset: 1px; }
.hud {
  position: fixed; z-index: 2147483646; width: 280px; max-width: calc(100vw - 16px);
  background: var(--bg); border: 1px solid var(--line); border-radius: 6px;
  box-shadow: 0 4px 16px rgba(18,32,63,.22); overflow: hidden;
}
.bar {
  display: flex; align-items: baseline; gap: 10px; padding: 7px 10px;
  background: var(--band); color: var(--band-fg); cursor: grab; user-select: none; touch-action: none;
}
.bar.dragging { cursor: grabbing; }
.time { font-weight: 800; font-size: 20px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.clicks { font-weight: 600; }
.spacer { flex: 1; }
.icon { border: 0; background: transparent; color: inherit; font-size: 14px; padding: 0 4px; line-height: 1; }
.body { padding: 10px; display: grid; gap: 8px; }
.hud.collapsed .body { display: none; }
.target { color: var(--muted); }
.goal { background: var(--tape); color: var(--tape-fg); font-weight: 700; padding: 1px 6px; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.path { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 4px; max-height: 160px; overflow: auto; }
.path li { background: var(--chip); border-radius: 3px; padding: 1px 6px; }
.path li.bad { color: var(--bad); font-weight: 600; }
.path li.sep { background: transparent; padding: 0; color: var(--muted); }
.warn { background: var(--warn-bg); color: var(--warn-fg); border-radius: 3px; padding: 6px 8px; }
.status, .rival { color: var(--muted); }
.row { display: flex; gap: 6px; justify-content: flex-end; }
.btn { border: 1px solid var(--line); background: var(--bg); border-radius: 4px; padding: 5px 12px; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 700; }
.backdrop {
  position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center;
  background: rgba(18,32,63,.6); padding: 16px;
}
/* 시작하기 전에 시작 문서를 미리 읽지 못하게 가린다 */
.backdrop.cover { background: #12203f; }
.result {
  width: 400px; max-width: 100%; max-height: calc(100vh - 32px); overflow: auto;
  background: var(--bg); border-radius: 6px;
}
.result .head { background: var(--band); color: var(--band-fg); padding: 12px 18px; }
.result h2 { margin: 0; font-size: 18px; line-height: 1.3; }
.result .inner { padding: 16px 18px 18px; display: grid; gap: 12px; }
.route { font-weight: 700; font-size: 15px; }
.stats { display: flex; align-items: baseline; gap: 18px; }
.stats b { font-size: 40px; line-height: 1.1; font-weight: 800; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.versus { margin: 0; border-top: 1px solid var(--line); padding-top: 10px; }
.versus strong { font-size: 15px; }
.share { width: 100%; min-height: 96px; resize: vertical; font: inherit; word-break: break-all;
  color: var(--fg); background: var(--chip); border: 1px solid var(--line); border-radius: 4px; padding: 8px; }
.bad-text { color: var(--bad); font-weight: 600; }
.note { color: var(--muted); margin: 0; }
[hidden] { display: none !important; }
`;

const MATCH_TEXT = { win: '이겼어요!', lose: '아쉽게 졌어요.', tie: '비겼어요!' };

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

function send(type) {
  try {
    return chrome.runtime.sendMessage({ type });
  } catch {
    return Promise.resolve(null); // 확장을 다시 불러온 뒤 남은 옛 스크립트
  }
}

function renderPath(list, path) {
  list.replaceChildren();
  path.forEach((step, i) => {
    if (i > 0) list.append(el('li', { class: 'sep', text: step.via === 'history' ? '↩' : '→' }));
    const bad = step.violations?.length > 0;
    list.append(el('li', { class: bad ? 'bad' : '', text: bad ? `⚠ ${step.title}` : step.title }));
  });
  list.scrollTop = list.scrollHeight;
}

class Hud {
  constructor(tabId) {
    this.tabId = tabId;
    this.game = null;
    this.invite = null;
    this.siteVersion = null;
    this.streak = null;
    this.active = false;
    this.prefs = { x: null, y: 16, collapsed: false };
    this.shownViolations = 0;
    this.warnTimer = null;
    this.host = el('div', { id: HUD_HOST_ID });
    this.root = this.host.attachShadow({ mode: 'open' });
    this.build();
    setInterval(() => this.tick(), 250);
    // 나무위키 스크립트보다 먼저 받도록 window의 캡처 단계에서 듣는다
    window.addEventListener('keydown', (e) => this.blockFind(e), true);
  }

  // 게임 중에는 브라우저 찾기 단축키를 막는다 (메뉴로 여는 찾기는 막을 수 없다)
  blockFind(e) {
    if (!this.active || !isFindShortcut(e, { mac: IS_MAC })) return;
    e.preventDefault();
    e.stopPropagation();
    this.showWarning(`게임 중에는 찾기(${IS_MAC ? '⌘F' : 'Ctrl+F'})를 쓸 수 없어요.`);
  }

  build() {
    this.timeEl = el('span', { class: 'time', text: '0:00' });
    this.clicksEl = el('span', { class: 'clicks', text: '0클릭' });
    this.toggleBtn = el('button', { class: 'icon', title: '접기/펼치기', 'aria-label': '접기/펼치기', onclick: () => this.toggle() });
    this.bar = el('div', { class: 'bar' }, [this.timeEl, this.clicksEl, el('span', { class: 'spacer' }), this.toggleBtn]);
    this.targetEl = el('strong', { class: 'goal' });
    this.rivalEl = el('div', { class: 'rival', hidden: '' });
    this.statusEl = el('div', { class: 'status' });
    this.pathEl = el('ol', { class: 'path', 'aria-label': '지나온 경로' });
    this.warnEl = el('div', { class: 'warn', role: 'alert', hidden: '' });
    const giveUp = el('button', { class: 'btn', text: '포기', onclick: () => this.giveUp() });
    this.body = el('div', { class: 'body' }, [
      el('div', { class: 'target' }, ['목표 ', this.targetEl]),
      this.rivalEl,
      this.statusEl,
      this.pathEl,
      this.warnEl,
      el('div', { class: 'row' }, [giveUp]),
    ]);
    this.panel = el('div', { class: 'hud' }, [this.bar, this.body]);
    this.backdrop = el('div', { class: 'backdrop', hidden: '' });
    this.root.append(el('style', { text: STYLE }), this.panel, this.backdrop);
    this.bindDrag();
  }

  setPrefs(prefs) {
    this.prefs = { ...this.prefs, ...prefs };
    this.applyPosition();
    this.panel.classList.toggle('collapsed', !!this.prefs.collapsed);
    this.toggleBtn.textContent = this.prefs.collapsed ? '▸' : '▾';
  }

  savePrefs() {
    chrome.storage.local.set({ hudPrefs: this.prefs }).catch(() => {});
  }

  applyPosition() {
    const w = this.panel.offsetWidth || 280;
    const h = this.panel.offsetHeight || 40;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    const x = this.prefs.x == null ? maxX : Math.min(Math.max(8, this.prefs.x), maxX);
    const y = Math.min(Math.max(8, this.prefs.y ?? 16), maxY);
    this.panel.style.left = `${x}px`;
    this.panel.style.top = `${y}px`;
  }

  bindDrag() {
    let start = null;
    this.bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const rect = this.panel.getBoundingClientRect();
      start = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      this.bar.setPointerCapture(e.pointerId);
      this.bar.classList.add('dragging');
    });
    this.bar.addEventListener('pointermove', (e) => {
      if (!start) return;
      this.prefs.x = e.clientX - start.dx;
      this.prefs.y = e.clientY - start.dy;
      this.applyPosition();
    });
    const end = () => {
      if (!start) return;
      start = null;
      this.bar.classList.remove('dragging');
      this.savePrefs();
    };
    this.bar.addEventListener('pointerup', end);
    this.bar.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => this.applyPosition());
  }

  toggle() {
    this.setPrefs({ collapsed: !this.prefs.collapsed });
    this.savePrefs();
  }

  giveUp() {
    if (window.confirm('이번 도전을 포기할까요? 기록에는 "포기"로 남아요.')) send('game:abandon');
  }

  isMine(game) {
    return !!game && game.tabId === this.tabId;
  }

  update(game) {
    const prev = this.game;
    this.game = this.isMine(game) ? game : null;
    this.active = !!this.game && (this.game.status === 'pending' || this.game.status === 'running');
    setSearchHidden(this.active);

    this.otherGame = !this.game && ['pending', 'running'].includes(game?.status);
    this.panel.hidden = !this.game;

    if (!this.game) {
      if (this.invite) return this.showInvite(this.invite);
      this.host.remove();
      this.backdrop.hidden = true;
      return;
    }
    this.attach();
    if (prev?.id !== this.game.id) this.shownViolations = 0;

    const g = this.game;
    this.targetEl.textContent = g.target;
    this.clicksEl.textContent = `${g.clicks}클릭`;
    this.rivalEl.hidden = !g.rival;
    if (g.rival) this.rivalEl.textContent = `상대 기록: ${g.rival.clicks}클릭, ${formatDuration(g.rival.durationMs)}`;
    this.statusEl.textContent = g.status === 'pending' ? '시작 문서를 여는 중…' : '';
    this.statusEl.hidden = g.status !== 'pending';
    renderPath(this.pathEl, g.path);

    if (g.violations.length > this.shownViolations) {
      const latest = g.violations[g.violations.length - 1];
      this.showWarning(`⚠ 규칙 위반: ${latest.label}. 기록에 "규칙 위반"으로 남아요.`);
      this.shownViolations = g.violations.length;
    }

    if (g.status === 'finished' && g.result) this.showResult(g.result);
    else this.backdrop.hidden = true;

    this.applyPosition();
    this.tick();
  }

  attach() {
    if (!this.host.isConnected) document.documentElement.append(this.host);
  }

  openDialog(title, children, { cover = false } = {}) {
    const dialog = el('div', { class: 'result', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
      el('div', { class: 'head' }, [el('h2', { text: title })]),
      el('div', { class: 'inner' }, children),
    ]);
    this.backdrop.classList.toggle('cover', cover);
    this.backdrop.replaceChildren(dialog);
    this.backdrop.hidden = false;
  }

  setInvite(invite) {
    this.invite = invite?.tabId === this.tabId ? invite : null;
  }

  // 도전장 링크로 열린 탭: 시작을 누르면 그때부터 시간을 잰다
  showInvite({ start, target, rival }) {
    this.attach();
    this.resultFor = null;
    const startBtn = el('button', { class: 'btn primary', text: '시작', onclick: () => send('invite:accept') });
    this.openDialog(
      rival ? '도전장이 왔어요' : '이 문제에 도전할까요?',
      [
        el('div', { class: 'route' }, [`${start} → `, el('span', { class: 'goal', text: target })]),
        rival
          ? el('div', { class: 'stats' }, [
              el('span', {}, [el('b', { text: String(rival.clicks) }), ' 클릭']),
              el('span', {}, [el('b', { text: formatDuration(rival.durationMs) })]),
            ])
          : null,
        el('p', {
          class: 'note',
          text: rival
            ? '이 기록을 이겨 보세요. 클릭 수가 적은 쪽이 이기고, 같으면 빠른 쪽이 이겨요.'
            : '본문 링크만 눌러 목표 문서까지 가세요. 시작을 누르면 시간을 재요.',
        }),
        this.updateNotice(),
        this.otherGame ? el('p', { class: 'bad-text', text: '다른 탭에서 진행 중인 게임은 포기로 기록돼요.' }) : null,
        el('div', { class: 'row' }, [
          el('button', { class: 'btn', text: '그냥 문서 보기', onclick: () => send('invite:dismiss') }),
          startBtn,
        ]),
      ],
      { cover: true },
    );
    this.tick();
    startBtn.focus();
  }

  updateNotice() {
    if (!isNewer(this.siteVersion, chrome.runtime.getManifest().version)) return null;
    return el('p', { class: 'note' }, [
      `새 버전(${this.siteVersion})이 나왔어요. `,
      el('a', { href: `${SITE_URL}#install`, target: '_blank', rel: 'noopener', text: '업데이트 방법 보기' }),
    ]);
  }

  streakNote(record) {
    if (record.mode !== 'daily' || record.violated) return null;
    const { days, doneToday } = streakToday(this.streak, record.dailyNo);
    return doneToday && days > 1 ? el('p', { class: 'versus', text: `오늘의 문제 ${days}일 연속 완주!` }) : null;
  }

  versus(record) {
    if (!record.rival) return null;
    const theirs = `상대 기록: ${record.rival.clicks}클릭, ${formatDuration(record.rival.durationMs)}`;
    const result = matchResult(record);
    return el('p', { class: 'versus' }, [
      el('strong', { text: result ? MATCH_TEXT[result] : '규칙 위반이 있어 승부는 무효예요.' }),
      ` ${theirs}`,
    ]);
  }

  showWarning(text) {
    this.warnEl.textContent = text;
    this.warnEl.hidden = false;
    if (this.prefs.collapsed) this.setPrefs({ collapsed: false });
    clearTimeout(this.warnTimer);
    this.warnTimer = setTimeout(() => (this.warnEl.hidden = true), 6000);
  }

  showResult(record) {
    if (this.resultFor === record.id && !this.backdrop.hidden) return;
    this.resultFor = record.id;
    const shareText = buildShareText(record);
    const share = el('textarea', { class: 'share', readonly: '', 'aria-label': '공유 문구' });
    share.value = shareText;
    share.rows = shareText.split('\n').length + 1;
    const copyBtn = el('button', { class: 'btn primary', text: '도전장 복사' });
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(shareText);
      } catch {
        share.select();
        document.execCommand('copy');
      }
      copyBtn.textContent = '복사했어요';
    });
    const path = el('ol', { class: 'path', 'aria-label': '전체 경로' });
    renderPath(path, record.path.map((p) => ({ ...p, violations: p.violated ? ['x'] : [] })));
    this.openDialog('목표 도착!', [
      el('div', { class: 'route', text: `${record.start} → ${record.target}` }),
      el('div', { class: 'stats' }, [
        el('span', {}, [el('b', { text: String(record.clicks) }), ' 클릭']),
        el('span', {}, [el('b', { text: formatDuration(record.durationMs) })]),
      ]),
      this.versus(record),
      this.streakNote(record),
      record.violated
        ? el('div', { class: 'bad-text', text: `규칙 위반 ${record.violations.length}회: ${record.violations.join(', ')}` })
        : null,
      path,
      share,
      el('p', { class: 'note', text: '링크를 받은 친구는 같은 문제에 바로 도전할 수 있어요.' }),
      el('div', { class: 'row' }, [
        el('button', { class: 'btn', text: '닫기', onclick: () => send('game:dismiss') }),
        copyBtn,
      ]),
    ]);
  }

  tick() {
    if (!this.game && !this.invite) return;
    if (this.game) this.timeEl.textContent = formatDuration(elapsedMs(this.game, Date.now()));
    if (isSiteDarkMode()) this.host.setAttribute('data-theme', 'dark');
    else this.host.removeAttribute('data-theme');
  }
}

async function main() {
  if (document.getElementById(HUD_HOST_ID)) return;
  const hello = await send('hud:hello');
  if (!hello?.tabId) return;
  const hud = new Hud(hello.tabId);
  const stored = await chrome.storage.local.get(['game', 'invite', 'hudPrefs', 'siteVersion', 'streak']);
  let { game = null, invite = null } = stored;
  const { hudPrefs = {}, siteVersion = null, streak = null } = stored;
  Object.assign(hud, { siteVersion, streak });
  hud.setPrefs(hudPrefs);
  hud.setInvite(invite);
  hud.update(game);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.siteVersion) hud.siteVersion = changes.siteVersion.newValue ?? null;
    if (changes.streak) hud.streak = changes.streak.newValue ?? null;
    if (!changes.game && !changes.invite) return;
    if (changes.game) game = changes.game.newValue ?? null;
    if (changes.invite) hud.setInvite(changes.invite.newValue ?? null);
    hud.update(game);
  });
}

main();
