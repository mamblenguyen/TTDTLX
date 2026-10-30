import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Thông báo trong hệ thống (có khóa nguồn để không gửi trùng). Email/SMS/Zalo nối thêm ở lớp gửi ngoài. */
@Injectable()
export class NotifyService {
  constructor(private prisma: PrismaService) {}
  async send(role: 'admin' | 'giao_vien' | 'sap_lich' | 'hoc_vien', id: number, type: string, title: string, message: string, sourceKey: string) {
    try {
      await this.prisma.notification.create({ data: { recipientRole: role, recipientId: id, notificationType: type, title: title.slice(0, 255), message, sourceKey: sourceKey.slice(0, 191) } });
    } catch (e: any) { if (e?.code !== 'P2002') throw e; /* đã gửi */ }
  }
}
