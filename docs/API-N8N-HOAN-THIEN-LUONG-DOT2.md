# Báo cáo BE cho n8n: hoàn thiện luồng rước học viên tỉnh (đợt 2–3) – bản gộp

**Ngày:** 27/12/2026 · **Người gửi:** BE · **Người nhận:** n8n
**Theo:** `BAO-CAO-BE-KE-HOACH-HOAN-THIEN-LUONG-27-12-2026.md`, `TRA-LOI-BE-KE-HOACH-HOAN-THIEN-LUONG-27-12-2026.md` (n8n), `BE-CHOT-KE-HOACH-HOAN-THIEN-LUONG-v2-27-12-2026.md` (BE, n8n và anh Quang đồng ý hết).
**Tình trạng:** code xong trên nhánh `feat/hoan-thien-luong`, **chưa cài lên server**. Sẽ cài **một lần**; BE báo n8n trước giờ cài.

Đã chốt: **sa hình không rước**; thi chưa có chặng về; tuyến mở = điểm đến buổi DAT **để trống** (ghi "Cần Thơ" là đã chốt); gộp "xin đổi" vào R4; hỏi về hôm sau lúc **16:00 hôm trước**.

---

## 1. Tóm tắt thay đổi n8n cần biết

| # | Thay đổi | Ảnh hưởng n8n |
|---|---|---|
| 1 | Buổi DAT có rước: `ket_thuc` = **giờ học thật**, thêm `ket_thuc_thay`, `phut_ruoc` | Workflow 10, 17 đọc `ket_thuc` như cũ là đúng. Không dùng `ket_thuc_thay` trong tin học viên |
| 2 | Chặng về: W1 `chieu: "ve"`, `ruoc_ve` ở tóm tắt / API 6, dòng `tra_ruoc` | Workflow 10, 13, 17 |
| 3 | `ma_viec` W1 có hậu tố chặng `-di-` / `-ve-` (chỉ yêu cầu tạo sau bản này) | Chống trùng như cũ |
| 4 | Tự gỡ + W1 `da_huy` (gửi chậm ~1 phút) khi buổi DAT / buổi học bị hủy, dời; W1 `da_sua` khi đổi thầy / xe / giờ đón | Workflow 13 |
| 5 | W1 `kieu: "hoi_ve_sau"` + API `ruoc/ve-sau` | Workflow 13, 8, 17 |
| 6 | API mới `ruoc/khong-can`, `ruoc/ngay-co-xe`; R4 nhận `XR-…` | Workflow 8, 17 |
| 7 | `ruoc_canh_bao` ở API đặt / đổi buổi; `request_id` ở `san-tho-public/:token/book…` | Workflow 8, 12 |
| 8 | `co_xe_dua_don` ở khung giờ link đăng ký | Workflow 8 (nếu n8n liệt kê khung) |
| 9 | Tin xác nhận lịch (`xac_nhan_lich`) khi nhân viên đặt tuyến cho buổi DAT: `su_kien: "doi"`, `ly_do_doi: "doi_tuyen"`, `buoi_*.diem_den` | Workflow nhận webhook xác nhận lịch |

**Không đổi:** API đăng ký lý thuyết, tóm tắt (ngoài các trường thêm), treo giờ, A07/A08, bật/tắt loại tin, ghép rước DAT `GR-…` (R1–R4 giữ nguyên), tin gửi thầy (chỉ thêm dòng chở về / tuyến).

---

## 2. Giờ học thật của buổi DAT có rước (kịch bản 16)

Áp dụng cho: tóm tắt (`cac_buoi[]` loại `dat`), API 6 (`buoi-hoc`, dòng `dat` và `tin_nhan`), danh sách buổi để tự hủy / đổi, tìm chuyến ghép rước DAT, tin xác nhận lịch, lịch của học viên trên web.

```json
{ "loai": "dat", "bat_dau": "07:30", "ket_thuc": "09:30", "ket_thuc_thay": "12:50", "phut_ruoc": 200 }
```
- `ket_thuc`: học viên DAT học tới giờ này.
- `ket_thuc_thay`, `phut_ruoc`: **chỉ có khi buổi có rước**. Thầy, xe bận tới `ket_thuc_thay`.
- Ghép / gỡ rước **không** gửi tin lịch cho học viên DAT.

