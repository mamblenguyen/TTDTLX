import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNav, buildTabBar, tabGroupOf, tabsOf } from '../lib/nav.ts';
import { canAccessModule, roleLabel } from '../lib/permissions.ts';
import { adminUrl, slugOf } from '../lib/urls.ts';

const base = { id: 1, name: 'A', username: 'a', csrf: 'x', superAdmin: false, isStudent: false, access: [] as string[] };
const superAdmin = { ...base, role: 'admin' as const, superAdmin: true, access: [] };
const limited = { ...base, role: 'admin' as const, access: ['xe-tap-lai'] };
const sched = { ...base, role: 'sap_lich' as const };
const teacher = { ...base, role: 'giao_vien' as const };
const student = { ...base, role: 'hoc_vien' as const, isStudent: true };
const labels = (m: any) => buildNav(m).flatMap((g) => g.items.map((i) => i.label));

test('menu: học viên chỉ thấy các mục của cổng học viên', () => {
  assert.deepEqual(labels(student), ['Tổng quan', 'Lịch học của tôi', 'Lịch lý thuyết', 'Đơn trực tuyến', 'Thông báo', 'Hợp đồng của tôi', 'Đóng học phí', 'Cài đặt & Trợ giúp'].filter((x) => x !== 'Hợp đồng của tôi'));
});

test('menu: "Việc hôm nay" chỉ cho quản trị và Sắp lịch; Chi nhánh chỉ cho quản trị cấp cao', () => {
  assert.ok(labels(superAdmin).includes('Việc hôm nay')); assert.ok(labels(sched).includes('Việc hôm nay'));
  assert.ok(!labels(teacher).includes('Việc hôm nay')); assert.ok(!labels(student).includes('Việc hôm nay'));
  assert.ok(labels(superAdmin).includes('Chi nhánh')); assert.ok(!labels(limited).includes('Chi nhánh'));
});

test('menu: quản trị hạn chế chỉ thấy mô-đun được cấp; trang tạm ẩn không hiện', () => {
  const l = labels(limited);
  assert.ok(l.includes('Xe tập lái')); assert.ok(!l.includes('Nhân viên / Giáo viên')); assert.ok(!l.includes('Học phí / Công nợ'));
  for (const hidden of ['Thu chi', 'Tài sản / công nợ', 'Hợp đồng đào tạo']) assert.ok(!labels(superAdmin).includes(hidden), hidden);
});

test('menu: mục "Học viên" là hub, trỏ vào tab đầu tiên và sáng cho mọi tab của nó', () => {
  const hv = buildNav(superAdmin).flatMap((g) => g.items).find((i) => i.hub === 'hoc-vien')!;
  assert.equal(hv.href, '/admin/hoc-vien'); assert.ok(hv.slugs.includes('xep-thuc-hanh') && hv.slugs.includes('nhap-hoc-vien'));
});

test('tab: Sắp lịch chỉ thấy các tab trong danh sách trang của mình', () => {
  const t = tabsOf(sched, 'hoc-vien').flatMap((x) => x.pages.map((p) => p.slug));
  assert.ok(t.includes('hoc-vien') && t.includes('xep-thuc-hanh') && t.includes('nhap-hoc-vien')); assert.ok(!t.includes('ghi-danh'));
  assert.equal(tabGroupOf('xep-thuc-hanh'), 'hoc-vien'); assert.equal(tabGroupOf('khong-co'), '');
  assert.deepEqual(tabsOf(student, 'hoc-vien'), []);
});

test('thanh tab dưới điện thoại: tối đa 4 mục theo vai trò, có huy hiệu cho Duyệt đơn của Sắp lịch', () => {
  assert.deepEqual(buildTabBar(student).map((t) => t.label), ['Tổng quan', 'Lịch học', 'Học phí', 'Thông báo']);
  assert.deepEqual(buildTabBar(teacher).map((t) => t.href), ['/admin', '/admin/lich-ca-nhan', '/admin/lich-hoc?bang=1', '/admin/thong-bao']);
  const s = buildTabBar(sched); assert.equal(s.length, 4); assert.ok(s.find((t) => t.slug === 'dang-ky-lich')!.badge);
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
