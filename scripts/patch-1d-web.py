# Nối giấy tờ vào form / chi tiết / POST xem; thêm callApiForm và view tep-ho-so (chạy một lần).
import os
root = os.path.join(os.path.dirname(__file__), '..', 'apps', 'web', 'lib', 'qldt')
def rd(p): return open(os.path.join(root, p), encoding='utf-8').read()
def wr(p, s): open(os.path.join(root, p), 'w', encoding='utf-8').write(s)

# --- session.ts: gọi API bằng multipart
s = rd('session.ts')
s = s.replace("export async function makeCtx", """/** Gửi multipart (biểu mẫu có tệp) tới API, giữ nguyên các trường và tệp của trình duyệt. */
export async function callApiForm<T = any>(cookie: string, path: string, form: FormData): Promise<ApiResult<T>> {
  const res = await fetch(`${API()}/api${path}`, { method: 'POST', headers: cookie ? { cookie } : {}, body: form, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data: data as T, setCookies: res.headers.getSetCookie?.() ?? [] };
}

export async function makeCtx""", 1)
s = s.replace("export const api = <T = any>(c: Ctx, path: string, init: Parameters<typeof callApi>[2] = {}) => callApi<T>(c.cookie, path, init);", "export const api = <T = any>(c: Ctx, path: string, init: Parameters<typeof callApi>[2] = {}) => callApi<T>(c.cookie, path, init);\nexport const apiForm = <T = any>(c: Ctx, path: string, form: FormData) => callApiForm<T>(c.cookie, path, form);")
wr('session.ts', s)

# --- chi tiết: card giấy tờ
s = rd('views/hoc-vien-detail.ts')
s = s.replace("import { Ctx, api, isOffice, isScheduler } from '../session';", "import { Ctx, api, isOffice, isScheduler } from '../session';\nimport { renderDocuments } from './hoc-vien-docs';")
s = s.replace("  events: { at: string; actor: string; reason: string; lines: string[] }[];\n}", "  events: { at: string; actor: string; reason: string; lines: string[] }[]; documents: any[]; operationToken: string;\n}")
s = s.replace("  h += '<!-- TODO(Bước 1d): legal_render_documents (bảng giấy tờ + form cập nhật) -->\\n';\n", "  h += renderDocuments(c, d.documents, d.operationToken);\n")
wr('views/hoc-vien-detail.ts', s)

# --- form: card giấy tờ + dòng GKSK + nháp docs
s = rd('views/hoc-vien-form.ts')
s = s.replace("import { STUDENT_STATUS, LICENSES } from '../../constants';", "import { STUDENT_STATUS, LICENSES } from '../../constants';\nimport { formDocuments, formGksk } from './hoc-vien-docs';")
s = s.replace("  let base: Record<string, any> = {}, revision = '', paid = 0, hasStudent = false;", "  let base: Record<string, any> = {}, revision = '', paid = 0, hasStudent = false, docForm: any = null;")
s = s.replace("    base = r.data.values; revision = r.data.revision; paid = r.data.paid; hasStudent = true;", "    base = r.data.values; revision = r.data.revision; paid = r.data.paid; hasStudent = true; docForm = r.data.docForm;")
s = s.replace("  const [classes, courses, sched, token] = await Promise.all([", "  if (!docForm) docForm = (await api<any>(c, '/students/doc-form')).data;\n  const [classes, courses, sched, token] = await Promise.all([")
s = s.replace("<!-- TODO(Bước 1c): card \"Giấy tờ\" (legal_form_documents): tick nộp trực tiếp / tải tệp -->", "${formDocuments(c, docForm.rows, m, draft?.values.docs ?? null)}")
s = s.replace("<div class=\"dtlx-qldt-field-row\"><div class=\"dtlx-qldt-field\"><label>Ngày cấp</label><input type=\"date\" id=\"dtlx-gks-cap\" name=\"gks_ngay_cap\" value=\"${esc(m('gks_ngay_cap'))}\"></div><div class=\"dtlx-qldt-field\"><label>Hạn sử dụng</label><input type=\"date\" id=\"dtlx-gks-han\" name=\"gks_han\" value=\"${esc(m('gks_han'))}\"></div></div>\n</div>", "<div class=\"dtlx-qldt-field-row\"><div class=\"dtlx-qldt-field\"><label>Ngày cấp</label><input type=\"date\" id=\"dtlx-gks-cap\" name=\"gks_ngay_cap\" value=\"${esc(m('gks_ngay_cap'))}\"></div><div class=\"dtlx-qldt-field\"><label>Hạn sử dụng</label><input type=\"date\" id=\"dtlx-gks-han\" name=\"gks_han\" value=\"${esc(m('gks_han'))}\"></div></div>\n${formGksk(c, docForm.gksk, draft?.values.docs ?? null)}\n</div>")
wr('views/hoc-vien-form.ts', s)

