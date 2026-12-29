'use client';

import { useState, useTransition } from 'react';
import { commitImportAction, previewImportAction, type CommitResult, type Preview } from '@/app/admin/(shell)/nhap-hoc-vien/actions';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { adminUrl } from '@/lib/urls';
import { askConfirm } from '@/components/ui/dialog';

const EXAMPLE = 'Họ tên\tSố điện thoại\tHạng\nNguyễn Văn A\t0912345678\tB\nTrần Thị B\t0987654321\tB';

/** Nhập nhiều học viên: dán danh sách từ Excel / Google Sheet → xem trước (lỗi, trùng) → tạo một lượt. */
export function ImportWizard() {
  const [text, setText] = useState(''), [preview, setPreview] = useState<Preview | null>(null), [start, setStart] = useState(false);
  const [error, setError] = useState(''), [result, setResult] = useState<Extract<CommitResult, { bad: unknown }> | null>(null), [pending, run] = useTransition();
  const reg = typeof window === 'undefined' ? '' : `${window.location.origin}${adminUrl('dang-ky-hoc')}`;
  const doPreview = () => run(async () => { setError(''); setResult(null); const r = await previewImportAction(text); if ('error' in r) { setError(r.error); setPreview(null); } else setPreview(r.preview); });
  const doCommit = async () => { if (!(await askConfirm(`Tạo ${preview!.ok} học viên từ danh sách này?`))) return; run(async () => { const r = await commitImportAction(text, start); if ('error' in r) setError(r.error); else { setResult(r); setPreview(null); } }); };

  if (result) return (
    <>
      <Alert tone="success">{result.message}</Alert>
      <Card><h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Dòng chưa tạo ({result.bad.length})</h2>
        <DataTable head={['Dòng', 'Họ tên', 'Lý do']} rows={result.bad.map((x) => [x.line, x.name, x.message])} />
        <p className="mb-0 mt-3"><LinkButton href={adminUrl('hoc-vien')}>Về danh sách học viên</LinkButton></p></Card>
    </>
  );
  return (
    <>
      {error ? <Alert>{error}</Alert> : null}
      {preview ? (
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Xem trước: {preview.rows.length} dòng</h2>
          <p className="mb-3 mt-0 flex flex-wrap items-center gap-2 text-sm"><Tag tone="ok">{preview.ok} tạo được</Tag><Tag tone="warn">{preview.dup} trùng hồ sơ đã có</Tag><Tag tone="bad">{preview.bad} có lỗi</Tag>{preview.truncated ? <strong>Chỉ đọc {preview.max} dòng đầu.</strong> : null}</p>
          <DataTable head={['Dòng', 'Họ tên', 'Số điện thoại', 'Hạng', 'Tỉnh nơi ở', 'Kết quả']} rows={preview.rows.map((x) => [x.line, x.name, x.phone, x.license, <span key="t">{x.tinh_noi_o || 'Chưa rõ'}{x.can_xac_nhan_tinh ? <> <Tag tone="warn">Cần xác nhận</Tag></> : null}</span>, x.errors.length ? <Tag key="r" tone="bad">{x.errors.join('; ')}</Tag> : x.dup ? <Tag key="r" tone="warn">{x.dup} — bỏ qua</Tag> : <Tag key="r" tone="ok">Tạo mới</Tag>])} />
          {preview.ok ? (
            <div className="mt-4">
              <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={start} onChange={(e) => setStart(e.target.checked)} className="mt-0.5 size-4 accent-brand" />Cho vào học ngay (coi như hồ sơ đã đủ; chỉ áp dụng cho dòng có số điện thoại và hạng)</label>
              <div className="flex flex-wrap gap-2"><Button onClick={doCommit} disabled={pending}>{pending ? 'Đang tạo…' : `Tạo ${preview.ok} học viên`}</Button><Button variant="secondary" onClick={() => setPreview(null)}>Làm lại</Button></div>
            </div>
          ) : <div className="mt-4"><p className="mt-0 text-sm font-semibold text-danger">Không có dòng nào tạo được. Sửa danh sách rồi xem trước lại.</p><Button variant="secondary" onClick={() => setPreview(null)}>Làm lại</Button></div>}
        </Card>
      ) : (
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Nhập nhiều học viên</h2>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Dán danh sách từ Excel hoặc Google Sheet (mỗi dòng một học viên). Cột theo thứ tự <strong>Họ tên, Số điện thoại, Hạng</strong>; có thể thêm CCCD, Email, Ghi chú, Địa chỉ, Tỉnh nơi ở. Dòng không có tỉnh nơi ở vẫn tạo được, hệ thống gợi ý theo địa chỉ và đánh dấu cần xác nhận. Nếu dòng đầu là tiêu đề cột thì hệ thống tự nhận. Tối đa 200 dòng mỗi lần.</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} required placeholder={EXAMPLE} aria-label="Danh sách học viên" className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-sm" />
          <div className="mt-3"><Button onClick={doPreview} disabled={pending || !text.trim()}>{pending ? 'Đang kiểm tra…' : 'Xem trước'}</Button></div>
        </Card>
      )}
      <Card>
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Link cho học viên tự đăng ký</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Gửi link này cho học viên (Zalo, Facebook, mã QR…). Học viên điền họ tên và số điện thoại; hồ sơ vào mục <em>Mới tiếp nhận</em> và văn phòng được báo ngay. Số điện thoại có sẵn trong hồ sơ nên liên kết Zalo khớp tự động.</p>
        <input type="text" readOnly value={reg} onClick={(e) => e.currentTarget.select()} aria-label="Link đăng ký" className="mb-3 block w-full max-w-xl rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm" />
        <a className="text-sm font-semibold text-brand hover:underline" href={adminUrl('dang-ky-hoc')} target="_blank" rel="noopener noreferrer">Mở thử biểu mẫu</a>
      </Card>
    </>
  );
}
