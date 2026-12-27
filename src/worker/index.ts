import { ensureSchema } from './schema'; import { KINDS, inspect, effects, remove, restore, purge, sweep, Entry, Item } from './trash';
import { Env, Err, bad, need, forbid, sha, token, normName, answerOk, score, checkQuestions, Q, Cell, zero, add, stats, suppress } from './lib';

interface User { id: string; email: string; name: string; position: string | null; teacher_id: string | null; must_change: number; roles: { id: string; name: string; grants: Record<string, string[]>; departments: string[] | null }[] }
type Ctx = { req: Request; env: Env; db: D1Database; url: URL; p: string[]; body: any; me: User; now: number; ip: string };
const SHARED = new Set(['master', 'forms', 'users', 'audit']); // ของกลาง ไม่ผูกฝ่าย
const MIN15 = 15 * 60e3;
const str = (x: unknown, max = 300) => { const s = String(x ?? '').trim(); need(s.length <= max, 'ข้อความยาวเกินไป'); return s; };
const orNull = (x: unknown) => str(x) || null;
const json = (d: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const rows = async <T = any>(s: D1PreparedStatement) => (await s.all<T>()).results;

// ---------- สิทธิ์ ----------
function can(u: User, res: string, act: string, depts?: (string | null)[]): boolean {
  return u.roles.some(r => r.grants[res]?.includes(act) && (!r.departments || SHARED.has(res) || depts === undefined || depts.some(d => d && r.departments!.includes(d))));
}
const must = (u: User, res: string, act: string, depts?: (string | null)[]) => need(can(u, res, act, depts), forbid());
const orgWide = (u: User, res: string, act: string) => u.roles.some(r => r.grants[res]?.includes(act) && !r.departments);
const audit = (c: Ctx, action: string, detail: unknown = null) => c.db.prepare(`INSERT INTO audit (at, user_id, user_name, action, detail) VALUES (?,?,?,?,?)`).bind(c.now, c.me?.id ?? null, c.me?.name ?? null, action, detail === null ? null : JSON.stringify(detail).slice(0, 4000));

async function loadUser(db: D1Database, id: string, now: number): Promise<User | null> {
  const u = await db.prepare(`SELECT id,email,name,position,teacher_id,must_change FROM users WHERE id=? AND suspended=0`).bind(id).first<any>();
  if (!u) return null;
  u.roles = (await rows(db.prepare(`SELECT r.id,r.name,r.grants,ur.departments FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=? AND (ur.expires IS NULL OR ur.expires>?)`).bind(id, now))).map(r => ({ ...r, grants: JSON.parse(r.grants), departments: r.departments ? JSON.parse(r.departments) : null }));
  return u;
}
const cookie = (v: string, age: number) => ({ 'set-cookie': `__Host-dnr=${v}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}` });
async function locked(db: D1Database, keys: [string, number][], now: number) {
  for (const [k, max] of keys) { const f = await db.prepare(`SELECT n FROM fails WHERE key=? AND since>?`).bind(k, now - MIN15).first<{ n: number }>(); if (f && f.n >= max) return true; }
  return false;
}
const fail = (db: D1Database, keys: [string, number][], now: number) => db.batch(keys.map(([k]) => db.prepare(`INSERT INTO fails VALUES (?1,1,?2) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN since>?3 THEN n+1 ELSE 1 END, since=CASE WHEN since>?3 THEN since ELSE ?2 END`).bind(k, now, now - MIN15)));
// รหัสผ่านถูกยืดด้วย PBKDF2 ในเบราว์เซอร์แล้ว เซิร์ฟเวอร์ไม่เห็นรหัสจริง
const keyOk = (k: unknown): k is string => typeof k === 'string' && /^[0-9a-f]{64}$/.test(k);
const hashKey = async (key: string) => { const salt = token(); return { salt, hash: await sha(salt + key) }; };
const mailOf = (x: unknown) => { const e = str(x, 120).toLowerCase(); need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), 'อีเมลไม่ถูกต้อง'); return e; };
async function openSession(c: Ctx, userId: string) {
  const t = token(); await c.db.batch([c.db.prepare(`DELETE FROM sessions WHERE expires<?`).bind(c.now), c.db.prepare(`INSERT INTO sessions VALUES (?,?,?)`).bind(await sha(t), userId, c.now + 12 * 3600e3)]);
  return cookie(t, 12 * 3600);
}

// ---------- นักเรียน ----------
const live = (x: any, now: number) => x.status === 'scheduled' && now >= x.opens && now < x.closes;
async function evSession(c: Ctx) {
  const t = c.req.headers.get('x-ev') ?? '';
  const s = /^[0-9a-f]{64}$/.test(t) ? await c.db.prepare(`SELECT * FROM ev_sessions WHERE hash=? AND expires>?`).bind(await sha(t), c.now).first<any>() : null;
  need(s, new Err(401, 'session', 'หมดเวลาแล้ว กรุณากรอกข้อมูลเข้าใหม่')); return s;
}
const myTargets = (c: Ctx, s: any) => rows(c.db.prepare(`SELECT t.id, t.snap FROM targets t JOIN members m ON m.campaign_id=t.campaign_id AND m.group_id=t.group_id AND m.student_id=? WHERE t.campaign_id=?`).bind(s.student_id, s.campaign_id));
async function student(c: Ctx): Promise<Response> {
  const { db, now, p, body } = c, route = `${c.req.method} ${p[1] ?? ''}`;
  if (route === 'GET info') {
    const x = await db.prepare(`SELECT name,status,opens,closes FROM campaigns WHERE token=? AND status NOT IN ('draft','trash')`).bind(p[2] ?? '').first<any>();
    need(x, new Err(404, 'link_invalid', 'ลิงก์นี้ใช้ไม่ได้ กรุณาขอลิงก์ใหม่จากผู้ดูแล'));
    const set = JSON.parse((await db.prepare(`SELECT v FROM meta WHERE k='settings'`).first<any>()).v);
    return json({ name: x.name, opens: x.opens, closes: x.closes, state: live(x, now) ? 'open' : x.status === 'scheduled' && now < x.opens ? 'soon' : 'closed', org: set.org, logo: set.logo });
  }
  if (route === 'POST start') {
    const x = await db.prepare(`SELECT id,status,opens,closes FROM campaigns WHERE token=?`).bind(String(body.token ?? '')).first<any>();
    need(x && live(x, now), new Err(409, 'not_open', 'แบบประเมินนี้ไม่ได้เปิดรับคำตอบในขณะนี้'));
    const code = String(body.code ?? '').trim().toUpperCase().slice(0, 40), keys: [string, number][] = [[`c:${x.id}:${code}`, 5], [`i:${x.id}:${c.ip}`, 60]];
    need(!(await locked(db, keys, now)), new Err(429, 'locked', 'กรอกข้อมูลผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่'));
    const s = await db.prepare(`SELECT id,first,last FROM students WHERE code=? AND active=1 AND EXISTS (SELECT 1 FROM members m WHERE m.campaign_id=? AND m.student_id=students.id)`).bind(code, x.id).first<any>();
    if (!s || !code || normName(s.first) !== normName(body.first) || normName(s.last) !== normName(body.last)) { await fail(db, keys, now); throw new Err(401, 'identity', 'รหัสหรือชื่อไม่ตรงกับทะเบียน กรุณาตรวจอีกครั้ง'); }
    need(!(await db.prepare(`SELECT 1 FROM participations WHERE campaign_id=? AND student_id=?`).bind(x.id, s.id).first()), new Err(409, 'already_submitted', 'นักเรียนส่งแบบประเมินนี้เรียบร้อยแล้ว'));
    const t = token(); await db.prepare(`INSERT INTO ev_sessions (hash,campaign_id,student_id,expires) VALUES (?,?,?,?)`).bind(await sha(t), x.id, s.id, Math.min(now + 12 * 3600e3, x.closes)).run();
    return json({ session: t });
  }
  const s = await evSession(c);
  if (route === 'GET form') {
    const [x, st, ts] = await Promise.all([db.prepare(`SELECT name,closes,questions FROM campaigns WHERE id=?`).bind(s.campaign_id).first<any>(), db.prepare(`SELECT first FROM students WHERE id=?`).bind(s.student_id).first<any>(), myTargets(c, s)]);
    return json({ name: x.name, closes: x.closes, first: st.first, questions: JSON.parse(x.questions).map(({ id, text, type, required, options, allow_na }: Q) => ({ id, text, type, required, options, allow_na })), draft: JSON.parse(s.draft), targets: ts.map(t => { const n = JSON.parse(t.snap); return { id: t.id, teacher: n.teacher, photo: n.photo, subject: n.subject, group: n.group }; }).sort((a, b) => (a.subject + a.teacher).localeCompare(b.subject + b.teacher, 'th')) });
  }
  if (route === 'PUT draft') {
    const d = JSON.stringify(body.items ?? {}); need(d.length < 200_000 && d.startsWith('{'), 'ข้อมูลไม่ถูกต้อง');
    await db.prepare(`UPDATE ev_sessions SET draft=? WHERE hash=?`).bind(d, s.hash).run(); return json({ ok: true });
  }
  if (route === 'POST submit') {
    const x = await db.prepare(`SELECT status,opens,closes,questions FROM campaigns WHERE id=?`).bind(s.campaign_id).first<any>();
    need(live(x, now), new Err(409, 'not_open', 'ปิดรับแบบประเมินแล้ว'));
    const qs: Q[] = JSON.parse(x.questions), items = body.items, ts = await myTargets(c, s);
    need(items && typeof items === 'object' && ts.length && Object.keys(items).length <= ts.length, 'ข้อมูลไม่ถูกต้อง');
    const out = ts.map(t => {
      const it = items[t.id], inc = () => new Err(400, 'incomplete', 'ยังตอบไม่ครบ', { target: t.id }); need(it && typeof it === 'object', inc());
      if (it.never === true) return { t: t.id, never: 1, score: null, a: {} };
      const a = it.answers; need(a && typeof a === 'object' && !Array.isArray(a) && qs.every(q => answerOk(q, a[q.id])), inc());
      const clean = Object.fromEntries(qs.filter(q => a[q.id] !== undefined && a[q.id] !== null && a[q.id] !== '').map(q => [q.id, typeof a[q.id] === 'string' ? a[q.id].trim() : a[q.id]]));
      return { t: t.id, never: 0, score: score(qs, clean), a: clean };
    });
    need(Object.keys(items).every(k => ts.some(t => t.id === k)), 'ข้อมูลไม่ถูกต้อง');
    // batch เป็น transaction เดียว: PRIMARY KEY ของ participations กันส่งซ้ำ และเงื่อนไข WHERE กันชนกับการปิดรอบ
    try {
      const r = await db.batch([
        db.prepare(`INSERT INTO participations SELECT id, ? FROM campaigns WHERE id=? AND status='scheduled' AND closes>?`).bind(s.student_id, s.campaign_id, now),
        db.prepare(`INSERT INTO responses SELECT ?1, json_extract(value,'$.t'), lower(hex(randomblob(16))), json_extract(value,'$.never'), json_extract(value,'$.score'), json_extract(value,'$.a') FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM participations WHERE campaign_id=?1 AND student_id=?3)`).bind(s.campaign_id, JSON.stringify(out), s.student_id),
        db.prepare(`DELETE FROM ev_sessions WHERE campaign_id=? AND student_id=?`).bind(s.campaign_id, s.student_id),
      ]);
      need(r[0].meta.changes > 0, new Err(409, 'not_open', 'ปิดรับแบบประเมินแล้ว'));
    } catch (e) { if (e instanceof Err) throw e; if (/UNIQUE|constraint/i.test(String(e))) throw new Err(409, 'already_submitted', 'นักเรียนส่งแบบประเมินนี้เรียบร้อยแล้ว'); throw e; }
    return json({ ok: true });
  }
  throw new Err(404, 'not_found', 'ไม่พบรายการ');
}

