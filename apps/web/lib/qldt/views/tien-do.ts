/** Theo dõi tiến độ học + chi tiết từng học viên – port của views/tien-do.php và flow_render_progress_detail. */
import { esc, url, dmy } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'tien-do';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

/** flow_bar. */
export function bar(percent: number | null | undefined, caption = '', small = false): string {
  if (percent === null || percent === undefined) return '<span class="dtlx-progress-none">—</span>';
  const p = Math.max(0, Math.min(100, Math.trunc(percent))), cls = p === 100 ? ' is-done' : p >= 50 ? ' is-mid' : '';
  return `<div class="dtlx-progress-wrap${small ? ' is-small' : ''}"><div class="dtlx-progress${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><span style="width:${p}%"></span></div><small>${esc((caption ? caption + ' · ' : '') + p + '%')}</small></div>`;
}
const badge = (color: string, text: string) => `<span class="dtlx-qldt-badge dtlx-qldt-badge-${color}">${esc(text)}</span>`;

async function list(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/tien-do');
  if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  let h = layoutStart(c, SLUG, 'Theo dõi tiến độ học') + flash(c);
  h += '<div class="dtlx-qldt-card dtlx-qldt-note"><strong>Điều kiện dự thi:</strong> hệ thống cộng giờ từ các buổi đã điểm danh “Có mặt”, rồi so sánh với chỉ tiêu cấu hình của lớp. Hồ sơ và giấy khám sức khỏe còn hạn cũng phải đầy đủ.</div>';
  h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Hạng · Lớp</th><th class="!min-w-[190px]">Tiến độ tổng</th><th class="!min-w-[150px]">Lý thuyết tại lớp</th><th class="!min-w-[170px]">Đường trường (DAT)</th><th>Hồ sơ</th><th>Kết luận</th><th></th></tr></thead><tbody>';
  for (const s of r.data.rows as any[]) {
    const dl = esc(url(SLUG, { action: 'xem', id: s.id }));
    const prog = s.badge ? `<a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}#noi-dung-hoc">${badge(s.badge.need && s.badge.done >= s.badge.need ? 'green' : 'gray', `${s.badge.done}/${s.badge.need} mục`)}</a>` : badge('gray', 'Chưa cấu hình');
    const one = (b: any) => (b ? bar(b.pct, b.text, true) : '<span class="dtlx-progress-none">—</span>');
    h += `<tr><td><a href="${dl}"><strong>${esc(s.name)}</strong></a><br><small>${esc(s.code)}</small></td><td>${esc(s.license)}<br><small>${esc(s.className)}</small></td><td>${bar(s.overall, '', true)}<small>${prog}</small></td><td>${one(s.lt)}</td><td>${one(s.dat)}</td><td>${badge(s.profileOk ? 'green' : 'red', s.profileOk ? 'Đủ' : 'Thiếu/hết hạn')}</td><td>${badge(s.ready ? 'green' : 'gray', s.ready ? 'Đủ điều kiện' : 'Chưa đủ')}</td><td><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${dl}">Chi tiết</a></td></tr>`;
  }
  if (!r.data.rows.length) h += '<tr><td colspan="8" class="dtlx-qldt-table-empty">Chưa có học viên.</td></tr>';
  return h + '</tbody></table></div>' + layoutEnd();
}

async function detail(c: Ctx, id: number): Promise<string | Response> {
  const r = await api<any>(c, `/tien-do/${id}`);
  if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Không tìm thấy học viên.', type: 'error' }));
  const d = r.data;
  let h = layoutStart(c, SLUG, 'Chi tiết tiến độ học') + flash(c);
  h += `<p><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG))}">← Danh sách tiến độ</a> <a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien', { action: 'xem', id }))}">Hồ sơ học viên</a></p>`;
  h += `<div class="dtlx-qldt-card"><h2>${esc(d.name)}</h2><p>${esc(d.info)}</p><div class="dtlx-progress-big">${d.overall === null ? '<p>Khóa học của học viên chưa cấu hình nội dung học.</p>' : bar(d.overall, 'Tổng tiến độ')}</div><p>${badge(d.ready ? 'green' : 'gray', d.ready ? 'Đủ điều kiện dự thi' : 'Chưa đủ điều kiện dự thi')}</p>`;
  if (!d.ready) h += `<details class="dtlx-qldt-reasons"><summary>Xem ${d.reasons.length} điều kiện còn thiếu</summary><ul class="dtlx-qldt-pending-list">${(d.reasons as string[]).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
  h += '</div>';
  if (d.items.length) {
    h += '<div class="dtlx-qldt-card"><h2>Tiến độ theo nội dung</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Nội dung</th><th>Đã học / yêu cầu</th><th class="!min-w-[220px]">Tiến độ</th><th>Tình trạng</th></tr></thead><tbody>';
    for (const p of d.items as any[]) h += `<tr><td><strong>${esc(p.name)}</strong>${p.required ? '' : ' <small>(không bắt buộc)</small>'}${p.note ? `<br><small>${esc(p.note)}</small>` : ''}</td><td>${esc(p.text)}</td><td>${bar(p.pct, '', true)}</td><td>${badge(p.status[0], p.status[1])}</td></tr>`;
    h += '</tbody></table></div></div>';
  }
  h += '<div class="dtlx-qldt-card"><h2>Các buổi đã điểm danh</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Nội dung</th><th>Giáo viên</th><th>Xe</th><th>Điểm danh</th><th>Giờ / km</th><th>Kết quả</th></tr></thead><tbody>';
  for (const s of d.done as any[]) h += `<tr><td>${esc(dmy(s.date))}<br><small>${esc(s.start + '–' + s.end)}</small></td><td>${esc(s.label)}</td><td>${esc(s.teacher)}</td><td>${esc(s.vehicle)}</td><td>${badge(s.present ? 'green' : 'red', s.present ? 'Có mặt' : 'Vắng')}</td><td>${s.present ? esc(s.hours + ' giờ' + (s.km ? ' · ' + s.km + ' km' : '')) : '—'}</td><td>${esc(s.result)}</td></tr>`;
  if (!d.done.length) h += '<tr><td colspan="7" class="dtlx-qldt-table-empty">Chưa có buổi nào được điểm danh.</td></tr>';
  h += '</tbody></table></div></div><div class="dtlx-qldt-card"><h2>Buổi sắp tới</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Nội dung</th><th>Giáo viên</th><th>Xe</th></tr></thead><tbody>';
  for (const s of d.upcoming as any[]) h += `<tr><td>${esc(dmy(s.date))}<br><small>${esc(s.start + '–' + s.end)}</small></td><td>${esc(s.label)}</td><td>${esc(s.teacher)}</td><td>${esc(s.vehicle)}</td></tr>`;
  if (!d.upcoming.length) h += '<tr><td colspan="4" class="dtlx-qldt-table-empty">Chưa có buổi nào được xếp.</td></tr>';
  return h + '</tbody></table></div></div>' + layoutEnd();
}

export const view: View = {
  async get(c) {
    const id = c.q.get('action') === 'xem' ? parseInt(c.q.get('id') ?? '0', 10) || 0 : 0;
    return id ? detail(c, id) : list(c);
  },
};
