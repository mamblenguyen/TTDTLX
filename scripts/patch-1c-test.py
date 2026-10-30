# Vá e2e cho Bước 1c (chạy một lần).
import os
p = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api', 'test', 'api.e2e-spec.ts')
s = open(p, encoding='utf-8').read()

# 1) upd(...) của hai test duyệt/đang học gửi đủ thông tin CCCD như form thật
s = s.replace("cccd: '079198000111', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1, TP.HCM', hocphi_tong: 9000000, fee_installments: 'existing', trang_thai: 'Mới tiếp nhận', lop_id: ids.class2, ...over });",
              "cccd: '079198000111', cccd_ngay_cap: '2021-05-06', cccd_noi_cap: 'Cục CSQLHC', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1, TP.HCM', hocphi_tong: 9000000, fee_installments: 'existing', trang_thai: 'Mới tiếp nhận', lop_id: ids.class2, ...over });")
s = s.replace("cccd: '079198000111', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1, TP.HCM', hocphi_tong: 9000000, fee_installments: 'existing', trang_thai: 'Đã duyệt hồ sơ', lop_id: ids.class2, change_reason: 'x', ...over });",
              "cccd: '079198000111', cccd_ngay_cap: '2021-05-06', cccd_noi_cap: 'Cục CSQLHC', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1, TP.HCM', hocphi_tong: 9000000, fee_installments: 'existing', trang_thai: 'Đã duyệt hồ sơ', lop_id: ids.class2, change_reason: 'x', ...over });")

# 2) bước duyệt: trước hết bị chặn vì thiếu đơn/CCCD, rồi đủ giấy tờ nhận trực tiếp thì được duyệt
old = "    await prisma.student.update({ where: { id }, data: { photoFileId: 1 } }); const rv2 = (await admin.get(`/api/students/${id}/form`)).body.revision;\n    const ok = await upd({ trang_thai: 'Đã duyệt hồ sơ', change_reason: 'Đủ giấy tờ' }, admin, rv2); expect(ok.status).toBe(201);"
new = """    await prisma.student.update({ where: { id }, data: { photoFileId: 1 } }); let rv2 = (await admin.get(`/api/students/${id}/form`)).body.revision;
    // điều kiện theo quy định (legal_intake_reasons): thiếu đơn Phụ lục X, bản photo CCCD → chặn đúng câu chữ gốc
    const legal = await upd({ trang_thai: 'Đã duyệt hồ sơ', change_reason: 'Đủ giấy tờ' }, admin, rv2);
    expect(legal.body.message).toBe('Hồ sơ học chưa đủ theo quy định: Đã nộp: Đơn đề nghị học lái xe; Đã nộp: CCCD.');
    const cur = await prisma.student.findUniqueOrThrow({ where: { id } });
    await prisma.student.update({ where: { id }, data: { data: { ...(cur.data as any), nhan_truc_tiep: { 'Đơn đề nghị học lái xe': { date: d(0), verified: 1 }, 'CCCD': { date: d(0), verified: 1 } } } } });
    rv2 = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const ok = await upd({ trang_thai: 'Đã duyệt hồ sơ', change_reason: 'Đủ giấy tờ' }, admin, rv2); expect(ok.status).toBe(201);"""
assert old in s
s = s.replace(old, new)

# 3) test mới: chi tiết hồ sơ + dữ liệu in đơn + cấu hình giấy tờ + hồ sơ cũ chỉ cảnh báo
s += """

describe('Học viên: chi tiết hồ sơ, điều kiện theo quy định, dữ liệu in đơn', () => {
  it('chi tiết: checklist 6 mục, điều kiện theo quy định nhóm hoc/thi, lịch sử hồ sơ đọc được', async () => {
    const sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id;
    const r = (await admin.get(`/api/students/${sid}/detail`).expect(200)).body;
    expect(r).toMatchObject({ name: 'Nguyễn Văn Mới', status: 'Đang học' }); expect(Object.keys(r.checklist)).toEqual(['CCCD / giấy tờ cư trú', 'Ngày sinh', 'Số điện thoại', 'Địa chỉ', 'Hạng đăng ký', 'Ảnh thẻ']);
    expect(r.checklist['Ảnh thẻ']).toBe(true); expect(r.upgrade).toBe(false); expect(r.isNew).toBe(true);
    expect(r.items.map((i: any) => i.group)).toContain('thi'); expect(r.items.find((i: any) => i.label.startsWith('Đủ 18 tuổi')).ok).toBe(true);
    expect(r.approver).toBe('Quản trị'); expect(r.approvedAt).toMatch(/^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}$/);
    expect(r.events[0].lines.join(' ')).toMatch(/Trạng thái: .* → Đang học/); expect(r.events.at(-1).lines.join(' ')).toMatch(/Lớp: Chưa xếp lớp → B-02/);
    await teacher.get(`/api/students/${sid}/detail`).expect(404); // ngoài phạm vi lớp phụ trách
    await admin.get('/api/students/999999/detail').expect(404);
  });
  it('dữ liệu in đơn Phụ lục X/XI trả đúng tên trường gốc', async () => {
    const sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id;
    const r = (await admin.get(`/api/students/${sid}/print`).expect(200)).body; expect(r.name).toBe('Nguyễn Văn Mới'); expect(r.meta).toMatchObject({ cccd: '079198000111', ngay_sinh: '1998-03-04', hang_dang_ky: 'B', cccd_noi_cap: 'Cục CSQLHC' });
    await sched.get(`/api/students/${sid}/print`).expect(200); await student.get(`/api/students/${sid}/print`).expect(403);
  });
  it('cài đặt giấy tờ theo hạng lưu bằng kho cài đặt: đổi cấu hình thì điều kiện đổi theo', async () => {
    const sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id;
    const has = (r: any, l: string) => r.items.some((i: any) => i.label === l);
    expect(has((await admin.get(`/api/students/${sid}/detail`)).body, 'Đã nộp: Hộ chiếu')).toBe(false);
    const { SettingsService } = await import('../src/common/settings.service'); const svc = new SettingsService(prisma as any);
    await svc.set(null, 'dtlx_qldt_document_requirements', { 'Hộ chiếu': ['B'], 'Ảnh 3×4': [] });
    try {
      const r = (await admin.get(`/api/students/${sid}/detail`)).body;
      expect(has(r, 'Đã nộp: Hộ chiếu')).toBe(false); // Hộ chiếu chỉ hiện với người nước ngoài (scope=foreign)
      expect(has(r, 'Đã nộp: Ảnh 3×4')).toBe(false); expect(has(r, 'Đã nộp: CCCD')).toBe(true);
    } finally { await svc.set(null, 'dtlx_qldt_document_requirements', {}); }
    expect(has((await admin.get(`/api/students/${sid}/detail`)).body, 'Đã nộp: Ảnh 3×4')).toBe(true);
  });
});
"""
open(p, 'w', encoding='utf-8').write(s)
print('ok')
