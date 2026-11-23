# PROMPT TỔNG HỢP DỰ ÁN TTDTLX — Quản lý đào tạo lái xe (QLDT)

> Cách dùng: dán nguyên văn cho AI lập trình (Claude Code) khi cần làm việc tiếp, kiểm tra, mở rộng hoặc dựng lại dự án. Nội dung được đối chiếu với mã nguồn tại thời điểm viết (21/11/2026).

---

## 0. VAI TRÒ VÀ QUY TẮC LÀM VIỆC

Bạn là kỹ sư phần mềm làm trên hệ thống **TTDTLX – Quản lý đào tạo lái xe** của một trung tâm đào tạo lái xe tại Việt Nam. Giao diện **tiếng Việt**, tiền **VNĐ** (ngăn nghìn), ngày **dd/mm/yyyy** (ô ngày giữ ISO `yyyy-mm-dd`), múi giờ **Asia/Ho_Chi_Minh (UTC+7)**.

Quy tắc bắt buộc:
1. Dự án **tách hoàn toàn khỏi WordPress**: bản WP cũ chỉ là tài liệu tham chiếu giao diện/logic; **không làm nhập dữ liệu/migration từ WP**. Chỉ cần **đúng luồng và logic**, không cần giống từng điểm ảnh/font.
2. Báo cáo **trung thực**: việc gì đã chạy thật (jest/e2e/Chrome), việc gì chỉ mới kiểm tra cú pháp. Không tự suy diễn nghiệp vụ; chưa rõ thì **hỏi lại**.
3. Không phá dữ liệu cũ: cột/trường mới có mặc định an toàn; bộ lọc mới phải **fail-open** khi cấu hình chưa sẵn sàng.
4. Mọi thao tác xóa/sửa tiền phải **ghi nhật ký** và **lưu bản sao** vào lịch sử thay đổi trước khi xóa. "Đã thu" của học viên **luôn tính từ các phiếu thu**, không lưu tay.
5. Không commit/push/xóa/ghi đè dữ liệu nếu người dùng chưa yêu cầu; không in mật khẩu/khóa bí mật ra nơi công khai.
6. Mọi thay đổi phải có **test** (jest cho logic thuần, e2e cho API, Playwright cho giao diện) và chạy lại toàn bộ trước khi báo xong.

---

## 1. KIẾN TRÚC VÀ CÔNG NGHỆ

Monorepo npm workspaces (`apps/*`), Node ≥ 20:

| Thư mục | Công nghệ | Vai trò |
|---|---|---|
| `apps/api` | NestJS 10 + Prisma 5 + **MySQL 8** (utf8mb4) | Toàn bộ nghiệp vụ, phân quyền, API `/api/*` (cổng mặc định 4000) |
| `apps/web` | Next.js 14 (app router) | Giao diện quản trị `/admin/<slug>`: route handler Next **dựng HTML phía máy chủ** (`lib/qldt/router.ts`, `views/*.ts`), dùng lại CSS/JS tĩnh ở `public/legacy` (cổng 3000) |
| `docs/` | Markdown | `PARITY.md` (mức tương đương bản WP), `GAP-ANALYSIS.md`, ảnh chụp `screenshots/` |
| `scripts/` | Node/bash | `dev.mjs`, `ui-check.sh` (dựng + chạy duyệt Chrome), `admin-dom.mjs` (kịch bản Playwright), các script đo/ảnh |

