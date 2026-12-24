import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { AdminOnly, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isAdmin } from '../auth/access';
import { withNamedLock } from '../common/lock';
import { dbToDate } from '../common/time';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});

/** Xóa vĩnh viễn học viên nhập nhầm (chỉ quản trị): chỉ hồ sơ CHƯA có lịch sử đào tạo. Có bản sao đầy đủ vào lịch sử thay đổi trước khi xóa. */
@Injectable()
export class StudentDeleteService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Lý do chặn + số liệu dữ liệu sẽ mất. */
  async check(db: any, id: number) {
    const s = await db.student.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const d = dataOf(s);
    const blockers: string[] = [];
    const n = async (p: Promise<number>, label: string) => { const c = await p; if (c > 0) blockers.push(`${label} (${c})`); };
    await n(db.contract.count({ where: { studentId: id, status: 'signed' } }), 'Có hợp đồng đã ký');
    await n(db.attendance.count({ where: { studentId: id } }), 'Đã có điểm danh');
    await n(db.examResult.count({ where: { studentId: id } }), 'Đã có kết quả sát hạch');
    await n(db.studentFeedback.count({ where: { studentId: id } }), 'Đã có nhận xét buổi học');
    await n(Promise.all([db.document.count({ where: { ownerType: 'student', ownerId: id } }), db.privateFile.count({ where: { ownerType: 'student', ownerId: id } })]).then(([a, b]: number[]) => a + b), 'Đã tải lên tệp giấy tờ/ảnh');
    await n(db.sessionParticipant.count({ where: { studentId: id } }), 'Đã được xếp vào buổi học');
    const paidFees = await db.obligation.count({ where: { id: { in: (Array.isArray(d.extra_fees) ? d.extra_fees : []).map((f: any) => Number(f.id) || 0) }, settledAmount: { gt: 0 } } });
    if (paidFees > 0) blockers.push(`Phụ phí đã thu tiền (${paidFees})`);
    const pid = Number(d.person_id) || 0;
    if (pid) { const others = (await db.student.findMany({ where: { id: { not: id } }, select: { id: true, data: true } })).filter((o: any) => Number(dataOf(o).person_id) === pid).length; if (others > 0) blockers.push(`Có hồ sơ ghi danh khác dùng chung hồ sơ cá nhân (${others})`); }
    const payments = await db.payment.findMany({ where: { studentId: id }, orderBy: { id: 'asc' } });
    const counts = {
      payments: payments.length, paymentTotal: payments.reduce((a: number, p: any) => a + Number(p.amount), 0),
      requests: await db.request.count({ where: { studentId: id } }), contracts: await db.contract.count({ where: { studentId: id } }),
      account: await db.account.count({ where: { entityId: id, role: 'hoc_vien' } }), person: pid ? 1 : 0,
      openFees: await db.obligation.count({ where: { id: { in: (Array.isArray(d.extra_fees) ? d.extra_fees : []).map((f: any) => Number(f.id) || 0) }, status: 'open', settledAmount: 0 } }),
    };
    return { id, name: s.fullName, code: s.profileCode ?? '', status: s.status, blockers, counts, payments: payments.map((p: any) => ({ code: p.receiptCode, date: dbToDate(p.paidDate), amount: Number(p.amount) })) };
  }

  async preview(u: AuthUser, id: number) { return this.check(this.prisma, id); }

  async remove(u: AuthUser, id: number, b: any) {
    if (!isAdmin(u)) throw new BadRequestException('Chỉ quản trị viên được xóa hồ sơ.');
    if (String(b?.confirm ?? '') !== '1') fail('Cần tick xác nhận trước khi xóa.');
    return withNamedLock(this.prisma, 'student-save', async (tx: any) => {
      const lock = `dtlx-student-${id}`;
      if (Number((await tx.$queryRaw`SELECT GET_LOCK(${lock}, 5) AS l`)[0]?.l) !== 1) fail('Hệ thống đang xử lý hồ sơ này. Vui lòng thử lại.');
      try {
        const info = await this.check(tx, id);
        if (info.blockers.length) fail(`Không xóa được hồ sơ ${info.name}: ${info.blockers.join('; ')}. Hãy dùng "Lưu trữ" để giữ lịch sử.`);
        const s = await tx.student.findUnique({ where: { id } });
        const d = dataOf(s);
        // Bản sao đầy đủ vào lịch sử thay đổi TRƯỚC khi xóa
        const snapshot = {
          student: s, payments: await tx.payment.findMany({ where: { studentId: id } }), requests: await tx.request.findMany({ where: { studentId: id } }),
          contracts: await tx.contract.findMany({ where: { studentId: id } }), accounts: (await tx.account.findMany({ where: { entityId: id, role: 'hoc_vien' } })).map((a: any) => ({ ...a, passwordHash: undefined })),
          person: Number(d.person_id) ? await tx.person.findUnique({ where: { id: Number(d.person_id) } }) : null,
        };
        await this.audit.log(u, 'delete', 'hoc-vien', id, s.fullName, snapshot);
        await tx.request.deleteMany({ where: { studentId: id } });
        await tx.contract.deleteMany({ where: { studentId: id, status: { not: 'signed' } } });
        if (Number(d.person_id)) await tx.person.deleteMany({ where: { id: Number(d.person_id) } });
        await tx.account.deleteMany({ where: { entityId: id, role: 'hoc_vien' } });
        await tx.notification.deleteMany({ where: { recipientRole: 'hoc_vien', recipientId: id } });
        // Hủy công nợ phụ phí chưa thu
        const feeIds = (Array.isArray(d.extra_fees) ? d.extra_fees : []).map((f: any) => Number(f.id) || 0).filter(Boolean);
        if (feeIds.length) await tx.obligation.updateMany({ where: { id: { in: feeIds }, settledAmount: 0 }, data: { status: 'cancelled' } });
        await tx.payment.deleteMany({ where: { studentId: id } });
        await tx.zaloContact.updateMany({ where: { studentId: id }, data: { studentId: 0 } });   // gỡ Zalo ID để hồ sơ mới (cùng người) gắn lại được
        await tx.student.delete({ where: { id } });
        return { message: `Đã xóa vĩnh viễn hồ sơ ${s.fullName}. Bản sao được lưu trong lịch sử thay đổi.` };
      } finally { await tx.$queryRaw`SELECT RELEASE_LOCK(${lock}) AS l`; }
    });
  }
}

@Controller('students')
@StaffOnly()
@AdminOnly()
export class StudentDeleteController {
  constructor(private s: StudentDeleteService) {}
  @Get(':id/delete-preview') preview(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.preview(u, id); }
  @Post(':id/delete') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.remove(u, id, b); }
}
