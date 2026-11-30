import { cn } from '@/components/ui/cn';
import { roleLabel } from '@/lib/permissions';
import type { Me } from '@/types/auth';

/** Ảnh chữ cái đầu, tên, vai trò và nút đăng xuất. */
export function UserBlock({ me, className }: { me: Me; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-full border-2 border-white/35 bg-[#31518d] font-semibold text-white">{[...me.name][0] ?? ''}</span>
      <div className="min-w-0 leading-tight">
        <div className="max-w-[170px] truncate text-[13px] font-bold">{me.name}</div>
        <div className="text-[11px] opacity-75">{roleLabel(me)}</div>
        <a href="/admin/dang-xuat" className="text-[12px] font-semibold text-accent hover:underline">Đăng xuất</a>
      </div>
    </div>
  );
}
