import React, { useEffect, useState } from 'react';
import {
  Server,
  CheckCircle2,
  AlertCircle,
  Trash2,
  RefreshCw,
  Smartphone,
  ChevronDown,
  Zap,
  Database,
  Leaf,
  Download,
  Upload,
  Keyboard,
  Headphones,
} from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { showToast } from '../stores/useToastStore';
import DJMixSettings from '../components/DJMixSettings';

const PERF_OPTIONS = [
  {
    id: 'balanced',
    title: 'Tối ưu thông minh (Khuyên dùng)',
    desc: 'Giữ kính mờ Liquid Glass trên thanh nổi & khung chính, tắt blur thừa trên thẻ con để cuộn mượt 60 FPS.',
  },
  {
    id: 'smooth',
    title: 'Siêu mượt (Tiết kiệm GPU)',
    desc: 'Tắt kính mờ backdrop-filter và chuyển động nền nặng, giữ giao diện đẹp tối sâu.',
  },
  {
    id: 'lite',
    title: 'Tối giản toàn web (Siêu nhẹ — 0 hiệu ứng)',
    desc: 'Tắt 100% kính mờ, đổ bóng, gradient, chuyển cảnh & animation trên mọi trang để giảm lag tối đa.',
  },
  {
    id: 'ultra',
    title: 'Đầy đủ hiệu ứng',
    desc: 'Bật toàn bộ lớp kính mờ đậm và quầng sáng chuyển động nền cho máy cấu hình mạnh.',
  },
];

