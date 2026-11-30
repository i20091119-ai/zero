import { $, $$, esc, api, toast, mountTopbar, ensureLogin, passHTML, renderQRs, printPass, getPaper, setPaper, kstToday, kstTime, fmtDate, ICONS } from './common.js';

const TEACHER_KEY = 'elp.teacher';
const cfg = await mountTopbar('issue');
const form = $('#form');
const preview = $('#preview');
let paper = getPaper();

$('#submit .ico').outerHTML = ICONS.print;
$('#today-label').textContent = `${fmtDate(kstToday())} · 입력 내용은 오른쪽에서 바로 미리 볼 수 있어요.`;

// 사유·귀가 방법 칩
const chip = (name, value, checked) =>
  `<label class="chip"><input type="radio" name="${name}" value="${esc(value)}" ${checked ? 'checked' : ''}><span>${esc(value)}</span></label>`;
$('#reason-chips').innerHTML = cfg.reasons.map((r, i) => chip('reason_type', r, i === 0)).join('');
$('#return-chips').innerHTML = cfg.returnMethods.map((r, i) => chip('return_method', r, i === 0)).join('');

function defaults() {
  form.leave_date.value = kstToday();
  form.leave_time.value = kstTime();
  try { form.teacher.value = localStorage.getItem(TEACHER_KEY) || ''; } catch {}
}
defaults();

function readForm() {
  const fd = new FormData(form);
  return {
    grade: Number(fd.get('grade')) || '',
    class_no: Number(fd.get('class_no')) || '',
    student_no: Number(fd.get('student_no')) || '',
    name: fd.get('name').trim(),
    reason_type: fd.get('reason_type'),
    reason_detail: fd.get('reason_detail').trim(),
    leave_date: fd.get('leave_date'),
    leave_time: fd.get('leave_time'),
    guardian_relation: fd.get('guardian_relation'),
    guardian_name: fd.get('guardian_name').trim(),
    guardian_contacted: form.guardian_contacted.checked,
    return_method: fd.get('return_method'),
    teacher: fd.get('teacher').trim(),
    note: fd.get('note').trim(),
  };
}

function renderPreview() {
  preview.innerHTML = passHTML(readForm(), cfg, { receipt: paper === 'receipt' });
}
function renderPaperSeg() {
  $$('#paper button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.paper === paper)));
}
$('#paper').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-paper]');
  if (!b) return;
  paper = b.dataset.paper;
  setPaper(paper);
  renderPaperSeg();
  renderPreview();
});
form.addEventListener('input', renderPreview);
form.addEventListener('change', renderPreview);
form.addEventListener('reset', () => setTimeout(() => { defaults(); renderPreview(); form.grade.focus(); }));

function validate(d) {
  const miss = [];
  if (!d.grade) miss.push(['grade', '학년']);
  if (!d.class_no) miss.push(['class_no', '반']);
  if (!d.student_no) miss.push(['student_no', '번호']);
  if (!d.name) miss.push(['name', '이름']);
  if (!d.teacher) miss.push(['teacher', '확인 교사']);
  if (miss.length) {
    form[miss[0][0]].focus();
    toast(`${miss.map((m) => m[1]).join(', ')}을(를) 입력해 주세요.`, 'error');
    return false;
  }
  return true;
}

async function issue(print) {
  const d = readForm();
  if (!validate(d)) return;
  const buttons = $$('.actions button');
  buttons.forEach((b) => (b.disabled = true));
  try {
    const rec = await api('/leaves', { method: 'POST', body: d });
    try { localStorage.setItem(TEACHER_KEY, d.teacher); } catch {}
    toast(`발급 완료 · ${rec.serial}`);
    if (print) await printPass(rec, cfg, paper);
    // 다음 학생 입력을 위해 학생 정보만 비움
    ['class_no', 'student_no', 'name', 'reason_detail', 'guardian_name', 'note'].forEach((k) => (form[k].value = ''));
    form.guardian_contacted.checked = false;
    form.leave_time.value = kstTime();
    renderPreview();
    loadToday();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
form.addEventListener('submit', (e) => { e.preventDefault(); issue(true); });
$('#save-only').addEventListener('click', () => issue(false));

// 오늘 발급 목록
let todayItems = [];
async function loadToday() {
  const t = kstToday();
  const { items } = await api(`/leaves?from=${t}&to=${t}`);
  todayItems = items;
  $('#today-count').textContent = items.length ? `총 ${items.length}명 조퇴` : '아직 발급된 확인증이 없어요.';
  $('#today-list').innerHTML = items.length
    ? items.map((r) => `
      <li>
        <div class="avatar">${esc(r.name.slice(-2))}</div>
        <div class="meta"><b>${esc(r.name)} <span class="badge badge-brand">${esc(r.reason_type)}</span></b>
          <span>${r.grade}-${r.class_no} ${r.student_no}번 · ${esc(r.leave_time)} · ${esc(r.serial)} · ${esc(r.teacher)}</span></div>
        <button class="btn btn-sm" data-reprint="${esc(r.id)}">${ICONS.print}재인쇄</button>
      </li>`).join('')
    : '<li class="empty">오늘 조퇴한 학생이 없습니다.</li>';
}
$('#today-list').addEventListener('click', (e) => {
  const id = e.target.closest('[data-reprint]')?.dataset.reprint;
  const rec = todayItems.find((r) => r.id === id);
  if (rec) printPass(rec, cfg, paper);
});

renderPaperSeg();
renderPreview();
renderQRs(preview);
await ensureLogin();
loadToday().catch((e) => toast(e.message, 'error'));
form.grade.focus();
