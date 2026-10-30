# Báo cáo đối chiếu với bản gốc `qldt-admin-export`

Ngày lập: 30/10/2026. **Chưa thực hiện thay đổi nào** – đây là báo cáo để bạn duyệt trước.
Nguồn gốc: `E:\LapTrinh\Web\qldt-admin-export\qldt-admin-export` (theme WordPress DaoTaoLaiXe-child, 105 tệp, 1,6 MB).

## 1. Phạm vi đã đọc và độ tin cậy
- Đã đọc trực tiếp: `router.php`, `layout.php` (menu, tab), `auth.php` (hàm), `legal-rules.php` (cấu trúc + dữ liệu), `database.php` (danh sách bảng), phần đăng nhập, phần đầu các view, toàn bộ **danh sách hàm** của 40 tệp nghiệp vụ, tiêu đề/nút/cột của 44 view, đầu mục 8 tệp JS.
- Đo bằng công cụ: so sánh md5 CSS, thống kê tên class, đếm hàm/dòng.
- **Chưa đọc từng dòng** của 503 hàm PHP (≈ 12 300 dòng, dòng rất dài). Các nhận định "gốc có chức năng X" ở mục 4 dựa trên tên hàm + nhãn giao diện; mức chi tiết từng ràng buộc sẽ phải đọc khi làm từng mô-đun. Cột "Độ chắc" ghi rõ.
- **Không chạy được bản gốc** (không có WordPress + dữ liệu). Vì thế không có ảnh chụp tham chiếu; mọi so sánh giao diện hiện là so sánh **mã nguồn/markup**, không phải so ảnh.

## 2. Kết luận ngắn: hiện giống bao nhiêu?
| Hạng mục | Số đo | Nhận xét |
|---|---|---|
| Tệp CSS | **7/7 giống hệt** (md5 trùng) | Đã dùng lại nguyên CSS gốc |
| Tệp JS | **0/8** được dùng | 1 306 dòng JS gốc (menu, lịch, bảng giờ, chọn giáo viên, giờ 24h, hộp thoại, đặt giờ) bị thay bằng React tự viết |
| Từ vựng giao diện | **45/269 = 17%** | Giao diện gốc dùng 269 tên class có trong CSS; bản mới chỉ dùng 45. Trang đăng nhập, thẻ, huy hiệu, in ấn, thông báo, hộp thoại… đều dùng class tự đặt hoặc không đúng cấu trúc |
| Mã nghiệp vụ | 503 hàm PHP / ≈ 12,3 nghìn dòng vs ≈ 3,8 nghìn dòng TS | Mới phủ phần lõi (đăng nhập, học viên, lớp, lịch, đặt giờ cơ bản, học phí cơ bản) |
| Menu, tab, slug, phân quyền module | Khớp | Đã bê đúng nhóm menu, tab và danh sách module |
| Quy tắc pháp lý (tuổi, số năm lái xe an toàn) | **Khớp 100%** với `legal-rules.php` | 15 mốc tuổi và 22 cặp nâng hạng đối chiếu từng cặp |
| Bảng dữ liệu | 34/34 bảng gốc đều có model tương ứng trong schema | Chỉ là khai báo; phần lớn chưa có logic (bản mới có thêm 3 bảng chuẩn hóa: `courses`, `class_teachers`, `session_participants`) |

**Tóm lại:** nền (CSS, menu, lõi lịch/học viên) đúng hướng, nhưng giao diện **chưa giống hệt** (17% từ vựng, 0% JS) và logic mới phủ khoảng một phần ba. Muốn "giống hệt" phải làm lại từng màn hình theo đúng markup gốc, không thể chỉnh nhỏ.

## 3. Khác biệt kiến trúc – cần bạn quyết định
Bản gốc là ứng dụng **render phía máy chủ**: mỗi `/admin/<slug>` là một tệp PHP in nguyên trang HTML; lọc bằng GET, lưu bằng POST rồi redirect kèm thông báo (flash); có CSRF; phiên PHP; JS chỉ làm tương tác nhẹ và gọi một số điểm JSON (lịch, bảng giờ, đặt giờ). Dữ liệu là WordPress (CPT + meta `_dtlx_*`) kèm bảng gương.

