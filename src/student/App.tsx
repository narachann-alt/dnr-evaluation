import { useEffect, useRef, useState } from 'react';
import { Facet, logoUrl, Sky, Star } from '../brand';
import type { Api, Form, Info, Item, Items, Q, Target } from './api';
const when = (t: number) => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' น.';
const store = { get(k: string) { try { return localStorage.getItem(k); } catch { return null; } }, set(k: string, v: string | null) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* เบราว์เซอร์ปิดการเก็บข้อมูล */ } } };
const blank = (a: any) => a === undefined || a === null || a === '' || (Array.isArray(a) && !a.length);
const missing = (qs: Q[], it?: Item) => it?.never ? [] : qs.filter(q => q.required && blank(it?.answers?.[q.id])).map(q => q.id);

export default function App({ api, token }: { api: Api; token: string }) {
  const key = 'dnr-ev-' + token.slice(0, 12), [info, setInfo] = useState<Info | null>(null), [err, setErr] = useState(''), [form, setForm] = useState<Form | null>(null), [sess, setSess] = useState(''), [done, setDone] = useState(false), [resume, setResume] = useState<string | null>(null), [note, setNote] = useState('');
  useEffect(() => { api.info(token).then(i => { setInfo(i); if (i.state === 'open') setResume(store.get(key)); }, e => setErr(e.message)); }, []);
  const open = async (s: string) => { const f = await api.form(s); setSess(s); setForm(f); store.set(key, s); };
  const leave = (msg = '') => { store.set(key, null); setForm(null); setSess(''); setResume(null); setNote(msg); scrollTo(0, 0); };
  const top = !form && !done && !err && info, logo = info?.logo ? api.photo(info.logo) : api.logo ?? logoUrl(null);
  return <div className="min-h-dvh flex flex-col">
    <header className="relative overflow-hidden bg-navy text-white">{top ? <><Sky className="w-[30rem] -right-36 -top-24" /><div className="relative max-w-xl mx-auto px-5 pt-8 pb-16"><img src={logo} alt="ตราโรงเรียน" className="w-24 h-24 object-contain mb-4" /><p className="text-[#c9d6e6]">{info.org}</p><h1 className="text-[1.75rem] leading-snug">{info.name}</h1>{info.state === 'open' && <p className="text-[#c9d6e6] mt-1">ปิดรับ {when(info.closes)}</p>}</div></>
      : <div className="max-w-xl mx-auto px-4 py-2.5 flex items-center gap-3"><img src={logo} alt="" className="w-11 h-11 object-contain" /><div className="min-w-0"><div className="font-semibold leading-snug">{info?.org ?? 'DNR Evaluation'}</div>{info && <div className="text-sm text-[#c9d6e6] leading-snug">{info.name}</div>}</div></div>}</header>
    {api.demo && <div className="bg-[#fbf1dc] text-[#6b4c10] text-sm text-center px-4 py-1.5">ตัวอย่างสำหรับทดลอง ข้อมูลสมมติ คำตอบไม่ถูกบันทึก</div>}
    <main className={'flex-1 w-full max-w-xl mx-auto px-4 pb-8 ' + (top ? '-mt-9 relative' : 'pt-5')}>
      {err ? <Msg title="เปิดแบบประเมินไม่ได้" text={err} /> : !info ? <p className="text-mute" role="status">กำลังโหลด…</p>
        : done ? <div className="text-center pt-14" role="status"><Facet a="#E0B45C" b="#B98A34" className="w-32 mx-auto mb-6 pop" /><h1 className="text-[1.75rem] leading-snug mb-2">ส่งแบบประเมินเรียบร้อยแล้ว</h1><p className="text-mute">ขอบคุณที่ช่วยให้การเรียนการสอนดีขึ้น<br />ปิดหน้านี้ได้เลย</p></div>
        : form ? <Fill api={api} form={form} sess={sess} leave={leave} finish={() => { store.set(key, null); setDone(true); scrollTo(0, 0); }} />
        : info.state === 'soon' ? <Msg title="ยังไม่ถึงเวลาเปิดประเมิน" text={`เปิดให้ทำตั้งแต่ ${when(info.opens)}`} /> : info.state === 'closed' ? <Msg title="ปิดรับแบบประเมินแล้ว" text={`ปิดเมื่อ ${when(info.closes)} หากยังไม่ได้ทำ กรุณาติดต่อฝ่ายที่ดูแล`} />
        : resume ? <Resume go={() => open(resume).catch(e => leave(e.message))} other={() => leave()} />
        : <Login api={api} token={token} open={open} note={note} />}
    </main></div>;
}
const Msg = ({ title, text }: { title: string; text: string }) => <div className="card p-6 text-center" role="status"><h2 className="text-xl mb-1">{title}</h2><p className="text-mute">{text}</p></div>;
const Resume = ({ go, other }: { go: () => void; other: () => void }) => <div className="card p-5"><h2 className="text-xl mb-1">มีแบบประเมินที่ทำค้างไว้ในเครื่องนี้</h2><p className="text-mute mb-5">ถ้าไม่ใช่ของนักเรียน ให้เลือก “ไม่ใช่ของฉัน”</p><button className="btn w-full mb-2" onClick={go}>ทำต่อจากเดิม</button><button className="btn2 w-full" onClick={other}>ไม่ใช่ของฉัน</button></div>;

