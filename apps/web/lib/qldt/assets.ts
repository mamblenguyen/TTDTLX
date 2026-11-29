/**
 * Đường dẫn tệp tĩnh kèm mã băm theo NỘI DUNG tệp (?v=…): đổi nội dung thì địa chỉ đổi, trình duyệt và service worker
 * không bao giờ dùng nhầm bản cũ dưới cùng một địa chỉ. Không cần nhớ tăng số phiên bản bằng tay.
 */
import { createHash } from 'crypto';
import { readFileSync, statSync } from 'fs';
import { join } from 'path';

const cache = new Map<string, { mtime: number; hash: string }>();
const FALLBACK = process.env.NEXT_BUILD_ID || process.env.npm_package_version || '1';

/** '/legacy/tw.css' → '/legacy/tw.css?v=ab12cd34'. Tệp không đọc được thì dùng mã dự phòng (không làm hỏng trang). */
export function assetUrl(publicPath: string): string {
  try {
    const file = join(process.cwd(), 'public', publicPath.replace(/^\/+/, '')), mtime = statSync(file).mtimeMs, hit = cache.get(file);
    if (hit && hit.mtime === mtime) return `${publicPath}?v=${hit.hash}`;
    const hash = createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 10);
    cache.set(file, { mtime, hash });
    return `${publicPath}?v=${hash}`;
  } catch { return `${publicPath}?v=${FALLBACK}`; }
}
