# Báo cáo BE cho n8n: ghép rước học viên tỉnh (đợt 1) + đề xuất sân thô quá hạn

**Ngày:** 26/12/2026 · Trả lời yêu cầu `YEU-CAU-BE-GHEP-RUOC-TINH-VA-SAN-THO-QUA-HAN-26-12-2026.md` (Quang, n8n).
**Phạm vi đợt 1:** mục 1A (ý 1, 2), 1D, các trường mới của W1, toàn bộ mục 2. **Chiều về (1B), cảnh báo lúc đặt (1C) và gợi ý xếp DAT kèm ghép (1A ý 3) làm ở đợt sau.**

## 1. Quy tắc đã chốt (anh Quang, 26/12/2026)

- Mỗi buổi DAT rước **tối đa 2 học viên tỉnh**, và phải **cùng tỉnh** (so tỉnh không phân biệt dấu, chữ "Tỉnh"/"TP.").
- **Không ghép rước vào buổi DAT mà chính học viên được rước đang chạy** (lỗi n8n gặp với 4t3m ngày 30/12).
- Chặng về (đợt sau) **chỉ báo**, không cần học viên xác nhận.

## 2. Trang "Chờ xếp rước" (nhân viên)

- Mỗi học viên chờ rước có cột **"Đề xuất"**: ngày giờ buổi DAT, thầy, xe, học viên DAT, giờ đón, giờ về trung tâm, giờ học. Ưu tiên **buổi cùng ngày học** (kịp về trước giờ học ít nhất 15 phút), không có thì **buổi trước ngày học gần nhất**, có nhãn **"Đón trước N ngày"**. Nút **"Ghép theo đề xuất"** ghép một lần bấm (cần có điểm đón; chưa có thì mở trang ghép để nhập).
- Buổi DAT **chưa gắn xe** (thường nhập từ sheet LLV) **không còn bị ẩn**: hiện trên lịch ghép với nhãn **"Thiếu xe"** và lý do "Thiếu xe – bổ sung xe cho buổi DAT để ghép rước."; danh sách báo "Có N buổi DAT thiếu xe". Gắn xe xong là ghép được.
- Lý do không ghép được hiện ngay trên lịch: "Buổi DAT đã rước đủ 2 học viên.", "Buổi DAT đang rước học viên ở … ; mỗi buổi chỉ rước học viên cùng tỉnh.", "Học viên cần rước đang chạy DAT trong chính buổi này…".

## 3. Thay đổi dữ liệu gửi n8n: khối `ruoc`

Áp dụng cho **W1** (`loai: ghep_ruoc`, `kieu: xep_ruoc_tinh`), **API 1** (thông báo kèm rước) và **API tóm tắt** (`cac_buoi[].ruoc`). Giữ nguyên mọi trường cũ, thêm:

```json
{
  "kieu": "xep_ruoc_tinh",
  "chieu": "di",
  "don_truoc_ngay": false,
  "gio_tra": null,
  "ma_ghep": "XR000018",
  "ngay_don": "2026-12-31",
  "gio_don": "08:30",
  "gio_ve": "11:40",
  "diem_don": { "ten": "...", "tinh": "Trà Vinh", "dia_chi": "...", "lat": null, "lng": null },
  "giao_vien": "Thầy ...",
  "sdt_giao_vien": "09...",
  "xe": "65A-..."
}
```

| Trường | Ý nghĩa |
|---|---|
| `chieu` | Hiện luôn `di` (đón lên trung tâm). Đợt sau có thêm `ve` (chở về tỉnh). |
| `don_truoc_ngay` | `true` khi ngày đón (`ngay_don`) khác ngày học → học viên lên trước. Nên báo rõ trong tin "Đã xếp xe rước". |
| `gio_tra` | Giờ tới điểm trả ở tỉnh, chỉ có ở chặng `ve`; chặng `di` là `null`. |

`ma_viec` của W1 **chưa đổi** ở đợt này (chưa có chặng về). Khi làm chặng về sẽ phân biệt `-di-` / `-ve-` và báo trước.

## 4. Trang "Thực hành → … tự động chờ duyệt"

- **Tự dời đề xuất quá hạn**: mỗi sáng (việc nền) và **mỗi lần mở trang**, đề xuất có buổi từ hôm nay trở về trước được tính lại từ ngày mai, cùng số buổi; **giữ thầy cũ nếu còn trống**, không thì chọn thầy, xe khác. Thẻ hiện "Đã tự dời (đề xuất cũ từ …)".
- Không dời được → giữ đề xuất, gắn **"Cần chọn lại"** (đếm trên tiêu đề khung), nút Duyệt bị khóa; bấm "Chỉnh đề xuất" để chọn thầy / ngày khác.
- **Không duyệt được buổi đã qua** (BE chặn, kể cả gọi thẳng API).
- Bộ lọc **"Không nợ học phí"** (tính lại lúc mở trang) và nút **"Duyệt tất cả đang lọc (n)"** cho từng khung: chỉ duyệt các đề xuất đang hiện (theo cả bộ lọc hạng), bỏ qua "Cần chọn lại"; khi bật lọc nợ thì BE bỏ qua học viên còn nợ.

## 5. Trả lời câu hỏi của n8n

1. **Một buổi DAT ghép mấy học viên tỉnh?** Tối đa **2**, **cùng tỉnh** (đã chặn ở BE).
2. **Chặng về có cần xác nhận?** **Chỉ báo** (làm ở đợt sau).
3. **Đề xuất tính lúc nào?** Tính **ngay khi mở trang** Chờ xếp rước (số học viên tỉnh chờ rước ít nên nhanh). Đề xuất sân thô quá hạn dời cả lúc mở trang lẫn việc nền buổi sáng.
4. **Tự gán xe cho buổi DAT nhập từ sheet?** Chưa: sheet ghi xe kiểu "Xe 01", "Sáng 37, chiều Jac" chưa khớp biển số. Hiện buổi thiếu xe có nhãn để nhân viên chọn xe. Muốn tự gán cần thêm "tên gọi trên sheet" cho từng xe (đề xuất cho đợt sau). Lưu ý: xe **Jac** (hạng C) chưa có trong danh sách xe.

## 6. Cách thử (hồ sơ thử 4t3m, Trà Vinh, sân thô 31/12 15:30)

1. Xếp một buổi DAT (có thầy, **có xe**) **sáng 31/12** cho một học viên khác → mở **Chờ xếp rước**: dòng 4t3m có đề xuất buổi đó, nhãn "Cùng ngày học". Bấm **Ghép theo đề xuất** → W1 có `chieu: "di"`, `don_truoc_ngay: false`, `gio_tra: null`.
2. Thử ghép 4t3m vào một buổi DAT do **chính 4t3m** chạy → báo lỗi.
3. Buổi DAT 30/12 (Thầy Thảo, chưa có xe) hiện nhãn **Thiếu xe** trên lịch ghép.
4. Ghép thêm một học viên **tỉnh khác** vào cùng buổi → báo "chỉ rước học viên cùng tỉnh"; người cùng tỉnh thứ 3 → "đã rước đủ 2 học viên".
