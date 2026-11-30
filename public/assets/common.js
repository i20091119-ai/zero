// 공용 유틸: API, 인증(PIN), 토스트, 확인증 렌더링, 인쇄
const PIN_KEY = 'elp.pin';
const PAPER_KEY = 'elp.paper';

export const ICONS = {
  logo: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
  logout: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  print: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
  check: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  x: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  alert: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="10"/></svg>',
  download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
};

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function store(key, val) {
  try { if (val === undefined) return localStorage.getItem(key); if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch { /* 저장소 사용 불가 */ }
  return null;
}
let memoryPin = store(PIN_KEY) || '';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${memoryPin}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { showLogin(); throw new Error(data.error || '인증이 필요합니다.'); }
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

let configPromise;
export const getConfig = () => (configPromise ||= fetch('/api/config').then((r) => r.json()));

// ── 토스트 ──
let toastTimer;
export function toast(msg, type = '') {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ── 로그인(PIN) ──
let loginResolve;
export function showLogin() {
  let back = $('#login');
  if (!back) {
    back = document.createElement('div');
    back.id = 'login';
    back.className = 'modal-back';
    back.innerHTML = `
      <form class="modal card" autocomplete="off">
        <div class="brand-mark">${ICONS.logout}</div>
        <h2>교사 인증</h2>
        <p>관리자 PIN을 입력하면 이 기기에서 계속 사용할 수 있어요.</p>
        <input class="input pin-input" type="password" inputmode="numeric" maxlength="32" aria-label="PIN" required>
        <div class="err" aria-live="polite"></div>
        <button class="btn btn-primary btn-lg" style="width:100%;margin-top:6px">확인</button>
      </form>`;
    document.body.append(back);
    $('form', back).addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('input', back);
      memoryPin = input.value.trim();
      try {
        await api('/auth', { method: 'POST' });
        store(PIN_KEY, memoryPin);
        back.hidden = true;
        input.value = '';
        loginResolve?.();
      } catch (err) {
        back.hidden = false;
        $('.err', back).textContent = 'PIN이 올바르지 않습니다.';
        input.select();
      }
    });
  }
  back.hidden = false;
  $('.err', back).textContent = '';
  setTimeout(() => $('input', back).focus(), 30);
  return new Promise((r) => (loginResolve = r));
}

export async function ensureLogin() {
  if (memoryPin) {
    const ok = await fetch('/api/auth', { method: 'POST', headers: { authorization: `Bearer ${memoryPin}` } })
      .then((r) => r.ok).catch(() => false);
    if (ok) return;
  }
  return showLogin();
}

export function logout() {
  memoryPin = '';
  store(PIN_KEY, null);
  showLogin();
}

// ── 상단바 ──
export async function mountTopbar(active) {
  const cfg = await getConfig();
  const bar = document.createElement('header');
  bar.className = 'topbar';
  bar.innerHTML = `
    <a class="brand" href="/">
      <span class="brand-mark">${ICONS.logo}</span>
      <span>조퇴확인증<small>${esc(cfg.schoolName)}</small></span>
    </a>
    <nav class="nav" aria-label="메뉴">
      <a href="/" ${active === 'issue' ? 'aria-current="page"' : ''}>발급</a>
      <a href="/dashboard.html" ${active === 'dash' ? 'aria-current="page"' : ''}>대시보드</a>
    </nav>
    <button class="icon-btn" title="잠금(로그아웃)" aria-label="잠금">${ICONS.logout}</button>`;
  $('.icon-btn', bar).addEventListener('click', logout);
  document.body.prepend(bar);
  document.title = `${document.title} · ${cfg.schoolName}`;
  return cfg;
}

