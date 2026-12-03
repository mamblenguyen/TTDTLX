import { cn } from '@/components/ui/cn';
import { roleLabel } from '@/lib/permissions';
import { STAFF_EXTRA_LINKS, STUDENT_EXTRA_LINKS } from '@/lib/menu-data';
import { adminUrl } from '@/lib/urls';
import type { Me } from '@/types/auth';

/** Ảnh chữ cái đầu, tên, vai trò và nút đăng xuất. */
export function UserBlock({ me, className }: { me: Me; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-full border-2 border-white/35 bg-[#31518d] font-semibold text-white">{[...me.name][0] ?? ''}</span>
      <div className="min-w-0 leading-tight">
        <div className="max-w-[170px] truncate text-[13px] font-bold">{me.name}</div>
        <div className="text-[11px] opacity-75">{roleLabel(me)}</div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {(me.isStudent ? STUDENT_EXTRA_LINKS : STAFF_EXTRA_LINKS).map((l) => <a key={l.slug} href={adminUrl(l.slug)} className="text-[12px] font-semibold text-white/90 hover:underline">{l.label}</a>)}
          <a href="/admin/dang-xuat" className="text-[12px] font-semibold text-accent hover:underline">Đăng xuất</a>
        </div>
      </div>
    </div>
  );
}
