// ถังขยะ: ลบแล้วเก็บสำเนาไว้กู้คืน 30 วัน การตรวจสิทธิ์อยู่ใน index.ts ไฟล์นี้จัดการข้อมูลอย่างเดียว
import { token } from './lib';
export const KEEP = 30 * 864e5;
type Sql = [string, string];
interface Kind { table: string; res: string; act: string; name: string; info?: string; depts?: string; links?: { t: string; col: string; also: Record<string, string> }[]; parents?: Record<string, string>; block?: Sql[]; effect?: Sql[] }
// ?1 = JSON array ของรหัสที่เลือก
const IN = `IN (SELECT value FROM json_each(?1))`, use = (label: string, t: string, col: string, more = ''): Sql => [label, `SELECT ${col} id, count(*) n FROM ${t} WHERE ${col} ${IN} ${more} GROUP BY 1`];
const person = `trim(coalesce(x.prefix,'')||x.first||' '||x.last)`, LIVE = `('scheduled','finalizing')`;
const rounds = (col: string): Sql[] => [use('รอบประเมิน', 'campaigns', col, `AND status<>'trash'`), use('รอบประเมินในถังขยะ', 'campaigns', col, `AND status='trash'`)];
const asg = (col: string, other: Record<string, string>) => ({ t: 'assignments', col, also: other }), asgFx: (c: string) => Sql = c => ['การมอบหมายการสอน {n} รายการถูกย้ายไปด้วย', `SELECT count(*) n FROM assignments WHERE ${c} ${IN}`];
export const KINDS: Record<string, Kind> = {
  teachers: {
    table: 'teachers', res: 'teachers', act: 'delete', name: person, info: 'x.code', depts: `(SELECT json_group_array(d) FROM (SELECT x.department_id d UNION SELECT department_id FROM teacher_departments WHERE teacher_id=x.id))`, parents: { department_id: 'departments' },
    links: [{ t: 'teacher_departments', col: 'teacher_id', also: { department_id: 'departments' } }, asg('teacher_id', { group_id: 'groups', subject_id: 'subjects' })],
    effect: [asgFx('teacher_id'), ['ผลประเมินเดิม {n} รอบยังอยู่ครบและเปิดดูได้', `SELECT count(DISTINCT t.campaign_id) n FROM targets t JOIN campaigns c ON c.id=t.campaign_id AND c.status NOT IN ('draft','trash','scheduled') WHERE t.teacher_id ${IN}`], ['รอบที่กำลังใช้งาน {n} รอบยังให้นักเรียนประเมินตามเดิม', `SELECT count(DISTINCT t.campaign_id) n FROM targets t JOIN campaigns c ON c.id=t.campaign_id AND c.status='scheduled' WHERE t.teacher_id ${IN}`], ['บัญชีผู้ใช้ {n} บัญชีจะไม่เห็นผลของตนเองจนกว่าจะกู้คืน', `SELECT count(*) n FROM users WHERE teacher_id ${IN}`]],
  },
  students: {
    table: 'students', res: 'students', act: 'delete', name: person, info: 'x.code', depts: `(SELECT json_group_array((SELECT p.department_id FROM programs p WHERE p.id=g.program_id)) FROM enrollments e JOIN groups g ON g.id=e.group_id WHERE e.student_id=x.id)`,
    links: [{ t: 'enrollments', col: 'student_id', also: { group_id: 'groups' } }],
    effect: [['{n} คนที่ยังไม่ส่งจะถูกนำออกจากรอบที่เปิดใช้อยู่ และไม่นับเป็นผู้มีสิทธิ์', `SELECT count(DISTINCT m.student_id) n FROM members m JOIN campaigns c ON c.id=m.campaign_id AND c.status='scheduled' WHERE m.student_id ${IN} AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.campaign_id=m.campaign_id AND p.student_id=m.student_id)`], ['คำตอบของ {n} คนที่ส่งแล้วยังนับคะแนนตามเดิม เพราะระบบไม่รู้ว่าคำตอบไหนเป็นของใคร', `SELECT count(DISTINCT student_id) n FROM participations WHERE student_id ${IN}`]],
  },
  groups: {
    table: 'groups', res: 'master', act: 'delete', name: 'x.name', info: `(SELECT name FROM terms WHERE id=x.term_id)`, parents: { branch_id: 'branches', term_id: 'terms', program_id: 'programs' },
    links: [{ t: 'enrollments', col: 'group_id', also: { student_id: 'students' } }, asg('group_id', { teacher_id: 'teachers', subject_id: 'subjects' })],
    block: [['รอบประเมินที่ยังไม่รวมคะแนน', `SELECT t.group_id id, count(DISTINCT t.campaign_id) n FROM targets t JOIN campaigns c ON c.id=t.campaign_id AND c.status IN ${LIVE} WHERE t.group_id ${IN} GROUP BY 1`]],
    effect: [['นักเรียน {n} คนจะไม่มีห้องนี้ แต่ชื่อยังอยู่ในทะเบียน', `SELECT count(DISTINCT student_id) n FROM enrollments WHERE group_id ${IN}`], asgFx('group_id')],
  },
  subjects: { table: 'subjects', res: 'master', act: 'delete', name: 'x.name', info: 'x.subject_group', links: [asg('subject_id', { teacher_id: 'teachers', group_id: 'groups' })], effect: [asgFx('subject_id')] },
  programs: { table: 'programs', res: 'master', act: 'delete', name: 'x.name', parents: { department_id: 'departments' }, block: [use('ห้องเรียน', 'groups', 'program_id')] },
  terms: { table: 'terms', res: 'master', act: 'delete', name: 'x.name', block: [use('ห้องเรียน', 'groups', 'term_id'), ...rounds('term_id')] },
  branches: { table: 'branches', res: 'master', act: 'delete', name: 'x.name', block: [use('ห้องเรียน', 'groups', 'branch_id')] },
  departments: { table: 'departments', res: 'master', act: 'delete', name: 'x.name', block: [use('ผู้สอน', 'teachers', 'department_id'), use('ผู้สอนที่สังกัดเพิ่ม', 'teacher_departments', 'department_id'), use('หลักสูตร', 'programs', 'department_id'), ...rounds('department_id')] },
  forms: { table: 'forms', res: 'forms', act: 'delete', name: 'x.name', block: rounds('form_id') },
  users: {
    table: 'users', res: 'users', act: 'manage', name: 'x.name', info: 'x.email', links: [{ t: 'user_roles', col: 'user_id', also: { role_id: 'roles' } }],
    block: [use('รอบประเมินที่รอคนนี้รับรอง', 'campaigns', 'approver_id', `AND status IN ('draft','scheduled','finalizing','under_review')`)],
    effect: [['ออกจากระบบทันที {n} บัญชี เมื่อกู้คืนต้องออกรหัสชั่วคราวใหม่', `SELECT count(*) n FROM users WHERE id ${IN}`]],
  },
  roles: { table: 'roles', res: 'users', act: 'manage', name: 'x.name', block: [use('ผู้ใช้', 'user_roles', 'role_id')] },
  campaigns: { table: 'campaigns', res: 'campaigns', act: 'delete', name: 'x.name', info: `(SELECT name FROM terms WHERE id=x.term_id)`, depts: `json_array(x.department_id)`, effect: [['คำตอบของนักเรียน {n} คนจะหายจากผลและรายงานทั้งหมด', `SELECT count(*) n FROM participations WHERE campaign_id ${IN}`]] },
};
export interface Item { id: string; name: string; info: string | null; depts: string[] | undefined; why: string[]; deny?: boolean; heavy?: boolean; row: any }
const list = async <T = any>(s: D1PreparedStatement) => (await s.all<T>()).results;

