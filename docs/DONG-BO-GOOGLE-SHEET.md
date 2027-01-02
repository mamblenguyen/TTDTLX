# Đồng bộ lịch sân thô sang Google Sheet (LLV)

Hệ thống là nơi xếp lịch. Mỗi buổi **sân thô** đã thành lịch chính thức được ghi vào Google Sheet LLV: đúng **tab tháng** (vd `LLV T12.26`), đúng **cột thầy**, đúng **dòng ngày × Sáng/Chiều/Tối**, **mỗi học viên một dòng** trong ô:

```
7h30-11h | Sân thô | Họ tên | dd/mm/yyyy | Lớp | SĐT | - | Xe 65A-xxx.xx
```

## Nguyên tắc an toàn (vì người sắp lịch vẫn sửa tay trên sheet)
- Chỉ **thêm hoặc xóa đúng dòng do hệ thống đã ghi**, và chỉ khi dòng đó còn **nguyên văn**.
- Dòng bạn đã **sửa tay** thì hệ thống **không đụng**, chỉ báo ở mục "Cần kiểm tra".
- Dòng người khác nhập trong cùng ô (DAT, KDC, ghi chú…) **được giữ nguyên**.
- Học viên đã có sẵn một dòng "Sân thô" trong ô (nhập tay trước đó) thì **không thêm dòng trùng**.
- Ô **gộp nhiều dòng** khi công tắc "Tự gộp ô" **tắt** (hoặc cách ghi không hỗ trợ gộp/tách): nếu ô gộp **trống** (hoặc chỉ có dòng do hệ thống đã ghi) và nằm gọn trong một ngày thì hệ thống ghi vào ô chính của vùng gộp (dòng ghi sẵn giờ `7h30-11h…` nên vẫn nhận ra buổi). Khi công tắc **bật**, xem mục "Gộp ô theo buổi liên tục" ở trên. Nếu ô gộp **đã có chữ khác** (NGHỈ, DAT cả ngày…), hoặc gộp lấn qua nhiều ngày / nhiều thầy thì không ghi, chỉ báo ở mục "Cần kiểm tra".
- Thầy hoặc ngày không có trên sheet: không ghi, chỉ báo.
- Chỉ xử lý từ 7 ngày trước đến 60 ngày sau.

## Gộp ô theo buổi liên tục (công tắc "Tự gộp ô")
- **Buổi đơn lẻ** của một thầy nằm riêng ở dòng Sáng, Chiều hoặc Tối của nó, không gộp.
- **Hai buổi liên tục của cùng một thầy trong ngày** (Sáng+Chiều, Chiều+Tối, hoặc cả ba) thì hệ thống **gộp các dòng đó thành một ô**; các dòng của các học viên nằm trong ô chính.
- **Hủy bớt một buổi** thì ô được **tách lại**, dòng còn lại trả về đúng dòng của buổi đó. Ô gộp trống có sẵn trong mẫu mà chỉ có một buổi thì cũng được tách ra.
- **Không bao giờ đổi cấu trúc** khi các ô liên quan có **chữ của người khác** (NGHỈ, DAT…), khi ô gộp ngang qua nhiều thầy, hoặc lấn ra ngoài ba dòng Sáng/Chiều/Tối (kể cả dòng xe). Khi đó hệ thống chỉ báo ở mục "Cần kiểm tra".
- Thứ tự thao tác: tách ô → ghi chữ → gộp ô (gộp sau cùng để không mất chữ).
- Tắt công tắc (Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet → "Tự gộp ô…") thì hệ thống chỉ ghi chữ, không gộp/tách ô. Cần cách ghi Apps Script, OAuth2 hoặc khóa Google; thiếu thì tự bỏ qua.
- **Apps Script:** mã có thêm lệnh gộp/tách ô. Nếu bạn đã triển khai bản cũ, hệ thống vẫn ghi bình thường nhưng báo "bản cũ": hãy dán lại mã mới (nút "Sao chép đoạn mã Apps Script"), rồi **Triển khai → Quản lý bản triển khai → Chỉnh sửa → Phiên bản mới**.