function Login({ api, token, open, note }: { api: Api; token: string; open: (s: string) => Promise<void>; note: string }) {
  const [v, setV] = useState({ code: '', first: '', last: '' }), [busy, setBusy] = useState(false), [err, setErr] = useState(note);
  const f = (k: keyof typeof v, label: string, ph: string, x: object = {}) => <label className="block mb-4"><span className="lbl">{label}</span><input className="inp text-lg" value={v[k]} placeholder={ph} autoComplete="off" onChange={e => setV({ ...v, [k]: e.target.value })} {...x} /></label>;
  return <form className="card p-5" onSubmit={async e => { e.preventDefault(); if (!v.code.trim() || !v.first.trim() || !v.last.trim()) return setErr('กรอกให้ครบทั้งสามช่อง'); setBusy(true); setErr(''); try { await open((await api.start({ token, ...v })).session); scrollTo(0, 0); } catch (x: any) { setErr(x.message); setBusy(false); } }}>
    {f('code', 'รหัสนักเรียน', 'ตามบัตรนักเรียน', { autoCapitalize: 'characters' })}{f('first', 'ชื่อ', 'ไม่ต้องใส่คำนำหน้า')}{f('last', 'นามสกุล', 'ตามทะเบียนนักเรียน')}
    {err && <p className="text-bad mb-3" role="alert">{err}</p>}
    <button className="btn w-full text-lg min-h-13" disabled={busy}>{busy ? 'กำลังตรวจสอบ…' : 'เริ่มทำแบบประเมิน'}</button>
    <p className="text-sm text-mute mt-6">ครูและผู้บริหารจะไม่เห็นว่าใครตอบอะไร ระบบบันทึกเพียงว่านักเรียนส่งแบบประเมินแล้ว</p></form>;
}