---

## 3. Chặng về

### 3.1. Quy tắc
- Mỗi buổi **sân thô / cảm ứng** của học viên tỉnh có 2 yêu cầu: `di` và `ve`. Buổi **thi** chỉ có `di`. Sa hình, lý thuyết, DAT không rước.
- Chặng về ghép vào buổi DAT **ngày học** (hoặc **hôm sau** nếu học viên chọn về hôm sau), xe xuất phát **không sớm hơn giờ học xong**. Luật đợt 1 giữ nguyên (tối đa 2 người, cùng tỉnh, không vào buổi của chính mình, buổi có xe).
- Ưu tiên buổi đã đúng tuyến (a), rồi tuyến mở (b); ưu tiên **DAT tối** (từ 18:00) cho học viên DAT còn thiếu giờ ban đêm.
- **Không tự ghép chặng về.** Nhân viên bấm. **Chỉ báo** học viên, không cần xác nhận.

### 3.2. W1 chặng về
```json
{
  "request_id": "xr-da_xep-4t3m-19-mk2ab3x", "ma_viec": "ghep_ruoc:4t3m:XR000019-ve-da_xep-mk2ab3x",
  "loai": "ghep_ruoc", "hanh_dong": "da_xep", "nguon": "nhan_vien", "kenh_gui": "chi_oa",
  "hv_id": "4t3m", "ho_ten": "…", "zalo_id": "…", "sdt": "…",
  "buoi_hoc": { "ma_buoi": "st-4t3m-20261231-1530", "loai": "san_tho", "ngay": "2026-12-31", "bat_dau": "15:30", "ket_thuc": "17:00" },
  "kieu": "xep_ruoc_tinh", "chieu": "ve", "don_truoc_ngay": false, "ve_sau_ngay": false,
  "gio_tra": "21:10", "ma_ghep": "XR-000019", "ngay_don": "2026-12-31", "gio_don": "19:30", "gio_ve": null,
  "diem_don": { "ten": "Ấp 1, Trà Vinh", "tinh": "Trà Vinh", "dia_chi": "Ấp 1, Trà Vinh", "lat": null, "lng": null },
  "giao_vien": "Thầy Mười", "sdt_giao_vien": "0909000222", "xe": "65C-202.28", "ghi_chu": ""
}
```
| Trường | Chặng `di` | Chặng `ve` |
|---|---|---|
| `gio_don` | giờ đón ở tỉnh | giờ xuất phát ở trung tâm |
| `gio_ve` | giờ về tới trung tâm | `null` |
| `gio_tra` | `null` | giờ tới điểm trả |
| `diem_don` | điểm đón | điểm trả |
| `don_truoc_ngay` | ngày đón ≠ ngày học | luôn `false` |
| `ve_sau_ngay` | (không có) | `true` khi chở về hôm sau |

### 3.3. Tóm tắt (`/n8n/hoc-vien/tom-tat`), `cac_buoi[]` loại `san_tho` / `cam_ung` / `thi` của học viên tỉnh
```json
{
  "ruoc": { "chieu": "di", "…": "như đợt 1" },
  "ruoc_ve": { "chieu": "ve", "gio_don": "19:30", "gio_tra": "21:10", "…": "…" },
  "ruoc_trang_thai": { "di": "da_ghep", "ve": "da_ghep", "da_nhan": false }
}
```
- `ruoc_ve`: `null` nếu chưa ghép (chỉ có ở sân thô / cảm ứng).
- `ruoc_trang_thai.di`: `da_ghep` | `cho_ghep` | `tu_di` | `khong_ap_dung`.
- `ruoc_trang_thai.ve`: `da_ghep` | `cho_ghep` | `tu_ve` | `ve_hom_sau` | `khong_ap_dung` (thi).
- `da_nhan`: học viên đã bấm / nhắn "đã nhận" cho chặng đi.
- Học viên không ở tỉnh: không có `ruoc_trang_thai`.