# --- hoc-vien.ts: lưu bằng multipart + POST giấy tờ ở trang xem + csrfFail
s = rd('views/hoc-vien.ts')
s = s.replace("import { Ctx, api, isAdmin, isOffice, isScheduler } from '../session';", "import { Ctx, api, apiForm, isAdmin, isOffice, isScheduler } from '../session';")
old = s[s.index("      const body: Record<string, any> = {};\n      for (const [k, v] of form.entries()) {"):s.index("    return redirect(url('hoc-vien', { msg: 'Biểu mẫu cũ đã hết hạn.")]
new = """      const fwd = new FormData(); const draft: Record<string, any> = {};
      for (const [k, v] of form.entries()) {
        if (k === 'dtlx_qldt_csrf') continue;
        fwd.append(k, v as any);
        if (typeof v === 'string' && !['password', 'operation_token', 'csrf', 'revision'].includes(k)) setNested(draft, k, v);
      }
      const r = await apiForm<any>(c, action === 'sua' ? `/students/${id}/save` : '/students/save', fwd);
      if (r.status < 400) return redirect(url('hoc-vien', { msg: r.data.message }));
      saveDraft(c, id, action, draft);
      return redirect(url('hoc-vien', { action, id, msg: r.data?.message || 'Không thể lưu hồ sơ học viên.', type: 'error' }));
    }
"""
s = s.replace(old, new)
s = s.replace("export const view: View = {", """/** `fee_dates[]` → mảng; `docs[0][type]` → docs[0].type (như PHP đọc $_POST). */
function setNested(o: Record<string, any>, key: string, v: string) {
  if (key.endsWith('[]')) { (o[key.slice(0, -2)] ??= []).push(v); return; }
  const m = /^([^\\[]+)((?:\\[[^\\]]*\\])+)$/.exec(key);
  if (!m) { o[key] = v; return; }
  const parts = [m[1], ...[...m[2].matchAll(/\\[([^\\]]*)\\]/g)].map((x) => x[1])];
  let cur: any = o;
  parts.forEach((p, i) => { if (i === parts.length - 1) cur[p] = v; else cur = cur[p] ??= {}; });
}

export const view: View = {""", 1)
# POST xem (document_intake)
s = s.replace("    if (action === 'danh-sach' && form.get('bulk_action') === 'gan-phu-trach') {", """    if (action === 'xem' && id && form.get('business_action') === 'document_intake') {
      const back = url('hoc-vien', { action: 'xem', id });
      const chk = await api(c, `/students/${id}`);
      if (chk.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
      const fwd = new FormData(); for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf') fwd.append(k, v as any);
      const r = await apiForm<any>(c, `/students/${id}/documents-intake`, fwd);
      const msg = r.status < 400 ? r.data.message : r.data?.message || 'Có lỗi xảy ra.';
      return redirect(back + (back.includes('?') ? '&' : '?') + `msg=${encodeURIComponent(msg)}&type=${r.status < 400 ? 'success' : 'error'}#giay-to`);
    }
    if (action === 'danh-sach' && form.get('bulk_action') === 'gan-phu-trach') {""", 1)
s = s.replace("csrfFail: (c) => (['them', 'sua']", "csrfFail: (c) => (c.q.get('action') === 'xem' ? url('hoc-vien', { action: 'xem', id: idOf(c), msg: 'Phiên làm việc hết hạn.', type: 'error' }) + '#giay-to' : ['them', 'sua']")
wr('views/hoc-vien.ts', s)

# --- trang tep-ho-so
open(os.path.join(root, 'views', 'tep-ho-so.ts'), 'w', encoding='utf-8').write("""/** views/tep-ho-so.php – phát tài liệu đã giải mã sau khi kiểm tra quyền (tệp mã hóa, không truy cập trực tiếp). */
import { Ctx } from '../session';

const API = () => process.env.API_URL || 'http://localhost:4000';
const plain = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

export async function get(c: Ctx): Promise<Response> {
  const id = Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
  const r = await fetch(`${API()}/api/private-files/${id}${c.q.get('inline') ? '?inline=1' : ''}`, { headers: { cookie: c.cookie }, cache: 'no-store' });
  if (r.status === 403) return plain(403, 'Không có quyền tải tài liệu.');
  if (r.status !== 200) return plain(404, ((await r.json().catch(() => ({}))) as any).message ?? 'Không tìm thấy tài liệu.');
  const h = new Headers();
  for (const k of ['content-type', 'x-content-type-options', 'cache-control', 'content-security-policy', 'content-disposition', 'content-length']) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(await r.arrayBuffer(), { headers: h });
}
""")
s = rd('router.ts')
s = s.replace("import { view as hocVien } from './views/hoc-vien';", "import { view as hocVien } from './views/hoc-vien';\nimport * as tepHoSo from './views/tep-ho-so';")
s = s.replace("'hoc-vien': hocVien };", "'hoc-vien': hocVien, 'tep-ho-so': { get: async (c) => tepHoSo.get(c) } };")
wr('router.ts', s)
print('ok')