## Lịch học gõ tay hoặc sửa trên Sheet: hộp "Thay đổi từ Sheet chờ duyệt"
Hệ thống **không tự áp dụng** thay đổi lịch học từ Sheet. Mỗi lần quét nó **phát hiện** rồi **đề nghị**, bạn bấm **Áp dụng** hoặc **Bỏ qua** từng dòng (Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet → khung "Thay đổi từ Sheet chờ duyệt"; công tắc "Phát hiện lịch học gõ tay hoặc sửa trên Sheet để bạn duyệt", mặc định bật).
- **Thêm buổi:** dòng học viên gõ tay, đúng mẫu `7h30-11h | DAT | Họ tên | dd/mm/yyyy | Lớp | SĐT | … `, khớp **đúng một học viên đã có** trong hệ thống (họ tên + ngày sinh; lệch ngày sinh thì phải cùng SĐT). Thầy lấy theo cột, ngày/buổi theo dòng, giờ theo đầu dòng (không ghi giờ thì theo giờ chuẩn của buổi: Sáng 7h30–11h, Chiều 13h–17h30, Tối 18h–21h). **Không bao giờ tạo học viên mới**: dòng không khớp (hoặc trùng nhiều người) bị bỏ qua và chỉ đếm/hiện ví dụ.
- **Loại buổi:** nhận chữ `Sân thô`, `Sa hình`, `DAT`/`Đường trường`, `Thi thử`. `KDC` là buổi **sân thô tập tại KDC** (không tập trong sân): loại sân thô, địa điểm ghi `KDC`. Chữ lạ khác ở cột này được hiểu là **địa điểm** của buổi, còn **loại buổi** bạn chọn khi áp dụng. `Cảm ứng`, `Thi`, `Lý thuyết` chưa nhận từ Sheet (xếp ở trang Lịch học).
- **Không có biển số xe vẫn tạo được buổi** (dòng có `Xe 65A-…` thì gắn đúng xe nếu có trong hệ thống). Mọi quy tắc khác vẫn áp dụng (hạng thầy, thầy nghỉ, trùng lịch…): không đạt thì hiện **lý do** ngay trong hộp, **không ghi đè** dòng trên Sheet.
- **Đổi buổi:** dòng sân thô hệ thống đã ghi bị kéo sang thầy/ngày/buổi khác hoặc sửa giờ, xe → đề nghị đổi đúng buổi đó (chỉ buổi **một học viên**; buổi nhóm chỉ báo, chỉnh ở trang Lịch học).
- **Dòng bị xóa:** chỉ báo, hệ thống **không tự hủy** buổi.
- Áp dụng **im lặng**: không gửi thông báo cho thầy hay học viên. Bỏ qua rồi thì không hiện lại (trừ khi dòng trên Sheet đổi nội dung). Chỉ xét từ hôm nay đến 60 ngày sau.

## Đồng bộ hai chiều tự động: NGHỈ và thầy bận
Mỗi lần quét (ngay khi có thay đổi trong hệ thống, và định kỳ 2 phút để bắt thay đổi trên Sheet), nếu **Bật đồng bộ tự động** đang tick:

**1. Lịch nghỉ hai chiều** (công tắc "Tự đồng bộ lịch nghỉ hai chiều", mặc định bật)
- **Sheet → hệ thống:** ô ghi **NGHỈ** (ô lẻ hoặc ô gộp) tự thành khung nghỉ đã duyệt trong hệ thống; **xóa chữ NGHỈ** thì khung nghỉ do chính hệ thống tạo ra tự được gỡ. Khung nghỉ do người khác nhập (thầy xin nghỉ, người sắp lịch nhập) **không bao giờ bị tự gỡ**.
- **Hệ thống → Sheet:** khung nghỉ nhập trong hệ thống tự ghi chữ **NGHỈ** vào ô **trống** của thầy (đúng buổi); gỡ khung nghỉ thì gỡ đúng chữ NGHỈ do hệ thống ghi. Ô đã có chữ khác thì không ghi và báo ở "Cần kiểm tra". Nghỉ chỉ một phần buổi (vd. 8h–10h) chưa ghi lên Sheet (đặt nghỉ trọn buổi để ghi).
- **Im lặng:** không gửi gì cho thầy hay học viên. Nếu có buổi **đã xếp trùng** lịch nghỉ mới nhập từ Sheet, hệ thống chỉ **báo trong hệ thống cho người sắp lịch và quản trị** (thầy, ngày, giờ, học viên/lớp, mã buổi), **không tự đổi hay hủy** buổi nào.
- **An toàn:** chỉ xét tab nhận ra được cấu trúc và thầy có cột trên tab; gỡ hàng loạt (nhiều và quá nửa) chỉ thực hiện khi lần quét kế tiếp vẫn thấy y như vậy (tránh gỡ nhầm do Sheet đọc lỗi); chỉ từ hôm nay đến 60 ngày sau.