// ---------- ข้อมูลพื้นฐาน ----------
const MASTER: Record<string, string[]> = { branches: ['name'], departments: ['name'], terms: ['name'], subjects: ['name', 'subject_group'], programs: ['name', 'audience', 'mode', 'department_id'], groups: ['name', 'branch_id', 'term_id', 'program_id', 'cohort', 'phase'] };
const REQ: Record<string, string[]> = { groups: ['name', 'branch_id', 'term_id'], programs: ['name', 'audience'] };
async function save(c: Ctx, table: string, fields: string[], id: string | null, src: any, req: string[]) {
  const vals = fields.map(f => orNull(src[f])); req.forEach(f => need(vals[fields.indexOf(f)] !== null, 'กรอกข้อมูลที่จำเป็นให้ครบ'));
  const active = src.active === false || src.active === 0 ? 0 : 1, nid = id ?? crypto.randomUUID();
  const before = id ? await c.db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first() : null; if (id) need(before, new Err(404, 'not_found', 'ไม่พบรายการ'));
  const st = id ? c.db.prepare(`UPDATE ${table} SET ${fields.map(f => f + '=?').join(',')}, active=? WHERE id=?`).bind(...vals, active, id) : c.db.prepare(`INSERT INTO ${table} (${fields.join(',')},active,id) VALUES (${fields.map(() => '?').join(',')},?,?)`).bind(...vals, active, nid);
  await c.db.batch([st, audit(c, `${table}.${id ? 'edit' : 'create'}`, { id: nid, before, after: Object.fromEntries(fields.map((f, i) => [f, vals[i]])) })]);
  return nid;
}
const T_FIELDS = ['code', 'prefix', 'first', 'last', 'nickname', 'department_id', 'type', 'email', 'phone', 'note'];
const tDepts = `(SELECT json_group_array(d) FROM (SELECT t.department_id d UNION SELECT department_id FROM teacher_departments WHERE teacher_id=t.id))`;
const teacherRow = async (c: Ctx, id: string) => { const t = await c.db.prepare(`SELECT t.*, ${tDepts} depts FROM teachers t WHERE id=?`).bind(id).first<any>(); need(t, new Err(404, 'not_found', 'ไม่พบผู้สอน')); t.depts = JSON.parse(t.depts); return t; };
const gDept = `(SELECT p.department_id FROM programs p WHERE p.id=g.program_id)`;
const groupDepts = async (c: Ctx, ids: string[]) => new Map((await rows(c.db.prepare(`SELECT g.id, ${gDept} d FROM groups g WHERE g.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)))).map(r => [r.id, r.d as string | null]));

// ---------- รอบประเมิน ----------
const campaign = async (c: Ctx, id: string) => { const x = await c.db.prepare(`SELECT * FROM campaigns WHERE id=?`).bind(id).first<any>(); need(x && x.status !== 'trash' && (x.approver_id === c.me.id || can(c.me, 'campaigns', 'view', [x.department_id])), new Err(404, 'not_found', 'ไม่พบรอบประเมิน')); return x; };
const cells = async (c: Ctx, id: string) => (await rows(c.db.prepare(`SELECT * FROM targets WHERE campaign_id=?`).bind(id))).map(t => ({ id: t.id, teacher_id: t.teacher_id as string, group_id: t.group_id as string, snap: JSON.parse(t.snap), cell: { eligible: t.eligible ?? 0, never: t.never ?? 0, n: t.n ?? 0, sum: t.sum ?? 0, ss: t.ss ?? 0, hist: JSON.parse(t.hist ?? '{}') } as Cell }));
const DONE = ['under_review', 'approved', 'published', 'archived'], OUT = ['published', 'archived'];

async function finalize(c: Ctx, x: any) {
  need(['scheduled', 'finalizing'].includes(x.status) && c.now >= x.closes, new Err(409, 'state', 'ต้องถึงเวลาปิดประเมินก่อน'));
  const id = x.id, qs: Q[] = JSON.parse(x.questions), texts = qs.filter(q => q.type === 'short' || q.type === 'long').map(q => q.id);
  // เปลี่ยนสถานะก่อน คำตอบใหม่เข้าไม่ได้อีก แล้วจึงนับ
  const st = await c.db.prepare(`UPDATE campaigns SET status='finalizing' WHERE id=? AND status IN ('scheduled','finalizing') AND closes<=?`).bind(id, c.now).run(); need(st.meta.changes, new Err(409, 'state', 'มีผู้กำลังรวมคะแนนอยู่'));
  try {
    const h = await rows(c.db.prepare(`SELECT target_id t, k, v, count(*) n FROM (SELECT r.target_id, a.key k, CASE WHEN a.type='array' THEN m.value ELSE a.value END v FROM responses r, json_each(r.answers) a LEFT JOIN json_each(CASE WHEN a.type='array' THEN a.value ELSE '[0]' END) m WHERE r.campaign_id=? AND r.never=0 AND a.key NOT IN (SELECT value FROM json_each(?))) GROUP BY 1,2,3`).bind(id, JSON.stringify(texts)));
    const hist: Record<string, any> = {}; for (const r of h) ((hist[r.t] ??= {})[r.k] ??= {})[String(r.v)] = r.n;
    await c.db.batch([
      c.db.prepare(`UPDATE targets SET eligible=(SELECT count(*) FROM members m WHERE m.campaign_id=targets.campaign_id AND m.group_id=targets.group_id), never=(SELECT count(*) FROM responses r WHERE r.campaign_id=targets.campaign_id AND r.target_id=targets.id AND r.never=1), (n,sum,ss)=(SELECT count(score), coalesce(sum(score),0), coalesce(sum(score*score),0) FROM responses r WHERE r.campaign_id=targets.campaign_id AND r.target_id=targets.id), hist=coalesce((SELECT value FROM json_each(?2) WHERE key=targets.id),'{}') WHERE campaign_id=?1`).bind(id, JSON.stringify(hist)),
      c.db.prepare(`DELETE FROM feedback WHERE campaign_id=?`).bind(id),
      c.db.prepare(`INSERT INTO feedback SELECT lower(hex(randomblob(16))), r.campaign_id, r.target_id, a.key, a.value, 'pending' FROM responses r, json_each(r.answers) a WHERE r.campaign_id=? AND a.key IN (SELECT value FROM json_each(?)) AND a.value NOT IN ('','na')`).bind(id, JSON.stringify(texts)),
      c.db.prepare(`DELETE FROM ev_sessions WHERE campaign_id=?`).bind(id),
      c.db.prepare(`UPDATE campaigns SET status='under_review' WHERE id=?`).bind(id), audit(c, 'campaigns.finalize', { id }),
    ]);
  } catch (e) { await c.db.prepare(`UPDATE campaigns SET status='scheduled' WHERE id=? AND status='finalizing'`).bind(id).run(); throw e; }
}
const gName = `coalesce(g.name,(SELECT json_extract(t.snap,'$.group') FROM targets t WHERE t.campaign_id=m.campaign_id AND t.group_id=m.group_id LIMIT 1),'ห้องที่ถูกลบ')`;
async function campaigns(c: Ctx): Promise<Response> {
  const { db, me, p, body, now } = c, m = c.req.method, id = p[1], act = p[2];
  if (!id && m === 'GET') return json((await rows(db.prepare(`SELECT x.id,x.name,x.term_id,x.department_id,x.form_id,x.opens,x.closes,x.min_n,x.status,x.approver_id,x.approver_title,x.approved_name,x.approved_title,x.approved_at,x.token,x.group_ids,u.name approver_name,(SELECT count(DISTINCT student_id) FROM members WHERE campaign_id=x.id) eligible,(SELECT count(*) FROM participations WHERE campaign_id=x.id) submitted,(SELECT count(*) FROM feedback WHERE campaign_id=x.id AND state='pending') pending FROM campaigns x LEFT JOIN users u ON u.id=x.approver_id WHERE x.status<>'trash' ORDER BY x.opens DESC`))).filter(x => x.approver_id === me.id || can(me, 'campaigns', 'view', [x.department_id])).map(x => ({ ...x, group_ids: JSON.parse(x.group_ids) })));
  if ((!id && m === 'POST') || (id && !act && m === 'PUT')) {
    const old = id ? await campaign(c, id) : null; if (old) { must(me, 'campaigns', 'edit', [old.department_id]); need(old.status === 'draft', new Err(409, 'state', 'แก้ได้เฉพาะรอบที่เป็นร่าง')); }
    must(me, 'campaigns', id ? 'edit' : 'create', [body.department_id]);
    const opens = Number(body.opens), closes = Number(body.closes), min = Number(body.min_n ?? 5); need(opens && closes > opens, 'เวลาปิดต้องอยู่หลังเวลาเปิด'); need(Number.isInteger(min) && min >= 3, 'จำนวนผู้ตอบขั้นต่ำต้องไม่น้อยกว่า 3');
    const v = [str(body.name), str(body.term_id), str(body.department_id), str(body.form_id), opens, closes, min, orNull(body.approver_id), orNull(body.approver_title), JSON.stringify([...new Set((body.group_ids ?? []).map(String))])]; need(v[0] && v[1] && v[3], 'กรอกข้อมูลที่จำเป็นให้ครบ');
    const nid = id ?? crypto.randomUUID();
    await db.batch([id ? db.prepare(`UPDATE campaigns SET name=?,term_id=?,department_id=?,form_id=?,opens=?,closes=?,min_n=?,approver_id=?,approver_title=?,group_ids=? WHERE id=? AND status='draft'`).bind(...v, id) : db.prepare(`INSERT INTO campaigns (name,term_id,department_id,form_id,opens,closes,min_n,approver_id,approver_title,group_ids,id,token,created_by) VALUES (${'?,'.repeat(12)}?)`).bind(...v, nid, token().slice(0, 32), me.id), audit(c, `campaigns.${id ? 'edit' : 'create'}`, { id: nid, name: v[0] })]);
    return json({ id: nid });
  }
  const x = await campaign(c, id), edit = () => must(me, 'campaigns', 'edit', [x.department_id]);
  if (!act && m === 'DELETE') return json(await drop(c, 'campaigns', [id], body.confirm));
  if (act === 'schedule' && m === 'POST') {
    edit(); need(x.status === 'draft', new Err(409, 'state', 'รอบนี้เปิดไปแล้ว')); need(x.closes > now, 'เวลาปิดประเมินผ่านไปแล้ว');
    need(x.approver_id && await db.prepare(`SELECT 1 FROM users WHERE id=? AND suspended=0`).bind(x.approver_id).first(), 'ต้องระบุผู้รับรองผลก่อนเปิดรอบ');
    const gs = x.group_ids; need(gs !== '[]', 'ยังไม่ได้เลือกห้องเรียนหรือกลุ่มเรียน');
    const gap = await rows(db.prepare(`SELECT g.name, EXISTS(SELECT 1 FROM assignments a JOIN teachers t ON t.id=a.teacher_id AND t.active=1 WHERE a.group_id=g.id) t, EXISTS(SELECT 1 FROM enrollments e JOIN students s ON s.id=e.student_id AND s.active=1 WHERE e.group_id=g.id) s FROM groups g WHERE g.id IN (SELECT value FROM json_each(?))`).bind(gs));
    const _ = need(gap.length === JSON.parse(gs).length, 'มีห้องที่ถูกลบไปแล้วอยู่ในรอบนี้ ให้กดแก้ไขแล้วเลือกห้องใหม่'), noT = gap.filter(g => !g.t).map(g => g.name), noS = gap.filter(g => !g.s).map(g => g.name); need(!noT.length, `ยังไม่มีผู้สอน: ${noT.join(', ')}`); need(!noS.length, `ยังไม่มีนักเรียน: ${noS.join(', ')}`);
    const f = await db.prepare(`SELECT questions FROM forms WHERE id=?`).bind(x.form_id).first<any>(), set = JSON.parse((await db.prepare(`SELECT v FROM meta WHERE k='settings'`).first<any>()).v); need(f, 'ไม่พบแบบประเมิน');
    await db.batch([
      db.prepare(`UPDATE campaigns SET status='scheduled', questions=?, rubric=? WHERE id=? AND status='draft'`).bind(f.questions, JSON.stringify(set.rubric), id),
      db.prepare(`DELETE FROM members WHERE campaign_id=?`).bind(id), db.prepare(`DELETE FROM targets WHERE campaign_id=?`).bind(id),
      db.prepare(`INSERT INTO members SELECT ?1, e.group_id, e.student_id FROM enrollments e JOIN students s ON s.id=e.student_id AND s.active=1 WHERE e.group_id IN (SELECT value FROM json_each(?2))`).bind(id, gs),
      db.prepare(`INSERT INTO targets (id,campaign_id,group_id,teacher_id,snap) SELECT lower(hex(randomblob(16))), ?1, a.group_id, a.teacher_id, json_object('teacher', trim(coalesce(t.prefix,'')||t.first||' '||t.last), 'photo', t.photo, 'code', t.code, 'subject', s.name, 'subject_group', s.subject_group, 'group', g.name, 'department_id', t.department_id, 'department', d.name, 'branch', b.name, 'program', p.name, 'audience', p.audience) FROM assignments a JOIN teachers t ON t.id=a.teacher_id AND t.active=1 JOIN departments d ON d.id=t.department_id JOIN subjects s ON s.id=a.subject_id JOIN groups g ON g.id=a.group_id JOIN branches b ON b.id=g.branch_id LEFT JOIN programs p ON p.id=g.program_id WHERE a.group_id IN (SELECT value FROM json_each(?2))`).bind(id, gs),
      audit(c, 'campaigns.schedule', { id, name: x.name }),
    ]);
    return json({ ok: true });
  }
  if (act === 'unschedule' && m === 'POST') { edit(); need(x.status === 'scheduled' && now < x.opens, new Err(409, 'state', 'กลับเป็นร่างได้เฉพาะก่อนเวลาเปิด')); await db.batch([db.prepare(`UPDATE campaigns SET status='draft' WHERE id=? AND status='scheduled' AND opens>?`).bind(id, now), audit(c, 'campaigns.unschedule', { id })]); return json({ ok: true }); }
  if (act === 'closes' && m === 'POST') { edit(); const t = body.now ? now : Number(body.closes); need(x.status === 'scheduled' && t > x.opens, new Err(409, 'state', 'เปลี่ยนเวลาปิดได้เฉพาะรอบที่ยังไม่รวมคะแนน')); await db.batch([db.prepare(`UPDATE campaigns SET closes=? WHERE id=? AND status='scheduled'`).bind(t, id), db.prepare(`UPDATE ev_sessions SET expires=min(expires,?) WHERE campaign_id=?`).bind(t, id), audit(c, 'campaigns.closes', { id, from: x.closes, to: t })]); return json({ ok: true }); }
  if (act === 'approver' && m === 'POST') { edit(); need(['draft', 'scheduled', 'under_review'].includes(x.status), new Err(409, 'state', 'รับรองแล้ว เปลี่ยนผู้รับรองไม่ได้')); need(await db.prepare(`SELECT 1 FROM users WHERE id=? AND suspended=0`).bind(str(body.approver_id)).first(), 'ไม่พบบัญชีผู้รับรอง'); await db.batch([db.prepare(`UPDATE campaigns SET approver_id=?, approver_title=? WHERE id=?`).bind(body.approver_id, orNull(body.approver_title), id), audit(c, 'campaigns.approver', { id, from: x.approver_id, to: body.approver_id })]); return json({ ok: true }); }
  if (act === 'progress') {
    must(me, 'progress', 'view', [x.department_id]);
    return json(await rows(db.prepare(`SELECT m.group_id id, ${gName} name, b.name branch, p.name program, count(*) eligible, count(pt.student_id) submitted, sum(pt.student_id IS NULL AND EXISTS(SELECT 1 FROM ev_sessions s WHERE s.campaign_id=m.campaign_id AND s.student_id=m.student_id)) doing FROM members m LEFT JOIN groups g ON g.id=m.group_id LEFT JOIN branches b ON b.id=g.branch_id LEFT JOIN programs p ON p.id=g.program_id LEFT JOIN participations pt ON pt.campaign_id=m.campaign_id AND pt.student_id=m.student_id WHERE m.campaign_id=? GROUP BY m.group_id ORDER BY 2`).bind(id)));
  }
  if (act === 'nonrespondents') { must(me, 'nonrespondents', 'view', [x.department_id]); await audit(c, 'nonrespondents.view', { id }).run(); return json(await rows(db.prepare(`SELECT m.group_id, ${gName} "group", b.name branch, p.name program, s.code, s.prefix, s.first, s.last, s.school FROM members m JOIN students s ON s.id=m.student_id LEFT JOIN groups g ON g.id=m.group_id LEFT JOIN branches b ON b.id=g.branch_id LEFT JOIN programs p ON p.id=g.program_id WHERE m.campaign_id=?1 AND NOT EXISTS (SELECT 1 FROM participations WHERE campaign_id=?1 AND student_id=m.student_id) ORDER BY 2, s.code`).bind(id))); }
  if (act === 'finalize' && m === 'POST') { edit(); await finalize(c, x); return json({ ok: true }); }
  if (act === 'approve' && m === 'POST') {
    need(x.approver_id === me.id, new Err(403, 'forbidden', 'รับรองได้เฉพาะผู้รับรองที่ระบุไว้ในรอบนี้')); need(x.status === 'under_review', new Err(409, 'state', 'รอบนี้ยังไม่พร้อมรับรอง'));
    need(!(await db.prepare(`SELECT 1 FROM feedback WHERE campaign_id=? AND state='pending' LIMIT 1`).bind(id).first()), new Err(409, 'state', 'ยังตรวจข้อเสนอแนะไม่ครบ'));
    await db.batch([db.prepare(`UPDATE campaigns SET status='approved', approved_name=?, approved_title=?, approved_at=? WHERE id=? AND status='under_review'`).bind(me.name, x.approver_title ?? me.position, now, id), audit(c, 'campaigns.approve', { id })]); return json({ ok: true });
  }
  if (act === 'publish' && m === 'POST') { must(me, 'campaigns', 'publish', [x.department_id]); need(x.status === 'approved', new Err(409, 'state', 'ต้องรับรองผลก่อนเผยแพร่')); await db.batch([db.prepare(`UPDATE campaigns SET status='published' WHERE id=? AND status='approved'`).bind(id), audit(c, 'campaigns.publish', { id })]); return json({ ok: true }); }
  if (act === 'results') {
    need(DONE.includes(x.status), new Err(409, 'state', 'ยังไม่ได้รวมคะแนน')); const qs = JSON.parse(x.questions), rb = JSON.parse(x.rubric), isAp = x.approver_id === me.id, wide = isAp || orgWide(me, 'results', 'view');
    const cs = (await cells(c, id)).filter(t => wide || can(me, 'results', 'view', [t.snap.department_id])); need(cs.length || can(me, 'results', 'view'), forbid());
    const by = c.url.searchParams.get('by') ?? 'teacher', key = (t: any): [string, string] => by === 'teacher' ? [t.teacher_id, t.snap.teacher] : by === 'group' ? [t.group_id, t.snap.group] : [t.snap[by] ?? '-', by === 'audience' ? (t.snap.audience === 'external' ? 'นักเรียนภายนอก' : 'นักเรียนภายใน') : t.snap[by] ?? 'ไม่ระบุ'];
    need(['teacher', 'group', 'department', 'branch', 'program', 'subject', 'subject_group', 'audience'].includes(by), 'มุมมองไม่ถูกต้อง');
    const map = new Map<string, { id: string; name: string; snap: any; cell: Cell }>(), tot = zero(); for (const t of cs) { const [k, n] = key(t); if (!map.has(k)) map.set(k, { id: k, name: n, snap: t.snap, cell: zero() }); add(map.get(k)!.cell, t.cell); add(tot, t.cell); }
    return json({ total: tot.n >= x.min_n ? stats(tot, qs, rb) : null, min_n: x.min_n, rows: suppress([...map.values()], x.min_n).map(r => ({ id: r.id, name: r.name, department: r.snap.department, photo: by === 'teacher' ? r.snap.photo : undefined, hidden: r.hidden, ...(r.hidden ? {} : stats(r.cell, qs, rb)) })).sort((a: any, b: any) => (b.mean ?? -1) - (a.mean ?? -1)) });
  }
  throw new Err(404, 'not_found', 'ไม่พบรายการ');
}
async function teacherReport(c: Ctx, cid: string, tid: string) {
  const x = await c.db.prepare(`SELECT x.*, t.name term FROM campaigns x JOIN terms t ON t.id=x.term_id WHERE x.id=?`).bind(cid).first<any>(); need(x && DONE.includes(x.status), new Err(404, 'not_found', 'ไม่พบผลประเมิน'));
  const cs = (await cells(c, cid)).filter(t => t.teacher_id === tid); need(cs.length, new Err(404, 'not_found', 'ไม่พบผลประเมิน'));
  const self = c.me.teacher_id === tid && OUT.includes(x.status), staff = x.approver_id === c.me.id || can(c.me, 'results', 'view', cs.map(t => t.snap.department_id)); need(self || staff, new Err(404, 'not_found', 'ไม่พบผลประเมิน'));
  const qs: Q[] = JSON.parse(x.questions), rb = JSON.parse(x.rubric), sum = (a: typeof cs) => a.reduce((s, t) => add(s, t.cell), zero()), tot = sum(cs), snap = cs[0].snap, ok = tot.n >= x.min_n;
  const g = new Map<string, { name: string; cell: Cell }>(); for (const t of cs) { const k = t.snap.group + ' · ' + t.snap.subject; if (!g.has(k)) g.set(k, { name: k, cell: zero() }); add(g.get(k)!.cell, t.cell); }
  const sig = (q: string) => JSON.stringify(JSON.parse(q).filter((q: Q) => q.counts === 'quality').map((q: Q) => [q.id, q.text, q.weight, q.options.map(o => o.value)]));
  const hist = (await rows(c.db.prepare(`SELECT x.id, x.name, x.opens, x.questions, x.min_n, sum(t.n) n, sum(t.sum) s FROM targets t JOIN campaigns x ON x.id=t.campaign_id WHERE t.teacher_id=? AND x.status IN ('published','archived') GROUP BY x.id ORDER BY x.opens`).bind(tid))).filter(h => h.n >= h.min_n && sig(h.questions) === sig(x.questions)).map(h => ({ id: h.id, name: h.name, mean: Math.round((h.s / h.n + 1e-9) * 100) / 100, n: h.n }));
  const fb = ok ? await rows(c.db.prepare(`SELECT f.text FROM feedback f JOIN targets t ON t.id=f.target_id WHERE f.campaign_id=? AND t.teacher_id=? AND f.state='approved' ORDER BY f.id`).bind(cid, tid)) : [];
  return json({ campaign: { id: cid, name: x.name, term: x.term, status: x.status, approved_name: x.approved_name, approved_title: x.approved_title, approved_at: x.approved_at, min_n: x.min_n }, teacher: { id: tid, name: snap.teacher, photo: snap.photo, code: snap.code, department: snap.department }, hidden: !ok, stats: ok ? stats(tot, qs, rb) : { n: tot.n, eligible: tot.eligible }, groups: ok ? suppress([...g.values()], x.min_n).map(r => ({ name: r.name, hidden: r.hidden, ...(r.hidden ? {} : (({ questions, ...s }) => s)(stats(r.cell, qs, rb))) })) : [], history: hist, feedback: fb.map(f => f.text) });
}

// ---------- นำเข้า ----------
const errRow = (e: { row: number; msg: string }[], i: number, msg: string) => { e.push({ row: i, msg }); };
async function importRows(c: Ctx): Promise<Response> {
  const { db, body, me } = c, kind = c.p[1], list: any[] = body.rows; need(Array.isArray(list) && list.length && list.length <= 200, 'ส่งได้ครั้งละไม่เกิน 200 แถว');
  const errors: { row: number; msg: string }[] = [], commit = body.commit === true, T = (x: unknown) => String(x ?? '').trim().slice(0, 300);
  if (kind === 'teachers') {
    const deps = new Map((await rows(db.prepare(`SELECT id,name FROM departments`))).map(d => [d.name, d.id])), have = new Map((await rows(db.prepare(`SELECT code,department_id d FROM teachers WHERE code IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(list.map(r => T(r.code)))))).map(r => [r.code, r.d])), seen = new Set<string>(), ok: any[] = [];
    list.forEach((r, i) => { const o = { id: crypto.randomUUID(), code: T(r.code), prefix: T(r.prefix), first: T(r.first), last: T(r.last), nickname: T(r.nickname), dep: deps.get(T(r.department)), type: T(r.type), email: T(r.email), phone: T(r.phone) };
      if (!o.code || !o.first || !o.last) return errRow(errors, i, 'ต้องมีรหัส ชื่อ และนามสกุล'); if (!o.dep) return errRow(errors, i, `ไม่พบฝ่าย "${T(r.department)}"`); if (seen.has(o.code)) return errRow(errors, i, `รหัส ${o.code} ซ้ำในไฟล์`);
      if (!can(me, 'teachers', have.has(o.code) ? 'edit' : 'create', [o.dep]) || (have.has(o.code) && !can(me, 'teachers', 'edit', [have.get(o.code)]))) return errRow(errors, i, 'ไม่มีสิทธิ์ในฝ่ายนี้'); seen.add(o.code); ok.push(o); });
    if (commit && ok.length) await db.batch([db.prepare(`INSERT INTO teachers (id,code,prefix,first,last,nickname,department_id,type,email,phone) SELECT json_extract(value,'$.id'),json_extract(value,'$.code'),nullif(json_extract(value,'$.prefix'),''),json_extract(value,'$.first'),json_extract(value,'$.last'),nullif(json_extract(value,'$.nickname'),''),json_extract(value,'$.dep'),nullif(json_extract(value,'$.type'),''),nullif(json_extract(value,'$.email'),''),nullif(json_extract(value,'$.phone'),'') FROM json_each(?) WHERE true ON CONFLICT(code) DO UPDATE SET prefix=coalesce(excluded.prefix,prefix),first=excluded.first,last=excluded.last,nickname=coalesce(excluded.nickname,nickname),department_id=excluded.department_id,type=coalesce(excluded.type,type),email=coalesce(excluded.email,email),phone=coalesce(excluded.phone,phone)`).bind(JSON.stringify(ok)), audit(c, 'teachers.import', { count: ok.length })]);
    return json({ errors, create: ok.filter(o => !have.has(o.code)).length, update: ok.filter(o => have.has(o.code)).length });
  }
  if (kind === 'students') {
    const gs = await rows(db.prepare(`SELECT g.id,g.name,${gDept} d FROM groups g WHERE g.term_id=? AND g.branch_id=? AND g.active=1`).bind(str(body.term_id), str(body.branch_id))), gm = new Map(gs.map(g => [g.name.replace(/\s/g, ''), g])), have = new Set((await rows(db.prepare(`SELECT code FROM students WHERE code IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(list.map(r => T(r.code).toUpperCase()))))).map(r => r.code)), ok: any[] = [];
    list.forEach((r, i) => { const o = { id: crypto.randomUUID(), code: T(r.code).toUpperCase() || 'EX' + token().slice(0, 8).toUpperCase(), prefix: T(r.prefix), first: T(r.first), last: T(r.last), school: T(r.school), g: gm.get(T(r.group).replace(/\s/g, '')) as any };
      if (!o.first || !o.last) return errRow(errors, i, 'ต้องมีชื่อและนามสกุล'); if (!o.g) return errRow(errors, i, `ไม่พบห้อง/กลุ่ม "${T(r.group)}" ในภาคเรียนและสาขาที่เลือก`); if (!can(me, 'students', have.has(o.code) ? 'edit' : 'create', [o.g.d])) return errRow(errors, i, 'ไม่มีสิทธิ์ในห้องนี้'); ok.push({ ...o, g: o.g.id }); });
    if (commit && ok.length) { const j = JSON.stringify(ok); await db.batch([
      db.prepare(`INSERT INTO students (id,code,prefix,first,last,school) SELECT json_extract(value,'$.id'),json_extract(value,'$.code'),nullif(json_extract(value,'$.prefix'),''),json_extract(value,'$.first'),json_extract(value,'$.last'),nullif(json_extract(value,'$.school'),'') FROM json_each(?) WHERE true ON CONFLICT(code) DO UPDATE SET prefix=coalesce(excluded.prefix,prefix),first=excluded.first,last=excluded.last,school=coalesce(excluded.school,school),active=1`).bind(j),
      db.prepare(`INSERT OR IGNORE INTO enrollments SELECT s.id, json_extract(value,'$.g') FROM json_each(?) JOIN students s ON s.code=json_extract(value,'$.code')`).bind(j), audit(c, 'students.import', { count: ok.length })]); }
    return json({ errors, create: ok.filter(o => !have.has(o.code)).length, update: ok.filter(o => have.has(o.code)).length });
  }
  throw new Err(404, 'not_found', 'ไม่พบรายการ');
}

// ---------- ลบและถังขยะ ----------
const mayDrop = (u: User, kind: string, depts?: string[]) => can(u, KINDS[kind].res, KINDS[kind].act, depts);
async function look(c: Ctx, kind: string, ids: string[]): Promise<Item[]> {
  need(Object.hasOwn(KINDS, kind), 'ประเภทข้อมูลไม่ถูกต้อง'); must(c.me, KINDS[kind].res, KINDS[kind].act); need(ids.length && ids.length <= 200, 'เลือกได้ครั้งละไม่เกิน 200 รายการ');
  const l = await inspect(c.db, kind, ids, c.now); for (const i of l) { if (!mayDrop(c.me, kind, i.depts)) { i.deny = true; i.why = ['ไม่มีสิทธิ์ลบรายการของฝ่ายนี้']; } if (kind === 'users' && i.id === c.me.id) i.why = ['ลบบัญชีของตนเองไม่ได้']; if (i.heavy && ids.length > 1 && !i.why.length) i.why.push('มีคำตอบของนักเรียนแล้ว ต้องลบทีละรอบ'); }
  return l;
}
async function drop(c: Ctx, kind: string, ids: string[], confirm?: unknown) {
  const l = await look(c, kind, ids), ok = l.filter(i => !i.why.length), no = l.filter(i => i.why.length); need(l.length, new Err(404, 'not_found', 'ไม่พบรายการ หรือถูกลบไปแล้ว'));
  if (!ok.length) throw no[0].deny ? forbid() : new Err(409, 'in_use', `ลบ “${no[0].name}” ไม่ได้: ${no[0].why.join(' และ ')}`); need(!ok[0].heavy || confirm === ok[0].name, new Err(409, 'confirm', 'รอบนี้มีคำตอบแล้ว ต้องพิมพ์ชื่อรอบเพื่อยืนยัน'));
  const x = await remove(c.db, kind, ok, c.me.name, c.now); await c.db.batch([...x.st, audit(c, `${kind}.delete`, ok.length === 1 ? { id: ok[0].id, name: ok[0].name } : { count: ok.length, ids: ok.map(i => i.id) })]);
  return { ok: true, trash: x.ids, deleted: ok.length, skipped: no.map(i => ({ id: i.id, name: i.name, why: i.why.join(' และ ') })) };
}
async function trash(c: Ctx): Promise<Response> {
  const { db, me, p, body } = c, m = c.req.method, any = Object.keys(KINDS).filter(k => mayDrop(me, k)); need(any.length, forbid());
  if (m === 'GET') { const l = await rows(db.prepare(`SELECT id,kind,name,info,depts,at,expires,by_name FROM trash WHERE kind IN (SELECT value FROM json_each(?)) ORDER BY at DESC, name LIMIT 1000`).bind(JSON.stringify(any))); return json(l.filter(e => mayDrop(me, e.kind, e.depts ? JSON.parse(e.depts) : undefined)).map(({ depts, ...e }) => e)); }
  need(m === 'POST', new Err(404, 'not_found', 'ไม่พบรายการ')); const ids: string[] = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))] as string[], kind = String(body.kind ?? '');
  if (!p[1]) return json(await drop(c, kind, ids, body.confirm));
  if (p[1] === 'preview') { const l = await look(c, kind, ids), ok = l.filter(i => !i.why.length); return json({ total: l.length, ok: ok.map(i => ({ id: i.id, name: i.name, info: i.info })), blocked: l.filter(i => i.why.length).map(i => ({ name: i.name, why: i.why.join(' และ ') })), effects: await effects(db, kind, ok.map(i => i.id)), type: ok[0]?.heavy ? ok[0].name : null }); }
  need(ids.length && ids.length <= 200, 'เลือกได้ครั้งละไม่เกิน 200 รายการ'); const es = await rows<Entry>(db.prepare(`SELECT id,kind,ref,name,info,depts,data FROM trash WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids))); need(es.length, new Err(404, 'not_found', 'ไม่พบรายการในถังขยะ')); need(es.every(e => mayDrop(me, e.kind, e.depts ? JSON.parse(e.depts) : undefined)), forbid());
  if (p[1] === 'restore') { const failed = []; for (const k of ORDER.filter(k => es.some(e => e.kind === k))) { const l = es.filter(e => e.kind === k); failed.push(...await restore(db, k, l, audit(c, `${k}.restore`, l.length === 1 ? { id: l[0].ref, name: l[0].name } : { count: l.length }))); } return json({ restored: es.length - failed.length, failed }); }
  if (p[1] === 'purge') { need(body.confirm === 'ลบถาวร', new Err(409, 'confirm', 'ต้องยืนยันการลบถาวร')); await purge(db, es, audit(c, 'trash.purge', { count: es.length, kinds: [...new Set(es.map(e => e.kind))] })); return json({ purged: es.length }); }
  throw new Err(404, 'not_found', 'ไม่พบรายการ');
}
const ORDER = ['branches', 'departments', 'terms', 'subjects', 'programs', 'groups', 'forms', 'roles', 'teachers', 'students', 'users', 'campaigns']; // ของที่ถูกอ้างถึงกลับมาก่อน

// ---------- บุคลากร ----------
async function staff(c: Ctx): Promise<Response> {
  const { db, me, p, body, now } = c, m = c.req.method, r = p[0], id = p[1];
  if (r === 'me') { if (m === 'PUT') { need(keyOk(body.key) && keyOk(body.old), 'รหัสผ่านไม่ถูกต้อง'); const u = await db.prepare(`SELECT salt,hash FROM users WHERE id=?`).bind(me.id).first<any>(); need(await sha(u.salt + body.old) === u.hash, new Err(400, 'invalid', 'รหัสผ่านเดิมไม่ถูกต้อง')); const h = await hashKey(body.key); await db.batch([db.prepare(`UPDATE users SET salt=?,hash=?,must_change=0 WHERE id=?`).bind(h.salt, h.hash, me.id), db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(me.id), audit(c, 'password.change')]); return json({ ok: true }, 200, await openSession(c, me.id)); }
    const set = JSON.parse((await db.prepare(`SELECT v FROM meta WHERE k='settings'`).first<any>()).v), mine = me.teacher_id ? await rows(db.prepare(`SELECT DISTINCT x.id,x.name,x.opens FROM campaigns x JOIN targets t ON t.campaign_id=x.id WHERE t.teacher_id=? AND x.status IN ('published','archived') ORDER BY x.opens DESC`).bind(me.teacher_id)) : []; return json({ user: me, settings: set, mine }); }
  need(!me.must_change, new Err(403, 'must_change', 'ต้องตั้งรหัสผ่านใหม่ก่อน'));
  if (r === 'overview') {
    const n = async (sql: string, ok: boolean) => ok ? Number((await db.prepare(sql).first<{ n: number }>())!.n) : null, M = can(me, 'master', 'view');
    const [terms, programs, groups, subjects, teachers, students, noTeacher, approvers, camps] = await Promise.all([n(`SELECT count(*) n FROM terms WHERE active=1`, M), n(`SELECT count(*) n FROM programs WHERE active=1`, M), n(`SELECT count(*) n FROM groups WHERE active=1`, M), n(`SELECT count(*) n FROM subjects WHERE active=1`, M), n(`SELECT count(*) n FROM teachers WHERE active=1`, orgWide(me, 'teachers', 'view')), n(`SELECT count(*) n FROM students WHERE active=1`, orgWide(me, 'students', 'view')), n(`SELECT count(*) n FROM groups g WHERE g.active=1 AND NOT EXISTS (SELECT 1 FROM assignments a WHERE a.group_id=g.id)`, can(me, 'assignments', 'view')), n(`SELECT count(*) n FROM users WHERE suspended=0`, can(me, 'users', 'manage')), n(`SELECT count(*) n FROM campaigns WHERE status<>'trash'`, orgWide(me, 'campaigns', 'view'))]);
    return json({ terms, programs, groups, subjects, teachers, students, noTeacher, users: approvers, campaigns: camps });
  }
  if (r in MASTER) {
    if (m === 'GET') { need(can(me, 'master', 'view'), forbid()); return json(await rows(db.prepare(`SELECT * FROM ${r} ORDER BY active DESC, name`))); }
    if (m === 'DELETE') { return json(await drop(c, r, [id])); }
    must(me, 'master', id ? 'edit' : 'create'); if (r === 'programs') body.mode ||= 'onsite'; return json({ id: await save(c, r, MASTER[r], id ?? null, body, REQ[r] ?? ['name']) });
  }
  if (r === 'teachers') {
    if (m === 'GET') { const l = (await rows(db.prepare(`SELECT t.*, ${tDepts} depts FROM teachers t ORDER BY t.active DESC, t.code`))).map(t => ({ ...t, depts: JSON.parse(t.depts) })); return json(l.filter(t => can(me, 'teachers', 'view', t.depts) || t.id === me.teacher_id)); }
    if (p[2] === 'photo' || (id === 'photo' && p[2])) {
      const t = id === 'photo' ? await db.prepare(`SELECT id FROM teachers WHERE code=?`).bind(decodeURIComponent(p[2])).first<any>() : { id }; need(t, new Err(404, 'not_found', 'ไม่พบรหัสผู้สอนนี้')); const x = await teacherRow(c, t.id); must(me, 'teachers', 'edit', x.depts);
      if (m === 'DELETE') { await db.batch([db.prepare(`UPDATE teachers SET photo=NULL WHERE id=?`).bind(x.id), audit(c, 'teachers.photo', { id: x.id, removed: true })]); return json({ ok: true }); }
      const k = await savePhoto(c); await db.batch([db.prepare(`UPDATE teachers SET photo=? WHERE id=?`).bind(k, x.id), audit(c, 'teachers.photo', { id: x.id })]); return json({ photo: k }); }
    if (m === 'DELETE') return json(await drop(c, 'teachers', [id]));
    must(me, 'teachers', id ? 'edit' : 'create', [body.department_id]); if (id) must(me, 'teachers', 'edit', (await teacherRow(c, id)).depts);
    const more = [...new Set((body.depts ?? []).map(String))].filter(d => d !== body.department_id); need(more.every(d => can(me, 'teachers', 'edit', [d as string])), forbid());
    const nid = await save(c, 'teachers', T_FIELDS, id ?? null, body, ['code', 'first', 'last', 'department_id']);
    await db.batch([db.prepare(`DELETE FROM teacher_departments WHERE teacher_id=?`).bind(nid), db.prepare(`INSERT INTO teacher_departments SELECT ?, value FROM json_each(?)`).bind(nid, JSON.stringify(more))]); return json({ id: nid });
  }
  if (r === 'students') {
    const ds = async (sid: string) => (await rows(db.prepare(`SELECT ${gDept} d FROM enrollments e JOIN groups g ON g.id=e.group_id WHERE e.student_id=?`).bind(sid))).map(x => x.d);
    if (m === 'GET') { need(can(me, 'students', 'view'), forbid()); const g = c.url.searchParams.get('group'), q = c.url.searchParams.get('q')?.trim(), off = Math.max(0, Number(c.url.searchParams.get('offset')) || 0), wide = orgWide(me, 'students', 'view'), my = JSON.stringify(me.roles.filter(x => x.grants.students?.includes('view')).flatMap(x => x.departments ?? []));
      const w = `(?1='' OR EXISTS(SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.group_id=?1)) AND (?2='' OR instr(s.code,upper(?2)) OR instr(s.first||' '||s.last,?2)) AND (?3=1 OR EXISTS(SELECT 1 FROM enrollments e JOIN groups g ON g.id=e.group_id JOIN programs p ON p.id=g.program_id WHERE e.student_id=s.id AND p.department_id IN (SELECT value FROM json_each(?4))))`, b = [g ?? '', q ?? '', wide ? 1 : 0, my];
      if (c.url.searchParams.get('ids')) return json((await rows(db.prepare(`SELECT s.id FROM students s WHERE ${w} ORDER BY s.code LIMIT 5000`).bind(...b))).map(x => x.id));
      const [l, n] = await Promise.all([rows(db.prepare(`SELECT s.*, (SELECT json_group_array(group_id) FROM enrollments WHERE student_id=s.id) groups FROM students s WHERE ${w} ORDER BY s.code LIMIT 50 OFFSET ${off | 0}`).bind(...b)), db.prepare(`SELECT count(*) n FROM students s WHERE ${w}`).bind(...b).first<any>()]); return json({ total: n.n, rows: l.map(s => ({ ...s, groups: JSON.parse(s.groups) })) }); }
    if (m === 'DELETE') return json(await drop(c, 'students', [id]));
    const gs = [...new Set((body.groups ?? []).map(String))] as string[], gd = await groupDepts(c, gs); need(gd.size === gs.length, 'ไม่พบห้องเรียน'); if (id) must(me, 'students', 'edit', await ds(id)); need(orgWide(me, 'students', id ? 'edit' : 'create') || (gs.length && gs.every(g => can(me, 'students', id ? 'edit' : 'create', [gd.get(g)!]))), forbid());
    body.code = str(body.code, 40).toUpperCase() || 'EX' + token().slice(0, 8).toUpperCase(); const nid = await save(c, 'students', ['code', 'prefix', 'first', 'last', 'school'], id ?? null, body, ['code', 'first', 'last']);
    await db.batch([db.prepare(`DELETE FROM enrollments WHERE student_id=?`).bind(nid), db.prepare(`INSERT INTO enrollments SELECT ?, value FROM json_each(?)`).bind(nid, JSON.stringify(gs))]); return json({ id: nid });
  }
  if (r === 'assignments') {
    if (m === 'GET') { need(can(me, 'assignments', 'view'), forbid()); return json(await rows(db.prepare(`SELECT a.* FROM assignments a JOIN groups g ON g.id=a.group_id WHERE g.term_id=?`).bind(c.url.searchParams.get('term') ?? ''))); }
    const adds: any[] = body.add ?? [], dels: any[] = body.remove ?? []; need(adds.length + dels.length <= 2000, 'รายการมากเกินไป');
    const td = new Map((await rows(db.prepare(`SELECT t.id, ${tDepts} depts FROM teachers t`))).map(t => [t.id, JSON.parse(t.depts)])); need([...adds, ...dels].every(a => td.has(a.teacher_id) && can(me, 'assignments', 'edit', td.get(a.teacher_id))), forbid());
    const j = (x: any[]) => JSON.stringify(x), f = `json_extract(value,'$.teacher_id'),json_extract(value,'$.group_id'),json_extract(value,'$.subject_id')`;
    await db.batch([db.prepare(`DELETE FROM assignments WHERE (teacher_id,group_id,subject_id) IN (SELECT ${f} FROM json_each(?))`).bind(j(dels)), db.prepare(`INSERT OR IGNORE INTO assignments SELECT ${f} FROM json_each(?)`).bind(j(adds)), audit(c, 'assignments.edit', { add: adds, remove: dels })]); return json({ ok: true });
  }
  if (r === 'import' && m === 'POST') return importRows(c);
  if (r === 'forms') {
    if (m === 'GET') { need(can(me, 'forms', 'view'), forbid()); return json((await rows(db.prepare(`SELECT * FROM forms ORDER BY active DESC, name`))).map(f => ({ ...f, questions: JSON.parse(f.questions) }))); }
    if (m === 'DELETE') return json(await drop(c, 'forms', [id]));
    must(me, 'forms', id ? 'edit' : 'create'); const qs = JSON.stringify(checkQuestions(body.questions)), name = str(body.name), nid = id ?? crypto.randomUUID(); need(name, 'ต้องตั้งชื่อแบบประเมิน');
    await db.batch([id ? db.prepare(`UPDATE forms SET name=?,questions=?,active=?,version=version+1 WHERE id=?`).bind(name, qs, body.active === 0 ? 0 : 1, id) : db.prepare(`INSERT INTO forms (id,name,questions) VALUES (?,?,?)`).bind(nid, name, qs), audit(c, `forms.${id ? 'edit' : 'create'}`, { id: nid, name })]); return json({ id: nid });
  }
  if (r === 'campaigns') return campaigns(c);
  if (r === 'trash') return trash(c);
  if (r === 'report') return teacherReport(c, p[1], p[2]);
  if (r === 'feedback') {
    if (m === 'GET') { const l = await rows(db.prepare(`SELECT f.id,f.text,f.state,t.snap FROM feedback f JOIN targets t ON t.id=f.target_id JOIN campaigns x ON x.id=f.campaign_id AND x.status<>'trash' WHERE f.campaign_id=? ORDER BY f.id`).bind(c.url.searchParams.get('campaign') ?? '')); return json(l.map(f => ({ ...f, snap: JSON.parse(f.snap) })).filter(f => can(me, 'feedback', 'view', [f.snap.department_id])).map(f => ({ id: f.id, text: f.text, state: f.state, teacher: f.snap.teacher }))); }
    need(['approved', 'hidden', 'pending'].includes(body.state) && Array.isArray(body.ids), 'ข้อมูลไม่ถูกต้อง'); const l = await rows(db.prepare(`SELECT f.id, json_extract(t.snap,'$.department_id') d, x.status FROM feedback f JOIN targets t ON t.id=f.target_id JOIN campaigns x ON x.id=f.campaign_id WHERE f.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(body.ids)));
    need(l.length === body.ids.length && l.every(f => can(me, 'feedback', 'edit', [f.d])), forbid()); need(l.every(f => f.status === 'under_review'), new Err(409, 'state', 'แก้ได้เฉพาะก่อนรับรองผล')); await db.batch([db.prepare(`UPDATE feedback SET state=? WHERE id IN (SELECT value FROM json_each(?))`).bind(body.state, JSON.stringify(body.ids)), audit(c, 'feedback.review', { count: l.length, state: body.state })]); return json({ ok: true });
  }
  if (r === 'approvers') { need(can(me, 'campaigns', 'create') || can(me, 'campaigns', 'edit'), forbid()); return json(await rows(db.prepare(`SELECT id,name,position FROM users WHERE suspended=0 ORDER BY name`))); }
  if (r === 'settings' && m === 'PUT') { must(me, 'users', 'manage'); const old = JSON.parse((await db.prepare(`SELECT v FROM meta WHERE k='settings'`).first<any>()).v), rb = (body.rubric ?? old.rubric).map((x: any) => ({ min: Number(x.min), label: str(x.label) })).sort((a: any, b: any) => b.min - a.min); need(rb.length && rb.every((x: any) => Number.isFinite(x.min) && x.label), 'เกณฑ์แปลผลไม่ครบ'); const set = { ...old, org: str(body.org) || old.org, rubric: rb }; await db.batch([db.prepare(`UPDATE meta SET v=? WHERE k='settings'`).bind(JSON.stringify(set)), audit(c, 'settings.edit', set)]); return json(set); }
  if (r === 'logo' && m === 'POST') { must(me, 'users', 'manage'); const k = await savePhoto(c); await db.batch([db.prepare(`UPDATE meta SET v=json_set(v,'$.logo',?) WHERE k='settings'`).bind(k), audit(c, 'settings.logo')]); return json({ logo: k }); }
  if (r === 'audit') { must(me, 'audit', 'view'); return json(await rows(db.prepare(`SELECT at,user_name,action,detail FROM audit WHERE id<? ORDER BY id DESC LIMIT 100`).bind(Number(c.url.searchParams.get('before')) || 9e15))); }
  if (r === 'roles') {
    must(me, 'users', 'manage'); if (m === 'GET') return json((await rows(db.prepare(`SELECT * FROM roles`))).map(x => ({ ...x, grants: JSON.parse(x.grants) })));
    if (m === 'DELETE') return json(await drop(c, 'roles', [id]));
    const g = Object.fromEntries(Object.entries(body.grants ?? {}).filter(([, a]) => Array.isArray(a) && a.length).map(([k, a]) => [k, [...new Set((a as string[]).map(String))]])); if (id === 'admin') g.users = ['manage']; const nid = id ?? crypto.randomUUID(), name = str(body.name); need(name, 'ต้องตั้งชื่อบทบาท'); need(!me.roles.some(x => x.id === id) || id === 'admin', 'แก้บทบาทที่ตนเองใช้อยู่ไม่ได้');
    await db.batch([db.prepare(`INSERT INTO roles VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, grants=excluded.grants`).bind(nid, name, JSON.stringify(g)), audit(c, 'roles.edit', { id: nid, name, grants: g })]); return json({ id: nid });
  }
  if (r === 'users') {
    must(me, 'users', 'manage');
    if (m === 'GET') { const [us, ur] = await Promise.all([rows(db.prepare(`SELECT id,email,name,position,teacher_id,suspended,must_change FROM users ORDER BY name`)), rows(db.prepare(`SELECT * FROM user_roles`))]); return json(us.map(u => ({ ...u, roles: ur.filter(x => x.user_id === u.id).map(x => ({ id: x.role_id, departments: x.departments ? JSON.parse(x.departments) : null, expires: x.expires })) }))); }
    if (m === 'DELETE') return json(await drop(c, 'users', [id]));
    need(id !== me.id, new Err(403, 'forbidden', 'แก้สิทธิ์หรือสถานะของตนเองไม่ได้')); const nid = id ?? crypto.randomUUID(), st: D1PreparedStatement[] = [], name = str(body.name); need(name, 'ต้องกรอกชื่อ');
    if (!id) { need(keyOk(body.key), 'ต้องตั้งรหัสผ่านชั่วคราว'); const h = await hashKey(body.key); st.push(db.prepare(`INSERT INTO users (id,email,name,position,teacher_id,salt,hash) VALUES (?,?,?,?,?,?,?)`).bind(nid, mailOf(body.email), name, orNull(body.position), orNull(body.teacher_id), h.salt, h.hash)); }
    else { st.push(db.prepare(`UPDATE users SET name=?,position=?,teacher_id=?,suspended=? WHERE id=?`).bind(name, orNull(body.position), orNull(body.teacher_id), body.suspended ? 1 : 0, id)); if (keyOk(body.key)) { const h = await hashKey(body.key); st.push(db.prepare(`UPDATE users SET salt=?,hash=?,must_change=1 WHERE id=?`).bind(h.salt, h.hash, id)); } if (body.suspended || body.key) st.push(db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(id)); }
    st.push(db.prepare(`DELETE FROM user_roles WHERE user_id=?`).bind(nid)); for (const x of body.roles ?? []) st.push(db.prepare(`INSERT INTO user_roles VALUES (?,?,?,?)`).bind(nid, String(x.id), Array.isArray(x.departments) ? JSON.stringify(x.departments.map(String)) : null, Number(x.expires) || null));
    st.push(audit(c, `users.${id ? 'edit' : 'create'}`, { id: nid, name, roles: body.roles, suspended: !!body.suspended, reset: !!body.key })); await db.batch(st); return json({ id: nid });
  }
  throw new Err(404, 'not_found', 'ไม่พบรายการ');
}
async function savePhoto(c: Ctx) {
  const b = c.body as ArrayBuffer; need(b instanceof ArrayBuffer && b.byteLength > 16 && b.byteLength <= 600_000, 'รูปต้องมีขนาดไม่เกิน 600 KB');
  const u = new Uint8Array(b), s = String.fromCharCode(...u.slice(0, 12)), mime = s.startsWith('RIFF') && s.endsWith('WEBP') ? 'image/webp' : u[0] === 0xff && u[1] === 0xd8 ? 'image/jpeg' : s.startsWith('\x89PNG') ? 'image/png' : ''; need(mime, 'รองรับเฉพาะ JPG, PNG และ WebP');
  const k = token().slice(0, 32); await c.db.prepare(`INSERT INTO photos VALUES (?,?,?)`).bind(k, mime, b).run(); return k;
}

async function auth(c: Ctx): Promise<Response> {
  const { db, body, now, p } = c, first = async () => !(await db.prepare(`SELECT 1 FROM users LIMIT 1`).first());
  if (p[1] === 'state') return json({ setup: await first(), hasCode: !!c.env.SETUP_CODE });
  if (p[1] === 'logout') { const t = readCookie(c.req); if (t) await db.prepare(`DELETE FROM sessions WHERE hash=?`).bind(await sha(t)).run(); return json({ ok: true }, 200, cookie('', 0)); }
  const email = mailOf(body.email), keys: [string, number][] = [[`l:${email}`, 5], [`li:${c.ip}`, 30]]; need(keyOk(body.key), 'รหัสผ่านไม่ถูกต้อง'); need(!(await locked(db, keys, now)), new Err(429, 'locked', 'ลองผิดหลายครั้ง กรุณารอ 15 นาที'));
  if (p[1] === 'setup') {
    need(await first(), new Err(409, 'state', 'ติดตั้งแล้ว')); need(c.env.SETUP_CODE && c.env.SETUP_CODE.length >= 8, new Err(409, 'state', 'ยังไม่ได้ตั้ง SETUP_CODE (อย่างน้อย 8 ตัวอักษร) ใน Cloudflare'));
    if (await sha(String(body.code ?? '')) !== await sha(c.env.SETUP_CODE)) { await fail(db, keys, now); throw new Err(401, 'identity', 'รหัสติดตั้งไม่ถูกต้อง'); }
    const h = await hashKey(body.key), id = crypto.randomUUID(), name = str(body.name); need(name, 'ต้องกรอกชื่อ');
    const r = await db.batch([db.prepare(`INSERT INTO users (id,email,name,position,must_change,salt,hash) SELECT ?,?,?,?,0,?,? WHERE NOT EXISTS (SELECT 1 FROM users)`).bind(id, email, name, 'ผู้ดูแลระบบ', h.salt, h.hash), db.prepare(`INSERT INTO user_roles SELECT id,'admin',NULL,NULL FROM users WHERE id=?`).bind(id)]); need(r[0].meta.changes, new Err(409, 'state', 'ติดตั้งแล้ว'));
    return json({ ok: true }, 200, await openSession(c, id));
  }
  if (p[1] === 'login') {
    const u = await db.prepare(`SELECT id,salt,hash FROM users WHERE email=? AND suspended=0`).bind(email).first<any>();
    if (!u || await sha(u.salt + body.key) !== u.hash) { await fail(db, keys, now); throw new Err(401, 'identity', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'); }
    await db.prepare(`DELETE FROM fails WHERE key=?`).bind(keys[0][0]).run(); return json({ ok: true }, 200, await openSession(c, u.id));
  }
  throw new Err(404, 'not_found', 'ไม่พบรายการ');
}
const readCookie = (r: Request) => r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-dnr=([0-9a-f]{64})/)?.[1];

export default {
  // ทุกวัน: ลบของในถังขยะที่ครบ 30 วัน
  async scheduled(_: ScheduledController, env: Env) { await ensureSchema(env.DB); await sweep(env.DB, Date.now()); },
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url); if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      await ensureSchema(env.DB); const p = url.pathname.slice(5).split('/').filter(Boolean), now = Date.now();
      if (p[0] === 'photo') { const f = await env.DB.prepare(`SELECT mime,data FROM photos WHERE key=?`).bind(p[1] ?? '').first<any>(); return f ? new Response(new Uint8Array(f.data), { headers: { 'content-type': f.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } }) : new Response(null, { status: 404 }); }
      let body: any = {};
      if (req.method !== 'GET') { const o = req.headers.get('origin'); need(!o || o === url.origin, forbid()); need(Number(req.headers.get('content-length') ?? 0) <= 2_000_000, 'ข้อมูลใหญ่เกินไป'); if (req.headers.get('content-type')?.startsWith('image/')) body = await req.arrayBuffer(); else { const t = await req.text(); if (t) { try { body = JSON.parse(t); } catch { throw bad('ข้อมูลไม่ถูกต้อง'); } need(body && typeof body === 'object', 'ข้อมูลไม่ถูกต้อง'); } } }
      const c = { req, env, db: env.DB, url, p, body, now, ip: req.headers.get('cf-connecting-ip') ?? '-' } as Ctx;
      if (p[0] === 'ev') return await student(c); if (p[0] === 'auth') return await auth(c);
      const t = readCookie(req), s = t ? await env.DB.prepare(`SELECT user_id FROM sessions WHERE hash=? AND expires>?`).bind(await sha(t), now).first<any>() : null, me = s ? await loadUser(env.DB, s.user_id, now) : null;
      need(me, new Err(401, 'login', 'กรุณาเข้าสู่ระบบ')); c.me = me; return await staff(c);
    } catch (e) {
      if (e instanceof Err) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
      const m = String(e); if (/UNIQUE constraint/i.test(m)) return json({ error: 'duplicate', message: 'มีข้อมูลนี้อยู่แล้ว (รหัส ชื่อ หรืออีเมลซ้ำ)' }, 409); if (/FOREIGN KEY/i.test(m)) return json({ error: 'in_use', message: 'รายการนี้ถูกใช้งานอยู่ ลบไม่ได้ ให้ปิดใช้งานแทน' }, 409); if (/CHECK constraint/i.test(m)) return json({ error: 'invalid', message: 'ข้อมูลไม่ถูกต้อง' }, 400);
      console.error(m); return json({ error: 'server', message: 'ระบบขัดข้อง กรุณาลองใหม่' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
