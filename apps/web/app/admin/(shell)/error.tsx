'use client';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';

/** Lỗi khi dựng trang: báo ngắn gọn và cho thử lại, không lộ chi tiết kỹ thuật. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="max-w-lg">
      <Alert>Không tải được trang này. Vui lòng thử lại; nếu vẫn lỗi, hãy báo quản trị viên.</Alert>
      <Button onClick={reset}>Thử lại</Button>
    </div>
  );
}
