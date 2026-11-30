/** Duyệt lịch lý thuyết (mỗi thứ Hai một lần): chốt học viên học online hay trực tiếp, bấm duyệt thì mới xếp lịch. */
import { dmy, esc, url } from '../html';
import { api, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { COPY_SCRIPT } from './ly-thuyet';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: any) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me.csrf)}">`;
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];

export const view: View = {
  async get(c) {
    if (!isOffice(c.me)) return redirect(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
    const r = await api<any>(c, '/theory/pending');
    if (r.status >= 400) return redirect(url('dashboard', { msg: fail(r), type: 'error' }));
    const d = r.data as { enabled: boolean; multiBranch: boolean; total: number; preview: Record<string, { label: string; first: string; last: string }>; items: any[] };
    const on = d.preview.online, off = d.preview.offline;
    const ask = `Chào anh/chị, trung tâm xin hỏi anh/chị chọn hình thức học lý thuyết (${d.total} buổi, mỗi tuần một buổi):\n1) ${off.label}\n2) ${on.label}\nAnh/chị vui lòng nhắn lại để trung tâm xếp lịch. Cảm ơn!`;
    let h = layoutStart(c, 'duyet-ly-thuyet', 'Duyệt lịch lý thuyết') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Duyệt lịch lý thuyết hằng tuần</h2><p>Mỗi thứ Hai duyệt một lần: chốt từng học viên học <strong>online</strong> hay <strong>trực tiếp</strong>, bấm <strong>Duyệt &amp; xếp lịch</strong> thì hệ thống mới tạo ${d.total} buổi liên tiếp và báo học viên. Nếu duyệt hôm nay, buổi đầu của ${esc(on.label.replace(/ \(.*/, '').toLowerCase())} là ${on.first ? `<strong>${esc(wd(on.first))} ${esc(dmy(on.first))}</strong>` : '—'}, của ${esc(off.label.replace(/ \(.*/, '').toLowerCase())} là ${off.first ? `<strong>${esc(wd(off.first))} ${esc(dmy(off.first))}</strong>` : '—'}.</p>`;
    if (!d.enabled) h += '<p class="description"><strong>Đang tắt xếp lịch lý thuyết tự động</strong> (Cài đặt → Lịch lý thuyết).</p>';
    h += `<div class="dtlx-qldt-field"><label for="th-ask">Tin Zalo hỏi hình thức học (mẫu)</label><textarea id="th-ask" rows="5" readonly>${esc(ask)}</textarea></div><div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-zalo-copy="th-ask">Sao chép tin hỏi</button></div></div>`;
    h += `<form method="post" class="dtlx-qldt-card"><h2>Học viên chờ xếp lịch lý thuyết (${d.items.length})</h2>${csrf(c)}`;
    h += `<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Hạng</th><th>Điện thoại</th><th>Tiếp nhận</th>${d.multiBranch ? "<th>Chi nhánh</th>" : ""}<th>Hình thức học</th></tr></thead><tbody>${
      d.items.map((s) => `<tr><td><input type="hidden" name="name_${s.id}" value="${esc(s.name)}">`
        + `<a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}">${esc(s.name)}</a><br><small>${esc(s.code)}</small></td><td>${esc(s.license)}</td>`
        + `<td>${esc(s.phone || '—')}${s.zalo ? `<br><a target="_blank" rel="noopener" href="${esc(s.zalo)}">Nhắn Zalo</a>` : ''}</td><td>${s.registered ? esc(dmy(s.registered)) : '—'}</td>${d.multiBranch ? `<td>${esc(s.branch || "—")}</td>` : ""}`
        + `<td><select name="mode_${s.id}"><option value="">— Chưa chọn —</option><option value="offline"${s.choice === 'offline' ? ' selected' : ''}>${esc(off.label)}</option><option value="online"${s.choice === 'online' ? ' selected' : ''}>${esc(on.label)}</option></select>${s.choice ? `<br><small>${s.by === 'student' ? 'Học viên tự chọn' : 'Nhân viên ghi nhận'}</small>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="6" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">Không có học viên nào đang chờ xếp lịch lý thuyết.</td></tr>'}</tbody></table></div>`;
    if (d.items.length) h += '<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="do" value="approve" data-dtlx-confirm="Xếp lịch và báo cho tất cả học viên đã có hình thức học?" data-dtlx-confirm-title="Duyệt lịch lý thuyết" data-dtlx-confirm-button="Duyệt &amp; xếp lịch" data-dtlx-confirm-danger="0">Duyệt &amp; xếp lịch cho học viên đã có hình thức học</button><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="do" value="save">Chỉ lưu lựa chọn (chưa xếp lịch)</button></div><p class="description">Học viên đã có hình thức học thì được duyệt luôn khi bấm nút trên; học viên để "Chưa chọn" vẫn nằm lại danh sách chờ. Học viên hạng A1/A hoặc đã bảo lưu/nghỉ không nằm trong danh sách này.</p>';
    return h + '</form>' + COPY_SCRIPT + layoutEnd();
  },

  async post(c, form) {
    if (!isOffice(c.me)) return redirect(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
    const kind = String(form.get('do') ?? '');
    const name = (id: string) => String(form.get('name_' + id) ?? '#' + id);
    if (kind === 'save') {
      let n = 0; const errs: string[] = [];
      for (const [k, v] of form.entries()) {
        const m = /^mode_(\d+)$/.exec(k); if (!m) continue;
        const r = await api<any>(c, `/theory/students/${m[1]}/choose`, { body: { mode: String(v) } });
        if (r.status < 400) n++; else errs.push(`${name(m[1])}: ${fail(r)}`);
      }
      return redirect(url('duyet-ly-thuyet', errs.length ? { msg: `Đã lưu ${n} lựa chọn. Lỗi: ${errs.join('; ')}`, type: 'error' } : { msg: `Đã lưu lựa chọn của ${n} học viên (chưa xếp lịch).` }));
    }
    // Có chọn hình thức học thì duyệt luôn; chưa chọn thì giữ lại chờ.
    const items = [...form.entries()].map(([k, v]) => ({ m: /^mode_(\d+)$/.exec(k), mode: String(v) })).filter((x) => x.m && x.mode).map((x) => ({ studentId: Number(x.m![1]), mode: x.mode }));
    if (!items.length) return redirect(url('duyet-ly-thuyet', { msg: 'Chưa có học viên nào được chọn hình thức học để duyệt.', type: 'error' }));
    const r = await api<any>(c, '/theory/approve', { body: { items } });
    if (r.status >= 400) return redirect(url('duyet-ly-thuyet', { msg: fail(r), type: 'error' }));
    const bad = (r.data.results as any[]).filter((x) => !x.ok).map((x) => `${name(String(x.studentId))}: ${x.message}`);
    return redirect(url('duyet-ly-thuyet', bad.length ? { msg: `Đã xếp lịch cho ${r.data.okCount} học viên. Chưa xếp được: ${bad.join('; ')}`, type: 'error' } : { msg: `Đã duyệt và xếp lịch lý thuyết cho ${r.data.okCount} học viên.` }));
  },
};
