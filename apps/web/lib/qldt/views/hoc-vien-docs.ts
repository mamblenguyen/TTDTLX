/** Giấy tờ học viên – port của legal_doc_row / legal_render_documents / legal_form_documents / legal_form_gksk_row (legal-rules.php). */
import { dmy, esc, url } from '../html';
import { isHiddenPage } from '../../menu-data';
import { Ctx, isOffice } from '../session';

export interface FileRow { id: number; status: string; privateFileId: number; createdAt: string; documentNo: string | null; issueDate: string; expiryDate: string; issuer: string | null }
export interface DocStatus { direct: (Record<string, any> & { staff_name?: string }) | null; files: Record<string, FileRow>; ok: boolean; partial: string; expired: boolean; online: FileRow | null }

const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const dateVn = (d: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) ? dmy(String(d)) : '...../...../.......');
const lower = (s: string) => s.toLocaleLowerCase('vi');
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';

/** Một dòng giấy tờ: tên | tick nhận trực tiếp + thông tin tra cứu | tệp online | tình trạng. */
export function docRow(i: number, type: string, label: string, note: string, badge: string, status: Partial<DocStatus> | null, admin: boolean, attrs = '', badgeAttrs = ''): string {
  const st = status ?? {}; const direct = st.direct ?? null, files = st.files ?? {};
  const sides = type === 'CCCD';
  let h = `<tr${attrs}><td><strong>${esc(label)}</strong>${badge ? ` <span class="dtlx-qldt-badge-gray [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold"${badgeAttrs}>${esc(badge)}</span>` : ''}${note ? `<br><small>${esc(note)}</small>` : ''}</td><td>`;
  if (admin) {
    h += `<input type="hidden" name="docs[${i}][type]" value="${esc(type)}"><label class="dtlx-qldt-doc-check flex items-center gap-[8px] [margin:0_0_4px] font-semibold [white-space:normal] [.dtlx-qldt-student-form_&]:[white-space:normal] [.dtlx-qldt-staff-form_&]:[white-space:normal] [padding:4px_0] [font-size:13px] font-medium gap-[9px]"><input type="checkbox" name="docs[${i}][direct]" value="1"${direct ? ' checked=\'checked\'' : ''}> Đã nhận bản giấy</label>`;
    h += `<label class="dtlx-qldt-doc-check flex items-center gap-[8px] [margin:0_0_4px] font-semibold [white-space:normal] [.dtlx-qldt-student-form_&]:[white-space:normal] [.dtlx-qldt-staff-form_&]:[white-space:normal] [padding:4px_0] [font-size:13px] font-medium gap-[9px]"><input type="checkbox" name="docs[${i}][verified]" value="1"${direct && (!('verified' in direct) || direct.verified) ? ' checked=\'checked\'' : ''}> Đã kiểm tra bản giấy hợp lệ</label>`;
    h += `<label class="dtlx-qldt-doc-received-date block max-w-[240px] mt-[10px] [font-size:12px] font-semibold [&_input]:mt-[5px] [&_input]:[min-width:0] [&_input]:w-[100%] [&_input]:h-[39px] [&_input]:[padding:8px_10px] [&_input]:[border-radius:7px] [&_input]:[font-size:13px] [&_input]:[border:1px_solid_#cdd8e8] [&_input]:[background:#fff] [&_input]:[color:#173155] [&_input]:[font-family:inherit] [&_input:focus]:[outline:0] [&_input:focus]:[border-color:#5587e6] [&_input:focus]:[box-shadow:0_0_0_3px_#eaf0fc]">Ngày nhận bản giấy<input type="date" name="docs[${i}][date]" max="${esc(today())}" value="${esc(direct?.date ?? today())}" aria-label="Ngày nhận ${esc(label)}"></label>`;
  }
  if (direct) h += `<small>Nhận ngày ${esc(dateVn(direct.date ?? ''))}${direct.staff ? ' · ' + esc(direct.staff_name ?? '') : ''}</small>`;
  else if (!admin) h += '—';
  const online = st.online ? { document_no: st.online.documentNo, issue_date: st.online.issueDate, expiry_date: st.online.expiryDate, issuer: st.online.issuer } : {};
  const info: Record<string, any> = direct ?? online;
  if (admin) {
    h += `<details class="dtlx-qldt-doc-details mt-[10px] min-w-[180px] max-w-[280px] [&_summary]:cursor-pointer [&_summary]:[color:#175cd3] [&_label]:block [&_label]:mt-[8px] [&_label]:[font-size:12px] [&_input]:block [&_input]:w-[100%] [&_input]:[box-sizing:border-box] [max-width:none] [min-width:0] mt-[12px] [&_summary]:[font-size:13px] [&_summary]:font-semibold [&_summary]:[padding:6px_0] [&[open]]:grid [&[open]]:[grid-template-columns:repeat(2,_minmax(0,_1fr))] [&[open]]:[column-gap:12px] [&_>_summary]:[grid-column:1_/_-1] [&_label]:[min-width:0] [&_label]:[margin:8px_0_0] [&_label]:font-medium [&_label]:[color:#475467] [&_input]:mt-[5px] [&_input]:[min-width:0] [&_input]:h-[39px] [&_input]:[padding:8px_10px] [&_input]:[border-radius:7px] [&_input]:[font-size:13px] max-[640px]:[&[open]]:[grid-template-columns:minmax(0,_1fr)] [&[open]]:block [&_input]:[border:1px_solid_#cdd8e8] [&_input]:[background:#fff] [&_input]:[color:#173155] [&_input]:[font-family:inherit] [&_input:focus]:[outline:0] [&_input:focus]:[border-color:#5587e6] [&_input:focus]:[box-shadow:0_0_0_3px_#eaf0fc]"${direct ? ' open' : ''}><summary>Thông tin cơ bản để tra cứu</summary><div class="grid [grid-template-columns:repeat(2,_minmax(0,_1fr))] [gap:4px_12px] max-[640px]:[grid-template-columns:minmax(0,_1fr)]">`;
    for (const [key, caption] of [['document_no', 'Số giấy tờ'], ['issue_date', 'Ngày cấp'], ['expiry_date', 'Ngày hết hạn'], ['issuer', 'Nơi cấp / cơ sở cấp']] as const)
      h += `<label>${esc(caption)}<input type="${key === 'issue_date' || key === 'expiry_date' ? 'date' : 'text'}" name="docs[${i}][${key}]" value="${esc(info[key] ?? '')}" aria-label="${esc(caption + ' ' + label)}"></label>`;
    h += '</div></details>';
  }
  for (const [key, caption] of [['document_no', 'Số'], ['issue_date', 'Ngày cấp'], ['expiry_date', 'Hết hạn'], ['issuer', 'Nơi cấp']] as const) if (info[key]) h += `<small>${esc(caption + ': ' + info[key])}</small><br>`;
  h += '</td><td>';
  if (!Object.keys(files).length) h += '<small>Chưa lưu bản số. Có thể bổ sung scan sau khi nhận giấy.</small>';
  for (const [name, f] of Object.entries(files)) {
    if (!f.privateFileId) continue;
    h += `<a href="${esc(url('tep-ho-so', { id: f.privateFileId }))}" target="_blank" rel="noopener">${esc(name === 'File' ? 'Xem file' : 'Xem ' + lower(name))}</a> <small>(${esc(f.status === 'valid' ? 'đã xác nhận' : 'chờ kiểm tra')}${f.createdAt ? ', ' + esc(f.createdAt.slice(0, 10)) : ''})</small><br>`;
    if (admin && !isHiddenPage('ho-so-so') && f.status === 'pending') h += `<a href="${esc(url('ho-so-so', { review_id: f.id }))}">Kiểm tra tài liệu #${f.id}</a><br>`;
  }
  if (admin) {
    if (sides) h += `<label class="flex items-center gap-[6px] [margin:0_0_4px] [font-size:12px] font-semibold whitespace-nowrap block [margin:10px_0_0] [white-space:normal] [&_input]:mt-[5px]">Mặt trước <input type="file" name="doc_file_${i}" accept="${ACCEPT}"></label><label class="flex items-center gap-[6px] [margin:0_0_4px] [font-size:12px] font-semibold whitespace-nowrap block [margin:10px_0_0] [white-space:normal] [&_input]:mt-[5px]">Mặt sau <input type="file" name="doc_file_${i}_b" accept="${ACCEPT}"></label>`;
    else h += `<input type="file" name="doc_file_${i}" accept="${ACCEPT}" aria-label="Tải file ${esc(label)}">`;
  } else if (!Object.keys(files).length) h += '—';
  h += '</td><td>';
  if (st.ok) {
    const how: string[] = []; if (direct) how.push('trực tiếp');
    if (Object.values(files).some((f) => f.status === 'valid')) how.push('online');
    h += `<span class="dtlx-qldt-badge-green [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Đã kiểm tra hợp lệ${how.length ? ' (' + esc(how.join(' + ')) + ')' : ''}</span>`;
  } else if (st.expired) h += '<span class="dtlx-qldt-badge-red [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Giấy tờ đã hết hạn</span>';
  else if (st.partial) h += `<span class="dtlx-qldt-badge-gray [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(st.partial)}</span>`;
  else if (direct && direct.expiry_date && direct.expiry_date < today()) h += '<span class="dtlx-qldt-badge-red [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Bản giấy đã hết hạn</span>';
  else if (Object.keys(files).length || direct) h += '<span class="dtlx-qldt-badge-gray [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Chờ kiểm tra</span>';
  else h += `<span class="dtlx-qldt-badge-${badge && badgeAttrs === '' ? 'red' : 'gray'} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Chưa nộp</span>`;
  return h + '</td></tr>';
}