**2. Thầy bận theo Sheet** (công tắc "Coi thầy đang có buổi khác trên Sheet là bận khi hệ thống tự xếp", mặc định bật)
- Ô của thầy có nội dung khác (DAT, KDC, cảm ứng, trực thi, ghép… ; không phải NGHỈ, không phải dòng sân thô) thì thầy được coi là **bận** đúng giờ ghi ở đầu dòng (vd. `7h30-11h`, `8h-18h`); không ghi giờ thì bận cả buổi của ô (ô gộp: cả các buổi trong ô).
- Chỉ dùng khi **hệ thống tự xếp** (link đăng ký sân thô, đặt giờ, xếp trọn gói): hệ thống sẽ không xếp sân thô cho thầy vào giờ bận. **Không tạo buổi nào từ các dòng đó và không chặn người sắp lịch xếp tay.**
- Nút **Xem thầy đang bận theo Sheet** (khung "Nhập lịch nghỉ…") liệt kê những gì đang được coi là bận.
- Lịch học trên Sheet **không bao giờ tạo học viên mới** trong hệ thống.

## Nhập lịch nghỉ của thầy từ chữ "NGHỈ" trên Sheet
Người sắp lịch đánh dấu thầy nghỉ bằng chữ **NGHỈ** trên Sheet (thường là ô gộp cả ngày), nhưng hệ thống chỉ biết lịch nghỉ nhập trong chính nó, nên có thể xếp học viên vào buổi của thầy đang nghỉ. Nút này nối hai bên:
- **Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet → "Nhập lịch nghỉ của thầy từ chữ NGHỈ trên Sheet"**: **Xem trước các ô NGHỈ** (chỉ đọc) → xem danh sách → **Tạo … lịch nghỉ mới**.
- Đọc các ô NGHỈ trên Sheet từ hôm nay tới 60 ngày sau. Ô gộp Sáng+Chiều+Tối = nghỉ cả ngày; ô lẻ = nghỉ đúng buổi đó; các buổi liên tục gộp thành một khung. Chỉ tính chữ **NGHỈ** (kể cả "NGHỈ PHÉP", "NGHỈ CẢ NGÀY"); ô **DAT**, KDC hay ghi chú khác không tính.
- Tạo **khung nghỉ đã duyệt** (cùng loại lịch nghỉ thầy xin trong hệ thống) nên từ đó hệ thống **không xếp thầy vào buổi đó** nữa. Khung giờ: Sáng 00:00–12:00, Chiều 12:00–17:30, Tối 17:30–23:59.
- **Không gửi thông báo** cho thầy hay học viên. **Không tự đổi hay hủy** buổi đã xếp: các buổi đã xếp trùng lịch nghỉ chỉ được **liệt kê** (thầy, ngày, giờ, học viên/lớp, mã buổi) để bạn tự liên hệ và chỉnh.
- Chạy lại không tạo trùng: khung nghỉ đã có trong hệ thống (do bạn nhập hoặc lần nhập trước) được nhận ra và bỏ qua. Tên thầy trên Sheet không khớp thầy nào trong hệ thống sẽ được báo riêng.
- Nút này **không ghi gì lên Sheet**.