- Web gọi API bằng `callApi` (cookie phiên `dtlx_token` httpOnly, JWT có dấu vân tay mật khẩu → **đổi mật khẩu/khóa/ngừng công tác/đổi vai trò làm phiên cũ hết hiệu lực ngay**). CSRF bằng `dtlx_qldt_csrf` (HMAC theo token) cho mọi POST của web.
- Cấu hình `.env` (xem `.env.example`): `DATABASE_URL`, `DATABASE_URL_TEST` (tên DB kết thúc `_test`), `JWT_SECRET`, `PORT`, `WEB_ORIGIN`, `NEXT_PUBLIC_API_URL`, `API_URL`, `SITE_NAME` (tên trung tâm, in lên phiếu thu), `SEED_ADMIN_USER/PASSWORD`, `SEED_DEMO_PASSWORD`, SMTP (`SMTP_HOST/PORT/USER/PASS/FROM`), eSMS.
- Cache tài nguyên tĩnh: hằng `V='?ver=N'` trong `apps/web/lib/qldt/layout.ts` — **tăng N mỗi khi sửa file trong `public/legacy`**.
- Lệnh: `npm run dev:api`, `npm run dev:web`; `npx prisma migrate deploy --schema apps/api/prisma/schema.prisma` (gồm `0001_init`, `0002_rental_vehicles`, `0003_branches`); `prisma generate` **khi API đã dừng**; seed: `SEED_ADMIN_PASSWORD=… npx ts-node -P apps/api/tsconfig.json apps/api/prisma/seed.ts`; `npm run seed:demo -w apps/api` (dữ liệu "(mẫu)", chạy lại an toàn).
- Kiểm thử: `npm test -w apps/api` (jest, 23 suite/201 test), `npm run test:e2e -w apps/api` (supertest + MySQL thật, **--runInBand**, 232 test; **xóa sạch mọi bảng của DB `_test`** nên chỉ chạy trên `DATABASE_URL_TEST`), `UI_PASSWORD=<mật khẩu tài khoản test> bash scripts/ui-check.sh` (nest build → e2e dựng dữ liệu → next build → chạy API :4100 + web :3100 → Playwright 83 bước; không đụng cổng 3000/4000).

---

## 2. VAI TRÒ, QUYỀN, PHẠM VI DỮ LIỆU

Vai trò (`accounts.role`): `admin` (có cờ `superAdmin`), `giao_vien`, `sap_lich`, `hoc_vien`. Nhân sự nằm ở bảng `staff`, học viên ở `students`, tài khoản đăng nhập ở `accounts` (khóa 15 phút sau 5 lần sai; hỗ trợ hash PHP `$2y$`).

| Vai trò | Được làm | Phạm vi dữ liệu |
|---|---|---|
| **Quản trị viên cấp cao (super_admin)** | Mọi module; trang Chi nhánh; gán chi nhánh/phân quyền module cho nhân sự; tạo/sửa/ngừng nhân sự; sao lưu/khôi phục/đặt lại dữ liệu test | Tất cả chi nhánh (bộ lọc chi nhánh trên menu chỉ thu hẹp thêm) |
| **Quản trị viên** | Chỉ module trong `modulePermissions` (null = không có module nào ngoài trang không-module); luôn được học viên/lớp/lịch/tiến độ | Chỉ chi nhánh trong `branchIds` (chưa cấu hình = chi nhánh mặc định) |
| **Sắp lịch** | Trang: Tổng quan, Thông báo, Lịch tuần, Điểm danh, Lịch tổng, Học viên (thêm/sửa, **không** học phí, không Lưu trữ/Xóa), Lớp học (xem), Tiến độ, Giờ dạy, Đăng ký lịch, Xin nghỉ dạy | Chi nhánh của mình; **không thấy học phí/hợp đồng/nhận xét/đơn thanh toán** |
| **Giáo viên** | Lịch, điểm danh buổi mình dạy, xin nghỉ, lịch rảnh, xem học viên/lớp mình phụ trách; viết nhận xét (API) | **Không lọc theo chi nhánh**; lọc theo lớp phụ trách (lý thuyết/thực hành/bảng `class_teachers`); không tài chính, không liên hệ nhân sự |
| **Học viên** | Cổng học viên: tổng quan, lịch học (tự đặt/đổi/rút giờ), đơn trực tuyến, thông báo, hợp đồng (ký canvas), đóng học phí (báo chuyển khoản), tệp hồ sơ, chọn lần ghi danh | Chỉ dữ liệu của chính mình; mọi API nhân viên trả 403 |

