/** Đăng ký lịch học (staff): lịch tuần các đề nghị đặt/đổi giờ của học viên + hộp thoại duyệt – port của sb_render_staff_page. */
import { esc, url } from '../html';
import { assetUrl } from '../assets';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'dang-ky-lich';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const weekStart = (d: string) => addDay(d, -((new Date(Date.parse(d + 'T12:00:00Z')).getUTCDay() + 6) % 7));
const mins = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t ?? ''); return m ? +m[1] * 60 + +m[2] : -1; };
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`, dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const STAGES: Record<string, string> = { scheduler: 'người sắp lịch', teacher_source: 'giáo viên phụ trách', teacher_target: 'giáo viên nhận lịch mới', manager: 'quản lý' };
const SCRIPT = `<script>(function(){function dlg(id){return id?document.getElementById(id):null;}function open(id){var d=dlg(id);if(!d||d.tagName!=='DIALOG'||d.open)return;if(d.showModal)d.showModal();else d.setAttribute('open','');}function close(d){if(d.close)d.close();else d.removeAttribute('open');}document.addEventListener('click',function(e){var b=e.target.closest?e.target.closest('[data-sbc-open]'):null;if(b){open(b.getAttribute('data-sbc-open'));return;}var x=e.target.closest?e.target.closest('[data-sbc-close]'):null;if(x){close(x.closest('dialog'));return;}if(e.target.tagName==='DIALOG'&&e.target.classList.contains('dtlx-sbc-dialog'))close(e.target);});function fromHash(){var h=(location.hash||'').replace('#','');if(/^dk-\\d+$/.test(h))open(h);}window.addEventListener('hashchange',fromHash);fromHash();})();</script>`;

/** sb_lanes: xếp các khối trùng giờ thành nhiều làn. */
function lanes(blocks: any[]) {
  blocks.sort((x, y) => x.a - y.a || x.b - y.b);
  let ends: number[] = [], g = -1, gend = -1; const groups: number[] = [];
  for (const b of blocks) {
    if (b.a >= gend) { g++; ends = []; groups[g] = 1; }
    let lane = 0; while (ends[lane] !== undefined && ends[lane] > b.a) lane++;
    ends[lane] = b.b; gend = Math.max(gend, b.b); b.lane = lane; b.g = g; groups[g] = Math.max(groups[g], lane + 1);
  }
  for (const b of blocks) b.cols = groups[b.g];
  return blocks;
}
const blockClass = (e: any) => (e.status === 'approved' ? 'is-approved' : ['rejected', 'infeasible'].includes(e.status) ? 'is-rejected' : e.stage === 'manager' ? 'is-manager' : 'is-teacher') + (e.kind === 'move' ? ' is-move' : '') + (e.canReview ? ' is-actionable' : '');
const slotLabel = (e: any) => `${dmy(e.to.ngay)} · ${e.to.gio_bat_dau}–${e.to.gio_ket_thuc} · GV ${e.toTeacher} · Xe ${e.toVehicle}`;

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const dayLabel = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? `${WEEKDAY[new Date(d + 'T12:00:00Z').getUTCDay()]}, ${dmy(d)}` : String(d ?? ''));
/** Thời điểm ISO (UTC) → "dd/mm/yyyy HH:mm" giờ Việt Nam. */
const vnTime = (iso: unknown) => { const t = Date.parse(String(iso ?? '')); if (!Number.isFinite(t)) return String(iso ?? ''); const x = new Date(t + 7 * 3600e3).toISOString(); return `${dmy(x.slice(0, 10))} ${x.slice(11, 16)}`; };
const info = (label: string, value: string) => `<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid #eef1f6"><span class="![flex:0_0_150px] !text-[#667]">${label}</span><strong class="![flex:1] ![min-width:0]">${value}</strong></div>`;
const STAGE_HELP: Record<string, string> = { scheduler: 'Đang chờ người sắp lịch duyệt.', teacher: 'Đang chờ giáo viên duyệt.', teacher_source: 'Đang chờ giáo viên đang dạy buổi này duyệt.', teacher_target: 'Đang chờ giáo viên nhận lịch mới duyệt.', manager: 'Đang chờ quản lý duyệt (bước cuối).' };

