/** Cài đặt → Giấy tờ theo hạng – port của views/cai-dat-giay-to.php + legal_config_render. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const LEGAL_RULES_SINCE = '17/10/2026';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/settings/documents');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    const { admin, columns, config, catalog } = r.data as { admin: boolean; columns: string[]; config: Record<string, string[]>; catalog: any[] };
    let h = layoutStart(c, 'cai-dat-giay-to', 'Giấy tờ theo hạng') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Giấy tờ bắt buộc theo hạng</h2><p>Tick vào ô để đặt giấy tờ là <strong>bắt buộc</strong> với hạng đó. Ô không tick: giấy tờ vẫn hiện để nộp nếu có, nhưng không chặn duyệt hồ sơ/lập đợt thi. Áp dụng cho form thêm/sửa học viên, trang chi tiết và bước kiểm tra hồ sơ. Hồ sơ tiếp nhận trước ${LEGAL_RULES_SINCE} chỉ hiện cảnh báo.</p>`;
    h += `<form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
    h += `<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table dtlx-qldt-config-table max-[768px]:[table&.dtlx-cards_tr]:grid max-[768px]:[table&.dtlx-cards_tr]:[grid-template-columns:repeat(4,_1fr)] max-[768px]:[table&.dtlx-cards_tr]:[gap:6px_4px] max-[768px]:[table&.dtlx-cards_tr]:[padding:10px_12px] max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:flex max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:[flex-direction:column-reverse] max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:items-center max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:gap-[4px] max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:[border:0] max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:![padding:2px_0] max-[768px]:[table&.dtlx-cards_td:not(:first-child)]:text-center max-[768px]:[table&.dtlx-cards_td:not(:first-child)::before]:[flex:none] max-[768px]:[table&.dtlx-cards_td:not(:first-child)::before]:[max-width:none] max-[768px]:[table&.dtlx-cards_td:not(:first-child)::before]:text-center max-[768px]:[table&.dtlx-cards_td:not(:first-child)::before]:[font-size:11px] max-[768px]:[table&.dtlx-cards_td:not(:first-child)::before]:[text-transform:none] max-[768px]:[table&.dtlx-cards_td:not(:first-child)::before]:[letter-spacing:0] max-[768px]:[table&.dtlx-cards_td.has-input]:flex"><thead><tr><th>Giấy tờ</th>${columns.map((k) => `<th class="[.dtlx-qldt-config-table_&]:w-[64px] [.dtlx-qldt-config-table_&]:text-center">${esc(k)}</th>`).join('')}</tr></thead><tbody>`;
    let stage = '';
    for (const d of catalog) {
      if (d.group !== stage) { stage = d.group; h += `<tr class="dtlx-qldt-config-stage max-[768px]:[table.dtlx-qldt-config-table.dtlx-cards_tr&]:block max-[768px]:[table.dtlx-qldt-config-table.dtlx-cards_tr&]:[background:#eef2f8] max-[768px]:[table.dtlx-qldt-config-table.dtlx-cards_tr&]:[border-radius:8px] max-[768px]:[table.dtlx-qldt-config-table.dtlx-cards_tr&]:[padding:8px_12px] max-[768px]:[table.dtlx-qldt-config-table.dtlx-cards_tr&]:[box-shadow:none] max-[768px]:[table.dtlx-qldt-config-table.dtlx-cards_tr&]:[border:0]"><td colspan="${columns.length + 1}">${stage === 'hoc' ? 'Hồ sơ đăng ký học' : 'Hồ sơ dự sát hạch'}</td></tr>`; }
      h += `<tr><td><strong>${esc(d.label)}</strong>${d.scope === 'foreign' ? ' <small>(người nước ngoài)</small>' : d.scope === 'vn' ? ' <small>(người Việt Nam)</small>' : ''}<br><small>${esc(d.note)}</small></td>`;
      for (const k of columns) h += `<td class="[.dtlx-qldt-config-table_&]:w-[64px] [.dtlx-qldt-config-table_&]:text-center"><input type="checkbox" name="req[${esc(d.type)}][]" value="${esc(k)}" aria-label="${esc(d.label + ' – hạng ' + k)}"${(config[d.type] ?? []).includes(k) ? " checked='checked'" : ''}${admin ? '' : ' disabled'}></td>`;
      h += '</tr>';
    }
    h += '</tbody></table></div><p class="description">Theo quy định pháp luật: bản khai thời gian lái xe an toàn là thành phần hồ sơ nâng hạng (Điều 14 TT 14/2025/TT-BXD) và giấy khám sức khỏe còn hiệu lực là bắt buộc khi dự sát hạch. Hạn giấy khám sức khỏe, độ tuổi và thời gian lái xe an toàn vẫn được kiểm tra riêng.</p>';
    if (admin) h += '<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="save" value="1">Lưu cấu hình</button><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="reset" value="1">Khôi phục mặc định</button></div>';
    return h + '</form></div>' + layoutEnd();
  },

  async post(c, form) {
    const req: Record<string, string[]> = {};
    for (const [k, v] of form.entries()) { const m = /^req\[(.+)\]\[\]$/.exec(k); if (m) (req[m[1]] ??= []).push(String(v)); }
    const r = await api<any>(c, '/settings/documents', { body: { req, reset: !!form.get('reset') } });
    return redirect(url('cai-dat-giay-to', r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