// ── 날짜 ──
export function kstToday() {
  return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
}
export function kstTime() {
  return new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
}
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtDate(d, withWeek = true) {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  const w = WEEK[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  return `${y}년 ${m}월 ${day}일${withWeek ? ` (${w})` : ''}`;
}
export function addDays(d, n) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

// ── 확인증 ──
export function passHTML(r, cfg, { receipt = false } = {}) {
  const stu = r.grade ? `${r.grade}학년 ${r.class_no || '-'}반 ${r.student_no || '-'}번` : '학년 · 반 · 번호';
  const guardian = [r.guardian_relation, r.guardian_name].filter(Boolean).join(' ');
  const contacted = r.guardian_contacted ? '<span class="pass-check">✓ 통화 확인</span>' : '<span style="color:#b26a00">미확인</span>';
  return `
  <article class="pass ${receipt ? 'receipt' : ''}">
    <div class="pass-head">
      <div>
        <div class="pass-school">${esc(cfg.schoolName)}</div>
        <h1 class="pass-title">조퇴 확인증</h1>
        <div class="pass-title-en">EARLY LEAVE PASS</div>
      </div>
      <div class="pass-serial">발급번호<b>${esc(r.serial || '미발급')}</b></div>
    </div>

    <div class="pass-student">
      <div>
        <div class="who">${esc(stu)}</div>
        <div class="name">${esc(r.name || '')}</div>
      </div>
      <div class="time"><small>조퇴 시각</small><b>${esc(r.leave_time || '--:--')}</b></div>
    </div>

    <table class="pass-table">
      <tr><th>조퇴 일자</th><td>${esc(fmtDate(r.leave_date))}</td></tr>
      <tr><th>조퇴 사유</th><td><span class="pass-tag">${esc(r.reason_type || '-')}</span>${esc(r.reason_detail || '')}</td></tr>
      <tr><th>보호자</th><td>${esc(guardian || '-')} · ${contacted}</td></tr>
      <tr><th>귀가 방법</th><td>${esc(r.return_method || '-')}</td></tr>
    </table>

    <div class="pass-foot">
      <div class="pass-confirm">
        위 학생의 조퇴를 확인합니다.<br>
        <span class="date">${esc(fmtDate(r.leave_date, false))}</span>
        <div class="pass-sign">확인 교사 <span class="line">${esc(r.teacher || '')}</span><span class="pass-seal">조퇴<br>확인</span></div>
      </div>
      <div class="pass-qr">
        <div class="qr" data-qr="${r.id ? esc(location.origin + '/v/' + r.id) : ''}"><span class="ph">발급 후<br>QR 생성</span></div>
        <small>교문 확인용 QR</small>
      </div>
    </div>
    <div class="pass-note">본 확인증은 발급 당일에 한해 유효합니다 · 교문에서 지도교사에게 제시하세요</div>
  </article>`;
}

export function renderQRs(root) {
  $$('[data-qr]', root).forEach((el) => {
    const text = el.dataset.qr;
    if (!text || typeof window.qrcode !== 'function') return;
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  });
}

export function getPaper() { return store(PAPER_KEY) || 'a5'; }
export function setPaper(p) { store(PAPER_KEY, p); }

/** 확인증을 인쇄합니다. paper: a5 | a4 | receipt */
export async function printPass(record, cfg, paper = getPaper()) {
  let root = $('#print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.append(root); }
  root.className = paper;
  root.innerHTML = passHTML(record, cfg, { receipt: paper === 'receipt' });
  renderQRs(root);

  let pageStyle = $('#page-style');
  if (!pageStyle) { pageStyle = document.createElement('style'); pageStyle.id = 'page-style'; document.head.append(pageStyle); }
  pageStyle.textContent = {
    a5: '@page { size: A5 portrait; margin: 5mm; }',
    a4: '@page { size: A4 portrait; margin: 21mm 15mm; }',
    receipt: '@page { size: 80mm auto; margin: 4mm; }',
  }[paper];

  await document.fonts?.ready;
  window.print();
  if (record.id) api(`/leaves/${record.id}/print`, { method: 'POST' }).catch(() => {});
}