export const docTableHead = () => '<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table dtlx-qldt-doc-table"><thead><tr><th>Giấy tờ</th><th>Bản giấy / thông tin tra cứu</th><th>Bản số (scan / tải file)</th><th>Tình trạng kiểm tra</th></tr></thead><tbody>';

interface Doc { type: string; label: string; group: string; required: boolean; note: string; status: DocStatus }

/** legal_render_documents('student', ...): card "Giấy tờ đã nộp" ở trang chi tiết (kèm form lưu cho nhân viên). */
export function renderDocuments(c: Ctx, docs: Doc[], operationToken: string): string {
  const admin = isOffice(c.me);
  let h = `<div class="dtlx-qldt-card" id="giay-to"><h2>Giấy tờ đã nộp</h2><p>Bản giấy và bản scan có thể lưu cùng một giấy tờ. Tick “Đã nhận bản giấy” để ghi nhận tiếp nhận; chỉ tick “Đã kiểm tra bản giấy hợp lệ” sau khi đối chiếu. Tải scan PDF/JPG/PNG/WebP (tối đa 15 MB) để tra cứu nhanh qua nút Xem file. File mới chờ kiểm tra tại Kho hồ sơ số; CCCD tải đủ 2 mặt. Giấy tờ bắt buộc theo <a href="${esc(url('cai-dat-giay-to'))}">Cài đặt → Giấy tờ theo hạng</a>.</p>`;
  if (admin) h += `<form method="post" enctype="multipart/form-data" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(operationToken)}"><input type="hidden" name="business_action" value="document_intake">`;
  h += docTableHead();
  docs.forEach((d, i) => { h += docRow(i, d.type, d.label, d.note, d.required ? (d.group === 'thi' ? 'Bắt buộc khi dự thi' : 'Bắt buộc') : '', d.status, admin); });
  h += '</tbody></table></div>';
  if (admin) h += '<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu giấy tờ</button></div></form>';
  return h + '</div>\n';
}