23 module (`MODULES`): ghi-danh, dieu-chinh-dao-tao, lich-nghiep-vu, giao-vien-nghiep-vu, don-thue-xe, tai-san-cong-no, bao-cao-quan-tri, nhan-vien, xe-tap-lai, thue-xe, thu-chi, chi-phi-xe, hoc-phi, hop-dong, ho-so-so, sat-hach, bao-cao, nhat-ky, cong-cu, noi-dung-website, cai-dat, nhan-xet, bao-duong-xe. Trang không-module (mọi nhân viên vào, dữ liệu lọc theo phạm vi): dashboard, hoc-vien, lop-hoc, tien-do, lich-*, gio-day, xin-nghi, thong-bao, yeu-cau…

Quy tắc đã được kiểm chứng bằng e2e (ma trận 44 API × 5 vai trò + phạm vi dữ liệu): hợp đồng chỉ người có module `hop-dong`; nhận xét chỉ giáo viên hoặc module `nhan-xet`; đơn "xác nhận thanh toán" chỉ người có `hoc-phi`; Sắp lịch bị chặn `/requests-page`; tổng quan tài chính chỉ super_admin.

---

## 3. MÔ HÌNH DỮ LIỆU (Prisma — `apps/api/prisma/schema.prisma`)

Bảng chính: `accounts`, `staff` (có `branch_ids` JSON, `module_permissions` JSON, `teacher_type` Lý thuyết/Thực hành/Cả hai, `work_status` Đang làm việc/Tạm ngưng/Ngừng công tác), `courses`, `classes`, `class_teachers` (kind `lt`/`th`), `students`, `vehicles`, `sessions`, `session_participants` (kind participant/excluded/guest), `attendance`, `teacher_slots`, `requests`, `payments`, `exam_sessions`, `exam_results`, `audit_log`, `contracts`, `documents`, `notifications`, `vehicle_costs`, `student_feedback`, `vehicle_maintenance`, `qr_tokens`, `data_versions` (lịch sử thay đổi + kho cài đặt `option:*`), `backups`, `finance_entries`, `people` (hồ sơ cá nhân dùng chung theo CCCD), `business_operations`, `business_tokens` (mã chống gửi hai lần), `private_files` (mã hóa AES-256-GCM), `payroll`, `obligations`, `assets`, `rental_orders`, `rental_movements`, `revenue_entries`, `bank_transactions`, `rental_vehicles`, **`branches`**.

Điểm cần nhớ:
- **Chi nhánh**: `branches(code duy nhất in hoa, name duy nhất, status hoat_dong|ngung, …)`. Chi nhánh mặc định = **id nhỏ nhất**; tự tạo "Cần Thơ"/CT khi chưa có. Cột `branch_id INT NOT NULL DEFAULT 0` (0 = chi nhánh mặc định) trên: `students, classes, sessions, vehicles, rental_vehicles, payments, exam_sessions, exam_results, finance_entries, obligations, revenue_entries, bank_transactions`. `students.note` (Ghi chú).
- `students.fee_schedule` JSON `[{date, amount}]` (`date` có thể rỗng = "Chưa định ngày"); `extra_fees` JSON; `data` JSON chứa các trường ít dùng (`openingPaid`, `paidLegacy`, `events`, `studentRevision`, `person_id`, giấy khám…). Số "Đã thu" = `openingPaid + Σ payments` (hoặc `paidLegacy` nếu chưa có phiếu).
- 10 trạng thái học viên: Mới tiếp nhận, Chờ bổ sung, Đã duyệt hồ sơ, Đang học, Bảo lưu, Chờ thi, Đã thi đạt, Đã cấp GPLX, Nghỉ, Lưu trữ (chuyển trạng thái đúng trình tự; có lý do bắt buộc khi đổi trạng thái/lớp/hạng; `revision` chống ghi đè khi hai người cùng sửa).
- 15 hạng: A1, A, B1, B, C1, C, D1, D2, D, BE, C1E, CE, D1E, D2E, DE. Loại buổi: Lý thuyết, Thực hành, Mô phỏng, Thi; hạng mục buổi: ly_thuyet, sa_hinh, duong_truong, thi_thu, cam_ung, cam_ung_duong_truong, thi.
- Khóa xử lý bằng `GET_LOCK` MySQL (`withNamedLock`, khóa lịch `dtlx-calendar-write`, khóa phiếu thu theo học viên).

---

## 4. CHI NHÁNH VÀ LỌC DỮ LIỆU

