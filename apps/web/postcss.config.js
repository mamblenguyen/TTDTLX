// PostCSS cho giao diện Next.js mới (app/, components/). Hệ cũ (public/legacy) vẫn do `npm run build:css` biên dịch bằng tailwind.config.js riêng.
module.exports = { plugins: { tailwindcss: { config: './tailwind.next.config.ts' }, autoprefixer: {} } };
