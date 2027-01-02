import { Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { BookingService } from '../booking/booking.service';
import { PracticeService } from '../sessions/practice.service';
import { PickupService } from '../sessions/pickup.service';
import { TheoryService } from '../sessions/theory.service';
import { ZaloQueueService } from '../common/zalo-queue.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { LinkKhoaService } from '../common/link-khoa.service';
import { curriculumReasons } from '../common/eligibility';
import { InboxSection, inboxTotal, needsTeacherReport, orderSections, remindText } from '../common/inbox';

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dmy = (d: string) => d.split('-').reverse().join('/');
const TOP = 5;

@Injectable()
export class InboxService {
  constructor(private prisma: PrismaService, private booking: BookingService, private practice: PracticeService, private pickup: PickupService, private progress: ProgressService, private theory: TheoryService, private zalo: ZaloQueueService, private notify: NotifyService, private audit: AuditService, private linkKhoa: LinkKhoaService) {}

  async get(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const { date: today, minutes: nowMin } = nowVN(), tomorrow = addDays(today, 1);
    const sections: InboxSection[] = [];

    // 1) Giáo viên xin nghỉ chờ xử lý (Sắp lịch và Super admin duyệt một chạm ở trang Xin nghỉ)
    const leave = await this.prisma.teacherSlot.findMany({ where: { slotType: 'unavailable', status: 'pending', dateTo: { gte: dateToDb(today) } }, orderBy: { dateFrom: 'asc' }, take: 100, include: { teacher: { select: { fullName: true } } } });
    sections.push({ key: 'leave', title: 'Giáo viên xin nghỉ chờ duyệt', tone: 'bad', count: leave.length, hint: 'Duyệt hoặc từ chối một chạm; hệ thống tự báo giáo viên và các học viên bị ảnh hưởng.',
      items: leave.slice(0, TOP).map((s) => ({ title: s.teacher.fullName, meta: `Nghỉ ${dmy(dbToDate(s.dateFrom))}${s.dateTo.getTime() !== s.dateFrom.getTime() ? ' – ' + dmy(dbToDate(s.dateTo)) : ''} · ${s.timeFrom}–${s.timeTo}` })),
      cta: { label: 'Duyệt xin nghỉ', link: { page: 'xin-nghi' } } });

    // 2) Đề nghị đăng ký / đổi giờ đang chờ chính bạn duyệt
    const waiting = (await this.booking.waiting(u)) as any[];
    sections.push({ key: 'booking', title: 'Đề nghị đăng ký / đổi giờ thực hành', tone: 'bad', count: waiting.length, hint: 'Học viên tự đề nghị giờ học; bạn duyệt là lịch được xếp và báo ngay.',
      items: waiting.slice(0, TOP).map((w) => ({ title: String(w.studentName ?? ''), meta: w.kind === 'move' ? 'Đề nghị đổi giờ' : 'Đề nghị đăng ký giờ' })), cta: { label: 'Duyệt đề nghị', link: { page: 'dang-ky-lich' } } });

    // 3) Buổi thực hành đã kết thúc nhưng giáo viên chưa báo cáo (DAT có ảnh và giờ chạy tối; sân thô không cần)
    const past = await this.prisma.session.findMany({ where: { type: 'Thực hành', date: { gte: dateToDb(addDays(today, -14)), lte: dateToDb(today) }, attendance: { none: {} } }, orderBy: [{ date: 'desc' }, { startTime: 'desc' }], take: 120, include: { teacher: { select: { fullName: true } }, student: { select: { fullName: true } }, participants: { where: { kind: 'participant' }, select: { student: { select: { fullName: true } } } } } });
    const ended = past.filter((s) => needsTeacherReport(s) && (dbToDate(s.date) < today || (/^\d{2}:\d{2}$/.test(s.endTime ?? '') && +s.endTime.slice(0, 2) * 60 + +s.endTime.slice(3) <= nowMin)));
    sections.push({ key: 'report', title: 'Buổi thực hành đã dạy, giáo viên chưa báo cáo', tone: 'bad', count: ended.length, hint: 'Báo cáo của giáo viên quyết định tiến độ học viên. Bấm "Nhắc giáo viên" để gửi một tin nhắc.',
      items: ended.slice(0, TOP).map((s) => ({ title: `${s.category === 'duong_truong' ? 'DAT' : 'Thực hành'} ${dmy(dbToDate(s.date))} ${s.startTime}–${s.endTime}`, meta: `${s.teacher?.fullName ? 'GV ' + s.teacher.fullName : 'Chưa có giáo viên'} · ${[s.student?.fullName, ...s.participants.map((p) => p.student?.fullName)].filter(Boolean).slice(0, 3).join(', ') || '—'}`, open: { page: 'lich-nghiep-vu', args: { session_id: s.id } }, remindSessionId: s.teacherId ? s.id : undefined })) });

    // 4) Buổi thực hành hôm nay / ngày mai còn thiếu giáo viên hoặc xe
    const soon = await this.prisma.session.findMany({ where: { type: 'Thực hành', date: { in: [dateToDb(today), dateToDb(tomorrow)] }, OR: [{ teacherId: null }, { vehicleId: null }] }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 50, include: { class: { select: { name: true } }, student: { select: { fullName: true } } } });
    sections.push({ key: 'gaps', title: 'Lịch hôm nay / ngày mai còn thiếu giáo viên hoặc xe', tone: 'bad', count: soon.length, hint: 'Cần bổ sung ngay để buổi học không bị trống.',
      items: soon.slice(0, TOP).map((s) => ({ title: `${dmy(dbToDate(s.date))} ${s.startTime} · ${s.class?.name ?? s.student?.fullName ?? 'Thực hành'}`, meta: [!s.teacherId ? 'Chưa có giáo viên' : '', !s.vehicleId ? 'Chưa có xe' : ''].filter(Boolean).join(' · '), open: { page: 'lich-tong', args: { ngay: dbToDate(s.date) } } })), cta: { label: 'Mở lịch tổng', link: { page: 'lich-tong' } } });

    // 5) Học viên cần báo tay qua Zalo (không dùng app / tin tự động không tới)
    // Tin hệ thống sắp tự gửi thì không đưa vào đây: nhân viên gửi thêm là học viên nhận hai lần. Tin đã qua ngày cũng không cần gửi.
    const zAll = (await this.zalo.list(u, { status: 'pending' })).items as any[], zl = zAll.filter((t) => t.tuDong?.state === 'can_gui_tay'), zTu = zAll.filter((t) => t.tuDong?.state === 'cho_n8n').length;
    sections.push({ key: 'zalo', title: 'Học viên cần báo tay qua Zalo', tone: 'warn', count: zl.length, hint: 'Bấm "Mở Zalo", dán nội dung đã soạn sẵn rồi bấm "Đã báo".' + (zTu ? ` Còn ${zTu} người hệ thống sẽ tự gửi, bạn không cần làm gì.` : ''),
      items: zl.slice(0, TOP).map((t) => ({ title: `${t.name}${t.code ? ' · ' + t.code : ''}`, meta: `${t.reasonLabel}${t.overdue ? ' · quá hạn báo' : ''}`, zalo: { taskId: t.id, text: t.text, link: t.link || '' } })), more: { page: 'bao-zalo', args: { tu_dong: 'can_gui_tay' } } });

    // 6) Chọn hình thức + duyệt lịch lý thuyết
    const th = await this.theory.pending().catch(() => ({ enabled: false, items: [] as any[] }));
    const thItems = th.enabled ? (th.items as any[]) : [];
    sections.push({ key: 'theory', title: 'Học viên chờ duyệt lịch lý thuyết', tone: 'warn', count: thItems.length, hint: 'Duyệt cả lô một lần, ngày nào cũng được: hệ thống xếp lịch và báo học viên một lượt.',
      items: thItems.slice(0, TOP).map((x) => ({ title: x.name, meta: `${x.license ? 'Hạng ' + x.license + ' · ' : ''}${x.choice === 'online' ? 'Chọn học online' : x.choice === 'offline' ? 'Chọn học trực tiếp' : 'Chưa chọn hình thức'}`, open: { page: 'hoc-vien', args: { action: 'xem', id: x.id } } })), cta: { label: 'Duyệt lịch lý thuyết', link: { page: 'duyet-ly-thuyet' } } });

    // 7) Học viên xong lý thuyết, chờ xếp thực hành: xếp tự động cả lô, xem lại rồi duyệt một lần
    const q = await this.practice.queue(u, {}).catch(() => ({ items: [] as any[] }));
    const qItems = q.items as any[], ready = qItems.filter((x) => !x.upcoming);
    sections.push({ key: 'practice', title: 'Học viên chờ xếp thực hành', tone: 'warn', count: qItems.length, hint: ready.length ? `${ready.length} học viên có thể xếp tự động ngay: hệ thống đề xuất cả gói (sân thô, sa hình, đường trường), bạn xem lại rồi duyệt một lần.` : 'Học viên đã có buổi sắp tới thì chưa cần xếp thêm.',
      items: qItems.slice(0, TOP).map((x) => ({ title: x.name, meta: `${x.className ? x.className + ' · ' : ''}${(x.needs as any[]).map((n) => n.text).slice(0, 2).join('; ') || 'Sân thô tự chọn'}`, open: { page: 'xep-thuc-hanh', args: { id: x.id, loai: 'sa_hinh' } } })),
      cta: ready.length ? { label: `Xếp tự động cho ${ready.length} học viên`, link: { page: 'xep-thuc-hanh', args: { plan: 1, all: 1, days: 14 } } } : { label: 'Mở danh sách chờ', link: { page: 'xep-thuc-hanh' } }, more: { page: 'xep-thuc-hanh' } });

    // 7b) Học viên ở tỉnh cần rước (sân thô / cảm ứng / thi): ghép vào buổi DAT có sẵn; ngày chưa có DAT thì phải xếp thêm một buổi DAT
    const pk = await this.pickup.list(u).catch(() => ({ items: [] as any[] }));
    const pkPending = (pk.items as any[]).filter((x) => !x.planned && x.chieu !== 've' && !x.tuLo), pkNoDat = pkPending.filter((x) => x.noDat), pkReady = pkPending.filter((x) => !x.noDat);
    const pkMeta = (x: any) => `${x.kindLabel} ${dmy(x.date)}${x.province ? ' · ' + x.province : ''}`;
    sections.push({ key: 'pickup-nodat', title: 'Học viên cần rước chưa có buổi DAT để ghép', tone: 'bad', count: pkNoDat.length, hint: 'Chưa có buổi DAT nào (đủ thầy và xe) từ hôm nay đến ngày học của học viên. Hãy xếp thêm một buổi DAT trong khoảng đó rồi ghép rước. Hệ thống không tự dời buổi DAT đã báo học viên.',
      items: pkNoDat.slice(0, TOP).map((x) => ({ title: x.name, meta: pkMeta(x), open: { page: 'lich-tong', args: { ngay: x.date } } })), cta: { label: 'Mở lịch tổng', link: { page: 'lich-tong' } }, more: { page: 'xep-ruoc' } });
    sections.push({ key: 'pickup', title: 'Học viên tỉnh chờ xếp rước', tone: pkReady.some((x) => x.daysLeft <= 3) ? 'bad' : 'warn', count: pkReady.length, hint: 'Ghép vào buổi DAT có sẵn cùng ngày: thầy tự sắp tuyến, thời gian đi rước được cộng vào buổi DAT.',
      items: pkReady.slice(0, TOP).map((x) => ({ title: x.name, meta: `${pkMeta(x)}${x.daysLeft <= 3 ? ' · còn ' + Math.max(0, x.daysLeft) + ' ngày' : ''}`, open: { page: 'xep-ruoc', args: { id: x.id } } })), cta: { label: 'Mở danh sách chờ rước', link: { page: 'xep-ruoc' } }, more: { page: 'xep-ruoc' } });

    // 7b') Chuyến rước cần xử lý: thầy của chuyến nghỉ, chuyến bị hủy cần ghép lại, học viên xin đổi, ghép sai (học viên rước chạy DAT chính buổi đó); chặng về chưa ghép
    const pkFlag = (pk.items as any[]).filter((x) => x.teacherOff || x.invalidOwn || x.xinDoi || (x.canGhepLai && !x.planned));
    const why = (x: any) => x.teacherOff ? 'Thầy của chuyến rước nghỉ' : x.invalidOwn ? 'Ghép sai: học viên rước chạy DAT chính buổi này' : x.xinDoi ? `Học viên xin đổi ${x.xinDoi.loai === 'gio' ? 'giờ' : 'điểm'} đón` : x.canGhepLai;
    sections.push({ key: 'pickup-flag', title: 'Chuyến rước cần xử lý', tone: 'bad', count: pkFlag.length, hint: 'Thầy nghỉ, chuyến bị hủy hoặc dời, học viên xin đổi giờ / điểm đón. Hệ thống không tự đổi: người sắp lịch xử lý ở trang Chờ xếp rước.',
      items: pkFlag.slice(0, TOP).map((x) => ({ title: x.name, meta: `${why(x)} · ${pkMeta(x)}${x.chieu === 've' ? ' · chặng về' : ''}`, open: { page: 'xep-ruoc', args: { id: x.id } } })), cta: { label: 'Mở danh sách chờ rước', link: { page: 'xep-ruoc' } }, more: { page: 'xep-ruoc' } });
    const pkVe = (pk.items as any[]).filter((x) => !x.planned && x.chieu === 've' && !x.tuLo);
    sections.push({ key: 'pickup-ve', title: 'Chặng về chưa ghép', tone: pkVe.some((x) => x.daysLeft <= 1) ? 'warn' : 'info', count: pkVe.length, hint: 'Chở học viên tỉnh về sau buổi học (chỉ báo, không cần học viên xác nhận). Không có chuyến trong ngày thì hệ thống hỏi học viên về hôm sau hay tự về.',
      items: pkVe.slice(0, TOP).map((x) => ({ title: x.name, meta: `${pkMeta(x)}${x.veHomSau ? ' · về hôm sau' : ''}`, open: { page: 'xep-ruoc', args: { id: x.id } } })), cta: { label: 'Mở danh sách chờ rước', link: { page: 'xep-ruoc' } }, more: { page: 'xep-ruoc' } });

    // 7c) Học viên đã đủ nội dung học bắt buộc: chuyển Chờ thi bằng một nút ở trang Tiến độ
    const exam = await this.examReady();
    sections.push({ key: 'exam-ready', title: 'Học viên đủ nội dung học, chuyển Chờ thi', tone: 'info', count: exam.length, hint: 'Mở Tiến độ của học viên rồi bấm "Chuyển Chờ thi". Hồ sơ giấy tờ được kiểm tra lại khi lập đợt sát hạch.',
      items: exam.slice(0, TOP).map((x) => ({ title: x.name, meta: `Hạng ${x.license || '—'}`, open: { page: 'tien-do', args: { action: 'xem', id: x.id } } })), cta: { label: 'Mở tiến độ học', link: { page: 'tien-do' } } });

    // 7d) Đã có lịch học mà hồ sơ chưa chuyển "Đang học": học viên không nhận tin mời học tiếp, nhắc học phí…
    const cvh = await this.prisma.student.findMany({ where: { status: { in: ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'] }, OR: [{ participants: { some: {} } }, { sessions: { some: {} } }] }, orderBy: { id: 'desc' }, take: 100, select: { id: true, fullName: true, status: true } });
    sections.push({ key: 'vao-hoc', title: 'Học viên đã có lịch học, chưa chuyển "Đang học"', tone: 'warn', count: cvh.length, hint: 'Chưa chuyển thì học viên không nhận tin mời học tiếp và nhắc học phí. Mở danh sách, bấm một nút là xong.',
      items: cvh.slice(0, TOP).map((s) => ({ title: s.fullName, meta: s.status, open: { page: 'hoc-vien', args: { action: 'xem', id: s.id } } })), cta: { label: 'Chuyển sang Đang học', link: { page: 'tin-zalo', args: { tab: 'vao-hoc' } } } });

    // 7e) Chưa biết trường đào tạo: chưa gửi được link học online 120 giờ
    const ct = await this.linkKhoa.chuaTruong({ tuDong: true });
    sections.push({ key: 'chua-truong', title: 'Học viên chưa chọn trường', tone: 'warn', count: ct.length, hint: 'Chưa có trường thì học viên chưa được gửi link học online 120 giờ. Chọn trường cho khóa ở trang Lớp học, hoặc chọn trong từng hồ sơ.',
      items: ct.slice(0, TOP).map((s) => ({ title: s.fullName, meta: 'Khóa và hồ sơ đều chưa có trường', open: { page: 'hoc-vien', args: { action: 'sua', id: s.id } } })), cta: { label: 'Mở danh sách', link: { page: 'hoc-vien', args: { truong: 'chua' } } }, more: { page: 'hoc-vien', args: { truong: 'chua' } } });

    // Người đã có lịch học nằm ở mục trên, không nhắc hai lần.
    // 8) Hồ sơ mới tiếp nhận / chờ bổ sung (gồm cả học viên tự đăng ký qua biểu mẫu công khai)
    const files = await this.prisma.student.findMany({ where: { status: { in: ['Mới tiếp nhận', 'Chờ bổ sung'] }, participants: { none: {} }, sessions: { none: {} } }, orderBy: { id: 'desc' }, take: 100, select: { id: true, fullName: true, phone: true, status: true, data: true } });
    sections.push({ key: 'intake', title: 'Hồ sơ mới cần tiếp nhận', tone: 'info', count: files.length, hint: 'Tick "Hồ sơ đã đủ" và chuyển sang Đang học. Học viên tự đăng ký qua biểu mẫu được đánh dấu.',
      items: files.slice(0, TOP).map((s) => ({ title: s.fullName, meta: `${s.status}${s.phone ? ' · ' + s.phone : ''}${(s.data as any)?.source === 'dang-ky-online' ? ' · tự đăng ký online' : ''}`, open: { page: 'hoc-vien', args: { action: 'sua', id: s.id } } })), cta: { label: 'Mở danh sách học viên', link: { page: 'hoc-vien', args: { status: 'Mới tiếp nhận' } } } });

    const ordered = orderSections(sections);
    return { today, total: inboxTotal(ordered), sections: ordered };
  }

  private stepCache = new Map<number, { at: number; v: Record<string, number> }>();
  /**
   * Số việc đang chờ ở từng bước của người sắp lịch (hiện thành badge trên các tab Chờ xếp). Cùng cách đếm với danh sách của từng trang.
   * Nhớ 20 giây để không tính lại ở mọi lần mở trang.
   */
  async stepCounts(u: AuthUser): Promise<Record<string, number>> {
    const hit = this.stepCache.get(u.accountId); if (hit && Date.now() - hit.at < 20_000 && process.env.NODE_ENV !== 'test') return hit.v;
    const v: Record<string, number> = { 'duyet-ly-thuyet': 0, 'hoc-som': 0, 'xep-san-tho': 0, 'xep-thuc-hanh': 0, 'xep-ruoc': 0, 'hoc-vien': 0, 'tien-do': 0, 'lich-hoc': 0 };
    const [th, ts, q, pk] = await Promise.all([
      this.theory.pending().catch(() => ({ enabled: false, items: [] as any[] })),
      this.practice.theoryStudents(u).catch(() => ({ items: [] as any[] })),
      this.practice.queue(u, {}).catch(() => ({ items: [] as any[] })),
      this.pickup.list(u).catch(() => ({ items: [] as any[] })),
    ]);
    v['duyet-ly-thuyet'] = th.enabled ? (th.items as any[]).length : 0;
    v['hoc-som'] = ((ts as any).items as any[]).filter((x) => !x.early).length;
    const qi = (q as any).items as any[];
    v['xep-thuc-hanh'] = qi.filter((x) => (x.needs?.length ?? 0) > 0).length;
    v['xep-san-tho'] = qi.filter((x) => x.sanTho && !x.sanTho.complete && x.sanTho.want !== 'no' && !x.sanTho.thoi && Math.ceil(x.sanTho.min - x.sanTho.done - 1e-9) - (x.sanTho.upcoming ?? 0) > 0).length;
    v['xep-ruoc'] = ((pk as any).items as any[]).filter((x) => !x.planned && x.chieu !== 've' && !x.tuLo).length;
    // các tab khác: hồ sơ mới cần tiếp nhận, học viên đủ nội dung chờ chuyển thi, buổi đã dạy giáo viên chưa báo cáo
    const { date: today, minutes: nowMin } = nowVN();
    const [intake, exam, past] = await Promise.all([
      this.prisma.student.count({ where: { status: { in: ['Mới tiếp nhận', 'Chờ bổ sung'] } } }),
      this.examReady().catch(() => []),
      this.prisma.session.findMany({ where: { type: 'Thực hành', date: { gte: dateToDb(addDays(today, -14)), lte: dateToDb(today) }, attendance: { none: {} } }, take: 120, select: { date: true, endTime: true, type: true, category: true } }),
    ]);
    v['hoc-vien'] = intake; v['tien-do'] = exam.length;
    v['lich-hoc'] = (past as any[]).filter((s) => needsTeacherReport(s) && (dbToDate(s.date) < today || (/^\d{2}:\d{2}$/.test(s.endTime ?? '') && +s.endTime.slice(0, 2) * 60 + +s.endTime.slice(3) <= nowMin))).length;
    this.stepCache.set(u.accountId, { at: Date.now(), v });
    return v;
  }

  private examCache: { at: number; list: { id: number; name: string; license: string }[] } | null = null;
  /** Học viên đang học đã đủ mọi nội dung bắt buộc (lưu tạm 60 giây vì phải tính tiến độ từng người). */
  private async examReady() {
    if (this.examCache && Date.now() - this.examCache.at < (process.env.NODE_ENV === 'test' ? 0 : 60_000)) return this.examCache.list;
    const rows = await this.prisma.student.findMany({ where: { status: 'Đang học' }, orderBy: { id: 'desc' }, take: 150, select: { id: true, fullName: true, licenseClass: true } });
    const list: { id: number; name: string; license: string }[] = [];
    for (const s of rows) {
      const p = await this.progress.forStudent(s.id).catch(() => null);
      if (p && p.rows.length && !curriculumReasons(p.items, true).length) list.push({ id: s.id, name: s.fullName, license: s.licenseClass ?? '' });
    }
    this.examCache = { at: Date.now(), list };
    return list;
  }

  /** Nhắc giáo viên báo cáo/điểm danh một buổi (mỗi buổi tối đa một lần mỗi ngày). */
  async remindTeacher(u: AuthUser, sessionId: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, include: { student: { select: { fullName: true } }, participants: { where: { kind: 'participant' }, select: { student: { select: { fullName: true } } } }, teacher: { select: { fullName: true } } } });
    if (!s) throw new NotFoundException('Không tìm thấy buổi học.');
    if (!s.teacherId) throw new ForbiddenException('Buổi này chưa có giáo viên để nhắc.');
    const t = remindText({ date: dbToDate(s.date), start: s.startTime, end: s.endTime, dat: s.category === 'duong_truong', students: [s.student?.fullName, ...s.participants.map((p) => p.student?.fullName)].filter(Boolean) as string[] });
    const sent = await this.notify.send('giao_vien', s.teacherId, 'reminder', t.title, t.message, `inbox-remind-${s.id}-${nowVN().date}`);
    if (sent) await this.audit.log(u, 'update', 'viec-hom-nay', s.id, `Nhắc ${s.teacher?.fullName ?? 'giáo viên'} báo cáo buổi ${dbToDate(s.date)}`);
    return { message: sent ? `Đã nhắc ${s.teacher?.fullName ?? 'giáo viên'}.` : `Hôm nay đã nhắc ${s.teacher?.fullName ?? 'giáo viên'} về buổi này rồi.` };
  }
}

@Controller('inbox')
@OfficeOnly()
export class InboxController {
  constructor(private s: InboxService) {}
  @Get() get(@CurrentUser() u: AuthUser) { return this.s.get(u); }
  @Post('remind-teacher/:sessionId') remind(@CurrentUser() u: AuthUser, @Param('sessionId', ParseIntPipe) id: number) { return this.s.remindTeacher(u, id); }
}
