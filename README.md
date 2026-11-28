# Aurora Music v4 — Hệ sinh thái Nghe nhạc 24/7 (`.exe` • `.ipa` • `.apk`)

**Aurora Music v4** được nâng cấp lên kiến trúc **3 tầng tách biệt (24/7 Docker Backend + Cloud UI OTA + Vỏ ứng dụng Native)**, giúp bạn chạy ổn định 24/7, xuất đồng thời 3 định dạng **Windows `.exe`**, **iOS `.ipa`**, **Android `.apk`** và nâng cấp giao diện cho cả 3 thiết bị chỉ bằng 1 lệnh `git push`.

---

## Những nâng cấp mới trong v4

1. **Backend chạy 24/7 bằng Docker (`docker-compose.yml` + `server/Dockerfile` + `Caddyfile`):**
   - Tích hợp **Redis Hybrid Cache** (tự dùng Redis khi chạy Docker để giữ cache bền vững qua các lần restart, tự lùi về RAM cache nếu chạy local).
   - Tích hợp **Rate Limit (`slowapi`)**, **Healthcheck tự động**, **Caddy tự cấp chứng chỉ HTTPS miễn phí** và bổ sung endpoint `/api/moods` (Tâm trạng & Thể loại từ YouTube Music).
2. **Cloud UI tự cập nhật (OTA):**
   - Khi bạn triển khai `client/` lên **Cloudflare Pages** hoặc **Vercel** và điền URL đó vào `AURORA_CLOUD_URL`, cả 3 ứng dụng **Windows, iOS, Android** sẽ tự tải giao diện mới nhất mỗi lần mở app (không cần cài lại `.exe`/`.ipa`/`.apk`) và tự xử lý triệt để lỗi YouTube 153.
   - Nếu mất mạng (Windows) hoặc không điền Cloud UI URL, app tự động dùng bản giao diện đóng gói sẵn bên trong.
3. **Android Capacitor (`.apk`):**
   - Bổ sung `@capacitor/android` và `client/scripts/patch-android-manifest.mjs` tự thêm quyền mạng, `WAKE_LOCK` và `FOREGROUND_SERVICE_MEDIA_PLAYBACK`.
4. **Windows Auto-Updater (`.exe`):**
   - Tích hợp `electron-updater` kết nối trực tiếp **GitHub Releases**, giữ nguyên chế độ chạy nền System Tray, tắt `backgroundThrottling` và phím Media toàn hệ thống.
5. **GitHub Actions Build 3 nền tảng song song (`.github/workflows/build-apps.yml`):**
   - Tự động biên dịch đồng thời **Windows `.exe` (Setup + Portable)**, **iOS `.ipa` (unsigned)** và **Android `.apk`**, và tự đăng lên **GitHub Releases** khi bạn tạo tag phiên bản (vd: `v4.0.0`).

---

## Hướng dẫn triển khai chuẩn 4 bước

### Bước 1: Chạy Backend 24/7 trên VPS bằng Docker
Yêu cầu: VPS Ubuntu/Debian đã cài Docker & Docker Compose.

```bash
cp .env.docker.example .env
# Sửa API_DOMAIN thành tên miền của bạn (vd: api.auroramusic.vn) đã trỏ IP về VPS
nano .env

docker compose up -d --build
```
Kiểm tra hoạt động 24/7: mở `https://api.auroramusic.vn/api/health` — kết quả trả về `"status": "ok"` và `"cache": "redis"`.

> **Nâng cấp Backend khi `ytmusicapi` có bản mới:**
> ```bash
> docker compose build --no-cache aurora-api && docker compose up -d
> ```

---

### Bước 2: Đưa Cloud UI (`client/`) lên Cloudflare Pages hoặc Vercel (Miễn phí)
1. Đẩy thư mục `aurora-music` lên GitHub.
2. Kết nối repo vào **Cloudflare Pages** hoặc **Vercel**:
   - Root Directory: `client`
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Biến môi trường: `VITE_API_BASE_URL=https://api.auroramusic.vn`
3. Lấy đường dẫn Cloud UI vừa tạo (ví dụ `https://app.auroramusic.vn`).

---

### Bước 3: Lưu biến cấu hình trên GitHub & Xuất đồng thời `.exe` + `.ipa` + `.apk`
1. Trên GitHub Repository của bạn, vào **Settings → Secrets and variables → Actions → tab Variables** và thêm 2 biến:
   - `AURORA_API_URL` = `https://api.auroramusic.vn`
   - `AURORA_CLOUD_URL` = `https://app.auroramusic.vn`
   *(Tùy chọn để ký cố định Android Release APK: thêm 4 Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Nếu chưa thêm, hệ thống vẫn tự xuất file `AuroraMusic-Android.apk` cài được ngay.)*
2. Vào tab **Actions → Build Aurora Music (Windows EXE + iOS IPA + Android APK) → Run workflow** (hoặc đẩy tag `git tag v4.0.0 && git push origin v4.0.0` để tự động tạo trang **GitHub Releases**).
3. Sau 5–7 phút, tải cả 3 file về:
   - **Windows:** `AuroraMusic-Setup-4.0.0.exe` (có Auto-Updater) hoặc `AuroraMusic-Portable-4.0.0.exe`.
   - **iOS:** `AuroraMusic-unsigned.ipa` → Ký & cài lên iPhone bằng **SideStore**, **Sideloadly**, **ESign** hoặc **TrollStore**.
   - **Android:** `AuroraMusic-Android.apk` → Chép vào điện thoại Android và bấm cài đặt trực tiếp.

---

### Bước 4: Nâng cấp hệ thống về sau
- **Sửa giao diện / thêm tính năng web:** Chỉ cần sửa trong `client/` và `git push` → Cloudflare Pages/Vercel tự build sau 30 giây → **Cả Windows, iOS và Android tự có giao diện mới ngay lần mở app tiếp theo**.
- **Nâng cấp vỏ Native (`.exe` / `.ipa` / `.apk`):** Tăng `"version"` trong `desktop/package.json`, đẩy tag mới (`git tag v4.1.0 && git push origin v4.1.0`) → App trên Windows sẽ tự thông báo tải bản `.exe` mới ngay trong ứng dụng.
