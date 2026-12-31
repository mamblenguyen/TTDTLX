import type { ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { adminUrl } from '@/lib/urls';
import { BuocTiepTheo, type BuocHocVien } from './BuocTiepTheo';

/** Ngay sau khi thêm học viên: gửi tài khoản, in phiếu thu, việc cần làm tiếp. */
export function DaTaoXong({ id, ten, ma, sdt, trangThai, buoc, phieu, fees, exams, taiKhoan }: { id: number; ten: string; ma: string; sdt: string; trangThai: string; buoc: BuocHocVien | null; phieu: number; fees: boolean; exams: boolean; taiKhoan: ReactNode }) {
  return (
    <>
      <Card className="mb-4">
        <h2 className="m-0 text-xl font-bold text-emerald-800">✓ Đã thêm {ten}</h2>
        <p className="mb-0 mt-1 text-sm text-slate-600">{[ma, sdt, `Trạng thái: ${trangThai}`].filter(Boolean).join(' · ')}</p>
        {!sdt ? <p className="mb-0 mt-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">Hồ sơ chưa có số điện thoại nên chưa cho vào học và chưa nhắn tin được. Có số thì bấm Sửa hồ sơ để nhập.</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {phieu ? <LinkButton primary href={adminUrl('phieu-thu', { id: phieu, from: 'hoc-vien' })}>In phiếu thu</LinkButton> : null}
          <LinkButton href={adminUrl('hoc-vien', { action: 'xem', id })}>Mở hồ sơ</LinkButton>
          {sdt ? <LinkButton href={`${adminUrl('hoc-vien', { action: 'xem', id })}#tin-zalo`}>Xem tin Zalo sắp gửi</LinkButton> : <LinkButton href={adminUrl('hoc-vien', { action: 'sua', id })}>Sửa hồ sơ</LinkButton>}
          <LinkButton href={adminUrl('hoc-vien', { action: 'them' })}>+ Thêm học viên khác</LinkButton>
        </div>
      </Card>
      {taiKhoan}
      {buoc ? <BuocTiepTheo b={buoc} duoc={(q) => (q === 'hoc-phi' ? fees : q === 'sat-hach' ? exams : true)} /> : null}
    </>
  );
}
