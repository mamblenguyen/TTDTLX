import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from '../common/progress.service';
import { TestEnvService } from '../common/test-env.service';
import { ZaloQueueService } from '../common/zalo-queue.service';
import { testAllowsHv } from '../common/test-env';
import { hvIdOf } from '../common/n8n-api';
import { laHangA } from '../common/pham-vi-gui';
import { ACTIVE_FOR_TRAINING } from '../common/constants';
import { daysBetween } from '../common/n8n-jobs';
import { duSanTho, mienSanTho } from '../common/san-tho-dat';
import { lastAnswerAt } from '../common/week-streak';
import { dateToDb, nowVN } from '../common/time';
import type { QueueItem } from '../common/zalo-queue';

export const KEY_SA_HINH = 'bao-tay-sa-hinh-', KEY_CAM_UNG = 'bao-tay-cam-ung-', KEY_CHUA_CHON = 'bao-tay-chua-chon-';
/** Được mời từ bấy nhiêu ngày trước mà vẫn chưa chọn buổi nào: hai tuần liền. */
const HAI_TUAN = 14;
const TEN_MOI: Record<string, string> = { moi_san_tho: 'sân thô', moi_dat: 'DAT', moi_san_tho_hoac_dat: 'sân thô hoặc DAT' };
const vnDate = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

/**
 * Việc "Cần báo Zalo" do nhân viên TỰ QUYẾT ĐỊNH (n8n không bao giờ tự gửi): có thể mời học sa hình, cảm ứng; được mời hai tuần liền mà chưa chọn lịch.
 * Chạy mỗi sáng khi n8n lấy việc thật. Mỗi việc tạo một lần cho một học viên; việc còn chờ mà không cần nữa thì tự gỡ.
 */
@Injectable()
export class BaoTayService {
  private log = new Logger('BaoTay');
  constructor(private prisma: PrismaService, private progress: ProgressService, private testEnv: TestEnvService, private hangDoi: ZaloQueueService) {}

