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
            <div class="dtlx-qldt-field"><label>Ghi chú</label><textarea name="note">${esc(d?.note ?? '')}</textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu tài liệu</button>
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
                        <td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('ho-so-so', { action: 'edit', id: x.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" data-dtlx-confirm="Xoá tài liệu này?" data-dtlx-confirm-title="Xác nhận xóa tài liệu" data-dtlx-confirm-button="Xóa tài liệu" href="${esc(url('ho-so-so', { action: 'delete', id: x.id }))}">Xóa</a></td>
                    </tr>`).join('');
    return head() + review + `<div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center"><span>Tài liệu mới lưu mã hóa, chờ kiểm tra; tài liệu cũ qua media cần chuyển khi cập nhật. Không xóa tệp media cũ để tránh ảnh hưởng nội dung khác.</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('ho-so-so', { action: 'add' }))}">+ Tải tài liệu</a></div>
    <div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]">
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
