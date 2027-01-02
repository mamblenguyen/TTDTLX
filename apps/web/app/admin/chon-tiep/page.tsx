import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert } from '@/components/ui/Alert';
import { ZaloOaBox } from '@/components/ui/ZaloOaBox';
import { api } from '@/lib/server-api';
import { linkError } from '@/lib/link-error';

export const metadata: Metadata = { title: 'Chọn tiếp', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

interface Chon { mo: boolean; ly_do: string; nhan: string; duong_dan: string }
interface Data { name: string; mau: boolean; note?: string; da_hoc: number; toi_thieu: number; toi_da: number; da_chuyen_dat: boolean; san_tho: Chon; dat: Chon; zalo_oa?: string | null }
const nut = 'flex min-h-[48px] w-full items-center justify-center rounded-lg px-4 text-center text-[15px] font-semibold';

/** Trang "Chọn tiếp": tin Zalo chỉ có một nút, học viên chọn học thêm sân thô hoặc đăng ký DAT tại đây. Không tự chuyển trang. */
export default async function ChonTiepPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const t = String(searchParams.t ?? '').slice(0, 60), title = process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';
  const r = await api<Data>(`/san-tho-public/${encodeURIComponent(t)}/chon-tiep`);
  if (r.status >= 400) { const m = linkError(r.data); return <AuthShell title={title}><Alert>{m}</Alert>{/liên kết mới/i.test(m) ? null : <p className="text-center text-sm text-slate-600">Bạn nhắn Zalo cho trung tâm (hoặc gọi văn phòng) để nhận liên kết mới.</p>}</AuthShell>; }
  const d = r.data, mo = [d.san_tho, d.dat].filter((x) => x.mo), dong = [d.san_tho, d.dat].filter((x) => !x.mo && x.ly_do), ten = (x: Chon) => (x === d.dat ? 'DAT' : 'Sân thô');
  return (
    <AuthShell title={title} lead="Chọn nội dung học tiếp theo">
      {d.mau && d.note ? <p className="mb-4 mt-0 rounded-lg bg-slate-100 px-3 py-2 text-[13px] text-slate-700">{d.note}</p> : null}
      <p className="mt-0 text-sm">Xin chào <strong>{d.name}</strong></p>
      {d.toi_thieu ? <p className="text-sm">Anh/chị đã học <strong>{String(d.da_hoc).replace('.', ',')} buổi</strong> sân thô (bắt buộc {d.toi_thieu}, tối đa {d.toi_da}).</p> : null}
      {mo.length ? <div className="my-5 grid gap-3">{mo.map((x, i) => <a key={x.nhan} href={x.duong_dan} className={`${nut} ${i ? 'border border-brand bg-white text-brand hover:bg-slate-50' : 'bg-brand text-white hover:opacity-90'}`}>{x.nhan}</a>)}</div> : <p className="text-sm font-semibold text-slate-800">Hiện chưa có lịch để chọn.</p>}
      {dong.length ? <ul className="m-0 grid list-none gap-1.5 p-0 text-sm text-slate-700">{dong.map((x) => <li key={ten(x)}><strong>{ten(x)}:</strong> {x.ly_do}</li>)}</ul> : null}
      <ZaloOaBox url={d.zalo_oa} />
    </AuthShell>
  );
}