// ดูก่อนลบ: อะไรลบได้ อะไรติดเพราะอะไร
export async function inspect(db: D1Database, kind: string, ids: string[], now: number): Promise<Item[]> {
  const k = KINDS[kind], j = JSON.stringify(ids), raw = await list(db.prepare(`SELECT x.*, ${k.name} _name, ${k.info ?? 'NULL'} _info, ${k.depts ?? 'NULL'} _depts FROM ${k.table} x WHERE x.id ${IN}`).bind(j));
  const out: Item[] = raw.map(({ _name, _info, _depts, ...row }) => ({ id: row.id, name: _name, info: _info, depts: _depts ? JSON.parse(_depts) : undefined, why: [], row })), by = new Map(out.map(o => [o.id, o]));
  for (const [label, sql] of k.block ?? []) for (const r of await list(db.prepare(sql).bind(j))) by.get(r.id)?.why.push(`ยังมี${label} ${r.n} รายการใช้อยู่`);
  if (kind === 'campaigns') {
    const n = new Map((await list(db.prepare(`SELECT campaign_id id, count(*) n FROM participations WHERE campaign_id ${IN} GROUP BY 1`).bind(j))).map(r => [r.id, r.n]));
    for (const o of out) { o.heavy = !!n.get(o.id); if (o.row.status === 'finalizing' || (o.row.status === 'scheduled' && now >= o.row.opens && now < o.row.closes)) o.why.push('กำลังเปิดรับหรือรวมคะแนนอยู่ ให้ปิดรับก่อน'); }
    return out.filter(o => o.row.status !== 'trash');
  }
  if (kind === 'roles') for (const o of out) if (['admin', 'teacher'].includes(o.id)) o.why.push('เป็นบทบาทหลักของระบบ');
  return out;
}
export const effects = async (db: D1Database, kind: string, ids: string[]) => { const l: string[] = []; if (ids.length) for (const [t, sql] of KINDS[kind].effect ?? []) { const n = (await db.prepare(sql).bind(JSON.stringify(ids)).first<any>()).n; if (n) l.push(t.replace('{n}', n)); } return l; };

