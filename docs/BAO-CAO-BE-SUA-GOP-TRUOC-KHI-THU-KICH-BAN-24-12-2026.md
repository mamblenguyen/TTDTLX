# BE trả lời: sửa gộp trước khi thử 8 kịch bản (24/12/2026)

Trả lời yêu cầu `YEU-CAU-BE-SUA-GOP-TRUOC-KHI-THU-KICH-BAN-24-12-2026`. Phần code lên production theo PR ghi ở cuối. Phần cài đặt đã đổi trực tiếp trên CMS.

## A. Học phí

**Nguyên nhân thật của 4t3k:** lỗi nằm ở **cách tìm đợt 1**, không phải ở nhãn "đợt" của phiếu thu. BE vốn đã tính theo **tổng tiền đã thu**.
- Lịch đóng của 4t3k: đợt 1 là 500.000 (hạn 24/12), đợt 2 là 15.000.000 **chưa định ngày**.
- Khi tìm đợt 1, BE sắp theo ngày nên dòng **không có ngày bị xếp lên đầu**, và 15.000.000 bị coi là đợt 1. Đã thu 8.000.000 < 15.000.000 nên BE báo "chưa đóng đợt 1".

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| H1 | **Đã sửa** | Đợt 1 = đợt có hạn sớm nhất; đợt chưa định ngày xếp cuối. Điều kiện vẫn là **tổng mọi phiếu đã thu** (ghi đợt nào, không ghi đợt, đặt cọc, nhập từ danh sách đều tính) ≥ số tiền đợt 1. Áp chung cho `moi_ly_thuyet` (API 1) và API 3 đăng ký lý thuyết. Link sân thô/DAT không kiểm học phí |
| H2 | Giữ quy tắc hiện có | CMS **không có** mức đợt 1 mặc định theo hạng. Hồ sơ chưa lập lịch đóng: **đã thu bất kỳ khoản nào > 0** là đạt. Quy tắc này rộng hơn yêu cầu nên hồ sơ đã đóng ≥ mức đợt 1 vẫn được mời |
| H3 | Đã đúng từ trước | Tiền đã thu phân bổ vào các đợt theo thứ tự đợt 1 → 2 → …, không theo nhãn phiếu. Tin nhắc học phí, nhắc hạn đóng đợt và trang Học phí đều dùng cách này |
| H4 | Đã đúng từ trước | API 1 tính trực tiếp từ dữ liệu lúc gọi: thu phiếu xong, gọi API 1 là thấy ngay |
| H5 | — | Số tiền đợt 1 **không cài theo hạng**. Mỗi hồ sơ có lịch đóng riêng (nhân viên lập khi tạo hồ sơ) |

**Lưu ý với 4t3k:** hồ sơ này đang có **lựa chọn hình thức lý thuyết "online" do nhân viên chọn, chờ duyệt** (ở "Duyệt lịch lý thuyết"). Khi đã có lựa chọn chờ duyệt, BE **không mời lý thuyết nữa** (đúng thiết kế). Muốn thử tình huống mời lý thuyết với 4t3k thì cần bỏ lựa chọn đó: sửa hồ sơ, để trống hình thức lý thuyết. API 3 (học viên bấm nút) vẫn đăng ký được.

## B. Trạng thái hồ sơ

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| T1 | **Đã sửa** (chọn cách "API nhận cả hồ sơ chưa vào học") | Hồ sơ **Mới tiếp nhận / Chờ bổ sung / Đã duyệt hồ sơ** đã đóng đủ đợt 1: API 1 trả `moi_ly_thuyet`, **chỉ việc này** (không hỏi tài khoản, không báo giấy tờ…). API 3 đăng ký được. API 6 nhắc buổi lý thuyết cho cả các hồ sơ này. BE **không tự đổi trạng thái** sang "Đang học", vì chuyển trạng thái còn kéo theo chốt lộ trình học; nhân viên vẫn chuyển như hiện nay |
| T2 | Đã có, bổ sung câu chữ | Lưu hồ sơ không có SĐT: CMS hiện "Lưu ý: hồ sơ chưa có số điện thoại nên hệ thống không nhắn được lịch học qua Zalo, không gửi được tin ZBS và không tra được Zalo của học viên." Cảnh báo, không chặn lưu |

