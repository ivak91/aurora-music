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

const GOOGLE_IMG_RE = /(lh3\.googleusercontent\.com|lh3\.ggpht\.com|yt3\.ggpht\.com|yt3\.googleusercontent\.com)/i;
const YTIMG_VID_RE = /\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//;

export function extractYouTubeVideoId(url, fallbackVideoId = null) {
  if (fallbackVideoId && /^[a-zA-Z0-9_-]{11}$/.test(fallbackVideoId)) {
    return fallbackVideoId;
  }
  if (typeof url === 'string') {
    const match = url.match(YTIMG_VID_RE);
    if (match) return match[1];
  }
  return null;
}

/**
 * Returns an ordered list of HD artwork URLs from sharpest (1200px / 1280x720)
 * down to safe fallbacks. Strips YouTube's ?sqp= parameter that forces 120x120 blurry crops.
 */
export function getHighResCandidates(url, videoId = null) {
  const candidates = [];
  const push = (u) => {
    if (u && typeof u === 'string' && !candidates.includes(u)) {
      candidates.push(u);
    }
  };

  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  const vid = extractYouTubeVideoId(cleanUrl, videoId);

  if (cleanUrl && GOOGLE_IMG_RE.test(cleanUrl)) {
    const noQuery = cleanUrl.split('?')[0];
    const base = noQuery.replace(/=[a-zA-Z0-9_-]+$/, '');
    push(`${base}=w1200-h1200-l90-rj`);
    push(`${base}=s1000`);
    push(`${base}=w600-h600-l90-rj`);
    if (vid) {
      push(`https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`);
      push(`https://i.ytimg.com/vi/${vid}/hq720.jpg`);
    }
    push(cleanUrl);
    return candidates;
  }

  if (vid && (!cleanUrl || cleanUrl.includes('ytimg.com'))) {
    push(`https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`);
    push(`https://i.ytimg.com/vi/${vid}/hq720.jpg`);
    push(`https://i.ytimg.com/vi/${vid}/sddefault.jpg`);
    push(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`);
    push(cleanUrl);
    return candidates;
  }

  if (cleanUrl && /(150x150|480x480)\.jpg/i.test(cleanUrl)) {
    push(cleanUrl.replace(/(150x150|480x480)\.jpg/i, '1000x1000.jpg'));
  }

  push(cleanUrl);
  if (vid) {
    push(`https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`);
    push(`https://i.ytimg.com/vi/${vid}/hq720.jpg`);
    push(`https://i.ytimg.com/vi/${vid}/sddefault.jpg`);
  }

  return candidates;
}

export function getHighResThumbnail(url, videoId = null) {
  return getHighResCandidates(url, videoId)[0] || '';
}

export function isLetterboxedYtThumb(url) {
  return typeof url === 'string' && /i\.ytimg\.com\/vi\/[^/]+\/(sddefault|hqdefault)\.jpg$/i.test(url);
}

export function normalizeSearchText(str = '') {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.split(/\r?\n/);
  const result = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const enhancedInlineRegex = /<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g;
  const offsetRegex = /^\[offset:\s*([+-]?\d+)\s*\]$/i;

  // Read standard LRC [offset:+/-ms] tag safely (clamped to +/-15s to ignore corrupt tags)
  let offsetSec = 0;
  for (const rawLine of lines) {
    const m = rawLine.trim().match(offsetRegex);
    if (m) {
      const ms = parseInt(m[1], 10);
      if (Number.isFinite(ms) && Math.abs(ms) <= 15000) {
        offsetSec = ms / 1000;
      }
      break;
    }
  }

  for (const line of lines) {
    const timestamps = [];
    let match;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(line)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
      const t = Math.max(0, min * 60 + sec + ms / 1000 - offsetSec);
      timestamps.push(t);
    }
    const text = line
      .replace(timeRegex, '')
      .replace(enhancedInlineRegex, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text && timestamps.length > 0) {
      for (const time of timestamps) {
        result.push({ time, text });
      }
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

/**
 * Validates whether parsed LRC timestamps actually fit the playing audio.
 * Prevents broken / speed-up / short-cut / wrong-intro LRC files from scrolling fast out of sync.
 */
export function validateSyncedLyrics(
  parsedLines,
  {
    trackDuration = 0,
    lrcDuration = 0,
    tempoVariant = 'normal',
    videoLocked = false,
    introShiftSec = 0,
    outroTrimSec = 0,
  } = {}
) {
  if (!Array.isArray(parsedLines) || parsedLines.length < 4) {
    return { valid: false, reason: 'too_few_lines' };
  }

  const firstTime = parsedLines[0].time;
  const lastTime = parsedLines[parsedLines.length - 1].time;
  const span = lastTime - firstTime;

  // 1. Detect abnormally dense/fast-scrolling broken LRC (e.g., 1s per line or machine-generated junk)
  if (parsedLines.length >= 10) {
    const avgGap = span / (parsedLines.length - 1);
    if (avgGap < 1.15) {
      return { valid: false, reason: 'too_fast_pacing' };
    }
    let tinyGaps = 0;
    for (let i = 1; i < parsedLines.length; i++) {
      if (parsedLines[i].time - parsedLines[i - 1].time < 0.9) tinyGaps += 1;
    }
    if (tinyGaps / (parsedLines.length - 1) > 0.55) {
      return { valid: false, reason: 'compressed_timestamps' };
    }
  }

  const realDur = Number(trackDuration) || 0;
  const metaDur = Number(lrcDuration) || 0;
  const safeIntro = Math.max(0, Number(introShiftSec) || 0);
  const safeOutro = Math.max(0, Number(outroTrimSec) || 0);
  const effectiveMusicDur = Math.max(0, realDur - safeIntro - safeOutro);

  if (tempoVariant === 'normal' && realDur >= 40) {
    // If lyrics are locked directly to this exact YouTube videoId (SimpMusic), only guard against impossible overflow
    if (videoLocked) {
      if (lastTime > realDur + 12) {
        return { valid: false, reason: 'overflow_duration' };
      }
      return { valid: true, reason: 'video_locked' };
    }

    const compareDur = effectiveMusicDur >= 40 ? effectiveMusicDur : realDur;

    // 2. Reject > 8s mismatch against effective music duration (catches MV cinematic intro/outro mismatches)
    if (metaDur >= 40 && Math.abs(metaDur - compareDur) > 8) {
      return { valid: false, reason: 'duration_mismatch' };
    }
    // 3. Catch missing-metadata studio LRC played on long MV (e.g. 3:16 LRC on 5:07 MV -> lastTime < 72% of video)
    if (compareDur >= 60 && lastTime < compareDur * 0.72) {
      return { valid: false, reason: 'mv_intro_mismatch' };
    }
    // 4. Reject LRC whose timestamps run past the actual music duration
    if (lastTime > compareDur + 6) {
      return { valid: false, reason: 'overflow_duration' };
    }
    // 5. Reject if singing supposedly only starts after 55% of the music
    if (firstTime > compareDur * 0.55) {
      return { valid: false, reason: 'invalid_start' };
    }
  }

  return { valid: true, reason: 'ok' };
}

export function extractPlainLyricsFromLrc(lrcText) {
  const parsed = parseLrc(lrcText);
  if (!parsed.length) return '';
  return parsed.map((l) => l.text).join('\n');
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

const SPECIAL_VERSION_RE =
  /\b(remix|vinahouse|nonstop|dj|mix|mashup|live|concert|stage|acoustic|cover|slowed|slow\s*down|speed\s*up|sped\s*up|nightcore|instrumental|karaoke|beat|lofi|lo-fi|medley|freestyle|cypher|piano\s*ver|guitar\s*ver|8d\s*audio)\b/i;

const EXPLICIT_MV_RE =
  /(\bofficial\s*(music\s*)?(mv|m\/v|video)\b|\bmusic\s*video\b|\bm\/v\b|\(mv\)|\[mv\]|\bvideo\s*clip\b|\bvisualizer\b)/i;

export function isSpecialVersionTrack(track) {
  const text = `${track?.title || ''} ${track?.album || ''}`;
  return SPECIAL_VERSION_RE.test(text);
}

export function isSquareAudioThumb(url = '') {
  const u = String(url || '').trim();
  if (!u) return false;
  if (/i\.ytimg\.com/i.test(u)) return false;
  if (/lh3\.googleusercontent\.com/i.test(u)) {
    const dim = u.match(/=w(\d+)-h(\d+)/i);
    if (dim) {
      const w = parseInt(dim[1], 10);
      const h = parseInt(dim[2], 10);
      if (w > 0 && h > 0) {
        return Math.abs(w - h) / Math.max(w, h) <= 0.12;
      }
    }
    return true;
  }
  return false;
}

export function isLikelyMusicVideo(track) {
  if (!track?.videoId) return false;
  if (isSpecialVersionTrack(track)) return false;

  const title = String(track.title || '');
  const thumb = String(track.thumbnail || '');
  const vType = String(track.videoType || track.resultType || track.category || '').toLowerCase();

  if (EXPLICIT_MV_RE.test(title)) return true;
  if (vType.includes('omv') || vType === 'video' || vType === 'videos') return true;
  if (/i\.ytimg\.com/i.test(thumb)) return true;

  // Detect 16:9 Google video thumbnails (e.g., =w226-h127 or =w320-h180)
  const dim = thumb.match(/=w(\d+)-h(\d+)/i);
  if (dim) {
    const w = parseInt(dim[1], 10);
    const h = parseInt(dim[2], 10);
    if (w > 0 && h > 0 && w / h >= 1.3) return true;
  }
  return false;
}

const LONG_INTRO_TAG_RE =
  /\b(long\s*intro|extended\s*intro|skit|interlude|dialogue|spoken\s*intro|film\s*ver|cinema\s*ver)\b/i;

/**
 * Checks whether a video/track has an overly long intro or mismatch against studio/LRC timing.
 */
export function inspectIntroAndLyricFit(
  parsedLines,
  { trackDuration = 0, lrcDuration = 0, introShiftSec = 0, videoLocked = false } = {}
) {
  const realDur = Number(trackDuration) || 0;
  const metaDur = Number(lrcDuration) || 0;
  const sbIntro = Math.max(0, Number(introShiftSec) || 0);

  let firstVocalSec = 0;
  if (Array.isArray(parsedLines) && parsedLines.length > 0) {
    firstVocalSec = (Number(parsedLines[0].time) || 0) + sbIntro;
  }

  const hasLongIntro =
    sbIntro >= 25 ||
    (!videoLocked && firstVocalSec >= 35 && (!realDur || firstVocalSec > realDur * 0.22));

  const hasSevereMismatch =
    !videoLocked &&
    realDur >= 45 &&
    metaDur >= 45 &&
    Math.abs(realDur - (metaDur + sbIntro)) > 10;

  return {
    hasLongIntro,
    hasSevereMismatch,
    firstVocalSec,
    isUnfitForLyric: Boolean(hasLongIntro || hasSevereMismatch),
  };
}

export function isLikelyLongIntroTitle(track) {
  const title = String(track?.title || '');
  return LONG_INTRO_TAG_RE.test(title);
}