Bản mới là **SPA** (Next.js gọi API NestJS, JWT cookie). Đây là nguyên nhân chính khiến giao diện lệch: React tự dựng DOM nên không trùng cấu trúc, không dùng được JS gốc.

| Phương án | Cách làm | Giống bản gốc | Chi phí |
|---|---|---|---|
| **A (khuyến nghị)** | Giữ Nest API. Viết lại **mỗi view thành trang Next render phía máy chủ phát ra đúng HTML/class của bản PHP** (form GET/POST + flash, URL `/admin/<slug>` và cùng tên tham số), nạp **nguyên 8 tệp JS gốc** (nối vào các điểm JSON do API cung cấp theo đúng hợp đồng cũ) | Cao nhất (markup + JS + hành vi biểu mẫu) | Lớn nhưng ít logic client; dùng lại 1 306 dòng JS |
| B | Giữ SPA React hiện tại, sửa class/markup từng trang cho khớp, port JS sang React | Trung bình–cao; dễ lệch tinh tế ở lịch/hộp thoại | Lớn, rủi ro lệch cao nhất ở lịch tuần/tháng |
| C | Dựng lại bằng PHP + WordPress (chạy trực tiếp mã gốc) | 100% | Ngoài phạm vi bạn đã chọn (Next + Nest + MySQL), không khuyến nghị |

## 4. Đối chiếu theo mô-đun
Ký hiệu giao diện/logic: ✅ tương đương · 🟡 một phần · ❌ chưa có. "Độ chắc": **C** = đã đọc mã, **N** = suy từ tên hàm/nhãn.

### 4.1 Khung chung
| Gốc có | Bản mới | Độ chắc |
|---|---|---|
| URL `/admin/<slug>`, `/admin/dang-nhap`, `/admin/dang-xuat`; còn hỗ trợ `?dtlx_qldt=` | Dùng `/<slug>`, `/login` | C |
| Đăng nhập: khóa 5 lần/15 phút (đã khớp); **màn khởi tạo quản trị viên đầu tiên khi chưa có nhân viên**; CSRF; tên + phụ đề theo tên website | Chỉ đăng nhập; markup/class khác (`dtlx-qldt-login-wrap/card/title/subtitle/error/field`) | C |
| Layout: nút ☰ + backdrop **ngoài** thanh bên, mega menu có mô tả, **huy hiệu số đơn chờ** ở mục Lịch, avatar ảnh đại diện, tiêu đề `<h1>`, thanh tab + tab con, hàng nút hành động theo trang (`biz_links`), thông báo flash, ngày hiển thị dd/mm/yyyy toàn trang | Có menu/tab; thiếu huy hiệu, avatar ảnh, hàng nút trang, flash kiểu cũ | C |
| JS: `qldt.js` (mega menu hover/ghim, **danh sách trước – bấm nút mới mở form một lúc một form**), `qldt-select.js` (ô chọn có tìm, ô chọn nhiều giáo viên), `qldt-time24.js` (giờ 24h gõ "8h30"), `dialog.js`, `qldt-mobile.js` | Thay bằng React, không có hành vi "danh sách trước – form sau", ô chọn có tìm | C |

