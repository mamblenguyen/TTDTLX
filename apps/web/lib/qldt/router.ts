/** Điều hướng /admin/<slug> – port của inc/qldt/router.php: danh sách trang hợp lệ, giới hạn theo vai trò, quyền module. */
import { url, vnDatesHtml } from './html';
import { ALLOWED_PAGES, MODULE_PAGES, isHiddenPage, SCHEDULER_PAGES, STAFF_NAV, STUDENT_PAGES } from '../menu-data';
import { Ctx, coQuyenModule, isScheduler, isStudent, makeCtx } from './session';
import { layoutEnd, layoutStart, notPorted } from './layout';
import * as login from './views/dang-nhap';
import * as dashboard from './views/dashboard';
import { view as hocVien } from './views/hoc-vien';
import * as tepHoSo from './views/tep-ho-so';
import { view as hoSoSo } from './views/ho-so-so';
import { view as caiDatGiayTo } from './views/cai-dat-giay-to';
import { view as caiDatLyThuyet } from './views/cai-dat-ly-thuyet';
import { view as lyThuyet } from './views/ly-thuyet';
import { view as duyetLyThuyet } from './views/duyet-ly-thuyet';
import { view as xepThucHanh } from './views/xep-thuc-hanh';
import { view as sanTho } from './views/san-tho';
import * as xacNhanLyThuyet from './views/xac-nhan-ly-thuyet';
import { view as lopHoc } from './views/lop-hoc';
import { view as noiDungWebsite } from './views/noi-dung-website';
import { view as nhanVien } from './views/nhan-vien';
import { view as ghiDanh } from './views/ghi-danh';
import { view as dieuChinh } from './views/dieu-chinh-dao-tao';
import { view as hocPhi } from './views/hoc-phi';
import { view as lichCaNhan } from './views/lich-ca-nhan';
import { view as lichHoc } from './views/lich-hoc';
import { view as lichTong } from './views/lich-tong';
import { view as gioDay } from './views/gio-day';
import { view as troGiup } from './views/tro-giup';
import { view as xinNghi } from './views/xin-nghi';
import { view as tienDo } from './views/tien-do';
import { view as thongBao } from './views/thong-bao';
import { view as nhatKy } from './views/nhat-ky';
import { view as caiDat } from './views/cai-dat';
import { view as congCu } from './views/cong-cu';
import { view as satHach } from './views/sat-hach';
import { thuChi, chiPhiXe, baoDuongXe } from './views/ledger-ui';
import { view as xeTapLai } from './views/xe-tap-lai';
import { view as hopDong } from './views/hop-dong';
import { view as gvNghiepVu } from './views/giao-vien-nghiep-vu';
import { baoCao, nhanXet } from './views/bao-cao-nhan-xet';
import { yeuCau, thanhToan } from './views/yeu-cau';
import { view as dangKyLich } from './views/dang-ky-lich';
import { chonGhiDanh } from './views/hoc-vien-portal';
const diemDanhQr: View = { get: async (c) => redirectTo(url(c.me!.role === 'hoc_vien' ? 'lich-ca-nhan' : 'lich-hoc')) };
import { taiSanCongNo, baoCaoQuanTri, donThueXe, thueXe } from './views/accounting-ui';
import { view as datLai } from './views/dat-lai-du-lieu';
import { view as lichNghiepVu } from './views/lich-nghiep-vu';
import { view as chiNhanh } from './views/chi-nhanh';
import { view as baoZalo } from './views/bao-zalo';
import { view as viecHomNay } from './views/viec-hom-nay';
import { view as nhapHocVien } from './views/nhap-hoc-vien';
import * as dangKyHoc from './views/dang-ky-hoc';