- `BranchService` (`common/branch.service.ts`): CRUD (chỉ super_admin), mặc định tự tạo, `pick()` kiểm tra chi nhánh gán cho bản ghi (tồn tại, còn hoạt động trừ bản ghi đang thuộc nó, trong phạm vi người dùng), `usage()` (không xóa chi nhánh có dữ liệu/nhân viên; mặc định không xóa/ngừng được).
- `resolveBranchScope()` (thuần, có test): giáo viên/học viên không lọc; super_admin `ids=null` trừ khi chọn bộ lọc; quản trị/Sắp lịch bị giới hạn theo `branchIds` (mặc định = chi nhánh mặc định); chi nhánh mặc định luôn kèm `0`; bộ lọc cookie `dtlx_branch` (tách bằng `_` hoặc `,`) chỉ có tác dụng trong phạm vi được phép; chưa có chi nhánh = không lọc.
- **Lọc ở tầng Prisma** bằng middleware `$use` (`prisma/prisma.service.ts`) dựa vào `AsyncLocalStorage` (`common/request-context.ts`, đặt trong `AuthGuard`): thêm điều kiện `branchId IN (…)` cho 12 bảng có cột, lọc theo khóa ngoại cho bảng con (attendance, session_participants, qr_tokens, requests, contracts, student_feedback, vehicle_costs, vehicle_maintenance, assets, rental_orders, rental_movements, documents, private_files); `findUnique/update/delete` thêm điều kiện qua `AND` (khóa duy nhất giữ ở cấp ngoài); hoạt động cả trong transaction tương tác. Bản ghi mới tự gắn chi nhánh (buổi học ← lớp; phiếu thu, kết quả sát hạch ← học viên; còn lại ← chi nhánh đang chọn). Truy vấn raw (lịch sử thu gộp) tự thêm `s.branch_id IN (…)`. Công việc nền chạy **không lọc**. **Cầu ngắt**: lỗi nhắc `branch_id` hai lần liên tiếp thì tự tắt lọc và hiện cảnh báo đỏ ở trang Chi nhánh.
- Web: mục **Hệ thống → Chi nhánh** (super_admin); **bộ lọc chi nhánh** trong khối người dùng của thanh bên (nút viên mờ → bảng trắng: "Lọc theo chi nhánh", Chọn tất cả/Bỏ chọn, checkbox, Áp dụng; nhãn "Tất cả chi nhánh"/tên/"N chi nhánh"; **chỉ hiện khi người dùng có ≥ 2 chi nhánh**; đóng khi bấm ra ngoài). Ô Chi nhánh có ở form học viên, lớp, xe tập lái, xe cho thuê, nhân viên (checkbox nhiều chi nhánh, chỉ super_admin sửa); cột Chi nhánh ở danh sách học viên, lớp, xe, nhân viên.

---

## 5. TÍNH NĂNG THEO MÀN HÌNH (slug dưới `/admin/`)