## Cách thiết lập (một lần)
1. **Tạo tài khoản dịch vụ**: Google Cloud Console → tạo dự án (miễn phí) → bật **Google Sheets API** → IAM & Admin → Service Accounts → tạo tài khoản → tab Keys → Add key → JSON → tải file về.
2. **Dán khóa vào CMS** (không cần sửa file `.env`, không đưa vào git, không dán vào chat): Cài đặt → Cấu hình sân thô → thẻ "Đồng bộ sang Google Sheet" → ô **Khóa tài khoản dịch vụ Google** → dán nội dung file `.json` (hoặc chọn file) → **Lưu khóa**. Hệ thống kiểm tra định dạng, **mã hóa** khóa rồi mới lưu, và **không bao giờ hiện lại** khóa (chỉ hiện email). Có thể **Thay khóa** hoặc **Xóa khóa** bất cứ lúc nào.
   - Khóa được mã hóa bằng `JWT_SECRET` của server: nếu sau này đổi `JWT_SECRET` thì phải nhập lại khóa.
   - (Tùy chọn, cho người triển khai) vẫn có thể đặt biến môi trường `GOOGLE_SERVICE_ACCOUNT_JSON` (JSON hoặc base64); khóa nhập ở CMS được ưu tiên hơn.
3. **Chia sẻ Google Sheet** cho email của tài khoản dịch vụ (dạng `...@...iam.gserviceaccount.com`, hiện ngay trên màn hình cài đặt sau khi lưu khóa) với quyền **Người chỉnh sửa**. Sheet phải là Google Sheet thật (nếu là file xlsx tải lên thì "Lưu dưới dạng Google Trang tính").
4. Vào **Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet**: dán đường dẫn sheet → **Lưu** → **Kiểm tra kết nối** → **Xem trước (không ghi)** → xem kết quả → tick **Bật đồng bộ tự động** → **Lưu**.

**Nên thử trên một bản sao của sheet LLV trước.** Tab phải tên đúng mẫu `LLV T{tháng}.{yy}` (đổi mẫu bằng biến `SHEETS_TAB_PATTERN`); cột thầy khớp tên thầy trong hệ thống (không phân biệt dấu, hoa thường, bỏ chữ "Thầy": `KHƯƠNG` = `Thầy Khương`).

## Khi nào ghi
- **Ngay khi lưu lịch:** mọi thay đổi buổi sân thô (đăng ký, duyệt, hủy, đổi thầy/xe/giờ, thêm hoặc bớt học viên khỏi buổi, ở trang Lịch học hay do học viên tự đăng ký) đều tự đẩy đồng bộ. Điều chỉnh ở **Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet → Độ trễ đồng bộ sau khi lưu lịch (phút)**:
  - **0** (mặc định): ghi ngay khi lưu, thường mất khoảng 1–3 giây (chờ dữ liệu kịp lưu, rồi Google ghi).
  - **1** (hoặc số phút khác, tối đa 60): ghi sau chừng đó phút kể từ thay đổi đầu tiên; các thay đổi liên tiếp trong lúc chờ được gom vào một lần ghi.
- Thay đổi xảy ra lúc đang ghi dở sẽ được xếp hàng chạy lại ngay sau đó, không bị sót.
- Thay đổi **không liên quan sân thô** (lý thuyết, học phí…) không gọi Google: hệ thống so với những gì đã ghi, thấy không đổi thì bỏ qua.
- Ngoài ra hệ thống vẫn **quét lại mỗi 2 phút** làm lưới an toàn (bắt thay đổi bị sót, ví dụ máy chủ vừa khởi động lại, hoặc người sắp lịch sửa sheet). Có nút **Đồng bộ ngay** để chạy tay.

## Cách 2: ghi bằng Apps Script (khi tổ chức Google chặn tạo khóa tài khoản dịch vụ)
Dùng khi chính sách của tổ chức Google Workspace chặn tạo khóa JSON (`iam.managed.disableServiceAccountKeyCreation`) và bạn không có quyền tắt. Cách này **không cần Google Cloud, không cần khóa JSON, không cần chia sẻ sheet cho ai**: một đoạn mã nhỏ gắn trong chính Google Sheet, chạy bằng tài khoản của chủ sheet. Phần xếp lịch và các nguyên tắc an toàn ở trên giữ nguyên.

