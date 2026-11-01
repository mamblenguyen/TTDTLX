/** Thẻ "Khoản phí khác" – port của daotaolaixe_qldt_extra_fees_form / extra_fee_row (inc/qldt/student-extra-fees.php). */
import { esc } from '../html';

export const EXTRA_FEE_TYPES: Record<string, string> = {
  medical: 'Khám sức khỏe (thu hộ)', documents: 'Ảnh thẻ / hồ sơ', theory: 'Học bổ sung lý thuyết', practice: 'Học thêm thực hành', simulation: 'Học bổ sung mô phỏng', cabin: 'Học bổ sung cabin', dat: 'Học bổ sung DAT',
  exam_practice: 'Ôn tập / thuê xe sát hạch', exam: 'Phí sát hạch (thu hộ)', reexam: 'Thi lại / sát hạch lại', license: 'Cấp giấy phép lái xe (thu hộ)', other: 'Khoản khác theo thỏa thuận',
};

export function extraFeeRow(i: number | string, fee: Record<string, any>): string {
  const name = `extra_fees[${i}]`;
  const opts = Object.entries(EXTRA_FEE_TYPES).map(([k, l]) => `<option value="${esc(k)}" ${String(fee.type ?? '') === k ? "selected='selected'" : ''}>${esc(l)}</option>`).join('');
  return `<div class="dtlx-qldt-card" data-extra-fee><input type="hidden" name="${esc(name + '[id]')}" value="${Math.max(0, parseInt(String(fee.id ?? 0), 10) || 0)}"><div class="dtlx-qldt-field"><label>Khoản phí</label><select required name="${esc(name + '[type]')}"><option value="">— Chọn khoản phí —</option>${opts}</select></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số tiền (VNĐ)</label><input required type="number" min="1" max="999999999999" step="1" name="${esc(name + '[amount]')}" value="${esc(fee.amount ?? '')}"></div><div class="dtlx-qldt-field"><label>Hạn đóng</label><input required type="date" name="${esc(name + '[due_date]')}" value="${esc(fee.due_date ?? '')}"></div></div><div class="dtlx-qldt-field"><label>Ghi chú / thỏa thuận</label><input name="${esc(name + '[note]')}" value="${esc(fee.note ?? '')}"></div><button type="button" class="dtlx-qldt-btn" data-remove-fee>Bỏ khoản phí</button></div>`;
}

export function extraFeesForm(rowsIn: unknown): string {
  const rows: Record<string, any>[] = Array.isArray(rowsIn) ? rowsIn : rowsIn && typeof rowsIn === 'object' ? Object.values(rowsIn as object) : [];
  return `<div class="dtlx-qldt-card"><h2>Khoản phí khác (nếu có)</h2><p>Chỉ thêm khoản chưa nằm trong tổng học phí, theo thỏa thuận thực tế. Thu tiền tại Tài sản / công nợ; không lập phiếu thu học phí cho các khoản này. Khoản đã thu tiền cần đối soát trước khi sửa hoặc bỏ.</p><div id="dtlx-extra-fees">${rows.map((f, i) => extraFeeRow(i, f)).join('')}</div><template id="dtlx-extra-template">${extraFeeRow('__INDEX__', {})}</template><button type="button" class="dtlx-qldt-btn" id="dtlx-extra-add">Thêm khoản phí</button></div>
<script>(function(){var box=document.getElementById('dtlx-extra-fees'),next=${rows.length};document.getElementById('dtlx-extra-add').addEventListener('click',function(){if(box.children.length>=50)return;box.insertAdjacentHTML('beforeend',document.getElementById('dtlx-extra-template').innerHTML.replace(/__INDEX__/g,String(next++)));});box.addEventListener('click',function(e){if(e.target.matches('[data-remove-fee]'))e.target.closest('[data-extra-fee]').remove();});})();</script>`;
}
