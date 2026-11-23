/** Đơn trực tuyến (học viên gửi, nhân viên xem) + Đóng học phí (xác nhận thanh toán) – port của views/yeu-cau.php và views/thanh-toan.php. */
import { esc, numberFormat, url, dmy } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { YEU_CAU_CSS } from './yeu-cau-css';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const safe = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
const PICKER_SCRIPT = `<script>(function(){var data=document.querySelector('[data-exchange-choices]');if(!data)return;var form=data.closest('form'),kind=form.querySelector('[name=request_type]'),source=form.querySelector('[name=source_session_id]'),target=form.querySelector('[name=target_session_id]'),exchange=form.querySelector('[data-exchange-source]'),manual=form.querySelector('[data-exchange-manual]'),message=form.querySelector('[data-exchange-message]'),choices=JSON.parse(data.textContent);
function updateChoices(){target.replaceChildren();var options=choices[source.value]||[],empty=document.createElement('option');empty.value='';empty.textContent=options.length?'— Chọn buổi thay thế —':source.value?'Không có buổi phù hợp còn chỗ':'— Chọn buổi gốc trước —';target.appendChild(empty);options.forEach(function(item){var o=document.createElement('option');o.value=item.id;o.textContent=item.label;target.appendChild(o);});message.textContent=!source.value?'Chọn buổi muốn đổi để xem lịch các lớp phù hợp.':options.length?'Chọn một buổi cùng bài học ở lớp khác. Sĩ số được kiểm tra lại khi duyệt.':'Chưa có buổi cùng bài học, cùng chương trình và còn chỗ phù hợp với lịch của bạn.';}
function update(){var on=kind.value==='reschedule';exchange.hidden=!on;exchange.disabled=!on;manual.hidden=on;manual.disabled=on;var reason=form.querySelector('[name=reason]');reason.required=!on;var label=reason.closest('.dtlx-qldt-field').querySelector('label');label.textContent=on?'Ghi chú (không bắt buộc)':'Lý do';}kind.addEventListener('change',update);source.addEventListener('change',updateChoices);update();updateChoices();})();</script>`;