### 3.4. API 6 (`/n8n/buoi-hoc?ngay=`)
- Dòng `san_tho` / `cam_ung` có thêm `ruoc_ve` khi chặng về đã ghép. `tin_nhan` của dòng này **không** thêm chữ chặng về, để tránh lặp.
- **Dòng mới `loai: "tra_ruoc"`** (chỉ khi loại tin `ghep_ruoc` bật), giống `don_ruoc`:
```json
{ "ma_buoi": "tr-4t3m-20261231-1930", "loai": "tra_ruoc", "bat_dau": "19:30", "ket_thuc": "21:10", "dia_diem": "Ấp 1, Trà Vinh",
  "giao_vien": "Thầy Mười", "sdt_giao_vien": "0909000222", "xe": "65C-202.28", "ruoc_ve": { "chieu": "ve", "…": "…" },
  "buoi_hoc": { "loai": "san_tho", "ngay": "2026-12-31" }, "tin_nhan": "Chào …, trung tâm nhắc lịch chở về ngày mai (31/12/2026):\n• Sau buổi sân thô, xuất phát ở trung tâm lúc 19:30\n• Dự kiến tới … lúc 21:10\n• Thầy …\n• Xe: …" }
```
- Ngày của dòng = ngày buổi DAT chở về (về hôm sau thì là hôm sau).
- `don_ruoc` chỉ còn cho chặng đi.

---

## 4. Tự gỡ và báo khi lịch thay đổi (kịch bản 13, 17, 18, 19, 24)

Sau **mọi** thay đổi lịch (nhân viên trên web, học viên tự hủy / đổi qua Zalo hoặc link, đồng bộ sheet, việc nền), BE đối chiếu chuyến rước với ảnh chụp lúc ghép:

| Thay đổi | BE làm | W1 |
|---|---|---|
| Buổi DAT bị xóa (A tự hủy / nhân viên hủy) | Gỡ ghép. Cờ **"Chuyến rước bị hủy, cần ghép lại"**, có đề xuất mới | `da_huy` đúng chặng, **gửi chậm ~1 phút** |
| Buổi DAT dời ngày / giờ | Gỡ ghép, trả lại giờ buổi DAT. Cờ "cần ghép lại". **Không** kéo theo | `da_huy` chậm ~1 phút |
| Buổi DAT đổi thầy / xe (giờ giữ nguyên) | Giữ ghép, báo thầy danh sách mới | `da_sua` có thầy, SĐT, xe mới |
| Thầy nghỉ đột xuất | **Không tự gỡ.** Cờ đỏ "Thầy của chuyến rước nghỉ" | — |
| Buổi học của B bị hủy | Gỡ cả 2 chặng, trả lại giờ buổi DAT, báo thầy, xóa yêu cầu | `da_huy` từng chặng, chậm ~1 phút |
| B đổi buổi học | Như hủy buổi cũ. Buổi mới thành yêu cầu mới | `da_huy` từng chặng (sau tin xác nhận đổi) |
| Gỡ / ghép một người làm đổi giờ người còn lại | — | `da_sua` cho người bị đổi giờ |

- **"Gửi chậm"**: bản ghi W1 có giờ gửi = lúc xảy ra + 60 giây; bộ gửi lại định kỳ (mỗi phút) gửi khi tới giờ. Thực tế tới n8n sau 1–2 phút, **luôn sau** tin xác nhận đổi / hủy buổi.
- **Gửi lại khi n8n lỗi**: dùng cùng bản ghi, giữ nguyên `ma_viec` và `request_id` (kịch bản 22).
- **Dữ liệu cũ sai** (học viên vừa chạy DAT vừa được rước cùng buổi, như buổi thử 30/12): chỉ hiện cờ "Ghép sai" trên trang nhân viên, **không** gửi webhook, không tự gỡ.
- **Chuyến ghép trước bản này**: lần đối chiếu đầu tiên chỉ chụp lại, **không** gửi gì.

---

## 5. Tuyến DAT cho học viên tỉnh (mục 2.6 của n8n)

- **a** – buổi DAT có điểm đến = tỉnh của học viên (hoặc đang chở người cùng tỉnh).
- **b** – buổi DAT **tuyến mở** (điểm đến để trống). Ghép thì đặt điểm đến = tỉnh, báo thầy (tin rước có dòng "Tuyến: …"), báo học viên DAT:
  - thông báo trong ứng dụng: "Buổi DAT … sẽ chạy tuyến …. Giờ học của bạn không đổi.";
  - webhook xác nhận lịch (nếu bật): `su_kien: "doi"`, `ly_do_doi: "doi_tuyen"`, `buoi_cu.diem_den: ""`, `buoi_moi.diem_den: "Trà Vinh"`, giờ không đổi.