export async function remove(db: D1Database, kind: string, items: Item[], by: string, now: number) {
  const k = KINDS[kind], j = JSON.stringify(items.map(i => i.id)), keep: Record<string, Record<string, any[]>> = {}, st: D1PreparedStatement[] = [], hold = (name: string, id: string, v: any) => ((keep[id] ??= {})[name] ??= []).push(v);
  for (const l of k.links ?? []) { for (const r of await list(db.prepare(`SELECT * FROM ${l.t} WHERE ${l.col} ${IN}`).bind(j))) hold(l.t, r[l.col], r); st.push(db.prepare(`DELETE FROM ${l.t} WHERE ${l.col} ${IN}`).bind(j)); }
  if (kind === 'teachers') { for (const r of await list(db.prepare(`SELECT id, teacher_id t FROM users WHERE teacher_id ${IN}`).bind(j))) hold('_users', r.t, r.id); st.push(db.prepare(`UPDATE users SET teacher_id=NULL WHERE teacher_id ${IN}`).bind(j)); }
  if (kind === 'students') {
    const w = `student_id ${IN} AND campaign_id IN (SELECT id FROM campaigns WHERE status='scheduled') AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.campaign_id=members.campaign_id AND p.student_id=members.student_id)`;
    for (const r of await list(db.prepare(`SELECT * FROM members WHERE ${w}`).bind(j))) hold('_members', r.student_id, r);
    st.push(db.prepare(`DELETE FROM members WHERE ${w}`).bind(j), db.prepare(`DELETE FROM ev_sessions WHERE student_id ${IN}`).bind(j));
  }
  if (kind === 'users') { for (const r of await list(db.prepare(`SELECT id, approver_id u FROM campaigns WHERE approver_id ${IN}`).bind(j))) hold('_approver', r.u, r.id); st.push(db.prepare(`UPDATE campaigns SET approver_id=NULL WHERE approver_id ${IN}`).bind(j)); }
  // ไม่เก็บรหัสผ่านไว้ในถังขยะ กู้คืนแล้วต้องออกรหัสใหม่
  const rows = items.map(i => ({ id: token().slice(0, 32), ref: i.id, name: i.name, info: i.info, depts: i.depts ? JSON.stringify(i.depts) : null, data: JSON.stringify(kind === 'campaigns' ? { status: i.row.status } : { row: kind === 'users' ? { ...i.row, salt: token(), hash: token(), must_change: 1 } : i.row, ...keep[i.id] }) }));
  st.unshift(db.prepare(`INSERT INTO trash (id,kind,ref,name,info,depts,data,at,expires,by_name) SELECT json_extract(value,'$.id'),?2,json_extract(value,'$.ref'),json_extract(value,'$.name'),json_extract(value,'$.info'),json_extract(value,'$.depts'),json_extract(value,'$.data'),?3,?4,?5 FROM json_each(?1)`).bind(JSON.stringify(rows), kind, now, now + KEEP, by));
  if (kind === 'campaigns') st.push(db.prepare(`DELETE FROM ev_sessions WHERE campaign_id ${IN}`).bind(j), db.prepare(`UPDATE campaigns SET status='trash' WHERE id ${IN} AND NOT (status='finalizing' OR (status='scheduled' AND opens<=?2 AND closes>?2))`).bind(j, now), db.prepare(`DELETE FROM trash WHERE kind='campaigns' AND ref ${IN} AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.id=trash.ref AND c.status='trash')`).bind(j));
  else st.push(db.prepare(`DELETE FROM ${k.table} WHERE id ${IN}`).bind(j));
  return { ids: rows.map(r => r.id), st };
}