export const yeuCau: View = {
  async get(c) {
    const r = await api<any>(c, '/requests-page');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf;
    if (c.q.get('action') === 'xoa') return redirect(url('yeu-cau', { msg: 'Giữ lịch sử yêu cầu; từ chối đơn chờ duyệt thay vì xóa.', type: 'error' }));
    let h = layoutStart(c, 'yeu-cau', d.student ? 'Nghỉ / Học bù / Đổi lịch / Bảo lưu' : 'Quản lý đơn trực tuyến') + flash(c) + `<style>${YEU_CAU_CSS}</style>`;
    if (d.student) {
      h += `<div class="dtlx-qldt-card"><h2>Gửi yêu cầu mới</h2><form method="post" class="dtlx-qldt-form" action="${esc(url('yeu-cau', { action: 'create' }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="booking_create"><div class="dtlx-qldt-field"><label>Loại yêu cầu</label><select name="request_type"><option value="leave">Xin nghỉ</option><option value="makeup">Đăng ký học bù</option><option value="reserve">Xin bảo lưu</option><option value="booking">Đăng ký lịch học</option><option value="reschedule">Đề nghị đổi lịch học</option></select></div>`;
      h += `<fieldset data-exchange-source hidden disabled style="border:0;padding:0;min-width:0"><div class="dtlx-qldt-field"><label>Buổi học muốn đổi</label><select name="source_session_id" required><option value="">— Chọn buổi học muốn đổi —</option>${(d.sources as any[]).map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Buổi thay thế cùng bài học, còn chỗ</label><select name="target_session_id" required><option value="">— Chọn buổi gốc trước —</option></select><p data-exchange-message role="status" aria-live="polite">Chọn buổi muốn đổi để xem lịch các lớp phù hợp.</p></div><p>Giáo viên buổi gốc duyệt trước, sau đó giáo viên buổi nhận duyệt. Quản trị viên có thể duyệt một lần để hoàn tất.</p></fieldset><script type="application/json" data-exchange-choices>${safe(d.choices)}</script>`;
      h += `<fieldset data-exchange-manual style="border:0;padding:0;min-width:0"><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Từ ngày</label><input type="date" required name="date_from"></div><div class="dtlx-qldt-field"><label>Đến ngày</label><input type="date" name="date_to"></div></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Giờ bắt đầu mong muốn (đăng ký / học bù / đổi lịch)</label><input type="time" name="time_from"></div><div class="dtlx-qldt-field"><label>Giờ kết thúc</label><input type="time" name="time_to"></div></div><div class="dtlx-qldt-field"><label>Loại buổi yêu cầu</label><select name="session_type">${(d.sessionTypes as string[]).map((k) => `<option>${esc(k)}</option>`).join('')}</select></div></fieldset><div class="dtlx-qldt-field"><label>Lý do</label><textarea required name="reason"></textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Gửi yêu cầu</button></form>${PICKER_SCRIPT}</div>`;
    } else h += '<div class="dtlx-qldt-request-head"><div><h2 style="margin:0">Danh sách đơn</h2><p>Duyệt thanh toán tại đây; duyệt lịch/học bù ở mục Duyệt lịch; các xác nhận thanh toán đã duyệt sẽ tự tạo phiếu thu.</p></div></div>';
    h += `<div class="dtlx-qldt-request-table"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Loại đơn</th><th>Thời gian</th><th>Lý do</th><th>Trạng thái</th><th>Phản hồi</th>${d.admin ? '<th>Xử lý</th>' : ''}</tr></thead><tbody>`;
    for (const x of d.rows as any[]) {
      const time = x.kind === 'payment' ? `${dmy(x.at.slice(0, 10))} ${x.at.slice(11, 16)}` : `${x.from ? dmy(x.from) : '—'} → ${x.to ? dmy(x.to) : '—'}`;
      const badge = x.status === 'approved' ? 'dtlx-qldt-badge-green' : ['rejected', 'infeasible'].includes(x.status) ? 'dtlx-qldt-badge-red' : 'dtlx-qldt-badge-gray';
      h += `<tr><td>${esc(x.student)}</td><td>${esc(x.type)}</td><td>${esc(time)}</td><td>${esc(x.reason)}${x.proof ? `<br><a target="_blank" href="${esc(url('tep-ho-so', { id: x.proof }))}">Xem ảnh xác nhận</a>` : ''}</td><td><span class="dtlx-qldt-badge ${badge}">${esc(x.statusText)}</span></td><td>${esc(x.note)}</td>`;
      if (d.admin) {
        h += '<td>';
        if (x.status === 'pending' && x.kind !== 'payment') h += `<a class="dtlx-qldt-btn" href="${esc(url('lich-nghiep-vu'))}">Duyệt / xếp lịch</a>`;
        else if (x.status === 'pending') h += `<form method="post" action="${esc(url('yeu-cau', { action: 'handle', id: x.id }))}" class="dtlx-qldt-inline-action"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input name="admin_note" placeholder="Phản hồi cho học viên"><div class="dtlx-request-btn-row"><button name="status" value="approved" class="dtlx-qldt-btn">Duyệt</button><button name="status" value="rejected" class="dtlx-qldt-btn dtlx-qldt-btn-danger">Từ chối</button></div></form>`;
        else h += `<span class="dtlx-request-result">${x.status === 'approved' && x.kind === 'payment' ? '✓ Phiếu thu đã tạo' : '✓ Đơn đã xử lý'}</span>`;
        h += '</td>';
      }
      h += '</tr>';
    }
    return h + '</tbody></table></div>' + layoutEnd();
  },

  async post(c, form) {
    const action = c.q.get('action') ?? '', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    const body: Record<string, string> = {}; for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action'].includes(k)) body[k] = v;
    if (action === 'create') {
      const r = await api<any>(c, '/requests-create', { body });
      return redirect(url('yeu-cau', r.status < 400 ? { msg: 'Đã gửi yêu cầu.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    if (action === 'handle') {
      const r = await api<any>(c, '/requests-handle', { body: { ...body, id } });
      return redirect(url('yeu-cau', r.status < 400 ? { msg: 'Đã xử lý yêu cầu.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    return redirect(url('yeu-cau', { msg: 'Biểu mẫu cũ đã hết hạn, vui lòng tải lại.', type: 'error' }));
  },
};

/* ---------------- Đóng học phí (học viên) ---------------- */
export const thanhToan: View = {
  async get(c) {
    if (c.me!.role !== 'hoc_vien') return redirect(url('hoc-phi'));
    const r = await api<any>(c, '/pay-page');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Không thể tải.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf, note = `HP ${d.code} ${String(d.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    const qr = [d.bank, d.account, d.holder, note].join('|').trim();
    let h = layoutStart(c, 'thanh-toan', 'Đóng học phí') + flash(c);
    h += `<div class="dtlx-qldt-stats">${[['Tổng học phí', d.total], ['Đã đóng', d.paid], ['Còn phải đóng (VNĐ)', d.debt]].map(([l, v]) => `<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${numberFormat(v as number)}</div><div class="dtlx-qldt-stat-label">${l}</div></div>`).join('')}</div>`;
    if ((d.schedule as any[]).length) h += `<div class="dtlx-qldt-card"><h2>Lịch đóng học phí</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Hạn đóng</th><th>Số tiền</th><th>Đã phân bổ</th><th>Còn thiếu</th></tr></thead><tbody>${(d.schedule as any[]).map((f) => `<tr><td>${esc((f.date || 'Chưa định ngày') + (f.overdue ? ' · Quá hạn' : ''))}</td><td>${numberFormat(f.amount)}</td><td>${numberFormat(f.paid)}</td><td>${numberFormat(f.remaining)}</td></tr>`).join('')}</tbody></table></div></div>`;
    if ((d.options as any[]).length) {
      h += `<div class="dtlx-qldt-card"><h2>Chuyển khoản / VietQR</h2>${d.bank && d.account ? `<p><strong>Ngân hàng:</strong> ${esc(d.bank)}<br><strong>Số tài khoản:</strong> ${esc(d.account)}<br><strong>Chủ tài khoản:</strong> ${esc(d.holder)}<br><strong>Nội dung:</strong> ${esc(note)}</p><img width="220" height="220" alt="Mã QR chuyển khoản" src="https://quickchart.io/qr?size=220&amp;text=${encodeURIComponent(qr)}">` : '<p>Trung tâm chưa cấu hình thông tin VietQR. Vui lòng liên hệ trung tâm để được hướng dẫn thanh toán.</p>'}</div>`;
      const payments = (await import('./hoc-phi')).paymentFields;
      h += `<div class="dtlx-qldt-card"><h2>Xác nhận đã thanh toán</h2><form method="post" enctype="multipart/form-data" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}">${payments({ [d.selected]: d.options }, d.selected, 'amount')}<div class="dtlx-qldt-field"><label>Số tiền đã chuyển *</label><input type="number" name="amount" min="1" step="1" value="${d.debt}" required></div><div class="dtlx-qldt-field"><label>Mã giao dịch / ghi chú</label><input name="reference" placeholder="VD: FT123456"></div><div class="dtlx-qldt-field"><label>Ảnh xác nhận thanh toán</label><label for="dtlx-payment-proof" class="dtlx-qldt-btn">Chọn ảnh / PDF xác nhận</label><input id="dtlx-payment-proof" type="file" name="payment_proof" accept="image/jpeg,image/png,image/webp,application/pdf" style="display:none" hidden><span id="dtlx-proof-name" aria-live="polite">Chưa chọn tệp</span><script>document.getElementById("dtlx-payment-proof").addEventListener("change",function(){document.getElementById("dtlx-proof-name").textContent=this.files.length?this.files[0].name:"Chưa chọn tệp";});</script><p class="description">Ảnh chụp giao dịch hoặc PDF biên lai, tối đa theo giới hạn tải lên của website.</p></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Gửi xác nhận thanh toán</button></form></div>`;
    } else h += '<div class="dtlx-qldt-card"><h2>Học phí đã hoàn tất</h2><p>Bạn hiện không còn công nợ học phí.</p></div>';
    return h + layoutEnd();
  },
  async post(c, form) {
    const fd = new FormData(); for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf') fd.append(k === 'amount' ? 'so_tien' : k, v as any);
    const r = await apiForm<any>(c, '/pay-confirm', fd);
    return redirect(url('thanh-toan', r.status < 400 ? { msg: 'Đã gửi xác nhận thanh toán. Trung tâm sẽ đối soát trước khi ghi nhận đã thu tiền.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