1. Vào **Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet → Cách 2 → Thiết lập**.
2. Bấm **Tạo mã bí mật** và **Sao chép đoạn mã Apps Script** (đoạn mã cũng có ở `docs/apps-script/ghi-lich-san-tho.gs`).
3. Mở Google Sheet LLV bằng tài khoản chủ sheet → **Tiện ích → Apps Script** → xóa mã mẫu → dán đoạn mã → thay `DAN_MA_BI_MAT_VAO_DAY` bằng mã bí mật vừa tạo → **Lưu**.
4. **Triển khai → Triển khai mới → loại "Ứng dụng web"** → *Thực thi bằng*: **Tôi** → *Ai có quyền truy cập*: **Bất kỳ ai** → **Triển khai**, cấp quyền khi Google hỏi (Google có thể cảnh báo "ứng dụng chưa được xác minh": chọn Nâng cao → Tiếp tục, vì đây là mã của chính bạn). Sao chép **địa chỉ ứng dụng web** (kết thúc bằng `/exec`). Mở địa chỉ đó trên trình duyệt: thấy `{"ok":true,…}` là đã triển khai đúng.
5. Dán địa chỉ và mã bí mật vào hệ thống → **Lưu**. Rồi dán đường dẫn/ID sheet → **Lưu** → **Kiểm tra kết nối** → **Xem trước** → bật đồng bộ như cách 1.

Lưu ý:
- Địa chỉ phải là `https://script.google.com/macros/s/…/exec` (hoặc `…/a/macros/<tên miền>/s/…/exec`); địa chỉ khác bị từ chối.
- Quyền truy cập "Bất kỳ ai" là bắt buộc để máy chủ gọi được. Người ngoài chỉ ghi được khi biết **cả** địa chỉ lẫn mã bí mật; mã sai thì không ghi gì. Nếu Workspace của bạn cấm chia sẻ kiểu này, cách 2 cũng không dùng được.
- Mã Apps Script kiểm tra ID sheet: dán nhầm vào sheet khác thì từ chối.
- Mỗi lần **sửa** mã Apps Script phải **Triển khai → Quản lý bản triển khai → Chỉnh sửa → Phiên bản mới**, nếu không bản cũ vẫn chạy.
- Địa chỉ và mã bí mật được mã hóa trước khi lưu (như khóa Google) và không bao giờ hiện lại. Đổi mã: sửa trong Apps Script, triển khai bản mới, rồi lưu lại ở hệ thống.
- **Chọn cách ghi ngay trong CMS:** có thể cấu hình **cả hai** (khóa tài khoản dịch vụ Google và Apps Script), mỗi cách giữ riêng, rồi chọn một trong hai ở mục **Cách ghi Google Sheet** (nút **Dùng cách này**). Nhập xong cách nào thì hệ thống chuyển sang dùng cách đó; đổi qua lại không mất cấu hình. Chỉ chọn được cách đã cấu hình. Xóa cấu hình của cách đang dùng thì hệ thống quay về cách còn lại (nếu có).

## Cách 3: OAuth2 (ghi bằng chính tài khoản Google của chủ sheet)
Dùng khi không tạo được khóa tài khoản dịch vụ (cách 1) và không muốn dùng Apps Script (cách 2). Hệ thống ghi vào sheet **với tư cách một tài khoản Google** sau khi quản trị bấm "Kết nối tài khoản Google" một lần. Hệ thống giữ token làm mới (mã hóa) và tự lấy token truy cập khi cần. Chỉ xin quyền Google Sheets (và email để hiển thị tài khoản đã kết nối).

Điều kiện: server phải có biến `WEB_ORIGIN` đúng địa chỉ website (đã có sẵn vì dùng cho link đăng ký sân thô). Địa chỉ chuyển hướng cần khai ở Google là `<WEB_ORIGIN>/api/sheet-sync/oauth/callback` (CMS hiện sẵn địa chỉ này kèm nút sao chép).

