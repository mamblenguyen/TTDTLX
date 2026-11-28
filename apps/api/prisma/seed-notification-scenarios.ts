/**
 * Dữ liệu mẫu cho màn "Tình trạng gửi thông báo": đủ các tình huống Push / Zalo / báo tay để xem giao diện và thử nghiệm.
 * Chạy: npm run seed:notify -w apps/api   (cần DATABASE_URL). Chạy lại được nhiều lần: mỗi tình huống có khóa nguồn riêng nên không sinh trùng.
 * Học viên và giáo viên lấy từ dữ liệu demo đã có (theo họ tên); thiếu người nào thì bỏ qua tình huống đó.
 */
import '../src/env';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

type Who = { role: 'hoc_vien' | 'giao_vien' | 'sap_lich'; name?: string };
interface Scenario {
  key: string; who: Who; type: string; title: string; message: string; minutesAgo: number; read?: boolean;
  delivery: { channel: 'push' | 'zalo' | 'zalo_manual'; status: 'sent' | 'failed' | 'no_subscription' | 'queued'; deviceCount?: number; error?: string; readMinutesAgo?: number };
  zaloTaskReason?: 'channel' | 'no_push' | 'stale_push' | 'zns_failed';
}

const STUDENT_A = 'Lê Thị Ngọc Dung', STUDENT_B = 'Mai Thị Trúc Phương', STUDENT_C = 'Nguyễn Phú Toàn';
const SCENARIOS: Scenario[] = [
  { key: 'demo-notify-new-schedule-read', who: { role: 'hoc_vien', name: STUDENT_A }, type: 'schedule', title: 'Đã xếp lịch thực hành sa hình', message: '2026-11-28 09:00–10:30 · GV Thầy Lập · Xe 84A-900.11', minutesAgo: 60, read: true, delivery: { channel: 'push', status: 'sent', deviceCount: 1, readMinutesAgo: 30 } },
  { key: 'demo-notify-reminder-unread', who: { role: 'hoc_vien', name: STUDENT_B }, type: 'reminder', title: 'Nhắc lịch học ngày mai', message: 'B2-K27-11/2026 · 08:00–10:00 · Quy tắc giao thông đường bộ', minutesAgo: 240, delivery: { channel: 'push', status: 'sent', deviceCount: 1 } },
  { key: 'demo-notify-changed-no-push', who: { role: 'hoc_vien', name: STUDENT_B }, type: 'schedule', title: 'Lịch học đã thay đổi', message: 'Chuyển từ 2026-11-28 13:00 sang 2026-11-29 14:00–15:30.', minutesAgo: 60, delivery: { channel: 'push', status: 'no_subscription', error: 'Chưa đăng ký thông báo đẩy.' } },
  { key: 'demo-notify-absence-push-failed', who: { role: 'hoc_vien', name: STUDENT_B }, type: 'attendance', title: 'Thông báo vắng học', message: 'B2-K27-11/2026 · 2026-11-25 07:30–09:30 · Vắng. Liên hệ trung tâm nếu cần học bù.', minutesAgo: 120, delivery: { channel: 'push', status: 'failed', error: 'Thiết bị từ chối hoặc subscription hết hạn.' } },
  { key: 'demo-notify-debt-zalo-sent', who: { role: 'hoc_vien', name: STUDENT_A }, type: 'debt', title: 'Nhắc học phí còn thiếu', message: 'Bạn còn 2.000.000 VNĐ học phí chưa hoàn tất.', minutesAgo: 60, delivery: { channel: 'zalo', status: 'sent' } },
  { key: 'demo-notify-installment-zalo-failed', who: { role: 'hoc_vien', name: STUDENT_C }, type: 'installment', title: 'Nhắc hạn đóng học phí', message: 'Đợt học phí đến hạn ngày 2026-11-27 còn 1.500.000 VNĐ.', minutesAgo: 60, delivery: { channel: 'zalo', status: 'failed', error: 'Mẫu ZNS hoặc số điện thoại không hợp lệ.' } },
  { key: 'demo-notify-manual-queued', who: { role: 'hoc_vien', name: STUDENT_C }, type: 'schedule', title: 'Lịch thực hành mới cần xác nhận', message: '2026-11-29 15:30–17:00 · Vui lòng xác nhận với trung tâm.', minutesAgo: 180, delivery: { channel: 'zalo_manual', status: 'queued', error: 'Không có Push; Zalo tự động chưa gửi được.' }, zaloTaskReason: 'no_push' },
  { key: 'demo-notify-teacher-new-session', who: { role: 'giao_vien', name: 'Thầy Dũng' }, type: 'schedule', title: 'Lịch dạy mới', message: 'B2-K27-11/2026 · 2026-11-27 08:00–10:00 · Phòng 201', minutesAgo: 60, delivery: { channel: 'push', status: 'no_subscription', error: 'Chưa đăng ký thông báo đẩy.' } },
  { key: 'demo-notify-teacher-leave-approved', who: { role: 'giao_vien', name: 'Thầy Lập' }, type: 'leave', title: 'Đăng ký lịch nghỉ đã được duyệt', message: '2026-11-30 13:00–17:00', minutesAgo: 30, delivery: { channel: 'push', status: 'sent', deviceCount: 1 } },
  { key: 'demo-notify-booking-pending', who: { role: 'sap_lich' }, type: 'request', title: 'Học viên đề nghị đổi giờ thực hành', message: `${STUDENT_A}: 2026-11-28 09:00 → 2026-11-29 15:30`, minutesAgo: 30, delivery: { channel: 'push', status: 'no_subscription', error: 'Chưa đăng ký thông báo đẩy.' } },
];