### 4.2 Học viên và hồ sơ
| Gốc có | Bản mới | Độ chắc |
|---|---|---|
| Danh sách: tìm "mã hồ sơ/họ tên", lọc hạng, lớp, trạng thái, phụ trách, **gán hàng loạt người phụ trách**, cột học phí/đã thu/còn nợ | 🟡 có lọc cơ bản, gán hàng loạt; thiếu lọc theo hạng/nguồn và bố cục gốc | C |
| Form hồ sơ ≈ 40 trường: CCCD + ngày/nơi cấp, **quốc tịch + giấy tờ cư trú (người nước ngoài)**, GPLX cũ (số, ngày cấp), **giấy khám sức khỏe (số, ngày cấp, hạn, cơ sở)**, liên hệ khẩn cấp, **học phí: tổng, đặt cọc + ngày, số đợt, lịch đóng, khoản phí khác**, nguồn, lý do thay đổi, **mã phiên bản `revision` chống ghi đè** | 🟡 ~20 trường; thiếu quốc tịch, GKSK, cọc/đợt/phí khác, revision | C |
| Chi tiết: bảng điều kiện theo quy định, in **mẫu Phụ lục X (đơn) và XI (bản khai)** từ dữ liệu hồ sơ, tải/duyệt giấy tờ (ô tick "đã nhận trực tiếp" + tệp online + ngày), tài khoản đăng nhập học viên, lưu trữ hồ sơ, nhiều lần ghi danh (`person_enrollments`) | 🟡 có tab giấy tờ + ghi danh cơ bản; thiếu in Phụ lục, ô tick nhận trực tiếp, quốc tịch, nhiều lần ghi danh theo người | C |
| Vòng đời trạng thái, **checklist chuyển trạng thái**, dấu vân tay hồ sơ chống trùng (`student_fingerprint`), `student_transition`/`student_event` | 🟡 có chuyển trạng thái cơ bản; thiếu chống trùng hồ sơ | N |
| Thanh toán: **tùy chọn thanh toán** (gói, chia đợt, phân bổ), **khoản phí khác** (`extra_fees`), VietQR | ❌ | N |

### 4.3 Quy tắc pháp lý (`legal-rules.php`, cập nhật 10/2026) – **cần làm lại cho đúng gốc**
| Gốc | Bản mới |
|---|---|
| Tuổi (Đ.59), số năm lái xe an toàn (Đ.13 TT 14/2025 sửa bởi TT 17/2026) | ✅ khớp từng giá trị |
| Căn cứ thêm: **TT 108/2026/TT-BCA** (hồ sơ dự sát hạch: giấy khám sức khỏe còn hiệu lực, xác nhận hoàn thành khóa), **NĐ 94/2026/NĐ-CP** (tiêu chuẩn giáo viên; bỏ yêu cầu 3–5 năm lái xe) | ❌ chưa có (tôi chưa đối chiếu NĐ 94/2026; TT 108/2026 chưa tra) |
| **Chặn (blocking)** khi duyệt hồ sơ và khi lập đợt sát hạch (nhóm điều kiện "học" và "thi"); mốc áp dụng `DTLX_LEGAL_RULES_SINCE = 2026-10-17` (hồ sơ cũ chỉ cảnh báo khi thiếu dữ liệu mới, vi phạm rõ vẫn chặn) | ❌ chỉ cảnh báo, không chặn |
| Danh mục giấy tờ **toàn hệ thống**: 10 loại, nhóm `hoc`/`thi`, phạm vi `vn`/`foreign`/`all`, ma trận loại giấy tờ × hạng lưu trong cài đặt (trang "Giấy tờ theo hạng") | 🟡 tôi làm theo **từng khóa học** → khác thiết kế; cần làm lại thành ma trận theo hạng |
| Tiêu chuẩn giáo viên theo NĐ 94/2026 (trang chi tiết nhân viên); `teacher_issues` | 🟡 chỉ có kiểm tra hạn giấy phép/chuyên môn |

### 4.4 Lớp, khóa học, nhân viên
| Gốc | Bản mới | Độ chắc |
|---|---|---|
| Lớp: "Nội dung phải học (theo khóa)", **chế độ nội dung theo lớp** (`flow_class_curriculum_mode`), nhóm giáo viên + **ô chọn nhiều có tìm**, `class_teacher_removal_blockers` (không gỡ giáo viên còn buổi sắp tới), đếm lớp mở của giáo viên | 🟡 có nhóm giáo viên; thiếu chế độ nội dung theo lớp, chặn gỡ giáo viên | C/N |
| Khóa học (`noi-dung-website`): **nội dung website** – ưu đãi (+ thêm ưu đãi), khai giảng, tuyển sinh, hiển thị; **bộ lộ trình mẫu (`curriculum_preset`)**, gợi ý xếp lịch (`schedule_assist`) | 🟡 có lộ trình và giá; thiếu ưu đãi/tuyển sinh/hiển thị, preset | C/N |
| Nhân viên: thông tin cơ bản, tài khoản, **giấy tờ giáo viên**, **tiêu chuẩn theo NĐ 94/2026**, hồ sơ công tác; trang chi tiết nhân sự; hồ sơ công khai giáo viên (`[dtlx_giao_vien]`) | 🟡 có thông tin + tài khoản + module; thiếu giấy tờ GV, tiêu chuẩn NĐ 94, chi tiết | C |