- **c** – xếp **buổi DAT mới** (2 giờ, điểm đến = tỉnh) cho học viên đang chờ DAT (đúng hạng thầy dạy, còn thiếu km ≥ tuyến khứ hồi; chặng về ưu tiên người thiếu giờ đêm), rồi ghép. Học viên DAT nhận tin xếp lịch như khi nhân viên xếp tay. Lỗi bước ghép thì buổi vừa tạo bị hủy, không báo.
- **d** – gợi ý ngày gần nhất (±7 ngày) có xe. Học viên vẫn giữ ngày đã chọn.
- Buổi đã chốt tuyến tỉnh khác: **không bao giờ** được đề xuất (kịch bản 31).
- **Ai làm gì:**
  - Nhân viên bấm "Ghép theo đề xuất" / "Đặt tuyến + Ghép" / "Xếp DAT + Ghép".
  - Nút "Ghép rước đi tự động" (nhân viên bấm, và "Chạy tự động") ghép chặng đi theo a, hoặc b khi học viên DAT còn đủ km.
  - **Link học viên tự chọn ghép rước chỉ hiện buổi a** (học viên không tự đổi tuyến của người khác).
- Đề xuất chặng đi: **cùng ngày học trước** (a rồi b), sau đó mới tới ngày trước ngày học.

---

## 6. API mới / thay đổi cho n8n

Cùng khóa `x-schedule-key` như các API `/n8n/...`. API ghi có `request_id`: gửi lặp trả đúng response lần đầu.

### 6.1. R4 nhận `XR-…` – `POST /api/n8n/ghep-ruoc/tra-loi`
`{ request_id, hv_id, ma_ghep: "XR-000018", tra_loi, ly_do? }`

| `tra_loi` | Kết quả |
|---|---|
| `dong_y` | `{ ok: true, trang_thai: "da_xep", ma_ghep }`; trang nhân viên hiện "Học viên đã nhận" |
| `doi_diem_don` / `doi_gio` | Giữ ghép, cờ "Xin đổi điểm / giờ đón: <ly_do>", báo người phụ trách; `{ ok: true, trang_thai: "da_xep" }` |
| `khong_di` | Như `ruoc/khong-can` cho chặng đó; `{ ok: true, trang_thai: "tu_di" \| "tu_ve" }` |

- Chưa ghép (`dong_y`, `doi_*`): `{ ok: false, trang_thai: "cho_ghep", ma_loi: "khong_doi_duoc" }`.
- Không phải chuyến của học viên: `404 khong_tim_thay`.
- `zalo_id` không bắt buộc với `XR-…`.

### 6.2. `POST /api/n8n/ruoc/khong-can`
`{ request_id, hv_id, ma_buoi: "st-4t3m-20261231-1530", chieu?: "di" | "ve" | "ca_hai" }` (mặc định `ca_hai`) → `200 { "ok": true, "ma_buoi": "…", "da_go": ["di", "ve"] }`.
- Gỡ chặng đã ghép (W1 `da_huy` ngay, báo thầy), ghi tự đi / tự về, không tạo lại.
- Buổi không có rước: `404 khong_tim_thay`.

### 6.3. `POST /api/n8n/ruoc/ve-sau`
`{ request_id, hv_id, ma_ghep | ma_buoi, lua_chon: "ve_hom_sau" | "tu_ve" }` → `200 { ok: true, lua_chon, ngay_ve }` (`ngay_ve` = ngày học + 1, hoặc `null` khi tự về).
- `ma_ghep`: mã chặng đi hoặc chặng về (`ma_ghep_ve` trong tin `hoi_ve_sau`).
- Chặng về đã ghép: `409 khong_doi_duoc`. Không có chặng về: `404`.

