/** Xe tập lái – port của views/xe-tap-lai.php. */
import { esc, url, dmy } from '../html';
import { LICENSES } from '../../constants';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'xe-tap-lai';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const expiring = (d: string) => !!d && Date.parse(d + 'T00:00:00Z') <= Date.now() + 7 * 3600e3 + 30 * 864e5;

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'danh-sach', id = parseInt(c.q.get('id') ?? '0', 10) || 0, csrf = c.me!.csrf;
    if (action === 'xoa' && id && c.q.get('confirm') === csrf) {
      const r = await api<any>(c, `/vehicles/${id}`, { method: 'DELETE' });
      return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã xoá xe tập lái.' } : { msg: r.data?.message || 'Không thể xoá xe.', type: 'error' }));
    }
    if (action === 'bat-tat' && id && c.q.get('confirm') === csrf) {
      const off = c.q.get('den') === 'tat';
      const r = await api<any>(c, `/vehicles/${id}`, { method: 'PATCH', body: { trainingOff: off } });
      return redirect(url(SLUG, r.status < 400 ? { msg: off ? 'Đã tắt xe khỏi lịch học (dùng riêng).' : 'Đã bật xe cho lịch học.' } : { msg: r.data?.message || 'Không đổi được trạng thái xe.', type: 'error' }));
    }
    if (action === 'them' || action === 'sua') {
      const r = id ? await api<any>(c, `/vehicles/${id}`) : null;
      if (r && r.status >= 400) return redirect(url(SLUG, { msg: 'Không tìm thấy xe.', type: 'error' }));
      const v = r?.data ?? {};
      const bo = (await api<any>(c, '/branches/options')).data ?? { branches: [], current: 0 };
      let h = layoutStart(c, SLUG, 'Xe tập lái') + flash(c);
      h += `<div class="dtlx-qldt-card"><h2>${id ? 'Cập nhật xe' : 'Thêm xe tập lái'}</h2><form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}">
${(bo.branches as any[]).length ? `<div class="dtlx-qldt-field"><label>Chi nhánh</label><select name="chi_nhanh">${(bo.branches as any[]).map((b) => `<option value="${b.id}"${b.id === (Number(v.branchId) || bo.current) ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>` : ''}
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Biển số *</label><input name="bien_so" required value="${esc(v.plateNumber ?? '')}"></div><div class="dtlx-qldt-field"><label>Loại xe</label><input name="loai_xe" value="${esc(v.vehicleType ?? '')}" placeholder="Toyota Vios, xe số sàn..."></div></div>
<div class="dtlx-qldt-field"><label>Hạng xe tương ứng</label><select name="hang_xe"><option value="">— Chọn hạng —</option>${LICENSES.map((x) => `<option${v.licenseClass === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Hạn kiểm định</label><input type="date" name="han_kiem_dinh" value="${esc(v.inspectionExpiry ?? '')}"></div><div class="dtlx-qldt-field"><label>Hạn bảo hiểm</label><input type="date" name="han_bao_hiem" value="${esc(v.insuranceExpiry ?? '')}"></div></div>
<div class="dtlx-qldt-field"><label>Hạn giấy phép xe tập lái</label><input type="date" name="han_giay_phep" value="${esc(v.permitExpiry ?? '')}"></div>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="dung_lich_hoc" value="1"${v.trainingOff ? '' : ' checked'}> Dùng cho lịch học (xếp được vào buổi thực hành)</label><p class="description">Bỏ tick khi xe có thời gian dùng riêng (thi, thuê, sửa chữa…): hệ thống sẽ không cho chọn xe này khi xếp lịch hay khi học viên đặt giờ.</p></div>
<div class="dtlx-qldt-field"><label>Ghi chú</label><textarea name="ghi_chu">${esc(v.note ?? '')}</textarea></div>
<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu</button><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG))}">Huỷ</a></div></form></div>`;
      return h + layoutEnd();
    }
    const r = await api<any[]>(c, '/vehicles');
    const items = (Array.isArray(r.data) ? r.data : []).slice().sort((a, b) => b.id - a.id);
    let h = layoutStart(c, SLUG, 'Xe tập lái') + flash(c);
    h += `<div class="dtlx-qldt-toolbar"><span>Giấy tờ còn ≤ 30 ngày được cảnh báo.</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'them' }))}">+ Thêm xe</a></div><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Biển số</th><th>Chi nhánh</th><th>Loại / Hạng</th><th>Kiểm định</th><th>Bảo hiểm</th><th>Giấy phép tập lái</th><th></th></tr></thead><tbody>`;
    for (const x of items) {
      h += `<tr><td><strong>${esc(x.plateNumber)}</strong>${x.trainingOff ? ' <span class="dtlx-qldt-badge dtlx-qldt-badge-red">Tắt khỏi lịch học</span>' : ''}</td><td>${esc(x.branch || '—')}</td><td>${esc((x.vehicleType ?? '') + ' / ' + (x.licenseClass ?? ''))}</td>`;
      for (const k of ['inspectionExpiry', 'insuranceExpiry', 'permitExpiry']) h += `<td><span class="${expiring(x[k]) ? 'dtlx-qldt-text-danger' : ''}">${esc(x[k] ? dmy(x[k]) : '—')}</span></td>`;
      h += `<td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'bat-tat', id: x.id, den: x.trainingOff ? 'bat' : 'tat', confirm: csrf }))}" title="${x.trainingOff ? 'Cho xe này xếp vào lịch học trở lại' : 'Xe có thời gian dùng riêng: không xếp vào lịch học'}">${x.trainingOff ? 'Bật lịch học' : 'Tắt lịch học'}</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'sua', id: x.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" data-dtlx-confirm="Xoá xe này?" data-dtlx-confirm-title="Xác nhận xóa xe" data-dtlx-confirm-button="Xóa xe" href="${esc(url(SLUG, { action: 'xoa', id: x.id, confirm: csrf }))}">Xoá</a></td></tr>`;
    }
    if (!items.length) h += '<tr><td colspan="7" class="dtlx-qldt-table-empty">Chưa có xe tập lái.</td></tr>';
    return h + '</tbody></table></div>' + layoutEnd();
  },

  async post(c, form) {
    const action = c.q.get('action') ?? '', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    if (action !== 'them' && action !== 'sua') return redirect(url(SLUG));
    const f = (k: string) => String(form.get(k) ?? '');
    const plate = f('bien_so').replace(/<[^>]*>/g, '').trim().toUpperCase();
    if (!plate) return redirect(url(SLUG, { action, id: id || undefined, msg: 'Vui lòng nhập biển số.', type: 'error' }));
    const body = { plateNumber: plate, vehicleType: f('loai_xe'), licenseClass: f('hang_xe'), branchId: f('chi_nhanh'), inspectionExpiry: f('han_kiem_dinh') || null, insuranceExpiry: f('han_bao_hiem') || null, permitExpiry: f('han_giay_phep') || null, note: f('ghi_chu'), trainingOff: !form.get('dung_lich_hoc') };
    const r = action === 'sua' ? await api<any>(c, `/vehicles/${id}`, { method: 'PATCH', body }) : await api<any>(c, '/vehicles', { body });
    return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu xe tập lái.' } : { action, id: id || undefined, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