### 4.5 Lịch, điểm danh, đặt giờ
| Gốc | Bản mới | Độ chắc |
|---|---|---|
| **Lịch tuần/ngày/tháng** (`qldt-calendar.js` 39 KB, `calendar.php`): làn song song cho buổi chồng nhau, chi tiết buổi, xếp lịch, đổi giờ có lý do, xác nhận thay đổi, chọn/bỏ chọn tất cả học viên, loại trừ/khách, **revision chống ghi đè**, lọc | 🟡 có tuần cơ bản; thiếu ngày/tháng, làn, loại trừ/khách UI, revision | C |
| Lịch tổng (`schedule-board`, 20 KB + `qldt-board.js`): lưới giáo viên, trạng thái ô, **hộp thoại cấu hình**, việc cần làm của Sắp lịch, xuất Excel | 🟡 có lưới + Excel cơ bản | C |
| Điểm danh (`attendance-ui`): danh sách thành viên, giá trị mặc định, **revision danh sách**, km, giờ ban đêm; **QR check-in** | 🟡 điểm danh cơ bản; thiếu QR | C |
| Giờ dạy giáo viên (`teacher-load`): lưới tuần, **thẻ rảnh (idle card)**, ngày nghỉ, lịch rảnh **lặp theo thứ trong tuần**, tổng giờ | ❌ UI; 🟡 API | C |
| Xin nghỉ: nghỉ cả ngày, hủy nghỉ, **xử lý buổi trùng** (thay giáo viên/dời giờ), Sắp lịch theo dõi tiếp (`slot_scheduler_followup`) | 🟡 API đủ; UI thiếu dời giờ | C |
| Đặt giờ tự học viên (`selfbook`, 62 KB + JS 14 KB): hạng mục, ngày, thời lượng, bảng giờ theo giáo viên, **đổi giờ (v3)**, rút đơn, duyệt nhiều bước, `waiting_for_me`, lịch nhân viên | 🟡 API đủ; UI thiếu đổi giờ, bảng giờ gốc | C |
| **Học bù/đổi lịch/bảo lưu (`reschedule.php` + `training-flow-reschedule.php`, ≈ 60 KB)**: tạo yêu cầu, duyệt theo giai đoạn, thu hồi, lịch sử, hộp thư | ❌ | C |

### 4.6 Tài chính (gần như chưa có)
| Gốc | Bản mới |
|---|---|
| Học phí/công nợ: danh sách còn nợ, đợt quá hạn, lịch sử thu, **in biên lai**, **đảo phiếu thu**, **chứng từ điều chỉnh**, phân bổ tại thời điểm thu | 🟡 chỉ lập phiếu thu cơ bản |
| Thu chi (sổ + tổng hợp kỳ, **đảo bút toán, duyệt hai bước**), tài sản, phải thu/phải trả, **nhắc đợt đóng**, **nhập sao kê ngân hàng + khớp**, khấu hao, doanh thu, báo cáo quản trị | ❌ |
| Hợp đồng: điền mẫu chuẩn, lưu, in, **ký/ký lại**, đóng băng hợp đồng (`snapshot_contract`) | ❌ |
| Lương (`payroll`): tạo + duyệt, giờ dạy thực tế | ❌ |
| Điều chỉnh đào tạo/phụ lục/hoàn tiền (`business-enrollment`: đề xuất → duyệt) | ❌ |