- **dang-nhap**: đăng nhập; lần đầu chưa có nhân sự thì form tạo quản trị cấp cao.
- **dashboard**: thẻ số, 2 biểu đồ cột (doanh thu, trạng thái học viên; **rê chuột vào cột hiện chú giải**), lớp mở, bộ lọc doanh thu, tóm tắt tài chính (chỉ super_admin), đơn cần xử lý, Việc cần làm của Sắp lịch, giáo viên chưa có giờ dạy; cổng riêng cho học viên.
- **hoc-vien**: danh sách (lọc tên/mã/SĐT/CCCD, trạng thái, lớp, **hạng dạng chọn**, "của tôi"; cột Chi nhánh, Ghi chú cắt gọn + rê chuột xem đủ; gán người phụ trách hàng loạt — thanh **ẩn cho tới khi tick**, có "Đã chọn N"; nút Lưu trữ (có lý do + revision), nút **Xóa** vĩnh viễn), form thêm/sửa, chi tiết, in Phụ lục X (đơn đề nghị học) và XI (bản khai thời gian lái xe an toàn). **Ghi danh / chuyển lớp** (`ghi-danh`, hồ sơ cá nhân dùng chung theo CCCD).
  - Form: thẻ **Thông tin chính** (Chi nhánh, Họ tên, SĐT, Ngày sinh, CCCD, Địa chỉ, Hạng + khóa, Lớp, Trạng thái khi sửa, Người phụ trách; mục thu gọn "Thông tin định danh bổ sung") → **Học phí và khoản phí khác** → **Giấy tờ** (tick nhận trực tiếp/tải tệp, kho mã hóa) → **Nguồn và ghi chú** → mục thu gọn **"Thông tin bổ sung (ít dùng)"** (mã hồ sơ, email, liên hệ khẩn cấp, trạng thái khi tạo, pháp lý, GPLX, giấy khám sức khỏe +12 tháng, tài khoản đăng nhập) → lý do thay đổi. Mục thu gọn **tự mở** khi có ô không hợp lệ hoặc khi quay lại sau lỗi có tên đăng nhập. Nháp được giữ 30 phút khi lưu lỗi (mật khẩu không giữ).
  - **Chi tiết** (gọn): đầu trang (avatar, tên, mã, trạng thái, lớp, chi nhánh, hạng, nút), dải số liệu (hồ sơ n/N, theo quy định, tổng/đã đóng/còn phải đóng + quá hạn), lưới thông tin 3–4 cột, **6 mục thu gọn** mặc định đóng (Kiểm tra hồ sơ tiếp nhận dạng nhãn ✓/✗, Giấy tờ đã nộp, Hồ sơ theo quy định hiện hành [TT 14/2025/TT-BXD, 17/2026, 108/2026/TT-BCA], Nội dung học + giờ online, Học phí và thanh toán [tự mở nếu quá hạn], Lịch sử hồ sơ). Nhân viên/giáo viên có trang chi tiết cùng kiểu (3 mục: Giấy tờ, Tiêu chuẩn giáo viên theo NĐ 94/2026/NĐ-CP, Lịch sử công tác).
- **lop-hoc** (`class-form`): danh sách (Chi nhánh); form **gọn**: Khóa học*, Tên lớp*, Chi nhánh, Ngày khai giảng* (bắt buộc), **Giáo viên thực hành** (chỉ loại Thực hành/Cả hai; tìm; tick nhiều; "mặc định"), **Xếp học viên vào lớp** (tìm tên/SĐT, Chọn tất cả đang hiện, Bỏ chọn, "Đã chọn N"; chỉ hiện học viên cùng hạng, cùng khóa hoặc chưa chọn khóa, cùng chi nhánh, chưa có lớp); mục thu gọn "Thông tin thêm" (hạng, sĩ số tối đa mặc định 30, ngày kết thúc, sân tập, trạng thái, phần sát hạch, nội dung học). **Không còn ô giáo viên lý thuyết nhưng sửa lớp giữ nguyên giá trị cũ.** Khi lưu (chỉ quản trị): học viên phải hợp lệ, không Nghỉ/Lưu trữ, cùng hạng, cùng khóa (hoặc chưa chọn), chưa thuộc lớp khác, cùng chi nhánh, tổng sĩ số ≤ tối đa; vi phạm → báo lỗi nêu tên + lý do và **không lưu gì**.
- **noi-dung-website** (Khóa học + Nội dung học), **nhan-vien** (tài khoản, giấy tờ giáo viên, phân quyền module, lịch sử công tác), **ho-so-so** (kho hồ sơ số), **cai-dat-giay-to** (giấy tờ theo hạng), **sat-hach** (đợt thi, kết quả từng phần, chống ghi đè), **tien-do**, **dieu-chinh-dao-tao** (7 loại đề nghị: chuyển lớp, bảo lưu, học lại, nghỉ, học phí, hoàn tiền, bàn giao GPLX; có dấu vân tay hồ sơ), **nhan-xet** (nhận xét sau buổi học).
- **Lịch**: `lich-ca-nhan` (tháng/tuần/ngày; kéo thả; hộp thoại xếp lịch; **trên điện thoại ≤768px là lưới tháng/tuần thu gọn có chấm màu + danh sách buổi của ngày chọn**; trang lịch lấp đầy chiều ngang), `lich-tong` (lưới giáo viên × 30 phút, in, xuất Excel), `lich-hoc` (điểm danh theo danh sách lớp, giờ/km gợi ý, kết quả thực hành, chỉ quản trị sửa buổi đã điểm danh có lý do), `gio-day`, `xin-nghi`, `giao-vien-nghiep-vu` (lịch rảnh, đăng ký lịch dạy, đối soát tiền dạy), `lich-nghiep-vu` + `dang-ky-lich` (duyệt học bù/bảo lưu/đổi/đặt giờ — ba kiểu đề nghị book/move/swap dùng chung một định dạng và một máy trạng thái), tự đặt giờ của học viên (`qldt-selfbook.js`), điểm danh QR.
- **Tài chính**: `hoc-phi`, `hop-dong` (lập/sửa/xóa khi chưa ký; học viên ký canvas PNG; chốt snapshot), `thu-chi` (chứng từ chờ duyệt, chống trùng, đảo, danh mục, sao kê CSV ghép), `chi-phi-xe`, `bao-duong-xe`, `tai-san-cong-no`, `bao-cao-quan-tri`, `bao-cao` (thống kê, tỷ lệ đậu, cảnh báo giấy tờ ≤30 ngày), `xe-tap-lai`, `thue-xe` + `don-thue-xe` (cọc giữ hộ, giao/nhận xe).
- **Hệ thống**: `thong-bao`, `nhat-ky` (lọc phân hệ), `cai-dat` (email/SMS eSMS/VietQR/MoMo/ZaloPay), `cong-cu` (xuất CSV có BOM, PDF in, sao lưu mã hóa + checksum, khôi phục có sao lưu trước), `dat-lai-du-lieu` (chỉ cấp cao, có sao lưu trước), `chi-nhanh`. Việc nền hằng ngày: nhắc lịch ngày mai, nhắc nợ thứ Hai, nhắc hạn đợt (3/0/−1/−7 ngày; **bỏ đợt không ngày**), quét giấy tờ hết hạn 30 ngày.