1. **Google Cloud Console** (đăng nhập bằng tài khoản chủ sheet) → chọn dự án → **APIs & Services → Library → Google Sheets API → Enable**.
2. **OAuth consent screen** (hoặc *Google Auth platform*): đặt tên ứng dụng và email hỗ trợ. Loại người dùng chọn **Internal** (chỉ trong tổ chức) nếu có: không cần Google xét duyệt, quyền không bị hết hạn. Nếu chỉ chọn được **External**: để chế độ *Testing*, thêm email tài khoản chủ sheet vào **Test users**; chế độ này Google tự hết hạn quyền sau **7 ngày** nên phải kết nối lại.
3. **Credentials / Clients → Create client → Web application**. Ở **Authorized redirect URIs** dán đúng địa chỉ chuyển hướng ở trên → **Create** → sao chép **Client ID** và **Client secret**. (Việc tạo OAuth client không bị chính sách chặn *khóa tài khoản dịch vụ* của tổ chức, nhưng quản trị Workspace vẫn có thể giới hạn ứng dụng bên thứ ba bằng cài đặt riêng.)
4. Vào **Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet → Cách ghi → OAuth2**: dán Client ID và Client secret → **Lưu** → **Kết nối tài khoản Google** → chọn **tài khoản chủ sheet** → **Cho phép** (nếu Google cảnh báo "ứng dụng chưa được xác minh": Nâng cao → Tiếp tục, vì đây là ứng dụng của chính bạn). Xong sẽ quay về trang cài đặt, hiện "Đã kết nối tài khoản …" và hệ thống chuyển sang dùng cách này.
5. Dán đường dẫn/ID sheet → **Lưu** → **Kiểm tra kết nối** → **Xem trước** → bật đồng bộ như các cách trên.

Lưu ý:
- Tài khoản đã kết nối phải là **chủ hoặc người chỉnh sửa** của sheet (không cần chia sẻ cho ai khác).
- Mất quyền (tài khoản đổi mật khẩu thu hồi, quản trị gỡ ứng dụng, token hết hạn 7 ngày ở chế độ Testing…): "Kiểm tra kết nối" báo *"Kết nối lại tài khoản Google"*; bấm **Kết nối lại** là xong.
- **Ngắt kết nối** thu hồi quyền ở Google và xóa token; Client ID/secret được giữ lại. **Xóa cấu hình** xóa cả hai. Đổi sang Client ID khác thì token cũ bị bỏ.
- Quyền chọn cách ghi (khóa Google / Apps Script / OAuth2) ở mục **Cách ghi Google Sheet**: cấu hình được cả ba, giữ riêng, chuyển qua lại không mất; nhập hoặc kết nối xong cách nào thì chuyển sang dùng cách đó.

## Tránh trùng với lịch làm việc chung (chỉ đọc)

Cài đặt → Xếp lịch và tích hợp → Sheet lịch học → "Tránh trùng với lịch làm việc chung". Mặc định **tắt**; tách riêng với phần đồng bộ ghi ở trên và **không có lệnh ghi sheet**.

- Đọc lại sheet khi bản đang giữ cũ hơn 60 giây (lúc hiện giờ trống) hoặc 20 giây (lúc đặt, lúc duyệt).
- Ô có chữ: thầy bận cả buổi của ô, cộng mọi khung giờ ghi trong ô. Ô NGHỈ: thầy nghỉ buổi đó.
- Dòng xe (dưới dòng Tối): xe để dành cho thầy đó cả ngày; nhận biển đầy đủ, số đuôi biển hoặc tên xe.
- Ô chỉ ghi lại đúng học viên của buổi đã có trong hệ thống thì không tính bận thêm.
- Không đọc được quá 10 phút: không mời và không nhận đặt giờ, báo quản trị.
- Nhân viên xếp tay không bị chặn theo sheet.

Mã: `common/sheet-goc.ts`, `sheets/sheet-goc.service.ts`. Kiểm thử: `test/chong-trung-lich.e2e-spec.ts`.
