/**
 * Ghép rước DAT: các hàm CHỈ ĐỌC dùng chung cho API 1 (việc nhóm chờ quá hạn) và API 6 (nhắc buổi học), tách riêng để N8nApiService
 * không phụ thuộc vòng vào GhepRuocDatService.
 */
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { TestEnv, testAllowsHv } from '../common/test-env';
import { hvIdOf } from '../common/n8n-api';
import { dbToDate } from '../common/time';
import { GHEP_RUOC_KEY, normalizeGhepRuoc, rideCode } from '../common/ghep-ruoc';

export const GHEP_RUOC_JOB = 'ghep_ruoc' as const;
export const CHO_GHEP_RUOC_JOB = 'cho_ghep_ruoc_qua_han' as const;
const dmy = (d: string) => d.split('-').reverse().join('/');
export const pointOut = (p: { code: string; name: string; address: string; area: string; province?: string; lat: number; lng: number; note: string }) => ({ ma: p.code, ten: p.name, dia_chi: p.address, tinh: p.province ?? '', khu_vuc: p.area, lat: p.lat, lng: p.lng, ghi_chu: p.note });

/** Rước đã xếp theo khóa "buổi:học viên" (API 6 nhắc buổi học ghi kèm giờ đón, điểm đón). */
export async function ridesForSessions(prisma: PrismaService, sessionIds: number[]): Promise<Map<string, { gio_don: string; diem_don: ReturnType<typeof pointOut> | null; ma_ghep: string }>> {
  const out = new Map<string, any>();
  if (!sessionIds.length) return out;
  for (const r of await prisma.datRide.findMany({ where: { sessionId: { in: sessionIds }, status: 'da_xep' }, include: { point: true } })) out.set(`${r.sessionId}:${r.studentId}`, { gio_don: r.gioDon, diem_don: r.point ? pointOut(r.point) : null, ma_ghep: rideCode(r.id) });
  return out;
}

/** API 1: báo NHÓM nhân viên các yêu cầu chờ ghép rước quá X giờ (một việc mỗi ngày; báo đã gửi qua API 2 thì không trả lại). */
export async function overdueRideJob(prisma: PrismaService, settings: SettingsService, env: TestEnv, ngay: string): Promise<any | null> {
  const cfg = normalizeGhepRuoc(await settings.get(GHEP_RUOC_KEY, null));
  if (!cfg.bat) return null;
  const rows = (await prisma.datRide.findMany({ where: { status: 'cho', createdAt: { lte: new Date(Date.now() - cfg.gioCanhBao * 3600e3) } }, include: { student: { select: { fullName: true, licenseClass: true } } }, orderBy: { id: 'asc' } })).filter((r) => testAllowsHv(env, hvIdOf(r.studentId)));
  if (!rows.length) return null;
  const code = `${CHO_GHEP_RUOC_JOB}:all:${ngay.replace(/-/g, '')}`;
  if (await prisma.n8nJob.findFirst({ where: { jobCode: code, ok: true }, select: { id: true } })) return null;
  const cac = rows.map((r) => ({ ma_ghep: rideCode(r.id), hv_id: hvIdOf(r.studentId), ho_ten: r.student.fullName, hang: r.student.licenseClass ?? '', vi_tri: r.viTri, ngay: r.ngay ? dbToDate(r.ngay) : null, khung: r.khung || null, cho_gio: Math.floor((Date.now() - r.createdAt.getTime()) / 3600e3) }));
  const tin = [`${env.enabled ? '(THỬ) ' : ''}Có ${cac.length} học viên chờ ghép rước DAT quá ${cfg.gioCanhBao} giờ chưa được xếp. Nhờ văn phòng xếp ở trang Ghép rước DAT:`,
    ...cac.map((c) => `• ${c.ho_ten}${c.hang ? ' (' + c.hang + ')' : ''}${c.vi_tri ? ' · ' + c.vi_tri : ''}${c.ngay ? ' · ' + dmy(c.ngay) : ''}${c.khung ? ' ' + c.khung : ''} · chờ ${c.cho_gio} giờ`)].join('\n');
  return { ma_viec: code, loai: CHO_GHEP_RUOC_JOB, doi_tuong: 'nhom', hv_id: '', ho_ten: 'Nhóm nhân viên', sdt: '', du_lieu: { so_hoc_vien: cac.length, tin_nhan: tin, cac_yeu_cau: cac } };
}
