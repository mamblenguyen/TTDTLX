/**
 * Chuẩn bị môi trường e2e: BẮT BUỘC dùng DATABASE_URL_TEST (tên database kết thúc bằng "_test" và khác DATABASE_URL).
 * Import file này TRƯỚC mọi import khác của ứng dụng để Prisma đọc đúng chuỗi kết nối.
 */
import '../src/env';

function dbName(url: string) { return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')); }

const test = process.env.DATABASE_URL_TEST;
if (!test) throw new Error('Thiếu DATABASE_URL_TEST trong .env – test e2e không chạy lên database chính.');
if (!/_test$/.test(dbName(test))) throw new Error('DATABASE_URL_TEST phải trỏ tới database có tên kết thúc bằng "_test".');
if (process.env.DATABASE_URL && dbName(process.env.DATABASE_URL) === dbName(test)) throw new Error('DATABASE_URL_TEST trùng database chính.');
process.env.DATABASE_URL = test;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e-secret';
// File giấy tờ do test tải lên nằm ngoài thư mục dự án.
process.env.UPLOAD_DIR = require('path').join(require('os').tmpdir(), 'ttdtlx-e2e-uploads');

export const TEST_DB = dbName(test);