interface FormRow { type: string; def: { label: string; group: string; scope: string; show: string; note: string }; required: string[]; status: DocStatus | null }
const draftReceipt = (draft: any, type: string) => {
  for (const row of Object.values(draft ?? {}) as any[]) if (row && typeof row === 'object' && row.type === type) return row.direct ? { ...row, date: row.date || today(), verified: row.verified ? 1 : 0 } : null;
  return null;
};

/** legal_form_documents: card "Giấy tờ" trong form thêm/sửa (ẩn/hiện theo hạng + quốc tịch bằng JS gốc). */
export function formDocuments(c: Ctx, rows: FormRow[], m: (k: string) => any, draftDocs: any): string {
  let h = `<div class="dtlx-qldt-card" id="giay-to"><h2>Giấy tờ</h2><p class="description">Chọn giấy tờ đã nhận, bổ sung thông tin và bản scan khi có. CCCD cần đủ hai mặt. Cấu hình giấy tờ tại <a href="${esc(url('cai-dat-giay-to'))}" target="_blank" rel="noopener">Cài đặt → Giấy tờ theo hạng</a>.</p>` + docTableHead();
  rows.forEach((r, i) => {
    const show = r.def.show === '*' ? '*' : [...new Set([...r.def.show.split(','), ...r.required])].join(',');
    const status: Partial<DocStatus> = { ...(r.status ?? {}) };
    if (draftDocs) status.direct = draftReceipt(draftDocs, r.type);
    const attrs = ` data-dtlx-hang="${esc(show)}"${r.def.scope !== 'all' ? ` data-dtlx-foreign="${r.def.scope === 'foreign' ? '1' : '0'}"` : ''}${r.type === 'Bản khai thời gian lái xe an toàn' && String(m('gplx_cu_hang') ?? '') !== '' ? ' data-dtlx-keep="1"' : ''}`;
    h += docRow(i, r.type, r.def.label, r.def.note, 'Bắt buộc', status, isOffice(c.me), attrs, ` data-dtlx-req="${esc(r.required.join(','))}"`);
  });
  return h + '</tbody></table></div></div>';
}

/** legal_form_gksk_row: dòng giấy khám sức khỏe nằm trong card "Giấy khám sức khỏe". */
export function formGksk(c: Ctx, g: { required: string[]; status: DocStatus | null }, draftDocs: any): string {
  const status: Partial<DocStatus> = { ...(g.status ?? {}) };
  if (draftDocs) status.direct = draftReceipt(draftDocs, 'Giấy khám sức khỏe');
  return docTableHead() + docRow(50, 'Giấy khám sức khỏe', 'Giấy khám sức khỏe', 'Hồ sơ dự sát hạch.', 'Bắt buộc khi dự thi', status, isOffice(c.me), '', ` data-dtlx-req="${esc(g.required.join(','))}"`) + '</tbody></table></div>';
}