function Fill({ api, form, sess, leave, finish }: { api: Api; form: Form; sess: string; leave: (m?: string) => void; finish: () => void }) {
  const { questions: qs, targets: ts } = form, [items, setItems] = useState<Items>(form.draft), [cur, setCur] = useState<number | null>(null), [save, setSave] = useState<'' | 'saving' | 'saved' | 'fail'>(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ask, setAsk] = useState(false);
  const timer = useRef(0), latest = useRef(items), isDone = (t: Target) => !!items[t.id] && !missing(qs, items[t.id]).length, n = ts.filter(isDone).length;
  const push = () => { clearTimeout(timer.current); setSave('saving'); api.draft(sess, latest.current).then(() => setSave('saved'), e => e.code === 'session' ? leave(e.message) : setSave('fail')); };
  const change = (id: string, it: Item) => { latest.current = { ...latest.current, [id]: it }; setItems(latest.current); clearTimeout(timer.current); timer.current = window.setTimeout(push, 4000); };
  const go = (i: number | null) => { if (timer.current && cur !== null) push(); setCur(i); scrollTo(0, 0); };
  const send = async () => { clearTimeout(timer.current); setBusy(true); setErr(''); try { await api.submit(sess, latest.current); finish(); } catch (e: any) { if (e.code === 'already_submitted') return finish(); setBusy(false); setAsk(false); if (e.code === 'session') return leave(e.message); setErr(e.message); if (e.target) setCur(ts.findIndex(t => t.id === e.target)); } };
  if (cur !== null) return <One key={ts[cur].id} api={api} t={ts[cur]} qs={qs} it={items[ts[cur].id]} pos={`${cur + 1} จาก ${ts.length}`} change={it => change(ts[cur].id, it)} back={() => go(null)} next={() => { const j = ts.findIndex((t, i) => i > cur && !isDone(t)), k = j >= 0 ? j : ts.findIndex((t, i) => i !== cur && !isDone(t)); go(k >= 0 ? k : null); }} last={ts.every((t, i) => i === cur || isDone(t))} save={save} />;
  return <div><h1 className="text-2xl">สวัสดี {form.first}</h1><p className="text-mute mb-4">เลือกผู้สอนเพื่อประเมินทีละคน</p>
    <div className="flex items-end justify-between gap-3 mb-4"><div><div className="flex flex-wrap gap-1 mb-1 text-mute" aria-hidden>{ts.length <= 14 && ts.map(t => <Star key={t.id} on={isDone(t)} className="w-7 h-7" />)}</div>ประเมินแล้ว <b>{n}</b> จาก {ts.length} คน</div><span className="text-sm"><Saved s={save} /></span></div>
    <ul className="space-y-2.5 mb-6">{ts.map((t, i) => <li key={t.id}><button onClick={() => go(i)} className={'card w-full p-3 flex items-center gap-4 text-left hover:border-navy ' + (isDone(t) ? 'bg-[#fdfaf2]! border-[#e6d3a5]!' : '')}><Face api={api} t={t} /><span className="flex-1 min-w-0"><b className="block leading-snug text-[17px]">{t.teacher}</b><span className="text-mute">{t.subject}</span></span>
      {isDone(t) ? <span className="flex flex-col items-center text-sm text-[#6b4c10]"><Star on className="w-6 h-6" />{items[t.id].never ? 'ไม่เคยเรียน' : 'เสร็จแล้ว'}</span> : <span className="font-semibold text-blue whitespace-nowrap">{items[t.id] ? 'ทำต่อ' : 'ประเมิน'}</span>}</button></li>)}</ul>
    {err && <p className="text-bad mb-3" role="alert">{err}</p>}
    {ask ? <div className="card p-5 border-navy" role="alertdialog" aria-label="ยืนยันการส่ง"><b className="text-lg">ยืนยันส่งแบบประเมิน?</b><p className="text-mute mb-4">ส่งแล้วจะกลับมาแก้ไขไม่ได้</p><button className="btn w-full mb-2" disabled={busy} onClick={send}>{busy ? 'กำลังส่ง…' : 'ยืนยันส่ง'}</button><button className="btn2 w-full" disabled={busy} onClick={() => setAsk(false)}>กลับไปตรวจ</button></div>
      : <button className="btn w-full text-lg min-h-13" disabled={n < ts.length} onClick={() => setAsk(true)}>{n < ts.length ? `ส่งได้เมื่อครบ (เหลือ ${ts.length - n} คน)` : 'ส่งแบบประเมิน'}</button>}
    <button className="block mx-auto mt-5 min-h-11 text-sm text-mute underline" onClick={() => leave()}>ออก ไม่ใช่เครื่องของฉัน</button></div>;
}
const Saved = ({ s }: { s: string }) => <span className={s === 'fail' ? 'text-bad' : 'text-mute'} role="status">{s === 'saving' ? 'กำลังบันทึก…' : s === 'saved' ? 'บันทึกแล้ว' : s === 'fail' ? 'บันทึกไม่สำเร็จ ตรวจอินเทอร์เน็ต' : ''}</span>;
const Face = ({ api, t, big }: { api: Api; t: Target; big?: boolean }) => t.photo ? <img src={api.photo(t.photo)} alt="" className={(big ? 'w-24 h-24' : 'w-16 h-16') + ' rounded-full object-cover bg-sky shrink-0'} /> : <span aria-hidden className={(big ? 'w-24 h-24 text-4xl' : 'w-16 h-16 text-2xl') + ' big rounded-full bg-sky text-navy grid place-items-center shrink-0'}>{t.teacher.replace(/^(นางสาว|นาย|นาง|ดร\.|ผศ\.|รศ\.|ว่าที่ร้อยตรี)\s*/, '').replace(/^[เแโใไ]/, '')[0]}</span>;

