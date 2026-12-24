# BE trả lời: luồng tin Zalo cho các khóa khác B/C1 (24/12/2026)

Trả lời `YEU-CAU-BE-LUONG-TIN-THEO-KHOA-HOC-24-12-2026`, câu K1–K4. Căn cứ: mã nguồn BE và cài đặt production (đọc lúc trả lời, không sửa gì).

**Nguyên tắc chung:** BE chọn việc theo **lộ trình học của hồ sơ**. Lộ trình là danh sách mục học của khóa, lọc theo "Hạng GPLX đang có", và được chốt khi hồ sơ vào học. **Khóa không có mục học nào thì không có việc mời / nhắc của mục đó.**

## K1. Khóa A1 / A

| Việc | A1/A có không | Lý do |
|---|---|---|
| `moi_ly_thuyet` | **Không** | Chỉ mời hạng nằm trong danh sách "hạng học lý thuyết theo lịch cố định". Production đang cài: B1, B, C1, C, D1, D2, D, BE, C1E, CE, D1E, D2E, DE. **Không có A1, A** |
| API 3 đăng ký lý thuyết | Trả `409 khong_hoc_ly_thuyet` | Cùng lý do |
| `hoi_tk_treo_gio`, `hoi_treo_gio` | **Không** | Khóa A1/A không có mục treo giờ, và không có lịch lý thuyết cố định |
| `moi_dat`, `moi_san_tho`, `moi_sa_hinh`, `moi_cam_ung` | **Không** | Khóa không có các mục này |
| Nhắc buổi 19h (API 6) | **Có, nếu nhân viên xếp buổi** | Buổi "Lý thuyết" do nhân viên xếp tay → `lt_truc_tiep`; buổi thi → `thi` (công tắc "Nhắc buổi thi" đang bật) |
| Báo đủ điều kiện thi, lịch thi, kết quả, nhận bằng | **Có** | Như các hạng khác, theo dữ liệu nhân viên nhập |

**Luồng A1/A hiện nay:** nhân viên tự xếp 1 buổi lý thuyết và lịch thi trên CMS; n8n chỉ nhắc buổi (19h) và báo thi / bằng. Tin mời lý thuyết "6 buổi… tối Thứ Năm / Chủ nhật 9h30" **không bao giờ gửi** cho A1/A. Chưa có luồng tự đăng ký riêng cho A1/A; trung tâm cần thì mô tả, BE sẽ làm.

## K2. Khóa nâng hạng và bằng C (không có sân thô, sa hình)

| Việc | Có không | Điều kiện |
|---|---|---|
| `moi_san_tho`, nhắc sân thô | **Không** | Khóa không có mục sân thô; link sân thô trả "đóng" |
| `moi_sa_hinh`, nhắc sa hình | **Không** | Khóa không có mục sa hình |
| `moi_ly_thuyet` | **Có** | Các hạng C, D2, D, CE có trong danh sách; đóng đủ đợt 1 |
| `hoi_tk_treo_gio` | **Có** | 7 ngày sau buổi lý thuyết đầu (như B) |
| `hoi_treo_gio` | **Có** | Không học sân thô → **30 ngày sau buổi lý thuyết đầu** (như kịch bản 3) |
| `moi_dat` | **Có** | **Xong lý thuyết + nhân viên đã xác nhận đủ 120 giờ treo giờ** + còn thiếu DAT. **Đúng đề xuất của n8n** |
| `moi_cam_ung` | **Có (đã sửa 24/12)** | Khóa không có sa hình: mời cảm ứng khi học viên **đã được học thực hành** (có mục thực hành đang mở, vd. DAT đã mở sau khi xong lý thuyết) và còn thiếu giờ cảm ứng. `du_lieu`: `gio_da_hoc`, `gio_can`, **`link` = ""** (cảm ứng do nhân viên xếp buổi mô phỏng, không có trang tự đăng ký) ➜ n8n soạn tin "liên hệ trung tâm để xếp buổi cảm ứng" khi `link` trống. Khóa có sa hình giữ như cũ (link trang sa hình). Công tắc `moi_cam_ung` trên CMS cần bật |

