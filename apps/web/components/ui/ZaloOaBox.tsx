/** Khung mời quan tâm Zalo OA ở cuối các trang học viên mở từ link; API chỉ trả link khi học viên chưa gắn Zalo (hoặc đã bỏ quan tâm). */
export function ZaloOaBox({ url }: { url?: string | null }) {
  if (!url) return null;
  return (
    <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
      <p className="m-0 font-semibold">Quan tâm Zalo OA của trung tâm</p>
      <p className="mb-2 mt-1 text-[13px]">Bấm quan tâm để nhận lịch học, nhắc buổi học và trả lời nhanh qua Zalo.</p>
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block rounded-lg bg-[#0068ff] px-3 py-2 text-[13px] font-semibold text-white hover:opacity-90">Quan tâm Zalo OA</a>
    </div>
  );
}
