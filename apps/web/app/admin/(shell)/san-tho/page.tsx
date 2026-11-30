import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { sanThoAction } from './actions';

export const metadata: Metadata = { title: 'Sân thô' };

interface Data { available: boolean; want?: string; text: string; next?: string; upcoming?: number; duration: number; maxPerSession: number; info: { complete: boolean } }

/** Sân thô (tự chọn) của học viên: chọn có học hay không, xem tiến độ, hướng dẫn đặt giờ. */
export default async function PracticePage() {
  const { me, shell } = await requirePage('san-tho', { allowStudent: true });
  const r = await api<Data>('/practice-me');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Chưa thực hiện được. Hãy thử lại.', type: 'error' }));
  const d = r.data, hours = String(Math.round(d.duration / 15) / 4).replace('.', ',');
  return (
    <>
      <PageHeader me={me} slug="san-tho" title="Sân thô" pending={shell.pending} />
      <Card>
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Sân thô (tự chọn)</h2>
        {!d.available ? <p className="m-0 text-sm">Khóa học của bạn không có nội dung sân thô.</p> : (
          <>
            <p className="mt-0 text-sm">Sân thô là phần <strong>làm quen xe trên sân</strong> trước khi học sa hình và đường trường. Không bắt buộc. Mỗi buổi khoảng {hours} giờ, học chung tối đa {d.maxPerSession} học viên với một thầy.</p>
            <p className="text-sm"><strong>{d.text}</strong>{d.upcoming ? ` · đã xếp ${d.upcoming} buổi sắp tới${d.next ? ` (gần nhất ${dmy(d.next.slice(0, 10))} lúc ${d.next.slice(11)})` : ''}` : ''}</p>
            <div className="flex flex-wrap gap-2.5">
              {d.want === 'yes' ? <span className="inline-flex min-h-[42px] items-center rounded-lg border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800">✓ Tôi muốn học sân thô</span> : <ConfirmForm action={sanThoAction} fields={{ want: 'yes' }} label="Tôi muốn học sân thô" variant="primary" size="md" />}
              {d.want === 'no' ? <span className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-300 bg-slate-100 px-4 text-sm font-semibold text-slate-600">✓ Không học</span> : <ConfirmForm action={sanThoAction} fields={{ want: 'no' }} label="Không học" variant="secondary" size="md" />}
            </div>
            {d.want === 'yes' && !d.info.complete ? <p className="mb-0 mt-4 text-sm text-slate-600">Đặt giờ: vào <a className="font-semibold text-brand hover:underline" href={adminUrl('lich-ca-nhan')}>Lịch học của tôi</a> → chọn nội dung <strong>Thực hành sân thô</strong> và giờ còn trống (có thể ghép vào buổi đang còn chỗ). Hoặc chờ trung tâm liên hệ xếp lịch cho bạn.</p> : null}
          </>
        )}
      </Card>
    </>
  );
}
