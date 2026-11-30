# Hiệu ứng tham khảo → landing Recurra

Ghi lại từ 3 video trong `docs/` (chỉ để trên máy, không lên git). Cách xem: cắt 5 khung/giây rồi
ghép contact sheet; các đoạn nhanh (A 0.1 đến 1.3s, A 4.2 đến 5.4s, B 7.8 đến 9.0s, C 3.0 đến 4.6s) xem lại ở
7,5 đến 10 khung/giây. Chỉ lấy **kiểu chuyển động**. Chữ, số liệu, hình vẽ, bố cục là của Recurra.

- **A** = `69d696644b3a2204305789.mp4` (8,2s)
- **B** = `69d69736942d0251172376.mp4` (10,0s)
- **C** = `69d697b7f213b638511453.mp4` (11,1s)

## Đã dùng

| Video, giây | Hiệu ứng | Section của Recurra |
|---|---|---|
| A 0.1 đến 0.6 | Tiêu đề hiện từ trái sang phải, mép mờ dần | Tiêu đề How it works, Safety, Proof, FAQ, CTA |
| A 0.1 đến 1.0 | Vật thể mọc từ dưới lên theo từng lát contour; hai chân càng khóa dựng lên rồi nối lại | Ổ khóa ở How it works mọc từng lát khi vào khung hình; càng khóa đóng xuống ở bước 2 |
| A 0.2 đến 0.6, B 0.2 đến 0.6 | Khung góc vuông nở ra từ giữa | Khung quanh ổ khóa |
| A 0.3 đến 1.6 | Dãy số trong khung đổi liên tục; A 4.6 đến 5.4: ký tự lộn xộn rồi thành chữ đúng | Mã khóa (bước 2), địa chỉ contract và mã giao dịch ở Proof |
| A 1.0 đến 1.6 | Vật thể xoay chậm | Ổ khóa, vòng lặp ở text reveal và ở CTA |
| A 2.2 đến 4.8, B 3.2 đến 5.6 | Đoạn chữ lớn ghim lại; cuộn tới đâu chữ đậm tới đó, mép mờ | Text reveal |
| A 2.0 đến 2.4 | Vật thể hiện dần dưới đoạn chữ | Vòng lặp **bị đứt** mọc lên theo cuộn; dải 5 tháng trả tay hiện lần lượt |
| B 2.8 đến 9.0, C 0.4 đến 2.4 | Thước kẻ ở hai mép, mũi tên trượt theo cuộn | Text reveal |
| C 2.4 đến 3.2 | Tấm nền tối vát góc trồi lên | Section tối và CTA: tấm nền vát một góc, mở rộng ra hết màn hình |
| C 3.0 đến 3.8 | Câu chữ sáng dần khi tấm nền lên; cụm chính có màu nhấn | Section tối: câu 1 trắng, câu 2 vàng |
| C 3.2 đến 5.6, B 3.6 đến 4.2 | Pill và chip hiện lệch nhịp, to dần, tỏa ra từ giữa rồi trôi nhẹ | Section tối: khoản đã thu (xanh) và khoản bị chặn (cam). Khác video: chúng **không đè lên chữ** |
| C 1.6 đến 2.4, 3.2 đến 4.4 | Số tiền trên pill đếm lên | Số tiền trên các pill ở section tối |
| C 5.6 đến 6.4 | Nền tối chuyển sáng; câu cũ mờ đi, câu mới hiện ở cùng chỗ | Cuối section tối, dẫn vào How it works |
| A 1.6 đến 2.0, B 2.6 đến 3.0 | Header đứng yên, nội dung cuộn khuất bên dưới | Header dính ở trên. Thêm riêng: thấp đi 16px khi cuộn, đổi màu theo nền bên dưới |
| A 6.4 đến 6.8 | Nội dung bên trong thẻ trượt vào | 3 thẻ: thanh mức trần chạy tới vạch, danh sách lệnh trượt vào, công tắc khóa tắt |
| B 8.0 đến 9.4 | Thẻ vàng vừa mờ vừa trồi lên; số đếm nhanh rồi chậm dần | Thẻ số liệu thật: subscriber, USDT đã thu, số lần thu, số block |

## Không dùng

| Video, giây | Hiệu ứng | Lý do |
|---|---|---|
| A 1.6 | Vật thể tan ra khi cuộn qua hero | Hero đã duyệt, giữ nguyên |
| A 4.6 | Đồng xu đổi thành vật khác khi xoay | Không có ý nghĩa với câu chuyện của Recurra |
| A 7.2 đến 7.6 | Hàng thẻ trượt ngang khi bấm mũi tên | Chỉ có 3 thẻ, hiện đủ cùng lúc |
| C 6.4 đến 8.8 | Khung code tự gõ, bản đồ, dây nối | Dễ rối trên điện thoại, và chữ tự gõ làm hỏng bản dịch |

## Quy tắc khi làm

- **Chữ đổi màu không bị tách thành từng chữ cái.** Mỗi câu là một đoạn chữ liền, màu chạy bằng
  `background-clip: text`. Nhờ vậy Google Translate vẫn dịch được cả câu.
- Trạng thái thay nhau ("No key yet" → "Key granted") đều có sẵn trong DOM, mỗi lúc hiện một cái.
- Chỉ xáo ký tự và đếm số ở phần có `translate="no"`.
- Không dùng thư viện. Chỉ có một vòng lặp theo cuộn, tự dừng khi đứng yên. Vật thể xoay ở 30
  khung/giây khi đang hiện trên màn hình. Nút Pause ở hero dừng tất cả vật thể xoay.
- `prefers-reduced-motion` hoặc không tải được JS: mọi section hiện đầy đủ, không ghim, không chạy.

Code: `src/web/landing/`: `sections.ts` (nội dung), `styles-sections.ts`, `scroll.ts` (chuyển
động). Ổ khóa và vòng lặp: `solid.ts` (máy chủ cắt lát và vẽ sẵn), `solid-view.ts` (trình duyệt đọc
lại hình từ SVG rồi xoay, không phải cắt lại). Số liệu: `src/lib/stats.ts` → `GET /api/stats`.