---

## 6. QUY TẮC HỌC PHÍ, PHIẾU THU, XÓA

- **Lịch đóng** (`common/fee-schedule.ts`, `planFeeSchedule`): *đóng đủ một lần* (Đóng trước = Tổng + "Không chia đợt" → một dòng); *đóng trước một phần P<T + N đợt (1–100)* → phần còn lại chia đều N đợt, **đợt cuối nhận phần dư**; *không đóng trước* → N đợt hoặc "Không chia đợt" (chưa lập lịch). Tổng các đợt luôn bằng tổng học phí, số tiền nguyên dương. Lỗi chặn: Đóng trước > Tổng; < Tổng mà "Không chia đợt"; = Tổng mà chia đợt; phần còn lại < số đợt. **Đợt sau đóng trước được bỏ trống ngày** (xếp cuối, không bao giờ quá hạn, không nhắc hạn, hiện "Chưa định ngày"); dòng Đóng trước luôn có ngày và khóa số tiền. Form có dòng **diễn giải cách tính** (JS).
- **Đóng trước = đã thu**: khi **tạo** hồ sơ có Đóng trước > 0 và ngày ≤ hôm nay → tự lập phiếu thu (phân bổ theo hạn đóng, ghi nhật ký) rồi **mở thẳng trang in phiếu**; sửa hồ sơ cũ **không** tự lập phiếu. Phân bổ tiền theo thứ tự hạn đóng, đóng vượt đợt thì trừ tiếp đợt sau.
- **Phụ phí**: công nợ riêng (loại: khám sức khỏe thu hộ, ảnh thẻ/hồ sơ, học bổ sung LT/TH/mô phỏng/cabin/DAT, ôn tập/thuê xe sát hạch, phí sát hạch thu hộ, thi lại, cấp GPLX thu hộ, khoản khác; **hạn bắt buộc**), thu vào sổ thu chi (mô tả `Hồ sơ #<id> — <loại> — <ghi chú>`), không cộng vào học phí; hiện trong lịch sử thu (nhãn "Phụ phí") và in được.
- **Học phí / Công nợ**: 5 ô tổng hợp (Hồ sơ còn nợ, Tổng còn nợ học phí, Quá hạn [số hồ sơ], Còn nợ phí khác, Đã thu trong tháng); lọc: tìm, hạng, lớp, tình trạng hạn (quá hạn, sắp đến hạn ≤7 ngày, chưa đến hạn, chưa định ngày, chưa lập lịch, chỉ nợ phí khác), nợ từ, sắp xếp; cột Học viên, Hạng/Lớp, Chi nhánh (theo phạm vi), Tổng, Đã thu + thanh %, Còn nợ, Tình trạng hạn, Thu gần nhất, Nợ phí khác, nút Thu tiền. **Lịch sử thu gộp** học phí + phụ phí bằng UNION SQL (lọc từ-đến ngày, hình thức, loại khoản, người thu; "Tháng này/Hôm nay"; tổng tiền theo bộ lọc; phân trang SQL). Nạp trước tổng đã thu/ngày thu gần nhất/công nợ phụ phí, không truy vấn lặp.
- **Phiếu thu C40-BB** (`views/phieu-thu.ts`, Thông tư 107/2017/TT-BTC): trang độc lập A5 ngang, Times New Roman, nhãn xanh `#1c2b63`, ô điền đường chấm, **mọi ô chữ đen sửa được tại chỗ** (Enter = xong), tick "Thêm dấu THU HỘ" (mặc định bật nếu nội dung có "thu hộ"), số tiền bằng chữ qua `moneyToWords` (1.030.000 → "Một triệu không trăm ba mươi nghìn đồng"; 105 → "Một trăm lẻ năm đồng"; 1 tỷ → "Một tỷ đồng"). Mã QHNS/Quyển số/Nợ/Có để trống (sửa được). Không in chứng từ điều chỉnh (số âm).
- **Xóa phiếu thu nhập sai** (chỉ quản trị): chỉ phiếu dương chưa có chứng từ điều chỉnh đi kèm; bản sao vào `data_versions` + nhật ký; "Đã thu"/công nợ tự tính lại; có trang xác nhận. Giữ lệnh "Điều chỉnh" (chứng từ âm, có duyệt).
- **Xóa vĩnh viễn học viên** (chỉ quản trị, `student-delete.service.ts`): chặn nếu có hợp đồng đã ký, điểm danh, kết quả sát hạch, nhận xét, tệp giấy tờ, phụ phí đã thu, đã xếp vào buổi, hoặc hồ sơ ghi danh khác dùng chung hồ sơ cá nhân (gợi ý "Lưu trữ"); nếu được: lưu bản sao đầy đủ → xóa đơn từ, hợp đồng chưa ký, hồ sơ cá nhân, tài khoản, thông báo; hủy phụ phí chưa thu; xóa phiếu thu; xóa hồ sơ. Trang xác nhận liệt kê dữ liệu sẽ mất + tick "Tôi hiểu…".
- **Tài khoản học viên**: chỉ tạo khi nhập tên đăng nhập hoặc bấm "Tạo mật khẩu" (tự điền tên đăng nhập theo SĐT); có tên đăng nhập mà để trống mật khẩu → **tự sinh 8 ký tự** (chữ thường+số, bỏ ký tự dễ nhầm), **chỉ hiện một lần** (lưu tạm trong bộ nhớ API theo tài khoản người thao tác, không đưa lên URL); mật khẩu tự nhập ≥ 6 ký tự; **không tự điền tên đăng nhập khi gõ SĐT**.

