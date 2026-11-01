# Vá API lần 2 cho Bước 1d (chạy một lần): checksum khi đọc tệp, tiêu đề phát tệp như tep-ho-so.php, tên người nhận giấy tờ.
import os
root = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api')
def rd(p): return open(os.path.join(root, p), encoding='utf-8').read()
def wr(p, s): open(os.path.join(root, p), 'w', encoding='utf-8').write(s)

s = rd('src/common/private-files.service.ts')
s = s.replace("    try { return { file, data: Buffer.concat([d.update(raw.subarray(28)), d.final()]) }; } catch { return null; }",
"    try {\n      const data = Buffer.concat([d.update(raw.subarray(28)), d.final()]);\n      return createHash('sha256').update(data).digest('hex') === file.checksum ? { file, data } : null; // tài liệu bị thay đổi\n    } catch { return null; }")
wr('src/common/private-files.service.ts', s)

s = rd('src/students/students.controller.ts')
old = s[s.index("  @Get(':id') async get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {"):]
new = """  @Get(':id') async get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query('inline') inline: string, @Res() res: Response) {
    const meta = await this.p.meta(id);
    if (!meta || !(await this.p.canRead(u, meta))) throw new ForbiddenException('Không có quyền tải tài liệu.');
    const r = await this.p.read(id);
    if (!r) throw new NotFoundException('Không tìm thấy tài liệu.');
    // Giống tep-ho-so.php: tải xuống (attachment), chỉ hiện trực tiếp khi inline=1 và là ảnh; CSP sandbox.
    res.setHeader('Content-Type', r.file.mimeType); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-cache, must-revalidate, max-age=0');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Disposition', `${inline && r.file.mimeType.startsWith('image/') ? 'inline' : 'attachment'}; filename="document"; filename*=UTF-8''${encodeURIComponent(r.file.originalName)}`);
    res.setHeader('Content-Length', String(r.data.length));
    res.send(r.data);
  }
}
"""
s = s.replace(old, new)
wr('src/students/students.controller.ts', s)

s = rd('src/common/private-files.service.ts')
s = s.replace("  async read(id: number)", "  /** Thông tin chủ tệp (không đọc nội dung) để kiểm tra quyền. */\n  meta(id: number) { return this.prisma.privateFile.findUnique({ where: { id }, select: { id: true, ownerType: true, ownerId: true } }); }\n\n  async read(id: number)", 1)
wr('src/common/private-files.service.ts', s)

s = rd('src/students/student-docs.service.ts')
s = s.replace("    return { direct, files, ok, partial, expired, online: Object.values(files)[0] ?? null };",
"""    if (direct && direct.staff) {
      const st = await db.staff.findUnique({ where: { id: Number(direct.staff) }, select: { fullName: true } });
      (direct as any).staff_name = st?.fullName ?? '';
    }
    return { direct, files, ok, partial, expired, online: Object.values(files)[0] ?? null };""")
wr('src/students/student-docs.service.ts', s)

t = rd('test/api.e2e-spec.ts')
t = t.replace("expect(f.headers['cache-control']).toMatch(/no-store/);", "expect(f.headers['cache-control']).toMatch(/no-cache/); expect(f.headers['content-disposition']).toMatch(/^attachment; filename=\"document\"/); expect(f.headers['content-security-policy']).toBe(\"sandbox; default-src 'none'\");")
t = t.replace("await sched.get(`/api/private-files/${pf.id}`).expect(403); await teacher.get(`/api/private-files/${pf.id}`).expect(403); await student.get(`/api/private-files/${pf.id}`).expect(403); await admin.get('/api/private-files/999999').expect(404);",
 "await sched.get(`/api/private-files/${pf.id}`).expect(403); await teacher.get(`/api/private-files/${pf.id}`).expect(403); await student.get(`/api/private-files/${pf.id}`).expect(403); expect((await admin.get('/api/private-files/999999').expect(403)).body.message).toBe('Không có quyền tải tài liệu.');")
wr('test/api.e2e-spec.ts', t)
print('ok')
