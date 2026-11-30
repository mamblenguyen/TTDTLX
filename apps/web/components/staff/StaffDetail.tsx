import { DocIntake, type DocItem } from '@/components/documents/DocIntake';
import { ActionForm } from '@/components/forms/ActionForm';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { dmy } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const ROLE: Record<string, string> = { admin: 'Quản trị viên', sap_lich: 'Sắp lịch', giao_vien: 'Giáo viên' };
export interface StaffDetailData {
  name: string; role: string; superAdmin: boolean; workStatus: string; phone: string; email: string; branches: string[]; info: [string, string][]; operationToken: string;
  education: { level?: string; major?: string; pedagogy?: string }; documents: DocItem[];
  items: { label: string; ok: boolean; note: string }[]; events: { at: string; actor: string; from?: string; to?: string; roleFrom?: string; roleTo?: string; reason?: string }[];
}

const Cell = ({ label, v }: { label: string; v: unknown }) => <div className="min-w-0"><small className="block text-xs text-slate-500">{label}</small><span className="break-words text-sm text-slate-800">{v === undefined || v === null || String(v) === '' ? '—' : String(v)}</span></div>;
const Fold = ({ title, badge, children, open }: { title: string; badge?: React.ReactNode; children: React.ReactNode; open?: boolean }) => <details open={open} className="mb-4 rounded-xl border border-slate-200 bg-white"><summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-[15px] font-bold text-slate-800">{title}{badge}</summary><div className="px-4 pb-4">{children}</div></details>;

/** Trang chi tiết nhân sự: thông tin, giấy tờ đã nộp (lưu được), tiêu chuẩn giáo viên, lịch sử công tác. */
export function StaffDetail({ id, d, canEdit, docsAction }: { id: number; d: StaffDetailData; canEdit: boolean; docsAction: (p: FormState, f: FormData) => Promise<FormState> }) {
  const info = new Map(d.info), teacher = d.role === 'giao_vien', okN = d.items.filter((x) => x.ok).length;
  const edu = [d.education.level, d.education.major, d.education.pedagogy ? `Sư phạm: ${d.education.pedagogy}` : ''].filter(Boolean).join(' · ');
  const worked = [info.get('Ngày bắt đầu') ? `từ ${dmy(info.get('Ngày bắt đầu')!)}` : '', info.get('Ngày kết thúc') ? `đến ${dmy(info.get('Ngày kết thúc')!)}` : ''].filter(Boolean).join(' ');
  return (
    <>
      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-4">
          <div aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-soft text-2xl font-bold text-brand">{[...d.name][0] ?? ''}</div>
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="m-0 text-xl font-bold text-slate-800">{d.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-500"><span>{info.get('Mã nhân sự') || ''}</span><Tag tone={d.role === 'admin' ? 'bad' : d.role === 'sap_lich' ? 'ok' : 'info'}>{ROLE[d.role] ?? 'Giáo viên'}</Tag>{d.superAdmin ? <Tag tone="bad">Cấp cao</Tag> : null}<Tag tone={d.workStatus === 'Đang làm việc' || !d.workStatus ? 'ok' : 'neutral'}>{d.workStatus || 'Đang làm việc'}</Tag>
              {teacher && info.get('Loại giáo viên') ? <span>· {info.get('Loại giáo viên')}</span> : null}{d.branches.length ? <span>· {d.branches.join(', ')}</span> : null}</div>
          </div>
          <div className="flex flex-wrap gap-2"><LinkButton href={adminUrl('nhan-vien')}>← Danh sách</LinkButton>{canEdit ? <LinkButton primary href={adminUrl('nhan-vien', { action: 'sua', id })}>Sửa tài khoản</LinkButton> : null}</div>
        </div>
      </Card>
      <Card className="mb-5">
        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <Cell label="Điện thoại" v={d.phone} /><Cell label="Thư điện tử" v={d.email} /><Cell label="Tên đăng nhập" v={info.get('Tên đăng nhập')} /><Cell label="Bộ phận" v={info.get('Bộ phận')} /><Cell label="Chức danh" v={info.get('Chức danh')} />
          <Cell label="Làm việc" v={worked} /><Cell label="Chi nhánh làm việc" v={d.branches.join(', ')} />{edu ? <Cell label="Trình độ / chuyên ngành" v={edu} /> : null}
          {teacher || info.get('Hạng/chuyên môn được dạy') ? <><Cell label="Hạng / chuyên môn dạy" v={info.get('Hạng/chuyên môn được dạy')} /><Cell label="Giấy phép dạy thực hành" v={[info.get('Giấy phép dạy thực hành'), info.get('Hạn giấy phép') ? `hạn ${dmy(info.get('Hạn giấy phép')!)}` : ''].filter(Boolean).join(' · ')} /><Cell label="GPLX" v={[info.get('Số GPLX'), info.get('Hạn GPLX') ? `hạn ${dmy(info.get('Hạn GPLX')!)}` : ''].filter(Boolean).join(' · ')} /></> : null}
        </div>
      </Card>
      <Fold title="Giấy tờ đã nộp" badge={<Tag>{d.documents.length} loại</Tag>} open>
        <p id="giay-to" className="mb-3 mt-0 text-[13px] text-slate-500">Bản giấy và bản scan có thể lưu cùng một giấy tờ. Tick “Đã nhận bản giấy” để ghi nhận tiếp nhận; chỉ tick “Đã kiểm tra bản giấy hợp lệ” sau khi đối chiếu.</p>
        <ActionForm action={docsAction} submit="Lưu giấy tờ" encType="multipart/form-data">
          <input type="hidden" name="operation_token" value={d.operationToken} /><input type="hidden" name="business_action" value="document_intake" />
          <DocIntake docs={d.documents} />
        </ActionForm>
      </Fold>
      {d.items.length ? (
        <Fold title="Tiêu chuẩn giáo viên theo Nghị định 94/2026/NĐ-CP" badge={<Tag tone={okN === d.items.length ? 'ok' : 'bad'}>{okN}/{d.items.length} đạt</Tag>}>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Từ 01/7/2026 không còn yêu cầu số năm lái xe; giáo viên lý thuyết không bắt buộc GPLX. Bảng này để rà soát, không chặn xếp lịch.</p>
          <DataTable head={['Tiêu chuẩn', 'Kết quả', 'Ghi chú']} rows={d.items.map((it) => [it.label, <Tag key="k" tone={it.ok ? 'ok' : 'bad'}>{it.ok ? 'Đạt' : 'Cần bổ sung'}</Tag>, it.note])} />
        </Fold>
      ) : null}
      <Fold title="Lịch sử công tác và quyền" badge={<Tag>{d.events.length}</Tag>}>
        <DataTable empty="Chưa có lịch sử công tác." head={['Thời điểm', 'Người thực hiện', 'Trạng thái công tác', 'Vai trò', 'Lý do']}
          rows={d.events.map((e) => [e.at, e.actor, `${e.from || '—'} → ${e.to || '—'}`, `${ROLE[e.roleFrom ?? ''] ?? (e.roleFrom || '—')} → ${ROLE[e.roleTo ?? ''] ?? (e.roleTo || '—')}`, e.reason || '—'])} />
      </Fold>
    </>
  );
}
