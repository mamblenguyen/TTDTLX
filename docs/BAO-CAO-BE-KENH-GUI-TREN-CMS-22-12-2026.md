# Báo cáo BE: kênh gửi từng loại tin chỉnh trên CMS (22/12/2026)

Trả lời `YEU-CAU-BE-KENH-GUI-TREN-CMS-22-12-2026.md` (K1–K4). Chi tiết API: `API-N8N-KENH-GUI.md`. Chỉ THÊM trường; quy ước cũ (`x-schedule-key`, API 1/2/6) giữ nguyên.
Kiểm thử: unit 533, e2e 470 (13 bộ), web 33, `next build` đạt. PR #257 vào `dev`, phát hành `production` bằng PR kế tiếp.

## Kết quả theo mục
| Mục | Trạng thái | Nội dung |
|---|---|---|
| K1 | Xong | `kenhGui` trong `GET/PUT /api/n8n-rules`, PUT gửi từng phần, thiếu khóa giữ giá trị cũ, giá trị lạ bị bỏ qua |
| K2 | Xong | Mỗi loại một ô chọn kênh; nút "Tất cả chỉ OA (không tốn phí)"; giá ZBS theo loại |
| K3 | Xong | `kenh_gui` ở mỗi việc API 1 và ở cấp gốc API 6 |
| K4 | Xong | Liên kết hai chiều giữa trang Thông báo và tab n8n; tab n8n hiện trạng thái môi trường thử |

## Giá trị kênh
- `oa_zbs`: OA miễn phí; không gửi được thì ZBS theo SĐT (tốn phí, chỉ loại có mẫu); vẫn không được thì nhân viên gửi tay.
- `chi_oa`: chỉ OA; không được thì nhân viên gửi tay.
- `chi_oa_bo_qua`: chỉ OA; không được thì bỏ qua (n8n báo API 2 `trang_thai: "bo_qua"`).
- "Tắt" không phải kênh: tắt là bỏ công tắc loại tin (`loaiBat`), khi đó API 1/6 không trả loại đó.

## Mặc định (khi chưa lưu)
- `oa_zbs`: moi_ly_thuyet, moi_san_tho, moi_dat.
- `chi_oa`: moi_sa_hinh, moi_cam_ung, hoi_treo_gio, hoi_tk_treo_gio, bo_sung_ho_so, kham_suc_khoe_het_han, du_dieu_kien_thi, bao_lich_thi, ket_qua_thi, nhan_bang, thong_bao_tien_do, thong_bao_khac, nhac_buoi_hoc.
- Hai loại báo nhóm nhân viên (`het_han_giay_to`, `canh_bao_tien_do`) không có kênh, chỉ có bật/tắt.
- Giá ZBS ước tính (đồng/tin, chỉnh ở `giaZbsLoai`): moi_ly_thuyet 500, moi_san_tho 400, moi_dat 400, nhac_buoi_hoc 300, thong_bao_tien_do 300, hoi_tk_treo_gio 500.

## Cách n8n đọc
- API 1: `viec[].kenh_gui` (ví dụ `"chi_oa"`). Với `thong_bao`: mọi tin trong việc là tin tiến độ ("Nhắc tiến độ học") thì lấy kênh `thong_bao_tien_do`; có bất kỳ tin khác thì lấy `thong_bao_khac`. Việc báo nhóm nhân viên có `kenh_gui: ""`.
- API 6: `kenh_gui` ở cấp gốc, theo `nhac_buoi_hoc` (có cả khi `buoi` rỗng hoặc loại đang tắt).
- Đổi kênh ở CMS có hiệu lực ngay ở lần gọi sau. n8n ưu tiên `kenh_gui`; thiếu trường thì mới đọc sheet.

```json
{ "ngay": "2026-12-23", "che_do_thu": true, "loai_tat": ["nhan_bang"],
  "viec": [ { "ma_viec": "moi_san_tho:4t3h:1", "loai": "moi_san_tho", "kenh_gui": "oa_zbs", "ho_so_thu": true } ] }
```

## Liên quan đến báo cáo trước
- Ở "Tình trạng tin theo ngày", tiền ZBS nay tính theo giá từng loại (loại không có giá riêng dùng `giaZbs` chung 400đ).
- Trang cài đặt cũ "Sân thô" đã đổi tên thành "Xếp lịch và tích hợp", chia nhóm: Xếp lịch thực hành; Google Sheet; Tin Zalo qua n8n (Kết nối n8n, Loại tin kênh gửi và mốc nhắc, Tình trạng tin theo ngày). Đường dẫn giữ nguyên.

## Lưu ý và việc n8n làm tiếp
- Với `chi_oa_bo_qua`: khi OA không gửi được, n8n báo API 2 `trang_thai: "bo_qua"` (không dùng `ok: false`).
- `hoi_tk_treo_gio` mặc định `chi_oa` theo yêu cầu (có mẫu ZBS 500đ nhưng không bật mặc định).
- Việc thi và bằng báo MỘT lần; mặc định `chi_oa` nên nếu OA không gửi được thì nhân viên gửi tay.
- n8n: đọc `kenh_gui` ở API 1 và API 6; đổi ghi chú mục 5 của sheet thành "dự phòng, CMS là nơi chỉnh chính".
