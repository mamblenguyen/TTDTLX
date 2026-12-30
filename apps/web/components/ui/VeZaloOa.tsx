'use client';

import { useEffect, useRef } from 'react';

/** Đủ để đọc kết quả rồi mới chuyển; giống hai trang của n8n (đăng ký lý thuyết, xác nhận 120 giờ online). */
const CHO_MS = 2500;

/** Dòng báo và tự mở Zalo OA sau khi đăng ký xong. Gỡ khỏi trang (học viên bấm Đóng hoặc chọn thêm buổi) thì không chuyển nữa. */
export function VeZaloOa({ url }: { url: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });   // nút Lưu ở cuối trang, kết quả ở đầu trang
    const t = setTimeout(() => window.location.assign(url), CHO_MS);
    return () => clearTimeout(t);
  }, [url]);
  return <p ref={ref} role="status" className="mb-0 mt-2 font-semibold text-sky-900">Đang chuyển về Zalo OA của trung tâm... <a href={url} className="whitespace-nowrap underline">Mở ngay</a></p>;
}
