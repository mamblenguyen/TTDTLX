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
    h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table dtlx-qldt-config-table"><thead><tr><th>Giấy tờ</th>${columns.map((k) => `<th class="dtlx-qldt-config-col">${esc(k)}</th>`).join('')}</tr></thead><tbody>`;
    let stage = '';
    for (const d of catalog) {
      if (d.group !== stage) { stage = d.group; h += `<tr class="dtlx-qldt-config-stage"><td colspan="${columns.length + 1}">${stage === 'hoc' ? 'Hồ sơ đăng ký học' : 'Hồ sơ dự sát hạch'}</td></tr>`; }
      h += `<tr><td><strong>${esc(d.label)}</strong>${d.scope === 'foreign' ? ' <small>(người nước ngoài)</small>' : d.scope === 'vn' ? ' <small>(người Việt Nam)</small>' : ''}<br><small>${esc(d.note)}</small></td>`;
      for (const k of columns) h += `<td class="dtlx-qldt-config-col"><input type="checkbox" name="req[${esc(d.type)}][]" value="${esc(k)}" aria-label="${esc(d.label + ' – hạng ' + k)}"${(config[d.type] ?? []).includes(k) ? " checked='checked'" : ''}${admin ? '' : ' disabled'}></td>`;
      h += '</tr>';
    }
    h += '</tbody></table></div><p class="description">Theo quy định pháp luật: bản khai thời gian lái xe an toàn là thành phần hồ sơ nâng hạng (Điều 14 TT 14/2025/TT-BXD) và giấy khám sức khỏe còn hiệu lực là bắt buộc khi dự sát hạch. Hạn giấy khám sức khỏe, độ tuổi và thời gian lái xe an toàn vẫn được kiểm tra riêng.</p>';
    if (admin) h += '<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary" name="save" value="1">Lưu cấu hình</button><button class="dtlx-qldt-btn" name="reset" value="1">Khôi phục mặc định</button></div>';
    return h + '</form></div>' + layoutEnd();
  },

  async post(c, form) {
    const req: Record<string, string[]> = {};
    for (const [k, v] of form.entries()) { const m = /^req\[(.+)\]\[\]$/.exec(k); if (m) (req[m[1]] ??= []).push(String(v)); }
    const r = await api<any>(c, '/settings/documents', { body: { req, reset: !!form.get('reset') } });
    return redirect(url('cai-dat-giay-to', r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