function detail(c: Ctx, e: any, admin: boolean, embed?: { action: string; back: string }): string {
  const isMove = e.kind === 'move';
  let h = `<h3 class="![margin:0_0_2px]">${isMove ? 'Đề nghị đổi giờ học thực hành' : 'Đề nghị đăng ký giờ học'}</h3><p class="![margin:0_0_8px] !text-[#667]">Học viên: <strong>${esc(e.studentName)}</strong> · Mã đề nghị #${e.id}</p>`;
  let approve: string;
  if (isMove) {
    const f = e.from ?? {}, t = e.to ?? {};
    const mark = (text: string, changed: boolean) => (changed ? `<mark class="![background:#ffe58a] ![padding:0_4px] ![border-radius:4px]">${esc(text)}</mark>` : esc(text));
    const dChanged = (f.ngay ?? '') !== t.ngay, tChanged = (f.gio_bat_dau ?? '') !== t.gio_bat_dau || (f.gio_ket_thuc ?? '') !== t.gio_ket_thuc;
    h += `<div style="display:grid;grid-template-columns:1fr;gap:6px;margin:6px 0 4px"><div class="![background:#fdecec] ![border-left:4px_solid_#d64545] ![border-radius:8px] ![padding:8px_12px]"><small class="!text-[#a33]">LỊCH HIỆN TẠI (sẽ được thay thế)</small><div class="!font-bold">${e.from ? `${esc(dayLabel(f.ngay ?? ''))} · ${esc(f.gio_bat_dau ?? '')}–${esc(f.gio_ket_thuc ?? '')}` : '—'}</div></div>`
      + `<div class="!text-center !text-[#667] ![line-height:1]">▼</div><div class="![background:#e8f7ee] ![border-left:4px_solid_#1d9d57] ![border-radius:8px] ![padding:8px_12px]"><small class="!text-[#17703f]">HỌC VIÊN MUỐN ĐỔI SANG</small><div class="!font-bold">${mark(dayLabel(t.ngay), dChanged)} · ${mark(`${t.gio_bat_dau}–${t.gio_ket_thuc}`, tChanged)}</div><div class="!font-normal">Giáo viên: <strong>${esc(e.toTeacher)}</strong> · Xe: <strong>${esc(e.toVehicle)}</strong></div></div></div>` + info('Lý do của học viên', esc(e.reason || '—'));
    approve = ['manager', 'scheduler'].includes(e.stage) ? 'Đồng ý — đổi lịch cho học viên' : 'Đồng ý — chuyển bước duyệt tiếp theo';
  } else {
    h += info('Nội dung học', esc(e.content || '—')) + info('Khung giờ học viên chọn', `${esc(dayLabel(e.to.ngay))} · ${esc(e.to.gio_bat_dau)}–${esc(e.to.gio_ket_thuc)}<br><span class="!font-normal">Giáo viên: ${esc(e.toTeacher)} · Xe: ${esc(e.toVehicle)}</span>`) + info('Ghi chú của học viên', esc(e.reason || '—'));
    approve = ['manager', 'scheduler'].includes(e.stage) ? 'Đồng ý — tạo buổi học' : admin ? 'Đồng ý thay giáo viên — chuyển quản lý' : 'Đồng ý — chuyển quản lý duyệt';
  }
  h += e.canReview ? `<div class="![margin:10px_0_4px] ![background:#fff4cc] ![border:1px_solid_#e0a100] ![border-radius:8px] ![padding:8px_12px] !font-bold" role="alert">👉 Đến lượt bạn duyệt đề nghị này</div>` : '';
  h += `<div class="![margin:10px_0_4px]" role="status"><span class="dtlx-qldt-badge dtlx-qldt-badge-${e.status === 'approved' ? 'green' : ['rejected', 'infeasible'].includes(e.status) ? 'red' : 'blue'}">${esc(e.statusLabel)}</span></div><p class="![margin:0_0_8px] !text-[#667] !text-[13px]">${esc(STAGE_HELP[e.stage] ?? '')}${isMove ? ' Lịch cũ của học viên được giữ nguyên cho tới khi duyệt xong.' : ''}${e.infeasible?.length ? ' <strong class="!text-[#b32d2e]">Không thực hiện được: ' + esc((e.infeasible as string[]).join(' ')) + '</strong>' : ''}</p>`;
  if ((e.history as any[])?.length) h += `<h4 class="![margin:10px_0_4px] !text-[13px]">Quá trình xử lý</h4><ul class="dtlx-qldt-flow-history ![margin:0_0_8px] ![padding-left:18px]">${(e.history as any[]).map((x) => `<li><span class="!text-[#667]">${esc(vnTime(x.at))}</span> — ${esc(Object.entries(STAGES).reduce((t, [k, v]) => t.split(k).join(v), String(x.event)))}${x.note ? ' (' + esc(x.note) + ')' : ''}</li>`).join('')}</ul>`;
  if (e.canReview) h += `<form method="post"${embed ? ` action="${esc(embed.action)}"` : ''} class="dtlx-qldt-form dtlx-qldt-flow-review"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">${embed ? `<input type="hidden" name="back" value="${esc(embed.back)}">` : ''}<input type="hidden" name="business_action" value="booking_review"><input type="hidden" name="request_id" value="${e.id}"><input type="hidden" name="approval_stage" value="${esc(e.stage)}"><div class="dtlx-qldt-field"><label>Ý kiến của bạn <small>(bắt buộc nếu từ chối, để học viên biết lý do)</small></label><textarea name="admin_note" rows="3"></textarea></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="decision" value="approve">${esc(approve)}</button><button class="dtlx-qldt-btn dtlx-qldt-btn-danger inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="decision" value="reject">Từ chối đề nghị</button></div></form>`;
  return h;
}

