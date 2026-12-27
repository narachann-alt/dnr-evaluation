// เพิ่มการแก้ฐานข้อมูลเป็นรายการใหม่ท้าย MIGRATIONS เสมอ ห้ามแก้รายการที่ใช้งานแล้ว
const scale = [[5, 'ดีมาก'], [4, 'ดี'], [3, 'ปานกลาง'], [2, 'พอใช้'], [1, 'น้อยที่สุด']].map(([value, label]) => ({ value, label }));
const q = (id: string, text: string, counts: string, type = 'rating', required = true) => ({ id, text, type, required, weight: 1, counts, options: type === 'rating' ? scale : [] });
const DEFAULT_FORM = [q('q1', 'ครูเข้าสอนและเลิกคาบตรงเวลา', 'quality'), q('q2', 'ครูสอนเข้าใจ', 'quality'), q('q3', 'ครูสอนสนุกและบรรยากาศการเรียนดี', 'quality'), q('q4', 'ครูใส่ใจนักเรียน อธิบายและตอบคำถามเมื่อมีข้อสงสัย', 'quality'), q('q5', 'นักเรียนต้องการให้ครูสอนต่อ', 'indicator'), q('q6', 'สิ่งที่นักเรียนต้องการบอกครู', 'none', 'long', false)];
const RUBRIC = [{ min: 4.51, label: 'ดีมาก' }, { min: 3.51, label: 'ดี' }, { min: 2.51, label: 'ปานกลาง' }, { min: 1.51, label: 'พอใช้' }, { min: 1, label: 'ควรปรับปรุง' }];
const all = ['view', 'create', 'edit', 'delete'], v = ['view'];
export const ROLES: [string, string, Record<string, string[]>][] = [
  ['admin', 'ผู้ดูแลระบบ', { master: all, teachers: all, students: all, assignments: ['view', 'edit'], forms: all, campaigns: [...all, 'publish'], progress: v, nonrespondents: v, results: ['view', 'export'], feedback: ['view', 'edit'], users: ['manage'], audit: v }],
  ['executive', 'ผู้บริหาร', { master: v, teachers: v, assignments: v, forms: v, campaigns: v, progress: v, results: ['view', 'export'], audit: v }],
  ['deputy', 'รองผู้อำนวยการฝ่าย', { master: v, teachers: v, students: v, assignments: v, forms: v, campaigns: ['view', 'publish'], progress: v, results: ['view', 'export'], feedback: ['view', 'edit'] }],
  ['head', 'หัวหน้าฝ่าย', { master: v, teachers: ['view', 'create', 'edit'], students: ['view', 'create', 'edit'], assignments: ['view', 'edit'], forms: ['view', 'create'], campaigns: ['view', 'create', 'edit'], progress: v, nonrespondents: v, results: ['view', 'export'], feedback: ['view', 'edit'] }],
  ['supervisor', 'หัวหน้าส่วนงานนิเทศการจัดการเรียนรู้', { master: v, teachers: v, assignments: v, progress: v, results: v }],
  ['teacher', 'ครูผู้สอน', {}],
];
const uid = () => crypto.randomUUID();
const esc = (s: string) => `'${s.replace(/'/g, "''")}'`;
const BRANCHES = ['สงขลา', 'ตรัง', 'กระบี่', 'ภูเก็ต', 'นครศรีธรรมราช', 'สุราษฎร์ธานี', 'กรุงเทพมหานคร', 'เชียงใหม่', 'เชียงราย', 'พิษณุโลก', 'อุบลราชธานี', 'ขอนแก่น', 'นครราชสีมา', 'ชลบุรี'];