export default function SettingsPage() {
  const [apiBase, setApiBase] = useState(musicProvider.apiBase);
  const [region, setRegion] = useState(musicProvider.region);
  const [status, setStatus] = useState(null);
  const [updateMsg, setUpdateMsg] = useState('');
  const [perfMode, setPerfMode] = useState(
    () => localStorage.getItem('aurora_perf_mode') || 'balanced'
  );
  const [cacheStats, setCacheStats] = useState(() => musicProvider.getCacheStats());
  const [cacheNotice, setCacheNotice] = useState('');
  const clearAllData = useLibraryStore((s) => s.clearAllData);
  const exportBackup = useLibraryStore((s) => s.exportBackup);
  const importBackup = useLibraryStore((s) => s.importBackup);

  const isWindowsDesktop = Boolean(window.auroraDesktop);
  const setAfkMode = usePlayerStore((s) => s.setAfkMode);
  const djMixMode = usePlayerStore((s) => s.djMixMode);
  const djMixEnabled = usePlayerStore((s) => s.djMixEnabled);
  const djMixDuration = usePlayerStore((s) => s.djMixDuration);
  const djMixCurve = usePlayerStore((s) => s.djMixCurve);
  const djOutroTrim = usePlayerStore((s) => s.djOutroTrim);
  const isCrossfading = usePlayerStore((s) => s.isCrossfading);
  const queueLength = usePlayerStore((s) => s.queue.length);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const setDjMixMode = usePlayerStore((s) => s.setDjMixMode);
  const setDjMixEnabled = usePlayerStore((s) => s.setDjMixEnabled);
  const setDjMixDuration = usePlayerStore((s) => s.setDjMixDuration);
  const setDjMixCurve = usePlayerStore((s) => s.setDjMixCurve);
  const setDjOutroTrim = usePlayerStore((s) => s.setDjOutroTrim);
  const fadeToNextTrack = usePlayerStore((s) => s.fadeToNextTrack);
  const smartAudioPriority = usePlayerStore((s) => s.smartAudioPriority);
  const hideMismatchedLyrics = usePlayerStore((s) => s.hideMismatchedLyrics);
  const setSmartAudioPriority = usePlayerStore((s) => s.setSmartAudioPriority);
  const setHideMismatchedLyrics = usePlayerStore((s) => s.setHideMismatchedLyrics);

  const appVersion = window.auroraDesktop?.appVersion || '4.12.0';
  const fileInputRef = React.useRef(null);

  const handleExportJson = () => {
    const data = exportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aurora-music-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Đã xuất file sao lưu Thư viện (.json)', 'success');
  };

  const handleImportJson = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importBackup(parsed);
    } catch {
      showToast('File sao lưu không đúng định dạng JSON.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  useEffect(() => {
    if (!window.auroraDesktop?.onUpdateStatus) return;
    return window.auroraDesktop.onUpdateStatus((info) => {
      setUpdateMsg(info?.message || '');
    });
  }, []);

  const handlePerfSelect = (mode) => {
    setPerfMode(mode);
    localStorage.setItem('aurora_perf_mode', mode);
    document.documentElement.dataset.perf = mode;
    window.dispatchEvent(new CustomEvent('aurora-perf-change', { detail: mode }));
  };

  const handleClearApiCache = () => {
    musicProvider.clearClientCache();
    setCacheStats(musicProvider.getCacheStats());
    setCacheNotice('Đã xóa bộ nhớ đệm Trang chủ & Nghệ sĩ. Lần mở tiếp theo sẽ tải dữ liệu mới từ máy chủ.');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    musicProvider.setApiBase(apiBase);
    musicProvider.setRegion(region);
    setStatus({ type: 'loading', text: 'Đang kiểm tra kết nối Backend 24/7...' });
    const res = await musicProvider.checkBackend();
    if (res) {
      setStatus({
        type: 'ok',
        text: `Kết nối thành công! v${res.version || '4'} • Cache: ${res.cache || 'memory'} • ${res.country}`,
      });
    } else {
      setStatus({
        type: 'error',
        text: 'Không kết nối được Backend. Hãy kiểm tra máy chủ Docker 24/7 hoặc URL API.',
      });
    }
  };

  const handleCheckDesktopUpdate = async () => {
    if (!window.auroraDesktop?.checkForUpdates) return;
    setUpdateMsg('Đang kiểm tra bản cập nhật mới từ GitHub Releases...');
    await window.auroraDesktop.checkForUpdates();
  };

  return (
    <div className="max-w-2xl space-y-6 pb-10">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Cài đặt hệ thống</h1>
        <p className="text-sm text-[#8E93A8] mt-1">
          Cấu hình DJ Mix 2 Deck, Backend 24/7, chế độ mượt giảm tải GPU và bộ nhớ đệm trình duyệt.
        </p>
      </div>

      {/* Smart Audio-First & MV Lyrics Protection Card */}
      <div className="p-6 rounded-3xl liquid-glass space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center text-[#93C5FD] flex-shrink-0">
              <Headphones className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Ưu tiên bản Audio gốc thông minh</div>
              <div className="text-[11px] text-[#8E93A8] leading-snug mt-0.5">
                Tự phát hiện Video/MV lẫn trong Album & trang Nghệ sĩ để thay bằng bản Audio gốc (khớp lời 100%, giữ nguyên nhạc Remix/DJ/Live).
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSmartAudioPriority(!smartAudioPriority)}
            className={`w-12 h-6 rounded-full transition-colors p-0.5 flex-shrink-0 cursor-pointer border ${
              smartAudioPriority
                ? 'bg-violet-500/80 border-violet-300/40'
                : 'bg-white/10 border-white/15'
            }`}
            aria-pressed={smartAudioPriority}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                smartAudioPriority ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white">Ẩn lời trên video MV không có bản Audio thay thế</div>
            <div className="text-[11px] text-[#8E93A8] leading-snug mt-0.5">
              Khi tắt: hiện lời tĩnh đọc được. Khi bật: ẩn hẳn phần lời nếu MV không khớp thời lượng gốc.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHideMismatchedLyrics(!hideMismatchedLyrics)}
            className={`w-11 h-6 rounded-full transition-colors p-0.5 flex-shrink-0 cursor-pointer border ${
              hideMismatchedLyrics
                ? 'bg-violet-500/80 border-violet-300/40'
                : 'bg-white/10 border-white/15'
            }`}
            aria-pressed={hideMismatchedLyrics}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                hideMismatchedLyrics ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Mixxx-Style Auto DJ (2-Deck) Settings */}
      <DJMixSettings
        mode={djMixMode}
        enabled={djMixEnabled}
        durationSec={djMixDuration}
        curve={djMixCurve}
        outroTrim={djOutroTrim}
        isCrossfading={isCrossfading}
        canFadeNow={isPlaying && queueLength > 1}
        onModeChange={setDjMixMode}
        onToggle={setDjMixEnabled}
        onDurationChange={setDjMixDuration}
        onCurveChange={setDjMixCurve}
        onOutroTrimChange={setDjOutroTrim}
        onFadeNow={fadeToNextTrack}
      />

      {/* Dedicated AFK Minimalist Listening Mode Card */}
      <div className="p-6 rounded-3xl liquid-glass border-emerald-400/20 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 font-semibold text-white">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center">
              <Leaf className="w-4 h-4 text-emerald-300" />
            </div>
            <div>
              <div>Chế độ Treo máy (Chỉ nghe nhạc)</div>
              <div className="text-[11px] font-normal text-[#8E93A8]">
                Phím tắt nhanh: Alt + M
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAfkMode(true)}
            className="px-4 py-2.5 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Leaf className="w-4 h-4" /> Bật chế độ Treo máy
          </button>
        </div>
        <p className="text-xs text-[#9498AC] leading-relaxed">
          Gỡ hoàn toàn giao diện nặng, ảnh bìa và hiệu ứng khỏi màn hình, chỉ giữ trình phát âm thanh tối giản trên nền đen thuần kèm Hẹn giờ tắt nhạc, Tắt màn hình OLED và Tìm kiếm/Thư viện dạng chữ thuần để treo máy cực ít tốn RAM & CPU.
        </p>
      </div>

      {/* Performance & Browser Cache Card */}
      <div className="p-6 rounded-3xl liquid-glass space-y-5">
        <div className="flex items-center gap-2.5 font-semibold text-white">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center">
            <Zap className="w-4 h-4 text-emerald-300" />
          </div>
          Hiệu năng đồ họa & Bộ nhớ đệm (Giảm lag)
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-[#9CA1B4]">Chế độ hiển thị Liquid Glass</label>
          <div className="grid grid-cols-1 gap-2">
            {PERF_OPTIONS.map((opt) => {
              const active = perfMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handlePerfSelect(opt.id)}
                  className={`text-left p-3.5 rounded-2xl border transition-all ${
                    active
                      ? 'liquid-pill-active'
                      : 'bg-black/25 border-white/[0.08] hover:border-white/20 text-[#D2D6E6]'
                  }`}
                >
                  <div className="text-xs font-semibold text-white">{opt.title}</div>
                  <div className="text-[11px] text-[#9CA1B4] mt-0.5 leading-relaxed">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#9CA1B4]">
            <Database className="w-4 h-4 text-[#C4B5FD] flex-shrink-0" />
            <span>
              Bộ nhớ đệm trình duyệt:{' '}
              <strong className="text-white">{cacheStats.entries} mục</strong> ({cacheStats.kb} KB)
            </span>
          </div>
          <button
            type="button"
            onClick={handleClearApiCache}
            className="px-3.5 py-2 rounded-xl liquid-btn-ghost text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Xóa bộ nhớ đệm API
          </button>
        </div>

        {cacheNotice && (
          <div className="p-3 rounded-2xl bg-violet-500/12 border border-violet-400/25 text-xs text-[#C4B5FD]">
            {cacheNotice}
          </div>
        )}
      </div>

      <form onSubmit={handleSave} className="p-6 rounded-3xl liquid-glass space-y-5">
        <div className="flex items-center gap-2.5 font-semibold text-white">
          <div className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-400/25 flex items-center justify-center">
            <Server className="w-4 h-4 text-[#C4B5FD]" />
          </div>
          Kết nối Backend Aurora API (24/7)
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#9CA1B4]">Backend URL</label>
          <input
            type="url"
            value={apiBase}
            onChange={(e) => setApiBase(e.target.value)}
            placeholder="https://aurora-music-api.onrender.com"
            className="w-full px-4 py-3 rounded-2xl liquid-input text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#9CA1B4]">Khu vực bảng xếp hạng</label>
          <div className="relative">
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="w-full appearance-none px-4 py-3 pr-10 rounded-2xl liquid-input text-sm cursor-pointer"
            >
              <option value="VN">Việt Nam (VN)</option>
              <option value="US">Hoa Kỳ (US)</option>
              <option value="KR">Hàn Quốc (KR)</option>
              <option value="JP">Nhật Bản (JP)</option>
            </select>
            <ChevronDown className="w-4 h-4 text-[#8E93A8] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        <button
          type="submit"
          className="px-5 py-2.5 rounded-2xl liquid-btn-primary font-semibold text-sm"
        >
          Lưu & Kiểm tra kết nối
        </button>

        {status && (
          <div
            className={`p-3.5 rounded-2xl text-xs flex items-center gap-2 border ${
              status.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300'
                : status.type === 'error'
                ? 'bg-red-500/10 border-red-400/25 text-red-300'
                : 'bg-white/[0.05] border-white/10 text-white'
            }`}
          >
            {status.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{status.text}</span>
          </div>
        )}
      </form>

      {/* Backup & Restore Library JSON */}
      <div className="p-6 rounded-3xl liquid-glass space-y-3">
        <div className="text-sm font-semibold text-white">Sao lưu & Đồng bộ Thư viện giữa các thiết bị</div>
        <p className="text-xs text-[#9498AC] leading-relaxed">
          Xuất toàn bộ Playlist, Yêu thích, Lịch sử thống kê, Nghệ sĩ theo dõi và Album đã lưu thành file <code>.json</code> để chuyển nhanh sang bản Windows (.exe), iOS (.ipa) hoặc Android (.apk).
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleExportJson}
            className="px-4 py-2.5 rounded-2xl liquid-btn-primary text-xs font-semibold inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" /> Xuất sao lưu (.json)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2.5 rounded-2xl liquid-btn-ghost text-xs font-semibold inline-flex items-center gap-2"
          >
            <Upload className="w-4 h-4" /> Khôi phục từ file (.json)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportJson}
            className="hidden"
          />
        </div>
      </div>

      {/* Desktop Keyboard Shortcuts Reference */}
      <div className="p-6 rounded-3xl liquid-glass space-y-3">
        <div className="flex items-center gap-2.5 font-semibold text-white text-sm">
          <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center">
            <Keyboard className="w-4 h-4 text-[#93C5FD]" />
          </div>
          Phím tắt điều khiển nhanh (Web & Windows)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-[#A2A7BC] pt-1">
          <div><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">Space</kbd> Phát / Dừng</div>
          <div><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">← / →</kbd> Tua ±5 giây</div>
          <div><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">↑ / ↓</kbd> Âm lượng ±5%</div>
          <div><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">M</kbd> Tắt / Bật tiếng</div>
          <div><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">L</kbd> Mở Lời bài hát</div>
          <div><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">F</kbd> Toàn màn hình</div>
          <div className="col-span-2 sm:col-span-3">
            <kbd className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Alt + M</kbd> Bật / Tắt Chế độ Treo máy (AFK)
          </div>
        </div>
      </div>

      <div className="p-6 rounded-3xl liquid-glass space-y-3 text-xs text-[#9498AC]">
        <div className="flex items-center gap-2.5 font-semibold text-white text-sm">
          <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center">
            <Smartphone className="w-4 h-4 text-[#93C5FD]" />
          </div>
          Thông tin phiên bản & Cập nhật tự động
        </div>
        <div className="pt-1 space-y-2">
          <div>
            Phiên bản hiện tại: <span className="text-white font-semibold">Aurora Music v{appVersion}</span>
          </div>
          <div>
            Origin đang chạy: <span className="text-white/90">{window.location.origin}</span>
          </div>
          <div>
            Chế độ Cloud UI OTA:{' '}
            <span className="text-emerald-400 font-medium">
              {window.location.protocol === 'https:' ? 'Đang chạy Cloud UI HTTPS (tự cập nhật)' : 'Local / Bundled'}
            </span>
          </div>
        </div>

        {isWindowsDesktop && (
          <div className="pt-3 space-y-2">
            <button
              type="button"
              onClick={handleCheckDesktopUpdate}
              className="px-4 py-2 rounded-2xl liquid-btn-ghost text-xs font-semibold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Kiểm tra bản cập nhật Windows (.exe)
            </button>
            {updateMsg && <div className="text-xs text-[#C4B5FD]">{updateMsg}</div>}
          </div>
        )}
      </div>

      <div className="p-6 rounded-3xl liquid-glass border-red-500/20 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-semibold text-sm text-white">Xóa toàn bộ dữ liệu cục bộ</div>
          <div className="text-xs text-[#8E93A8] mt-0.5">Xóa Playlist, Yêu thích và Lịch sử trong IndexedDB.</div>
        </div>
        <button
          onClick={clearAllData}
          className="px-4 py-2.5 rounded-2xl bg-red-500/12 hover:bg-red-500/22 border border-red-400/25 text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95"
        >
          <Trash2 className="w-4 h-4" /> Xóa dữ liệu
        </button>
      </div>
    </div>
  );
}
