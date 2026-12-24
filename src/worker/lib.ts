export interface Env { DB: D1Database; ASSETS: Fetcher; SETUP_CODE?: string }
export class Err extends Error { constructor(public status: number, public code: string, msg: string, public extra: object = {}) { super(msg); } }
export const bad = (m: string) => new Err(400, 'invalid', m);
export function need(ok: unknown, e: Err | string): asserts ok { if (!ok) throw typeof e === 'string' ? bad(e) : e; }
export const forbid = () => new Err(403, 'forbidden', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้');
export const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)).buffer);

// ตัดช่องว่าง คำนำหน้า และอักขระที่หน้าตาเหมือนกันแต่พิมพ์ต่างกัน
export const normName = (s: unknown) => String(s ?? '').normalize('NFC').toLowerCase().replace(/[\s\u200b-\u200d\ufeff.]/g, '').replace(/ํา/g, 'ำ').replace(/ํ([่-๋])า/g, '$1ำ').replace(/([่-๋])ํา/g, '$1ำ').replace(/เเ/g, 'แ')
  .replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ดช|ดญ|นส)(?=..)/, '');

export interface Q { id: string; text: string; type: string; required: boolean; weight: number; counts: string; options: { value: unknown; label: string }[]; allow_na?: boolean }
const blank = (a: unknown) => a === undefined || a === null || a === '' || (Array.isArray(a) && !a.length);
export function answerOk(q: Q, a: unknown): boolean {
  if (blank(a)) return !q.required;
  if (a === 'na') return !!q.allow_na;
  const has = (x: unknown) => q.options.some(o => o.value === x);
  switch (q.type) {
    case 'rating': return typeof a === 'number' && has(a);
    case 'single': return has(a);
    case 'multiple': return Array.isArray(a) && new Set(a).size === a.length && a.every(has);
    case 'yesno': return typeof a === 'boolean';
    case 'number': return typeof a === 'number' && Number.isFinite(a);
    case 'short': case 'long': return typeof a === 'string' && a.length <= 2000;
  }
  return false;
}
// ค่าเฉลี่ยถ่วงน้ำหนักเฉพาะข้อที่ตอบ N/A และช่องว่างไม่เข้าทั้งตัวตั้งและตัวหาร
export function score(qs: Q[], a: Record<string, unknown>): number | null {
  let s = 0, w = 0;
  for (const q of qs) { const x = a[q.id]; if (q.counts === 'quality' && q.type === 'rating' && typeof x === 'number') { s += q.weight * x; w += q.weight; } }
  return w ? s / w : null;
}
export function checkQuestions(qs: unknown): Q[] {
  need(Array.isArray(qs) && qs.length > 0 && qs.length <= 60, 'แบบประเมินต้องมี 1–60 ข้อ');
  const ids = new Set<string>();
  return (qs as Q[]).map((q, i) => {
    const n = `ข้อ ${i + 1}: `;
    need(typeof q.id === 'string' && /^[a-z0-9_]{1,40}$/i.test(q.id) && !ids.has(q.id), n + 'รหัสข้อซ้ำหรือไม่ถูกต้อง'); ids.add(q.id);
    need(typeof q.text === 'string' && q.text.trim(), n + 'ยังไม่มีข้อความคำถาม');
    need(['rating', 'single', 'multiple', 'yesno', 'short', 'long', 'number'].includes(q.type), n + 'ประเภทคำถามไม่ถูกต้อง');
    const choice = ['rating', 'single', 'multiple'].includes(q.type), opts = choice ? (q.options ?? []).map(o => ({ value: q.type === 'rating' ? Number(o.value) : String(o.value), label: String(o.label ?? '').trim() })) : [];
    if (choice) need(opts.length >= 2 && opts.length <= 12 && opts.every(o => o.label && (typeof o.value === 'string' ? o.value !== '' : Number.isFinite(o.value))) && new Set(opts.map(o => o.value)).size === opts.length, n + 'ต้องมีตัวเลือกอย่างน้อย 2 ตัวและไม่ซ้ำกัน');
    const weight = Number(q.weight ?? 1); need(Number.isFinite(weight) && weight >= 0 && weight <= 100, n + 'น้ำหนักไม่ถูกต้อง');
    return { id: q.id, text: q.text.trim(), type: q.type, required: !!q.required, allow_na: !!q.allow_na, weight, counts: q.type === 'rating' && ['quality', 'indicator'].includes(q.counts) ? q.counts : 'none', options: opts };
  });
}

