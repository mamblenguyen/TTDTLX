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
module.exports = { reactStrictMode: true, poweredByHeader: false, distDir: process.env.NEXT_DIST_DIR || '.next', async rewrites() { return { beforeFiles: [{ source: '/admin/sw.js', destination: '/assets/sw.js' }, { source: '/admin/manifest.webmanifest', destination: '/assets/manifest.webmanifest' }], afterFiles: [{ source: '/api/:path*', destination: `${API}/api/:path*` }, { source: '/favicon.ico', destination: '/assets/icons/icon-192.png' }], fallback: [] }; },
  /** PWA: service worker không được đệm (luôn nạp bản mới); manifest đúng kiểu nội dung. */
  async headers() { return [{ source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] }, { source: '/admin/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Content-Type', value: 'application/javascript; charset=utf-8' }] }, { source: '/admin/manifest.webmanifest', headers: [{ key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' }, { key: 'Cache-Control', value: 'public, max-age=3600' }] }]; },
  /** Giao diện cũ (React) đã bỏ: mọi đường dẫn ngoài /admin chuyển sang giao diện QLDT mới tại /admin. */
  async redirects() { return [{ source: '/login', destination: '/admin/dang-nhap', permanent: false }, { source: '/', destination: '/admin', permanent: false }, { source: '/:slug((?!admin|api|_next|assets|favicon)[^/]+)/:rest*', destination: '/admin/:slug', permanent: false }, { source: '/:slug((?!admin|api|_next|assets|favicon)[^/]+)', destination: '/admin/:slug', permanent: false }]; } };
