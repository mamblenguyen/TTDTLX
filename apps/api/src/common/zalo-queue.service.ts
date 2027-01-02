import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { AuditService } from './audit.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { PROGRESS_ALERT_TITLE } from './progress-alert';
import { AutoState, itemPast, QueueItem, QueueReason, REASON_LABEL, SOON_MINUTES, TIN_NHOM_LABEL, TinNhom, autoState, composeZaloText, eventOfAny, isOverdue, mergeItems, minutesToNext, normChannel, tinKind, zaloChatLink } from './zalo-queue';
import { openSecret } from './secret-box';
import { BUOI_CODE_RE, normalizeN8nRules } from './n8n-jobs';
import { maThongBao, tinCuaNhom } from './link-khoa';
import { hvIdOf } from './n8n-api';
import { ACTIVE_FOR_TRAINING } from './constants';
import { TestEnvService } from './test-env.service';
import { testAllowsHv } from './test-env';
import { HANG_KHONG_ZALO, laHangA } from './pham-vi-gui';
import { TAM_DUNG_NHAN, tamDungCua } from './tam-dung-tin';
import { TinLamMoiService } from './tin-lam-moi.service';
import { TRA_LAI_TYPE } from './tin-tra-lai';
import { addDays, dateToDb, dbToDate, nowVN } from './time';

const vn = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
const startOfVnDay = () => { const n = new Date(Date.now() + 7 * 3600e3); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) - 7 * 3600e3); };

