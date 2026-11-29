/** Báo cáo / Thống kê + Nhận xét học viên – port của views/bao-cao.php và views/nhan-xet.php. */
import { esc, numberFormat, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

export const baoCao: View = {
  async get(c) {
    const r = await api<any>(c, '/stats-report', { query: { from: c.q.get('from') ?? undefined, to: c.q.get('to') ?? undefined } });
    if (r.status >= 400) return redirect(url(r.data?.message === 'Khoảng ngày không hợp lệ.' ? 'bao-cao' : 'dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, t = d.totals;
    let h = layoutStart(c, 'bao-cao', 'Báo cáo / Thống kê') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Thu chi từ ${esc(d.from)} đến ${esc(d.to)}</h2><form method="get" class="dtlx-qldt-form"><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Từ ngày</label><input type="date" name="from" required value="${esc(d.from)}"></div><div class="dtlx-qldt-field"><label>Đến ngày</label><input type="date" name="to" required value="${esc(d.to)}"></div></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xem báo cáo</button></form><div class="dtlx-qldt-stats">${[['income', 'Tổng thu'], ['expense', 'Tổng chi'], ['net', 'Chênh lệch thu chi']].map(([k, l]) => `<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${esc(numberFormat(t[k]))}</div><div class="dtlx-qldt-stat-label">${l} (VNĐ)</div></div>`).join('')}</div><p>Thu học phí: ${esc(numberFormat(t.tuition))}; thu khác: ${esc(numberFormat(t.other_income))}; chi xe: ${esc(numberFormat(t.vehicle))}; chi khác: ${esc(numberFormat(t.other_expense))} VNĐ.</p><p>Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p></div>`;
    h += `<div class="dtlx-qldt-report-grid"><div class="dtlx-qldt-card"><h2>Doanh thu theo tháng</h2><table class="dtlx-qldt-table"><thead><tr><th>Tháng</th><th>Doanh thu</th></tr></thead><tbody>${(d.revenue as string[][]).map(([m, a]) => `<tr><td>${esc(m)}</td><td>${esc(a)}</td></tr>`).join('') || '<tr><td colspan="2">Chưa có dữ liệu.</td></tr>'}</tbody></table></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Cảnh báo giấy tờ</h2><div class="dtlx-qldt-alert-list">${(d.alerts as string[][]).map(([n, l, x]) => `<div><strong>${esc(n)}</strong> — ${esc(l)}: ${esc(x)}</div>`).join('') || '<p>Không có giấy tờ hết hạn trong 30 ngày tới.</p>'}</div></div></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Tỷ lệ đậu theo lớp / khóa</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Lớp</th><th>Hạng</th><th>Sĩ số</th><th>Đã có kết quả</th><th>Đạt</th><th>Tỷ lệ</th></tr></thead><tbody>${(d.passRows as any[][]).map((x) => `<tr>${x.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Số giờ dạy của giáo viên</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Giáo viên</th><th>Phân loại</th><th>Số buổi</th><th>Tổng giờ</th></tr></thead><tbody>${(d.hours as any[][]).map((x) => `<tr>${x.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
    return h + layoutEnd();
  },
};

export const nhanXet: View = {
  async get(c) {
    const r = await api<any>(c, '/feedback');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data;
    let h = layoutStart(c, 'nhan-xet', 'Nhận xét học viên') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Ghi nhận xét</h2><form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><div class="dtlx-qldt-field"><label>Học viên *</label><select name="student_id" id="dtlx-feedback-student" required><option value="">— Chọn học viên —</option>${(d.students as any[]).map((s) => `<option value="${s.id}" data-class="${s.classId}">${esc(s.name)}</option>`).join('')}</select></div>`;
    h += `<div class="dtlx-qldt-field"><label>Buổi học liên quan <span class="description">(không bắt buộc)</span></label><select name="session_id" id="dtlx-feedback-session"><option value="">— Chọn buổi học —</option>${(d.sessions as any[]).map((s) => `<option value="${s.id}" data-class="${s.classId}">${esc(s.label)}</option>`).join('')}</select><small>Chọn học viên trước; hệ thống chỉ hiện buổi học của đúng lớp.</small></div><div class="dtlx-qldt-field"><label>Mức độ hoàn thành</label><select name="completion_status">${(d.completion as string[]).map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Nhận xét *</label><textarea name="content" required></textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Gửi nhận xét</button></form></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Lịch sử nhận xét</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Học viên</th><th>Giáo viên</th><th>Tiến độ</th><th>Nhận xét</th></tr></thead><tbody>${(d.rows as any[][]).map((x) => `<tr>${x.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="5">Chưa có nhận xét.</td></tr>'}</tbody></table></div></div>`;
    h += `<script>document.addEventListener('DOMContentLoaded',function(){var student=document.getElementById('dtlx-feedback-student'),session=document.getElementById('dtlx-feedback-session');if(!student||!session)return;function f(){var s=student.options[student.selectedIndex],c=s?s.getAttribute('data-class'):'';Array.prototype.forEach.call(session.options,function(o,i){if(!i)return;o.hidden=!c||o.getAttribute('data-class')!==c;});if(session.selectedIndex>0&&session.options[session.selectedIndex].hidden)session.value='';}student.addEventListener('change',f);f();});</script>`;
    return h + layoutEnd();
  },
  async post(c, form) {
    const body: Record<string, string> = {}; for (const [k, v] of form.entries()) if (typeof v === 'string' && k !== 'dtlx_qldt_csrf') body[k] = v;
    const r = await api<any>(c, '/feedback', { body });
    return redirect(url('nhan-xet', r.status < 400 ? { msg: 'Đã gửi nhận xét cho học viên.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
