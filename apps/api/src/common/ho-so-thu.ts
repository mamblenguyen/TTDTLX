/** Hồ sơ thử (data.hoSoThu = true): loại khỏi số liệu Tổng quan và tổng Học phí để dữ liệu thử không lẫn học viên thật. */
export async function hoSoThuIds(prisma: { student: { findMany: (a: any) => Promise<{ id: number }[]> } }): Promise<number[]> {
  return (await prisma.student.findMany({ where: { data: { path: '$.hoSoThu', equals: true } }, select: { id: true } })).map((r) => r.id);
}
