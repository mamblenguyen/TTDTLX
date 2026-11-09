/** Cổng thông tin học viên – port của views/hoc-vien-portal.php; chon-ghi-danh – views/chon-ghi-danh.php. */
import { esc, numberFormat, url, dmy } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { feesCard } from './hoc-vien-detail';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

export async function portal(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/portal');
  if (r.status >= 400) return redirect(url('dang-nhap', { msg: r.data?.message || 'Không tải được hồ sơ.', type: 'error' }));
  const d = r.data, csrf = c.me!.csrf;
  let h = layoutStart(c, 'dashboard', 'Cổng thông tin học viên') + flash(c);
  if ((d.enrollments as any[]).length > 1) h += `<div class="dtlx-qldt-card"><h2>Chọn lần ghi danh</h2><form method="post" class="dtlx-qldt-form" action="${esc(url('chon-ghi-danh'))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><select name="enrollment_id">${(d.enrollments as any[]).map((e) => `<option value="${e.id}"${e.id === d.selected ? ' selected' : ''}>${esc(e.label)}</option>`).join('')}</select><button class="dtlx-qldt-btn">Xem hồ sơ</button></form></div>`;
  h += `<div class="dtlx-qldt-stats">${[[d.code, 'Mã hồ sơ'], [d.license, 'Hạng đăng ký'], [d.status, 'Trạng thái hồ sơ'], [numberFormat(d.debt), 'Công nợ (VNĐ)']].map(([v, l]) => `<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${esc(v)}</div><div class="dtlx-qldt-stat-label">${l}</div></div>`).join('')}</div>`;
  h += `<div class="dtlx-qldt-card"><h2>Thông tin khóa học</h2><p><strong>Học viên:</strong> ${esc(d.name)}</p><p><strong>Lớp:</strong> ${esc(d.className)}</p><p><strong>Giấy khám sức khỏe:</strong> ${esc(d.gks)}</p></div>`;
  h += `<div class="dtlx-qldt-card"><h2>Lịch học sắp tới</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Nội dung</th><th>Giáo viên</th><th>Địa điểm</th></tr></thead><tbody>${(d.upcoming as any[]).map((s) => `<tr><td>${esc(s.date)}</td><td>${esc(s.start + ' - ' + s.end)}</td><td>${esc(s.content)}</td><td>${esc(s.teacher)}</td><td>${esc(s.location)}</td></tr>`).join('') || '<tr><td colspan="5">Chưa có lịch học sắp tới.</td></tr>'}</tbody></table></div><p><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('yeu-cau'))}">Đăng ký lịch học / học bù / đổi lịch</a></p></div>`;
  h += `<div class="dtlx-qldt-card"><h2>Nhận xét từ giáo viên</h2>${(d.feedback as any[]).map((f) => `<p><strong>${esc(f.date)} · ${esc(f.status)}</strong><br>${esc(f.content)}</p>`).join('') || '<p>Chưa có nhận xét mới.</p>'}</div>`;
  const bar = (p: number | null) => (p === null ? '—' : `${p}%`);
  h += `<div class="dtlx-qldt-card"><h2>Tiến độ học</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Nội dung</th><th>Đã học / yêu cầu</th><th>Tiến độ</th></tr></thead><tbody>${(d.progress as any[]).map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.text)}</td><td>${bar(p.pct)}</td></tr>`).join('') || '<tr><td colspan="3">Khóa học chưa cấu hình nội dung học.</td></tr>'}</tbody></table></div></div>`;
  h += feesCard(c, d.fees, true);
  h += `<div class="dtlx-qldt-card"><h2>Kết quả sát hạch</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Lần thi</th><th>Lý thuyết</th><th>Mô phỏng</th><th>Sa hình</th><th>Đường trường</th><th>Chung cuộc</th></tr></thead><tbody>${(d.results as any[]).map((x) => `<tr><td>${x.attempt}</td>${(x.cells as string[]).map((v) => `<td>${v}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="6">Chưa có kết quả.</td></tr>'}</tbody></table></div></div>`;
  if (d.pending > 0) h += `<div class="dtlx-qldt-card"><h2>Việc cần làm</h2><div class="dtlx-qldt-field-row"><div><p><strong>${d.pending} yêu cầu đang chờ xử lý</strong></p><a class="dtlx-qldt-btn" href="${esc(url('yeu-cau'))}">Theo dõi yêu cầu</a></div></div></div>`;
  return h + layoutEnd();
}

export const chonGhiDanh: View = {
  async get() { return redirect(url('dashboard', { msg: 'Không thể chuyển hồ sơ.', type: 'error' })); },
  async post(c, form) {
    const r = await api<any>(c, '/portal/enrollment', { body: { enrollment_id: String(form.get('enrollment_id') ?? '') } });
    return redirect(r.status < 400 ? url('dashboard') : url('dashboard', { msg: r.data?.message || 'Không thể chuyển hồ sơ.', type: 'error' }));
  },
};