### 6.4. `GET /api/n8n/ruoc/ngay-co-xe?hv_id=&loai=san_tho|cam_ung&tu=&den=`
Mặc định `tu` = ngày mai, `den` = `tu` + 6. Tối đa 14 ngày (quá → `400`).
```json
{ "hv_id": "4t3m", "loai": "san_tho", "tinh": "Trà Vinh",
  "ngay": [ { "ngay": "2027-01-02", "khung": [
    { "khung": "sang", "bat_dau": "07:30", "ket_thuc": "11:00", "co_xe_di": true, "co_xe_ve": false, "cach_di": "a", "cach_ve": null },
    { "khung": "chieu", "bat_dau": "13:00", "ket_thuc": "17:00", "co_xe_di": true, "co_xe_ve": true, "cach_di": "c", "cach_ve": "b" },
    { "khung": "toi", "bat_dau": "17:30", "ket_thuc": "20:30", "co_xe_di": false, "co_xe_ve": false, "cach_di": null, "cach_ve": null } ] } ] }
```
- **"Có xe"** = chuyến đi **cùng ngày học hoặc đón trước tối đa 1 ngày**.
- `cach`: `a` chắc chắn, `b` / `c` cần nhân viên đặt tuyến / xếp DAT. n8n nói "có thể có xe, trung tâm sẽ xác nhận".
- Không lộ học viên khác. Học viên không thuộc diện rước: `ngay: []` kèm `ly_do`.

### 6.5. W1 `kieu: "hoi_ve_sau"` (cùng webhook W1, loại tin `ghep_ruoc`)
```json
{ "request_id": "xr-hoi_ve_sau-4t3m-19-…", "ma_viec": "ghep_ruoc:4t3m:XR000019-ve-hoi_ve_sau-…", "loai": "ghep_ruoc", "kieu": "hoi_ve_sau", "hanh_dong": "hoi",
  "hv_id": "4t3m", "ho_ten": "…", "zalo_id": "…", "sdt": "…", "ma_ghep": "XR-000018", "ma_ghep_ve": "XR-000019",
  "buoi_hoc": { "ma_buoi": "st-4t3m-20261231-1530", "loai": "san_tho", "ngay": "2026-12-31", "bat_dau": "15:30", "ket_thuc": "17:00" }, "lua_chon": ["ve_hom_sau", "tu_ve"], "hom_sau_co_hoc": "Cảm ứng 08:00" }
```
- `hom_sau_co_hoc`: buổi học của học viên vào ngày hôm sau (`null` nếu không có). Có buổi thì n8n nên gợi ý "ở lại, về hôm sau". Trang nhân viên cũng hiện nhãn "Hôm sau còn học …".
- Gửi **một lần cho mỗi chặng về**, khi chặng về của ngày học (hôm nay hoặc ngày mai) chưa ghép, chưa có buổi DAT nào chở được, học viên chưa chọn.
- Kiểm tra mỗi 30 phút. Chặng về của **ngày mai** chỉ hỏi từ **16:00**.
- `ma_ghep` = chặng đi nếu đã ghép, không thì `null`.

### 6.6. `ruoc_canh_bao` khi đặt / đổi buổi
Có trong:
- `POST /api/san-tho-public/:token/book` (top-level);
- `…/book-many` và `…/book-parts` (từng kết quả `ok` + top-level: lấy kết quả **chưa có chuyến** đầu tiên, không có thì lấy cái đầu);
- `POST /api/n8n/lich-hoc/doi-buoi` (buổi mới).
```json
"ruoc_canh_bao": { "can_ruoc": true, "co_chuyen": false, "co_chuyen_ve": false, "loi_nhan": "Trung tâm sẽ sắp xe rước và báo lại bạn qua Zalo." }
```
- Học viên không ở tỉnh, hoặc hạng mục không rước (sa hình, DAT): `{ can_ruoc: false, co_chuyen: null, co_chuyen_ve: null, loi_nhan: null }`.
- `co_chuyen` tính như "có xe" ở 6.4. Không chặn việc đặt.
- **`request_id` ở `san-tho-public/:token/book | book-many | book-parts`** (không bắt buộc): gửi lặp cùng `request_id` trả **đúng response lần đầu**, kể cả `ruoc_canh_bao` (kịch bản 20). Trang web của học viên không gửi `request_id` nên chạy như cũ.
- `POST /api/n8n/doi-buoi` (hủy buổi cũ rồi gửi link chọn lại): không có buổi mới nên không có `ruoc_canh_bao`; khi học viên đặt lại qua link sẽ có.

