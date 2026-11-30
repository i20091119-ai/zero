// 조퇴확인증 API — Cloudflare Workers + D1
// 모든 날짜/시간은 한국 표준시(KST, UTC+9) 기준으로 기록합니다.

const REASONS = ['질병', '병원 진료', '가정 사정', '학교 행사·대회', '기타'];
const RETURN_METHODS = ['보호자 동반', '단독 귀가', '기타'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // 교문 확인용 QR 페이지: /v/<id> → verify.html
      if (path.startsWith('/v/')) {
        return env.ASSETS.fetch(new Request(new URL('/verify', url), request));
      }
      if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);

      const route = path.slice(4); // "/..." 부분
      const method = request.method;

      // ── 공개 API ───────────────────────────────
      if (route === '/config' && method === 'GET') {
        return json({ schoolName: env.SCHOOL_NAME || '학교', reasons: REASONS, returnMethods: RETURN_METHODS, today: kstNow().date });
      }
      let m = route.match(/^\/verify\/([A-Za-z0-9_-]{8,64})$/);
      if (m && method === 'GET') return verify(env, m[1]);

      // ── 이하 관리자 PIN 필요 ─────────────────────
      if (!isAuthorized(request, env)) return json({ error: 'PIN이 올바르지 않습니다.' }, 401);

      if (route === '/auth' && method === 'POST') return json({ ok: true });
      if (route === '/leaves' && method === 'POST') return createLeave(request, env);
      if (route === '/leaves' && method === 'GET') return listLeaves(url, env);
      if (route === '/stats' && method === 'GET') return stats(url, env);

      m = route.match(/^\/leaves\/([A-Za-z0-9_-]+)$/);
      if (m && method === 'GET') return getLeave(env, m[1]);
      m = route.match(/^\/leaves\/([A-Za-z0-9_-]+)\/(print|cancel)$/);
      if (m && method === 'POST') {
        return m[2] === 'print' ? markPrinted(env, m[1]) : cancelLeave(request, env, m[1]);
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: err.message || '서버 오류' }, err.status || 500);
    }
  },
};

// ── 유틸 ────────────────────────────────────────
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function httpError(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function isAuthorized(request, env) {
  const pin = env.ADMIN_PIN;
  if (!pin) return false; // PIN 미설정 시 관리자 API 잠금
  const header = request.headers.get('authorization') || '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (given.length !== pin.length) return false;
  let diff = 0;
  for (let i = 0; i < pin.length; i++) diff |= pin.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

function kstNow() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s) => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
function int(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw httpError(`${label}을(를) 확인해 주세요.`);
  return n;
}

function rangeFrom(url) {
  const today = kstNow().date;
  const from = isDate(url.searchParams.get('from')) ? url.searchParams.get('from') : today;
  const to = isDate(url.searchParams.get('to')) ? url.searchParams.get('to') : today;
  return from <= to ? { from, to } : { from: to, to: from };
}

// ── 핸들러 ──────────────────────────────────────
async function createLeave(request, env) {
  const b = await request.json().catch(() => ({}));
  const now = kstNow();

  const rec = {
    id: randomId(),
    leave_date: isDate(b.leave_date) ? b.leave_date : now.date,
    leave_time: isTime(b.leave_time) ? b.leave_time : now.time,
    grade: int(b.grade, 1, 6, '학년'),
    class_no: int(b.class_no, 1, 30, '반'),
    student_no: int(b.student_no, 1, 60, '번호'),
    name: str(b.name, 30),
    reason_type: REASONS.includes(b.reason_type) ? b.reason_type : '기타',
    reason_detail: str(b.reason_detail, 300),
    guardian_name: str(b.guardian_name, 30),
    guardian_relation: str(b.guardian_relation, 20),
    guardian_contacted: b.guardian_contacted ? 1 : 0,
    return_method: RETURN_METHODS.includes(b.return_method) ? b.return_method : '',
    teacher: str(b.teacher, 30),
    note: str(b.note, 300),
    created_at: new Date().toISOString(),
  };
  if (!rec.name) throw httpError('학생 이름을 입력해 주세요.');
  if (!rec.teacher) throw httpError('확인 교사 이름을 입력해 주세요.');

  // 발급번호: 날짜별 일련번호. UNIQUE 충돌 시 재시도.
  const prefix = rec.leave_date.replace(/-/g, '');
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await env.DB.prepare(
      "SELECT COALESCE(MAX(CAST(substr(serial, 10) AS INTEGER)), 0) AS n FROM leaves WHERE serial LIKE ?1 || '-%'"
    ).bind(prefix).first();
    rec.serial = `${prefix}-${String(row.n + 1 + attempt).padStart(3, '0')}`;
    try {
      const cols = Object.keys(rec);
      await env.DB.prepare(
        `INSERT INTO leaves (${cols.join(',')}) VALUES (${cols.map((_, i) => '?' + (i + 1)).join(',')})`
      ).bind(...cols.map((c) => rec[c])).run();
      return json({ ...rec, printed_count: 0, canceled: 0, cancel_reason: '' }, 201);
    } catch (e) {
      if (!String(e.message).includes('UNIQUE')) throw e;
    }
  }
  throw httpError('발급번호 생성에 실패했습니다. 다시 시도해 주세요.', 503);
}

