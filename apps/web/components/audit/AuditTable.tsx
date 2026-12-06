'use client';

import { useEffect, useRef, useState } from 'react';
import { Tag } from '@/components/ui/Badge';

export interface AuditChange { model: string; id: number; action: string; items: { field: string; from: unknown; to: unknown }[] }
export interface AuditRow {
  id: number; logId: number; at: string; actor: string; action: string; actionCode: string; module: string; title: string; ip: string; device: string; userAgent: string;
  username: string; roleLabel: string; contact: string; accountId: number; changes: AuditChange[];
}

const dmyHms = (s: string) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 19)}` : '—');
const tone = (a: string) => (a === 'create' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : a === 'delete' ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-amber-50 text-amber-800 ring-amber-200');
const val = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><div className="text-xs font-medium text-slate-500">{label}</div><div className="mt-0.5 break-words text-sm font-semibold text-slate-900">{children}</div></div>;
}

/** Cửa sổ chi tiết một thao tác: ai, lúc nào, từ đâu, đổi gì (giá trị cũ → mới). */
function DetailDialog({ l, onClose }: { l: AuditRow; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-900/50 p-3 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={`Chi tiết thao tác — ${l.module}`} className="my-auto w-full max-w-[640px] rounded-xl bg-white p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-lg font-bold text-slate-900">Chi tiết thao tác — {l.module}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="-mr-1 -mt-1 cursor-pointer rounded-lg border-0 bg-transparent px-2 py-1 text-2xl leading-none text-slate-400 hover:text-slate-700">×</button>
        </div>

        <div className="mt-4 grid gap-x-6 gap-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
          <Info label="Người thực hiện">
            <span className="text-base">{l.actor || '—'}</span>
            <div className="text-xs font-normal text-slate-500">{[l.username && `Tài khoản: ${l.username}`, l.roleLabel, l.contact].filter(Boolean).join(' · ') || (l.accountId ? `Tài khoản #${l.accountId}` : 'Hệ thống (không có người đăng nhập)')}</div>
          </Info>
          <Info label="Thời gian">{dmyHms(l.at)}</Info>
          <Info label="Địa chỉ IP">{l.ip || '—'}</Info>
          <Info label="Thao tác"><span className={`inline-block rounded-full px-3 py-0.5 text-[13px] font-semibold ring-1 ${tone(l.actionCode)}`}>{l.action} — {l.module}</span></Info>
          <Info label="Thiết bị">{l.device || '—'}{l.userAgent ? <div className="break-all text-[11px] font-normal text-slate-400">{l.userAgent}</div> : null}</Info>
          <Info label="Đối tượng">{l.title || '—'} <span className="font-normal text-slate-500">· mã #{l.id}</span><div className="text-xs font-normal text-slate-400">Mã nhật ký #{l.logId}</div></Info>
        </div>

        {l.changes.length ? l.changes.map((c, i) => (
          <div key={i} className="mt-4">
            <div className="mb-1.5 text-[13px] font-bold text-slate-700">{c.action} · {c.model} <span className="font-normal text-slate-500">#{c.id}</span>{c.items.length ? <span className="font-normal text-slate-500"> · {c.items.length} thông tin</span> : null}</div>
            {c.items.length ? (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full table-fixed border-collapse text-left text-[13px]">
                  <thead><tr className="bg-slate-50 text-xs"><th className="w-[30%] px-3 py-2 font-semibold text-slate-500">Trường</th><th className="w-[35%] px-3 py-2 font-semibold text-red-700">Giá trị cũ</th><th className="w-[35%] px-3 py-2 font-semibold text-emerald-700">Giá trị mới</th></tr></thead>
                  <tbody>{c.items.map((it, j) => (
                    <tr key={j} className="border-t border-slate-100 align-top">
                      <td className="break-words px-3 py-2 text-slate-600">{it.field}</td>
                      <td className="whitespace-pre-wrap break-words bg-red-50/60 px-3 py-2 text-slate-700">{val(it.from)}</td>
                      <td className="whitespace-pre-wrap break-words bg-emerald-50/70 px-3 py-2 font-medium text-slate-900">{val(it.to)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="m-0 text-[13px] text-slate-500">Không có thay đổi nội dung nào được ghi nhận.</p>}
          </div>
        )) : <p className="mb-0 mt-4 rounded-lg border border-dashed border-slate-300 p-3 text-[13px] text-slate-500">Thao tác này không ghi nhận thay đổi từng trường (nhật ký ghi trước khi có chi tiết, hoặc thao tác chỉ xem/gửi/xếp lịch mà không sửa dữ liệu).</p>}

        <div className="mt-5"><button ref={closeRef} type="button" onClick={onClose} className="inline-flex min-h-[40px] cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:border-brand hover:text-brand">Đóng</button></div>
      </div>
    </div>
  );
}

/** Bảng nhật ký: bấm vào một hàng để xem chi tiết thao tác (cửa sổ nổi), không cần nút riêng. */
export function AuditTable({ rows }: { rows: AuditRow[] }) {
  const [open, setOpen] = useState<AuditRow | null>(null);
  if (!rows.length) return <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Chưa có hoạt động nào.</p>;
  const key = (e: React.KeyboardEvent, l: AuditRow) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(l); } };
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr>{['Thời gian', 'Người thực hiện', 'Hành động', 'Module', 'Đối tượng', 'IP'].map((h) => <th key={h} className="px-3 py-2.5">{h}</th>)}</tr></thead>
          <tbody>{rows.map((l) => (
            <tr key={l.logId} tabIndex={0} role="button" aria-label={`Xem chi tiết thao tác ${l.action} ${l.module} lúc ${dmyHms(l.at)}`} onClick={() => setOpen(l)} onKeyDown={(e) => key(e, l)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-soft focus:bg-brand-soft focus:outline-none">
              <td className="whitespace-nowrap px-3 py-2.5">{dmyHms(l.at)}</td><td className="px-3 py-2.5">{l.actor}</td><td className="px-3 py-2.5"><Tag>{l.action}</Tag></td><td className="px-3 py-2.5">{l.module}</td>
              <td className="px-3 py-2.5">{l.title} <small className="text-slate-500">#{l.id}</small>{l.changes.length ? <small className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{l.changes.reduce((a, c) => a + c.items.length, 0)} thay đổi</small> : null}</td><td className="px-3 py-2.5">{l.ip}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0 md:hidden">
        {rows.map((l) => (
          <li key={l.logId}>
            <button type="button" onClick={() => setOpen(l)} className="block w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-3.5 text-left">
              <div className="flex items-center justify-between gap-2"><Tag>{l.action}</Tag><span className="text-xs text-slate-500">{dmyHms(l.at)}</span></div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">{l.title} <small className="font-normal text-slate-500">#{l.id}</small></div>
              <div className="mt-0.5 text-[13px] text-slate-600">{l.actor} · {l.module}</div>
            </button>
          </li>
        ))}
      </ul>
      {open ? <DetailDialog l={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
