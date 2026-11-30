import { $, $$, esc, api, toast, mountTopbar, ensureLogin, printPass, kstToday, addDays, fmtDate, ICONS } from './common.js';

const cfg = await mountTopbar('dash');
const tip = $('#tip');
const state = { from: '', to: '', preset: 'month', items: [] };

$('#csv').innerHTML = `${ICONS.download} CSV 내보내기`;
$('#f-reason').insertAdjacentHTML('beforeend', cfg.reasons.map((r) => `<option>${esc(r)}</option>`).join(''));

// ── 기간 프리셋 ──
function presetRange(p) {
  const t = kstToday();
  const [y, m] = t.split('-').map(Number);
  if (p === 'today') return [t, t];
  if (p === 'week') {
    const dow = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7; // 월=0
    return [addDays(t, -dow), t];
  }
  if (p === 'month') return [`${t.slice(0, 7)}-01`, t];
  // 학기: 3~8월 = 1학기, 9~2월 = 2학기
  if (m >= 3 && m <= 8) return [`${y}-03-01`, t];
  return m >= 9 ? [`${y}-09-01`, t] : [`${y - 1}-09-01`, t];
}
function setPreset(p) {
  state.preset = p;
  [state.from, state.to] = presetRange(p);
  $('#from').value = state.from;
  $('#to').value = state.to;
  $$('#presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === p)));
  load();
}
$('#presets').addEventListener('click', (e) => { const p = e.target.closest('[data-preset]')?.dataset.preset; if (p) setPreset(p); });
['from', 'to'].forEach((id) => $('#' + id).addEventListener('change', () => {
  state.from = $('#from').value; state.to = $('#to').value;
  if (state.from > state.to) [state.from, state.to] = [state.to, state.from];
  $$('#presets button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  load();
}));

// ── 툴팁 ──
function bindTip(root) {
  root.addEventListener('pointermove', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t) return tip.classList.remove('show');
    const r = t.getBoundingClientRect();
    tip.innerHTML = t.dataset.tip;
    tip.style.left = `${r.left + r.width / 2}px`;
    tip.style.top = `${r.top}px`;
    tip.classList.add('show');
  });
  root.addEventListener('pointerleave', () => tip.classList.remove('show'));
}

