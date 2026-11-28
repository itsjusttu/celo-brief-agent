# Nhận bản tin crypto mỗi sáng qua Telegram, do AI agent tự trả phí

Mất khoảng 5 phút. Tiền luôn nằm trong ví của bạn. Agent chỉ được tiêu tối đa mức bạn đặt (mặc định 0.05 USDT/ngày).

## Cần chuẩn bị trước (trên mạng Celo, từ tiền của chính bạn)

| Nạp gì | Bao nhiêu | Để làm gì |
|---|---|---|
| **CELO** | **khoảng 20 CELO (≈ $1.1)** | Phí đăng ký KeyStore của Altana khi cấp quyền lần đầu: $0.50 cho mỗi key, ví mới đăng ký 2 key (key chính và session key). Phí này **chỉ trả được bằng CELO**, không trả bằng USDT được. |
| **USDT** | **khoảng 0.3 USDT** | Tiền trả bản tin: 0.01 USDT mỗi bản tin. |

- Phí được tính theo USD, nên số CELO cần nạp thay đổi theo giá CELO. Trang onboarding sẽ hiện **chính xác số CELO ví bạn cần**, kèm số dư hiện tại, trước khi bạn bấm cấp quyền.
- Mỗi lần cấp quyền lại sau này (khi hết hạn hoặc muốn đổi giới hạn), bạn chỉ trả phí cho 1 key, khoảng $0.50 bằng CELO.

## Các bước

1. **Mở link onboarding**: https://celo-brief-agent.vercel.app
2. Bấm **"Tạo ví"** và lưu passkey (Face ID / vân tay). Ví là của bạn, mình không giữ khóa nào.
3. **Copy địa chỉ ví**, rồi nạp CELO và USDT như bảng trên.
   ⚠️ Phải dùng tiền của bạn. Mình không chuyển tiền giúp được, vì như vậy sẽ không được tính là người dùng thật.
   Bấm ↻ để cập nhật số dư. Khi trang báo **"✓ Đủ CELO để cấp quyền"** là được.
4. **Đặt giới hạn**: mặc định 0.05 USDT/ngày, hiệu lực 14 ngày. Agent không thể tiêu quá mức này, vì giới hạn được khóa ngay trên blockchain.
5. Bấm **"Cấp quyền"** rồi xác nhận bằng passkey.
6. Bấm **"Mở Telegram"** rồi bấm **Start** trong bot. Link chỉ dùng được một lần và hết hạn sau 24 giờ.
7. Xong. Khoảng 8h sáng (giờ VN) mỗi ngày bạn sẽ nhận bản tin. Gõ `/brief` để nhận ngay (tối đa 1 lần mỗi 10 phút).

**Muốn dừng?** Mở lại trang và bấm **"Thu hồi quyền"**. Chỉ cần một giao dịch, có hiệu lực ngay lập tức.

**Giúp mình thêm một việc (không bắt buộc):** sau vài ngày dùng thử, nhắn mình một câu nhận xét kèm handle X để mình ghi vào bài dự thi.