async function listLeaves(url, env) {
  const { from, to } = rangeFrom(url);
  const where = ['leave_date BETWEEN ?1 AND ?2'];
  const params = [from, to];
  const q = str(url.searchParams.get('q'), 30);
  if (q) {
    params.push(`%${q}%`);
    where.push(`(name LIKE ?${params.length} OR reason_detail LIKE ?${params.length} OR teacher LIKE ?${params.length} OR serial LIKE ?${params.length})`);
  }
  const grade = Number(url.searchParams.get('grade'));
  if (Number.isInteger(grade) && grade > 0) { params.push(grade); where.push(`grade = ?${params.length}`); }
  const reason = url.searchParams.get('reason');
  if (REASONS.includes(reason)) { params.push(reason); where.push(`reason_type = ?${params.length}`); }
  if (url.searchParams.get('includeCanceled') !== '1') where.push('canceled = 0');

  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 500, 1), 5000);
  const { results } = await env.DB.prepare(
    `SELECT * FROM leaves WHERE ${where.join(' AND ')} ORDER BY leave_date DESC, leave_time DESC, serial DESC LIMIT ${limit}`
  ).bind(...params).all();
  return json({ from, to, items: results });
}

async function getLeave(env, id) {
  const row = await env.DB.prepare('SELECT * FROM leaves WHERE id = ?1').bind(id).first();
  return row ? json(row) : json({ error: '기록을 찾을 수 없습니다.' }, 404);
}

async function markPrinted(env, id) {
  await env.DB.prepare('UPDATE leaves SET printed_count = printed_count + 1 WHERE id = ?1').bind(id).run();
  return json({ ok: true });
}

async function cancelLeave(request, env, id) {
  const b = await request.json().catch(() => ({}));
  const res = await env.DB.prepare('UPDATE leaves SET canceled = 1, cancel_reason = ?2 WHERE id = ?1')
    .bind(id, str(b.reason, 200)).run();
  return res.meta.changes ? json({ ok: true }) : json({ error: '기록을 찾을 수 없습니다.' }, 404);
}

async function verify(env, id) {
  const row = await env.DB.prepare(
    'SELECT serial, leave_date, leave_time, grade, class_no, student_no, name, teacher, return_method, canceled FROM leaves WHERE id = ?1'
  ).bind(id).first();
  if (!row) return json({ status: 'not_found' }, 404);
  const today = kstNow().date;
  const status = row.canceled ? 'canceled' : row.leave_date === today ? 'valid' : row.leave_date > today ? 'future' : 'expired';
  return json({ status, today, ...row });
}

async function stats(url, env) {
  const { from, to } = rangeFrom(url);
  const base = 'FROM leaves WHERE canceled = 0 AND leave_date BETWEEN ?1 AND ?2';
  const q = (sql) => env.DB.prepare(sql).bind(from, to);

  const [total, byDay, byReason, byGrade, byHour, repeaters, today] = await env.DB.batch([
    q(`SELECT COUNT(*) AS n, COUNT(DISTINCT leave_date) AS days, SUM(guardian_contacted) AS contacted ${base}`),
    q(`SELECT leave_date AS k, COUNT(*) AS n ${base} GROUP BY leave_date ORDER BY leave_date`),
    q(`SELECT reason_type AS k, COUNT(*) AS n ${base} GROUP BY reason_type ORDER BY n DESC`),
    q(`SELECT grade AS k, COUNT(*) AS n ${base} GROUP BY grade ORDER BY grade`),
    q(`SELECT CAST(substr(leave_time, 1, 2) AS INTEGER) AS k, COUNT(*) AS n ${base} GROUP BY k ORDER BY k`),
    q(`SELECT grade, class_no, student_no, name, COUNT(*) AS n, MAX(leave_date) AS last ${base}
       GROUP BY grade, class_no, student_no, name HAVING n >= 2 ORDER BY n DESC, last DESC LIMIT 10`),
    env.DB.prepare('SELECT COUNT(*) AS n FROM leaves WHERE canceled = 0 AND leave_date = ?1').bind(kstNow().date),
  ]);

  const t = total.results[0];
  return json({
    from, to,
    total: t.n,
    activeDays: t.days,
    guardianContacted: t.contacted || 0,
    today: today.results[0].n,
    byDay: byDay.results,
    byReason: byReason.results,
    byGrade: byGrade.results,
    byHour: byHour.results,
    repeaters: repeaters.results,
  });
}
