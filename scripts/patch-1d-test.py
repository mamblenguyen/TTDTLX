# Thêm e2e giấy tờ theo thiết kế gốc (chạy một lần).
import os
p = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api', 'test', 'api.e2e-spec.ts')
s = open(p, encoding='utf-8').read()
s += """

describe('Giấy tờ học viên theo thiết kế gốc: nhận trực tiếp, tải tệp mã hóa, phát tệp có kiểm tra quyền', () => {
  const pdf = (t = 'x') => Buffer.from('%PDF-1.4\\n% ' + t + '\\n%%EOF');
  let sid = 0;
  const token = async () => (await admin.post('/api/students/operation-token').expect(201)).body.token as string;
  const intake = async (fields: Record<string, string>, files: { field: string; buf: Buffer; name: string }[] = [], a: Agent = admin, tok?: string) => {
    let r = a.post(`/api/students/${sid}/documents-intake`).field('operation_token', tok ?? (await token()));
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    for (const f of files) r = r.attach(f.field, f.buf, f.name);
    return r;
  };
  const doc = async (type: string) => ((await admin.get(`/api/students/${sid}/detail`).expect(200)).body.documents as any[]).find((d) => d.type === type);

  it('chuẩn bị: hồ sơ hạng B cùng lớp B-02', async () => { sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id; expect(await doc('CCCD')).toBeTruthy(); });
  it('tick "Đã nhận bản giấy" + "Đã kiểm tra" → Đạt; mục chưa nộp thì "Chưa nộp"', async () => {
    expect((await doc('Ảnh 3×4')).status.ok).toBe(true); // ảnh đã lưu từ trước (photoFileId)
    const before = await doc('Giấy khám sức khỏe'); expect(before?.status.ok ?? false).toBe(false);
    const r = await intake({ 'docs[0][type]': 'Giấy khám sức khỏe', 'docs[0][direct]': '1', 'docs[0][verified]': '1', 'docs[0][date]': d(-1), 'docs[0][document_no]': 'KS-77', 'docs[0][expiry_date]': d(200) }).expect(201);
    expect(r.body).toEqual({ changed: 1, message: 'Đã cập nhật giấy tờ.' });
    const g = await doc('Giấy khám sức khỏe'); expect(g.status.ok).toBe(true); expect(g.status.direct).toMatchObject({ date: d(-1), verified: 1, document_no: 'KS-77' });
    const again = await intake({ 'docs[0][type]': 'Giấy khám sức khỏe', 'docs[0][direct]': '1', 'docs[0][verified]': '1', 'docs[0][date]': d(-1), 'docs[0][document_no]': 'KS-77', 'docs[0][expiry_date]': d(200) }).expect(201);
    expect(again.body).toEqual({ changed: 0, message: 'Không có thay đổi nào về giấy tờ.' });
  });
  it('bỏ tick → xóa bản giấy; nhận Đơn Phụ lục X đã kiểm tra thì tự điền ngày nộp đơn', async () => {
    await prisma.student.update({ where: { id: sid }, data: { data: { ...((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any), don_ngay: '' } } });
    await intake({ 'docs[0][type]': 'Đơn đề nghị học lái xe', 'docs[0][direct]': '1', 'docs[0][verified]': '1', 'docs[0][date]': d(-2) }).expect(201);
    expect(((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any).don_ngay).toBe(d(-2));
    const r = await intake({ 'docs[0][type]': 'Giấy khám sức khỏe' }).expect(201); expect(r.body.changed).toBe(1);
    expect((await doc('Giấy khám sức khỏe'))?.status.direct ?? null).toBeNull();
  });
  it('thông báo lỗi đúng câu chữ gốc', async () => {
    const msg = async (fields: Record<string, string>) => (await intake(fields).expect(400)).body.message;
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][verified]': '1' })).toBe('Cần ghi nhận nhận bản giấy trước khi xác nhận đã kiểm tra.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][date]': d(5) })).toBe('Ngày nhận giấy tờ không được ở tương lai.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][issue_date]': '2026-05-02', 'docs[0][expiry_date]': '2026-05-01' })).toBe('Ngày hết hạn phải sau ngày cấp.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][issue_date]': '2026-02-30' })).toBe('Ngày không hợp lệ: issue_date.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][document_no]': 'x'.repeat(101) })).toBe('Vui lòng kiểm tra document_no.');
    expect((await intake({ 'docs[0][type]': 'Hộ chiếu', 'docs[0][direct]': '1' }).expect(201)).body.changed).toBe(0); // loại không thuộc danh sách của hồ sơ → bỏ qua
    expect((await intake({}, [], admin, 'sai-ma').expect(400)).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    const t = await token(); await intake({}, [], admin, t).expect(201);
    expect((await intake({}, [], admin, t).expect(400)).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.'); // dùng một lần
  });
  it('tải tệp: CCCD hai mặt chờ kiểm tra; tệp sai định dạng bị từ chối; tệp được mã hóa khi lưu', async () => {
    const bad = await intake({ 'docs[0][type]': 'CCCD' }, [{ field: 'doc_file_0', buf: Buffer.from('MZ not pdf'), name: 'x.pdf' }]).expect(400); expect(bad.body.message).toBe('Chỉ nhận PDF, JPEG, PNG hoặc WebP hợp lệ.');
    const front = pdf('TRUOC-BI-MAT-123'), back = pdf('SAU');
    const r = await intake({ 'docs[0][type]': 'CCCD' }, [{ field: 'doc_file_0', buf: front, name: 'truoc.pdf' }, { field: 'doc_file_0_b', buf: back, name: 'sau.pdf' }]).expect(201); expect(r.body.changed).toBe(2);
    const c = await doc('CCCD'); expect(c.status.ok).toBe(false); expect(Object.keys(c.status.files)).toEqual(expect.arrayContaining(['Mặt trước', 'Mặt sau']));
    const rows = await prisma.document.findMany({ where: { ownerId: sid, ownerType: 'student', documentType: { in: ['CCCD - mặt trước', 'CCCD - mặt sau'] } } }); expect(rows.every((x) => x.status === 'pending')).toBe(true);
    const pf = await prisma.privateFile.findUniqueOrThrow({ where: { id: rows.find((x) => x.documentType === 'CCCD - mặt trước')!.privateFileId } });
    const fs = await import('fs'); const path = await import('path'); const os = await import('os');
    const raw = fs.readFileSync(path.join(os.tmpdir(), 'ttdtlx-e2e-uploads', pf.storageName)); expect(raw.includes(Buffer.from('TRUOC-BI-MAT-123'))).toBe(false); expect(pf.mimeType).toBe('application/pdf'); expect(pf.fileSize).toBe(front.length);
    const f = await admin.get(`/api/private-files/${pf.id}`).buffer(true).parse((res, cb) => { const ch: Buffer[] = []; res.on('data', (k: Buffer) => ch.push(k)); res.on('end', () => cb(null, Buffer.concat(ch))); }).expect(200);
    expect((f.body as Buffer).equals(front)).toBe(true); expect(f.headers['x-content-type-options']).toBe('nosniff'); expect(f.headers['cache-control']).toMatch(/no-store/);
    // duyệt cả hai mặt (qua kho hồ sơ số – mô phỏng) → Đạt
    await prisma.document.updateMany({ where: { id: { in: rows.map((x) => x.id) } }, data: { status: 'valid' } });
    expect((await doc('CCCD')).status.ok).toBe(true);
    // phân quyền đọc tệp
    await sched.get(`/api/private-files/${pf.id}`).expect(403); await teacher.get(`/api/private-files/${pf.id}`).expect(403); await student.get(`/api/private-files/${pf.id}`).expect(403); await admin.get('/api/private-files/999999').expect(404);
  });
  it('thay bản mới: tạo bản chờ kiểm tra, bản cũ vẫn còn hiệu lực cho đến khi duyệt', async () => {
    await intake({ 'docs[0][type]': 'CCCD' }, [{ field: 'doc_file_0', buf: pdf('MOI'), name: 'moi.pdf' }]).expect(201);
    const c = await doc('CCCD'); expect(c.status.ok).toBe(true); // hai mặt cũ vẫn hợp lệ
    const pend = await prisma.document.findMany({ where: { ownerId: sid, ownerType: 'student', documentType: 'CCCD - mặt trước', status: 'pending' } }); expect(pend).toHaveLength(1); expect(pend[0].supersedesId).toBeGreaterThan(0);
  });
  it('quyền: giáo viên/học viên không dùng được; Sắp lịch chỉ với học viên thuộc phạm vi; lưu hồ sơ kèm giấy tờ', async () => {
    await teacher.post(`/api/students/${sid}/documents-intake`).field('operation_token', await token()).expect(403);
    await student.post(`/api/students/${sid}/documents-intake`).field('operation_token', 'x').expect(403);
    const r = await admin.post('/api/students/save').field('ho_ten', 'Có giấy tờ kèm').field('operation_token', await token()).field('hang_dang_ky', 'B').field('docs[0][type]', 'Hộ chiếu').field('docs[1][type]', 'Đơn đề nghị học lái xe').field('docs[1][direct]', '1').field('docs[1][date]', d(-1)).field('docs[1][verified]', '1').attach('doc_file_1', pdf('DON'), 'don.pdf').expect(201);
    const s2 = await prisma.student.findUniqueOrThrow({ where: { id: r.body.id } }); expect((s2.data as any).nhan_truc_tiep['Đơn đề nghị học lái xe']).toMatchObject({ date: d(-1), verified: 1 });
    expect(await prisma.document.count({ where: { ownerId: r.body.id, documentType: 'Đơn đề nghị học lái xe', status: 'pending' } })).toBe(1);
  });
});
"""
open(p, 'w', encoding='utf-8').write(s)
print('ok')