// ── 세로 막대 차트 (SVG) ──
function columnChart(el, data, { height = 220, labelEvery = 1, fmtLabel = (k) => k, fmtTip = (d) => `${d.k}: <b>${d.n}</b>명`, highlight } = {}) {
  const W = Math.max(el.clientWidth, 280), H = height;
  const pad = { t: 16, r: 4, b: 26, l: 28 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const max = Math.max(1, ...data.map((d) => d.n));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const bw = iw / Math.max(data.length, 1);
  const barW = Math.max(2, Math.min(36, bw - Math.max(2, bw * 0.28)));
  const y = (v) => pad.t + ih - (v / top) * ih;

  let grid = '';
  for (let v = 0; v <= top; v += step) {
    grid += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" ${v === 0 ? 'style="stroke:var(--line-2)"' : 'stroke-dasharray="2 4"'}/>`;
    grid += `<text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  let bars = '', labels = '';
  data.forEach((d, i) => {
    const cx = pad.l + bw * i + bw / 2;
    const h = Math.max(0, y(0) - y(d.n));
    const x = cx - barW / 2;
    const r = Math.min(4, barW / 2, h);
    const path = h > 0
      ? `M${x},${y(0)} V${y(d.n) + r} Q${x},${y(d.n)} ${x + r},${y(d.n)} H${x + barW - r} Q${x + barW},${y(d.n)} ${x + barW},${y(d.n) + r} V${y(0)} Z`
      : '';
    const dim = highlight && !highlight(d) ? ' dim' : '';
    bars += `<g class="m"><rect class="hit" x="${pad.l + bw * i}" y="${pad.t}" width="${bw}" height="${ih}" data-tip="${esc(fmtTip(d))}"/>${path ? `<path class="bar${dim}" d="${path}" pointer-events="none"/>` : ''}</g>`;
    if (i % labelEvery === 0) labels += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${esc(fmtLabel(d.k, i))}</text>`;
  });
  // 최댓값에만 직접 라벨
  const mi = data.findIndex((d) => d.n === max && max > 0);
  const maxLabel = mi >= 0 ? `<text class="val" x="${pad.l + bw * mi + bw / 2}" y="${y(max) - 6}" text-anchor="middle">${max}</text>` : '';

  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="막대 차트">
    <g class="grid axis">${grid}</g>${bars}<g class="axis">${labels}</g>${maxLabel}</svg>`;
}
function niceStep(max) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) || 1;
}

function hbars(el, rows, total) {
  if (!rows.length) { el.innerHTML = '<div class="empty">데이터가 없어요</div>'; return; }
  const max = Math.max(...rows.map((r) => r.n));
  el.innerHTML = rows.map((r) => `
    <div class="hbar" data-tip="${esc(r.label)} · <b>${r.n}</b>명 (${pct(r.n, total)})">
      <span class="lbl">${esc(r.label)}</span>
      <span class="track"><span class="fill" style="width:0" data-w="${(r.n / max) * 100}"></span></span>
      <span class="num">${r.n}<small>${pct(r.n, total)}</small></span>
    </div>`).join('');
  requestAnimationFrame(() => $$('.fill', el).forEach((f) => (f.style.width = f.dataset.w + '%')));
}
const pct = (n, t) => (t ? `${Math.round((n / t) * 100)}%` : '0%');

// ── 데이터 로드 ──
let lastStats;
async function load() {
  $('#range-label').textContent = state.from === state.to ? fmtDate(state.from) : `${fmtDate(state.from)} ~ ${fmtDate(state.to)}`;
  try {
    const [stats] = await Promise.all([api(`/stats?from=${state.from}&to=${state.to}`), loadRows()]);
    lastStats = stats;
    renderStats(stats);
  } catch (e) { toast(e.message, 'error'); }
}

function renderStats(s) {
  $('#k-total').innerHTML = `${s.total}<small>명</small>`;
  $('#k-total-foot').textContent = s.activeDays ? `조퇴 발생일 ${s.activeDays}일 · 발생일 평균 ${(s.total / s.activeDays).toFixed(1)}명` : '기간 내 기록 없음';
  $('#k-today').innerHTML = `${s.today}<small>명</small>`;
  $('#k-today-foot').textContent = fmtDate(kstToday());
  const top = s.byReason[0];
  $('#k-reason').textContent = top ? top.k : '–';
  $('#k-reason-foot').textContent = top ? `${top.n}명 · 전체의 ${pct(top.n, s.total)}` : '기간 내 기록 없음';
  $('#k-contact').innerHTML = s.total ? `${Math.round((s.guardianContacted / s.total) * 100)}<small>%</small>` : '–';
  $('#k-contact-foot').textContent = s.total ? `${s.guardianContacted}건 확인 / 미확인 ${s.total - s.guardianContacted}건` : '기간 내 기록 없음';

  // 일별 추이 (빈 날짜는 0으로 채움, 90일 초과 시 주 단위)
  const map = Object.fromEntries(s.byDay.map((d) => [d.k, d.n]));
  let series = [];
  for (let d = s.from; d <= s.to; d = addDays(d, 1)) series.push({ k: d, n: map[d] || 0 });
  let weekly = false;
  if (series.length > 90) {
    weekly = true;
    const wk = [];
    series.forEach((d, i) => { if (i % 7 === 0) wk.push({ k: d.k, n: 0 }); wk[wk.length - 1].n += d.n; });
    series = wk;
  }
  $('#trend-sub').textContent = weekly ? '주별 조퇴 학생 수 (기간이 길어 주 단위로 묶었어요)' : '날짜별 조퇴 학생 수';
  columnChart($('#trend'), series, {
    labelEvery: Math.ceil(series.length / 10),
    fmtLabel: (k) => `${+k.slice(5, 7)}/${+k.slice(8)}`,
    fmtTip: (d) => `${weekly ? `${fmtDate(d.k, false)} 주` : fmtDate(d.k)} · <b>${d.n}</b>명`,
  });

  hbars($('#reasons'), s.byReason.map((r) => ({ label: r.k, n: r.n })), s.total);
  hbars($('#grades'), s.byGrade.map((r) => ({ label: `${r.k}학년`, n: r.n })), s.total);

  const hmap = Object.fromEntries(s.byHour.map((h) => [h.k, h.n]));
  const hours = [];
  for (let h = 8; h <= 17; h++) hours.push({ k: h, n: hmap[h] || 0 });
  // 범위 밖 시간대 기록은 양끝에 합산
  s.byHour.forEach((h) => { if (h.k < 8) hours[0].n += h.n; if (h.k > 17) hours[hours.length - 1].n += h.n; });
  columnChart($('#hours'), hours, { height: 200, fmtLabel: (k) => `${k}시`, fmtTip: (d) => `${d.k}시대 · <b>${d.n}</b>명`, labelEvery: 1 });

  $('#repeaters').innerHTML = s.repeaters.length
    ? s.repeaters.map((r) => `<li>
        <div class="avatar">${esc(r.name.slice(-2))}</div>
        <div class="meta"><b>${esc(r.name)}</b><span>${r.grade}학년 ${r.class_no}반 ${r.student_no}번 · 최근 ${esc(r.last.slice(5).replace('-', '/'))}</span></div>
        <span class="badge ${r.n >= 4 ? 'badge-bad' : 'badge-warn'}">${r.n}회</span></li>`).join('')
    : '<li class="empty">반복 조퇴 학생이 없어요</li>';
}

async function loadRows() {
  const p = new URLSearchParams({ from: state.from, to: state.to, limit: 2000 });
  if ($('#q').value.trim()) p.set('q', $('#q').value.trim());
  if ($('#f-grade').value) p.set('grade', $('#f-grade').value);
  if ($('#f-reason').value) p.set('reason', $('#f-reason').value);
  if ($('#f-canceled').checked) p.set('includeCanceled', '1');
  const { items } = await api(`/leaves?${p}`);
  state.items = items;
  $('#table-sub').textContent = `${items.length}건`;
  $('#rows').innerHTML = items.length
    ? items.map((r) => `
      <tr class="${r.canceled ? 'canceled' : ''}">
        <td class="num">${esc(r.leave_date.slice(5).replace('-', '/'))}</td>
        <td class="num">${esc(r.leave_time)}</td>
        <td class="num">${r.grade}-${r.class_no}-${r.student_no}</td>
        <td><b>${esc(r.name)}</b></td>
        <td><span class="badge badge-brand">${esc(r.reason_type)}</span></td>
        <td class="detail" title="${esc(r.reason_detail)}">${esc(r.reason_detail || '-')}</td>
        <td>${r.guardian_contacted ? '<span class="badge badge-good">✓ 확인</span>' : '<span class="badge badge-muted">미확인</span>'}</td>
        <td>${esc(r.return_method || '-')}</td>
        <td>${esc(r.teacher)}</td>
        <td class="num" style="color:var(--muted);font-size:13px">${esc(r.serial)}</td>
        <td style="white-space:nowrap">${r.canceled
          ? `<span class="badge badge-bad" title="${esc(r.cancel_reason)}">취소됨</span>`
          : `<button class="btn btn-sm btn-ghost" data-print="${esc(r.id)}" title="재인쇄">${ICONS.print}</button>
             <button class="btn btn-sm btn-ghost btn-danger" data-cancel="${esc(r.id)}">취소</button>`}</td>
      </tr>`).join('')
    : '<tr><td colspan="11" class="empty">조건에 맞는 기록이 없습니다.</td></tr>';
}

let qTimer;
$('#q').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => loadRows().catch((e) => toast(e.message, 'error')), 250); });
['#f-grade', '#f-reason', '#f-canceled'].forEach((s) => $(s).addEventListener('change', () => loadRows().catch((e) => toast(e.message, 'error'))));

$('#rows').addEventListener('click', async (e) => {
  const pid = e.target.closest('[data-print]')?.dataset.print;
  if (pid) { const rec = state.items.find((r) => r.id === pid); if (rec) printPass(rec, cfg); return; }
  const cid = e.target.closest('[data-cancel]')?.dataset.cancel;
  if (cid) {
    const rec = state.items.find((r) => r.id === cid);
    const reason = prompt(`${rec.name} 학생의 조퇴 기록(${rec.serial})을 취소할까요?\n취소 사유를 입력하세요.`, '잘못 발급');
    if (reason === null) return;
    try { await api(`/leaves/${cid}/cancel`, { method: 'POST', body: { reason } }); toast('취소 처리했어요. QR 확인 시 무효로 표시됩니다.'); load(); }
    catch (err) { toast(err.message, 'error'); }
  }
});

// ── CSV ──
$('#csv').addEventListener('click', () => {
  const head = ['조퇴일자', '조퇴시각', '학년', '반', '번호', '이름', '사유', '상세사유', '보호자관계', '보호자이름', '보호자통화확인', '귀가방법', '확인교사', '비고', '발급번호', '인쇄횟수', '취소여부', '취소사유', '기록시각(UTC)'];
  const keys = ['leave_date', 'leave_time', 'grade', 'class_no', 'student_no', 'name', 'reason_type', 'reason_detail', 'guardian_relation', 'guardian_name', 'guardian_contacted', 'return_method', 'teacher', 'note', 'serial', 'printed_count', 'canceled', 'cancel_reason', 'created_at'];
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [head.join(','), ...state.items.map((r) => keys.map((k) => cell(k === 'guardian_contacted' || k === 'canceled' ? (r[k] ? 'Y' : 'N') : r[k])).join(','))];
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `조퇴기록_${state.from}_${state.to}.csv` });
  a.click();
  URL.revokeObjectURL(a.href);
});

let rTimer;
window.addEventListener('resize', () => { clearTimeout(rTimer); rTimer = setTimeout(() => lastStats && renderStats(lastStats), 150); });
bindTip(document.body);

await ensureLogin();
setPreset('month');
