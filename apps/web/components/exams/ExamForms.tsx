'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { createExamAction, examResultsAction } from '@/app/admin/(shell)/sat-hach/actions';
import { BizField } from '@/components/forms/BizForm';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import type { FormState } from '@/types/auth';
import { adminUrl } from '@/lib/urls';

function Submit({ children }: { children: string }) { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : children}</Button>; }

/** Tạo đợt sát hạch: ngày, địa điểm và học viên dự thi. */
export function CreateExamForm({ token, students }: { token: string; students: { id: number; name: string }[] }) {
  const [state, run] = useFormState<FormState, FormData>(createExamAction, {});
  return (
    <Card>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Tạo đợt sát hạch</h2>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} className="max-w-[1100px]">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="exam_create" />
        <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="ngay_thi" f={{ label: 'Ngày thi', type: 'date', required: true }} /><BizField name="dia_diem" f={{ label: 'Địa điểm', type: 'text', required: true }} /></div>
        <fieldset className="mb-4 rounded-lg border border-slate-200 px-3 pb-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Học viên dự thi</legend>
          <div className="grid max-h-[320px] gap-1 overflow-auto sm:grid-cols-2">{students.map((s) => <label key={s.id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" name="hoc_vien_ids[]" value={s.id} className="size-4 accent-brand" />{s.name}</label>)}{!students.length ? <p className="text-sm text-slate-500">Chưa có học viên đủ điều kiện.</p> : null}</div>
        </fieldset>
        <p className="mb-4 mt-0 text-[13px] text-slate-500">Học viên phải đủ điều kiện; các chương trình có phần thi khác nhau cần đợt riêng.</p>
        <div className="flex gap-2.5"><Submit>Lưu</Submit><LinkButton href={adminUrl('sat-hach')}>Hủy</LinkButton></div>
      </form>
    </Card>
  );
}

const RESULT: [string, string][] = [['', '— Chưa chấm —'], ['dat', 'Đạt'], ['khong_dat', 'Không đạt'], ['vang', 'Vắng']];

/** Nhập kết quả sát hạch từng học viên (lần thi, số báo danh, kết quả từng phần, điểm, biên bản). */
export function ResultsForm({ examId, token, title, students, parts }: { examId: number; token: string; title: string; students: { id: number; name: string }[]; parts: [string, string][] }) {
  const [state, run] = useFormState<FormState, FormData>(examResultsAction, {});
  return (
    <Card>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Nhập kết quả — {title}</h2>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} encType="multipart/form-data" className="max-w-[1100px]">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="exam_results" /><input type="hidden" name="exam_id" value={examId} />
        {students.map((s) => (
          <section key={s.id} className="mb-5 rounded-lg border border-slate-200 p-3.5">
            <h3 className="mb-3 mt-0 text-[15px] font-bold text-slate-800">{s.name}</h3>
            <div className="grid gap-x-5 sm:grid-cols-2">
              <BizField name={`ket_qua[${s.id}][lan_thi]`} f={{ label: 'Lần thi', type: 'number', required: true, value: '1' }} />
              <BizField name={`ket_qua[${s.id}][candidate_no]`} f={{ label: 'Số báo danh' }} />
              {parts.map(([p, label]) => (
                <div key={p} className="contents">
                  <BizField name={`ket_qua[${s.id}][${p}]`} f={{ label, type: 'select', required: true, options: RESULT }} />
                  <BizField name={`ket_qua[${s.id}][scores][${p}]`} f={{ label: `Điểm ${label} (nếu có)`, type: 'number' }} />
                </div>
              ))}
              <BizField name={`evidence_${s.id}`} f={{ label: 'Biên bản / file kết quả', type: 'file' }} />
            </div>
          </section>
        ))}
        <p className="mb-4 mt-0 text-[13px] text-slate-500">Kết quả đã ghi không bị ghi đè. Chỉ chọn số lần thi chưa ghi trong đợt này.</p>
        <div className="flex gap-2.5"><Submit>Lưu</Submit><LinkButton href={adminUrl('sat-hach')}>Hủy</LinkButton></div>
      </form>
    </Card>
  );
}