/** Hàng đợi "Cần báo Zalo": tin cho học viên không dùng app để người sắp lịch báo tay. Mỗi học viên một dòng đang chờ, tin mới được gộp vào. */
@Injectable()
export class ZaloQueueService {
  private log = new Logger('ZaloQueue');
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private testEnv: TestEnvService, private lamMoi: TinLamMoiService) {}

  /** Thêm tin vào hàng đợi (không ném lỗi: không được làm hỏng nghiệp vụ gọi vào). */
  async enqueue(studentId: number, reason: QueueReason, it: Omit<QueueItem, 'at'>): Promise<void> {
    try {
      const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { ownerId: true, branchId: true, licenseClass: true } });
      if (!st || laHangA(st.licenseClass)) return;   // hạng A, A1: không tạo việc báo Zalo
      const item: QueueItem = { ...it, title: it.title.slice(0, 255), message: it.message.slice(0, 1000), at: new Date().toISOString() };
      const open = await this.prisma.zaloTask.findFirst({ where: { studentId, status: 'pending' }, orderBy: { id: 'desc' } });
      if (open) {
        const prev = (open.items as unknown as QueueItem[]) ?? [], items = mergeItems(prev, item);
        if (items !== prev) await this.prisma.zaloTask.update({ where: { id: open.id }, data: { items: items as any, reason: reason === 'zns_failed' ? reason : open.reason } });
      } else await this.prisma.zaloTask.create({ data: { studentId, ownerId: st.ownerId ?? 0, branchId: st.branchId, reason, items: [item] as any } });
    } catch (e: any) { this.log.warn('Không thêm được vào hàng đợi báo Zalo: ' + (e?.message ?? e)); }
  }

  /**
   * Tin n8n không gửi được cho học viên: đưa vào hàng đợi cho nhân viên. `thayBuoi` (yyyy-mm-dd HH:MM): gỡ tin lịch đang chờ của đúng các buổi này vì tin mới đã nói đủ.
   */
  async traLai(studentId: number, it: { title: string; message: string; key: string; ly_do: string }, thayBuoi: string[] = []): Promise<void> {
    if (thayBuoi.length) for (const t of await this.prisma.zaloTask.findMany({ where: { studentId, status: 'pending' } })) {
      const prev = Array.isArray(t.items) ? (t.items as unknown as QueueItem[]) : [], left = prev.filter((x) => { const e = x.type === 'schedule' && x.title.trim() !== PROGRESS_ALERT_TITLE ? eventOfAny(`${x.title} ${x.message}`) : null; return !(e && e.start && thayBuoi.includes(`${e.date} ${e.start}`)); });
      if (left.length === prev.length) continue;
      if (left.length) await this.prisma.zaloTask.update({ where: { id: t.id }, data: { items: left as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Đã gộp vào tin n8n không gửi được của cùng buổi học' } });
    }
    await this.enqueue(studentId, 'zns_failed', { type: TRA_LAI_TYPE, ...it, ly_do: it.ly_do.slice(0, 120) });
  }

  /** Việc nhân viên tự quyết định có báo học viên không (sa hình, chưa chọn lịch…): n8n không bao giờ tự gửi. `ly_do` là nhãn hiện trên việc. */
  async baoTay(studentId: number, it: { title: string; message: string; key: string; ly_do: string }): Promise<void> { await this.enqueue(studentId, 'bao_tay', { type: 'bao_tay', ...it }); }
  /** Gỡ việc loại trên khỏi hàng đợi khi không còn cần; việc hết tin thì chuyển Bỏ qua kèm ghi chú. */
  async goBaoTay(studentId: number, keyPrefix: string, ghiChu: string): Promise<void> {
    for (const t of await this.prisma.zaloTask.findMany({ where: { studentId, status: 'pending' } })) {
      const prev = Array.isArray(t.items) ? (t.items as unknown as QueueItem[]) : [], left = prev.filter((x) => !(x.type === 'bao_tay' && String(x.key ?? '').startsWith(keyPrefix)));
      if (left.length === prev.length) continue;
      if (left.length) await this.prisma.zaloTask.update({ where: { id: t.id }, data: { items: left as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: ghiChu } });
    }
  }

  private async center() { return String(((await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings')) ?? {}).contact_center_name ?? '').trim(); }

  /** Số việc đang chờ (cho huy hiệu trên menu). */
  async pendingCount(): Promise<number> { return this.prisma.zaloTask.count({ where: { status: 'pending' } }); }

  /** Tình trạng gửi tự động (so với luồng n8n) của từng việc đang chờ. */
  private async autoStates(rows: { id: number; studentId: number; items: unknown }[], status: Map<number, string>): Promise<Map<number, AutoState>> {
    const out = new Map<number, AutoState>(); if (!rows.length) return out;
    const rules = normalizeN8nRules(await this.settings.get('n8n_rules', null)), env = await this.testEnv.get(), n = nowVN(), nowMs = Date.now(), since = nowMs - rules.noticeMaxAgeHours * 3600e3;
    // Một dòng có thể là hai việc thong_bao: tin gửi link học online đi riêng
    const codesOf = (r: { id: number; studentId: number; items: unknown }) => (['link', 'khac'] as const).map((n) => tinCuaNhom((r as any).goc ?? r.items, n, since)).filter((x) => x.length).map((x) => maThongBao(hvIdOf(r.studentId), r.id, x));
    const codes = new Map(rows.map((r) => [r.id, codesOf(r)])), jobs = await this.prisma.n8nJob.findMany({ where: { jobCode: { in: [...codes.values()].flat() } }, select: { jobCode: true, ok: true, channel: true, error: true } });
    const gui = await this.testEnv.duocGui(rows.map((r) => r.studentId)), hangA = new Set((await this.prisma.student.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.studentId))] }, licenseClass: { in: HANG_KHONG_ZALO } }, select: { id: true } })).map((s) => s.id));
    const dung = new Map((await this.prisma.student.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } }, select: { id: true, data: true } })).map((s) => [s.id, tamDungCua(s.data, n.date)]));
    const cauDung = (id: number) => { const t = dung.get(id); return t ? `${TAM_DUNG_NHAN}${t.den ? ' đến hết ' + t.den.split('-').reverse().join('/') : ''}: hệ thống không tự gửi cho học viên này. Nếu tin cần thiết, hãy gọi hoặc nhắn tay.` : ''; };
    // Kết quả n8n báo cho các tin nhắc buổi học: ghép theo học viên + ngày giờ buổi (mã buổi kết thúc bằng -yyyymmdd-hhmm)
    const sids = [...new Set(rows.map((r) => r.studentId))], buoi = (await this.prisma.n8nJob.findMany({ where: { kind: 'nhac_buoi_hoc', studentId: { in: sids }, sentAt: { gte: new Date(nowMs - 8 * 86400e3) } }, select: { jobCode: true, studentId: true, ok: true, channel: true, error: true } })).map((j) => ({ ...j, m: BUOI_CODE_RE.exec(j.jobCode) }));
    const nhacOf = (r: { studentId: number; items: unknown }) => { const ev = new Set(((r.items as unknown as QueueItem[]) ?? []).filter((x) => x.type === 'reminder' && !itemPast(x, n)).map((x) => eventOfAny(`${x.title} ${x.message}`)).filter((e) => !!e?.start).map((e) => `${e!.date.replace(/-/g, '')}-${e!.start.replace(':', '')}`)); return ev.size ? buoi.filter((j) => j.studentId === r.studentId && j.m && ev.has(`${j.m[3]}-${j.m[4]}`)).map((j) => ({ ok: j.ok, channel: j.channel, error: j.error })) : []; };
    // Không có SĐT và cũng chưa quan tâm OA: không kênh Zalo nào gửi được
    const coOa = new Set((await this.prisma.zaloContact.findMany({ where: { studentId: { in: sids }, following: true }, select: { studentId: true } })).map((c) => c.studentId)), thieu = new Set((await this.prisma.student.findMany({ where: { id: { in: sids }, OR: [{ phone: null }, { phone: '' }] }, select: { id: true } })).map((s) => s.id).filter((id) => !coOa.has(id)));
    for (const r of rows) {
      const js = jobs.filter((j) => codes.get(r.id)!.includes(j.jobCode)).map((j) => ({ ok: j.ok, channel: j.channel, error: j.error }));
      out.set(r.id, autoState({ deleted: !status.has(r.studentId), items: (r.items as unknown as QueueItem[]) ?? [], now: n, nowMs, thongBaoOn: rules.loaiBat.thong_bao !== false, nhacOn: rules.loaiBat.nhac_buoi_hoc !== false, maxAgeHours: rules.noticeMaxAgeHours, testBlocked: !testAllowsHv(env, hvIdOf(r.studentId)), chan: hangA.has(r.studentId) ? 'Hạng A, A1: hệ thống không gửi tin Zalo. Bấm "Bỏ qua" để dọn.' : dung.get(r.studentId) ? cauDung(r.studentId) : status.has(r.studentId) && !gui.has(r.studentId) ? 'Ngoài nhóm gửi tự động: hồ sơ nhập trước ngày bắt đầu gửi (Cài đặt → n8n), n8n không gửi.' : '', activeForN8n: ACTIVE_FOR_TRAINING.includes(status.get(r.studentId) ?? ''), jobs: js, nhacJobs: nhacOf(r), thieuSdt: thieu.has(r.studentId) }));
    }
    return out;
  }

  /** Số việc nhân viên CẦN GỬI TAY (không tính việc n8n sẽ tự gửi). */
  async manualCount(): Promise<number> {
    const rows = await this.prisma.zaloTask.findMany({ where: { status: 'pending' }, select: { id: true, studentId: true, items: true } });
    const st = new Map((rows.length ? await this.prisma.student.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } }, select: { id: true, status: true } }) : []).map((s) => [s.id, s.status]));
    return [...(await this.autoStates(rows, st)).values()].filter((a) => a.state === 'can_gui_tay').length;
  }

  /**
   * Danh sách "Cần báo Zalo" kèm: mục đích từng tin, tình trạng gửi tự động (n8n sẽ gửi / cần gửi tay) và bộ lọc
   * (loại tin, tình trạng tự động, quá hạn, sắp học, người phụ trách, tìm tên/SĐT/mã hồ sơ). Số đếm của từng bộ lọc tính trên toàn bộ việc cùng trạng thái.
   */
  async list(u: AuthUser, q: { status?: string; mine?: string; loai?: string; tu_dong?: string; qua_han?: string; sap_hoc?: string; owner?: string; tim?: string }) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const status = ['pending', 'done', 'skipped'].includes(String(q.status)) ? String(q.status) : 'pending';
    const where: any = { status, ...(q.mine === '1' && u.role === 'sap_lich' ? { ownerId: { in: [0, u.entityId] } } : {}) };
    let [rows, center] = await Promise.all([this.prisma.zaloTask.findMany({ where, orderBy: status === 'pending' ? { createdAt: 'asc' } : { updatedAt: 'desc' }, take: 300 }), this.center()]);
    // Làm mới nội dung tin lúc xem (link, CCCD, số nợ, lịch); việc đang chờ mà không còn tin hiệu lực thì tự chuyển Bỏ qua
    const nowQ = nowVN(), fresh = new Map<number, QueueItem[]>(); const gone: number[] = [];
    if (status === 'pending') for (const r of rows) { const cur = await this.lamMoi.lamMoi(r.studentId, (r.items as unknown as QueueItem[]) ?? []); if (!cur.length || cur.every((x) => itemPast(x, nowQ))) gone.push(r.id); else fresh.set(r.id, cur); }
    if (gone.length) { await this.prisma.zaloTask.updateMany({ where: { id: { in: gone }, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Tin đã lỗi thời (hết nợ, chưa tới hạn hoặc buổi học đã qua), hệ thống tự bỏ qua' } }); rows = rows.filter((r) => !gone.includes(r.id)); }
    for (const r of rows) if (fresh.has(r.id)) { (r as any).goc = r.items; (r as any).items = fresh.get(r.id); }   // `goc`: tin gốc, để tính đúng mã việc của n8n
    const ids = rows.map((r) => r.studentId), studentsArr = await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, phone: true, profileCode: true, classId: true, status: true, ownerId: true, owner: { select: { fullName: true } } } }), students = new Map(studentsArr.map((s) => [s.id, s]));
    const now = new Date(), next = status === 'pending' ? await this.nextSessions(ids, studentsArr) : new Map<number, number | null>();
    const rulesNow = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    const auto = status === 'pending' ? await this.autoStates(rows, new Map(studentsArr.map((s) => [s.id, s.status]))) : new Map<number, AutoState>();
    const all = rows.map((r) => {
      const s = students.get(r.studentId), list = (r.items as unknown as QueueItem[]) ?? [], nextIn = next.get(r.studentId) ?? null;
      const nowV = nowVN(), live = list.filter((x) => !itemPast(x, nowV)), textItems = live.length ? live : list, tin = list.map((x) => ({ ...tinKind(x), ...(x.ly_do ? { ly_do: x.ly_do } : {}), ...(x.type === 'bao_tay' ? { bao_tay: true } : {}), tieu_de: x.title, noi_dung: x.message, luc: x.at ? vn(new Date(x.at)) : '', da_qua: itemPast(x, nowV) }));
      return { id: r.id, studentId: r.studentId, name: s?.fullName ?? '(đã xóa)', code: s?.profileCode ?? '', phone: s?.phone ?? '', ownerId: s?.ownerId ?? 0, owner: s?.owner?.fullName ?? '', studentStatus: s?.status ?? '', reason: r.reason, reasonLabel: !s?.phone && s ? 'Thiếu số điện thoại' : REASON_LABEL[r.reason as QueueReason] ?? r.reason, status: r.status, link: zaloChatLink(s?.phone), count: list.length, soTinGui: live.length, text: composeZaloText(s?.fullName ?? '', textItems, center), tin, nhom: [...new Set(tin.map((t) => t.nhom))],
        at: vn(r.createdAt), doneAt: r.doneAt ? vn(r.doneAt) : '', note: r.note ?? '', nextIn, soon: nextIn !== null && nextIn <= SOON_MINUTES, overdue: r.status === 'pending' && !list.every((x) => x.type === 'bao_tay') && (isOverdue(r.createdAt, now) || (nextIn ?? Infinity) <= SOON_MINUTES), tuDong: auto.get(r.id) ?? null, giaZbs: (() => { const k = this.zbsKey(list); return k ? rulesNow.giaZbsLoai[k] ?? rulesNow.giaZbs : null; })(), lanGuiCuoi: r.status === 'pending' ? r.note ?? '' : '' };
    });
    // Số đếm cho từng bộ lọc (trên toàn bộ việc cùng trạng thái)
    const counts = { total: all.length, can_gui_tay: all.filter((x) => x.tuDong?.state === 'can_gui_tay').length, cho_n8n: all.filter((x) => x.tuDong?.state === 'cho_n8n').length, het_han: all.filter((x) => x.tuDong?.state === 'het_han').length, qua_han: all.filter((x) => x.overdue).length, sap_hoc: all.filter((x) => x.soon).length,
      loai: Object.fromEntries((Object.keys(TIN_NHOM_LABEL) as TinNhom[]).map((k) => [k, all.filter((x) => x.nhom.includes(k)).length])) as Record<TinNhom, number> };
    const owners = [...new Map(all.filter((x) => x.ownerId).map((x) => [x.ownerId, x.owner])).entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const tim = String(q.tim ?? '').trim().toLowerCase(), digits = tim.replace(/\D/g, '');
    let items = all.filter((x) => (!q.loai || x.nhom.includes(q.loai as TinNhom)) && (!q.tu_dong || x.tuDong?.state === q.tu_dong) && (q.qua_han !== '1' || x.overdue) && (q.sap_hoc !== '1' || x.soon) && (!q.owner || String(x.ownerId) === String(q.owner))
      && (!tim || x.name.toLowerCase().includes(tim) || x.code.toLowerCase().includes(tim) || (digits.length >= 3 && x.phone.replace(/\D/g, '').includes(digits))));
    // Đang chờ: việc cần gửi tay lên trước, rồi việc sắp đến giờ học, rồi việc chờ lâu nhất
    if (status === 'pending') items = [...items].sort((a, b) => Number(b.tuDong?.state === 'can_gui_tay') - Number(a.tuDong?.state === 'can_gui_tay') || Number(a.tuDong?.state === 'het_han') - Number(b.tuDong?.state === 'het_han') || (a.nextIn ?? Infinity) - (b.nextIn ?? Infinity) || a.id - b.id);
    return { items: items.slice(0, 200), counts, owners, guiNhanh: !!rulesNow.guiNhanhWebhook, summary: await this.summary() };
  }

  /** Số phút tới buổi học gần nhất (hôm nay/ngày mai) của từng học viên: buổi cá nhân, buổi có tên trong danh sách, hoặc buổi của lớp. */
  private async nextSessions(ids: number[], students: { id: number; classId: number | null }[]) {
    const out = new Map<number, number | null>(); if (!ids.length) return out;
    const n = nowVN(), tomorrow = addDays(n.date, 1), classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))] as number[];
    const rows = await this.prisma.session.findMany({ where: { date: { in: [dateToDb(n.date), dateToDb(tomorrow)] }, OR: [{ studentId: { in: ids } }, { participants: { some: { studentId: { in: ids } } } }, ...(classIds.length ? [{ classId: { in: classIds } }] : [])] }, select: { date: true, startTime: true, classId: true, studentId: true, participants: { select: { studentId: true } } } });
    for (const st of students) {
      const mine = rows.filter((r) => r.studentId === st.id || r.participants.some((p) => p.studentId === st.id) || (!r.studentId && r.classId && r.classId === st.classId)).map((r) => ({ date: dbToDate(r.date), start: r.startTime }));
      out.set(st.id, minutesToNext(mine, n.date, tomorrow, n.minutes));
    }
    return out;
  }

  /** Báo cáo trong ngày: số đang chờ, đã báo, bỏ qua, quá hạn. */
  async summary() {
    const since = startOfVnDay(), [pending, done, skipped, old] = await Promise.all([
      this.prisma.zaloTask.count({ where: { status: 'pending' } }),
      this.prisma.zaloTask.count({ where: { status: 'done', doneAt: { gte: since } } }),
      this.prisma.zaloTask.count({ where: { status: 'skipped', doneAt: { gte: since } } }),
      this.prisma.zaloTask.count({ where: { status: 'pending', createdAt: { lt: new Date(Date.now() - 2 * 3600e3) } } }),
    ]);
    return { pending, doneToday: done, skippedToday: skipped, overdue: old };
  }

  private async close(u: AuthUser, id: number, status: 'done' | 'skipped', note: string) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    if (status === 'skipped' && !note.trim()) throw new BadRequestException('Nhập lý do bỏ qua.');
    const r = await this.prisma.zaloTask.updateMany({ where: { id, status: 'pending' }, data: { status, doneBy: u.entityId, doneAt: new Date(), note: note.trim().slice(0, 255) || null } });
    if (!r.count) throw new NotFoundException('Việc này không còn chờ xử lý (có thể người khác đã báo).');
    await this.audit.log(u, 'update', 'bao-zalo', id, status === 'done' ? 'Đã báo khách qua Zalo' : 'Bỏ qua báo Zalo: ' + note.trim().slice(0, 100));
    return { ok: true, pending: await this.pendingCount() };
  }
  /** Khóa giá ZBS của một việc: chỉ loại tin đã có mẫu ZBS (tin tiến độ, nhắc buổi học). null = chưa có mẫu, không gửi ZBS được. */
  private zbsKey(items: QueueItem[]): string | null {
    const nh = [...new Set(items.map((x) => tinKind(x).nhom))];
    if (items.length && items.every((x) => x.title.trim() === PROGRESS_ALERT_TITLE)) return 'thong_bao_tien_do';   // mẫu ZBS tiến độ chỉ cho tin cảnh báo tiến độ
    if (nh.length === 1 && nh[0] === 'nhac_buoi' && items.every((x) => x.type === 'reminder')) return 'nhac_buoi_hoc';
    return null;
  }
  private async n8nKey(): Promise<string> { const s = await this.settings.get<string>('n8n_hook_key', null); return s ? (openSecret(String(s)) ?? '') : ''; }

  /**
   * Nút "Gửi ngay": gửi tin của việc này cho học viên qua n8n (OA miễn phí, hoặc ZBS tốn phí khi loại tin có mẫu và người bấm đã xác nhận giá).
   * Thành công: việc chuyển "Đã báo" (ghi kênh, người bấm). Lỗi: giữ "Đang chờ", ghi lần gửi lỗi để nhân viên thấy.
   */
  async sendNow(u: AuthUser, id: number, b: any) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const kenh = b?.kenh === 'zbs' ? 'zbs' : 'oa';
    const t = await this.prisma.zaloTask.findUnique({ where: { id } });
    if (!t || t.status !== 'pending') throw new NotFoundException('Việc này không còn chờ xử lý (có thể đã được báo).');
    let items = (t.items as unknown as QueueItem[]) ?? []; const s = await this.prisma.student.findUnique({ where: { id: t.studentId }, select: { id: true, fullName: true, phone: true, profileCode: true } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    if (items.length && items.every((x) => itemPast(x, nowVN()))) throw new BadRequestException('Tin này nói về buổi học đã diễn ra, không gửi nữa. Bấm "Bỏ qua".');
    items = items.filter((x) => !itemPast(x, nowVN()));   // tin về buổi đã diễn ra không gửi
    items = await this.lamMoi.lamMoi(s.id, items);   // link, CCCD, số nợ, lịch lấy lại lúc gửi
    if (!items.length) throw new BadRequestException('Tin này đã lỗi thời (hết nợ, chưa tới hạn đóng hoặc buổi học đã qua), không gửi nữa. Bấm "Bỏ qua".');
    const rules = normalizeN8nRules(await this.settings.get('n8n_rules', null)), zk = this.zbsKey(items), gia = zk ? rules.giaZbsLoai[zk] ?? rules.giaZbs : null;
    if (kenh === 'zbs') {
      if (!zk) throw new BadRequestException('Loại tin này chưa có mẫu ZBS, chỉ gửi được qua OA hoặc gửi tay.');
      if (!s.phone) throw new BadRequestException('Học viên chưa có số điện thoại nên không gửi ZBS được.');
      if (b?.xac_nhan_phi !== true) throw new BadRequestException('Gửi ZBS tốn phí: cần xác nhận trước khi gửi.');
    }
    const url = rules.guiNhanhWebhook, key = await this.n8nKey();
    if (!url) throw new BadRequestException('Chưa cài webhook n8n cho nút Gửi ngay (quản trị nhập ở đầu trang Báo khách qua Zalo).');
    if (!key) throw new BadRequestException('Chưa nhập khóa n8n ở "Kết nối n8n".');
    const z = await this.prisma.zaloContact.findFirst({ where: { studentId: s.id, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { userId: true } });
    const hv = hvIdOf(s.id), body = { request_id: `gn-${t.id}-${Date.now()}`, nguon: 'bao_zalo', id: t.id, hv_id: hv, ho_ten: s.fullName, sdt: s.phone ?? '', zalo_id: z?.userId ?? '', loai: 'thong_bao', ma_viec: `bao_zalo:${hv}:${t.id}`, kenh, noi_dung: composeZaloText(s.fullName, items, await this.center()), cac_tin: items.map((x) => ({ loai: x.type, nhom: tinKind(x).nhom, tieu_de: x.title, noi_dung: x.message, luc: x.at })), ...(kenh === 'zbs' ? { zbs: { mau: zk, gia } } : {}) };
    let ok = false, loi = '', kenhGui = kenh;
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-schedule-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(Number(process.env.N8N_GUI_NHANH_TIMEOUT_MS) || 30_000), redirect: 'error' });
      const j: any = await r.json().catch(() => ({}));
      ok = r.ok && j?.ok !== false; loi = ok ? '' : String(j?.loi || `n8n trả HTTP ${r.status}`).slice(0, 150); if (j?.kenh) kenhGui = String(j.kenh);
      if (ok && (kenhGui === 'gui_tay' || kenhGui === 'nhom')) { ok = false; loi = 'n8n không gửi tự động được, đã chuyển nhóm nhân viên gửi tay'; }
    } catch (e: any) { loi = e?.name === 'TimeoutError' ? 'n8n không trả lời trong 30 giây' : String(e?.message ?? e).slice(0, 150); }
    const at = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16), label = kenhGui === 'zbs' ? 'ZBS' : kenhGui === 'oa' ? 'OA' : kenh === 'zbs' ? 'ZBS' : 'OA';
    if (ok) {
      await this.prisma.zaloTask.updateMany({ where: { id, status: 'pending' }, data: { status: 'done', doneBy: u.entityId, doneAt: new Date(), note: `Đã gửi qua ${label} bằng nút Gửi ngay${kenh === 'zbs' && gia ? ' (~' + gia + 'đ)' : ''}` } });
      await this.audit.log(u, 'update', 'bao-zalo', id, `Gửi ngay qua ${label}: thành công`);
      return { ok: true, kenh: kenhGui, message: `Đã gửi cho ${s.fullName} qua ${label}.`, pending: await this.pendingCount() };
    }
    await this.prisma.zaloTask.updateMany({ where: { id, status: 'pending' }, data: { note: `Gửi ${label} lỗi lúc ${at}: ${loi}`.slice(0, 255) } });
    await this.audit.log(u, 'update', 'bao-zalo', id, `Gửi ngay qua ${label}: lỗi (${loi})`.slice(0, 255));
    return { ok: false, kenh: kenhGui, loi, message: `Chưa gửi được qua ${label}: ${loi}` };
  }

  done(u: AuthUser, id: number, note = '') { return this.close(u, id, 'done', note); }
  /** Ghi nhận đã báo cho nhiều học viên một lượt: chỉ đóng đúng các việc được gửi lên (không đóng tin mới đến sau khi mở trang). */
  async doneMany(u: AuthUser, idsIn: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const ids = [...new Set((Array.isArray(idsIn) ? idsIn : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!ids.length) throw new BadRequestException('Chưa có việc nào để ghi nhận.');
    const r = await this.prisma.zaloTask.updateMany({ where: { id: { in: ids }, status: 'pending' }, data: { status: 'done', doneBy: u.entityId, doneAt: new Date() } });
    if (r.count) await this.audit.log(u, 'update', 'bao-zalo', 0, `Đã báo khách qua Zalo (${r.count} học viên một lượt)`);
    return { ok: true, count: r.count, pending: await this.pendingCount(), message: r.count ? `Đã ghi nhận đã báo ${r.count} học viên.` : 'Các việc này không còn chờ xử lý.' };
  }
  skip(u: AuthUser, id: number, note: string) { return this.close(u, id, 'skipped', note); }

  /** Đặt kênh nhận tin của học viên (auto | zalo | app). */
  async setChannel(u: AuthUser, studentId: number, channel: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const c = normChannel(channel), r = await this.prisma.student.updateMany({ where: { id: studentId }, data: { contactChannel: c } });
    if (!r.count) throw new NotFoundException('Không tìm thấy học viên.');
    await this.audit.log(u, 'update', 'hoc-vien', studentId, 'Kênh nhận tin: ' + c);
    return { ok: true, channel: c };
  }
}

@Controller('zalo-tasks')
export class ZaloQueueController {
  constructor(private s: ZaloQueueService) {}
  @Get() @StaffOnly() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('count') @StaffOnly() async count() { return { pending: await this.s.pendingCount(), can_gui_tay: await this.s.manualCount() }; }
  @Post('done-all') @StaffOnly() doneAll(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.doneMany(u, b?.ids); }
  @Post(':id/send') @StaffOnly() send(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.sendNow(u, id, b); }
  @Post(':id/done') @StaffOnly() done(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.done(u, id, String(b?.note ?? '')); }
  @Post(':id/skip') @StaffOnly() skip(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.skip(u, id, String(b?.note ?? '')); }
  @Post('channel/:studentId') @StaffOnly() channel(@CurrentUser() u: AuthUser, @Param('studentId', ParseIntPipe) id: number, @Body() b: any) { return this.s.setChannel(u, id, b?.channel); }
}
