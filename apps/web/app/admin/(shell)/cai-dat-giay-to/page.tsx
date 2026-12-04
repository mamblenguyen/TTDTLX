import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FAIL_MSG } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { saveDocSettingsAction } from './actions';

export const metadata: Metadata = { title: 'Giấy tờ theo hạng' };

interface Data { admin: boolean; columns: string[]; config: Record<string, string[]>; catalog: { type: string; label: string; note: string; group: string; scope?: string }[] }

/** Cài đặt → Giấy tờ bắt buộc theo hạng: tick ô để đặt giấy tờ là bắt buộc với hạng đó. */
export default async function DocSettingsPage() {
  const { me, shell } = await requirePage('cai-dat-giay-to');
  const r = await api<Data>('/settings/documents');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const { admin, columns, config, catalog } = r.data;
  let stage = '';
  return (
    <>
      <PageHeader me={me} slug="cai-dat-giay-to" title="Giấy tờ theo hạng" pending={shell.pending} />
      <Card>
        <h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">Giấy tờ bắt buộc theo hạng</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Tick vào ô để đặt giấy tờ là <strong>bắt buộc</strong> với hạng đó. Ô không tick: giấy tờ vẫn hiện để nộp nếu có, nhưng không chặn duyệt hồ sơ/lập đợt thi. Áp dụng cho form thêm/sửa học viên, trang chi tiết và bước kiểm tra hồ sơ. Hồ sơ tiếp nhận trước 17/10/2026 chỉ hiện cảnh báo.</p>
        <form action={saveDocSettingsAction}>
          <div className="mb-3 overflow-x-auto rounded-xl border border-slate-200">
            <table className="rtable w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5">Giấy tờ</th>{columns.map((k) => <th key={k} className="px-2 py-2.5 text-center">{k}</th>)}</tr></thead>
              <tbody>
                {catalog.map((d) => {
                  const head = d.group !== stage ? ((stage = d.group), <tr key={`g-${d.group}`} className="bg-slate-100"><td colSpan={columns.length + 1} className="px-3 py-2 text-xs font-bold uppercase text-slate-600">{d.group === 'hoc' ? 'Hồ sơ đăng ký học' : 'Hồ sơ dự sát hạch'}</td></tr>) : null;
                  return [head, (
                    <tr key={d.type} className="border-t border-slate-100">
                      <td className="min-w-[220px] px-3 py-2"><strong>{d.label}</strong>{d.scope === 'foreign' ? <small className="text-slate-500"> (người nước ngoài)</small> : d.scope === 'vn' ? <small className="text-slate-500"> (người Việt Nam)</small> : null}<small className="block text-slate-500">{d.note}</small></td>
                      {columns.map((k) => <td key={k} className="px-2 py-2 text-center"><input type="checkbox" name={`req[${d.type}][]`} value={k} aria-label={`${d.label} – hạng ${k}`} defaultChecked={(config[d.type] ?? []).includes(k)} disabled={!admin} className="size-4 accent-brand" /></td>)}
                    </tr>)];
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-0 text-[13px] text-slate-500">Theo quy định pháp luật: bản khai thời gian lái xe an toàn là thành phần hồ sơ nâng hạng (Điều 14 TT 14/2025/TT-BXD) và giấy khám sức khỏe còn hiệu lực là bắt buộc khi dự sát hạch. Hạn giấy khám sức khỏe, độ tuổi và thời gian lái xe an toàn vẫn được kiểm tra riêng.</p>
          {admin ? <div className="flex flex-wrap gap-2"><Button type="submit" name="save" value="1">Lưu cấu hình</Button><Button type="submit" variant="secondary" name="reset" value="1">Khôi phục mặc định</Button></div> : null}
        </form>
      </Card>
    </>
  );
}
