/** Kho hồ sơ số – port của views/ho-so-so.php (+ biz_document_save / biz_document_review). */
import { dmy, esc, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizForm, bizLabel } from './biz';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const back = (msg: string, type: 'success' | 'error' = 'error') => redirect(url('ho-so-so', { msg, type }));
const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);

export const view: View = {
  async get(c) {
    const action = (c.q.get('action') ?? 'list').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if (action === 'delete') return back('Không xóa lịch sử giấy tờ. Tải phiên bản mới hoặc từ chối tài liệu.');
    const head = () => layoutStart(c, 'ho-so-so', 'Kho hồ sơ số') + flash(c);
    if (action === 'add' || action === 'edit') {
      const r = await api<any>(c, id && action === 'edit' ? `/documents-hub/${id}/form` : '/documents-hub/form');
      if (r.status === 404) return back('Không tìm thấy tài liệu.');
      if (r.status >= 400) return back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.');
      const f = r.data, d = f.doc ?? null;
      const owners = f.owners.map((g: any) => `<optgroup label="${esc(g.label)}">${g.items.map((i: any) => `<option value="${esc(i.value)}"${d && d.owner === i.value ? " selected='selected'" : ''}>${esc(i.name)}</option>`).join('')}</optgroup>`).join('');
      const sel = (v: string) => (d && d.type === v ? " selected='selected'" : '');
      return head() + `
    <div class="dtlx-qldt-card">
        <h2>Tài liệu hồ sơ</h2>
        <form method="post" enctype="multipart/form-data" class="dtlx-qldt-form" action="${esc(url('ho-so-so', { action: 'save', id }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(f.token)}"><input type="hidden" name="business_action" value="document_save"><input type="hidden" name="document_id" value="${d ? d.id : 0}">
            <div class="dtlx-qldt-field"><label>Chủ hồ sơ *</label><select name="owner_ref" required>
                    <option value="">— Chọn học viên, giáo viên hoặc xe —</option>${owners}
                </select></div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Loại giấy tờ *</label><select name="document_type">${f.types.map((v: string) => `<option${sel(v)}>${esc(v)}</option>`).join('')}</select></div>
                <div class="dtlx-qldt-field"><label>Số giấy tờ</label><input name="document_no" value="${esc(d?.no ?? '')}"></div>
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Ngày cấp</label><input type="date" name="issue_date" value="${esc(d?.issue ?? '')}"></div>
                <div class="dtlx-qldt-field"><label>Ngày hết hạn</label><input type="date" name="expiry_date" value="${esc(d?.expiry ?? '')}"></div>
            </div>
            <div class="dtlx-qldt-field"><label>Nơi cấp</label><input name="issuer" value="${esc(d?.issuer ?? '')}"></div>
            <div class="dtlx-qldt-field"><label>File scan/PDF</label><input type="file" name="attachment" accept=".pdf,image/*" ${id ? '' : 'required'}></div>
            <div class="dtlx-qldt-field"><label>Ghi chú</label><textarea name="note">${esc(d?.note ?? '')}</textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu tài liệu</button>
        </form>
    </div>
` + layoutEnd();
    }
    const r = await api<any>(c, '/documents-hub');
    if (r.status >= 400) return back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.');
    const l = r.data;
    const review = l.isAdmin ? bizForm(c.me!.csrf, l.token, 'Kiểm tra / duyệt tài liệu', 'document_review', {
      document_id: { label: 'Mã tài liệu', type: 'select', required: true, options: [['', '— Chọn —'], ...l.pending.map((p: any): [string, string] => [String(p.id), ['#' + p.id, p.type, p.no, bizLabel(p.status)].filter((x) => x !== '').join(' · ')])], value: c.q.get('review_id') ?? '' },
      decision: { label: 'Quyết định', type: 'select', required: true, options: [['approve', 'Hợp lệ'], ['reject', 'Từ chối']] },
      review_note: { label: 'Kết quả kiểm tra', type: 'textarea', required: true },
    }) : '';
    const rows = l.rows.map((x: any) => `<tr>
                        <td>${esc(`#${x.id} ${x.owner} — ${x.status}`)}</td>
                        <td>${esc(x.type)}</td>
                        <td>${esc(x.no)}</td>
                        <td class="${x.expiring ? 'dtlx-qldt-text-danger' : ''}">
                            ${esc(x.expiry ? dmy(x.expiry) : '—')}
                        </td>
                        <td>${x.fileId ? `<a target="_blank" href="${esc(url('tep-ho-so', { id: x.fileId }))}">Mở file</a>` : ''}</td>
                        <td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url('ho-so-so', { action: 'edit', id: x.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Xoá tài liệu này?" data-dtlx-confirm-title="Xác nhận xóa tài liệu" data-dtlx-confirm-button="Xóa tài liệu" href="${esc(url('ho-so-so', { action: 'delete', id: x.id }))}">Xóa</a></td>
                    </tr>`).join('');
    return head() + review + `<div class="dtlx-qldt-toolbar"><span>Tài liệu mới lưu mã hóa, chờ kiểm tra; tài liệu cũ qua media cần chuyển khi cập nhật. Không xóa tệp media cũ để tránh ảnh hưởng nội dung khác.</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('ho-so-so', { action: 'add' }))}">+ Tải tài liệu</a></div>
    <div class="dtlx-qldt-table-wrap">
        <table class="dtlx-qldt-table">
            <thead>
                <tr>
                    <th>Chủ hồ sơ</th>
                    <th>Loại</th>
                    <th>Số</th>
                    <th>Hết hạn</th>
                    <th>File</th>
                    <th></th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    </div>` + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? '');
    if (!['document_save', 'document_review'].includes(act)) return back('Thao tác không thuộc màn hình này.');
    const fwd = new FormData();
    for (const [k, v] of form.entries()) if (!['dtlx_qldt_csrf', 'business_action'].includes(k)) fwd.append(k, v as any);
    const r = act === 'document_save' ? await apiForm<any>(c, '/documents-hub/save', fwd) : await api<any>(c, '/documents-hub/review', { body: Object.fromEntries([...fwd.entries()].map(([k, v]) => [k, String(v)])) });
    return r.status < 400 ? back('Đã lưu nghiệp vụ.', 'success') : back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.');
  },
};
