import React, { useEffect, useState } from 'react';
import { Server, CheckCircle2, AlertCircle, Trash2, RefreshCw, Smartphone } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from '../stores/useLibraryStore';

export default function SettingsPage() {
  const [apiBase, setApiBase] = useState(musicProvider.apiBase);
  const [region, setRegion] = useState(musicProvider.region);
  const [status, setStatus] = useState(null);
  const [updateMsg, setUpdateMsg] = useState('');
  const clearAllData = useLibraryStore((s) => s.clearAllData);

  const isWindowsDesktop = Boolean(window.auroraDesktop);
  const appVersion = window.auroraDesktop?.appVersion || '4.0.0';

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
        <h1 className="text-2xl font-extrabold">Cài đặt hệ thống</h1>
        <p className="text-sm text-[#A1A1AA] mt-1">
          Cấu hình Backend 24/7 (ytmusicapi + Redis), khu vực nhạc và cập nhật ứng dụng.
        </p>
      </div>

      <form onSubmit={handleSave} className="p-5 rounded-2xl bg-[#15151D] border border-white/10 space-y-4">
        <div className="flex items-center gap-2 font-semibold">
          <Server className="w-5 h-5 text-[#A78BFA]" />
          Kết nối Backend Aurora API (24/7)
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-[#A1A1AA]">Backend URL</label>
          <input
            type="url"
            value={apiBase}
            onChange={(e) => setApiBase(e.target.value)}
            placeholder="https://api.auroramusic.vn"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090D] border border-white/10 text-sm focus:outline-none focus:border-[#A78BFA]"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-[#A1A1AA]">Khu vực bảng xếp hạng</label>
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090D] border border-white/10 text-sm"
          >
            <option value="VN">Việt Nam (VN)</option>
            <option value="US">Hoa Kỳ (US)</option>
            <option value="KR">Hàn Quốc (KR)</option>
            <option value="JP">Nhật Bản (JP)</option>
          </select>
        </div>

        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#A78BFA] to-[#60A5FA] text-[#09090D] font-semibold text-sm"
        >
          Lưu & Kiểm tra kết nối
        </button>

        {status && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
              status.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-300'
                : status.type === 'error'
                ? 'bg-red-500/15 text-red-300'
                : 'bg-white/10 text-white'
            }`}
          >
            {status.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {status.text}
          </div>
        )}
      </form>

      <div className="p-5 rounded-2xl bg-[#15151D] border border-white/10 space-y-3 text-xs text-[#A1A1AA]">
        <div className="flex items-center gap-2 font-semibold text-white text-sm">
          <Smartphone className="w-4 h-4 text-[#60A5FA]" />
          Thông tin phiên bản & Cập nhật tự động
        </div>
        <div>Phiên bản hiện tại: <span className="text-white font-semibold">Aurora Music v{appVersion}</span></div>
        <div>Origin đang chạy: <span className="text-white">{window.location.origin}</span></div>
        <div>
          Chế độ Cloud UI OTA:{' '}
          <span className="text-emerald-400">
            {window.location.protocol === 'https:' ? 'Đang chạy Cloud UI HTTPS (tự cập nhật)' : 'Local / Bundled'}
          </span>
        </div>

        {isWindowsDesktop && (
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={handleCheckDesktopUpdate}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Kiểm tra bản cập nhật Windows (.exe)
            </button>
            {updateMsg && <div className="text-xs text-[#A78BFA]">{updateMsg}</div>}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-[#15151D] border border-red-500/20 flex items-center justify-between">
        <div>
          <div className="font-semibold text-sm text-white">Xóa toàn bộ dữ liệu cục bộ</div>
          <div className="text-xs text-[#A1A1AA]">Xóa Playlist, Yêu thích và Lịch sử trong IndexedDB.</div>
        </div>
        <button
          onClick={clearAllData}
          className="px-4 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Trash2 className="w-4 h-4" /> Xóa dữ liệu
        </button>
      </div>
    </div>
  );
}