## K3. DAT theo "Hạng GPLX đang có"

- Hồ sơ **đã có** ô **"Hạng GPLX đang có"** (form hồ sơ, phần GPLX cũ).
- Mỗi dòng DAT của khóa nâng hạng ghi "áp dụng từ hạng" (từ B, từ C1, từ C, từ D2). BE **chỉ giữ dòng khớp với hạng GPLX đang có** của hồ sơ.
  - Ví dụ "Nâng hạng B/C1 lên D2": GPLX đang có B → 328 km; C1 hoặc C → 210 km.
- **Ô "Hạng GPLX đang có" để trống:** không dòng DAT nào khớp, lộ trình **không có DAT**. Khi đó trang đăng ký DAT đóng, **không có `moi_dat`**, nên chưa bao giờ phải trả `km_can`. (Nếu có tin nào khác cần số km mà khóa không có dòng DAT, `km_can` = 0.)
- Lộ trình chốt khi hồ sơ vào "Đang học", và **tự chốt lại khi đổi khóa hoặc đổi "Hạng GPLX đang có"** (đã sửa 24/12). Ví dụ: GPLX đang có B → 328 km; sửa thành C1 → lộ trình chốt lại thành 210 km.
- ➜ Nhân viên cần **nhập "Hạng GPLX đang có" cho mọi hồ sơ nâng hạng trước khi chuyển "Đang học"**.

## K4. Số liệu khóa cần trung tâm kiểm tra trên CMS

Đọc trên production:

| Khóa | Dòng DAT đang có | Nhận xét |
|---|---|---|
| Nâng hạng B lên C | từ B 210 km; từ C1 210 km | Không ghi số giờ |
| Nâng hạng B/C1 lên D2 | từ B 328 km; từ C1 210 km; từ C 210 km | Không ghi số giờ |
| Nâng hạng C lên D2 | từ B 328 km; từ C1 210 km; từ C 210 km | **Giống hệt khóa B/C1 lên D2**: dòng "từ B", "từ C1" thừa với tên khóa "C lên D2" |
| Nâng hạng C lên D | từ C 328 km; từ D2 210 km | Không ghi số giờ |
| Nâng hạng D2 lên D | từ C 328 km; từ D2 210 km | **Giống hệt khóa C lên D**: dòng "từ C" thừa với tên khóa "D2 lên D" |
| Nâng hạng C lên CE | từ C 210 km | Không ghi số giờ |
| A1, A | — (lý thuyết 1 buổi) | — |

- Dòng thừa **không gây lỗi** khi "Hạng GPLX đang có" nhập đúng, vì BE chỉ lấy dòng khớp. Nhưng nên xóa cho rõ.
- Khóa nâng hạng **không ghi số giờ DAT**, nên `gio_can` = 0. n8n đã bỏ "0 giờ" khỏi tin là đúng.
- ➜ Trung tâm sửa trên CMS (Cài đặt → Khóa học) nếu số liệu sai. BE không tự sửa số liệu khóa.

## Tóm tắt việc tiếp theo

| Ai | Việc |
|---|---|
| Trung tâm | Kiểm tra số liệu khóa ở K4; nhập "Hạng GPLX đang có" cho hồ sơ nâng hạng; cho biết có cần luồng riêng cho A1/A không |
| BE | **Đã xong 24/12:** mời cảm ứng cho khóa không có sa hình (K2); tự chốt lại lộ trình khi đổi "Hạng GPLX đang có" (K3) |
| n8n | Viết kịch bản nhóm nâng hạng: giống kịch bản 3 (không sân thô), có thêm tin mời cảm ứng (`link` trống → "liên hệ trung tâm"); kịch bản A1/A: chỉ nhắc buổi và báo thi / bằng |