export const MIGRATIONS: (() => string[])[] = [() => [
  `CREATE TABLE branches (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE departments (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE terms (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE subjects (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, subject_group TEXT, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE programs (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, audience TEXT NOT NULL DEFAULT 'internal' CHECK (audience IN ('internal','external')), mode TEXT NOT NULL DEFAULT 'onsite', department_id TEXT REFERENCES departments(id), active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, branch_id TEXT NOT NULL REFERENCES branches(id), term_id TEXT NOT NULL REFERENCES terms(id), program_id TEXT REFERENCES programs(id), cohort TEXT, phase TEXT, active INTEGER NOT NULL DEFAULT 1, UNIQUE (branch_id, term_id, name))`,
  `CREATE TABLE photos (key TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL)`,
  `CREATE TABLE teachers (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, prefix TEXT, first TEXT NOT NULL, last TEXT NOT NULL, nickname TEXT, department_id TEXT NOT NULL REFERENCES departments(id), type TEXT, email TEXT, phone TEXT, photo TEXT, note TEXT, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE teacher_departments (teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE, department_id TEXT NOT NULL REFERENCES departments(id), PRIMARY KEY (teacher_id, department_id)) WITHOUT ROWID`,
  `CREATE TABLE students (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, prefix TEXT, first TEXT NOT NULL, last TEXT NOT NULL, school TEXT, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE enrollments (student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, group_id TEXT NOT NULL REFERENCES groups(id), PRIMARY KEY (student_id, group_id)) WITHOUT ROWID`,
  `CREATE INDEX enr_g ON enrollments(group_id)`,
  `CREATE TABLE assignments (teacher_id TEXT NOT NULL REFERENCES teachers(id), group_id TEXT NOT NULL REFERENCES groups(id), subject_id TEXT NOT NULL REFERENCES subjects(id), PRIMARY KEY (teacher_id, group_id, subject_id)) WITHOUT ROWID`,
  `CREATE INDEX asg_g ON assignments(group_id)`,
  `CREATE TABLE roles (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, grants TEXT NOT NULL)`,
  `CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, position TEXT, teacher_id TEXT UNIQUE REFERENCES teachers(id), suspended INTEGER NOT NULL DEFAULT 0, must_change INTEGER NOT NULL DEFAULT 1, salt TEXT NOT NULL, hash TEXT NOT NULL)`,
  // departments: NULL = ทั้งองค์กร, JSON array = เฉพาะฝ่าย
  `CREATE TABLE user_roles (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role_id TEXT NOT NULL REFERENCES roles(id), departments TEXT, expires INTEGER, PRIMARY KEY (user_id, role_id)) WITHOUT ROWID`,
  `CREATE TABLE sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE forms (id TEXT PRIMARY KEY, name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, questions TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL, term_id TEXT NOT NULL REFERENCES terms(id), department_id TEXT NOT NULL REFERENCES departments(id), form_id TEXT NOT NULL REFERENCES forms(id), opens INTEGER NOT NULL, closes INTEGER NOT NULL, min_n INTEGER NOT NULL DEFAULT 5 CHECK (min_n >= 3), status TEXT NOT NULL DEFAULT 'draft', approver_id TEXT REFERENCES users(id), approver_title TEXT, approved_name TEXT, approved_title TEXT, approved_at INTEGER, token TEXT NOT NULL UNIQUE, questions TEXT, rubric TEXT, group_ids TEXT NOT NULL DEFAULT '[]', created_by TEXT, CHECK (closes > opens))`,
  `CREATE TABLE members (campaign_id TEXT NOT NULL, group_id TEXT NOT NULL, student_id TEXT NOT NULL, PRIMARY KEY (campaign_id, group_id, student_id)) WITHOUT ROWID`,
  `CREATE INDEX mem_s ON members(campaign_id, student_id)`,
  `CREATE TABLE targets (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, group_id TEXT NOT NULL, teacher_id TEXT NOT NULL, snap TEXT NOT NULL, eligible INTEGER, never INTEGER, n INTEGER, sum REAL, ss REAL, hist TEXT)`,
  `CREATE INDEX tgt_c ON targets(campaign_id, group_id)`,
  `CREATE TABLE ev_sessions (hash TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, student_id TEXT NOT NULL, draft TEXT NOT NULL DEFAULT '{}', expires INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE INDEX evs_s ON ev_sessions(campaign_id, student_id)`,
  `CREATE TABLE fails (key TEXT PRIMARY KEY, n INTEGER NOT NULL, since INTEGER NOT NULL) WITHOUT ROWID`,
  // ใครส่งแล้ว: ไม่มีเวลา ไม่มีคำตอบ
  `CREATE TABLE participations (campaign_id TEXT NOT NULL, student_id TEXT NOT NULL, PRIMARY KEY (campaign_id, student_id)) WITHOUT ROWID`,
  // ตอบว่าอะไร: ไม่มีนักเรียน เวลา IP และ WITHOUT ROWID + id สุ่ม ทำให้ไม่เหลือลำดับการส่ง
  `CREATE TABLE responses (campaign_id TEXT NOT NULL, target_id TEXT NOT NULL, id TEXT NOT NULL, never INTEGER NOT NULL, score REAL, answers TEXT NOT NULL, PRIMARY KEY (campaign_id, target_id, id)) WITHOUT ROWID`,
  `CREATE TABLE feedback (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, target_id TEXT NOT NULL, question TEXT NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending') WITHOUT ROWID`,
  `CREATE INDEX fb_c ON feedback(campaign_id, state)`,
  `CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT, user_name TEXT, action TEXT NOT NULL, detail TEXT)`,
  ...BRANCHES.map(n => `INSERT INTO branches (id, name) VALUES ('${uid()}', ${esc(n)})`),
  ...['ฝ่ายวิชาการ', 'ฝ่ายส่งเสริมคุณภาพวิชาการ'].map(n => `INSERT INTO departments (id, name) VALUES ('${uid()}', ${esc(n)})`),
  ...ROLES.map(([id, name, g]) => `INSERT INTO roles VALUES ('${id}', ${esc(name)}, ${esc(JSON.stringify(g))})`),
  `INSERT INTO forms (id, name, questions) VALUES ('${uid()}', 'แบบประเมินผู้สอน (Default Template V1)', ${esc(JSON.stringify(DEFAULT_FORM))})`,
  `INSERT INTO meta VALUES ('settings', ${esc(JSON.stringify({ org: 'โรงเรียนดาวนายร้อย', system: 'DNR Evaluation', logo: null, rubric: RUBRIC }))})`,
], () => [
  // 0.3.0 ถังขยะ: สำเนาของรายการที่ลบ เก็บไว้กู้คืน 30 วัน
  `CREATE TABLE trash (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, info TEXT, depts TEXT, data TEXT NOT NULL, at INTEGER NOT NULL, expires INTEGER NOT NULL, by_name TEXT, UNIQUE (kind, ref)) WITHOUT ROWID`,
  `CREATE INDEX trash_x ON trash(expires)`,
]];

let ready = false;
export async function ensureSchema(db: D1Database) {
  if (ready) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`).run();
  const cur = Number((await db.prepare(`SELECT v FROM meta WHERE k='schema'`).first<{ v: string }>())?.v ?? 0);
  for (let i = cur; i < MIGRATIONS.length; i++) {
    // แถวนี้เป็น PRIMARY KEY: ถ้าสองคำขอติดตั้งพร้อมกัน ชุดที่สองล้มทั้งชุด
    const mark = i === 0 ? `INSERT INTO meta VALUES ('schema','1')` : `UPDATE meta SET v='${i + 1}' WHERE k='schema' AND v='${i}'`;
    try { await db.batch([db.prepare(mark), ...MIGRATIONS[i]().map(s => db.prepare(s))]); }
    catch (e) { const now = Number((await db.prepare(`SELECT v FROM meta WHERE k='schema'`).first<{ v: string }>())?.v ?? 0); if (now <= i) throw e; }
  }
  ready = true;
}