### 4.7 Xe, thuê xe, sát hạch, hệ thống
| Gốc | Bản mới |
|---|---|
| Xe: danh sách, **chi phí xe**, **lịch bảo dưỡng** (hạng mục, hạn, mốc km) | 🟡 chỉ danh sách xe |
| Thuê xe: cài đặt trang, loại xe (ảnh, giá, thứ tự), **đơn thuê + biến động + số dư** | ❌ |
| Sát hạch: tạo đợt, nhập kết quả theo phần thi (lý thuyết/mô phỏng/sa hình/đường trường/chung cuộc), lần thi | 🟡 tạo đợt; ❌ nhập kết quả |
| Nhận xét học viên, Tiến độ (bảng tổng, kết luận) | ❌ UI nhận xét; 🟡 tiến độ |
| Báo cáo: doanh thu theo tháng, cảnh báo giấy tờ, **tỷ lệ đậu theo lớp/khóa**, giờ dạy giáo viên; **xuất Excel tự dựng (`xlsx-export`, tô màu)** | ❌ |
| Công cụ: xuất Excel hồ sơ, **sao lưu/phục hồi** (có checksum), lịch sử phiên bản dữ liệu; **trang "Đặt lại dữ liệu test" (xóa dữ liệu, có sao lưu JSON trước)** | ❌ (xem rủi ro) |
| Cài đặt thông báo: **Email, SMS eSMS.vn, Zalo OA + thanh toán trực tuyến**; nhắc lịch học trước 1 ngày, nhắc nợ (chạy hằng ngày); hạn giấy tờ sắp hết → thông báo | ❌ |
| Nhật ký (lọc, IP) + thông báo nội bộ | 🟡 |
| Kho hồ sơ số: tài liệu theo chủ hồ sơ, loại, số, hạn, tệp riêng tư | 🟡 (chỉ phần giấy tờ học viên) |

### 4.8 Cổng học viên
Gốc: Tổng quan (lần ghi danh, thông tin khóa, lịch sắp tới, nhận xét, tiến độ, kết quả sát hạch theo lần thi), Lịch của tôi (+ đặt/đổi giờ), Đơn trực tuyến, Hợp đồng (ký), **Đóng học phí (lịch đợt, VietQR, gửi xác nhận)**, Thông báo, Tệp hồ sơ, Chọn lần ghi danh. Bản mới: 🟡 tổng quan, lịch, thông báo; ❌ các mục còn lại.

## 5. Điều tôi đã làm trước đây cần **sửa lại** theo bản gốc
1. Trang đăng nhập dùng class tự đặt (`dtlx-qldt-login`) → làm lại theo `login-wrap/card`, kèm màn khởi tạo quản trị đầu tiên.
2. "Giấy tờ theo khóa" → phải là **ma trận giấy tờ × hạng toàn hệ thống** + nhóm học/thi + phạm vi trong nước/nước ngoài.
3. Quy tắc pháp lý: chuyển từ JSON cảnh báo mềm sang **bộ quy tắc có chặn** như `legal-rules.php`; bổ sung TT 108/2026/TT-BCA và NĐ 94/2026/NĐ-CP (cần tra văn bản chính thống).
4. Các trang React hiện có (Học viên, Lớp, Khóa, Nhân viên, Lịch, Tài chính…) được viết theo ý tôi, không theo markup gốc → **làm lại theo gốc**.
5. Danh sách trạng thái/hạng, API lõi lịch và đặt giờ: giữ được (đã khớp quy tắc), nhưng cần thêm `revision` chống ghi đè và các điểm JSON theo hợp đồng của JS gốc.

## 6. Kế hoạch đề xuất (phương án A)
Mỗi bước: đọc đầy đủ mã gốc của mô-đun → viết lại view đúng markup + JS gốc → API/logic → test e2e + kiểm tra DOM bằng Playwright (đối chiếu tập class và cấu trúc với view gốc) → commit → báo cáo ngắn.

