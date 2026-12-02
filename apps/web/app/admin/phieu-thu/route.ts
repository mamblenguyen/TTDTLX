import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';
import { getMe, api } from '@/lib/server-api';
import { receiptBackLinks, receiptHtml, type ReceiptData } from '@/lib/print/receipt';
import { decodeAccountNote } from '@/lib/account-message';
import { adminUrl } from '@/lib/urls';

export const dynamic = 'force-dynamic';

/** Phiếu thu (mẫu C40-BB, A5 ngang) của học phí (?loai=phieu) hoặc phụ phí (?loai=phu-phi), mở trong trang in riêng. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, id = parseInt(q.get('id') ?? '0', 10) || 0, extra = q.get('loai') === 'phu-phi', from = q.get('from') ?? '';
  const home = (msg: string) => NextResponse.redirect(publicUrl(req, adminUrl('hoc-phi', { msg, type: 'error' })), 303);
  if (!(await getMe())) return NextResponse.redirect(publicUrl(req, '/admin/dang-nhap'), 303);
  const r = await api<ReceiptData & { words: string }>(extra ? `/hoc-phi/extra-receipt/${id}` : `/hoc-phi/receipt/${id}`);
  if (r.status >= 400 || r.data.amount < 0) return home('Phiếu thu không hợp lệ hoặc không in được (chứng từ điều chỉnh).');
  const note = from === 'hoc-vien' ? ((await api<{ text?: string }>('/drafts/note-take', { body: {} })).data?.text ?? '') : '';
  const acct = decodeAccountNote(note), noteText = acct ? `Tài khoản học viên (chỉ hiện một lần): ${acct.user} / ${acct.pass}` : note;
  const flash = [q.get('msg'), noteText].filter(Boolean).join(' — ') || undefined;
  const html = receiptHtml(r.data, { unit: process.env.SITE_NAME || 'Trung tâm đào tạo lái xe', words: r.data.words, back: receiptBackLinks(from === 'hoc-vien' ? 'hoc-vien' : 'hoc-phi'), flash });
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
