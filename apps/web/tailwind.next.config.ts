import type { Config } from 'tailwindcss';

/** Cấu hình Tailwind chuẩn cho giao diện Next.js mới (preflight bật). Hệ cũ dùng tailwind.config.js riêng. */
const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './hooks/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        accent: '#ffc72c',
        brand: { DEFAULT: '#0d2b6b', hover: '#1a43a0', active: '#091f4d', soft: '#eaf0ff', ring: '#93c5fd' },
        danger: { DEFAULT: '#b32d2e', soft: '#fbe7e7' },
        success: { DEFAULT: '#116a39', soft: '#e6f5ec' },
      },
      fontFamily: { sans: ['var(--font-quicksand)', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
};
export default config;
