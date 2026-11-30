/** Tin nhắn gửi học viên kèm tài khoản đăng nhập (soạn sẵn để sao chép / mở Zalo gửi tay). */
export interface AccountInfo { site: string; url: string; name?: string; user: string; pass: string }

/** Thư mục hướng dẫn cài ứng dụng gửi kèm tin tài khoản. */
export const APP_GUIDE_URL = 'https://drive.google.com/drive/folders/1pIAOvHwuNaHYWNPu86gTaDE2N3XWyfK7';

export function buildAccountMessage({ site, url, name, user, pass }: AccountInfo): string {
  return [
    `Chào em${name ? ` ${name.trim()}` : ''},`,
    `${site || 'Trung tâm'} gửi em thông tin đăng nhập để em xem lịch học, tiến độ và học phí trên hệ thống của trung tâm:`,
    '',
    `• Địa chỉ đăng nhập: ${url}`,
    `• Tên đăng nhập: ${user}`,
    `• Mật khẩu: ${pass}`,
    '',
    `Để tiện theo dõi lịch học và nhận thông báo ngay trên điện thoại, em xem hướng dẫn cài ứng dụng tại đây nhé: ${APP_GUIDE_URL}`,
    '',
    'Em đăng nhập rồi vào mục “Cài đặt & Trợ giúp” để đổi mật khẩu cho an toàn, và vui lòng không chia sẻ mật khẩu cho người khác nhé.',
    'Nếu cần hỗ trợ, em cứ nhắn lại cho trung tâm. Chúc em học tập thật tốt!',
  ].join('\n');
}

/** Liên kết mở cuộc trò chuyện Zalo theo số điện thoại (0xxxxxxxxx → 84xxxxxxxxx); rỗng nếu số không hợp lệ. */
export function zaloLink(phone: string): string {
  const d = phone.replace(/\D+/g, '');
  const n = d.startsWith('84') ? d : d.startsWith('0') ? `84${d.slice(1)}` : d;
  return /^84\d{8,10}$/.test(n) ? `https://zalo.me/${n}` : '';
}

/** Ghi chú "chỉ hiện một lần" sau khi lưu học viên có mật khẩu tự sinh (lưu ở API dạng văn bản). */
const TAG = '[TK]';
export const encodeAccountNote = (a: { phone: string; user: string; pass: string; name: string }): string => `${TAG}${[a.phone, a.user, a.pass, a.name].join('\t')}`;
export function decodeAccountNote(text: string): { phone: string; user: string; pass: string; name: string } | null {
  if (!text.startsWith(TAG)) return null;
  const [phone = '', user = '', pass = '', name = ''] = text.slice(TAG.length).split('\t');
  return user && pass ? { phone, user, pass, name } : null;
}
