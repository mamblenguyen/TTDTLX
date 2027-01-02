import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { QueueItem, isTheoryTin } from './zalo-queue';
import { cleanTinText } from './tin-text';
import { nowVN } from './time';
import { paidAmount } from './student-rules';
import { scheduleBalance } from './fee-schedule';
import { LMS_TITLE, truongCuaKey } from './link-khoa';
import type { LinkKhoaService } from './link-khoa.service';
import type { TheoryService } from '../sessions/theory.service';

const num = (n: number) => Math.round(n).toLocaleString('en-US');

/**
 * Làm mới các tin trong hàng đợi "Cần báo Zalo" NGAY LÚC GỬI (n8n lấy việc, nhân viên bấm Sao chép hoặc Gửi ngay), vì nội dung được soạn từ lúc tạo tin:
 * - mọi link `localhost` → địa chỉ website công khai; số CCCD đủ 12 số → chỉ còn 4 số cuối;
 * - tin học phí: tính lại số nợ / số còn lại của đợt; hết nợ, hồ sơ "Mới tiếp nhận" hoặc chưa tới hạn đợt nào thì bỏ tin;
 * - tin lịch lý thuyết: lấy lại lịch từ hệ thống, chỉ liệt kê buổi CHƯA diễn ra, giờ đúng giờ buổi; không còn buổi nào thì bỏ tin.
 * - tin link học online gửi theo khóa: lấy lại link của trường hiện tại; học viên không còn ở khóa có trường thì bỏ tin; đang chờ cùng tin nhân viên bấm gửi thì giữ tin theo khóa.
 * Hàm trả về danh sách tin còn hiệu lực (có thể rỗng: việc đó nên chuyển "Bỏ qua").
 */
@Injectable()
export class TinLamMoiService {
  constructor(private prisma: PrismaService, private mref: ModuleRef) {}
  /** Lấy TheoryService lúc chạy (không import ở đầu file để tránh vòng phụ thuộc common ↔ sessions khi khởi tạo module). */
  private theory(): TheoryService {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { TheoryService: T } = require('../sessions/theory.service') as typeof import('../sessions/theory.service');
    return this.mref.get(T, { strict: false });
  }

  private linkKhoa(): LinkKhoaService {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LinkKhoaService: T } = require('./link-khoa.service') as typeof import('./link-khoa.service');
    return this.mref.get(T, { strict: false });
  }

  async lamMoi(studentId: number, items: QueueItem[]): Promise<QueueItem[]> {
    if (!items.length) return items;
    const needDb = items.some((x) => x.type === 'debt' || x.type === 'installment');
    const st = needDb ? await this.prisma.student.findUnique({ where: { id: studentId }, select: { status: true, tuitionTotal: true, feeSchedule: true, data: true } }) : null;
    let paid = -1; const paidNow = async () => { if (paid < 0) { const a = await this.prisma.payment.aggregate({ where: { studentId }, _sum: { amount: true }, _count: { _all: true } }), d = (st?.data as any) ?? {}; paid = paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy); } return paid; };
    const today = nowVN().date, out: QueueItem[] = []; let theoryMsg: { title: string; message: string } | null | undefined, theoryDone = false, theoryOut = false;
    const lms = items.some((x) => truongCuaKey(x.key)) ? await this.linkKhoa().noiDung(studentId).catch(() => undefined) : undefined;
    for (const x of items) {
      if (lms !== undefined && x.title === LMS_TITLE && (truongCuaKey(x.key) ? !lms : !!lms)) continue;
      let it: QueueItem = { ...x, title: cleanTinText(x.title), message: cleanTinText(x.message) };
      // Chỉ tin học phí do hệ thống tạo (khóa debt-… / installment-…); tin nhập tay hoặc tin khác giữ nguyên
      if (st && ((x.type === 'debt' && /^debt-/.test(x.key)) || (x.type === 'installment' && /^installment-/.test(x.key)))) {
        const total = Number(st.tuitionTotal), p = await paidNow(), rows = scheduleBalance(Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : [], p, today), manual = /^debt-manual-/.test(x.key);
        if (x.type === 'debt') {
          if (total <= p) continue;                                          // đã đóng đủ
          if (!manual) {
            if (st.status === 'Mới tiếp nhận') continue;                     // hồ sơ mới chưa nhắc học phí
            const dated = rows.filter((r) => r.date);
            if (dated.length && !dated.some((r) => r.remaining > 0 && r.date <= today)) continue;   // chưa tới hạn đợt nào
          }
          it = { ...it, message: it.message.replace(/còn nợ [\d.,]+ VNĐ/, `còn nợ ${num(total - p)} VNĐ`) };
        } else {
          const date = /Đợt hạn (\d{4}-\d{2}-\d{2})/.exec(x.message)?.[1], r = rows.find((y) => y.date === date);
          if (!r || r.remaining <= 0 || st.status === 'Mới tiếp nhận') continue;
          it = { ...it, message: `Đợt hạn ${r.date} còn ${num(r.remaining)} VNĐ.` };
        }
      } else if (lms && truongCuaKey(x.key)) {
        it = { ...it, message: cleanTinText(lms) };
      } else if (isTheoryTin(x)) {
        if (!theoryDone) { theoryMsg = await this.theory().lichConLai(studentId).catch(() => undefined); theoryDone = true; }
        if (theoryMsg === null) continue;                                    // hết buổi chưa diễn ra
        if (theoryMsg && theoryOut) continue;                                // nhiều tin lịch lý thuyết chờ cùng lúc: nội dung đều là lịch hiện tại, chỉ giữ một
        if (theoryMsg) theoryOut = true;
        if (theoryMsg) it = { ...it, title: theoryMsg.title, message: cleanTinText(theoryMsg.message) };
      }
      out.push(it);
    }
    return out;
  }
}
