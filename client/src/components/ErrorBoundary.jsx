import React from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Lỗi hiển thị giao diện' };
  }

  componentDidCatch(error) {
    console.error('Aurora UI ErrorBoundary:', error);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  handleResetCache = () => {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('aurora_cache_') || k === 'aurora_player_session_v1')) {
          keys.push(k);
        }
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#06070B] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full p-6 rounded-3xl bg-[#10121B] border border-white/10 space-y-4 text-center">
            <h2 className="text-lg font-bold">Giao diện vừa gặp sự cố tạm thời</h2>
            <p className="text-xs text-[#9CA1B4] leading-relaxed">
              {this.state.errorMessage}. Nhấn nút bên dưới để khôi phục ngay mà không mất Playlist hay Yêu thích.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                onClick={this.handleRecover}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Khôi phục ngay
              </button>
              <button
                onClick={this.handleResetCache}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Xóa cache & Tải lại
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
