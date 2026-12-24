export class ApiError extends Error { constructor(public code: string, m: string, public target?: string) { super(m); } }
export interface Q { id: string; text: string; type: string; required: boolean; allow_na?: boolean; options: { value: any; label: string }[] }
export interface Target { id: string; teacher: string; photo: string | null; subject: string; group: string }
export type Item = { never?: boolean; answers?: Record<string, any> };
export type Items = Record<string, Item>;
export interface Info { name: string; opens: number; closes: number; state: 'open' | 'soon' | 'closed'; org: string; logo: string | null }
export interface Form { name: string; closes: number; first: string; questions: Q[]; draft: Items; targets: Target[] }
export interface Api { demo?: boolean; logo?: string; info(t: string): Promise<Info>; start(b: { token: string; code: string; first: string; last: string }): Promise<{ session: string }>; form(s: string): Promise<Form>; draft(s: string, items: Items): Promise<unknown>; submit(s: string, items: Items): Promise<unknown>; photo(k: string): string }
async function call(method: string, path: string, body?: unknown, s?: string) {
  let r: Response; try { r = await fetch('/api/ev/' + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(s ? { 'x-ev': s } : {}) }, body: body ? JSON.stringify(body) : undefined }); } catch { throw new ApiError('offline', 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสัญญาณแล้วลองใหม่'); }
  const j: any = await r.json().catch(() => ({ error: 'server', message: 'ระบบขัดข้อง กรุณาลองใหม่' })); if (!r.ok) throw new ApiError(j.error, j.message, j.target); return j;
}
export const live: Api = { info: t => call('GET', 'info/' + encodeURIComponent(t)), start: b => call('POST', 'start', b), form: s => call('GET', 'form', undefined, s), draft: (s, items) => call('PUT', 'draft', { items }, s), submit: (s, items) => call('POST', 'submit', { items }, s), photo: k => '/api/photo/' + k };
