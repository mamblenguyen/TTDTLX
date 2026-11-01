# Sửa hàm trợ giúp intake trong e2e: trả về đối tượng có .expect(code) (chạy một lần).
import os
p = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api', 'test', 'api.e2e-spec.ts')
s = open(p, encoding='utf-8').read()
old = s[s.index("  const intake = async (fields"):s.index("  const doc = async (type: string)")]
new = """  /** Gửi multipart tới documents-intake; kết quả dùng được cả `await intake(...)` lẫn `await intake(...).expect(201)`. */
  const intake = (fields: Record<string, string>, files: { field: string; buf: Buffer; name: string }[] = [], a: Agent = admin, tok?: string): any => {
    const run = async () => {
      let r = a.post(`/api/students/${sid}/documents-intake`).field('operation_token', tok ?? (await token()));
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      for (const f of files) r = r.attach(f.field, f.buf, f.name);
      return await r;
    };
    const p: any = run();
    p.expect = (code: number) => p.then((r: any) => { expect([code, r.status, r.status === code ? '' : JSON.stringify(r.body)]).toEqual([code, code, '']); return r; });
    return p;
  };
"""
s = s.replace(old, new)
open(p, 'w', encoding='utf-8').write(s)
print('ok')
