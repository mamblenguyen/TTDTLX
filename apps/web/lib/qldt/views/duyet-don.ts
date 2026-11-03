/** Duyệt học bù / đổi lịch / bảo lưu (lich-nghiep-vu không kèm session_id) – sẽ port ở bước Duyệt đơn. */
import { Ctx } from '../session';
import { layoutEnd, layoutStart, notPorted } from '../layout';

export async function inbox(c: Ctx): Promise<string> { return layoutStart(c, 'lich-nghiep-vu', 'Duyệt học bù / đổi lịch / bảo lưu') + notPorted('Duyệt học bù / đổi lịch / bảo lưu') + layoutEnd(); }
export async function inboxPost(c: Ctx, _form: FormData): Promise<Response> { return new Response(null, { status: 303, headers: { location: '/admin/lich-nghiep-vu?msg=Ch%C6%B0a+h%E1%BB%97+tr%E1%BB%A3&type=error' } }); }