---

## 7. QUY ƯỚC GIAO DIỆN

- Dùng class `dtlx-qldt-*` của `public/legacy/qldt.css`; JS gốc: `qldt.js`, `qldt-mobile.js`, `qldt-select.js`, `qldt-time24.js`, `dialog.js`, `qldt-board.js`, `qldt-calendar.js`, `qldt-selfbook.js`, **`qldt-table.js`** (mới).
- **Mọi bảng dữ liệu** `table.dtlx-qldt-table`: **kẻ sọc zebra** (`tr.dtlx-alt`) + **phân trang 20 dòng/trang**: danh sách lớn phân trang ở máy chủ (học viên, công nợ, lịch sử thu, lớp, nhân viên, điểm danh, nhật ký — mỗi trang 20); bảng còn lại tự cắt trang phía trình duyệt (Trước/Sau, số trang, "a–b / N"); bảng có ô nhập, `rowspan` hoặc đã có phân trang máy chủ chỉ kẻ sọc; in thì hiện đủ dòng.
- Ô thao tác `td.dtlx-qldt-row-actions` **phải giữ `display: table-cell`** (không đặt `display:flex` trực tiếp trên `<td>` — làm mất nền/đường kẻ ở phần thừa của dòng). Mọi ô bảng có test kiểm `display:table-cell` trên 33 trang.
- Phần tử mới đặt ở cấp cao nhất của vùng chính phải tính tới JS "form workspace" của `qldt.js` (nó gom các thẻ `.dtlx-qldt-card` có `<form>` thành nút): thẻ thu gọn dùng `<details class="dtlx-sec">` **không** mang class `dtlx-qldt-card`. CSS của theme có thể ghi đè `select/button` — đặt lại margin/height/appearance khi cần.
- Điện thoại ≤ 768px: bảng chuyển thành thẻ có nhãn cột; lịch dùng lưới thu gọn; menu kéo ra; không tràn ngang. Trang lịch không giới hạn chiều rộng (đã bỏ `max-width: 1440px`).

