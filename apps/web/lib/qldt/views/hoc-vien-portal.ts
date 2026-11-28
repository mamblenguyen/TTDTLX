/** Cổng thông tin học viên – port của views/hoc-vien-portal.php; chon-ghi-danh – views/chon-ghi-danh.php. */
import { esc, numberFormat, url, dmy } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { feesCard } from './hoc-vien-detail';
import type { View } from '../router';
import { BANNER_CSS, todayBanner } from './today-banner';
import { buildCalendar } from './lich-ca-nhan';
import { DASH_CSS, grid, kpi, kpis } from './dash-ui';
import { sanThoCard } from './san-tho';
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

export async function portal(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/portal');
  if (r.status >= 400) return redirect(url('dang-nhap', { msg: r.data?.message || 'Không tải được hồ sơ.', type: 'error' }));
  const d = r.data, csrf = c.me!.csrf;
  const cal = await buildCalendar(c, {}, true);
  let h = layoutStart(c, 'dashboard', 'Cổng thông tin học viên', cal.redirect ? {} : { extraHead: cal.extraHead }) + flash(c) + `<div class="dd-page">${DASH_CSS}`;
  if (!cal.redirect && cal.data) {
    const today = cal.data.today as string, evs = (cal.data.events as any[]).slice().sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
    const mine = evs.filter((e) => e.date === today), nxt = evs.find((e) => e.date > today);
    const title = (e: any) => e.class_name || e.type;
    h += BANNER_CSS + todayBanner({ role: 'student', today, weekday: WD[new Date(today + 'T12:00:00Z').getUTCDay()], items: mine.map((e) => ({ start: e.start, end: e.end, title: title(e), detail: [e.type, e.teacher_name ? 'GV ' + e.teacher_name : '', e.vehicle_name ? 'Xe ' + e.vehicle_name : '', e.location].filter(Boolean).join(' · ') })), next: nxt ? { date: nxt.date, weekday: WD[new Date(nxt.date + 'T12:00:00Z').getUTCDay()], start: nxt.start, end: nxt.end, title: title(nxt) } : null });
    const ct = ((await api<any>(c, '/contact')).data ?? {}) as { phone?: string; zalo?: string; hours?: string };
    const mv = (cal.data.moves ?? {}) as Record<string, boolean>;
    const nextMovable = evs.find((e) => e.date >= today && mv[String(e.id)]);
    const where = (mine[0] ?? nxt)?.location as string | undefined;
    const acts = [
      where ? `<a class="dtlx-qldt-btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}">📍 Xem đường đi</a>` : '',
      ct.phone ? `<a class="dtlx-qldt-btn" href="tel:${esc(ct.phone.replace(/[^0-9+]/g, ''))}">📞 Gọi trung tâm</a>` : '',
      ct.zalo && /^https:\/\//.test(ct.zalo) ? `<a class="dtlx-qldt-btn" target="_blank" rel="noopener" href="${esc(ct.zalo)}">💬 Nhắn Zalo</a>` : '',
      nextMovable ? `<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-dtlx-move="${nextMovable.id}">🔁 Xin đổi giờ buổi gần nhất</button>` : '<a class="dtlx-qldt-btn" href="#dtlx-upcoming">🔁 Xem lịch để xin đổi giờ</a>',
    ].filter(Boolean).join('');
    h += `<div class="dtlx-quick" style="display:flex;flex-wrap:wrap;gap:10px;margin:0 0 14px">${acts}</div>`;
    h += cal.html;
  }
  if ((d.enrollments as any[]).length > 1) h += `<div class="dtlx-qldt-card"><h2>Chọn lần ghi danh</h2><form method="post" class="dtlx-qldt-form" action="${esc(url('chon-ghi-danh'))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><select name="enrollment_id">${(d.enrollments as any[]).map((e) => `<option value="${e.id}"${e.id === d.selected ? ' selected' : ''}>${esc(e.label)}</option>`).join('')}</select><button class="dtlx-qldt-btn">Xem hồ sơ</button></form></div>`;
  h += kpis([kpi('Mã hồ sơ', d.code || '—'), kpi('Hạng đăng ký', d.license || '—'), kpi('Trạng thái hồ sơ', d.status || '—'), kpi('Công nợ (VNĐ)', numberFormat(d.debt), d.debt > 0 ? 'warn' : 'ok')]);
  const sCourse = `<div class="dtlx-qldt-card"><h2>Thông tin khóa học</h2><p><strong>Học viên:</strong> ${esc(d.name)}</p><p><strong>Lớp:</strong> ${esc(d.className)}</p><p><strong>Giấy khám sức khỏe:</strong> ${esc(d.gks)}</p></div>`;
  const moves = ((cal.data?.moves ?? {}) as Record<string, boolean>);
  const sUpcoming = `<div class="dtlx-qldt-card" id="dtlx-upcoming"><h2>Lịch học sắp tới</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Nội dung</th><th>Giáo viên</th><th>Địa điểm</th><th>Thao tác</th></tr></thead><tbody>${(d.upcoming as any[]).map((s) => `<tr><td>${esc(s.date)}</td><td>${esc(s.start + ' - ' + s.end)}</td><td>${esc(s.content)}</td><td>${esc(s.teacher)}</td><td>${esc(s.location)}</td><td>${moves[String(s.id)] ? `<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-dtlx-move="${s.id}">Xin đổi giờ</button>` : '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có lịch học sắp tới.</td></tr>'}</tbody></table></div></div>`;
  const sFeedback = `<div class="dtlx-qldt-card"><h2>Nhận xét từ giáo viên</h2>${(d.feedback as any[]).map((f) => `<p><strong>${esc(f.date)} · ${esc(f.status)}</strong><br>${esc(f.content)}</p>`).join('') || '<p>Chưa có nhận xét mới.</p>'}</div>`;
  const tracked = (d.progress as any[]).filter((p) => p.pct !== null && p.required !== false), avg = tracked.length ? Math.round(tracked.reduce((a, p) => a + p.pct, 0) / tracked.length) : null;
  const sProgress = `<style>.dtlx-prog-sum{display:flex;align-items:baseline;gap:10px;margin:0 0 12px}.dtlx-prog-sum b{font-size:34px;color:#0d2b6b}.dtlx-prog-row{padding:10px 0;border-bottom:1px solid #eef1f6}.dtlx-prog-row:last-child{border-bottom:0}.dtlx-prog-top{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-weight:700}.dtlx-prog-bar{height:14px;border-radius:999px;background:#e5eaf3;overflow:hidden;margin:6px 0 4px}.dtlx-prog-bar i{display:block;height:100%;background:linear-gradient(90deg,#1f4fd8,#1b8f4e);border-radius:999px}.dtlx-prog-sub{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;color:#4b5565;font-size:14px}.dtlx-prog-sub .left{color:#b45309;font-weight:700}.dtlx-prog-sub .full{color:#116a39;font-weight:700}</style>
<div class="dtlx-qldt-card"><h2>Tiến độ học</h2>${avg !== null ? `<div class="dtlx-prog-sum"><b>${avg}%</b><span>hoàn thành chung của khóa học</span></div>` : ''}${(d.progress as any[]).map((p) => `<div class="dtlx-prog-row"><div class="dtlx-prog-top"><span>${esc(p.name)}</span><span>${p.pct === null ? '—' : p.pct + '%'}</span></div>${p.pct === null ? '' : `<div class="dtlx-prog-bar" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(p.name)}"><i style="width:${p.pct}%"></i></div>`}<div class="dtlx-prog-sub"><span>Đã học: ${esc(p.text)}</span>${p.remain ? `<span class="${p.remain === 'Đã đủ' ? 'full' : p.remain === 'Tự chọn' ? 'opt' : 'left'}">${esc(p.remain)}</span>` : ''}</div></div>`).join('') || '<p>Khóa học chưa cấu hình lộ trình.</p>'}</div>`;
  const sFees = feesCard(c, d.fees, true);
  const sResults = `<div class="dtlx-qldt-card"><h2>Kết quả sát hạch</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Lần thi</th><th>Lý thuyết</th><th>Mô phỏng</th><th>Sa hình</th><th>Đường trường</th><th>Chung cuộc</th></tr></thead><tbody>${(d.results as any[]).map((x) => `<tr><td>${x.attempt}</td>${(x.cells as string[]).map((v) => `<td>${v}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="6">Chưa có kết quả.</td></tr>'}</tbody></table></div></div>`;
  const sPending = d.pending <= 0 ? '' : `<div class="dtlx-qldt-card"><h2>Việc cần làm</h2><div class="dtlx-qldt-field-row"><div><p><strong>${d.pending} yêu cầu đang chờ xử lý</strong></p><a class="dtlx-qldt-btn" href="${esc(url('yeu-cau'))}">Theo dõi yêu cầu</a></div></div></div>`;
  const lt = (await api<any>(c, '/theory/me')).data, next = lt?.sessions?.find((s: any) => s.canConfirm) ?? lt?.sessions?.find((s: any) => !s.confirmed && !s.absent);
  const sTheory = !lt?.enabled || !lt?.eligible ? '' : `<div class="dtlx-qldt-card"><h2>Lịch học lý thuyết</h2>${lt.mode ? `<p>${esc(lt.modeLabel)} · đã xác nhận ${lt.confirmedCount}/${lt.total} buổi${next ? `<br>Buổi tiếp theo: <strong>${esc(WD[new Date(next.date + 'T12:00:00Z').getUTCDay()])} ${esc(dmy(next.date))} lúc ${esc(next.start)}</strong>` : ''}</p>` : (lt.pendingMode ? `<p>Bạn đã chọn <strong>${esc(lt.pendingLabel)}</strong>, đang chờ trung tâm duyệt và xếp lịch (thứ Hai hằng tuần).</p>` : '<p>Bạn chưa chọn hình thức học lý thuyết (online / trực tiếp).</p>')}<a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('ly-thuyet'))}">${next?.canConfirm ? 'Xác nhận tham gia' : lt.mode ? 'Xem lịch lý thuyết' : lt.pendingMode ? 'Xem lựa chọn' : 'Chọn hình thức học'}</a></div>`;
  const sSanTho = sanThoCard((await api<any>(c, '/practice-me')).data);
  h += grid([sPending, sCourse]) + sTheory + sSanTho + sProgress + sUpcoming + sFees + sFeedback + sResults;
  return h + '</div>' + layoutEnd(cal.redirect ? [] : cal.scripts);
}

export const chonGhiDanh: View = {
  async get() { return redirect(url('dashboard', { msg: 'Không thể chuyển hồ sơ.', type: 'error' })); },
  async post(c, form) {
    const r = await api<any>(c, '/portal/enrollment', { body: { enrollment_id: String(form.get('enrollment_id') ?? '') } });
    return redirect(r.status < 400 ? url('dashboard') : url('dashboard', { msg: r.data?.message || 'Không thể chuyển hồ sơ.', type: 'error' }));
  },
};
