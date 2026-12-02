import json
import re
import unicodedata
from urllib.parse import quote
import os
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

import httpx
import ytmusicapi
from cachetools import TTLCache
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from ytmusicapi import YTMusic

try:
    import redis
except ImportError:
    redis = None

load_dotenv()

START_TIME = time.time()
RATE_LIMIT = os.getenv("RATE_LIMIT", "120/minute")
DEFAULT_COUNTRY = os.getenv("DEFAULT_COUNTRY", "VN")
REDIS_URL = os.getenv("REDIS_URL", "").strip()

limiter = Limiter(key_func=get_remote_address, default_limits=[RATE_LIMIT])

app = FastAPI(
    title="Aurora Music API v4",
    description="24/7 MusicProvider powered by ytmusicapi, Redis Hybrid Cache, and LRCLIB",
    version="4.4.0",
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

cors_origins = os.getenv("CORS_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in cors_origins],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Compress JSON responses (~70-80% smaller payloads over Render Free)
app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def add_cache_control_headers(request: Request, call_next):
    response = await call_next(request)
    if request.method == "GET" and response.status_code == 200:
        path = request.url.path
        if path in ("/api/home", "/api/vietnam/discovery"):
            response.headers["Cache-Control"] = "public, max-age=600, stale-while-revalidate=1800"
        elif path == "/api/artists/explore":
            response.headers["Cache-Control"] = "public, max-age=1800, stale-while-revalidate=3600"
        elif path.startswith(("/api/artist/", "/api/album/", "/api/playlist/", "/api/track/")):
            response.headers["Cache-Control"] = "public, max-age=900, stale-while-revalidate=1800"
        elif path == "/api/lyrics":
            response.headers["Cache-Control"] = "public, max-age=3600, stale-while-revalidate=86400"
        elif path in ("/api/search", "/api/suggestions"):
            response.headers["Cache-Control"] = "public, max-age=180"
    return response

ytm = YTMusic(location=DEFAULT_COUNTRY)


class HybridCache:
    """Uses Redis when available for 24/7 multi-worker persistence; falls back to TTLCache."""

    def __init__(self, prefix: str, maxsize: int, ttl: int):
        self.prefix = prefix
        self.ttl = ttl
        self.local = TTLCache(maxsize=maxsize, ttl=ttl)
        self.redis_client = None
        if REDIS_URL and redis is not None:
            try:
                client = redis.Redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=2)
                client.ping()
                self.redis_client = client
            except Exception:
                self.redis_client = None

    def get(self, key: str) -> Optional[Any]:
        full_key = f"aurora:{self.prefix}:{key}"
        if self.redis_client:
            try:
                raw = self.redis_client.get(full_key)
                if raw is not None:
                    return json.loads(raw)
            except Exception:
                pass
        return self.local.get(key)

    def set(self, key: str, value: Any) -> None:
        full_key = f"aurora:{self.prefix}:{key}"
        self.local[key] = value
        if self.redis_client:
            try:
                self.redis_client.setex(full_key, self.ttl, json.dumps(value, ensure_ascii=False))
            except Exception:
                pass

    @property
    def backend_name(self) -> str:
        return "redis" if self.redis_client else "memory"


home_cache = HybridCache("home", maxsize=16, ttl=1800)        # 30 min
vn_cache = HybridCache("vn", maxsize=8, ttl=1800)             # 30 min
search_cache = HybridCache("search", maxsize=160, ttl=600)    # 10 min
detail_cache = HybridCache("detail", maxsize=140, ttl=3600)   # 1 hour
lyrics_cache = HybridCache("lyrics", maxsize=300, ttl=86400)  # 24 hours


GOOGLE_IMG_HOSTS = (
    "lh3.googleusercontent.com",
    "lh3.ggpht.com",
    "yt3.ggpht.com",
    "yt3.googleusercontent.com",
)
YTIMG_VID_RE = re.compile(r"/vi(?:_webp)?/([a-zA-Z0-9_-]{11})/")


def pick_thumbnail(thumbnails: Optional[List[Dict[str, Any]]], video_id: Optional[str] = None) -> str:
    if not thumbnails:
        return f"https://i.ytimg.com/vi/{video_id}/sddefault.jpg" if video_id else ""
    best = max(
        thumbnails,
        key=lambda t: (t.get("width") or 0) * (t.get("height") or 0),
        default=thumbnails[-1],
    )
    url = (best.get("url") or "").strip()
    if not url:
        return f"https://i.ytimg.com/vi/{video_id}/sddefault.jpg" if video_id else ""

    if any(host in url for host in GOOGLE_IMG_HOSTS):
        base = re.sub(r"=[a-zA-Z0-9_-]+$", "", url.split("?")[0])
        return f"{base}=w1200-h1200-l90-rj"

    # YouTube Music often returns tiny 120x120 crops via i.ytimg.com/.../sddefault.jpg?sqp=...
    # Stripping ?sqp=... restores crisp resolution; client HdImage upgrades further to maxresdefault/hq720.
    if "ytimg.com" in url:
        m = YTIMG_VID_RE.search(url)
        vid = (m.group(1) if m else None) or video_id
        if vid:
            return f"https://i.ytimg.com/vi/{vid}/sddefault.jpg"
        return url.split("?")[0]

    return url


def normalize_track(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    video_id = item.get("videoId")
    if not video_id:
        return None
    artists = item.get("artists") or []
    artist_names = ", ".join(a.get("name", "") for a in artists if a.get("name"))
    if not artist_names and item.get("author"):
        artist_names = str(item.get("author"))
    album = item.get("album")
    return {
        "id": video_id,
        "videoId": video_id,
        "title": item.get("title", "Unknown Title"),
        "artist": artist_names or "Unknown Artist",
        "artistId": artists[0].get("id") if artists and isinstance(artists[0], dict) else None,
        "album": album.get("name") if isinstance(album, dict) else "",
        "albumId": album.get("id") if isinstance(album, dict) else None,
        "duration": item.get("duration") or "",
        "durationSeconds": item.get("duration_seconds") or 0,
        "thumbnail": pick_thumbnail(item.get("thumbnails"), video_id=video_id),
        "isExplicit": bool(item.get("isExplicit", False)),
        "source": "youtube",
    }


def dedupe_by_id(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen = set()
    result = []
    for item in items:
        key = item.get("id") or item.get("videoId")
        if key and key not in seen:
            seen.add(key)
            result.append(item)
    return result



# === AURORA INNERTUBE FALLBACK v4.11.18 ===
import json as _yt_json
import re as _yt_re
import unicodedata as _yt_ud
import urllib.request as _yt_ureq

_YTM_SEARCH_PARAMS = {
    "songs": "EgWKAQIIAWoKEAkQChAFEAMQBA%3D%3D",
    "videos": "EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D",
    "albums": "EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D",
    "artists": "EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D",
    "playlists": "EgeKAQQoAEABagoQCRADEAoQBRAE",
}

_YT_RELEASES_TAB_PARAM = "EghyZWxlYXNlc_IGBQoDsgEA"
_YT_CONSENT_COOKIE = "SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+667"

_CLEAN_ARTIST_SUFFIX_RE = _yt_re.compile(
    r"\s*(?:-\s*(?:Topic|Ch\u1ee7\s*\u0111\u1ec1|Chu\s*de)|Official(?:\s+Channel|\s+Music)?|VEVO|Music\s+Channel)$",
    flags=_yt_re.I,
)

# Strictly blocked: Vlog, Food Review/Mukbang, and Reaction channels/videos
_BLOCKED_TITLE_RE = _yt_re.compile(
    r"(?:"
    r"\bvlogs?\b|\bvlogger\b|"
    r"\breview\s+(?:do\s+an|an\s+uong|am\s+thuc|quan\s+an|nha\s+hang|mon\s+an|mon\s+ngon|food)\b|"
    r"\bfood\s+review\b|\bfood\s+tour\b|\bstreet\s+food\b|\bmukbang\b|"
    r"\ban\s+sap\b|\ban\s+uong\s+thau\s+dem\b|"
    r"\breactions?\b|\breacts?\s+to\b|\bphan\s+ung\b|\bnguoi\s+nuoc\s+ngoai\s+nghe\b|\bnghe\s+thu\s+nhac\b"
    r")",
    flags=_yt_re.I,
)

_BLOCKED_CHANNEL_RE = _yt_re.compile(
    r"(?:"
    r"\bvlogs?\b|\bvlogger\b|\bmukbang\b|\bfood\s+review\b|"
    r"\breactions?\b|\breacts?\b|\bphan\s+ung\b"
    r")",
    flags=_yt_re.I,
)

_MUSIC_SIGNAL_RE = _yt_re.compile(
    r"(?:"
    r"\bofficial\s*(?:mv|m/v|music\s*video|video|audio|lyric|visualizer)\b|"
    r"\bmv\b|\bm/v\b|\blyrics?\b|\blyric\s*video\b|\bvisualizer\b|"
    r"\bremix\b|\bvinahouse\b|\bnonstop\b|\bmashup\b|\bacoustic\b|\bcover\b|"
    r"\blive\s*(?:session|version|performance|stage|band)\b|\bost\b|\bsoundtrack\b|"
    r"\bbeat\b|\binstrumental\b|\bkaraoke\b|\bspeed\s*up\b|\bsped\s*up\b|\bslowed\b|"
    r"\bnightcore\b|\blofi\b|\blo-fi\b|\bfull\s*album\b|\btrack\s*\d+\b|\bft\.?\b|\bfeat\.?\b|\bprod\.?\b"
    r")",
    flags=_yt_re.I,
)

_MUSIC_CHANNEL_RE = _yt_re.compile(
    r"(?:\btopic\b|\bchu\s*de\b|\bvevo\b|\bmusic\b|\brecords?\b|\bentertainment\b|\bofficial\b|\bproduction\b|\baudio\b)",
    flags=_yt_re.I,
)

_OFFTOPIC_REVIEW_TITLE_RE = _yt_re.compile(
    r"(?:"
    r"\breviews?\b|\bdanh\s+gia\b|\bunbox(?:ing)?\b|\bdap\s+hop\b|"
    r"\bphan\s+tich\b|\bgiai\s+thich\b|\btat\s+tan\s+tat\b|\bso\s+sanh\b|"
    r"\btin\s+tuc\b|\bthoi\s+su\b|\bboc\s+phot\b|\bdrama\b|\bshowbiz\b|"
    r"\bhau\s+truong\b|\bbehind\s+the\s+scenes\b|\bmaking\s+of\b|"
    r"\bphong\s+van\b|\binterview\b|\btalkshow\b|\bpodcast\b|"
    r"\btrailer\b|\bteaser\b|\bquang\s+cao\b|\btvc\b|"
    r"\bthu\s+thach\b|\bchallenge\b|\bdu\s+lich\b|\bgameplay\b|\bgaming\b|"
    r"\bhuong\s+dan\b|\btutorial\b|\btop\s+\d+\b|\bbinh\s+luan\b|\bdiem\s+tin\b|"
    r"\btham\s+gia\s+binh\s+chon\b|\bbat\s+ngo\s+xuat\s+hien\b|\bfunny\s+moments\b|\bshitposting\b"
    r")",
    flags=_yt_re.I,
)

_OFFTOPIC_REVIEW_CHANNEL_RE = _yt_re.compile(
    r"(?:"
    r"\breviews?\b|\btin\s+tuc\b|\bnews\b|\bnhieu\s+chuyen\b|\bhtv2?\b|\bvtv\d*\b|"
    r"\bvie\s+channel\b|\bvie\s+giai\s+tri\b|\bgaming\b|\bshitposting\b|\bpodcast\b|\bradio\b"
    r")",
    flags=_yt_re.I,
)

_PODCAST_SIGNAL_RE = _yt_re.compile(
    r"(?:"
    r"\bpodcast\b|\bradio\b|\btalkshow\b|\btam\s+su\b|\btri\s+ky\b|\bcam\s+xuc\b|"
    r"\bsach\s+noi\b|\baudiobook\b|\bchua\s+lanh\b|\bchia\s+se\b|\btro\s+chuyen\b|"
    r"\bke\s+chuyen\b|\bcau\s+chuyen\b|\bphong\s+van\b|\binterview\b|"
    r"\bepisode\b|\bep\.?\s*\d+\b|\btap\s+\d+\b|\bso\s*#?\d+\b|"
    r"\bhave\s+a\s+sip\b|\bvietcetera\b|\bspiderum\b|\bhieu\s*tv\b|\bsunhuyn\b|\bthe\s+present\s+writer\b"
    r")",
    flags=_yt_re.I,
)

_FAN_PLAYLIST_TITLE_RE = _yt_re.compile(
    r"(?:\bplaylist\b|\btuyen\s+tap\b|\bnhac\s+indie\b.*\bplay|\b1\s*gio\b|\b1\s*hour\b)",
    flags=_yt_re.I,
)


def _yt_strip_accents(text: str) -> str:
    if not text:
        return ""
    s = str(text).replace("\u0111", "d").replace("\u0110", "D")
    s = _yt_ud.normalize("NFKD", s)
    s = "".join(ch for ch in s if not _yt_ud.combining(ch))
    return _yt_re.sub(r"\s+", " ", s).strip().lower()


def _yt_clean_artist_name(name: str) -> str:
    s = (name or "").strip()
    if not s:
        return ""
    for _ in range(3):
        ns = _CLEAN_ARTIST_SUFFIX_RE.sub("", s).strip()
        if ns == s or not ns:
            break
        s = ns
    return s


def _yt_is_non_music(title: str = "", artist: str = "", duration_sec: int = 0, allow_long_mix: bool = True) -> bool:
    nt = _yt_strip_accents(title)
    na = _yt_strip_accents(artist)
    if nt and _BLOCKED_TITLE_RE.search(nt):
        return True
    if na and _BLOCKED_CHANNEL_RE.search(na):
        return True
    return False


def _yt_item_text_fields(item: Dict[str, Any]):
    title = item.get("title") or ""
    artist = item.get("artist") or ""
    if not artist and isinstance(item.get("artists"), list):
        artist = ", ".join(a.get("name", "") for a in item["artists"] if isinstance(a, dict))
    dur = int(item.get("durationSeconds") or item.get("duration_seconds") or 0)
    thumb = item.get("thumbnail") or ""
    if not thumb and isinstance(item.get("thumbnails"), list) and item["thumbnails"]:
        thumb = str(item["thumbnails"][-1].get("url", ""))
    return title, artist, dur, thumb


def _yt_classify_music_tier(item: Dict[str, Any]) -> int:
    title, artist, dur, thumb = _yt_item_text_fields(item)
    nt = _yt_strip_accents(title)
    na = _yt_strip_accents(artist)

    is_offtopic = bool(
        (nt and _OFFTOPIC_REVIEW_TITLE_RE.search(nt))
        or (na and _OFFTOPIC_REVIEW_CHANNEL_RE.search(na))
    )
    if is_offtopic:
        return 0

    is_ytm_song = (
        item.get("resultType") == "song"
        or "lh3.googleusercontent.com" in thumb
        or bool(item.get("_isYtmMusic"))
    )
    has_music_kw = bool(nt and _MUSIC_SIGNAL_RE.search(nt))
    has_music_ch = bool(na and _MUSIC_CHANNEL_RE.search(na))
    normal_song_len = 80 <= dur <= 480 if dur else False

    if is_ytm_song or has_music_kw or (has_music_ch and (normal_song_len or dur == 0)):
        return 2
    return 1


def _yt_rank_music_first(tracks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return sorted(tracks, key=_yt_classify_music_tier, reverse=True)


def _yt_classify_podcast_tier(item: Dict[str, Any]) -> int:
    title, artist, dur, _ = _yt_item_text_fields(item)
    nt = _yt_strip_accents(title)
    na = _yt_strip_accents(artist)
    has_pod = bool((nt and _PODCAST_SIGNAL_RE.search(nt)) or (na and _PODCAST_SIGNAL_RE.search(na)))
    if has_pod:
        return 2
    if dur >= 600 and not (nt and _MUSIC_SIGNAL_RE.search(nt)):
        return 1
    return 0


def _yt_rank_podcast_first(tracks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return sorted(tracks, key=_yt_classify_podcast_tier, reverse=True)


def _yt_filter_tracks(tracks: List[Dict[str, Any]], allow_long_mix: bool = True, mode: str = "music") -> List[Dict[str, Any]]:
    cleaned = []
    for t in tracks:
        if not isinstance(t, dict):
            continue
        title, artist, dur, _ = _yt_item_text_fields(t)
        if _yt_is_non_music(title, artist, dur, allow_long_mix=allow_long_mix):
            continue
        cleaned.append(t)
    if mode == "podcast":
        return _yt_rank_podcast_first(cleaned)
    if mode == "music":
        return _yt_rank_music_first(cleaned)
    return cleaned


def _yt_clean_artist_songs(tracks: List[Dict[str, Any]], artist_name: str = "") -> List[Dict[str, Any]]:
    base = _yt_filter_tracks(tracks, mode="music")
    clean = []
    fallback = []
    for t in base:
        nt = _yt_strip_accents(t.get("title") or "")
        na = _yt_strip_accents(t.get("artist") or "")
        is_fan_pl = bool(_FAN_PLAYLIST_TITLE_RE.search(nt)) and not _yt_artist_tokens_match(artist_name, na)
        if is_fan_pl:
            fallback.append(t)
        else:
            clean.append(t)
    return (clean if len(clean) >= 5 else clean + fallback)[:25]


def _yt_txt(obj) -> str:
    if not obj:
        return ""
    if isinstance(obj, str):
        return obj.strip()
    if isinstance(obj, dict):
        if isinstance(obj.get("simpleText"), str):
            return obj["simpleText"].strip()
        if isinstance(obj.get("content"), str):
            return obj["content"].strip()
        runs = obj.get("runs")
        if isinstance(runs, list):
            return "".join(str(r.get("text", "")) for r in runs if isinstance(r, dict)).strip()
    return ""


def _yt_dur_sec(t: str) -> int:
    if not t or ":" not in t:
        return 0
    val = 0
    for p in t.strip().split(":"):
        if p.isdigit():
            val = val * 60 + int(p)
        else:
            return 0
    return val


def _yt_http_post(url: str, body: Dict[str, Any], headers: Dict[str, str], timeout: float = 10.0) -> Dict[str, Any]:
    if "httpx" in globals():
        try:
            with httpx.Client(timeout=timeout, follow_redirects=True) as c:
                r = c.post(url, json=body, headers=headers)
                if r.status_code == 200:
                    return r.json()
        except Exception:
            pass
    try:
        req = _yt_ureq.Request(
            url,
            data=_yt_json.dumps(body).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with _yt_ureq.urlopen(req, timeout=timeout) as r:
            return _yt_json.loads(r.read().decode("utf-8", "ignore"))
    except Exception:
        pass
    return {}


def _yt_http_get_text(url: str, timeout: float = 10.0) -> str:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
        "Cookie": _YT_CONSENT_COOKIE,
    }
    if "httpx" in globals():
        try:
            with httpx.Client(timeout=timeout, follow_redirects=True) as c:
                r = c.get(url, headers=headers)
                if r.status_code == 200:
                    return r.text
        except Exception:
            pass
    try:
        req = _yt_ureq.Request(url, headers=headers, method="GET")
        with _yt_ureq.urlopen(req, timeout=timeout) as r:
            return r.read().decode("utf-8", "ignore")
    except Exception:
        pass
    return ""


def _yt_extract_initial_data(html: str) -> Dict[str, Any]:
    if not html:
        return {}
    decoder = _yt_json.JSONDecoder()
    for marker in ("var ytInitialData = ", 'window["ytInitialData"] = ', "ytInitialData = "):
        idx = html.find(marker)
        if idx == -1:
            continue
        pos = html.find("{", idx + len(marker))
        if pos == -1:
            continue
        try:
            obj, _ = decoder.raw_decode(html, pos)
            if isinstance(obj, dict):
                return obj
        except Exception:
            continue
    return {}


def _ytm_post(ep: str, body: Dict[str, Any], timeout: float = 10.0) -> Dict[str, Any]:
    try:
        if "ytm" in globals() and hasattr(ytm, "_send_request"):
            res = ytm._send_request(ep, dict(body))
            if isinstance(res, dict) and res:
                return res
    except Exception:
        pass

    gl = DEFAULT_COUNTRY if "DEFAULT_COUNTRY" in globals() else "VN"
    payload = dict(body)
    if "context" not in payload:
        payload["context"] = {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20261101.01.00",
                "hl": "en",
                "gl": gl,
            }
        }
    url = f"https://music.youtube.com/youtubei/v1/{ep}?prettyPrint=false"
    headers = {
        "Content-Type": "application/json",
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9,vi;q=0.8",
        "Origin": "https://music.youtube.com",
        "Referer": "https://music.youtube.com/",
        "Cookie": _YT_CONSENT_COOKIE,
        "X-YouTube-Client-Name": "67",
        "X-YouTube-Client-Version": "1.20261101.01.00",
    }
    return _yt_http_post(url, payload, headers, timeout)


def _yt_post(ep: str, body: Dict[str, Any], timeout: float = 10.0) -> Dict[str, Any]:
    url = f"https://www.youtube.com/youtubei/v1/{ep}?prettyPrint=false"
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
        "Accept-Language": "en-US,en;q=0.9",
        "Cookie": _YT_CONSENT_COOKIE,
    }
    return _yt_http_post(url, body, headers, timeout)


def _yt_web_context(hl: str = "en") -> Dict[str, Any]:
    gl = DEFAULT_COUNTRY if "DEFAULT_COUNTRY" in globals() else "VN"
    return {
        "client": {
            "clientName": "WEB",
            "clientVersion": "2.20261101.00.00",
            "hl": hl,
            "gl": gl,
        }
    }


def _yt_walk(node: Any, keys: tuple, out: List[tuple], cap: int = 160):
    if len(out) >= cap:
        return
    if isinstance(node, dict):
        for k in keys:
            if k in node and isinstance(node[k], dict):
                out.append((k, node[k]))
                if len(out) >= cap:
                    return
        for v in node.values():
            if isinstance(v, (dict, list)):
                _yt_walk(v, keys, out, cap)
    elif isinstance(node, list):
        for it in node:
            if isinstance(it, (dict, list)):
                _yt_walk(it, keys, out, cap)


def _yt_fix_thumb_url(url: str) -> str:
    if not url:
        return ""
    u = str(url).strip()
    if u.startswith("//"):
        u = "https:" + u
    if "no_thumbnail" in u:
        return ""
    return u


def _ytm_extract_thumbs(node: Dict[str, Any]) -> List[Dict[str, Any]]:
    if not isinstance(node, dict):
        return []
    for k in ("thumbnail", "thumbnailRenderer", "foregroundThumbnail", "avatar"):
        sub = node.get(k)
        if not isinstance(sub, dict):
            continue
        if isinstance(sub.get("thumbnails"), list):
            return [t for t in sub["thumbnails"] if isinstance(t, dict) and "no_thumbnail" not in str(t.get("url", ""))]
        mtr = sub.get("musicThumbnailRenderer")
        if isinstance(mtr, dict):
            ths = (mtr.get("thumbnail") or {}).get("thumbnails")
            if isinstance(ths, list):
                return [t for t in ths if isinstance(t, dict) and "no_thumbnail" not in str(t.get("url", ""))]
    return []


def _yt_extract_any_thumbs(node: Any) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    if isinstance(node, dict):
        for k in ("sources", "thumbnails"):
            val = node.get(k)
            if isinstance(val, list) and val and isinstance(val[0], dict) and val[0].get("url"):
                for item in val:
                    if isinstance(item, dict) and item.get("url"):
                        fixed = _yt_fix_thumb_url(item["url"])
                        if fixed:
                            c = dict(item)
                            c["url"] = fixed
                            out.append(c)
                if out:
                    return out
        for v in node.values():
            if isinstance(v, (dict, list)):
                res = _yt_extract_any_thumbs(v)
                if res:
                    return res
    elif isinstance(node, list):
        for it in node:
            res = _yt_extract_any_thumbs(it)
            if res:
                return res
    return out


def _yt_parse_int_from_text(text: str) -> int:
    if not text or ":" in str(text):
        return 0
    m = _yt_re.search(r"\b(\d{1,3})\b", str(text))
    return int(m.group(1)) if m else 0


def _yt_find_release_id_in_node(node: Any) -> str:
    if isinstance(node, dict):
        for k in ("contentId", "playlistId", "browseId"):
            val = node.get(k)
            if isinstance(val, str):
                clean = val[2:] if val.startswith("VLOLAK5uy_") else val
                if clean.startswith(("OLAK5uy_", "MPREb_", "PL", "RDCLAK")):
                    return clean
        for v in node.values():
            if isinstance(v, (dict, list)):
                found = _yt_find_release_id_in_node(v)
                if found:
                    return found
    elif isinstance(node, list):
        for it in node:
            if isinstance(it, (dict, list)):
                found = _yt_find_release_id_in_node(it)
                if found:
                    return found
    return ""


def _yt_extract_release_item(node: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    inner = node.get("content") if isinstance(node.get("content"), dict) else node
    if isinstance(inner, dict):
        for k in ("lockupViewModel", "playlistRenderer", "gridPlaylistRenderer"):
            if isinstance(inner.get(k), dict):
                inner = inner[k]
                break

    pid = _yt_find_release_id_in_node(inner)
    if not pid:
        return None

    title = ""
    meta = (inner.get("metadata") or {}).get("lockupMetadataViewModel") or {}
    if meta:
        title = _yt_txt(meta.get("title"))
    if not title:
        title = _yt_txt(inner.get("title"))
    if not title:
        t_nodes: List[tuple] = []
        _yt_walk(inner, ("lockupMetadataViewModel", "playlistRenderer", "gridPlaylistRenderer"), t_nodes, 4)
        for _, tn in t_nodes:
            title = _yt_txt(tn.get("title"))
            if title:
                break
    if not title:
        return None

    thumbs = _yt_extract_any_thumbs(inner.get("contentImage") or inner.get("thumbnail") or inner.get("thumbnails") or inner)

    track_count = 0
    for vc_key in ("videoCountShortText", "videoCountText", "videoCount"):
        if inner.get(vc_key):
            cnt = _yt_parse_int_from_text(_yt_txt(inner.get(vc_key)))
            if cnt > 0:
                track_count = cnt
                break

    if not track_count:
        badge_nodes: List[tuple] = []
        _yt_walk(
            inner,
            ("thumbnailBadgeViewModel", "thumbnailOverlayBottomPanelRenderer", "thumbnailOverlaySidePanelRenderer"),
            badge_nodes,
            10,
        )
        for _, bn in badge_nodes:
            bt = _yt_txt(bn.get("text"))
            cnt = _yt_parse_int_from_text(bt)
            if cnt > 0:
                track_count = cnt
                break

    year = ""
    rel_kind = ""
    meta_texts: List[str] = []
    rows = (((meta.get("metadata") or {}).get("contentMetadataViewModel") or {}).get("metadataRows") or [])
    for row in rows:
        for part in (row.get("metadataParts") or []):
            pt = _yt_txt(part.get("text"))
            if pt:
                meta_texts.append(pt)
    for k in ("publishedTimeText", "shortBylineText", "longBylineText", "subtitle"):
        vt = _yt_txt(inner.get(k))
        if vt:
            meta_texts.append(vt)

    for pt in meta_texts:
        ym = _yt_re.search(r"\b((?:19|20)\d{2})\b", pt)
        if ym and not year:
            year = ym.group(1)
        pl = _yt_strip_accents(pt)
        if "album" in pl and not rel_kind:
            rel_kind = "album"
        elif (pl in ("single", "dia don") or "single" in pl) and not rel_kind:
            rel_kind = "single"
        elif _yt_re.search(r"\bep\b", pl) and not rel_kind:
            rel_kind = "ep"
        if not track_count and any(k in pl for k in ("video", "song", "track", "bai")):
            cnt = _yt_parse_int_from_text(pt)
            if cnt > 0:
                track_count = cnt

    label_year = year or (f"{track_count} b\u00e0i h\u00e1t" if track_count > 1 else "")
    return {
        "id": pid,
        "title": title,
        "year": label_year,
        "trackCount": track_count,
        "relKind": rel_kind,
        "thumbnail": pick_thumbnail(thumbs) if thumbs else "",
        "type": "album",
    }


def _yt_parse_channel_releases_payload(data: Dict[str, Any]):
    albums: List[Dict[str, Any]] = []
    singles: List[Dict[str, Any]] = []
    if not isinstance(data, dict) or not data:
        return albums, singles

    target_root: Any = data
    tabs = (((data.get("contents") or {}).get("twoColumnBrowseResultsRenderer") or {}).get("tabs") or [])
    for tab in tabs:
        tr = tab.get("tabRenderer") if isinstance(tab, dict) else None
        if isinstance(tr, dict) and tr.get("selected") and tr.get("content"):
            target_root = tr["content"]
            break

    nodes: List[tuple] = []
    _yt_walk(target_root, ("richItemRenderer", "lockupViewModel", "gridPlaylistRenderer", "playlistRenderer"), nodes, 140)

    seen = set()
    multi_full: List[Dict[str, Any]] = []
    multi_ep: List[Dict[str, Any]] = []
    single_list: List[Dict[str, Any]] = []

    for _, node in nodes:
        item = _yt_extract_release_item(node)
        if not item:
            continue
        rid = item["id"]
        if rid in seen:
            continue
        seen.add(rid)
        cnt = int(item.get("trackCount") or 0)
        rk = item.get("relKind") or ""
        clean_obj = {
            "id": rid,
            "title": item["title"],
            "year": item["year"],
            "thumbnail": item["thumbnail"],
            "type": "album",
        }
        if rk == "single" or cnt == 1:
            single_list.append(clean_obj)
        elif rk == "album" or cnt >= 4 or cnt == 0:
            multi_full.append(clean_obj)
        else:
            multi_ep.append(clean_obj)

    albums = dedupe_by_id(multi_full + multi_ep)[:20]
    singles = dedupe_by_id(single_list)[:20]
    return albums, singles


def _ytm_fetch_mpad_discography(cid: str):
    """YouTube Music official artist discography page (MPAD + channelId)."""
    albums: List[Dict[str, Any]] = []
    singles: List[Dict[str, Any]] = []
    if not cid or not str(cid).startswith("UC"):
        return albums, singles
    data = _ytm_post("browse", {"browseId": f"MPAD{cid}"}, 10.0)
    if not data:
        return albums, singles
    rows: List[tuple] = []
    _yt_walk(data.get("contents") or {}, ("musicTwoRowItemRenderer",), rows, 80)
    for _, tr in rows:
        it = _ytm_two_row_item(tr)
        if not it:
            continue
        bid = it["id"]
        if not bid.startswith(("MPREb_", "OLAK5uy_", "VL")):
            continue
        obj = {
            "id": bid,
            "title": it["title"],
            "year": it["year"],
            "thumbnail": pick_thumbnail(it["thumbnails"]),
            "type": "album",
        }
        if it["isSingle"]:
            singles.append(obj)
        else:
            albums.append(obj)
    return dedupe_by_id(albums)[:20], dedupe_by_id(singles)[:20]


def _yt_find_releases_tab_param(web_home: Dict[str, Any]) -> Optional[str]:
    tabs = (((web_home.get("contents") or {}).get("twoColumnBrowseResultsRenderer") or {}).get("tabs") or [])
    for tab in tabs:
        tr = tab.get("tabRenderer") if isinstance(tab, dict) else None
        if not isinstance(tr, dict):
            continue
        ep = tr.get("endpoint") or {}
        url = (((ep.get("commandMetadata") or {}).get("webCommandMetadata") or {}).get("url") or "")
        title_norm = _yt_strip_accents(tr.get("title") or "")
        if url.rstrip("/").endswith("/releases") or title_norm in ("releases", "ban phat hanh"):
            params = ((ep.get("browseEndpoint") or {}).get("params") or "")
            return params or _YT_RELEASES_TAB_PARAM
    return None


def _yt_artist_tokens_match(query_name: str, cand_name: str) -> bool:
    qn = _yt_strip_accents(query_name)
    cn = _yt_strip_accents(cand_name)
    if not qn or not cn:
        return False
    if qn == cn or qn in cn or cn in qn:
        return True
    stop = {"official", "topic", "music", "channel", "vevo", "aka", "chu", "de", "the", "band", "records", "tv"}
    q_toks = [t for t in _yt_re.split(r"[^a-z0-9]+", qn) if len(t) >= 2 and t not in stop]
    c_toks = set(t for t in _yt_re.split(r"[^a-z0-9]+", cn) if len(t) >= 2 and t not in stop)
    if not q_toks or not c_toks:
        return False
    return any(t in c_toks for t in q_toks)


def _yt_build_oac_search_queries(artist_name: str, songs: Optional[List[Dict[str, Any]]] = None) -> List[str]:
    """
    Builds clean music-artist search queries, putting multi-word stage names harvested from songs
    (e.g. 'RPT MCK') BEFORE short tokens ('MCK'), to avoid matching unrelated foreign channels.
    """
    queries: List[str] = []
    seen = set()

    def _add(q: str):
        s = _yt_clean_artist_name(q)
        k = _yt_strip_accents(s)
        if s and len(k) >= 2 and k not in seen:
            seen.add(k)
            queries.append(s)

    raw = _yt_clean_artist_name(artist_name)

    # 1. Harvest full stage names from the artist's own top songs first (e.g. "RPT MCK - TAI VI SAO" -> "RPT MCK")
    if songs:
        for t in songs[:8]:
            if not isinstance(t, dict):
                continue
            tt = str(t.get("title") or "")
            if " - " in tt:
                left = tt.split(" - ", 1)[0].strip()
                if left and 3 <= len(left) <= 28 and _yt_artist_tokens_match(raw or left, left):
                    if " " in left:
                        _add(left)
            ta = str(t.get("artist") or "")
            if ta and _yt_artist_tokens_match(raw or ta, ta):
                for p in _yt_re.split(r",|&|\bft\.?\b|\bfeat\.?\b|//", ta, flags=_yt_re.I):
                    if " " in p.strip():
                        _add(p)

    # 2. Full artist name, then split aliases (e.g. "MCK // Nger" -> "MCK // Nger", "MCK", "Nger")
    if raw:
        _add(raw)
        parts = [p.strip() for p in _yt_re.split(r"//|/|\||,|\ba\.?k\.?a\.?\b", raw, flags=_yt_re.I) if p.strip()]
        if len(parts) > 1:
            for p in parts:
                _add(p)

    return queries[:4]


def _ytm_fill_artist_albums(artist_name: str, browse_id: str = "", songs: Optional[List[Dict[str, Any]]] = None):
    """
    Fills missing Albums and Singles & EPs directly from YouTube Music's official catalog:
      1. YouTube Music Artist Search -> Artist Browse + MPAD Discography (pure music artists only!)
      2. YouTube Music Albums Search (filter="albums") strictly verified against this artist's name/aliases.
    NEVER touches or overwrites the artist's avatar or bio.
    """
    albums: List[Dict[str, Any]] = []
    singles: List[Dict[str, Any]] = []
    related: List[Dict[str, Any]] = []

    queries = _yt_build_oac_search_queries(artist_name, songs)
    if not queries:
        return albums, singles, related

    # Step 1: Search YouTube Music ONLY for matching official music artist IDs
    tried_aids = {browse_id} if browse_id else set()
    for q in queries[:2]:
        ytm_artists = _ytm_search(q, "artists", limit=3)
        if not ytm_artists:
            try:
                ytm_artists = ytm.search(query=q, filter="artists", limit=3) or []
            except Exception:
                ytm_artists = []
        for a in ytm_artists:
            aid = a.get("browseId") or ""
            aname = a.get("artist") or a.get("title") or ""
            if not aid or aid in tried_aids or not aid.startswith("UC"):
                continue
            if not any(_yt_artist_tokens_match(qq, aname) for qq in queries):
                continue
            tried_aids.add(aid)

            # Browse YTM official artist page
            ytm_br = _ytm_post("browse", {"browseId": aid}, 10.0)
            if ytm_br:
                parsed = _parse_ytm_artist_browse(aid, ytm_br)
                albums.extend(parsed.get("albums") or [])
                singles.extend(parsed.get("singles") or [])
                related.extend(parsed.get("relatedArtists") or [])

            # Also check YTM official discography MPAD{aid}
            if not albums:
                m_alb, m_sng = _ytm_fetch_mpad_discography(aid)
                albums.extend(m_alb)
                singles.extend(m_sng)

            # Also check this verified YTM music artist's YouTube channel /releases tab
            if not albums:
                rel_data = _yt_post("browse", {"context": _yt_web_context("en"), "browseId": aid, "params": _YT_RELEASES_TAB_PARAM}, 10.0)
                if rel_data:
                    r_alb, r_sng = _yt_parse_channel_releases_payload(rel_data)
                    albums.extend(r_alb)
                    singles.extend(r_sng)

            if albums:
                break
        if albums:
            break

    # Step 2: Fill remaining missing Albums via YouTube Music official Albums Search (filter="albums")
    if len(albums) < 2:
        for q in queries[:2]:
            al_raw = _ytm_search(q, "albums", limit=16)
            if not al_raw:
                try:
                    al_raw = ytm.search(query=q, filter="albums", limit=16) or []
                except Exception:
                    al_raw = []
            if not al_raw:
                try:
                    uf = ytm.search(query=f"{q} album", limit=20) or []
                    al_raw = [x for x in uf if isinstance(x, dict) and str(x.get("browseId") or "").startswith(("MPREb_", "OLAK5uy_"))]
                except Exception:
                    al_raw = []

            for al in al_raw:
                bid = al.get("browseId") or ""
                if not bid or not str(bid).startswith(("MPREb_", "OLAK5uy_", "VL")):
                    continue
                al_artists_list = al.get("artists") or []
                al_artist_str = " ".join(
                    (a.get("name", "") if isinstance(a, dict) else str(a)) for a in al_artists_list
                ).strip()
                if al_artist_str:
                    if not any(_yt_artist_tokens_match(qq, al_artist_str) for qq in queries):
                        continue
                else:
                    if not any(_yt_artist_tokens_match(qq, al.get("title", "")) for qq in queries):
                        continue

                obj = {
                    "id": bid,
                    "title": al.get("title", ""),
                    "year": str(al.get("year") or ""),
                    "thumbnail": pick_thumbnail(al.get("thumbnails") or []),
                    "type": "album",
                }
                atype = _yt_strip_accents(str(al.get("albumType") or al.get("type") or ""))
                if atype in ("single", "dia don"):
                    singles.append(obj)
                else:
                    albums.append(obj)

            if len(albums) >= 2:
                break

    return dedupe_by_id(albums)[:20], dedupe_by_id(singles)[:20], dedupe_by_id(related)[:12]


def _fetch_channel_official_releases(browse_id: str, artist_name: str = "", songs: Optional[List[Dict[str, Any]]] = None):
    """
    Fetches official releases directly from browse_id's YouTube channel (/releases tab + HTML + MPAD),
    and ONLY takes avatar/name/desc from browse_id itself (NEVER from unrelated search candidates!).
    Returns (albums, singles, own_avatar_url, own_channel_name, own_channel_desc).
    """
    own_avatar = ""
    own_name = ""
    own_desc = ""

    if not browse_id or not str(browse_id).startswith("UC"):
        return [], [], own_avatar, own_name, own_desc

    web_home = _yt_post("browse", {"context": _yt_web_context("en"), "browseId": browse_id}, 10.0)
    rel_param = None
    tabs = []
    if web_home:
        cm = (web_home.get("metadata") or {}).get("channelMetadataRenderer") or {}
        raw_nm = cm.get("title") or ""
        if raw_nm:
            own_name = _yt_clean_artist_name(raw_nm) or raw_nm
        if cm.get("description"):
            own_desc = cm.get("description") or ""
        av = (cm.get("avatar") or {}).get("thumbnails") or []
        if av:
            own_avatar = pick_thumbnail(av)
        tabs = (((web_home.get("contents") or {}).get("twoColumnBrowseResultsRenderer") or {}).get("tabs") or [])
        rel_param = _yt_find_releases_tab_param(web_home)

    if not rel_param and len(tabs) == 1:
        return [], [], own_avatar, own_name, own_desc

    param_to_use = rel_param or _YT_RELEASES_TAB_PARAM
    rel_data = _yt_post(
        "browse",
        {"context": _yt_web_context("en"), "browseId": browse_id, "params": param_to_use},
        10.0,
    )
    albs, sngs = _yt_parse_channel_releases_payload(rel_data) if rel_data else ([], [])
    if albs or sngs:
        return albs, sngs, own_avatar, own_name, own_desc

    html = _yt_http_get_text(f"https://www.youtube.com/channel/{browse_id}/releases?hl=en&gl=VN", 10.0)
    if html:
        init_data = _yt_extract_initial_data(html)
        if init_data:
            cm2 = (init_data.get("metadata") or {}).get("channelMetadataRenderer") or {}
            if cm2.get("title") and not own_name:
                own_name = _yt_clean_artist_name(cm2["title"]) or cm2["title"]
            av2 = (cm2.get("avatar") or {}).get("thumbnails") or []
            if av2 and not own_avatar:
                own_avatar = pick_thumbnail(av2)
            albs, sngs = _yt_parse_channel_releases_payload(init_data)
            if albs or sngs:
                return albs, sngs, own_avatar, own_name, own_desc

    albs, sngs = _ytm_fetch_mpad_discography(browse_id)
    return albs, sngs, own_avatar, own_name, own_desc


def _ytm_find_video_id(item: Dict[str, Any]) -> Optional[str]:
    pid = (item.get("playlistItemData") or {}).get("videoId")
    if isinstance(pid, str) and len(pid) == 11:
        return pid
    ov = (
        (((item.get("overlay") or {}).get("musicItemThumbnailOverlayRenderer") or {}).get("content") or {})
        .get("musicPlayButtonRenderer")
        or {}
    )
    vid = ((ov.get("playNavigationEndpoint") or {}).get("watchEndpoint") or {}).get("videoId")
    if isinstance(vid, str) and len(vid) == 11:
        return vid
    for col in (item.get("flexColumns") or []):
        runs = (((col.get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text") or {}).get("runs") or [])
        for r in runs:
            wvid = ((r.get("navigationEndpoint") or {}).get("watchEndpoint") or {}).get("videoId")
            if isinstance(wvid, str) and len(wvid) == 11:
                return wvid
    return None


def _ytm_mrlir_to_song(
    item: Dict[str, Any],
    default_artist: str = "",
    default_artist_id: Optional[str] = None,
    default_thumbs: Optional[List[Dict[str, Any]]] = None,
) -> Optional[Dict[str, Any]]:
    vid = _ytm_find_video_id(item)
    if not vid:
        return None
    flex = item.get("flexColumns") or []
    title = ""
    if flex:
        title = _yt_txt((flex[0].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text"))
    if not title:
        return None

    artists = []
    dur_text = ""
    for col in flex[1:]:
        runs = (((col.get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text") or {}).get("runs") or [])
        for r in runs:
            txt = str(r.get("text", "")).strip()
            if not txt or txt in ("\u2022", ",", "&", "\u00b7", "|"):
                continue
            be = (r.get("navigationEndpoint") or {}).get("browseEndpoint") or {}
            bid = be.get("browseId") or ""
            ptype = (
                (((be.get("browseEndpointContextSupportedConfigs") or {}).get("browseEndpointContextMusicConfig") or {}).get("pageType"))
                or ""
            )
            if ptype == "MUSIC_PAGE_TYPE_ARTIST" or bid.startswith("UC"):
                artists.append({"name": _yt_clean_artist_name(txt) or txt, "id": bid or None})
            elif _yt_re.match(r"^\d{1,2}:\d{2}(?::\d{2})?$", txt):
                dur_text = txt

    for col in (item.get("fixedColumns") or []):
        txt = _yt_txt((col.get("musicResponsiveListItemFixedColumnRenderer") or {}).get("text"))
        if _yt_re.match(r"^\d{1,2}:\d{2}(?::\d{2})?$", txt):
            dur_text = txt

    if not artists and len(flex) > 1:
        sub_txt = _yt_txt((flex[1].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text"))
        parts = [p.strip() for p in sub_txt.split("\u2022") if p.strip()]
        filtered = [
            p for p in parts
            if _yt_strip_accents(p) not in ("song", "video", "single", "ep", "album", "bai hat")
            and not _yt_re.match(r"^\d{1,2}:\d{2}(?::\d{2})?$", p)
            and not _yt_re.search(r"\b(plays?|views?|luot)\b", _yt_strip_accents(p))
        ]
        if filtered:
            artists.append({"name": _yt_clean_artist_name(filtered[0]) or filtered[0], "id": default_artist_id})

    if not artists:
        artists = [{"name": _yt_clean_artist_name(default_artist) or "YouTube Music", "id": default_artist_id}]

    thumbs = _ytm_extract_thumbs(item) or default_thumbs or [
        {"url": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", "width": 480, "height": 360}
    ]
    return {
        "videoId": vid,
        "title": title,
        "artists": artists,
        "thumbnails": thumbs,
        "duration": dur_text,
        "duration_seconds": _yt_dur_sec(dur_text),
        "resultType": "song",
        "_isYtmMusic": True,
    }


def _ytm_mrlir_to_album(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    bid = ((item.get("navigationEndpoint") or {}).get("browseEndpoint") or {}).get("browseId") or ""
    if not bid:
        for col in (item.get("flexColumns") or []):
            runs = (((col.get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text") or {}).get("runs") or [])
            for r in runs:
                b = ((r.get("navigationEndpoint") or {}).get("browseEndpoint") or {}).get("browseId") or ""
                if b.startswith(("MPREb_", "OLAK5uy_", "VL")):
                    bid = b
                    break
            if bid:
                break
    if not bid or not bid.startswith(("MPREb_", "OLAK5uy_", "VL")):
        return None
    flex = item.get("flexColumns") or []
    title = _yt_txt((flex[0].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text")) if flex else ""
    if not title:
        return None
    sub_runs = (
        (((flex[1].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text") or {}).get("runs") or [])
        if len(flex) > 1
        else []
    )
    sub_parts = [str(r.get("text", "")).strip() for r in sub_runs if str(r.get("text", "")).strip() not in ("", "\u2022", "\u00b7")]
    year = ""
    artist_names = []
    kind = "Album"
    for p in sub_parts:
        pl = _yt_strip_accents(p)
        if _yt_re.match(r"^(19|20)\d{2}$", p):
            year = p
        elif pl in ("album", "single", "ep", "dia don"):
            kind = "Single" if pl in ("single", "dia don") else "Album"
        else:
            artist_names.append(_yt_clean_artist_name(p) or p)
    return {
        "browseId": bid,
        "title": title,
        "artists": [{"name": a} for a in artist_names] if artist_names else [],
        "year": year,
        "albumType": kind,
        "thumbnails": _ytm_extract_thumbs(item),
        "resultType": "album",
    }


def _ytm_two_row_item(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    nav = item.get("navigationEndpoint") or {}
    be = nav.get("browseEndpoint") or {}
    bid = be.get("browseId") or ""
    if not bid:
        return None
    title = _yt_txt(item.get("title"))
    if not title:
        return None
    sub = _yt_txt(item.get("subtitle"))
    parts = [p.strip() for p in sub.split("\u2022") if p.strip()]
    year = ""
    is_single = False
    for p in parts:
        if _yt_re.match(r"^(19|20)\d{2}$", p):
            year = p
        if _yt_strip_accents(p) in ("single", "dia don"):
            is_single = True
    ptype = (
        (((be.get("browseEndpointContextSupportedConfigs") or {}).get("browseEndpointContextMusicConfig") or {}).get("pageType"))
        or ""
    )
    return {
        "id": bid,
        "title": title,
        "subtitle": sub,
        "year": year,
        "isSingle": is_single,
        "pageType": ptype,
        "thumbnails": _ytm_extract_thumbs(item),
    }


def _ytm_search_with_status(query: str, filter_type: str = "songs", limit: int = 12):
    q = (query or "").strip()
    if not q:
        return True, []
    body: Dict[str, Any] = {"query": q}
    if filter_type in _YTM_SEARCH_PARAMS:
        body["params"] = _YTM_SEARCH_PARAMS[filter_type]
    data = _ytm_post("search", body, 10.0)
    if not data:
        return False, []

    found: List[tuple] = []
    _yt_walk(data, ("musicResponsiveListItemRenderer",), found, max(limit * 4, 48))
    out, seen = [], set()

    if filter_type in ("songs", "videos"):
        for _, m in found:
            s = _ytm_mrlir_to_song(m)
            if not s or s["videoId"] in seen:
                continue
            aname = (s.get("artists") or [{}])[0].get("name", "")
            if _yt_is_non_music(s.get("title", ""), aname, s.get("duration_seconds", 0)):
                continue
            seen.add(s["videoId"])
            s["resultType"] = "video" if filter_type == "videos" else "song"
            out.append(s)
            if len(out) >= limit:
                break
    elif filter_type == "albums":
        for _, m in found:
            al = _ytm_mrlir_to_album(m)
            if al and al["browseId"] not in seen:
                seen.add(al["browseId"])
                out.append(al)
                if len(out) >= limit:
                    break
    elif filter_type == "artists":
        for _, m in found:
            bid = ((m.get("navigationEndpoint") or {}).get("browseEndpoint") or {}).get("browseId") or ""
            if not bid.startswith("UC") or bid in seen:
                continue
            flex = m.get("flexColumns") or []
            nm = _yt_txt((flex[0].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text")) if flex else ""
            if nm and not _BLOCKED_CHANNEL_RE.search(_yt_strip_accents(nm)):
                seen.add(bid)
                out.append({
                    "browseId": bid,
                    "artist": _yt_clean_artist_name(nm) or nm,
                    "title": _yt_clean_artist_name(nm) or nm,
                    "thumbnails": _ytm_extract_thumbs(m),
                    "resultType": "artist",
                })
                if len(out) >= limit:
                    break
    elif filter_type == "playlists":
        for _, m in found:
            bid = ((m.get("navigationEndpoint") or {}).get("browseEndpoint") or {}).get("browseId") or ""
            if not bid.startswith(("VL", "PL", "RDCLAK")) or bid in seen:
                continue
            flex = m.get("flexColumns") or []
            tt = _yt_txt((flex[0].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text")) if flex else ""
            au = _yt_txt((flex[1].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text")) if len(flex) > 1 else ""
            if tt and not _yt_is_non_music(tt, au, 0):
                seen.add(bid)
                out.append({
                    "browseId": bid,
                    "playlistId": bid[2:] if bid.startswith("VL") else bid,
                    "title": tt,
                    "author": au,
                    "itemCount": "",
                    "thumbnails": _ytm_extract_thumbs(m),
                    "resultType": "playlist",
                })
                if len(out) >= limit:
                    break
    return True, out


def _ytm_search(query: str, filter_type: str = "songs", limit: int = 12) -> List[Dict[str, Any]]:
    _, items = _ytm_search_with_status(query=query, filter_type=filter_type, limit=limit)
    return items


def _yt_vr_to_entry(v: Dict[str, Any], rtype: str = "song") -> Optional[Dict[str, Any]]:
    vid = v.get("videoId")
    if not isinstance(vid, str) or len(vid) != 11:
        return None
    title = _yt_txt(v.get("title"))
    if not title:
        return None
    dur = _yt_txt(v.get("lengthText"))
    if not dur:
        for ov in (v.get("thumbnailOverlays") or []):
            if isinstance(ov, dict) and "thumbnailOverlayTimeStatusRenderer" in ov:
                dur = _yt_txt(ov["thumbnailOverlayTimeStatusRenderer"].get("text"))
                if dur:
                    break
    sec = int(v.get("lengthSeconds") or 0) or _yt_dur_sec(dur)
    if not dur and sec > 0:
        dur = f"{sec // 60}:{sec % 60:02d}"
    if not dur and not sec:
        return None
    runs = (
        (v.get("ownerText") or {}).get("runs")
        or (v.get("longBylineText") or {}).get("runs")
        or (v.get("shortBylineText") or {}).get("runs")
        or []
    )
    aname, aid = "", None
    if runs and isinstance(runs[0], dict):
        aname = str(runs[0].get("text", "")).strip()
        aid = ((runs[0].get("navigationEndpoint") or {}).get("browseEndpoint") or {}).get("browseId")
    aname = aname or _yt_txt(v.get("ownerText") or v.get("shortBylineText")) or "YouTube Music"
    if _yt_is_non_music(title, aname, sec):
        return None
    aname = _yt_clean_artist_name(aname) or aname
    thumbs = (v.get("thumbnail") or {}).get("thumbnails") or [
        {"url": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", "width": 480, "height": 360}
    ]
    return {
        "videoId": vid,
        "title": title,
        "artists": [{"name": aname, "id": aid}],
        "thumbnails": thumbs,
        "duration": dur,
        "duration_seconds": sec,
        "resultType": rtype,
        "_isYtmMusic": False,
    }


def _innertube_search(query: str, filter_type: str = "songs", limit: int = 12) -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []
    if filter_type in ("songs", "videos") and _BLOCKED_TITLE_RE.search(_yt_strip_accents(q)):
        return []
    pmap = {
        "songs": "EgIQAQ%3D%3D",
        "videos": "EgIQAQ%3D%3D",
        "playlists": "EgIQAw%3D%3D",
        "albums": "EgIQAw%3D%3D",
        "artists": "EgIQAg%3D%3D",
    }
    search_q = q
    if filter_type == "albums" and "album" not in q.lower():
        search_q = f"{q} full album"
    body: Dict[str, Any] = {
        "context": _yt_web_context("en" if filter_type == "artists" else "vi"),
        "query": search_q,
    }
    if filter_type in pmap:
        body["params"] = pmap[filter_type]
    data = _yt_post("search", body, 10.0)
    if not data:
        return []
    out, seen = [], set()
    if filter_type in ("songs", "videos"):
        found: List[tuple] = []
        _yt_walk(data, ("videoRenderer",), found, max(limit * 3, 36))
        for _, v in found:
            it = _yt_vr_to_entry(v, "video")
            if it and it["videoId"] not in seen:
                seen.add(it["videoId"])
                out.append(it)
                if len(out) >= limit:
                    break
    elif filter_type == "artists":
        found = []
        _yt_walk(data, ("channelRenderer",), found, limit * 2)
        for _, c in found:
            cid, nm = c.get("channelId"), _yt_txt(c.get("title"))
            if cid and nm and cid not in seen and not _BLOCKED_CHANNEL_RE.search(_yt_strip_accents(nm)):
                seen.add(cid)
                ths = (c.get("thumbnail") or {}).get("thumbnails") or []
                for t in ths:
                    if isinstance(t, dict) and str(t.get("url", "")).startswith("//"):
                        t["url"] = "https:" + t["url"]
                badges_str = _yt_json.dumps(c.get("ownerBadges") or [])
                is_oac = ("VERIFIED_ARTIST" in badges_str) or ("OFFICIAL_ARTIST" in badges_str) or ("MUSIC" in badges_str)
                out.append({
                    "browseId": cid,
                    "artist": _yt_clean_artist_name(nm) or nm,
                    "title": _yt_clean_artist_name(nm) or nm,
                    "thumbnails": ths,
                    "isOfficialArtist": is_oac,
                    "resultType": "artist",
                })
                if len(out) >= limit:
                    break
    elif filter_type in ("playlists", "albums"):
        found = []
        _yt_walk(data, ("playlistRenderer", "lockupViewModel"), found, limit * 2)
        for kind, p in found:
            if kind == "playlistRenderer":
                pid, tt = p.get("playlistId"), _yt_txt(p.get("title"))
                if not pid or not tt or pid in seen or _yt_is_non_music(tt, "", 0):
                    continue
                seen.add(pid)
                ths = _yt_extract_any_thumbs(p.get("thumbnails") or {})
                au = _yt_txt(p.get("shortBylineText") or p.get("longBylineText"))
                out.append({
                    "browseId": f"VL{pid}" if not str(pid).startswith("VL") else pid,
                    "playlistId": pid,
                    "title": tt,
                    "author": au,
                    "artists": [{"name": au}] if au else [],
                    "itemCount": str(p.get("videoCount", "")),
                    "thumbnails": ths,
                    "resultType": "album" if filter_type == "albums" else "playlist",
                })
            elif kind == "lockupViewModel":
                pid = p.get("contentId")
                tt = _yt_txt(((p.get("metadata") or {}).get("lockupMetadataViewModel") or {}).get("title"))
                if not pid or not tt or pid in seen or _yt_is_non_music(tt, "", 0):
                    continue
                seen.add(pid)
                ths = _yt_extract_any_thumbs(p.get("contentImage") or {})
                out.append({
                    "browseId": f"VL{pid}" if not str(pid).startswith("VL") else pid,
                    "playlistId": pid,
                    "title": tt,
                    "author": "YouTube Music",
                    "artists": [],
                    "itemCount": "",
                    "thumbnails": ths,
                    "resultType": "album" if filter_type == "albums" else "playlist",
                })
            if len(out) >= limit:
                break
    return out


def _resilient_search(query: str, filter_type: str = "songs", limit: int = 12, mode: str = "music") -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []
    if filter_type in ("songs", "videos") and _BLOCKED_TITLE_RE.search(_yt_strip_accents(q)):
        return []

    if mode == "podcast":
        pod_items = _innertube_search(query=q, filter_type="videos", limit=max(limit, 20))
        if len(pod_items) < limit:
            _, ytm_pod = _ytm_search_with_status(query=q, filter_type="videos", limit=limit)
            seen = {x.get("videoId") for x in pod_items if x.get("videoId")}
            for x in ytm_pod:
                if x.get("videoId") and x["videoId"] not in seen:
                    seen.add(x["videoId"])
                    pod_items.append(x)
        return _yt_filter_tracks(pod_items, mode="podcast")[:limit]

    try:
        res = ytm.search(query=q, filter=filter_type, limit=limit) or []
        if res:
            if filter_type in ("songs", "videos"):
                res = _yt_filter_tracks(res, mode="music")
            if res:
                return res
    except Exception:
        pass

    _, ytm_res = _ytm_search_with_status(query=q, filter_type=filter_type, limit=limit)
    if ytm_res:
        if filter_type in ("songs", "videos"):
            return _yt_filter_tracks(ytm_res, mode="music")[:limit]
        return ytm_res

    if filter_type in ("songs", "videos"):
        try:
            uf = ytm.search(query=q, limit=max(limit, 18)) or []
            ok = [x for x in uf if isinstance(x, dict) and x.get("videoId")]
            ok = _yt_filter_tracks(ok, mode="music")
            if ok:
                return ok[:limit]
        except Exception:
            pass

    web_res = _innertube_search(query=q, filter_type=filter_type, limit=limit)
    if filter_type in ("songs", "videos"):
        return _yt_filter_tracks(web_res, mode="music")[:limit]
    return web_res


def _parse_ytm_artist_browse(browse_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    name, desc, thumb = "", "", ""
    header_nodes: List[tuple] = []
    _yt_walk(
        data.get("header") or {},
        ("musicImmersiveHeaderRenderer", "musicVisualHeaderRenderer", "musicHeaderRenderer", "c4TabbedHeaderRenderer"),
        header_nodes,
        8,
    )
    for _, h in header_nodes:
        name = name or _yt_txt(h.get("title"))
        desc = desc or _yt_txt(h.get("description"))
        ths = _ytm_extract_thumbs(h)
        if ths and not thumb:
            thumb = pick_thumbnail(ths)

    clean_name = _yt_clean_artist_name(name) or name
    songs: List[Dict[str, Any]] = []
    albums: List[Dict[str, Any]] = []
    singles: List[Dict[str, Any]] = []
    related: List[Dict[str, Any]] = []

    shelves: List[tuple] = []
    _yt_walk(data.get("contents") or {}, ("musicShelfRenderer", "musicCarouselShelfRenderer"), shelves, 40)

    for kind, sec in shelves:
        if kind == "musicShelfRenderer":
            stitle = _yt_strip_accents(_yt_txt(sec.get("title")))
            is_video_shelf = "video" in stitle
            for row in (sec.get("contents") or []):
                m = row.get("musicResponsiveListItemRenderer") if isinstance(row, dict) else None
                if not isinstance(m, dict):
                    continue
                entry = _ytm_mrlir_to_song(m, default_artist=clean_name, default_artist_id=browse_id)
                if entry:
                    t = normalize_track(entry)
                    if t and not _yt_is_non_music(t.get("title", ""), t.get("artist", ""), int(t.get("durationSeconds") or 0)):
                        if not is_video_shelf or len(songs) < 10:
                            songs.append(t)
        elif kind == "musicCarouselShelfRenderer":
            stitle = _yt_strip_accents(
                _yt_txt(((sec.get("header") or {}).get("musicCarouselShelfBasicHeaderRenderer") or {}).get("title"))
            )
            for row in (sec.get("contents") or []):
                tr = row.get("musicTwoRowItemRenderer") if isinstance(row, dict) else None
                if not isinstance(tr, dict):
                    continue
                it = _ytm_two_row_item(tr)
                if not it:
                    continue
                bid = it["id"]
                th = pick_thumbnail(it["thumbnails"])
                if any(k in stitle for k in ("single", "ep", "dia don")):
                    if bid.startswith(("MPREb_", "OLAK5uy_", "VL")):
                        singles.append({"id": bid, "title": it["title"], "year": it["year"], "thumbnail": th, "type": "album"})
                elif any(k in stitle for k in ("album", "discography", "release", "ban phat hanh", "dia nhac")):
                    if bid.startswith(("MPREb_", "OLAK5uy_", "VL")):
                        albums.append({"id": bid, "title": it["title"], "year": it["year"], "thumbnail": th, "type": "album"})
                elif any(k in stitle for k in ("also like", "similar", "related", "nghe si", "co the thich")):
                    if bid.startswith("UC") and bid != browse_id:
                        related.append({"id": bid, "name": _yt_clean_artist_name(it["title"]) or it["title"], "thumbnail": th, "type": "artist"})
                else:
                    if bid.startswith("MPREb_"):
                        target_list = singles if it["isSingle"] else albums
                        target_list.append({"id": bid, "title": it["title"], "year": it["year"], "thumbnail": th, "type": "album"})
                    elif bid.startswith("UC") and bid != browse_id and it["pageType"] == "MUSIC_PAGE_TYPE_ARTIST":
                        related.append({"id": bid, "name": _yt_clean_artist_name(it["title"]) or it["title"], "thumbnail": th, "type": "artist"})

    return {
        "id": browse_id,
        "name": clean_name or name,
        "description": desc,
        "subscribers": "",
        "thumbnail": thumb,
        "songs": dedupe_by_id(songs),
        "albums": dedupe_by_id(albums),
        "singles": dedupe_by_id(singles),
        "relatedArtists": dedupe_by_id(related),
    }


def _fallback_artist(browse_id: str) -> Dict[str, Any]:
    res = {
        "id": browse_id,
        "name": "",
        "description": "",
        "subscribers": "",
        "thumbnail": "",
        "songs": [],
        "albums": [],
        "singles": [],
        "relatedArtists": [],
    }
    ytm_data = _ytm_post("browse", {"browseId": browse_id}, 10.0)
    if ytm_data:
        res = _parse_ytm_artist_browse(browse_id, ytm_data)

    ch_albums, ch_singles, own_avatar, own_name, own_desc = _fetch_channel_official_releases(
        browse_id, res.get("name", ""), res.get("songs")
    )
    if own_name and not res["name"]:
        res["name"] = own_name
    if own_desc and not res["description"]:
        res["description"] = own_desc
    if own_avatar:
        res["thumbnail"] = own_avatar
    if ch_albums:
        res["albums"] = dedupe_by_id(ch_albums + (res.get("albums") or []))[:20]
    if ch_singles:
        res["singles"] = dedupe_by_id(ch_singles + (res.get("singles") or []))[:20]

    qname = _yt_clean_artist_name(res["name"])

    if qname and len(res["songs"]) < 8:
        extra = _ytm_search(qname, "songs", limit=20)
        if not extra:
            extra = _innertube_search(f"{qname} official audio", "songs", limit=15)
        for e in extra:
            t = normalize_track(e)
            if t:
                res["songs"].append(t)

    res["songs"] = _yt_clean_artist_songs(dedupe_by_id(res["songs"]), qname)

    if qname and len(res["albums"]) < 2:
        ytm_alb, ytm_sng, ytm_rel = _ytm_fill_artist_albums(qname, browse_id, res["songs"])
        if ytm_alb:
            res["albums"] = dedupe_by_id((res.get("albums") or []) + ytm_alb)[:20]
        if ytm_sng:
            res["singles"] = dedupe_by_id((res.get("singles") or []) + ytm_sng)[:20]
        if ytm_rel and not res["relatedArtists"]:
            res["relatedArtists"] = ytm_rel

    res["_releasesChecked"] = True
    if not res["thumbnail"] and res["songs"]:
        res["thumbnail"] = res["songs"][0].get("thumbnail", "")
    if not res["name"] and not res["songs"] and not res["albums"]:
        raise ValueError("No artist data found")
    res["name"] = qname or res["name"] or "Ngh\u1ec7 s\u0129"
    res["subscribers"] = ""
    return res


def _finalize_artist_result(result: Dict[str, Any], browse_id: str = "") -> Dict[str, Any]:
    if not isinstance(result, dict):
        return result
    already_checked = bool(result.pop("_releasesChecked", False))
    bid = browse_id or result.get("id") or ""
    result["name"] = _yt_clean_artist_name(result.get("name", "")) or result.get("name", "")
    result["subscribers"] = ""
    result["songs"] = _yt_clean_artist_songs(result.get("songs") or [], result["name"])
    result.setdefault("albums", [])
    result.setdefault("singles", [])
    result.setdefault("relatedArtists", [])

    if not already_checked:
        if bid and str(bid).startswith("UC"):
            ch_albums, ch_singles, own_avatar, own_name, own_desc = _fetch_channel_official_releases(
                bid, result["name"], result.get("songs")
            )
            if ch_albums:
                result["albums"] = dedupe_by_id(ch_albums + (result.get("albums") or []))[:20]
            if ch_singles:
                result["singles"] = dedupe_by_id(ch_singles + (result.get("singles") or []))[:20]
            if own_avatar:
                result["thumbnail"] = own_avatar
            if own_desc and not result.get("description"):
                result["description"] = own_desc

        if result["name"] and len(result["albums"]) < 2:
            ytm_alb, ytm_sng, ytm_rel = _ytm_fill_artist_albums(result["name"], bid, result.get("songs"))
            if ytm_alb:
                result["albums"] = dedupe_by_id((result.get("albums") or []) + ytm_alb)[:20]
            if ytm_sng:
                result["singles"] = dedupe_by_id((result.get("singles") or []) + ytm_sng)[:20]
            if ytm_rel and not result["relatedArtists"]:
                result["relatedArtists"] = ytm_rel

    for key in ("albums", "singles"):
        for item in result.get(key) or []:
            if isinstance(item, dict) and "no_thumbnail" in str(item.get("thumbnail") or ""):
                item["thumbnail"] = ""

    return result


def _parse_web_playlist_as_album(browse_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    title, artist, thumb = "", "", ""
    pm = (data.get("metadata") or {}).get("playlistMetadataRenderer") or {}
    title = pm.get("title") or ""

    hdr_nodes: List[tuple] = []
    _yt_walk(data.get("header") or {}, ("playlistHeaderRenderer", "pageHeaderViewModel"), hdr_nodes, 4)
    for _, h in hdr_nodes:
        title = title or _yt_txt(h.get("title"))
        artist = artist or _yt_clean_artist_name(_yt_txt(h.get("ownerText") or h.get("subtitle")))
        ths = _yt_extract_any_thumbs(h.get("playlistHeaderBanner") or h.get("heroImage") or h)
        if ths and not thumb:
            thumb = pick_thumbnail(ths)

    vids: List[tuple] = []
    _yt_walk(data.get("contents") or {}, ("playlistVideoRenderer",), vids, 120)
    tracks = []
    for _, v in vids:
        e = _yt_vr_to_entry(v, "song")
        if e:
            if artist and (not e.get("artists") or e["artists"][0].get("name") == "YouTube Music"):
                e["artists"] = [{"name": artist, "id": None}]
            t = normalize_track(e)
            if t:
                tracks.append(t)

    tracks = dedupe_by_id(tracks)
    if not artist and tracks:
        artist = tracks[0].get("artist") or "YouTube Music"
    if not thumb and tracks:
        thumb = tracks[0].get("thumbnail") or ""
    return {
        "id": browse_id,
        "title": title or "Album",
        "artist": artist or "YouTube Music",
        "year": "",
        "thumbnail": thumb,
        "tracks": tracks,
    }


def _fallback_album(browse_id: str) -> Dict[str, Any]:
    is_playlist_id = str(browse_id).startswith(("OLAK5uy_", "PL", "RDCLAK", "VL"))
    if is_playlist_id:
        pl_id = browse_id[2:] if str(browse_id).startswith("VL") else browse_id
        vl_id = f"VL{pl_id}"

        web_pl = _yt_post("browse", {"context": _yt_web_context("en"), "browseId": vl_id}, 10.0)
        if web_pl:
            parsed_web = _parse_web_playlist_as_album(browse_id, web_pl)
            if parsed_web.get("tracks"):
                return parsed_web

        html_pl = _yt_http_get_text(f"https://www.youtube.com/playlist?list={pl_id}&hl=en&gl=VN", 10.0)
        if html_pl:
            init_pl = _yt_extract_initial_data(html_pl)
            if init_pl:
                parsed_html = _parse_web_playlist_as_album(browse_id, init_pl)
                if parsed_html.get("tracks"):
                    return parsed_html

        try:
            pl = ytm.get_playlist(pl_id, limit=100) or {}
            tracks = dedupe_by_id([t for t in (normalize_track(x) for x in (pl.get("tracks") or [])) if t])
            if tracks:
                author = pl.get("author")
                artist_name = author.get("name", "") if isinstance(author, dict) else str(author or "")
                return {
                    "id": browse_id,
                    "title": pl.get("title") or "Album",
                    "artist": _yt_clean_artist_name(artist_name) or tracks[0].get("artist") or "YouTube Music",
                    "year": str(pl.get("year") or ""),
                    "thumbnail": pick_thumbnail(pl.get("thumbnails")) or tracks[0].get("thumbnail", ""),
                    "tracks": tracks,
                }
        except Exception:
            pass

    target_bid = f"VL{browse_id}" if str(browse_id).startswith(("OLAK5uy_", "PL", "RDCLAK")) else browse_id
    data = _ytm_post("browse", {"browseId": target_bid}, 10.0)
    if not data:
        raise ValueError("Empty album response")
    title, artist, year, thumb = "", "", "", ""
    header_nodes: List[tuple] = []
    _yt_walk(
        data,
        ("musicResponsiveHeaderRenderer", "musicDetailHeaderRenderer", "musicVisualHeaderRenderer"),
        header_nodes,
        6,
    )
    for _, h in header_nodes:
        title = title or _yt_txt(h.get("title"))
        sub = _yt_txt(h.get("subtitle"))
        for p in [x.strip() for x in sub.split("\u2022") if x.strip()]:
            if _yt_re.match(r"^(19|20)\d{2}$", p):
                year = year or p
            elif _yt_strip_accents(p) not in ("album", "single", "ep", "dia don", "playlist"):
                artist = artist or _yt_clean_artist_name(p) or p
        if not artist:
            artist = _yt_clean_artist_name(_yt_txt(h.get("straplineTextOne")))
        ths = _ytm_extract_thumbs(h)
        if ths and not thumb:
            thumb = pick_thumbnail(ths)

    found: List[tuple] = []
    _yt_walk(data, ("musicResponsiveListItemRenderer",), found, 100)
    default_thumbs = [{"url": thumb, "width": 544, "height": 544}] if thumb else None
    tracks = []
    for _, m in found:
        e = _ytm_mrlir_to_song(m, default_artist=artist or title, default_thumbs=default_thumbs)
        if e:
            t = normalize_track(e)
            if t:
                if thumb and not t.get("thumbnail"):
                    t["thumbnail"] = thumb
                tracks.append(t)
    tracks = dedupe_by_id(tracks)
    if not tracks and not title:
        raise ValueError("Unable to parse album tracks")
    return {
        "id": browse_id,
        "title": title or "Album",
        "artist": artist or "YouTube Music",
        "year": year,
        "thumbnail": thumb or (tracks[0].get("thumbnail", "") if tracks else ""),
        "tracks": tracks,
    }


@app.get("/api/debug/releases/{browse_id}")
def debug_channel_releases(browse_id: str, name: str = ""):
    ch_alb, ch_sng, av, nm, _ = _fetch_channel_official_releases(browse_id, name)
    q = name or nm
    y_alb, y_sng, _ = _ytm_fill_artist_albums(q, browse_id) if q else ([], [], [])
    return {
        "browseId": browse_id,
        "resolvedName": q,
        "ownAvatar": bool(av),
        "channelAlbums": [a["title"] for a in ch_alb[:6]],
        "channelSinglesCount": len(ch_sng),
        "ytmAlbums": [a["title"] for a in y_alb[:6]],
        "ytmSinglesCount": len(y_sng),
    }


def safe_search(query: str, filter_type: str = "songs", limit: int = 12) -> List[Dict[str, Any]]:
    try:
        return _resilient_search(query=query, filter_type=filter_type, limit=limit)
    except Exception:
        return []


def safe_future(fut, default=None, timeout: float = 8.0):
    try:
        res = fut.result(timeout=timeout)
        return res if res is not None else ([] if default is None else default)
    except Exception:
        return [] if default is None else default


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "version": "4.4.0",
        "provider": "ytmusicapi",
        "ytmusicapiVersion": getattr(ytmusicapi, "__version__", "unknown"),
        "cache": home_cache.backend_name,
        "country": DEFAULT_COUNTRY,
        "uptimeSeconds": int(time.time() - START_TIME),
    }


@app.get("/api/home")
@limiter.limit(RATE_LIMIT)
def get_home(request: Request, country: str = DEFAULT_COUNTRY):
    cache_key = country.upper()
    cached = home_cache.get(cache_key)
    if cached:
        return cached

    try:
        charts = ytm.get_charts(country=cache_key) or {}
    except Exception:
        charts = {}

    trending_raw = (
        (charts.get("songs") or {}).get("items")
        or (charts.get("videos") or {}).get("items")
        or safe_search("Top V-Pop thịnh hành Việt Nam", "songs", 15)
    )
    trending = dedupe_by_id([t for t in (normalize_track(x) for x in trending_raw) if t])[:16]

    top_artists = []
    for a in ((charts.get("artists") or {}).get("items") or [])[:12]:
        if a.get("browseId"):
            top_artists.append({
                "id": a.get("browseId"),
                "name": a.get("title", ""),
                "subscribers": a.get("subscribers", ""),
                "thumbnail": pick_thumbnail(a.get("thumbnails")),
                "type": "artist",
            })

    result = {
        "country": cache_key,
        "trending": trending,
        "popularArtists": top_artists,
        "sections": [],
    }
    home_cache.set(cache_key, result)
    return result


@app.get("/api/vietnam/discovery")
@limiter.limit(RATE_LIMIT)
def get_vietnam_discovery(request: Request):
    """Khám phá Nhạc Việt Nam chạy song song tối ưu cho Render."""
    cache_key = "discovery_v4"
    cached = vn_cache.get(cache_key)
    if cached:
        return cached

    featured_vn_names = [
        "Sơn Tùng M-TP", "RPT MCK", "HIEUTHUHAI", "SOOBIN", "Đen Vâu", "MONO",
        "Hoàng Thùy Linh", "Hòa Minzy", "Tăng Duy Tân", "Mỹ Tâm",
    ]

    def fetch_charts_vn():
        try:
            charts = ytm.get_charts(country="VN") or {}
            return (charts.get("songs") or {}).get("items") or (charts.get("videos") or {}).get("items") or []
        except Exception:
            return []

    with ThreadPoolExecutor(max_workers=4) as pool:
        f_charts = pool.submit(fetch_charts_vn)
        f_remix_1 = pool.submit(safe_search, "Nhạc trẻ Remix TikTok Việt Nam", "videos", 10)
        f_remix_2 = pool.submit(safe_search, "Vinahouse Nonstop Việt Nam DJ Remix", "videos", 8)
        f_vpop = pool.submit(safe_search, "V-Pop nhạc trẻ hay nhất", "songs", 10)
        f_rap = pool.submit(safe_search, "Rap Việt hit mới nhất", "songs", 8)
        f_albums_1 = pool.submit(safe_search, "Album V-Pop Việt Nam", "albums", 8)
        f_albums_2 = pool.submit(safe_search, "Album Rap Việt MCK Obito Wxrdie", "albums", 8)
        f_pl_1 = pool.submit(safe_search, "Top 50 V-Pop Nhạc Việt", "playlists", 6)
        f_pl_2 = pool.submit(safe_search, "Nhạc Remix Hot Vinahouse Việt Nam", "playlists", 6)
        f_pl_3 = pool.submit(safe_search, "Rap Việt Nhạc Chill Việt Nam", "playlists", 6)
        f_artists = [(name, pool.submit(safe_search, name, "artists", 2)) for name in featured_vn_names]

        trending_raw = safe_future(f_charts) or safe_search("Nhạc Việt thịnh hành", "songs", 15)
        remix_raw = safe_future(f_remix_1) + safe_future(f_remix_2)
        vpop_raw = safe_future(f_vpop) + safe_future(f_rap)
        albums_raw = safe_future(f_albums_1) + safe_future(f_albums_2)
        playlists_raw = safe_future(f_pl_1) + safe_future(f_pl_2) + safe_future(f_pl_3)

        vn_artists = []
        seen_artist_ids = set()
        for artist_name, fut in f_artists:
            found = safe_future(fut)
            if found:
                entry = found[0]
                aid = entry.get("browseId")
                if aid and aid not in seen_artist_ids:
                    seen_artist_ids.add(aid)
                    vn_artists.append({
                        "id": aid,
                        "name": entry.get("artist") or entry.get("title") or artist_name,
                        "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                        "type": "artist",
                    })

    trending_vn = dedupe_by_id([t for t in (normalize_track(x) for x in trending_raw) if t])[:14]
    remix_tracks = dedupe_by_id([t for t in (normalize_track(x) for x in remix_raw) if t])[:16]
    vietnamese_music = dedupe_by_id([t for t in (normalize_track(x) for x in vpop_raw) if t])[:16]

    vn_albums = []
    seen_album_ids = set()
    for entry in albums_raw:
        bid = entry.get("browseId")
        if bid and bid not in seen_album_ids:
            seen_album_ids.add(bid)
            artists = entry.get("artists") or []
            vn_albums.append({
                "id": bid,
                "title": entry.get("title", ""),
                "artist": ", ".join(a.get("name", "") for a in artists if a.get("name")),
                "year": entry.get("year", ""),
                "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                "type": "album",
            })

    vn_playlists = []
    seen_pl_ids = set()
    for entry in playlists_raw:
        pid = entry.get("browseId") or entry.get("playlistId")
        if pid and pid not in seen_pl_ids:
            seen_pl_ids.add(pid)
            vn_playlists.append({
                "id": pid,
                "title": entry.get("title", ""),
                "author": entry.get("author", "YouTube Music"),
                "itemCount": entry.get("itemCount", ""),
                "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                "type": "playlist",
            })

    result = {
        "trendingVietnam": trending_vn,
        "remixAndDj": remix_tracks,
        "vietnameseMusic": vietnamese_music,
        "vietnameseArtists": vn_artists[:12],
        "newAlbums": vn_albums[:12],
        "vietnamesePlaylists": vn_playlists[:12],
    }
    vn_cache.set(cache_key, result)
    return result


@app.get("/api/moods")
@limiter.limit(RATE_LIMIT)
def get_moods(request: Request):
    cached = home_cache.get("moods_categories")
    if cached:
        return cached
    try:
        raw = ytm.get_mood_categories()
        home_cache.set("moods_categories", raw)
        return raw
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Mood categories error: {e}")


@app.get("/api/moods/{params}")
@limiter.limit(RATE_LIMIT)
def get_mood_playlists(request: Request, params: str):
    cache_key = f"mood_pl:{params}"
    cached = detail_cache.get(cache_key)
    if cached:
        return cached
    try:
        items = ytm.get_mood_playlists(params) or []
        playlists = [
            {
                "id": item.get("playlistId"),
                "title": item.get("title", ""),
                "author": item.get("description", ""),
                "thumbnail": pick_thumbnail(item.get("thumbnails")),
                "type": "playlist",
            }
            for item in items
            if item.get("playlistId")
        ]
        result = {"params": params, "playlists": playlists}
        result = _finalize_artist_result(result, browse_id)
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Mood playlists error: {e}")


@app.get("/api/search")
@limiter.limit(RATE_LIMIT)
def search_music(
    request: Request,
    q: str = Query(..., min_length=1),
    filter: str = Query("songs", pattern="^(songs|videos|albums|artists|playlists|remix|podcast)$"),
    limit: int = Query(20, ge=1, le=50),
):
    if filter == "remix" and "remix" not in q.lower():
        actual_query = f"{q} remix"
    elif filter == "podcast" and "podcast" not in q.lower():
        actual_query = f"{q} podcast"
    else:
        actual_query = q
    yt_filter = "videos" if filter in ("remix", "podcast") else filter

    cache_key = f"{actual_query.lower().strip()}:{filter}:{limit}"
    cached = search_cache.get(cache_key)
    if cached:
        return cached

    try:
        raw = _resilient_search(query=actual_query, filter_type=yt_filter, limit=limit, mode="podcast" if filter == "podcast" else "music")
        items = []

        for entry in raw:
            if yt_filter in ("songs", "videos"):
                track = normalize_track(entry)
                if track:
                    items.append(track)
            elif yt_filter == "artists":
                if entry.get("browseId"):
                    items.append({
                        "id": entry.get("browseId"),
                        "name": entry.get("artist") or entry.get("title", ""),
                        "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                        "type": "artist",
                    })
            elif yt_filter == "albums":
                if entry.get("browseId"):
                    artists = entry.get("artists") or []
                    items.append({
                        "id": entry.get("browseId"),
                        "title": entry.get("title", ""),
                        "artist": ", ".join(a.get("name", "") for a in artists if a.get("name")),
                        "year": entry.get("year", ""),
                        "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                        "type": "album",
                    })
            elif yt_filter == "playlists":
                pid = entry.get("browseId") or entry.get("playlistId")
                if pid:
                    items.append({
                        "id": pid,
                        "title": entry.get("title", ""),
                        "author": entry.get("author", ""),
                        "itemCount": entry.get("itemCount", ""),
                        "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                        "type": "playlist",
                    })

        if yt_filter in ("songs", "videos"):
            items = _yt_filter_tracks(items, mode="podcast" if filter == "podcast" else "music")
        result = {"query": q, "filter": filter, "items": dedupe_by_id(items)}
        if result["items"]:
            search_cache.set(cache_key, result)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"YTMusic search error: {e}")


@app.get("/api/suggestions")
@limiter.limit(RATE_LIMIT)
def search_suggestions(request: Request, q: str = Query(..., min_length=1)):
    try:
        return {"query": q, "suggestions": ytm.get_search_suggestions(q)[:8]}
    except Exception:
        return {"query": q, "suggestions": []}


@app.get("/api/watch/{video_id}")
@limiter.limit(RATE_LIMIT)
def get_up_next(request: Request, video_id: str, limit: int = 20):
    cache_key = f"watch:{video_id}"
    cached = detail_cache.get(cache_key)
    if cached:
        return cached

    try:
        watch = ytm.get_watch_playlist(videoId=video_id, limit=limit)
        tracks = dedupe_by_id([t for t in (normalize_track(x) for x in watch.get("tracks", [])) if t])
        result = {"tracks": tracks, "lyricsBrowseId": watch.get("lyrics")}
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Watch playlist error: {e}")



artists_explore_cache = HybridCache("artists_explore", maxsize=24, ttl=3600)

ARTIST_CATALOG = {
    "usuk": [
        "The Weeknd", "Taylor Swift", "Billie Eilish", "Bruno Mars",
        "Kendrick Lamar", "Drake", "Travis Scott", "Ariana Grande",
        "Post Malone", "SZA", "Justin Bieber", "Eminem",
    ],
    "kpop": [
        "BTS", "BLACKPINK", "G-DRAGON", "IU",
        "aespa", "NewJeans", "SEVENTEEN", "BIGBANG",
        "Jung Kook", "ROSÉ", "Stray Kids", "TWICE",
    ],
    "jpop": [
        "YOASOBI", "Kenshi Yonezu", "Fujii Kaze", "Ado",
        "Official HIGE DANDism", "LiSA", "Eve", "RADWIMPS",
        "King Gnu", "Vaundy", "aimyon", "Yorushika",
    ],
    "edm": [
        "Alan Walker", "Martin Garrix", "Avicii", "Calvin Harris",
        "Marshmello", "The Chainsmokers", "Kygo", "Illenium",
        "David Guetta", "Skrillex", "Zedd", "Tiësto",
    ],
    "vn": [
        "RPT MCK", "Sơn Tùng M-TP", "HIEUTHUHAI", "SOOBIN",
        "Đen Vâu", "Obito", "Low G", "Wxrdie",
        "tlinh", "Vũ.", "MONO", "Mỹ Tâm",
    ],
}

ARTIST_CATEGORY_LABELS = {
    "usuk": "US-UK & Quốc tế",
    "kpop": "K-Pop",
    "jpop": "J-Pop & Anime",
    "edm": "EDM & DJ",
    "vn": "Việt Nam & Rap Việt",
}


def fetch_artist_list(names: List[str], tag: str) -> List[Dict[str, Any]]:
    results = []
    seen = set()
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [(name, pool.submit(safe_search, name, "artists", 2)) for name in names]
        for artist_name, fut in futures:
            try:
                found = safe_future(fut)
            except Exception:
                found = []
            if found:
                entry = found[0]
                aid = entry.get("browseId")
                if aid and aid not in seen:
                    seen.add(aid)
                    results.append({
                        "id": aid,
                        "name": entry.get("artist") or entry.get("title") or artist_name,
                        "subscribers": entry.get("subscribers") or tag,
                        "category": tag,
                        "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                        "type": "artist",
                    })
    return results


@app.get("/api/artists/explore")
@limiter.limit(RATE_LIMIT)
def explore_artists(
    request: Request,
    category: str = Query("all", pattern="^(all|usuk|kpop|jpop|edm|vn)$"),
):
    """Khám phá nghệ sĩ quốc tế & đa thể loại (US-UK, K-Pop, J-Pop, EDM, Việt Nam)."""
    cache_key = f"cat:{category}"
    cached = artists_explore_cache.get(cache_key)
    if cached:
        return cached

    if category == "all":
        # Curated international-first spotlight mix across all categories
        mixed_pairs = [
            ("The Weeknd", "US-UK"),
            ("Taylor Swift", "US-UK"),
            ("Billie Eilish", "US-UK"),
            ("Kendrick Lamar", "US-UK"),
            ("Bruno Mars", "US-UK"),
            ("Drake", "US-UK"),
            ("BTS", "K-Pop"),
            ("BLACKPINK", "K-Pop"),
            ("G-DRAGON", "K-Pop"),
            ("aespa", "K-Pop"),
            ("YOASOBI", "J-Pop"),
            ("Fujii Kaze", "J-Pop"),
            ("Alan Walker", "EDM & DJ"),
            ("Avicii", "EDM & DJ"),
            ("RPT MCK", "Việt Nam"),
            ("Sơn Tùng M-TP", "Việt Nam"),
        ]
        artists = []
        seen = set()
        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = [(n, c, pool.submit(safe_search, n, "artists", 2)) for n, c in mixed_pairs]
            for name, tag, fut in futures:
                try:
                    found = safe_future(fut)
                except Exception:
                    found = []
                if found:
                    entry = found[0]
                    aid = entry.get("browseId")
                    if aid and aid not in seen:
                        seen.add(aid)
                        artists.append({
                            "id": aid,
                            "name": entry.get("artist") or entry.get("title") or name,
                            "subscribers": entry.get("subscribers") or tag,
                            "category": tag,
                            "thumbnail": pick_thumbnail(entry.get("thumbnails")),
                            "type": "artist",
                        })
        payload = {"category": "all", "label": "Nghệ sĩ Toàn cầu", "artists": artists}
    else:
        names = ARTIST_CATALOG.get(category, ARTIST_CATALOG["usuk"])
        label = ARTIST_CATEGORY_LABELS.get(category, "Nghệ sĩ")
        artists = fetch_artist_list(names, label)
        payload = {"category": category, "label": label, "artists": artists}

    artists_explore_cache.set(cache_key, payload)
    return payload


@app.get("/api/artist/{browse_id}")
@limiter.limit(RATE_LIMIT)
def get_artist(request: Request, browse_id: str):
    cache_key = f"artist:{browse_id}"
    cached = detail_cache.get(cache_key)
    if cached:
        return cached

    try:
        data = ytm.get_artist(browse_id)
        songs = dedupe_by_id([
            t for t in (normalize_track(x) for x in (data.get("songs", {}).get("results") or [])) if t
        ])
        albums = [
            {
                "id": a.get("browseId"),
                "title": a.get("title", ""),
                "year": a.get("year", ""),
                "thumbnail": pick_thumbnail(a.get("thumbnails")),
                "type": "album",
            }
            for a in (data.get("albums", {}).get("results") or [])
            if a.get("browseId")
        ]
        singles = [
            {
                "id": s.get("browseId"),
                "title": s.get("title", ""),
                "year": s.get("year", ""),
                "thumbnail": pick_thumbnail(s.get("thumbnails")),
                "type": "album",
            }
            for s in (data.get("singles", {}).get("results") or [])
            if s.get("browseId")
        ]
        related = [
            {
                "id": r.get("browseId"),
                "name": r.get("title", ""),
                "thumbnail": pick_thumbnail(r.get("thumbnails")),
                "type": "artist",
            }
            for r in (data.get("related", {}).get("results") or [])
            if r.get("browseId")
        ]
        result = {
            "id": browse_id,
            "name": data.get("name", ""),
            "description": data.get("description") or "",
            "subscribers": "",
            "thumbnail": pick_thumbnail(data.get("thumbnails")),
            "songs": songs,
            "albums": albums,
            "singles": singles,
            "relatedArtists": related,
        }
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        try:
            fb = _finalize_artist_result(_fallback_artist(browse_id), browse_id)
            if fb.get("songs") or fb.get("name"):
                detail_cache.set(cache_key, fb)
            return fb
        except Exception as fb_err:
            raise HTTPException(status_code=500, detail=f"Artist error: {e} | fallback: {fb_err}")


@app.get("/api/album/{browse_id}")
@limiter.limit(RATE_LIMIT)
def get_album(request: Request, browse_id: str):
    cache_key = f"album:{browse_id}"
    cached = detail_cache.get(cache_key)
    if cached:
        return cached

    try:
        album = ytm.get_album(browse_id)
        artists = album.get("artists") or []
        artist_name = ", ".join(a.get("name", "") for a in artists if a.get("name"))
        cover = pick_thumbnail(album.get("thumbnails"))
        tracks = []
        for item in album.get("tracks", []):
            track = normalize_track(item)
            if track:
                if not track["thumbnail"]:
                    track["thumbnail"] = cover
                if not track["album"]:
                    track["album"] = album.get("title", "")
                tracks.append(track)

        result = {
            "id": browse_id,
            "title": album.get("title", ""),
            "artist": artist_name,
            "year": album.get("year", ""),
            "description": album.get("description") or "",
            "thumbnail": cover,
            "tracks": dedupe_by_id(tracks),
        }
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        try:
            fb = _fallback_album(browse_id)
            if fb.get("tracks"):
                detail_cache.set(cache_key, fb)
            return fb
        except Exception as fb_err:
            raise HTTPException(status_code=500, detail=f"Album error: {e} | fallback: {fb_err}")


@app.get("/api/playlist/{playlist_id}")
@limiter.limit(RATE_LIMIT)
def get_playlist(request: Request, playlist_id: str):
    clean_id = playlist_id[2:] if playlist_id.startswith("VL") else playlist_id
    cache_key = f"playlist:{clean_id}"
    cached = detail_cache.get(cache_key)
    if cached:
        return cached

    try:
        pl = ytm.get_playlist(clean_id, limit=100)
        tracks = dedupe_by_id([t for t in (normalize_track(x) for x in pl.get("tracks", [])) if t])
        result = {
            "id": clean_id,
            "title": pl.get("title", ""),
            "author": (pl.get("author") or {}).get("name", "YouTube Music")
            if isinstance(pl.get("author"), dict)
            else str(pl.get("author") or ""),
            "description": pl.get("description") or "",
            "thumbnail": pick_thumbnail(pl.get("thumbnails")),
            "tracks": tracks,
        }
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Playlist error: {e}")



NOISE_BRACKET_RE = re.compile(
    r"[\(\[\{][^)\]\}]*(official|mv|m/v|video|audio|lyric|lyrics|visualizer|prod\.|feat\.|ft\.|remix|live|acoustic|speed\s*up|slowed|reverb|karaoke|beat|instrumental|ver\.|version|hd|4k|full|tik\s*tok|vinahouse|nonstop)[^)\]\}]*[\)\]\}]",
    re.IGNORECASE,
)
TRAILING_NOISE_RE = re.compile(
    r"\s*(?:\||//|•|–|—|-)\s*(official.*|mv.*|m/v.*|lyric.*|audio.*|visualizer.*|prod\..*|remix.*|tik\s*tok.*|vinahouse.*|live.*)$",
    re.IGNORECASE,
)
FEAT_INLINE_RE = re.compile(r"\s+(?:feat\.?|ft\.?|featuring)\s+.*$", re.IGNORECASE)
ARTIST_NOISE_RE = re.compile(r"\s*(?:-\s*topic|official|vevo|music|channel)$", re.IGNORECASE)


def strip_accents(text: str) -> str:
    if not text:
        return ""
    text = text.replace("đ", "d").replace("Đ", "D")
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()


def tokenize_clean(text: str) -> set:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", strip_accents(text))
    return {w for w in cleaned.split() if len(w) > 1}


def clean_artist_name(artist: str) -> str:
    if not artist:
        return ""
    a = ARTIST_NOISE_RE.sub("", artist.strip())
    # Take primary artist before separators like ',', '&', ' x ', 'ft.'
    a = re.split(r"\s*(?:,|&|\bx\b|feat\.?|ft\.?|/)\s*", a, maxsplit=1, flags=re.IGNORECASE)[0]
    return re.sub(r"\s+", " ", a).strip()


def clean_title_variants(raw_title: str, raw_artist: str) -> List[tuple]:
    """Return ordered list of (title, artist) candidates from cleanest to raw."""
    title = (raw_title or "").strip()
    artist = clean_artist_name(raw_artist or "")

    t = NOISE_BRACKET_RE.sub("", title)
    t = TRAILING_NOISE_RE.sub("", t)
    t = FEAT_INLINE_RE.sub("", t)
    # Remove remaining empty brackets or quotes
    t = re.sub(r"[\(\[\{]\s*[\)\]\}]", "", t)
    t = re.sub(r"\s+", " ", t).strip(" -|•\"'")

    variants = []
    if t:
        variants.append((t, artist))

    # Handle YouTube video titles formatted as "Artist - Song Title" or "Song Title - Artist"
    if " - " in t:
        left, right = [p.strip() for p in t.split(" - ", 1)]
        if left and right:
            left_norm = strip_accents(left)
            right_norm = strip_accents(right)
            artist_norm = strip_accents(artist)
            if artist_norm and artist_norm in left_norm:
                variants.insert(0, (right, artist))
            elif artist_norm and artist_norm in right_norm:
                variants.insert(0, (left, artist))
            else:
                variants.append((right, left))
                variants.append((left, right))

    # Also remove any remaining parentheses content (e.g. "(with X)" or "(2025)")
    t_no_paren = re.sub(r"[\(\[][^)\]]*[\)\]]", "", t).strip(" -|•")
    if t_no_paren and t_no_paren != t:
        variants.append((t_no_paren, artist))

    if title and (title, raw_artist.strip()) not in variants:
        variants.append((title, artist))

    # Deduplicate preserving order
    seen = set()
    unique = []
    for cand in variants:
        key = (cand[0].lower(), cand[1].lower())
        if cand[0] and key not in seen:
            seen.add(key)
            unique.append(cand)
    return unique


def score_lrclib_match(match: Dict[str, Any], target_title: str, target_artist: str, duration: Optional[int]) -> float:
    m_title = match.get("trackName") or match.get("name") or ""
    m_artist = match.get("artistName") or ""

    t_tokens = tokenize_clean(target_title)
    mt_tokens = tokenize_clean(m_title)
    if not t_tokens or not mt_tokens:
        return 0.0

    title_overlap = len(t_tokens & mt_tokens) / max(len(t_tokens), len(mt_tokens))
    # Require strong title similarity so unrelated songs are never shown
    if title_overlap < 0.45 and strip_accents(target_title) not in strip_accents(m_title) and strip_accents(m_title) not in strip_accents(target_title):
        return 0.0

    score = title_overlap * 60.0

    if target_artist:
        a_tokens = tokenize_clean(target_artist)
        ma_tokens = tokenize_clean(m_artist)
        if a_tokens and ma_tokens:
            artist_overlap = len(a_tokens & ma_tokens) / max(len(a_tokens), len(ma_tokens))
            score += artist_overlap * 25.0
        elif strip_accents(target_artist) in strip_accents(m_artist):
            score += 20.0

    if duration and duration > 0 and match.get("duration"):
        diff = abs(float(match["duration"]) - float(duration))
        if diff <= 5:
            score += 12.0
        elif diff <= 15:
            score += 6.0
        elif diff > 90:
            score -= 10.0

    if match.get("syncedLyrics"):
        score += 10.0
    elif match.get("plainLyrics"):
        score += 3.0
    else:
        return 0.0

    return score


def format_ms_to_lrc(ms_val: Any) -> str:
    try:
        total_ms = max(0, int(ms_val))
    except Exception:
        return "[00:00.00]"
    mins = total_ms // 60000
    secs = (total_ms % 60000) // 1000
    cs = (total_ms % 1000) // 10
    return f"[{mins:02d}:{secs:02d}.{cs:02d}]"


def fetch_ytm_lyrics_for_video(video_id: str) -> Optional[Dict[str, Any]]:
    if not video_id:
        return None
    try:
        watch = ytm.get_watch_playlist(videoId=video_id, limit=1)
        browse_id = watch.get("lyrics")
        if not browse_id:
            return None

        # Try timestamped lyrics first (supported in newer ytmusicapi)
        try:
            yt_timed = ytm.get_lyrics(browse_id, timestamps=True)
        except TypeError:
            yt_timed = ytm.get_lyrics(browse_id)

        if not yt_timed or not yt_timed.get("lyrics"):
            return None

        raw_lyrics = yt_timed.get("lyrics")
        source = yt_timed.get("source") or "YouTube Music"

        if isinstance(raw_lyrics, list):
            lrc_lines = []
            plain_lines = []
            for entry in raw_lyrics:
                if isinstance(entry, dict):
                    text = (entry.get("text") or "").strip()
                    start_ms = entry.get("start_time")
                else:
                    text = str(getattr(entry, "text", "") or "").strip()
                    start_ms = getattr(entry, "start_time", None)
                if text:
                    plain_lines.append(text)
                    if start_ms is not None:
                        lrc_lines.append(f"{format_ms_to_lrc(start_ms)} {text}")
            if lrc_lines:
                return {
                    "found": True,
                    "syncedLyrics": "\n".join(lrc_lines),
                    "plainLyrics": "\n".join(plain_lines),
                    "source": f"{source} (Synced)",
                }
            if plain_lines:
                return {
                    "found": True,
                    "syncedLyrics": None,
                    "plainLyrics": "\n".join(plain_lines),
                    "source": source,
                }
        elif isinstance(raw_lyrics, str) and raw_lyrics.strip():
            return {
                "found": True,
                "syncedLyrics": None,
                "plainLyrics": raw_lyrics.strip(),
                "source": source,
            }
    except Exception:
        return None
    return None


@app.get("/api/track/{video_id}")
@limiter.limit(RATE_LIMIT)
def get_track_metadata(request: Request, video_id: str):
    """Resolve metadata for a shared YouTube videoId (?v=...)."""
    cache_key = f"track:{video_id}"
    cached = detail_cache.get(cache_key)
    if cached:
        return cached

    track = None
    try:
        watch = ytm.get_watch_playlist(videoId=video_id, limit=5)
        tracks_raw = watch.get("tracks") or []
        for item in tracks_raw:
            if item.get("videoId") == video_id:
                track = normalize_track(item)
                break
        if not track and tracks_raw:
            track = normalize_track(tracks_raw[0])
    except Exception:
        track = None

    if not track:
        try:
            song = ytm.get_song(video_id) or {}
            vd = song.get("videoDetails") or {}
            if vd.get("videoId"):
                thumbs = (vd.get("thumbnail") or {}).get("thumbnails") or []
                track = {
                    "id": video_id,
                    "videoId": video_id,
                    "title": vd.get("title") or "Unknown Title",
                    "artist": vd.get("author") or "Unknown Artist",
                    "artistId": None,
                    "album": "",
                    "albumId": None,
                    "duration": "",
                    "durationSeconds": int(vd.get("lengthSeconds") or 0),
                    "thumbnail": pick_thumbnail(thumbs, video_id=video_id),
                    "isExplicit": False,
                    "source": "youtube",
                }
        except Exception:
            track = None

    if not track:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài hát.")

    detail_cache.set(cache_key, track)
    return track


@app.get("/api/lyrics")
@limiter.limit(RATE_LIMIT)
async def get_lyrics(
    request: Request,
    title: str = Query(..., min_length=1),
    artist: str = Query(""),
    video_id: Optional[str] = Query(None),
    duration: Optional[int] = Query(None),
):
    cache_key = f"v2:{video_id or ''}:{title.lower().strip()}:{artist.lower().strip()}"
    cached = lyrics_cache.get(cache_key)
    if cached:
        return cached

    variants = clean_title_variants(title, artist)
    primary_title, primary_artist = variants[0] if variants else (title, artist)

    # Stage 1 & 2: LRCLIB Exact + Multi-Variant Smart Search
    try:
        async with httpx.AsyncClient(
            timeout=6.0,
            headers={"User-Agent": "AuroraMusic/4.1 (https://github.com/ivak91/aurora-music)"},
        ) as client:
            # 1a. Exact /api/get with cleaned title & artist (with & without duration)
            for cand_title, cand_artist in variants[:2]:
                params = {"track_name": cand_title}
                if cand_artist:
                    params["artist_name"] = cand_artist
                if duration and duration > 0:
                    params["duration"] = duration
                resp = await client.get("https://lrclib.net/api/get", params=params)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("syncedLyrics") or data.get("plainLyrics"):
                        result = {
                            "found": True,
                            "syncedLyrics": data.get("syncedLyrics"),
                            "plainLyrics": data.get("plainLyrics"),
                            "source": "LRCLIB",
                        }
                        lyrics_cache.set(cache_key, result)
                        return result

            # 1b. Smart /api/search across cleaned variants + scoring
            best_match = None
            best_score = 0.0
            search_queries = []
            for cand_title, cand_artist in variants[:3]:
                if cand_artist:
                    search_queries.append((f"{cand_title} {cand_artist}", cand_title, cand_artist))
                search_queries.append((cand_title, cand_title, cand_artist))

            seen_q = set()
            for q_str, c_title, c_artist in search_queries:
                q_norm = q_str.strip().lower()
                if not q_norm or q_norm in seen_q:
                    continue
                seen_q.add(q_norm)
                s_resp = await client.get("https://lrclib.net/api/search", params={"q": q_str})
                if s_resp.status_code == 200:
                    matches = s_resp.json() or []
                    for m in matches[:12]:
                        sc = score_lrclib_match(m, c_title, c_artist, duration)
                        if sc > best_score:
                            best_score = sc
                            best_match = m
                # Stop early if we already found a high-confidence synced match
                if best_match and best_match.get("syncedLyrics") and best_score >= 70.0:
                    break

            if best_match and best_score >= 38.0:
                result = {
                    "found": True,
                    "syncedLyrics": best_match.get("syncedLyrics"),
                    "plainLyrics": best_match.get("plainLyrics"),
                    "source": "LRCLIB",
                }
                lyrics_cache.set(cache_key, result)
                return result
    except Exception:
        pass

    # Stage 3: YouTube Music Native Lyrics (direct video_id first, then official audio song match)
    if video_id:
        yt_res = fetch_ytm_lyrics_for_video(video_id)
        if yt_res:
            lyrics_cache.set(cache_key, yt_res)
            return yt_res

    # If the track was a Music Video / Remix without direct YTM lyrics, look up the official song audio
    try:
        alt_query = f"{primary_title} {primary_artist}".strip()
        alt_songs = safe_search(alt_query, "songs", 3)
        for song in alt_songs:
            alt_vid = song.get("videoId")
            if alt_vid and alt_vid != video_id:
                s_title = song.get("title", "")
                if tokenize_clean(primary_title) & tokenize_clean(s_title):
                    yt_alt = fetch_ytm_lyrics_for_video(alt_vid)
                    if yt_alt:
                        lyrics_cache.set(cache_key, yt_alt)
                        return yt_alt
    except Exception:
        pass

    # Stage 4: Public lyrics.ovh fallback (plain lyrics)
    if primary_artist and primary_title:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                ovh_url = f"https://api.lyrics.ovh/v1/{quote(primary_artist)}/{quote(primary_title)}"
                ovh_resp = await client.get(ovh_url)
                if ovh_resp.status_code == 200:
                    ovh_data = ovh_resp.json()
                    txt = (ovh_data.get("lyrics") or "").strip()
                    if txt and len(txt) > 30:
                        result = {
                            "found": True,
                            "syncedLyrics": None,
                            "plainLyrics": txt,
                            "source": "Lyrics.ovh",
                        }
                        lyrics_cache.set(cache_key, result)
                        return result
        except Exception:
            pass

    return {"found": False, "syncedLyrics": None, "plainLyrics": None, "source": None}
