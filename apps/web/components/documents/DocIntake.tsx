import { Tag } from '@/components/ui/Badge';
import { dmy, todayVN } from '@/lib/format';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { adminUrl } from '@/lib/urls';

export interface DocFile { id: number; status: string; privateFileId: number; createdAt: string; documentNo: string | null; issueDate: string; expiryDate: string; issuer: string | null }
export interface DocStatus { direct: (Record<string, any> & { staff_name?: string }) | null; files: Record<string, DocFile>; ok: boolean; partial: string; expired: boolean; online: DocFile | null }
export interface DocItem { type: string; label: string; note?: string; required?: boolean; status: Partial<DocStatus> | null }

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';
const input = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm';
const dateVn = (d: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) ? dmy(String(d)) : '...../...../.......');

function Row({ i, d, admin }: { i: number; d: DocItem; admin: boolean }) {
  const st = d.status ?? {}, direct = st.direct ?? null, files = st.files ?? {}, today = todayVN(), sides = d.type === 'CCCD';
  const online = st.online ? { document_no: st.online.documentNo, issue_date: st.online.issueDate, expiry_date: st.online.expiryDate, issuer: st.online.issuer } : {};
  const info: Record<string, any> = direct ?? online, fileList = Object.entries(files);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center gap-2"><strong className="text-sm text-slate-800">{d.label}</strong>{d.required ? <Tag tone="warn">Bắt buộc</Tag> : null}
        {st.ok ? <Tag tone="ok">Đã kiểm tra hợp lệ{direct && fileList.some(([, f]) => f.status === 'valid') ? ' (trực tiếp + online)' : direct ? ' (trực tiếp)' : fileList.length ? ' (online)' : ''}</Tag>
          : st.expired ? <Tag tone="bad">Giấy tờ đã hết hạn</Tag> : st.partial ? <Tag tone="warn">{st.partial}</Tag>
          : direct?.expiry_date && direct.expiry_date < today ? <Tag tone="bad">Bản giấy đã hết hạn</Tag> : fileList.length || direct ? <Tag>Chờ kiểm tra</Tag> : <Tag tone="neutral">Chưa nộp</Tag>}</div>
      {d.note ? <p className="mb-2.5 mt-0 text-[12.5px] text-slate-500">{d.note}</p> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          {admin ? (
            <>
              <input type="hidden" name={`docs[${i}][type]`} value={d.type} />
              <label className="mb-1.5 flex items-center gap-2 text-sm"><input type="checkbox" name={`docs[${i}][direct]`} value="1" defaultChecked={!!direct} className="size-4 accent-brand" />Đã nhận bản giấy</label>
              <label className="mb-1.5 flex items-center gap-2 text-sm"><input type="checkbox" name={`docs[${i}][verified]`} value="1" defaultChecked={!!direct && (!('verified' in direct) || !!direct.verified)} className="size-4 accent-brand" />Đã kiểm tra bản giấy hợp lệ</label>
              <label className="mb-2 block text-[13px] text-slate-600">Ngày nhận bản giấy<input type="date" name={`docs[${i}][date]`} max={today} defaultValue={direct?.date ?? today} aria-label={`Ngày nhận ${d.label}`} className={input} /></label>
            </>
          ) : null}
          {direct ? <small className="block text-xs text-slate-500">Nhận ngày {dateVn(direct.date)}{direct.staff_name ? ` · ${direct.staff_name}` : ''}</small> : !admin ? '—' : null}
          {admin ? (
            <details open={!!direct} className="mt-2"><summary className="cursor-pointer text-[13px] font-semibold text-brand">Thông tin cơ bản để tra cứu</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {([['document_no', 'Số giấy tờ'], ['issue_date', 'Ngày cấp'], ['expiry_date', 'Ngày hết hạn'], ['issuer', 'Nơi cấp / cơ sở cấp']] as const).map(([k, cap]) => (
                  <label key={k} className="text-[13px] text-slate-600">{cap}<input type={k.endsWith('_date') ? 'date' : 'text'} name={`docs[${i}][${k}]`} defaultValue={String(info[k] ?? '')} aria-label={`${cap} ${d.label}`} className={input} /></label>
                ))}
              </div></details>
          ) : ([['document_no', 'Số'], ['issue_date', 'Ngày cấp'], ['expiry_date', 'Hết hạn'], ['issuer', 'Nơi cấp']] as const).map(([k, cap]) => (info[k] ? <small key={k} className="block text-xs text-slate-500">{cap}: {String(info[k])}</small> : null))}
        </div>
        <div className="text-sm">
          {!fileList.length ? <small className="block text-xs text-slate-500">Chưa lưu bản số. Có thể bổ sung scan sau khi nhận giấy.</small> : null}
          {fileList.filter(([, f]) => f.privateFileId).map(([name, f]) => (
            <div key={name} className="mb-1"><a className="font-semibold text-brand hover:underline" target="_blank" rel="noopener noreferrer" href={adminUrl('tep-ho-so', { id: f.privateFileId })}>{name === 'File' ? 'Xem file' : `Xem ${name.toLocaleLowerCase('vi')}`}</a> <small className="text-xs text-slate-500">({f.status === 'valid' ? 'đã xác nhận' : 'chờ kiểm tra'}{f.createdAt ? `, ${f.createdAt.slice(0, 10)}` : ''})</small>
              {admin && !isHiddenPage('ho-so-so') && f.status === 'pending' ? <><br /><a className="text-xs font-semibold text-brand hover:underline" href={adminUrl('ho-so-so', { review_id: f.id })}>Kiểm tra tài liệu #{f.id}</a></> : null}</div>
          ))}
          {admin ? (sides ? (
            <><label className="mt-1 block text-[13px] text-slate-600">Mặt trước <input type="file" name={`doc_file_${i}`} accept={ACCEPT} className="block w-full text-sm" /></label><label className="mt-1 block text-[13px] text-slate-600">Mặt sau <input type="file" name={`doc_file_${i}_b`} accept={ACCEPT} className="block w-full text-sm" /></label></>
          ) : <input type="file" name={`doc_file_${i}`} accept={ACCEPT} aria-label={`Tải file ${d.label}`} className="mt-1 block w-full text-sm" />) : !fileList.length ? '—' : null}
        </div>
      </div>
    </div>
  );
}

/** Bảng nhận giấy tờ (bản giấy + bản số + tình trạng kiểm tra) dùng cho hồ sơ nhân sự và học viên. Đặt trong một <form encType="multipart/form-data">. */
export function DocIntake({ docs, admin = true, start = 0 }: { docs: DocItem[]; admin?: boolean; start?: number }) {
  return <div className="grid gap-3">{docs.map((d, i) => <Row key={d.type + i} i={start + i} d={d} admin={admin} />)}</div>;
}
