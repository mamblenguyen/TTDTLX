'use client';

import { useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { linkContactAction, zaloTaskAction } from '@/app/admin/(shell)/bao-zalo/actions';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { askConfirm } from '@/components/ui/dialog';
import { useRouter } from 'next/navigation';
import { deHieu } from '@/lib/chu-de';

export interface TinItem { nhom: string; nhan: string; muc_dich: string; tieu_de: string; noi_dung: string; luc: string; da_qua?: boolean; ly_do?: string; bao_tay?: boolean }
export interface ZaloItem { id: number; name: string; code?: string; overdue: boolean; soon?: boolean; reasonLabel: string; phone?: string; owner?: string; studentStatus?: string; count: number; at: string; nextIn: number | null; text: string; status: string; link?: string; doneAt?: string; note?: string; tin?: TinItem[]; tuDong?: { state: 'can_gui_tay' | 'cho_n8n' | 'het_han'; label: string; note: string; nhan?: string } | null; giaZbs?: number | null; lanGuiCuoi?: string; soTinGui?: number }
function Go({ children, variant }: { children: string; variant?: 'primary' | 'secondary' }) { const { pending } = useFormStatus(); return <Button type="submit" size="sm" variant={variant} disabled={pending}>{children}</Button>; }

/**
 * Một mục cần báo qua Zalo: tình trạng gửi tự động (n8n sẽ gửi hay cần gửi tay), từng tin gửi để làm gì, nội dung soạn sẵn,
 * nút Gửi ngay (OA, 1 chạm) và Gửi ZBS (tốn phí, có hộp xác nhận kèm giá), cùng các cách cũ: sao chép, mở Zalo, đánh dấu đã báo, bỏ qua.
 */
export function ZaloTask({ t, guiNhanh }: { t: ZaloItem; guiNhanh?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null), [copied, setCopied] = useState(false), router = useRouter();
  const [sending, setSending] = useState<'' | 'oa' | 'zbs'>(''), [kq, setKq] = useState<{ ok: boolean; text: string } | null>(null);
  const copy = async () => { const el = ref.current; if (!el) return; el.select(); try { await navigator.clipboard.writeText(el.value); } catch { document.execCommand('copy'); } setCopied(true); setTimeout(() => setCopied(false), 1500); };
  async function post(kenh: 'oa' | 'zbs') {
    const r = await fetch(`/api/zalo-tasks/${t.id}/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kenh, xac_nhan_phi: kenh === 'zbs' }) }), j = await r.json().catch(() => ({}));
    return { ok: r.ok && !!j.ok, text: String(j.message || j.loi || (r.ok ? 'Đã gửi.' : 'Chưa gửi được.')), loi: String(j.loi || j.message || '') };
  }
  /** Một nút: gửi OA miễn phí trước; OA không gửi được mà loại tin có mẫu ZBS thì hỏi lại (kèm giá) rồi mới gửi ZBS. */
  async function send() {
    setSending('oa'); setKq(null);
    let res = await post('oa');
    if (!res.ok && t.giaZbs && t.phone) {
      setSending('');
      if (await askConfirm(`Zalo trung tâm chưa gửi được cho ${t.name}: ${deHieu(res.loi) || 'không rõ lý do'}.\nGửi tin trả phí theo số ${t.phone}? Mỗi tin TỐN PHÍ khoảng ${t.giaZbs} đồng.`)) { setSending('zbs'); res = await post('zbs'); }
    }
    setSending(''); setKq({ ok: res.ok, text: res.text });
    if (res.ok) setTimeout(() => router.refresh(), 1200); else router.refresh();
  }
  const tay = t.tuDong?.state === 'can_gui_tay', hetHan = t.tuDong?.state === 'het_han';
  return (
    <section id={`zalo-${t.id}`} className={`mb-4 rounded-xl border bg-white p-4 text-sm ${t.status === 'pending' && tay ? 'border-amber-300' : 'border-slate-200'}`}>
      <h3 className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-bold text-slate-800">{t.name}{t.code ? <small className="font-normal text-slate-500">{t.code}</small> : null}{t.overdue ? <Tag tone="bad">Quá hạn báo</Tag> : null}{t.soon ? <Tag tone="warn">Sắp đến giờ học</Tag> : null}{t.status === 'pending' && t.tuDong?.nhan ? <Tag tone="warn">{deHieu(t.tuDong.nhan)}</Tag> : null}</h3>
      <p className="my-2 text-slate-600"><Tag tone="info">{t.reasonLabel}</Tag> · {t.phone || 'chưa có số điện thoại'}{t.owner ? ` · phụ trách: ${t.owner}` : ''} · {t.count} tin · từ {t.at}{t.nextIn !== null && t.nextIn <= 180 ? <strong> · học {t.nextIn <= 0 ? 'đang diễn ra' : `sau ${t.nextIn} phút`}</strong> : null}</p>
      {t.status === 'pending' && t.tuDong ? (
        <div role="status" className={`mb-2 rounded-lg border px-3 py-2 ${tay ? 'border-amber-300 bg-amber-50 text-amber-900' : hetHan ? 'border-slate-300 bg-slate-100 text-slate-700' : 'border-sky-200 bg-sky-50 text-sky-900'}`}><strong>Tình trạng gửi: {deHieu(t.tuDong.label)}.</strong> {deHieu(t.tuDong.note)}</div>
      ) : null}
      {t.tin?.length ? (
        <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="mb-1 text-[13px] font-bold text-slate-700">Tin này gửi để làm gì</div>
          <ul className="m-0 list-none space-y-1 p-0">{t.tin.map((x, i) => <li key={i} className="text-[13px] text-slate-700"><Tag tone="neutral">{x.nhan}</Tag> <strong className={x.da_qua ? 'text-slate-400 line-through' : ''}>{x.tieu_de}</strong>{x.da_qua ? <Tag tone="bad" className="ml-1">đã qua</Tag> : null}{x.luc ? <span className="text-slate-500"> · {x.luc}</span> : null}{x.ly_do ? <span className="block text-xs font-semibold text-amber-800">{x.bao_tay ? x.ly_do : `Hệ thống không gửi được: ${deHieu(x.ly_do)}`}</span> : null}<span className="block text-xs text-slate-500">{x.muc_dich}</span></li>)}</ul>
        </div>
      ) : null}
      {t.status === 'pending' && t.soTinGui !== undefined && t.soTinGui > 0 && t.soTinGui < t.count ? <p className="mb-1 mt-0 text-xs text-slate-600">Nội dung gửi đã bỏ {t.count - t.soTinGui} tin về buổi đã diễn ra; chỉ gửi {t.soTinGui} tin còn giá trị.</p> : null}
      <textarea ref={ref} rows={Math.min(10, 3 + t.count)} readOnly defaultValue={t.text} aria-label="Nội dung tin" className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2" />
      {t.status === 'pending' ? (
        <>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {t.tuDong?.nhan === 'Thiếu SĐT' && !hetHan ? <span className="text-xs text-slate-500">Chưa có số điện thoại nên không gửi Zalo được. Liên hệ xong thì bấm "Đã báo".</span>
              : hetHan ? <span className="text-xs text-slate-500">Tin đã qua ngày: không gửi nữa, bấm "Bỏ qua" bên dưới.</span>
              : guiNhanh ? <><Button size="sm" onClick={send} disabled={!!sending}>{sending === 'zbs' ? 'Đang gửi tin trả phí…' : sending ? 'Đang gửi…' : 'Gửi ngay'}</Button><span className="text-xs text-slate-500">Gửi miễn phí qua Zalo trung tâm trước{t.giaZbs && t.phone ? `; không được thì hỏi gửi tin trả phí (~${t.giaZbs.toLocaleString('vi-VN')}đ)` : '; không được thì gửi tay bên dưới'}</span></>
              : <span className="text-xs text-slate-500">Nút Gửi ngay chưa dùng được: quản trị cần bật gửi nhanh ở đầu trang này.</span>}
          </div>
          {kq ? <p role="status" className={`mb-0 mt-2 font-semibold ${kq.ok ? 'text-emerald-700' : 'text-danger'}`}>{kq.ok ? '✓ ' : '✗ '}{deHieu(kq.text)}</p> : t.lanGuiCuoi ? <p className={`mb-0 mt-2 ${/lỗi/i.test(t.lanGuiCuoi) ? 'text-danger' : 'text-slate-600'}`}>Lần gửi gần nhất: {deHieu(t.lanGuiCuoi)}</p> : null}
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
            <span className="text-xs text-slate-500">Hoặc gửi tay:</span>
            <Button size="sm" variant="secondary" onClick={copy}>{copied ? 'Đã sao chép' : 'Sao chép nội dung'}</Button>
            {t.link ? <a className="inline-flex min-h-[34px] items-center rounded-lg border border-brand bg-brand px-3 text-xs font-semibold text-white" href={t.link} target="_blank" rel="noopener noreferrer">Mở Zalo</a> : <span className="text-[13px] text-danger">Thiếu/sai số điện thoại – không mở được Zalo.</span>}
            <ConfirmForm action={zaloTaskAction} fields={{ act: 'done', id: t.id }} label="Đã báo" variant="primary" />
            <form action={zaloTaskAction} className="flex flex-wrap items-center gap-2"><input type="hidden" name="act" value="skip" /><input type="hidden" name="id" value={t.id} /><input name="note" required maxLength={200} placeholder="Lý do bỏ qua" aria-label="Lý do bỏ qua" className="min-h-[34px] rounded-lg border border-slate-300 px-2.5 text-sm" /><Go variant="secondary">Bỏ qua</Go></form>
          </div>
        </>
      ) : <p className="mb-0 mt-2 text-slate-500">{t.status === 'done' ? 'Đã báo' : 'Bỏ qua'} lúc {t.doneAt}{t.note ? ` · ${t.note}` : ''}</p>}
    </section>
  );
}

export interface Unlinked { id: number; userId: string; lastAt: string; inWindow: boolean; lastText?: string }
/** Danh sách người đã nhắn OA nhưng chưa gắn hồ sơ: nhập mã hồ sơ (HV-…) hoặc số điện thoại để gắn. */
export function UnlinkedContacts({ list, windowHours }: { list: Unlinked[]; windowHours: number | string }) {
  return (
    <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Người đã nhắn Zalo trung tâm, chưa gắn hồ sơ ({list.length})</h3>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Nhập mã hồ sơ (HV-…) hoặc số điện thoại học viên để gắn. Gắn xong, tin gửi cho học viên đó sẽ đi thẳng qua Zalo trung tâm khi còn trong khung {windowHours} giờ.</p>
      {list.map((u) => (
        <form key={u.id} action={linkContactAction} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-slate-100 py-2 text-sm">
          <input type="hidden" name="contact" value={u.id} />
          <span className="basis-40"><strong>Zalo {u.userId.slice(-6)}</strong><small className="block text-slate-500">{u.lastAt}{u.inWindow ? '' : ' · hết khung'}</small></span>
          <span className="min-w-0 flex-1 basis-60 text-slate-600">{u.lastText || '(chưa có nội dung)'}</span>
          <input name="ref" required placeholder="Mã hồ sơ hoặc số điện thoại" aria-label="Mã hồ sơ hoặc số điện thoại" className="min-h-[34px] rounded-lg border border-slate-300 px-2.5 text-sm" /><Go variant="secondary">Gắn</Go>
        </form>
      ))}
    </div>
  );
}
