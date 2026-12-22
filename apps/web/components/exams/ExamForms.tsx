'use client';

import { useState } from 'react';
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

export interface ExamCandidate { id: number; name: string; code: string; license: string; className: string; status: string; ready: boolean; reasons: string[]; warnings: string[] }

/** Tạo đợt sát hạch: ngày, địa điểm và học viên dự thi. Học viên đủ điều kiện xếp trước; người chưa đủ hiện rõ lý do và không chọn được. */
export function CreateExamForm({ token, students, debtPolicy }: { token: string; students: ExamCandidate[]; debtPolicy?: string }) {
  const [state, run] = useFormState<FormState, FormData>(createExamAction, {});
  const ready = students.filter((s) => s.ready), notReady = students.filter((s) => !s.ready);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const toggle = (id: number, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <Card>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Tạo đợt sát hạch</h2>
      {state?.error ? <Alert><span className="whitespace-pre-line">{state.error}</span></Alert> : null}
      <form action={run} className="max-w-[1100px]">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="exam_create" />
        <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="ngay_thi" f={{ label: 'Ngày thi', type: 'date', required: true }} /><BizField name="dia_diem" f={{ label: 'Địa điểm', type: 'text', required: true }} /></div>
        <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="loai_thi" f={{ label: 'Loại kỳ thi (không bắt buộc)', type: 'select', value: '', options: [['', 'Chưa chọn (mặc định sát hạch)'], ['tot_nghiep', 'Thi tốt nghiệp'], ['sat_hach', 'Thi sát hạch']] }} /><BizField name="gio" f={{ label: 'Giờ thi (không bắt buộc)', type: 'time' }} /><BizField name="diem_don" f={{ label: 'Điểm đón (không bắt buộc)', type: 'text' }} /><BizField name="giay_to_mang_theo" f={{ label: 'Giấy tờ mang theo (cách nhau dấu phẩy; trống = mặc định)', type: 'text' }} /></div>
        <fieldset className="mb-4 rounded-lg border border-slate-200 px-3 pb-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Học viên đủ điều kiện dự thi ({ready.length})</legend>
          <div className="mb-2 flex flex-wrap items-center gap-2"><button type="button" className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold" onClick={() => setPicked(new Set(ready.map((s) => s.id)))}>Chọn tất cả người đủ điều kiện</button><button type="button" className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold" onClick={() => setPicked(new Set())}>Bỏ chọn</button><span className="text-[13px] text-slate-500">Đã chọn {picked.size}</span></div>
          <div className="grid max-h-[320px] gap-1 overflow-auto sm:grid-cols-2">{ready.map((s) => (
            <label key={s.id} className="flex items-start gap-2 py-0.5 text-sm"><input type="checkbox" name="hoc_vien_ids[]" value={s.id} checked={picked.has(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} className="mt-0.5 size-4 accent-brand" />
              <span>{s.name}<small className="block text-slate-500">{[s.code, s.license, s.className].filter(Boolean).join(' · ')}</small>{s.warnings.map((w) => <small key={w} className="block font-semibold text-amber-700">⚠ {w}</small>)}</span></label>
          ))}{!ready.length ? <p className="text-sm text-slate-500">Chưa có học viên nào đủ điều kiện.</p> : null}</div>
        </fieldset>
        {notReady.length ? (
          <details className="mb-4 rounded-lg border border-slate-200 px-3 py-2 text-sm"><summary className="cursor-pointer font-semibold text-slate-700">Chưa đủ điều kiện ({notReady.length}) — chưa chọn được</summary>
            <ul className="mb-0 mt-2 list-none space-y-2 p-0">{notReady.map((s) => (
              <li key={s.id}><span className="font-semibold text-slate-800">{s.name}</span> <small className="text-slate-500">{[s.code, s.license, s.status].filter(Boolean).join(' · ')}</small>
                <ul className="m-0 mt-0.5 list-disc pl-5 text-[13px] text-red-700">{s.reasons.map((r) => <li key={r}>{r}</li>)}</ul></li>
            ))}</ul>
          </details>
        ) : null}
        <p className="mb-4 mt-0 text-[13px] text-slate-500">Học viên phải đủ hồ sơ, giấy khám và nội dung học bắt buộc{debtPolicy === 'block' ? ', và đã đóng đủ học phí' : debtPolicy === 'warn' ? '; còn nợ học phí chỉ cảnh báo' : ''}. Các chương trình có phần thi khác nhau cần đợt riêng.</p>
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
