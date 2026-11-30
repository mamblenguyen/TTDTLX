'use client';

import { useFormStatus } from 'react-dom';
import { addDatPhotosAction } from '@/app/admin/(shell)/lich-nghiep-vu/actions';
import { Button } from '@/components/ui/Button';

function Go() { const { pending } = useFormStatus(); return <Button type="submit" size="sm" disabled={pending}>{pending ? 'Đang tải…' : 'Thêm ảnh'}</Button>; }

/** Bổ sung ảnh phiên chạy DAT sau khi đã điểm danh (không đổi giờ/km). */
export function DatPhotos({ sid, members }: { sid: number; members: { id: number; name: string }[] }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 mt-0 text-base font-bold text-slate-800">Bổ sung ảnh phiên chạy</h3>
      {members.map((m) => (
        <form key={m.id} action={addDatPhotosAction} encType="multipart/form-data" className="mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
          <input type="hidden" name="session_id" value={sid} /><input type="hidden" name="student_id" value={m.id} />
          <span className="min-w-[140px] text-sm font-semibold">{m.name}</span>
          <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required aria-label={`Thêm ảnh cho ${m.name}`} className="text-sm" /><Go />
        </form>
      ))}
    </section>
  );
}
