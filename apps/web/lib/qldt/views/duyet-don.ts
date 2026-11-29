/** Duyệt học bù / đổi lịch / bảo lưu (lich-nghiep-vu không kèm session_id) – port của reschedule_inbox + biz_booking_review + booking_preview. */
import { esc, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizForm, bizTable, bizLabel, Options } from './biz';

const SLUG = 'lich-nghiep-vu';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const TL: Record<string, string> = { leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đề nghị đổi lịch học' };
const safe = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');

/** Bản thu gọn của booking_preview: bảng "Kiểm tra trước khi duyệt". */
function previewScript(requests: Record<string, any>, sessions: Record<string, string>): string {
  return `<script>(function(){var action=document.querySelector('form [name="business_action"][value="booking_review"]');var forms=document.querySelectorAll('form:not(.dtlx-qldt-flow-review) [name="business_action"][value="booking_review"]');var f=null;forms.forEach(function(a){if(a.closest('form').querySelector('[name=request_id]')&&a.closest('form').querySelector('[name=session_id]'))f=a.closest('form');});if(!f)return;var form=f,requests=${safe(requests)},sessions=${safe(sessions)},panel=document.createElement('div');panel.className='dtlx-qldt-card';panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');form.prepend(panel);
function value(n){var el=form.querySelector('[name="'+n+'"]');return el?el.value:'';}
function update(){panel.replaceChildren();var h=document.createElement('h3');h.textContent='Kiểm tra trước khi duyệt';panel.appendChild(h);var r=requests[value('request_id')];if(!r){var p=document.createElement('p');p.textContent='Chọn yêu cầu để xem học viên, buổi gốc và lịch đề nghị.';panel.appendChild(p);return;}
var lines=['Học viên: '+r.student+' · '+r.type,'Học viên đề nghị: '+r.requested,'Lý do: '+r.reason];
if(value('session_id'))lines.push('Buổi được xếp: '+(sessions[value('session_id')]||'Cần chọn buổi còn hiệu lực.'));
else if(['booking','makeup','reschedule'].indexOf(r.kind||'')>=0||value('session_date'))lines.push('Tạo buổi mới: '+value('session_date')+' '+value('time_from')+'–'+value('time_to'));
else lines.push('Nếu để trống buổi có sẵn: ngày, giờ và loại buổi lấy theo đề nghị; bạn chọn giáo viên và xe nếu cần.');
if(!value('session_id'))['teacher_id','vehicle_id'].forEach(function(name){var el=form.querySelector('[name="'+name+'"]');if(el&&el.value)lines.push((name==='teacher_id'?'Giáo viên: ':'Xe: ')+el.options[el.selectedIndex].text);});
lines.forEach(function(t){var p=document.createElement('p');p.textContent=t;panel.appendChild(p);});}
form.addEventListener('change',update);form.addEventListener('input',update);update();})();</script>`;
}

export async function inbox(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/requests-inbox');
  if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, csrf = c.me!.csrf;
  let h = layoutStart(c, SLUG, 'Duyệt học bù / đổi lịch / bảo lưu') + flash(c);
  if ((d.exchanges as any[]).length) {
    h += '<div class="dtlx-qldt-card"><h2>Đổi buổi cùng bài học</h2><p>Giáo viên buổi gốc duyệt trước, giáo viên buổi nhận duyệt sau. Chỉ khi hoàn tất mới chuyển danh sách điểm danh. Quản trị viên duyệt một lần để hoàn tất.</p>';
    for (const x of d.exchanges as any[]) {
      h += `<section class="dtlx-qldt-card"><h3>Yêu cầu #${x.id} · ${esc(x.student)}</h3><p><strong>Buổi gốc:</strong> ${esc(x.source)}</p><p><strong>Buổi nhận:</strong> ${esc(x.target)}</p><p><strong>Lý do:</strong> ${esc(x.reason)}</p><p role="status">${esc(x.status)}</p>`;
      for (const a of x.approvals as string[]) h += `<p>${esc(a)}</p>`;
      if (x.canReview) h += `<form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="booking_review"><input type="hidden" name="request_id" value="${x.id}"><input type="hidden" name="approval_stage" value="${esc(x.stage)}"><div class="dtlx-qldt-field"><label>Ý kiến (bắt buộc khi từ chối)</label><textarea name="admin_note" rows="3"></textarea></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="decision" value="approve">${d.admin ? 'Duyệt và hoàn tất đổi buổi' : x.stage === 'source' ? 'Duyệt chuyển sang giáo viên buổi nhận' : 'Duyệt nhận học viên'}</button><button class="dtlx-qldt-btn dtlx-qldt-btn-danger inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" name="decision" value="reject">Từ chối</button></div></form>`;
      else if (x.rejected) h += `<p>${esc(x.rejected)}</p>`;
      h += '</section>';
    }
    h += '</div>';
  }
  if (d.admin) {
    h += bizTable(['Mã', 'Học viên', 'Loại', 'Ngày', 'Trạng thái', 'Buổi đã xếp', 'Lý do', 'Khung giờ yêu cầu'], d.manual);
    const pending: Options = [['', '— Chọn —'], ...(d.manual as any[]).filter((x) => x[4] === 'pending').map((x): [string, string] => [String(x[0]), ['#' + x[0], x[1], TL[x[2]] ?? x[2], x[3], bizLabel(x[4])].filter((p) => p !== '').join(' · ')])];
    const ses: Options = [['', '— Chọn —'], ...(d.sessions as any[]).map((s): [string, string] => [String(s.id), s.label])];
    const people = (rows: any[], ph: string): Options => [['', ph], ...rows.map((x): [string, string] => [String(x.id), x.name])];
    h += bizForm(csrf, d.token, 'Duyệt đăng ký / học bù / đổi lịch', 'booking_review', {
      request_id: { label: 'Mã yêu cầu', type: 'select', required: true, options: pending }, decision: { label: 'Quyết định', type: 'select', required: true, options: [['approve', 'Duyệt'], ['reject', 'Từ chối']] },
      session_id: { label: 'Buổi có sẵn (để trống để tạo buổi)', type: 'select', options: ses }, session_date: { label: 'Ngày buổi mới', type: 'date' }, time_from: { label: 'Giờ bắt đầu', type: 'time' }, time_to: { label: 'Giờ kết thúc', type: 'time' },
      session_type: { label: 'Loại buổi', type: 'select', options: (d.types as string[]).map((t): [string, string] => [t, t]) }, teacher_id: { label: 'Giáo viên (khi tạo buổi mới)', type: 'select', options: people(d.teachers, '— Chọn —') }, vehicle_id: { label: 'Xe tập lái', type: 'select', options: people(d.vehicles, '— Chọn —') },
      location: { label: 'Sân tập', type: 'text' }, admin_note: { label: 'Phản hồi', type: 'textarea', required: true },
    }, 'Duyệt đăng ký/học bù sẽ liên kết buổi có sẵn hoặc tạo lịch chính thức sau khi kiểm tra trùng. Xin nghỉ không tự cộng giờ; bảo lưu cập nhật trạng thái.');
    const sess: Record<string, string> = Object.fromEntries((d.sessions as any[]).map((s) => [s.id, s.label]));
    h += previewScript(d.preview, sess);
  }
  h += `<div class="dtlx-qldt-card dtlx-qldt-note"><strong>Điểm danh:</strong> mở tab <a href="${esc(url('lich-hoc', { bang: 1 }))}">Điểm danh</a> rồi bấm nút Điểm danh ở buổi học cần ghi nhận.</div>`;
  return h + layoutEnd();
}

export async function inboxPost(c: Ctx, form: FormData): Promise<Response> {
  const act = String(form.get('business_action') ?? '');
  if (act !== 'booking_review') return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
  const body: Record<string, string> = {}; for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action'].includes(k)) body[k] = v;
  const r = await api<any>(c, '/requests-review', { body });
  return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
}