| # | Bước | Quy mô |
|---|---|---|
| 0 | Nền: URL `/admin/<slug>`, layout đúng gốc (nút ☰, mega menu, tab, flash, huy hiệu, avatar, `h1`, nút hành động), nạp 8 JS gốc, CSRF + flash + dd/mm/yyyy, trang đăng nhập + khởi tạo admin, hợp đồng JSON cho JS gốc | M |
| 1 | Học viên + hồ sơ + giấy tờ + quy tắc pháp lý (đúng `legal-rules.php`, in Phụ lục X/XI, quốc tịch, GKSK, học phí/đợt/phí khác) | L |
| 2 | Lớp, Khóa học (nội dung website), Nhân viên (+ tiêu chuẩn NĐ 94), chi tiết | M |
| 3 | Lịch tuần/ngày/tháng + Lịch tổng + Điểm danh + QR + Giờ dạy + Xin nghỉ | L (lớn nhất) |
| 4 | Đặt giờ/đổi giờ + học bù/đổi lịch/bảo lưu | L |
| 5 | Tài chính: học phí/công nợ/biên lai/đảo phiếu, thu chi, tài sản/công nợ, hợp đồng + ký, điều chỉnh/hoàn tiền, lương | L |
| 6 | Xe + chi phí + bảo dưỡng + thuê xe | M |
| 7 | Sát hạch + nhận xét + tiến độ + báo cáo + Excel | M |
| 8 | Hệ thống: nhật ký, thông báo, cài đặt (email/SMS/Zalo), sao lưu/phục hồi, kho hồ sơ số, cron nhắc | M |
| 9 | Cổng học viên đầy đủ | M |
| 10 | Giai đoạn 3: rà schema, nhập dữ liệu WordPress (`--dry-run`, đối chiếu) | M |

(S/M/L chỉ để so sánh tương đối; toàn bộ là khối lượng rất lớn, làm qua nhiều phiên, báo cáo sau từng bước.)

## 7. Cần bạn quyết định trước khi làm
1. **Phương án kiến trúc** (mục 3): A (khuyến nghị), B hay C?
2. **URL**: dùng đúng `/admin/<slug>` và tham số GET như gốc (khuyến nghị), hay giữ `/<slug>`?
3. **Có chạy được bản gốc để lấy ảnh chụp tham chiếu không?** Nếu có (site WordPress đang chạy, kể cả bản thử), gửi địa chỉ + tài khoản xem; tôi sẽ so ảnh từng trang. Nếu không, "giống hệt" chỉ đo được qua markup/class.
4. **Phạm vi bỏ qua**: (a) trang "Đặt lại dữ liệu test" – công cụ xóa dữ liệu, rất nguy hiểm trên dữ liệu thật: bỏ hay làm có bảo vệ?; (b) shortcode công khai `[dtlx_giao_vien]` (trang công khai của website, không thuộc /admin) – bỏ?; (c) Zalo/Google Sheet vẫn hoãn như bạn đã nói?
5. **Dịch vụ ngoài**: email/SMS eSMS.vn/Zalo/VietQR cần khóa/tài khoản của bạn – chỉ làm khung cấu hình, hay tích hợp thật?
6. **Văn bản pháp lý**: cho phép tôi tra tiếp TT 108/2026/TT-BCA và NĐ 94/2026/NĐ-CP từ trang chính thống để đối chiếu với `legal-rules.php`? (Gốc đã ghi sẵn số liệu; tôi chỉ đối chiếu để báo cáo chênh lệch.)

## 8. Rủi ro
- Chỉ chạy trên mã gốc, không có dữ liệu/ảnh thật → có thể còn lệch tinh tế (khoảng cách, thứ tự, văn bản) mà chỉ thấy khi so ảnh.
- Gốc dùng WordPress CPT/meta; bản mới dùng bảng chuẩn hóa → một số trường meta cần ánh xạ khi nhập dữ liệu (đã nêu ở `docs/MIGRATION.md`; sẽ cập nhật sau khi đọc đủ mã).
- Việc làm lại toàn bộ giao diện sẽ **thay thế** các trang React tôi vừa làm (Học viên, Lớp, Khóa, Nhân viên) – phần API và test e2e giữ lại được, phần giao diện làm lại.
