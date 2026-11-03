// Chỉ lấy các biến cấu hình giao diện từ .env ở gốc dự án (KHÔNG nạp DATABASE_URL, JWT_SECRET… vào tiến trình web).
try {
  const text = require('fs').readFileSync(require('path').resolve(__dirname, '../../.env'), 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(API_URL|SITE_NAME|NEXT_PUBLIC_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
} catch { /* không có .env: dùng mặc định */ }

/** API được proxy qua cùng origin để cookie đăng nhập (httpOnly) hoạt động không cần CORS. */
const API = process.env.API_URL || 'http://localhost:4000';
// NEXT_DIST_DIR: cho phép build/chạy một bản riêng (vd. kiểm thử giao diện) mà không đè thư mục .next đang dùng.
module.exports = { reactStrictMode: true, distDir: process.env.NEXT_DIST_DIR || '.next', async rewrites() { return [{ source: '/api/:path*', destination: `${API}/api/:path*` }, { source: '/favicon.ico', destination: '/favicon.svg' }]; },
  /** Giao diện cũ (React) đã bỏ: mọi đường dẫn ngoài /admin chuyển sang giao diện QLDT mới tại /admin. */
  async redirects() { return [{ source: '/login', destination: '/admin/dang-nhap', permanent: false }, { source: '/', destination: '/admin', permanent: false }, { source: '/:slug((?!admin|api|_next|legacy|favicon)[^/]+)/:rest*', destination: '/admin/:slug', permanent: false }, { source: '/:slug((?!admin|api|_next|legacy|favicon)[^/]+)', destination: '/admin/:slug', permanent: false }]; } };