async function recipient(who: Who): Promise<number | null> {
  if (who.role === 'sap_lich') return 0;                                                   // gửi chung cho Sắp lịch
  if (who.role === 'hoc_vien') return (await prisma.student.findFirst({ where: { fullName: who.name }, select: { id: true } }))?.id ?? null;
  return (await prisma.staff.findFirst({ where: { fullName: who.name, role: 'giao_vien' }, select: { id: true } }))?.id ?? null;
}

async function main() {
  let created = 0, skipped = 0;
  for (const s of SCENARIOS) {
    const id = await recipient(s.who);
    if (id === null) { skipped++; console.log(`Bỏ qua "${s.key}": không có ${s.who.name ?? s.who.role} trong dữ liệu.`); continue; }
    if (await prisma.notification.findUnique({ where: { sourceKey: s.key }, select: { id: true } })) { skipped++; continue; }   // đã có
    const at = ago(s.minutesAgo);
    const n = await prisma.notification.create({ data: { recipientRole: s.who.role, recipientId: id, notificationType: s.type, title: s.title, message: s.message, sourceKey: s.key, isRead: !!s.read, createdAt: at } });
    const d = s.delivery;
    await prisma.notificationDelivery.create({ data: { notificationId: n.id, recipientRole: s.who.role, recipientId: id, notificationType: s.type, channel: d.channel, status: d.status, title: s.title, message: s.message, sourceKey: s.key, error: d.error ?? null, deviceCount: d.deviceCount ?? 0, readAt: d.readMinutesAgo ? ago(d.readMinutesAgo) : null, createdAt: at } });
    if (s.zaloTaskReason && s.who.role === 'hoc_vien') {
      const st = await prisma.student.findUnique({ where: { id }, select: { ownerId: true, branchId: true } });
      const item = { at: at.toISOString(), key: s.key, type: s.type, title: s.title, message: s.message };
      const open = await prisma.zaloTask.findFirst({ where: { studentId: id, status: 'pending' } });
      if (open) await prisma.zaloTask.update({ where: { id: open.id }, data: { items: [...(Array.isArray(open.items) ? (open.items as any[]) : []), item] as any } });
      else await prisma.zaloTask.create({ data: { studentId: id, ownerId: st?.ownerId ?? 0, branchId: st?.branchId ?? 0, reason: s.zaloTaskReason, items: [item] as any } });
    }
    created++;
  }
  console.log(`Đã tạo ${created} tình huống thông báo mẫu, bỏ qua ${skipped}.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
