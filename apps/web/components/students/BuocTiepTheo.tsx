import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { adminUrl } from '@/lib/urls';

export interface BuocHocVien { so: number; ten: string; viec: string; giai: string; canLam: boolean; nut: { nhan: string; page: string; args?: Record<string, string | number>; quyen?: string } | null }
const TEN = ['Nhận hồ sơ', 'Đóng học phí', 'Lý thuyết', 'Thực hành', 'Dự thi', 'Nhận bằng'];

/** Đầu hồ sơ: học viên đang ở bước nào và việc duy nhất cần làm tiếp. */
export function BuocTiepTheo({ b, duoc }: { b: BuocHocVien; /** Người xem có vào được mục cần mở không. */ duoc: (quyen: string) => boolean }) {
  const mo = b.nut && (!b.nut.quyen || duoc(b.nut.quyen));
  return (
    <Card className={`mb-4 ${b.canLam ? 'border-amber-300' : ''}`}>
      <ol aria-label="Các bước của học viên" className="m-0 mb-3 flex list-none flex-wrap gap-x-1.5 gap-y-1.5 p-0">{TEN.map((t, i) => (
        <li key={t} aria-current={i + 1 === b.so ? 'step' : undefined} className={`rounded-full px-3 py-1 text-[13px] font-semibold ${i + 1 === b.so ? 'bg-brand text-white' : i + 1 < b.so ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>{i + 1 < b.so ? '✓' : `${i + 1}.`} {t}</li>
      ))}</ol>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-64"><small className="block text-[13px] text-slate-500">{b.canLam ? 'Việc cần làm tiếp' : 'Hiện tại'}</small><strong className="block text-[17px] text-slate-800">{b.viec}</strong><span className="text-sm text-slate-600">{b.giai}</span></div>
        {b.nut ? mo ? <LinkButton primary href={adminUrl(b.nut.page, b.nut.args)}>{b.nut.nhan}</LinkButton> : <span className="text-sm font-semibold text-amber-800">Báo người phụ trách mục này làm giúp.</span> : null}
      </div>
    </Card>
  );
}
