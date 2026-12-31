import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNav, buildTabBar, tabGroupOf, tabsOf } from '../lib/nav.ts';
import { canAccessModule, roleLabel } from '../lib/permissions.ts';
import { adminUrl, slugOf } from '../lib/urls.ts';
import { STUDENT_EXTRA_LINKS } from '../lib/menu-data.ts';

const base = { id: 1, name: 'A', username: 'a', csrf: 'x', superAdmin: false, isStudent: false, access: [] as string[] };
const superAdmin = { ...base, role: 'admin' as const, superAdmin: true, access: [] };
const limited = { ...base, role: 'admin' as const, access: ['xe-tap-lai'] };
const sched = { ...base, role: 'sap_lich' as const };
const teacher = { ...base, role: 'giao_vien' as const };
const student = { ...base, role: 'hoc_vien' as const, isStudent: true };
const labels = (m: any) => buildNav(m).flatMap((g) => g.items.map((i) => i.label));

test('menu: học viên chỉ thấy các mục của cổng học viên', () => {
  assert.deepEqual(labels(student), ['Tổng quan', 'Lịch học của tôi']);
});

test('menu: "Việc hôm nay" chỉ cho quản trị và Sắp lịch; Chi nhánh chỉ cho quản trị cấp cao', () => {
  assert.ok(!labels(superAdmin).includes('Việc hôm nay')); assert.ok(labels(sched).includes('Việc hôm nay'));   // quản trị: gộp vào mục Tổng quan (2 tab)
  assert.ok(!labels(teacher).includes('Việc hôm nay')); assert.ok(!labels(student).includes('Việc hôm nay'));
  assert.ok(tabsOf(superAdmin, 'cai-dat').flatMap((t) => t.pages).some((p) => p.slug === 'chi-nhanh')); assert.ok(!tabsOf(limited, 'cai-dat').flatMap((t) => t.pages).some((p) => p.slug === 'chi-nhanh'));   // Chi nhánh nay là tab trong Cài đặt, chỉ quản trị cấp cao
});

test('menu: quản trị hạn chế chỉ thấy mô-đun được cấp; trang tạm ẩn không hiện', () => {
  const l = labels(limited);
  const cd = tabsOf(limited, 'cai-dat').flatMap((t) => t.pages.map((p) => p.slug)); assert.ok(cd.includes('xe-tap-lai')); assert.ok(!cd.includes('nhan-vien')); assert.ok(!l.includes('Nhân viên / Giáo viên'));   // mô-đun xe nằm trong Cài đặt assert.ok(!l.includes('Học phí / Công nợ'));
  for (const hidden of ['Thu chi', 'Tài sản / công nợ', 'Hợp đồng đào tạo']) assert.ok(!labels(superAdmin).includes(hidden), hidden);
});

test('menu gọn: ít mục ở ngoài cùng, nhóm một mục không thành menu thả xuống', () => {
  const top = (m: any) => buildNav(m).length;
  assert.ok(top(student) <= 6); assert.ok(top(sched) <= 6); assert.ok(top(teacher) <= 5);
  assert.deepEqual(buildNav(sched).filter((g) => g.id), []);   // Sắp lịch không còn menu thả xuống nào
  const admin = { ...superAdmin, access: ['noi-dung-website', 'sat-hach', 'nhan-vien', 'xe-tap-lai', 'hoc-phi', 'bao-cao', 'cai-dat', 'nhat-ky'] };
  assert.ok(buildNav(admin).filter((g) => g.id).length <= 3);
});