export type Entry = { id: string; kind: string; ref: string; name: string; info: string | null; depts: string | null; data: string };
export async function restore(db: D1Database, kind: string, es: Entry[], log: D1PreparedStatement): Promise<{ id: string; name: string; msg: string }[]> {
  const k = KINDS[kind], ds = es.map(e => JSON.parse(e.data)), ids = JSON.stringify(es.map(e => e.id)), st: D1PreparedStatement[] = [], ex = (c: string) => `json_extract(value,'$.${c}')`;
  if (kind === 'campaigns') st.push(db.prepare(`UPDATE campaigns SET status=(SELECT json_extract(t.data,'$.status') FROM trash t WHERE t.kind='campaigns' AND t.ref=campaigns.id AND t.id ${IN}) WHERE status='trash' AND id IN (SELECT ref FROM trash WHERE kind='campaigns' AND id ${IN})`).bind(ids), db.prepare(`DELETE FROM trash WHERE id ${IN} AND EXISTS (SELECT 1 FROM campaigns c WHERE c.id=trash.ref AND c.status<>'trash')`).bind(ids));
  else {
    const cols = Object.keys(ds[0].row), ok = Object.entries(k.parents ?? {}).map(([c, t]) => `(${ex(c)} IS NULL OR EXISTS (SELECT 1 FROM ${t} WHERE id=${ex(c)}))`).join(' AND ') || '1';
    // OR IGNORE: รหัสหรือชื่อซ้ำจะข้ามเฉพาะแถวนั้น แล้วแจ้งเหตุผลด้านล่าง
    st.push(db.prepare(`INSERT OR IGNORE INTO ${k.table} (${cols.join(',')}) SELECT ${cols.map(ex).join(',')} FROM json_each(?1) WHERE ${ok}`).bind(JSON.stringify(ds.map(d => d.row))));
    const has = (c: string, t: string) => `EXISTS (SELECT 1 FROM ${t} WHERE id=${ex(c)})`;
    for (const l of k.links ?? []) { const r = ds.flatMap(d => d[l.t] ?? []); if (!r.length) continue; const c = Object.keys(r[0]); st.push(db.prepare(`INSERT OR IGNORE INTO ${l.t} (${c.join(',')}) SELECT ${c.map(ex).join(',')} FROM json_each(?1) WHERE ${[[l.col, k.table], ...Object.entries(l.also)].map(([a, t]) => has(a, t)).join(' AND ')}`).bind(JSON.stringify(r))); }
    const pair = (n: string) => JSON.stringify(es.flatMap((e, i) => (ds[i][n] ?? []).map((v: any) => ({ v, ref: e.ref }))));
    if (kind === 'teachers') st.push(db.prepare(`UPDATE users SET teacher_id=(SELECT json_extract(value,'$.ref') FROM json_each(?1) WHERE json_extract(value,'$.v')=users.id) WHERE teacher_id IS NULL AND id IN (SELECT json_extract(value,'$.v') FROM json_each(?1) WHERE EXISTS (SELECT 1 FROM teachers WHERE id=json_extract(value,'$.ref')) AND NOT EXISTS (SELECT 1 FROM users u WHERE u.teacher_id=json_extract(value,'$.ref')))`).bind(pair('_users')));
    if (kind === 'students') st.push(db.prepare(`INSERT OR IGNORE INTO members SELECT ${['campaign_id', 'group_id', 'student_id'].map(ex)} FROM json_each(?1) WHERE ${has('student_id', 'students')} AND EXISTS (SELECT 1 FROM campaigns c WHERE c.id=${ex('campaign_id')} AND c.status='scheduled')`).bind(JSON.stringify(ds.flatMap(d => d._members ?? []))));
    if (kind === 'users') st.push(db.prepare(`UPDATE campaigns SET approver_id=(SELECT json_extract(value,'$.ref') FROM json_each(?1) WHERE json_extract(value,'$.v')=campaigns.id) WHERE approver_id IS NULL AND id IN (SELECT json_extract(value,'$.v') FROM json_each(?1) WHERE EXISTS (SELECT 1 FROM users WHERE id=json_extract(value,'$.ref')))`).bind(pair('_approver')));
    st.push(db.prepare(`DELETE FROM trash WHERE id ${IN} AND EXISTS (SELECT 1 FROM ${k.table} WHERE id=trash.ref)`).bind(ids));
  }
  await db.batch([...st, log]);
  const gone = Object.entries(k.parents ?? {}).map(([c, t]) => `(json_extract(data,'$.row.${c}') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${t} WHERE id=json_extract(data,'$.row.${c}')))`).join(' OR ') || '0';
  return (await list(db.prepare(`SELECT id, name, (${gone}) g FROM trash WHERE id ${IN}`).bind(ids))).map(r => ({ id: r.id, name: r.name, msg: r.g ? 'ต้องกู้คืนฝ่าย สาขา ภาคเรียน หรือหลักสูตรที่รายการนี้สังกัดก่อน' : 'มีรหัสหรือชื่อนี้อยู่ในระบบแล้ว' }));
}
// ลบถาวร: รวมคำตอบของรอบ รูป และชื่อที่ค้างในประวัติการใช้งาน
export async function purge(db: D1Database, es: Entry[], log?: D1PreparedStatement) {
  const refs = (f: string[]) => JSON.stringify(es.filter(e => f.includes(e.kind)).map(e => e.ref)), st: D1PreparedStatement[] = [], c = refs(['campaigns']), ppl = refs(['students', 'teachers', 'users']);
  if (c !== '[]') { for (const t of ['responses', 'feedback', 'participations', 'members', 'targets', 'ev_sessions']) st.push(db.prepare(`DELETE FROM ${t} WHERE campaign_id IN (SELECT id FROM campaigns WHERE status='trash' AND id ${IN})`).bind(c)); st.push(db.prepare(`DELETE FROM campaigns WHERE status='trash' AND id ${IN}`).bind(c)); }
  if (ppl !== '[]') st.push(db.prepare(`UPDATE audit SET detail=json_object('id', json_extract(detail,'$.id'), 'note', 'ลบข้อมูลส่วนบุคคลแล้ว') WHERE json_valid(detail) AND json_extract(detail,'$.id') ${IN}`).bind(ppl));
  st.push(db.prepare(`DELETE FROM trash WHERE id ${IN}`).bind(JSON.stringify(es.map(e => e.id))));
  const ph = es.filter(e => e.kind === 'teachers').map(e => JSON.parse(e.data).row.photo).filter(Boolean); // รูปที่ยังอยู่ในผลเดิมต้องเก็บไว้
  if (ph.length) st.push(db.prepare(`DELETE FROM photos WHERE key ${IN} AND NOT EXISTS (SELECT 1 FROM teachers WHERE photo=photos.key) AND NOT EXISTS (SELECT 1 FROM targets WHERE json_extract(snap,'$.photo')=photos.key)`).bind(JSON.stringify(ph)));
  await db.batch(log ? [...st, log] : st);
}
export async function sweep(db: D1Database, now: number) { for (let i = 0; i < 5; i++) { const es = await list<Entry>(db.prepare(`SELECT id,kind,ref,name,info,depts,data FROM trash WHERE expires<=? ORDER BY expires LIMIT 200`).bind(now)); if (!es.length) return; await purge(db, es, db.prepare(`INSERT INTO audit (at,user_name,action,detail) VALUES (?,'ระบบ','trash.expire',?)`).bind(now, JSON.stringify({ count: es.length }))); } }