export const view: View = {
  async get(c) {
    const admin = c.me!.role === 'admin', today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const wq = c.q.get('tuan') ?? '', teacher = admin ? parseInt(c.q.get('giao_vien') ?? '0', 10) || 0 : 0;
    const waitRes = await api<any[]>(c, '/booking/waiting');
    if (waitRes.status >= 400) return redirect(url('dashboard', { msg: (waitRes.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    const waiting = waitRes.data;
    let week: string;
    if (/^\d{4}-\d{2}-\d{2}$/.test(wq)) week = weekStart(wq);
    else { const next = waiting.find((e) => e.to.ngay >= today)?.to.ngay ?? ''; week = weekStart(next || (waiting[0]?.to.ngay ?? today)); }
    const days = Array.from({ length: 7 }, (_, i) => addDay(week, i));
    const er = await api<any[]>(c, '/booking/staff', { query: { from: days[0], to: days[6], teacherId: teacher ? String(teacher) : undefined } });
    const entries: any[] = Array.isArray(er.data) ? er.data : [];
    const link = (w: string) => esc(url(SLUG, { tuan: w, ...(teacher ? { giao_vien: teacher } : {}) }));
    let h = layoutStart(c, SLUG, 'Đăng ký lịch học', ) + flash(c);
    if (waiting.length) {
      const kind = c.q.get('loai') === 'book' || c.q.get('loai') === 'move' ? c.q.get('loai')! : '', all = [...waiting].sort((x, y) => x.id - y.id), shown = kind ? all.filter((e) => e.kind === kind) : all;
      const nBook = all.filter((e) => e.kind === 'book').length, nMove = all.length - nBook, chip = (k: string, label: string, n: number) => `<a class="dtlx-qchip${kind === k ? ' on' : ''}" href="${esc(url(SLUG, { ...(k ? { loai: k } : {}), ...(wq ? { tuan: wq } : {}), ...(teacher ? { giao_vien: teacher } : {}) }))}">${label} <b>${n}</b></a>`;
      const inWeek = new Set(entries.map((e) => e.id)), wd = (d: string) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(d + 'T12:00:00Z').getUTCDay()];
      h += `<link rel="stylesheet" href="${assetUrl('/legacy/inline/dang-ky-lich.css')}">`;
      h += `<div class="dtlx-qldt-card" id="hang-cho"><h2>Hàng chờ duyệt (${all.length}) <span class="dtlx-qldt-badge dtlx-qldt-badge-red">cũ nhất ở trên</span></h2><div class="dtlx-qchips">${chip('', 'Tất cả', all.length)}${chip('book', 'Đăng ký mới', nBook)}${chip('move', 'Đổi lịch', nMove)}</div>`;
      h += `<form method="post" id="dtlx-bulk" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="business_action" value="bulk_review"><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table" data-no-page><thead><tr><th><input type="checkbox" id="dtlx-bulk-all" aria-label="Chọn tất cả"></th><th>Mã</th><th>Học viên</th><th>Loại</th><th>Khung giờ</th><th>Lý do</th><th>Xem</th></tr></thead><tbody>`;
      for (const e of shown) h += `<tr><td><input type="checkbox" name="ids" value="${e.id}" aria-label="Chọn #${e.id}"></td><td>#${e.id}</td><td>${esc(e.studentName)}</td><td>${e.kind === 'move' ? 'Đổi lịch' : 'Đăng ký'}</td><td>${esc(wd(e.to.ngay) + ' ' + dmy(e.to.ngay))} · ${esc(e.to.gio_bat_dau)}–${esc(e.to.gio_ket_thuc)}</td><td>${esc(String(e.reason ?? '').slice(0, 80))}</td><td>${inWeek.has(e.id) ? `<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-sbc-open="dk-${e.id}">Xem &amp; duyệt</button>` : `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link(weekStart(e.to.ngay))}">Mở tuần</a>`}</td></tr>`;
      if (!shown.length) h += '<tr><td colspan="7" class="dtlx-qldt-table-empty">Không có đề nghị nào ở nhóm này.</td></tr>';
      h += `</tbody></table></div><div class="dtlx-qbulk"><span id="dtlx-bulk-n" role="status">Chưa chọn đề nghị nào</span><input name="admin_note" placeholder="Ý kiến (bắt buộc khi từ chối)" maxlength="300" aria-label="Ý kiến"><button type="submit" name="decision" value="approve" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" disabled>✔ Duyệt đã chọn</button><button type="submit" name="decision" value="reject" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" disabled>✖ Từ chối đã chọn</button></div></form>`;
      h += `<script>(function(){var f=document.getElementById('dtlx-bulk');if(!f)return;var all=document.getElementById('dtlx-bulk-all'),n=document.getElementById('dtlx-bulk-n'),boxes=function(){return f.querySelectorAll('input[name=ids]');},btns=f.querySelectorAll('.dtlx-qbulk button');function upd(){var k=0;boxes().forEach(function(b){if(b.checked)k++;});n.textContent=k?('Đã chọn '+k+' đề nghị'):'Chưa chọn đề nghị nào';btns.forEach(function(b){b.disabled=!k;});}all.addEventListener('change',function(){boxes().forEach(function(b){b.checked=all.checked;});upd();});f.addEventListener('change',upd);f.addEventListener('submit',function(e){var d=e.submitter&&e.submitter.value,k=f.querySelectorAll('input[name=ids]:checked').length;if(f.dataset.dtlxOk==='1'){f.dataset.dtlxOk='';return;}e.preventDefault();if(d==='reject'&&!f.elements.admin_note.value.trim()){window.dtlxDialog.alert('Hãy ghi ý kiến khi từ chối.');return;}window.dtlxDialog.confirm((d==='approve'?'Duyệt ':'Từ chối ')+k+' đề nghị đã chọn?',{title:d==='approve'?'Duyệt đề nghị':'Từ chối đề nghị',confirmText:d==='approve'?'Duyệt':'Từ chối',danger:d!=='approve'}).then(function(ok){if(!ok)return;f.dataset.dtlxOk='1';f.requestSubmit(e.submitter||undefined);});});upd();})();</script></div>`;
    }
    h += '<div class="dtlx-qldt-card"><h2>Đăng ký và đổi lịch học của học viên</h2><p>Lịch tuần chỉ hiện các khung giờ học viên đăng ký hoặc đề nghị đổi. Bấm vào một khung để xem chi tiết và duyệt. Giáo viên duyệt trước, quản lý duyệt cuối.</p>';
    if (waiting.length) h += `<div class="dtlx-sbc-waiting" role="status"><strong>${waiting.length} đề nghị đang chờ bạn duyệt:</strong><ul>${waiting.slice(0, 8).map((e) => `<li><a href="${link(weekStart(e.to.ngay))}#dk-${e.id}">${esc(`${dm(e.to.ngay)} ${e.to.gio_bat_dau}–${e.to.gio_ket_thuc} · ${e.studentName} · ${e.kind === 'move' ? 'đổi lịch' : e.content}`)}</a></li>`).join('')}</ul></div>`;
    h += `<div class="flex flex-wrap gap-[8px] items-center [margin:10px_0]"><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link(addDay(week, -7))}" aria-label="Tuần trước">‹</a><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link(weekStart(today))}">Tuần này</a><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link(addDay(week, 7))}" aria-label="Tuần sau">›</a><strong>${esc(dmy(week) + ' – ' + dmy(days[6]))}</strong>`;
    if (admin) {
      const cfg = await api<any>(c, '/calendar/config');
      h += `<form method="get" class="dtlx-sbc-filter" action="${esc(url(SLUG))}"><input type="hidden" name="tuan" value="${esc(week)}"><label>Giáo viên <select name="giao_vien" onchange="this.form.submit()"><option value="0">Tất cả</option>${((cfg.data?.teachers ?? []) as any[]).map((t) => `<option value="${t.id}"${teacher === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><noscript><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" type="submit">Lọc</button></noscript></form>`;
    }
    h += '</div><ul class="dtlx-sbc-legend"><li class="is-teacher">Chờ giáo viên</li><li class="is-manager">Chờ quản lý</li><li class="is-approved">Đã duyệt</li><li class="is-rejected">Từ chối / không thực hiện</li><li class="is-move-key">⇄ Đề nghị đổi lịch</li></ul>';
    const px = 46, by: Record<string, any[]> = Object.fromEntries(days.map((d) => [d, []]));
    for (const e of entries) {
      const a = mins(e.to.gio_bat_dau), b = mins(e.to.gio_ket_thuc); if (a < 0 || b <= a || !by[e.to.ngay]) continue;
      by[e.to.ngay].push({ a, b, class: blockClass(e), id: e.id, text: (e.kind === 'move' ? '⇄ ' : '') + e.studentName, sub: (e.kind === 'move' ? 'Đổi lịch · ' : (e.content ?? '') + ' · ') + 'GV ' + e.toTeacher, time: `${e.to.gio_bat_dau}–${e.to.gio_ket_thuc}`, status: e.statusLabel });
    }
    let lo = 360, hi = 1260; for (const l of Object.values(by)) for (const b of l) { lo = Math.min(lo, Math.floor(b.a / 60) * 60); hi = Math.max(hi, Math.ceil(b.b / 60) * 60); }
    const names = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    h += `<div class="dtlx-sbc" role="group" aria-label="Lịch đăng ký và đổi lịch học tuần"><div class="dtlx-sbc-head"><div class="dtlx-sbc-corner"></div>${days.map((d, i) => `<div class="dtlx-sbc-dayhead${d === today ? ' is-today' : ''}"><strong>${names[i]}</strong> ${esc(dm(d))}</div>`).join('')}</div><div class="dtlx-sbc-body" style="height:${Math.round((hi - lo) / 60 * px)}px"><div class="dtlx-sbc-hours">${Array.from({ length: Math.ceil((hi - lo) / 60) }, (_, i) => `<div style="height:${px}px">${esc(clock(lo + i * 60))}</div>`).join('')}</div>`;
    for (const d of days) {
      h += `<div class="dtlx-sbc-col${d === today ? ' is-today' : ''}" style="background-size:100% ${px}px">`;
      for (const b of lanes(by[d])) h += `<button type="button" class="dtlx-sbc-block ${esc(b.class)}" data-sbc-open="dk-${b.id}" style="${esc(`top:${Math.round((b.a - lo) / 60 * px * 10) / 10}px;height:${Math.max(28, Math.round(((b.b - b.a) / 60 * px - 2) * 10) / 10)}px;left:${Math.round(b.lane * 10000 / b.cols) / 100}%;width:${Math.round(10000 / b.cols) / 100}%`)}" title="${esc(`${b.time} · ${b.text} · ${b.status}`)}"><span class="dtlx-sbc-time">${esc(b.time)}</span> <strong>${esc(b.text)}</strong><small>${esc(b.sub)}</small></button>`;
      h += '</div>';
    }
    h += '</div></div>';
    // Điện thoại: lịch tuần dạng lưới rất rộng → thay bằng danh sách theo ngày (không phải cuộn ngang)
    h += '<div class="hidden max-[768px]:block" aria-label="Danh sách đăng ký và đổi lịch trong tuần">' + days.map((d, i) => { const rows = [...by[d]].sort((x, y) => x.a - y.a); return `<section class="dtlx-sbc-day${d === today ? ' is-today' : ''}"><h3>${names[i]} · ${esc(dmy(d))}</h3>${rows.length ? rows.map((b) => `<button type="button" class="dtlx-sbc-item ${esc(b.class)}" data-sbc-open="dk-${b.id}"><span class="dtlx-sbc-time">${esc(b.time)}</span><strong>${esc(b.text)}</strong><small>${esc(b.sub)}</small><em>${esc(b.status)}</em></button>`).join('') : '<p class="max-[768px]:[margin:4px_0] max-[768px]:text-[#8a93a5] max-[768px]:text-[13px]">Không có đăng ký hoặc đề nghị</p>'}</section>`; }).join('') + '</div>';
    for (const e of entries) h += `<dialog class="dtlx-sb-dialog dtlx-sbc-dialog" id="dk-${e.id}" aria-label="Chi tiết yêu cầu #${e.id}"><div class="dtlx-sb-dialog-head"><h2>${e.kind === 'move' ? 'Đề nghị đổi lịch' : 'Đăng ký lịch học'}</h2><button type="button" class="dtlx-sb-close" data-sbc-close aria-label="Đóng">×</button></div><div class="dtlx-sb-dialog-body">${detail(c, e, admin)}</div></dialog>`;
    if (!entries.length) h += `<p class="[margin:10px_0_0] text-[#475569]">Tuần này chưa có đăng ký hoặc đề nghị đổi lịch nào${waiting.length ? '. Xem danh sách đang chờ ở phía trên.' : '.'}</p>`;
    return h + '</div>' + SCRIPT + layoutEnd();
  },

  async post(c, form) {
    const f = (k: string) => String(form.get(k) ?? ''), id = Number(f('request_id')) || 0;
    if (f('business_action') === 'bulk_review') {
      const ids = [...new Set(form.getAll('ids').map((x) => Number(x)).filter((n) => n > 0))].slice(0, 100), approve = f('decision') === 'approve';
      if (!ids.length) return redirect(url(SLUG, { msg: 'Chưa chọn đề nghị nào.', type: 'error' }));
      if (!approve && !f('admin_note').trim()) return redirect(url(SLUG, { msg: 'Cần ghi ý kiến khi từ chối.', type: 'error' }));
      const waiting = ((await api<any[]>(c, '/booking/waiting')).data ?? []) as any[], stage = new Map(waiting.map((e) => [e.id, e.stage]));
      let ok = 0; const fails: string[] = [];
      for (const i of ids) {
        if (!stage.has(i)) { fails.push(`#${i}: không còn chờ bạn duyệt`); continue; }
        const r = await api<any>(c, `/booking/${i}/review`, { body: { approve, stage: stage.get(i), note: f('admin_note') } });
        if (r.status < 400) ok++; else fails.push(`#${i}: ${String(r.data?.message || 'lỗi').slice(0, 90)}`);
      }
      const msg = `${approve ? 'Đã duyệt' : 'Đã từ chối'} ${ok}/${ids.length} đề nghị.` + (fails.length ? ' Chưa xử lý được: ' + fails.slice(0, 3).join('; ') + (fails.length > 3 ? ` (+${fails.length - 3})` : '') : '');
      return redirect(url(SLUG, { msg, type: fails.length ? 'error' : 'success' }));
    }
    if (f('business_action') !== 'booking_review') return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
    const r = await api<any>(c, `/booking/${id}/review`, { body: { approve: f('decision') === 'approve', stage: f('approval_stage'), note: f('admin_note') } });
    const back = f('back'), qs = r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' };
    // Duyệt từ hộp thoại nhúng ở trang khác (Tổng quan, Lịch): quay lại đúng trang đó kèm thông báo
    if (back.startsWith('/admin') && !back.startsWith('//')) { const u = new URL(back, 'http://x'); u.searchParams.set('msg', qs.msg); u.searchParams.set('type', qs.type); return redirect(u.pathname + u.search); }
    return redirect(url(SLUG, qs));
  },
};

/** Hộp thoại duyệt đề nghị đặt/đổi giờ để nhúng vào trang khác (lịch ở Tổng quan): bấm khối "chờ bạn duyệt" thì mở ngay, không chuyển trang. */
export function reviewDialogs(c: Ctx, entries: any[], back: string): string {
  if (!entries.length) return '';
  const admin = c.me!.role === 'admin', embed = { action: url(SLUG), back };
  return entries.map((e) => `<dialog class="dtlx-sb-dialog dtlx-sbc-dialog" id="dk-${e.id}" aria-label="Chi tiết yêu cầu #${e.id}"><div class="dtlx-sb-dialog-head"><h2>${e.kind === 'move' ? 'Đề nghị đổi lịch' : 'Đăng ký lịch học'}</h2><button type="button" class="dtlx-sb-close" data-sbc-close aria-label="Đóng">×</button></div><div class="dtlx-sb-dialog-body">${detail(c, e, admin, embed)}</div></dialog>`).join('')
    + `<script>(function(){function close(d){if(d.close)d.close();else d.removeAttribute('open');}document.addEventListener('click',function(e){var x=e.target.closest?e.target.closest('[data-sbc-close]'):null;if(x){close(x.closest('dialog'));return;}if(e.target.tagName==='DIALOG'&&e.target.classList.contains('dtlx-sbc-dialog'))close(e.target);});})();</script>`;
}
