'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { confirmSubmit } from '@/components/ui/dialog';

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="danger" disabled={pending}>{pending ? 'Đang phục hồi…' : 'Phục hồi'}</Button>;
}

/** Biểu mẫu phục hồi: chọn tệp sao lưu + gõ PHUC-HOI, hỏi lại trước khi gửi. */
export function RestoreForm({ action }: { action: (f: FormData) => Promise<void> }) {
  return (
    <form action={action} encType="multipart/form-data" onSubmit={confirmSubmit('Phục hồi sẽ thay dữ liệu hiện tại. Bạn có chắc chắn muốn tiếp tục?')} className="grid w-full max-w-md gap-3">
      <label className="grid min-w-0 gap-1 text-[13px] font-bold text-slate-700">Tệp sao lưu (.json)<input type="file" name="backup_file" accept=".json,application/json" required className="w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal" /></label>
      <label className="grid min-w-0 gap-1 text-[13px] font-bold text-slate-700">Gõ PHUC-HOI để xác nhận<input name="confirm_text" pattern="PHUC-HOI" autoComplete="off" required className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] font-normal" /></label>
      <div><Submit /></div>
    </form>
  );
}
