export const logoUrl = (k: string | null | undefined) => k ? '/api/photo/' + k : '/logo.png';
const pt = (i: number, r: number) => { const a = -Math.PI / 2 + i * Math.PI / 5; return [50 + r * Math.cos(a), 50 + r * Math.sin(a)].map(x => x.toFixed(2)).join(','); };
const P = Array.from({ length: 10 }, (_, i) => pt(i, i % 2 ? 19.1 : 50));
// ดาวเหลี่ยมแบบเดียวกับดาวกลางตราโรงเรียน: แต่ละแฉกแบ่งเป็นด้านสว่างและด้านมืด
export const Facet = ({ a, b, className }: { a: string; b: string; className?: string }) => <svg viewBox="0 0 100 100" className={className} aria-hidden>{P.map((p, i) => <polygon key={i} points={`50,50 ${p} ${P[(i + 1) % 10]}`} fill={i % 2 ? b : a} />)}</svg>;
export const Star = ({ on, className = 'w-6 h-6' }: { on: boolean; className?: string }) => on ? <Facet a="#E0B45C" b="#B98A34" className={className} /> : <svg viewBox="0 0 100 100" className={className} aria-hidden><polygon points={P.join(' ')} fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" opacity=".45" /></svg>;
// พื้นกรมท่ากับดาวเหลี่ยมขนาดใหญ่ เอกลักษณ์ของระบบ
export const Sky = ({ className = '' }: { className?: string }) => <Facet a="#24476c" b="#0d1f35" className={'absolute pointer-events-none opacity-70 ' + className} />;
