'use client';

import { useCallback, useState } from 'react';

/** Trạng thái mở/đóng của một khối (menu, ngăn kéo, hộp chọn). */
export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  return { open, show: useCallback(() => setOpen(true), []), hide: useCallback(() => setOpen(false), []), toggle: useCallback(() => setOpen((v) => !v), []) };
}
