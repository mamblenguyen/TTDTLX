'use client';

import { Button } from '@/components/ui/Button';

/** Nút in trang hiện tại. */
export function PrintButton({ children = 'In' }: { children?: string }) {
  return <Button variant="secondary" size="sm" onClick={() => window.print()} className="print:hidden">{children}</Button>;
}
