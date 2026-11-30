import Link from 'next/link';
import type { AnchorHTMLAttributes } from 'react';
import { isNativeHref } from '@/lib/native-pages';

/** Liên kết trong khu quản lý: trang đã viết bằng Next.js chuyển trang tức thì (client), trang còn lại tải bình thường. */
export function AppLink({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return isNativeHref(href) ? <Link href={href} {...rest} /> : <a href={href} {...rest} />;
}
