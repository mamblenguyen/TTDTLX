/** Tailwind cho giao diện QLĐT. Preflight TẮT để các trang chưa chuyển vẫn giữ nguyên giao diện cũ (CSS thuần trong public/legacy). */
module.exports = {
  content: ['./lib/qldt/**/*.ts', './app/**/*.{ts,tsx}', './public/legacy/js/**/*.js'],
  corePlugins: { preflight: false },
  theme: { extend: {} },
  plugins: [],
};
