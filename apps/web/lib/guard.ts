import 'server-only';
import { redirect } from 'next/navigation';
import { isHiddenPage } from './menu-data.ts';
import { canAccessModule, isStudent, needsModule } from './permissions';
import { getMe, getShellData } from './server-api';
import { adminUrl } from './urls';

const NO_ACCESS = 'Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.';

/** Cổng vào của mỗi trang quản lý: phải đăng nhập, không phải học viên, trang không bị ẩn và đủ quyền mô-đun. */
export async function requirePage(slug: string, opts: { allowStudent?: boolean; sessionId?: boolean } = {}) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (isStudent(me) && !opts.allowStudent) redirect('/admin');
  if (isHiddenPage(slug)) redirect(adminUrl('dashboard', { msg: 'Chức năng này đang tạm ẩn.', type: 'error' }));
  if (!isStudent(me) && needsModule(slug) && !canAccessModule(me, slug) && !(opts.sessionId && me.role === 'sap_lich') && !(opts.sessionId && me.role === 'giao_vien')) redirect(adminUrl('dashboard', { msg: NO_ACCESS, type: 'error' }));
  return { me, shell: await getShellData(me) };
}