  async doiSoat(today = nowVN().date): Promise<void> {
    const env = await this.testEnv.get();
    const rows = (await this.prisma.student.findMany({ where: { status: { in: ACTIVE_FOR_TRAINING } }, select: { id: true, licenseClass: true, onlineHours: true, data: true } })).filter((s) => !laHangA(s.licenseClass) && testAllowsHv(env, hvIdOf(s.id)));
    if (!rows.length) return;
    const ids = rows.map((s) => s.id), keys = new Map<number, { key: string; cho: boolean; at: string }[]>();
    for (const t of await this.prisma.zaloTask.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, status: true, items: true } }))
      for (const x of (Array.isArray(t.items) ? t.items : []) as unknown as QueueItem[]) if (x?.type === 'bao_tay') keys.set(t.studentId, [...(keys.get(t.studentId) ?? []), { key: String(x.key), cho: t.status === 'pending', at: x.at }]);
    await this.saHinh(rows, keys, today).catch((e) => this.log.warn('Sa hình: ' + (e?.message ?? e)));
    await this.chuaChon(ids, keys, today).catch((e) => this.log.warn('Chưa chọn lịch: ' + (e?.message ?? e)));
  }

  /** Đủ 4 buổi sân thô (hoặc được miễn và đã xong lý thuyết): nhân viên có thể mời học sa hình. Hạng nâng không có sân thô, sa hình: xong lý thuyết và đủ 120 giờ thì có thể mời học cảm ứng. */
  private async saHinh(rows: { id: number; onlineHours: unknown; data: unknown }[], keys: Map<number, { key: string; cho: boolean }[]>, today: string) {
    const daHoc = new Set<number>(), daSaHinh = new Set<number>(), daCamUng = new Set<number>();
    for (const s of await this.prisma.session.findMany({ where: { OR: [{ type: 'Thực hành', category: 'san_tho', date: { lte: dateToDb(today) } }, { type: 'Thực hành', category: 'sa_hinh' }, { type: 'Mô phỏng', category: { startsWith: 'cam_ung' } }] }, select: { type: true, category: true, studentId: true, participants: { where: { kind: 'participant' }, select: { studentId: true } } } })) {
      const vao = s.type === 'Mô phỏng' ? daCamUng : s.category === 'sa_hinh' ? daSaHinh : daHoc;
      for (const id of [...(s.studentId ? [s.studentId] : []), ...s.participants.map((p) => p.studentId)]) vao.add(id);
    }
    const xet = rows.filter((s) => daHoc.has(s.id) || mienSanTho(s.data) || Number(s.onlineHours) > 0 || keys.get(s.id)?.some((k) => k.cho));
    for (let i = 0; i < xet.length; i += 8) await Promise.all(xet.slice(i, i + 8).map(async (s) => {
      const items = (await this.progress.forStudent(s.id))?.items ?? [], lay = (l: string) => items.find((x) => x.row.loai === l), co = keys.get(s.id) ?? [];
      const sh = lay('sa_hinh'), cu = lay('cam_ung'), st = lay('san_tho'), lt = lay('ly_thuyet'), onl = lay('ly_thuyet_online'), mien = mienSanTho(s.data);
      const thieuSh = !!sh && !sh.ok && !daSaHinh.has(s.id), thieuCu = !!cu && !cu.ok && !daCamUng.has(s.id);
      if (!thieuSh && co.some((k) => k.cho && k.key.startsWith(KEY_SA_HINH))) await this.hangDoi.goBaoTay(s.id, KEY_SA_HINH, 'Học viên đã có buổi sa hình');
      if (!thieuCu && co.some((k) => k.cho && k.key.startsWith(KEY_CAM_UNG))) await this.hangDoi.goBaoTay(s.id, KEY_CAM_UNG, 'Học viên đã có buổi cảm ứng');
      const toi = st && !mien ? duSanTho(st) : (!lt || lt.ok) && (!onl || onl.ok);
      if (!toi || co.some((k) => k.key.startsWith(KEY_SA_HINH))) return;
      if (thieuSh) return this.hangDoi.baoTay(s.id, { title: 'Học sa hình', key: KEY_SA_HINH + s.id, ly_do: 'Có thể mời học sa hình',
        message: `${st && !mien ? `Bạn đã học đủ ${st.row.so_luong} buổi sân thô. ` : ''}Bạn có thể học sa hình${thieuCu ? ` và cảm ứng sa hình (cảm ứng cần đủ ${cu!.row.so_luong} giờ trước khi thi)` : ''}. Bạn nhắn lại thời gian rảnh để trung tâm xếp lịch nhé.` });
      if (thieuCu && !co.some((k) => k.key.startsWith(KEY_CAM_UNG))) return this.hangDoi.baoTay(s.id, { title: 'Học cảm ứng sa hình', key: KEY_CAM_UNG + s.id, ly_do: 'Có thể mời học cảm ứng',
        message: `Bạn cần học đủ ${cu!.row.so_luong} giờ cảm ứng sa hình trước khi thi. Bạn nhắn lại thời gian rảnh để trung tâm xếp lịch nhé.` });
    }));
  }

  /** Được mời chọn lịch sân thô / DAT hai tuần liền mà chưa chọn buổi nào: nhân viên hỏi. Mỗi đợt không chọn một việc; học viên chọn lịch thì gỡ. */
  private async chuaChon(ids: number[], keys: Map<number, { key: string; cho: boolean; at: string }[]>, today: string) {
    const moi = new Map<number, { kind: string; sentAt: Date }[]>();
    for (const j of await this.prisma.n8nJob.findMany({ where: { ok: true, studentId: { in: ids }, kind: { in: Object.keys(TEN_MOI) } }, orderBy: { sentAt: 'asc' }, select: { studentId: true, kind: true, sentAt: true } })) moi.set(j.studentId, [...(moi.get(j.studentId) ?? []), j]);
    for (const id of new Set([...moi.keys(), ...[...keys].filter(([, v]) => v.some((k) => k.cho && k.key.startsWith(KEY_CHUA_CHON))).map(([k]) => k)])) {
      const ds = moi.get(id) ?? [], co = keys.get(id) ?? [], dangCho = co.find((k) => k.cho && k.key.startsWith(KEY_CHUA_CHON));
      if (!dangCho && (ds.length < 2 || daysBetween(vnDate(ds[0].sentAt), today) < HAI_TUAN)) continue;
      const tu = await lastAnswerAt(this.prisma, id);
      if (dangCho && tu && tu.getTime() > Date.parse(dangCho.at)) { await this.hangDoi.goBaoTay(id, KEY_CHUA_CHON, 'Học viên đã chọn lịch'); continue; }
      const chua = ds.filter((j) => !tu || j.sentAt > tu);
      if (dangCho || chua.length < 2 || daysBetween(vnDate(chua[0].sentAt), today) < HAI_TUAN) continue;
      const key = `${KEY_CHUA_CHON}${id}-${vnDate(chua[0].sentAt).replace(/-/g, '')}`;
      if (co.some((k) => k.key === key)) continue;
      await this.hangDoi.baoTay(id, { title: 'Chọn lịch học', key, ly_do: 'Chưa chọn lịch', message: `Trung tâm đã mời bạn chọn lịch học ${TEN_MOI[chua[chua.length - 1].kind]} nhưng chưa thấy bạn chọn. Bạn cần trung tâm xếp lịch giúp hay muốn học vào thời gian khác? Bạn nhắn lại nhé.` });
    }
  }
}
