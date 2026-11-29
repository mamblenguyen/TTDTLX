/** Việc hôm nay – một danh sách duy nhất cho người sắp lịch / quản trị: mọi việc đang chờ xử lý, mỗi việc một nút bấm ngay tại chỗ. */
import { esc, url } from '../html';
import { Ctx, api, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';
import { btn, card, empty, grid, hello, list, page, row } from './dash-ui';

const SLUG = 'viec-hom-nay';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy thử lại.';
const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const link = (l: { page: string; args?: Record<string, string | number> }) => url(l.page, l.args);
const COPY_SCRIPT = `<script>(function(){document.querySelectorAll('[data-inbox-copy]').forEach(function(b){b.addEventListener('click',function(){var t=document.getElementById(b.getAttribute('data-inbox-copy'));if(!t)return;t.select();var ok=function(){var o=b.textContent;b.textContent='Đã sao chép';setTimeout(function(){b.textContent=o},1500)};if(navigator.clipboard){navigator.clipboard.writeText(t.value).then(ok,function(){document.execCommand('copy');ok()})}else{document.execCommand('copy');ok()}})})})();</script>`;

function itemRow(c: Ctx, it: any): string {
  let act = '';
  if (it.remindSessionId) act += `<form method="post" class="!m-0">${csrf(c)}<input type="hidden" name="act" value="remind"><input type="hidden" name="id" value="${it.remindSessionId}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary">Nhắc giáo viên</button></form>`;
  if (it.open) act += btn(link(it.open), 'Mở');
  let extra = '';
  if (it.zalo) {
    const tid = `inbox-zalo-${it.zalo.taskId}`;
    extra = `<textarea id="${tid}" rows="3" readonly class="!mt-[6px] !w-full">${esc(it.zalo.text)}</textarea>`;
    act += `<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-inbox-copy="${tid}">Sao chép</button>`;
    act += it.zalo.link ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(it.zalo.link)}" target="_blank" rel="noopener">Mở Zalo</a>` : '';
    act += `<form method="post" class="!m-0">${csrf(c)}<input type="hidden" name="act" value="zalo_done"><input type="hidden" name="id" value="${it.zalo.taskId}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary">Đã báo</button></form>`;
  }
  return row({ title: it.title, meta: [it.meta ?? ''], extra, act: act ? `<div class="!flex !flex-wrap !gap-[6px]">${act}</div>` : '' });
}

export const view: View = {
  async get(c) {
    if (!isOffice(c.me)) return redirect(url('dashboard'));
    const r = await api<any>(c, '/inbox');
    if (r.status !== 200) return layoutStart(c, SLUG, 'Việc hôm nay') + `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${esc(fail(r))}</div>` + layoutEnd();
    const d = r.data, sections: any[] = d.sections;
    const day = `${WEEKDAY[new Date(d.today + 'T12:00:00Z').getUTCDay()]}, ${d.today.split('-').reverse().join('/')}`;
    let b = hello(c.me!.name, `${day} · Việc hôm nay`);
    if (!sections.length) b += card('Không còn việc nào đang chờ', empty('Mọi việc đã được xử lý. Học viên dùng app và Zalo OA nhận thông báo tự động.'), { full: true });
    else {
      b += `<p class="dd-sub !mb-[12px]"><strong>${d.total}</strong> việc đang chờ. Việc gấp nằm trên cùng; mỗi việc có nút bấm ngay tại chỗ.</p>`;
      b += grid(sections.map((s) => card(s.title, (s.items.length ? list((s.items as any[]).map((it) => itemRow(c, it))) : '')
        + (s.count > s.items.length ? `<p class="dd-sub">Và ${s.count - s.items.length} việc khác.</p>` : '')
        + (s.cta ? `<div class="dd-act !mt-[10px] !flex-wrap">${btn(link(s.cta.link), s.cta.label, true)}${s.more ? btn(link(s.more), 'Xem tất cả') : ''}</div>` : (s.more ? `<div class="dd-act !mt-[10px]">${btn(link(s.more), 'Xem tất cả')}</div>` : '')),
      { count: s.count, tone: s.tone === 'info' ? '' : s.tone, sub: s.hint, full: s.key === 'zalo' })));
    }
    return layoutStart(c, SLUG, 'Việc hôm nay') + flash(c) + page(b) + COPY_SCRIPT + layoutEnd();
  },
  async post(c, form) {
    if (!isOffice(c.me)) return redirect(url('dashboard'));
    const act = String(form.get('act') ?? ''), id = parseInt(String(form.get('id') ?? '0'), 10) || 0;
    if (!id || !['remind', 'zalo_done'].includes(act)) return redirect(url(SLUG, { msg: 'Yêu cầu không hợp lệ.', type: 'error' }));
    const r = act === 'remind' ? await api<any>(c, `/inbox/remind-teacher/${id}`, { method: 'POST', body: {} }) : await api<any>(c, `/zalo-tasks/${id}/done`, { method: 'POST', body: {} });
    if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
    return redirect(url(SLUG, { msg: act === 'remind' ? r.data?.message ?? 'Đã nhắc giáo viên.' : 'Đã ghi nhận đã báo khách.' }));
  },
};
