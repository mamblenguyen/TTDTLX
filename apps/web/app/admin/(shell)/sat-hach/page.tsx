import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { CreateExamForm, ResultsForm } from '@/components/exams/ExamForms';
import type { ExamCandidate } from '@/components/exams/ExamForms';
import { ActionForm } from '@/components/forms/ActionForm';
import { isAdmin } from '@/lib/permissions';
import { examPolicyAction } from './actions';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Kỳ thi sát hạch chính thức' };

interface Exam { id: number; title: string; results: { file?: number; student: string; attempt: number; candidate: string; summary: string; overall: string }[] }

/** Kỳ thi sát hạch: danh sách đợt và kết quả, tạo đợt, nhập kết quả. */
export default async function ExamsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('sat-hach');
  const action = searchParams.action ?? 'danh-sach', id = parseInt(searchParams.id ?? '0', 10) || 0;
  const head = <PageHeader me={me} slug="sat-hach" title="Kỳ thi sát hạch chính thức" pending={shell.pending} />;

  if (action === 'them-dot') {
    const r = await api<{ token: string; policy?: { debt: string }; students: ExamCandidate[] }>('/sat-hach/form');
    if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    return <>{head}<CreateExamForm token={r.data.token} students={r.data.students} debtPolicy={r.data.policy?.debt} /></>;
  }
  if (action === 'ket-qua' && id) {
    const r = await api<{ token: string; title: string; students: { id: number; name: string }[]; parts: [string, string][] }>(`/sat-hach/results-form/${id}`);
    if (r.status >= 400) return <>{head}<Alert>Không tìm thấy đợt thi.</Alert></>;
    return <>{head}<ResultsForm examId={id} token={r.data.token} title={r.data.title} students={r.data.students} parts={r.data.parts} /></>;
  }

  const pol = isAdmin(me) ? await api<{ debt: string }>('/sat-hach/policy') : null;
  const r = await api<Exam[]>('/sat-hach');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  return (
    <>
      <PageHeader me={me} slug="sat-hach" title="Kỳ thi sát hạch chính thức" pending={shell.pending} actions={<LinkButton primary href={adminUrl('sat-hach', { action: 'them-dot' })}>+ Tạo đợt sát hạch</LinkButton>} />
      {pol && pol.status === 200 ? (
        <Card className="mb-5">
          <h2 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Điều kiện học phí khi lập đợt thi</h2>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Hồ sơ, giấy khám và nội dung học bắt buộc luôn được kiểm tra. Học phí còn nợ xử lý theo lựa chọn dưới đây (chỉ quản trị đổi được).</p>
          <ActionForm action={examPolicyAction} submit="Lưu" className="max-w-[560px]">
            <select name="debt" defaultValue={pol.data.debt} className="mb-3 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
              <option value="off">Không xét học phí</option><option value="warn">Cảnh báo: vẫn lập được đợt thi, hiện số tiền còn nợ</option><option value="block">Chặn: phải đóng đủ học phí mới lập được đợt thi</option>
            </select>
          </ActionForm>
        </Card>
      ) : null}
      {!r.data.length ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Chưa có đợt sát hạch nào.</p> : null}
      {r.data.map((e) => (
        <Card key={e.id} className="mb-5">
          <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="m-0 text-[17px] font-bold text-slate-800">{e.title}</h2><LinkButton href={adminUrl('sat-hach', { action: 'ket-qua', id: e.id })}>Nhập kết quả</LinkButton></div>
          {e.results.filter((x) => x.file).map((x) => <p key={`${x.student}-${x.attempt}`} className="my-1 text-sm"><a className="font-semibold text-brand hover:underline" href={adminUrl('tep-ho-so', { id: x.file })}>File kết quả {x.student} lần {x.attempt}</a></p>)}
          <DataTable empty="Chưa có kết quả." head={['Học viên', 'Lần', 'Số báo danh', 'Kết quả từng phần', 'Chung']} rows={e.results.map((x) => [x.student, x.attempt, x.candidate, x.summary, x.overall])} />
        </Card>
      ))}
    </>
  );
}