## C. Zalo ID

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| Z3 | **Đã lên production (PR #277), bổ sung trong bản này** | Chuyển Zalo ID từ hồ sơ cũ khi: hồ sơ cũ đã xóa; hoặc hồ sơ cũ **Lưu trữ / Nghỉ / Đã thi đạt / Đã cấp GPLX** (học nâng hạng) và cùng 9 số cuối SĐT. Có ghi nhật ký. Hồ sơ cũ đang hoạt động vẫn trả `409` |
| Z4 | **Giữ 409** | Mỗi Zalo ID chỉ gắn **một** hồ sơ (ràng buộc dữ liệu). Cho một Zalo gắn hai hồ sơ đang học cần đổi cấu trúc dữ liệu và mọi chỗ tra theo Zalo ID; chưa làm. Trường hợp người nhà đóng hộ: gắn Zalo cho hồ sơ người học; hồ sơ còn lại dùng SĐT (ZBS) hoặc gửi tay |

Hiện trên production: Zalo ID `636838079347192888` đang gắn **HV-224336 (4t3k)**.

## D. Nội dung tin

| Mã | Trạng thái | Chi tiết |
|---|---|---|
| N1 | **Đã tìm ra và sửa** | Hạng trong tin lấy từ **tên khóa học** của hồ sơ ("… B số sàn" → "B số sàn", "… B số tự động" → "B số tự động", khóa khác → chỉ hạng). Hồ sơ không có ô hộp số riêng. 4t3k hiện gắn khóa **"Học và thi sát hạch B số sàn"** nên BE trả "B số sàn" |
| N2 | **Đã tìm ra và sửa** | Số km/giờ DAT lấy từ **lộ trình học đã chốt** của hồ sơ. Lộ trình của 4t3k được chốt khi hồ sơ còn gắn khóa B số tự động (710 km), sau đó đổi khóa nhưng lộ trình **không chốt lại**, nên lệch với hạng. **Đã sửa:** đổi khóa học trên hồ sơ thì lộ trình tự chốt lại theo khóa mới. 4t3k hiện vẫn giữ lộ trình cũ (710 km) cho tới khi hồ sơ được lưu lại, hoặc quản trị bấm "chốt lại lộ trình" |

**Mức DAT từng khóa đang cài trên CMS:**

| Khóa | DAT |
|---|---|
| B số sàn | 810 km, 20 giờ |
| B số tự động | 710 km, 12 giờ |
| C1 | 825 km, 24 giờ |

## E. Việc treo từ báo cáo 23/12

| Mã | Trạng thái |
|---|---|
| B3 | **Đã xong** (PR #269): dời buổi lý thuyết trên CMS thì gửi tin xác nhận "đổi" cho cả học viên lịch cố định |
| B4 | **Đã xong** (đổi cài đặt CMS): khung nhắn OA miễn phí đổi 24 giờ → **48 giờ**, API báo 48 |
| B5 | **Đã xong** (PR #269, #271, #275): tin đã qua ngày tự hết hạn, nội dung gửi bỏ tin đã qua; nhãn đúng cho tin nhắc tiến độ qua app; một nút "Gửi ngay" (OA trước, lỗi mới hỏi ZBS) |
| C1 | **Đã nhập**: địa chỉ lớp lý thuyết trực tiếp là "số 85 Xuân Thủy, An Bình, Cần Thơ". API 3 (`dia_chi`) và API 6 (`dia_diem` của buổi lý thuyết trực tiếp) có địa chỉ |

## Kiểm thử

- Unit: lịch đóng có đợt chưa định ngày, nhiều phiếu nhãn đợt khác nhau → đủ đợt 1.
- e2e: hồ sơ "Mới tiếp nhận", đợt 2 chưa định ngày, thu 2 phiếu (1.000.000 ghi đợt 1 + 7.000.000 ghi đợt 2) → API 1 chỉ có `moi_ly_thuyet`, API 3 đăng ký được.
- e2e: đổi khóa trên hồ sơ "Đang học" → lộ trình chốt lại theo khóa mới (810 km).
- e2e: hồ sơ cũ "Đã cấp GPLX" cùng SĐT → chuyển Zalo ID được.
- Toàn bộ unit và e2e đạt.
