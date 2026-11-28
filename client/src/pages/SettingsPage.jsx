import React, { useEffect, useState } from 'react';
import { Server, CheckCircle2, AlertCircle, Trash2, RefreshCw, Smartphone, ChevronDown } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from '../stores/useLibraryStore';

export default function SettingsPage() {
  const [apiBase, setApiBase] = useState(musicProvider.apiBase);
  const [region, setRegion] = useState(musicProvider.region);
  const [status, setStatus] = useState(null);
  const [updateMsg, setUpdateMsg] = useState('');
  const clearAllData = useLibraryStore((s) => s.clearAllData);

  const isWindowsDesktop = Boolean(window.auroraDesktop);
  const appVersion = window.auroraDesktop?.appVersion || '4.1.0';

  useEffect(() => {
    if (!window.auroraDesktop?.onUpdateStatus) return;
    return window.auroraDesktop.onUpdateStatus((info) => {
      setUpdateMsg(info?.message || '');
    });
  }, []);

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
          Cấu hình Backend 24/7 (ytmusicapi + Redis), khu vực nhạc và cập nhật ứng dụng.
        </p>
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
            {status.type === 'ok' ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> : <AlertCircle className="w-4 h-4 flex-shrink-0" />}
            <span>{status.text}</span>
          </div>
        )}
      </form>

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