// ---------- ผลคะแนน ----------
export interface Cell { eligible: number; never: number; n: number; sum: number; ss: number; hist: Record<string, Record<string, number>> }
export const zero = (): Cell => ({ eligible: 0, never: 0, n: 0, sum: 0, ss: 0, hist: {} });
export function add(a: Cell, b: Cell) { a.eligible += b.eligible; a.never += b.never; a.n += b.n; a.sum += b.sum; a.ss += b.ss; for (const q in b.hist) for (const k in b.hist[q]) { (a.hist[q] ??= {})[k] = (a.hist[q][k] ?? 0) + b.hist[q][k]; } return a; }
export const round2 = (x: number) => Math.round((x + 1e-9) * 100) / 100;
export function stats(c: Cell, qs: Q[], rubric: { min: number; label: string }[]) {
  const grade = (m: number) => rubric.find(r => round2(m) >= r.min)?.label ?? rubric[rubric.length - 1]?.label ?? '';
  const max = Math.max(...qs.filter(q => q.counts === 'quality').flatMap(q => q.options.map(o => Number(o.value))), 0) || 5;
  const sd = (n: number, s: number, ss: number) => n > 1 ? round2(Math.sqrt(Math.max(0, (ss - s * s / n) / (n - 1)))) : null;
  const mean = c.n ? c.sum / c.n : null, elig = c.eligible - c.never;
  return {
    n: c.n, eligible: c.eligible, never: c.never, rate: elig > 0 ? round2(c.n / elig * 100) : null,
    mean: mean === null ? null : round2(mean), sd: sd(c.n, c.sum, c.ss), pct: mean === null ? null : round2(mean / max * 100), grade: mean === null ? null : grade(mean),
    questions: qs.filter(q => q.type === 'rating' || q.type === 'single' || q.type === 'multiple' || q.type === 'yesno').map(q => {
      const h = c.hist[q.id] ?? {}; let n = 0, s = 0, ss = 0; const vals: number[] = [];
      if (q.type === 'rating') for (const o of q.options) { const v = Number(o.value), k = h[String(v)] ?? 0; n += k; s += v * k; ss += v * v * k; for (let i = 0; i < k; i++) vals.push(v); }
      vals.sort((a, b) => a - b); const mid = vals.length >> 1;
      return { id: q.id, text: q.text, type: q.type, counts: q.counts, n, na: h.na ?? 0, mean: n ? round2(s / n) : null, sd: sd(n, s, ss), median: n ? (n % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2) : null, min: vals[0] ?? null, max: vals[n - 1] ?? null, grade: n ? grade(s / n) : null, dist: q.type === 'yesno' ? [{ label: 'ใช่', k: h['1'] ?? 0 }, { label: 'ไม่ใช่', k: h['0'] ?? 0 }] : q.options.map(o => ({ label: o.label, value: o.value, k: h[String(o.value)] ?? 0 })) };
    }),
  };
}
// ซ่อนกลุ่มที่ผู้ตอบน้อย และซ่อนเพิ่มอีกกลุ่มถ้าเหลือกลุ่มที่ซ่อนเพียงกลุ่มเดียว เพื่อไม่ให้ลบกันแล้วหาค่าได้
export function suppress<T extends { cell: Cell }>(rows: T[], minN: number): (T & { hidden: boolean })[] {
  const out = rows.map(r => ({ ...r, hidden: r.cell.n > 0 && r.cell.n < minN }));
  let h = out.filter(r => r.hidden);
  while (h.length && h.reduce((s, r) => s + r.cell.n, 0) < minN) { const next = out.filter(r => !r.hidden && r.cell.n > 0).sort((a, b) => a.cell.n - b.cell.n)[0]; if (!next) break; next.hidden = true; h = out.filter(r => r.hidden); }
  return out;
}