/** Mỗi view: get trả HTML (hoặc Response), post xử lý biểu mẫu rồi redirect (Post/Redirect/Get kèm ?msg=&type=). */
export interface View { get?: (c: Ctx) => Promise<string | Response>; post?: (c: Ctx, form: FormData) => Promise<Response>; /** Địa chỉ chuyển tới khi mã CSRF sai (mặc định: về chính trang với thông báo lỗi) */ csrfFail?: (c: Ctx) => string }
const VIEWS: Record<string, View> = { 'nhap-hoc-vien': nhapHocVien, 'viec-hom-nay': viecHomNay, 'bao-zalo': baoZalo, 'tro-giup': troGiup, 'chi-nhanh': chiNhanh, dashboard: { get: dashboard.get }, 'hoc-vien': hocVien, 'ho-so-so': hoSoSo, 'cai-dat-giay-to': caiDatGiayTo, 'cai-dat-ly-thuyet': caiDatLyThuyet, 'ly-thuyet': lyThuyet, 'duyet-ly-thuyet': duyetLyThuyet, 'xep-thuc-hanh': xepThucHanh, 'san-tho': sanTho, 'lop-hoc': lopHoc, 'noi-dung-website': noiDungWebsite, 'nhan-vien': nhanVien, 'ghi-danh': ghiDanh, 'dieu-chinh-dao-tao': dieuChinh, 'hoc-phi': hocPhi, 'lich-ca-nhan': lichCaNhan, 'lich-hoc': lichHoc, 'lich-tong': lichTong, 'gio-day': gioDay, 'xin-nghi': xinNghi, 'tien-do': tienDo, 'thong-bao': thongBao, 'nhat-ky': nhatKy, 'cai-dat': caiDat, 'cong-cu': congCu, 'sat-hach': satHach, 'thu-chi': thuChi, 'chi-phi-xe': chiPhiXe, 'bao-duong-xe': baoDuongXe, 'xe-tap-lai': xeTapLai, 'hop-dong': hopDong, 'giao-vien-nghiep-vu': gvNghiepVu, 'bao-cao': baoCao, 'yeu-cau': yeuCau, 'dang-ky-lich': dangKyLich, 'chon-ghi-danh': chonGhiDanh, 'diem-danh-qr': diemDanhQr, 'thanh-toan': thanhToan, 'nhan-xet': nhanXet, 'tai-san-cong-no': taiSanCongNo, 'bao-cao-quan-tri': baoCaoQuanTri, 'don-thue-xe': donThueXe, 'thue-xe': thueXe, 'dat-lai-du-lieu': datLai, 'lich-nghiep-vu': lichNghiepVu, 'tep-ho-so': { get: async (c) => tepHoSo.get(c) } };

const titleOf = (slug: string) => {
  for (const g of STAFF_NAV) for (const it of g.items) if (it.slug === slug) return it.label;
  return slug;
};

const htmlResponse = (body: string) => new Response(vnDatesHtml(body), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const redirectTo = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

/** daotaolaixe_qldt_router(). */
export async function handle(req: Request, segments: string[] | undefined): Promise<Response> {
  const c = await makeCtx(req);
  const legacy = !segments?.length ? c.q.get('dtlx_qldt') : null; // còn hỗ trợ ?dtlx_qldt=trang như bản gốc
  let page = (segments?.[0] ?? legacy ?? 'dashboard').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'dashboard';

  if (page === 'dang-xuat') return login.logout(c);
  if (!ALLOWED_PAGES.includes(page)) page = 'dashboard';
  if (page === 'dang-nhap') return req.method === 'POST' ? login.post(c, await req.formData()) : login.get(c);
  if (page === 'xac-nhan-ly-thuyet') return req.method === 'POST' ? xacNhanLyThuyet.post(c) : xacNhanLyThuyet.get(c); // link xác nhận riêng, không cần đăng nhập
  if (page === 'dang-ky-hoc') return req.method === 'POST' ? dangKyHoc.post(c, await req.formData()) : dangKyHoc.get(c); // biểu mẫu công khai cho học viên tự đăng ký
  if (page === 'quen-mat-khau') return req.method === 'POST' ? login.forgotPost(c, await req.formData()) : login.forgotGet(c);
  if (!c.me) return redirectTo(url('dang-nhap'));
  if (isHiddenPage(page)) return redirectTo(url('dashboard', { msg: 'Chức năng này đang tạm ẩn.', type: 'error' }));
  // Sắp lịch được mở màn hình Điểm danh của một buổi (lich-nghiep-vu?session_id=…) dù không có module Duyệt đơn
  const attendanceOpen = page === 'lich-nghiep-vu' && !!c.q.get('session_id');
  if (isScheduler(c.me) && !SCHEDULER_PAGES.includes(page) && !attendanceOpen) page = 'dashboard';
  if (isStudent(c.me) && !STUDENT_PAGES.includes(page)) page = 'dashboard';
  if (!isStudent(c.me) && MODULE_PAGES.includes(page) && !coQuyenModule(c.me, page) && !(attendanceOpen && isScheduler(c.me)))
    return redirectTo(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.', type: 'error' }));

  const view = VIEWS[page];
  if (req.method === 'POST') {
    const form = await req.formData();
    if (String(form.get('dtlx_qldt_csrf') ?? '') !== c.me.csrf) return redirectTo(view?.csrfFail ? view.csrfFail(c) : url(page, { msg: 'Trang đã mở quá lâu. Hãy tải lại trang rồi thử lại.', type: 'error' }));
    if (view?.post) return view.post(c, form);
    return redirectTo(url(page, { msg: 'Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.', type: 'error' }));
  }
  if (view?.get) { const r = await view.get(c); return typeof r === 'string' ? htmlResponse(r) : r; }
  return htmlResponse(layoutStart(c, page, titleOf(page)) + notPorted(titleOf(page)) + layoutEnd());
}
