import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert } from '@/components/ui/Alert';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { dmy, weekdayOf } from '@/lib/format';
import { api } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Đăng ký giờ học thực hành', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

interface Cat { cat: string; label: string; note: string; duration: number; durations: number[] }
interface Info { name: string; state: 'open' | 'closed'; message?: string; cats: Cat[]; days: string[]; pending: { id: number; label: string; date: string; start: string; end: string }[] }
interface Slots { cat: string; date: string; duration: number; message: string; items: { slot: string; start: string; end: string; group: boolean; night: boolean; teacher: string }[] }

async function bookAction(form: FormData): Promise<void> {
  'use server';
  const t = String(form.get('t') ?? '').slice(0, 60), slot = String(form.get('slot') ?? '').slice(0, 60), d = String(form.get('d') ?? '').slice(0, 10), c = String(form.get('c') ?? '').slice(0, 20), dur = String(form.get('dur') ?? '').slice(0, 4);
  const r = await api<{ message?: string }>(`/thuc-hanh-public/${encodeURIComponent(t)}/book`, { method: 'POST', body: { cat: c, slot, dur } });
  const ok = r.status < 400;
  redirect(`/admin/dang-ky-thuc-hanh?t=${encodeURIComponent(t)}&c=${encodeURIComponent(c)}&d=${encodeURIComponent(d)}&dur=${encodeURIComponent(dur)}&type=${ok ? 'success' : 'error'}&msg=${encodeURIComponent((r.data?.message as string) || (ok ? 'Đã gửi đề nghị.' : 'Chưa gửi được đề nghị.'))}`);
}

/** Đăng ký giờ học thực hành (sân thô, sa hình, DAT) bằng link riêng gửi qua thông báo/Zalo, không cần đăng nhập; mã trong link quyết định học viên nào. */
export default async function PracticePublicPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const t = String(searchParams.t ?? '').slice(0, 60), title = process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';
  const r = await api<Info>(`/thuc-hanh-public/${encodeURIComponent(t)}`);
  if (r.status >= 400) return <AuthShell title={title}><Alert>{(r.data as any)?.message || 'Liên kết không hợp lệ hoặc đã hết hạn.'}</Alert><p className="text-center text-sm text-slate-600">Vui lòng liên hệ trung tâm để nhận liên kết mới.</p></AuthShell>;
  const d = r.data, base = `/admin/dang-ky-thuc-hanh?t=${encodeURIComponent(t)}`;
  const cat = d.cats.find((x) => x.cat === searchParams.c) ?? (d.cats.length === 1 ? d.cats[0] : null);
  const dur = cat?.durations.includes(Number(searchParams.dur)) ? Number(searchParams.dur) : cat?.duration ?? 0;
  const day = cat && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.d ?? '') && d.days.includes(searchParams.d!) ? searchParams.d! : '';
  const s = cat && day ? await api<Slots>(`/thuc-hanh-public/${encodeURIComponent(t)}/slots?cat=${cat.cat}&date=${day}${dur ? `&dur=${dur}` : ''}`) : null;
  const chip = (on: boolean) => `rounded-md border px-2.5 py-1.5 text-[13px] ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`;
  return (
    <AuthShell title={title} lead="Đăng ký giờ học thực hành">
      <p className="mt-0 text-sm">Xin chào <strong>{d.name}</strong></p>
      {searchParams.msg ? <Alert tone={searchParams.type === 'success' ? 'success' : 'error'}>{searchParams.msg}</Alert> : null}
      {d.state === 'closed' ? <Alert><span className="whitespace-pre-line">{d.message}</span></Alert> : (
        <>
          {d.pending.length ? <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px]"><strong>Đề nghị đang chờ duyệt:</strong>{d.pending.map((p) => <div key={p.id}>{p.label} · {weekdayOf(p.date)} {dmy(p.date)} · {p.start}–{p.end}</div>)}</div> : null}
          {d.cats.length > 1 ? (
            <>
              <p className="mb-1.5 text-sm font-semibold">1. Chọn môn</p>
              <div className="mb-4 flex flex-wrap gap-1.5">{d.cats.map((x) => <Link key={x.cat} href={`${base}&c=${x.cat}`} className={chip(x.cat === cat?.cat)}>{x.label}</Link>)}</div>
            </>
          ) : null}
          {!cat ? <p className="text-[13px] text-slate-500">Bấm một môn ở trên để tiếp tục.</p> : (
            <>
              {cat.note ? <p className="text-[13px] text-slate-600">{cat.note}</p> : null}
              {cat.durations.length ? (
                <>
                  <p className="mb-1.5 text-sm font-semibold">Thời lượng buổi học</p>
                  <div className="mb-4 flex flex-wrap gap-1.5">{cat.durations.map((m) => <Link key={m} href={`${base}&c=${cat.cat}&dur=${m}${day ? `&d=${day}` : ''}`} className={chip(m === dur)}>{m} phút</Link>)}</div>
                </>
              ) : null}
              <p className="mb-1.5 text-sm font-semibold">{d.cats.length > 1 ? '2. ' : '1. '}Chọn ngày</p>
              <div className="mb-4 flex flex-wrap gap-1.5">{d.days.map((x) => <Link key={x} href={`${base}&c=${cat.cat}${dur ? `&dur=${dur}` : ''}&d=${x}`} className={chip(x === day)}>{weekdayOf(x)} {dmy(x).slice(0, 5)}</Link>)}</div>
              {s ? (
                <>
                  <p className="mb-1.5 text-sm font-semibold">{d.cats.length > 1 ? '3. ' : '2. '}Chọn giờ ngày {dmy(day)}</p>
                  {s.data.items?.length ? (
                    <ul className="m-0 list-none space-y-2 p-0">
                      {s.data.items.map((x) => (
                        <li key={x.slot} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-sm">
                          <span><strong>{x.start}–{x.end}</strong>{x.night ? ' (tối)' : ''}<br /><small className="text-slate-500">{x.group ? 'Ghép nhóm có sẵn · ' : ''}GV {x.teacher}</small></span>
                          <ConfirmForm action={bookAction} fields={{ t, d: day, c: cat.cat, dur: dur || '', slot: x.slot }} label="Đăng ký" confirm={`Gửi đề nghị ${cat.label.toLowerCase()} ${dmy(day)} lúc ${x.start}?`} />
                        </li>
                      ))}
                    </ul>
                  ) : <Alert>{s.data.message || 'Ngày này không còn giờ trống, bạn chọn ngày khác nhé.'}</Alert>}
                </>
              ) : <p className="text-[13px] text-slate-500">Bấm một ngày ở trên để xem các giờ còn trống.</p>}
              <p className="mt-4 text-xs text-slate-500">Hệ thống tự chọn giáo viên và xe phù hợp. Đăng ký xong, trung tâm sẽ duyệt và báo kết quả cho bạn.</p>
            </>
          )}
        </>
      )}
    </AuthShell>
  );
}
