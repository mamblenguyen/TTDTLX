/** API được proxy qua cùng origin để cookie đăng nhập (httpOnly) hoạt động không cần CORS. */
const API = process.env.API_URL || 'http://localhost:4000';
// NEXT_DIST_DIR: cho phép build/chạy một bản riêng (vd. kiểm thử giao diện) mà không đè thư mục .next đang dùng.
module.exports = { reactStrictMode: true, distDir: process.env.NEXT_DIST_DIR || '.next', async rewrites() { return [{ source: '/api/:path*', destination: `${API}/api/:path*` }]; } };