---

## 8. TRẠNG THÁI KIỂM CHỨNG (21/11/2026)

- `tsc` api + web sạch; jest 201 test; e2e 232 test (MySQL thật); Playwright **83 bước đạt, 0 lỗi** (gồm: đăng nhập/CSRF, khung trang, từng module cho 4 vai trò, form học viên đủ luồng, chia đợt, phiếu thu in, chi nhánh + bộ lọc, xóa phiếu/học viên, ô xếp học viên vào lớp, zebra/phân trang, hover biểu đồ, lịch lấp đầy ngang, lịch điện thoại, mọi ô bảng là table-cell).
- Database chính đã áp migration `0003_branches`; tài khoản `admin` là super_admin (mật khẩu đã đặt lại, nên đổi ngay).

## 9. HẠN CHẾ / VIỆC CÒN MỞ (phải nói rõ khi báo cáo)

1. Giáo viên **không vào được mục "Nhận xét học viên" trên giao diện** (module `nhan-xet` không cấp cho giáo viên) dù API cho phép giáo viên viết nhận xét cho học viên mình — cần quyết định mở hay không.
2. Danh sách xe, khóa học (kèm giá), nhân viên (rút gọn, không liên hệ) mọi nhân viên đều đọc được qua API vì form xếp lịch cần dữ liệu này.
3. Danh sách công nợ nạp toàn bộ học viên rồi lọc trong bộ nhớ (ổn tới vài nghìn hồ sơ; lớn hơn nên chuyển lọc xuống SQL). Mỗi trang gọi thêm một API lấy trạng thái bộ lọc chi nhánh.
4. Form lớp xếp học viên **chưa "chốt nội dung học theo khóa"** cho học viên mới (chỉ cập nhật lớp, khóa, sự kiện hồ sơ, nhật ký).
5. Chưa kiểm với SMTP/eSMS thật (đường gửi ngoài kiểm bằng bản giả); Zalo OA, nhập Google Sheet hoãn; chưa duyệt từng màn hình trên điện thoại thật; chưa so từng điểm ảnh với bản WP (không cần).
6. Prompt/giá trị chưa xác nhận với người dùng, đang dùng mặc định: Mã QHNS/Quyển số/Nợ/Có trên phiếu để trống; sổ thu chi lọc theo chi nhánh (dòng cũ = chi nhánh mặc định); cho phép xóa phiếu thu/học viên theo điều kiện ở mục 6.

## 10. YÊU CẦU BÁO CÁO SAU MỖI LẦN LÀM

(a) file mới/sửa; (b) cách kiểm tra trên giao diện; (c) **phần đã chạy thật** (jest/e2e/Playwright, số lượng đạt) và **phần chưa chạy**; (d) việc còn mở và rủi ro; (e) cách quay lại (git). Khi thêm tính năng: cập nhật `docs/PARITY.md`, thêm test e2e/Playwright, tăng `ver=N` nếu sửa `public/legacy`.
