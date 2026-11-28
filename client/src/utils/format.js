export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Chào buổi sáng';
  if (hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

/**
 * Upgrade Google/YouTube Music & Audius artwork URLs to crisp 1000-1200px HD
 * so covers and full-screen backgrounds stay sharp instead of blurry.
 */
export function getHighResThumbnail(url) {
  if (!url || typeof url !== 'string') return '';
  if ((url.includes('lh3.googleusercontent.com') || url.includes('yt3.ggpht.com')) && url.includes('=')) {
    const base = url.split('=')[0];
    return `${base}=w1200-h1200-l95-rj`;
  }
  if (url.includes('150x150.jpg') || url.includes('480x480.jpg')) {
    return url.replace(/(150x150|480x480)\.jpg/i, '1000x1000.jpg');
  }
  if (url.includes('i.ytimg.com/vi/') && /\/(default|mqdefault)\.jpg/.test(url)) {
    return url.replace(/\/(default|mqdefault)\.jpg/, '/hqdefault.jpg');
  }
  return url;
}

export function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.split(/\r?\n/);
  const result = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of lines) {
    const timestamps = [];
    let match;
    while ((match = regex.exec(line)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
      timestamps.push(min * 60 + sec + ms / 1000);
    }
    const text = line.replace(regex, '').trim();
    if (text && timestamps.length > 0) {
      for (const time of timestamps) {
        result.push({ time, text });
      }
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

export function dedupeTracks(tracks) {
  const seen = new Set();
  return (tracks || []).filter((t) => {
    const id = t?.id || t?.videoId;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
