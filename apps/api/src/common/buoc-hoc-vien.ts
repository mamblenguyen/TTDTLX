/**
 * "Đang ở bước nào, cần làm gì tiếp" của một hồ sơ: chỉ để HIỂN THỊ cho nhân viên trên trang hồ sơ.
 * Không quyết định việc gửi tin và không đổi dữ liệu.
 */
export const BUOC = ['Nhận hồ sơ', 'Đóng học phí', 'Lý thuyết', 'Thực hành', 'Dự thi', 'Nhận bằng'] as const;
export interface BuocIn {
  status: string; phone: string; license: string; daDongDot1: boolean; conNo: boolean;
  /** Hạng này học lý thuyết theo lịch cố định. */ coLyThuyet: boolean; daXepLyThuyet: boolean; xongLyThuyet: boolean; hinhThuc: string;
  /** Đã có buổi học bất kỳ (kể cả sắp tới). */ coLich: boolean; buoiToi: { ngay: string; gio: string; loai: string } | null;
  /** Nội dung bắt buộc còn thiếu. */ thieuOnline: boolean; thieuThucHanh: string[]; thieuKhac: string[];
  coKhoa: boolean; bangVe: boolean;
}
export interface BuocNut { nhan: string; page: string; args?: Record<string, string | number>; /** Chỉ hiện với người có quyền mục này. */ quyen?: string }
export interface Buoc { so: number; ten: string; viec: string; giai: string; nut: BuocNut | null; canLam: boolean }
const dmy = (d: string) => d.split('-').reverse().join('/');

export function buocHocVien(id: number, i: BuocIn): Buoc {
  const b = (so: number, viec: string, giai: string, nut: BuocNut | null, canLam = !!nut): Buoc => ({ so, ten: BUOC[so - 1], viec, giai, nut, canLam });
  const sua: BuocNut = { nhan: 'Sửa hồ sơ', page: 'hoc-vien', args: { action: 'sua', id } };
  if (['Bảo lưu', 'Nghỉ', 'Lưu trữ'].includes(i.status)) return b(1, `Hồ sơ đang "${i.status}"`, 'Không cần làm gì cho tới khi học viên học lại.', null);
  if (i.status === 'Đã cấp GPLX') return b(6, 'Đã hoàn tất', 'Học viên đã nhận bằng.', null);
  if (i.status === 'Đã thi đạt') return i.bangVe ? b(6, 'Báo học viên đến nhận bằng', 'Bằng đã về trung tâm. Học viên nhận xong thì ghi số bằng vào hồ sơ.', sua) : b(6, 'Chờ bằng về', 'Khi bằng về, mở mục "Điều kiện dự thi" bên dưới và ghi ngày nhận bằng.', null);
  if (i.status === 'Chờ thi') return b(5, 'Xếp vào đợt thi', 'Học viên đã đủ nội dung học, đang chờ lịch thi.', { nhan: 'Mở trang Sát hạch', page: 'sat-hach', quyen: 'sat-hach' }, true);
  if (!i.phone || !i.license) return b(1, `Bổ sung ${[!i.phone ? 'số điện thoại' : '', !i.license ? 'hạng đăng ký' : ''].filter(Boolean).join(' và ')}`, 'Thiếu thông tin này thì chưa cho vào học và chưa nhắn tin được.', sua);
  const chuaVao = i.status !== 'Đang học';
  if (!i.coLich && !i.xongLyThuyet && !i.daDongDot1) return b(2, 'Thu học phí đợt 1', 'Chưa ghi đã đóng đợt 1 thì học viên chưa nhận được tin mời học lý thuyết.', { nhan: 'Thu tiền', page: 'hoc-phi', args: { action: 'thu-tien', hoc_vien_id: id }, quyen: 'hoc-phi' }, true);
  if (chuaVao && i.coLich) return b(3, 'Chuyển hồ sơ sang "Đang học"', 'Học viên đã có lịch học. Chưa chuyển thì học viên không nhận đủ tin.', { nhan: 'Mở danh sách cần chuyển', page: 'tin-zalo', args: { tab: 'vao-hoc' } });
  if (i.coLyThuyet && !i.daXepLyThuyet && !i.xongLyThuyet) return i.hinhThuc
    ? b(3, 'Duyệt lịch lý thuyết', `Học viên đã chọn ${i.hinhThuc === 'online' ? 'học online' : 'học trực tiếp'}, chờ xếp lịch.`, { nhan: 'Duyệt lịch lý thuyết', page: 'duyet-ly-thuyet' })
    : b(3, 'Hỏi học viên chọn học online hay trực tiếp', 'Biết rồi thì chọn trong trang duyệt lịch lý thuyết.', { nhan: 'Chọn hình thức và xếp lịch', page: 'duyet-ly-thuyet' });
  if (chuaVao) return b(1, 'Duyệt hồ sơ cho vào học', 'Mở hồ sơ, chọn trạng thái "Đang học" và tick "Hồ sơ đã đủ".', sua);
  const toi = i.buoiToi ? `Buổi tới: ${i.buoiToi.loai} ${i.buoiToi.gio} ngày ${dmy(i.buoiToi.ngay)}.` : '';
  if (i.coLyThuyet && !i.xongLyThuyet) return b(3, 'Đang học lý thuyết', toi || 'Học viên đang học theo lịch.', null);
  if (!i.coKhoa) return b(4, 'Chọn khóa học cho hồ sơ', 'Chưa có khóa học nên hệ thống chưa tính được còn thiếu buổi nào.', sua);
  if (i.thieuThucHanh.length) return i.buoiToi
    ? b(4, 'Đang học thực hành', `${toi} Còn thiếu: ${i.thieuThucHanh.join('; ')}.`, null)
    : b(4, 'Xếp buổi thực hành', `Còn thiếu: ${i.thieuThucHanh.join('; ')}.`, { nhan: 'Xếp thực hành', page: 'xep-thuc-hanh', args: { plan: 1, ids: id } });
  if (i.thieuOnline) return b(3, 'Nhắc học viên học đủ giờ online', 'Các buổi khác đã đủ, còn thiếu giờ học online.', { nhan: 'Ghi nhận đã học đủ', page: 'tien-do', args: { action: 'xem', id } });
  if (i.thieuKhac.length) return b(4, 'Hoàn thành nội dung còn thiếu', i.thieuKhac.join('; ') + '.', { nhan: 'Xem tiến độ', page: 'tien-do', args: { action: 'xem', id } });
  return b(5, 'Chuyển sang "Chờ thi"', i.conNo ? 'Đã học đủ. Lưu ý: học viên còn nợ học phí.' : 'Học viên đã học đủ nội dung bắt buộc.', { nhan: 'Mở tiến độ để chuyển', page: 'tien-do', args: { action: 'xem', id } });
}
