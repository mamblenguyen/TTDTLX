'use client';

import { useSearchParams } from 'next/navigation';
import { Alert } from '@/components/ui/Alert';

/** Thông báo sau thao tác, truyền qua địa chỉ (?msg=…&type=error|success) như các trang cũ. */
export function Flash() {
  const q = useSearchParams(), msg = q.get('msg')?.trim();
  if (!msg) return null;
  return <Alert tone={q.get('type') === 'error' ? 'error' : 'success'}>{msg}</Alert>;
}
