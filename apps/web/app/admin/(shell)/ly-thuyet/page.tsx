import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import type { TheoryData, TheorySession } from '@/components/students/TheoryOfficeCard';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { FAIL_MSG } from '@/lib/biz';
import { dmy, weekdayOf } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { confirmTheoryAction, enrollTheoryAction } from './actions';

export const metadata: Metadata = { title: 'Lịch học lý thuyết' };
export const dynamic = 'force-dynamic';

type Mine = Omit<TheoryData, 'zalo' | 'pendingMode' | 'sessions'> & { pendingMode?: string; modes: { offline: string; online: string }; sessions: (TheorySession & { canConfirm?: boolean })[]; message?: string };

/** Trang lý thuyết của học viên: chọn online/trực tiếp, xem lịch các buổi và xác nhận tham gia. */
export default async function TheoryPage() {
  const { me, shell } = await requirePage('ly-thuyet', { allowStudent: true });
  const r = await api<Mine>('/theory/me');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: r.data?.message || FAIL_MSG, type: 'error' }));
  const p = r.data;
  const head = <PageHeader me={me} slug="ly-thuyet" title="Lịch học lý thuyết" pending={shell.pending} />;
  if (!p.enabled || !p.eligible) return <>{head}<Card><p className="m-0 text-sm">Hạng đăng ký của bạn không học lý thuyết theo lịch cố định của trung tâm.</p></Card></>;
  if (!p.mode) {
    const modes: [string, string][] = [['offline', p.modes.offline], ['online', p.modes.online]];
    return (
      <>{head}
        <Card>
          {p.pendingMode ? <p className="mt-0 text-sm">Bạn đã chọn <strong>{p.pendingLabel}</strong>. Trung tâm duyệt và xếp lịch vào thứ Hai hằng tuần, bạn sẽ nhận thông báo kèm ngày giờ và link học. Bạn vẫn có thể đổi lựa chọn trước khi được duyệt.</p> : null}
          <p className="mt-0 text-sm">{p.pendingMode ? 'Đổi hình thức học:' : 'Chọn hình thức học lý thuyết. Trung tâm sẽ duyệt và xếp lịch cho bạn vào thứ Hai hằng tuần.'}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {modes.map(([m, l]) => (
              <div key={m} className="rounded-xl border border-slate-200 p-4">
                <strong className="text-[15px]">{l}</strong>
                <p className="mb-3 mt-1 text-sm text-slate-500">{p.total} buổi, mỗi tuần một buổi</p>
                {p.pendingMode === m ? <Tag tone="ok">Đang chọn</Tag> : <ConfirmForm action={enrollTheoryAction} fields={{ mode: m }} label={`Chọn ${l.split(' (')[0].toLowerCase()}`} size="md" />}
              </div>
            ))}
          </div>
        </Card>
      </>
    );
  }
  return (
    <>{head}
      <p className="mb-3 mt-0 text-sm"><strong>{p.modeLabel}</strong> · bạn đã xác nhận {p.confirmedCount}/{p.total} buổi.</p>
      <DataTable empty="Chưa có buổi nào." head={['Buổi', 'Ngày', 'Giờ', 'Hình thức', 'Link / Địa điểm', 'Giáo viên', 'Trạng thái', 'Thao tác']}
        rows={p.sessions.map((s) => [`${s.no}/${p.total}`, `${weekdayOf(s.date)} ${dmy(s.date)}`, `${s.start} - ${s.end}`, s.modeLabel,
          s.mode === 'online' ? (s.joinUrl ? <span key="w"><a className="font-semibold text-brand hover:underline" target="_blank" rel="noopener noreferrer" href={s.joinUrl}>Vào lớp học online</a>{s.passcode ? <small className="block text-slate-500">Mật khẩu: {s.passcode}</small> : null}</span> : <small key="w">Link học sẽ được gửi sau</small>) : s.place || 'Địa điểm sẽ được thông báo',
          s.teacher || '—', <Tag key="t" tone={s.confirmed ? 'ok' : s.absent ? 'bad' : 'neutral'}>{s.confirmed ? 'Đã xác nhận' : s.absent ? 'Không xác nhận' : 'Chờ xác nhận'}</Tag>,
          s.canConfirm ? <ConfirmForm key="c" action={confirmTheoryAction} fields={{ session_id: s.id }} label="Xác nhận tham gia" /> : '—'])} />
      <p className="mt-4 text-[13px] text-slate-500">Bấm <strong>Xác nhận tham gia</strong> để báo bạn sẽ đến học (xác nhận được ngay khi đã có lịch). Việc xác nhận <strong>không ảnh hưởng tiến độ</strong>. Hết {p.total} tuần, tiến độ lý thuyết tự động được tính hoàn thành, kể cả khi bạn vắng một số buổi.</p>
      {p.finished ? null : <p className="text-[13px] text-slate-500">Muốn đổi hình thức học, hãy liên hệ trung tâm.</p>}
    </>
  );
}
