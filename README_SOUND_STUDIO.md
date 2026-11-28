# Aurora Music — Gói tệp Chế độ Vang, EQ & Phối chuyển bài (Apple Music Style)

## Các tệp trong gói `.zip` này
1. `client/src/audio/soundEngine.js`: Bộ xử lý Web Audio DSP (EQ 3 dải Bass/Mid/Treble, bộ vang giả lập Reverb `ConvolverNode`, 6 preset chỉnh nhạc, 4 mode phối chuyển bài và đường cong chuyển tiếp mượt).
2. `client/src/components/SoundStudioPanel.jsx`: Giao diện chỉnh chế độ âm thanh, EQ, độ vang và mode phối chuyển bài.
3. `client/src/stores/usePlayerStore.js`: Trạng thái lưu trữ `soundMode`, `customEq`, `reverbAmount`, `mixMode` và `autoBlendEnabled` vào `localStorage`.

## Lưu ý khi sử dụng
- **Luồng trực tiếp (`<audio>` / Audius):** Hỗ trợ đầy đủ cả EQ 3 dải và độ vang Reverb qua Web Audio API.
- **Luồng YouTube IFrame:** Trình duyệt chặn nối trực tiếp Web Audio lên video YouTube nên tiếng vang/EQ chỉ áp dụng trên luồng trực tiếp, trong khi hiệu ứng chuyển tiếp mượt và tự động phối chuyển sớm hoạt động trên mọi bài hát.
