# Recurra: đăng ký trả phí định kỳ bằng USDT trên Celo

Mất khoảng 5 phút. Tiền luôn nằm trong ví của bạn. Agent chỉ thu đúng giá gói mỗi kỳ, chỉ trả cho
đúng gói đó, và bạn hủy được bất cứ lúc nào bằng một giao dịch.

## Cần chuẩn bị trước (trên mạng Celo, bằng tiền của chính bạn)

| Nạp gì | Bao nhiêu | Để làm gì |
|---|---|---|
| **CELO** | **khoảng 20 CELO (≈ $1.1)** | Phí KeyStore của Altana khi cấp key lần đầu: $0.50 cho mỗi key, ví mới đăng ký 2 key. **Chỉ trả được bằng CELO.** Thêm một ít cho phí relay mỗi lần thu. |
| **USDT** | ít nhất bằng giá gói | Kỳ đầu bị thu ngay khi đăng ký; các kỳ sau agent thu tự động. |

Phí tính theo USD nên số CELO thay đổi theo giá CELO. Trang thanh toán hiện **chính xác số CELO ví
bạn cần** trước khi bạn ký. Mỗi gói đăng ký thêm sau này chỉ tốn phí cho 1 key (≈ 9.5 CELO).

## Các bước

1. Mở link thanh toán của gói, ví dụ gói demo: https://app.recurra.pro/s/1
2. Bấm **Create wallet** và lưu passkey (Face ID / vân tay). Ví là của bạn, không ai khác giữ khóa.
   Đã có ví thì bấm **I already have one**.
3. Copy địa chỉ ví và nạp CELO, USDT như bảng trên. Bấm ↻ cho tới khi trang báo đủ.
   ⚠️ Phải dùng tiền của bạn. Mình không chuyển tiền giúp được, vì như vậy không được tính là người dùng thật.
4. Chọn số kỳ (mặc định 8 tuần hoặc 12 tháng), rồi bấm **Grant key & subscribe** và xác nhận passkey 2 lần:
   - lần 1: cấp key cho agent (chỉ gọi được `RecurraBilling.pay`, tối đa giá gói mỗi kỳ, hết hạn sau kỳ cuối);
   - lần 2: duyệt số USDT cho các kỳ đã chọn và đăng ký (trả luôn kỳ hiện tại nếu chọn "Bắt đầu ngay").
5. Bấm **Get Telegram notifications** để nhận tin mỗi lần bị thu, khi thanh toán lỗi, hoặc khi gói kết thúc.

Kỳ thu theo lịch UTC: gói tuần thu vào thứ Hai, gói tháng thu vào ngày 1. Ở bước chọn số kỳ, bạn chọn
**Bắt đầu ngay** (trả kỳ hiện tại luôn) hoặc **Bắt đầu từ kỳ sau** (chưa thu gì, lần thu đầu vào đầu kỳ sau).
Nếu kỳ hiện tại sắp hết, trang tự chọn "từ kỳ sau" để bạn không bị thu 2 lần trong vài giờ.

**Muốn hủy?** Mở https://app.recurra.pro/#subscriptions và bấm **Cancel (revoke key)**.
(Passkey gắn với tên miền nơi bạn tạo ví. Nếu bạn tạo ví ở celo-brief-agent.vercel.app trước đây, hãy
mở https://celo-brief-agent.vercel.app/app#subscriptions để quản lý ví đó.)
Một giao dịch, có hiệu lực ngay; sau đó không ai thu được gói đó nữa.

**Thanh toán lỗi?** Agent thử lại mỗi ngày trong 3 ngày và nhắc qua Telegram, rồi tạm ngưng.
Nạp thêm tiền rồi bấm **Resume**. Kỳ đã lỡ không bao giờ bị thu bù.

**Giúp mình thêm một việc (không bắt buộc):** sau vài ngày dùng, nhắn mình một câu nhận xét kèm
handle X để mình ghi vào bài dự thi.
