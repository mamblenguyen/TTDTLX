'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { buildAccountMessage, zaloLink } from '@/lib/account-message';

const box = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

/** Khung tin Zalo gửi tài khoản: sao chép và mở Zalo của học viên. Nội dung sửa tay được. */
function MessageBox({ text, phone, id }: { text: string; phone: string; id: string }) {
  const ref = useRef<HTMLTextAreaElement>(null), [done, setDone] = useState(false), link = zaloLink(phone);
  const copy = async () => { const el = ref.current; if (!el) return; el.select(); try { await navigator.clipboard.writeText(el.value); } catch { document.execCommand('copy'); } setDone(true); setTimeout(() => setDone(false), 1500); };
  return (
    <div className="mt-2">
      <textarea id={id} ref={ref} rows={10} defaultValue={text} aria-label="Nội dung tin Zalo" className={box} />
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={copy}>{done ? 'Đã sao chép' : 'Sao chép nội dung'}</Button>
        {link ? <a className="inline-flex min-h-[34px] items-center rounded-lg border border-brand bg-brand px-3 text-xs font-semibold text-white" target="_blank" rel="noopener noreferrer" href={link}>Mở Zalo {phone}</a> : <small className="text-slate-500">Chưa có số điện thoại Zalo hợp lệ để mở trò chuyện.</small>}
      </div>
    </div>
  );
}

/** Trong biểu mẫu học viên: bấm "Soạn tin Zalo" để tạo nội dung từ tên đăng nhập / mật khẩu đang nhập. */
export function AccountMessage({ site, user, pass, phone, getName }: { site: string; user: string; pass: string; phone: string; getName: () => string }) {
  const [text, setText] = useState<string | null>(null), [n, setN] = useState(0);
  const ok = !!user.trim() && !!pass;
  const compose = () => { setText(buildAccountMessage({ site, url: `${window.location.origin}/admin`, name: getName(), user: user.trim(), pass })); setN((v) => v + 1); };
  return (
    <div className="mt-1 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="secondary" size="sm" disabled={!ok} onClick={compose}>{text ? 'Soạn lại tin Zalo' : 'Soạn tin Zalo gửi tài khoản'}</Button>
        {ok ? null : <small className="text-slate-500">Nhập tên đăng nhập và mật khẩu (hoặc bấm “Tạo mật khẩu”) để soạn tin.</small>}
      </div>
      {text ? <MessageBox key={n} id="zalo-account" text={text} phone={phone} /> : null}
    </div>
  );
}

/** Sau khi lưu học viên mới có mật khẩu tự sinh (chỉ hiện một lần): tin Zalo soạn sẵn. */
export function AccountNote({ site, origin, info }: { site: string; origin: string; info: { phone: string; user: string; pass: string; name: string } }) {
  const text = buildAccountMessage({ site, url: `${origin}/admin`, name: info.name, user: info.user, pass: info.pass });
  return (
    <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
      <strong>Đã tạo tài khoản cho học viên.</strong> Mật khẩu tự sinh chỉ hiện một lần — hãy gửi ngay cho học viên:
      <MessageBox id="zalo-account-note" text={text} phone={info.phone} />
    </div>
  );
}