### 6.7. `co_xe_dua_don` ở khung giờ link đăng ký
- `GET /api/san-tho-public/:token/slots` và `…/days`: mỗi khung có `co_xe_dua_don: true | false` (chỉ học viên tỉnh). Ở `slots`, khung có xe được xếp lên đầu.
- `GET /api/n8n/lich-hoc/buoi-trong` (API A): mỗi `buoi_trong[]` có thêm `co_xe_dua_don` (chỉ học viên tỉnh, loại sân thô). Thứ tự giữ nguyên theo ngày; n8n tự ưu tiên khi trả lời.
- Trang web hiện nhãn **"Có xe đưa đón"**. Vẫn chọn được mọi khung.

---

## 7. Kịch bản thử

BE đã chạy tự động trên máy (unit 590, e2e 563, tất cả qua). Các kịch bản có test riêng:

| # | Kịch bản | Test |
|---|---|---|
| 16 | DAT có rước: học viên thấy giờ học thật | ✅ |
| 17 | Buổi DAT bị xóa → gỡ, W1 `da_huy` chậm, cờ ghép lại | ✅ |
| 18 | Đổi xe buổi DAT → W1 `da_sua` xe mới | ✅ |
| 20 | Đặt buổi gửi lặp cùng `request_id` | ✅ |
| 21 | API 6 có `tra_ruoc` + `ruoc_ve` | ✅ |
| 22 | Gửi lại giữ `ma_viec` | ✅ (cơ chế sẵn có, không đổi) |
| 23 | Sa hình không rước | ✅ (`can_ruoc: false`) |
| 24 | Buổi sân thô bị hủy → gỡ, trả giờ DAT, báo hủy | ✅ |
| 24b | Ghép vào tuyến mở → đặt tuyến, báo học viên DAT, `-di-` | ✅ |
| 25 | Không có DAT → xếp DAT mới + ghép một lần | ✅ |
| 26 | Chặng về chỉ buổi sau giờ học xong; `-ve-`, `gio_tra` | ✅ |
| 27 | `hoi_ve_sau` một lần; `ve-sau` → về hôm sau | ✅ |
| 28 | `khong-can` → gỡ chặng về, trả giờ DAT | ✅ |
| 29 | `ngay-co-xe` không lộ học viên khác | ✅ |
| 30 | R4 `XR-…`: đã nhận, xin đổi giờ | ✅ |
| 31 | Buổi chốt tuyến tỉnh khác không được đề xuất | ✅ |

**Thử chung sau khi cài (server, hồ sơ thử 4t3m):** kịch bản 1–7, 10, 13, 16–19, 21, 24–30 như n8n đề nghị. n8n bật loại tin rước khi thử.

---

## 8. Lưu ý thay đổi hành vi (so với đợt 1)

1. **Link học viên tự chọn ghép rước** chỉ hiện buổi DAT đã đúng tuyến. Hiện nhiều buổi DAT nhập từ sheet để trống điểm đến, nên học viên sẽ thấy ít buổi hơn cho tới khi nhân viên đặt tuyến. Không có buổi thì hiện "Hiện chưa có chuyến phù hợp. Trung tâm sẽ sắp xe và báo bạn qua Zalo."
2. **Buổi DAT bị dời** nay tự gỡ ghép và báo hủy. Trước đây chỉ gắn cờ "bị dời sau ngày học".
3. **Danh sách Chờ xếp rước** có thêm dòng chặng về. "Việc hôm nay" có thêm mục "Chuyến rước cần xử lý" và "Chặng về chưa ghép".
4. Sửa một lỗi cũ: khi gỡ một người, hệ thống có thể so nhầm giờ đón với chuyến ở buổi DAT khác. Nay chỉ so trong đúng buổi.

---

## 9. Chưa làm trong bản này (cần anh Quang / văn phòng)

- **Trỏ đồng bộ sheet sang sheet gốc (cách a):** làm trên server **trước giờ cài**. BE so lịch nghỉ, bận từ 26/12 và gửi danh sách khác cho văn phòng xác nhận rồi mới trỏ.
- **Biển số xe 01 / Jac:** tạm chưa ghi.
- n8n dọn dữ liệu thử 26/12 (XR-000018, buổi DAT thử 30/12) **trước giờ cài**.