function One({ api, t, qs, it, pos, change, back, next, last, save }: { api: Api; t: Target; qs: Q[]; it?: Item; pos: string; change: (i: Item) => void; back: () => void; next: () => void; last: boolean; save: string }) {
  const [warn, setWarn] = useState<string[]>([]), a = it?.answers ?? {}, set = (id: string, v: any) => { change({ answers: { ...a, [id]: v } }); setWarn(w => w.filter(x => x !== id)); };
  const ok = () => { const m = missing(qs, it ?? { answers: {} }); if (m.length) { setWarn(m); document.getElementById('q-' + m[0])?.scrollIntoView({ block: 'center' }); } else next(); };
  return <div><div className="flex justify-between items-center text-sm mb-3"><button className="min-h-11 pr-4 text-blue font-semibold" onClick={back}>← รายชื่อผู้สอน</button><span className="text-mute">คนที่ {pos}</span></div>
    <div className="relative overflow-hidden rounded-xl bg-navy text-white p-4 mb-2 flex items-center gap-4"><Sky className="w-56 -right-14 -top-12" /><Face api={api} t={t} big /><div className="relative min-w-0"><h1 className="text-[1.4rem] leading-snug">{t.teacher}</h1><p className="text-[#c9d6e6]">{t.subject}<br />{t.group}</p></div></div>
    <label className="flex items-center gap-3 min-h-12 mb-4 border-b border-line"><input type="checkbox" className="w-5 h-5 accent-navy" checked={!!it?.never} onChange={e => change(e.target.checked ? { never: true } : { answers: {} })} />ไม่เคยเรียนกับผู้สอนคนนี้</label>
    {!it?.never && qs.map((q, i) => <Field key={q.id} q={q} n={i + 1} v={a[q.id]} set={v => set(q.id, v)} warn={warn.includes(q.id)} />)}
    {warn.length > 0 && <p className="text-bad mb-3" role="alert">ยังไม่ได้ตอบ {warn.length} ข้อ</p>}
    <button className="btn w-full text-lg min-h-13" onClick={ok}>{last ? 'บันทึก แล้วไปหน้าส่ง' : 'บันทึก แล้วไปคนถัดไป'}</button><p className="text-sm text-center mt-2 min-h-6"><Saved s={save} /></p></div>;
}
function Field({ q, n, v, set, warn }: { q: Q; n: number; v: any; set: (v: any) => void; warn: boolean }) {
  const opts = q.type === 'yesno' ? [{ value: true, label: 'ใช่' }, { value: false, label: 'ไม่ใช่' }] : q.options, multi = q.type === 'multiple', on = (x: any) => multi ? (v ?? []).includes(x) : v === x, pick = (x: any) => set(multi ? (on(x) ? v.filter((y: any) => y !== x) : [...(v ?? []), x]) : x);
  const list = q.type === 'rating' ? [...opts].sort((a, b) => a.value - b.value) : opts;
  return <fieldset id={'q-' + q.id} className={'mb-6 ' + (warn ? 'border-l-4 border-bad pl-3' : '')}><legend className="font-semibold mb-2">{n}. {q.text}{!q.required && <span className="font-normal text-mute"> (ไม่บังคับ)</span>}</legend>
    {q.type === 'rating' ? <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0,1fr))` }}>{list.map(o => <label key={o.value} className={'relative rounded-lg border text-center py-2 cursor-pointer select-none has-[:focus-visible]:outline-3 outline-blue ' + (on(o.value) ? 'bg-navy text-white border-navy' : 'bg-white border-[#9fb0c3]')}><input type="radio" name={q.id} className="absolute opacity-0" checked={on(o.value)} onChange={() => pick(o.value)} /><span className="block text-xl font-semibold leading-tight">{o.value}</span><span className="block text-[12.5px] leading-tight px-0.5">{o.label}</span></label>)}</div>
      : ['single', 'multiple', 'yesno'].includes(q.type) ? <div className="space-y-2">{list.map(o => <label key={String(o.value)} className={'flex items-center gap-3 rounded-lg border px-3 min-h-12 cursor-pointer ' + (on(o.value) ? 'border-navy bg-sky' : 'bg-white border-[#9fb0c3]')}><input type={multi ? 'checkbox' : 'radio'} name={q.id} className="w-5 h-5 accent-navy" checked={on(o.value)} onChange={() => pick(o.value)} />{o.label}</label>)}</div>
      : q.type === 'long' ? <textarea className="inp" rows={4} maxLength={2000} value={v ?? ''} onChange={e => set(e.target.value)} aria-label={q.text} /> : <input className="inp" maxLength={2000} type={q.type === 'number' ? 'number' : 'text'} inputMode={q.type === 'number' ? 'decimal' : undefined} value={v ?? ''} aria-label={q.text} onChange={e => set(q.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />}
    {q.allow_na && <label className="flex items-center gap-2 mt-1 min-h-11 text-sm text-mute"><input type="checkbox" className="w-5 h-5 accent-navy" checked={v === 'na'} onChange={e => set(e.target.checked ? 'na' : undefined)} />ไม่สามารถประเมินได้</label>}
  </fieldset>;
}