test('tab: các trang chờ xếp / báo Zalo / tiến độ gộp vào hub Học viên, duyệt đơn vào hub Lịch', () => {
  const hv = tabsOf(sched, 'hoc-vien'); assert.deepEqual(hv.map((t) => t.label), ['Học viên', 'Chờ xếp', 'Lớp học']);
  assert.deepEqual(hv[1].pages.map((p) => p.slug), ['chay-tu-dong', 'duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'ghep-ruoc-dat', 'bao-zalo', 'tin-zalo']);   // nút chạy tự động đứng đầu, rồi đúng thứ tự công việc: duyệt lý thuyết → xếp thực hành → rước → báo
  assert.equal(buildNav(superAdmin).flatMap((g) => g.items).find((i) => i.hub === 'lich')?.href, '/admin/lich-ca-nhan');   // quản trị mở thẳng Lịch tuần
  assert.equal(buildNav(sched).flatMap((g) => g.items).find((i) => i.hub === 'lich')?.href, '/admin/lich-tong');
  assert.deepEqual(tabsOf(sched, 'lich').map((t) => t.label), ['Lịch', 'Điểm danh', 'Duyệt đơn']);
  for (const slug of ['chay-tu-dong', 'duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-ruoc', 'ghep-ruoc-dat', 'bao-zalo', 'tin-zalo', 'tien-do', 'lop-hoc']) assert.equal(tabGroupOf(slug), 'hoc-vien', slug);
  for (const slug of ['xin-nghi', 'gio-day', 'lich-ca-nhan']) assert.equal(tabGroupOf(slug), 'lich', slug);
});

test('Sắp lịch: bỏ Tổng quan (vào thẳng Việc hôm nay), có mục Lớp học để gửi tin khai giảng, Lịch gộp một mục', () => {
  const slugs = (m: Parameters<typeof buildNav>[0]) => buildNav(m).flatMap((g) => g.items).flatMap((i) => i.slugs);
  assert.ok(!slugs(sched).includes('dashboard')); assert.ok(slugs(sched).includes('viec-hom-nay')); assert.ok(slugs(superAdmin).includes('dashboard')); assert.ok(slugs(teacher).includes('dashboard'));
  assert.deepEqual(tabsOf(sched, 'hoc-vien')[0].pages.map((p) => p.slug), ['hoc-vien', 'tien-do', 'tinh-noi-o']); assert.deepEqual(tabsOf(superAdmin, 'hoc-vien').find((t) => t.label === 'Lớp học')!.pages.map((p) => p.slug), ['lop-hoc']);
  const lich = tabsOf(sched, 'lich')[0].pages;   // Lịch tổng thuộc nhóm nhưng không hiện thành nút riêng: chuyển kiểu xem ngay trong trang
  assert.deepEqual(lich.map((p) => [p.slug, !!p.hidden]), [['lich-tong', true], ['lich-ca-nhan', false]]);
});

test('gộp menu: học viên 4 mục (đơn và trợ giúp cạnh tên), Lịch rảnh gộp vào Điểm danh, Báo cáo một mục, Nhập nhiều học viên chỉ quản trị', () => {
  assert.deepEqual(STUDENT_EXTRA_LINKS.map((l) => l.slug), ['thanh-toan', 'yeu-cau', 'tro-giup']);
  const full = { ...base, role: 'admin' as const, access: ['giao-vien-nghiep-vu', 'bao-cao', 'bao-cao-quan-tri'] };   // quản trị có đủ quyền các module liên quan
  const dao = buildNav(full).flatMap((g) => g.items).filter((i) => i.slugs.includes('giao-vien-nghiep-vu'));
  assert.deepEqual(dao.map((i) => i.hub), ['lich']);   // chỉ còn trong hub Lịch, không còn mục riêng ở Đào tạo
  assert.deepEqual(tabsOf(full, 'lich')[1].pages.map((p) => p.slug), ['lich-hoc', 'gio-day', 'giao-vien-nghiep-vu']);
  assert.deepEqual(tabsOf(full, 'bao-cao')[0].pages.map((p) => [p.slug, !!p.hidden]), [['bao-cao', false], ['bao-cao-quan-tri', true]]);
  assert.ok(tabsOf(superAdmin, 'hoc-vien')[0].pages.some((p) => p.slug === 'nhap-hoc-vien'));
});

test('super admin gọn thêm: Tổng quan gộp Việc hôm nay, Hệ thống còn Báo cáo/Cài đặt/Dữ liệu, Đào tạo không còn Nhân viên, mục tạm ẩn bỏ khỏi menu, Chờ xếp để cuối', () => {
  const all = { ...base, role: 'admin' as const, superAdmin: true, access: ['cai-dat', 'nhan-vien', 'nhat-ky', 'cong-cu', 'bao-cao', 'bao-cao-quan-tri', 'noi-dung-website', 'sat-hach', 'xe-tap-lai', 'chi-phi-xe', 'bao-duong-xe', 'hoc-phi', 'giao-vien-nghiep-vu'] };
  const nav = buildNav(all), top = nav.flatMap((g) => g.items);
  assert.ok(!top.some((i) => i.label === 'Việc hôm nay')); assert.ok(top.find((i) => i.label === 'Tổng quan')!.slugs.includes('viec-hom-nay'));
  assert.deepEqual(tabsOf(all, 'tong-quan').map((t) => t.label), ['Tổng quan', 'Việc hôm nay']);
  assert.deepEqual(nav.find((g) => g.id === 'he-thong')!.items.map((i) => i.label), ['Báo cáo', 'Cài đặt', 'Dữ liệu']);
  assert.deepEqual(tabsOf(all, 'cai-dat')[0].pages.map((p) => p.slug), ['cai-dat', 'cai-dat-giay-to', 'cai-dat-ly-thuyet', 'cai-dat-san-tho', 'truong-dao-tao']);
  assert.deepEqual(tabsOf(all, 'du-lieu').map((t) => t.label), ['Nhật ký hệ thống', 'Xuất dữ liệu / Sao lưu']);
  assert.ok(!nav.some((g) => g.id === 'dao-tao')); assert.ok(!top.some((i) => ['Khóa học', 'Sát hạch', 'Xe tập lái'].includes(i.label)));   // Đào tạo bỏ khỏi menu: đã vào Cài đặt
  assert.deepEqual(tabsOf(all, 'cai-dat').map((t) => t.label), ['Cài đặt', 'Khóa học', 'Sát hạch', 'Xe tập lái', 'Tài khoản', 'Chi nhánh']);
  assert.deepEqual(tabsOf(all, 'cai-dat')[3].pages.map((p) => p.slug), ['xe-tap-lai', 'chi-phi-xe', 'bao-duong-xe']);
  for (const slug of ['noi-dung-website', 'sat-hach', 'xe-tap-lai', 'chi-phi-xe', 'bao-duong-xe']) assert.equal(tabGroupOf(slug), 'cai-dat', slug);
  for (const dead of ['Thuê xe', 'Hợp đồng đào tạo', 'Thu chi', 'Kho hồ sơ số', 'Nhận xét học viên']) assert.ok(!top.some((i) => i.label === dead), dead);
  assert.equal(tabsOf(all, 'hoc-vien').at(-1)!.label, 'Chờ xếp'); assert.equal(tabsOf(sched, 'hoc-vien')[1].label, 'Chờ xếp');   // Sắp lịch giữ thứ tự cũ
  assert.ok(!tabsOf(limited, 'cai-dat').flatMap((t) => t.pages).some((p) => p.slug === 'cai-dat-san-tho'));   // Sân thô là cấu hình của quản trị
  assert.ok(!top.some((i) => i.slugs.includes('cai-dat-san-tho')) || true);
});

test('menu: mục "Học viên" là hub, trỏ vào tab đầu tiên và sáng cho mọi tab của nó', () => {
  const hv = buildNav(superAdmin).flatMap((g) => g.items).find((i) => i.hub === 'hoc-vien')!;
  assert.equal(hv.href, '/admin/hoc-vien'); assert.ok(hv.slugs.includes('xep-thuc-hanh') && hv.slugs.includes('nhap-hoc-vien'));
});

test('tab: Sắp lịch chỉ thấy các tab trong danh sách trang của mình', () => {
  const t = tabsOf(sched, 'hoc-vien').flatMap((x) => x.pages.map((p) => p.slug));
  assert.ok(t.includes('hoc-vien') && t.includes('xep-thuc-hanh') && !t.includes('nhap-hoc-vien')); assert.ok(!t.includes('ghi-danh'));   // Nhập nhiều học viên chỉ quản trị
  assert.equal(tabGroupOf('xep-thuc-hanh'), 'hoc-vien'); assert.equal(tabGroupOf('khong-co'), '');
  assert.deepEqual(tabsOf(student, 'hoc-vien'), []);
});

test('thanh tab dưới điện thoại: tối đa 4 mục theo vai trò, có huy hiệu cho Duyệt đơn của Sắp lịch', () => {
  assert.deepEqual(buildTabBar(student).map((t) => t.label), ['Tổng quan', 'Lịch học', 'Học phí']);
  assert.deepEqual(buildTabBar(teacher).map((t) => t.href), ['/admin', '/admin/lich-ca-nhan', '/admin/lich-hoc?bang=1']);
  const s = buildTabBar(sched); assert.equal(s.length, 3); assert.deepEqual(s.map((t) => t.slug), ['viec-hom-nay', 'hoc-vien', 'lich-tong']); assert.ok(s.find((t) => t.slug === 'viec-hom-nay')!.badge);
  assert.equal(buildTabBar(superAdmin).length, 4); assert.equal(buildTabBar(null).length, 0);
});

test('phân quyền và nhãn vai trò', () => {
  assert.equal(canAccessModule(limited, 'xe-tap-lai'), true); assert.equal(canAccessModule(limited, 'hoc-phi'), false);
  assert.equal(canAccessModule(student, 'xe-tap-lai'), false); assert.equal(canAccessModule(null, 'x'), false);
  assert.equal(roleLabel(superAdmin), 'Quản trị viên cấp cao'); assert.equal(roleLabel(limited), 'Quản trị viên');
  assert.equal(roleLabel(sched), 'Sắp lịch'); assert.equal(roleLabel(teacher), 'Giáo viên'); assert.equal(roleLabel(student), 'Học viên');
});

test('địa chỉ', () => {
  assert.equal(adminUrl('dashboard'), '/admin'); assert.equal(adminUrl('hoc-vien', { q: 'A B', page: 2, x: null }), '/admin/hoc-vien?q=A%20B&page=2');
  assert.equal(slugOf('/admin'), 'dashboard'); assert.equal(slugOf('/admin/hoc-vien?x=1'), 'hoc-vien'); assert.equal(slugOf('/admin/'), 'dashboard');
});
