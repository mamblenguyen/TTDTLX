import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { CreateExamForm, ResultsForm } from '@/components/exams/ExamForms';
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
    const r = await api<{ token: string; students: { id: number; name: string }[] }>('/sat-hach/form');
    if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    return <>{head}<CreateExamForm token={r.data.token} students={r.data.students} /></>;
  }
  if (action === 'ket-qua' && id) {
    const r = await api<{ token: string; title: string; students: { id: number; name: string }[]; parts: [string, string][] }>(`/sat-hach/results-form/${id}`);
    if (r.status >= 400) return <>{head}<Alert>Không tìm thấy đợt thi.</Alert></>;
    return <>{head}<ResultsForm examId={id} token={r.data.token} title={r.data.title} students={r.data.students} parts={r.data.parts} /></>;
  }

  const r = await api<Exam[]>('/sat-hach');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  return (
    <>
      <PageHeader me={me} slug="sat-hach" title="Kỳ thi sát hạch chính thức" pending={shell.pending} actions={<LinkButton primary href={adminUrl('sat-hach', { action: 'them-dot' })}>+ Tạo đợt sát hạch</LinkButton>} />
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
