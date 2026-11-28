import json
import os
import time
from typing import Any, Dict, List, Optional

import httpx
import ytmusicapi
from cachetools import TTLCache
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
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
    version="4.0.0",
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


home_cache = HybridCache("home", maxsize=32, ttl=1800)        # 30 min
vn_cache = HybridCache("vn", maxsize=16, ttl=1800)            # 30 min
search_cache = HybridCache("search", maxsize=300, ttl=600)    # 10 min
detail_cache = HybridCache("detail", maxsize=300, ttl=3600)   # 1 hour
lyrics_cache = HybridCache("lyrics", maxsize=500, ttl=86400)  # 24 hours


def pick_thumbnail(thumbnails: Optional[List[Dict[str, Any]]]) -> str:
    if not thumbnails:
        return ""
    best = thumbnails[-1]
    url = best.get("url", "")
    if "lh3.googleusercontent.com" in url and "=w" in url:
        base = url.split("=")[0]
        return f"{base}=w544-h544-l90-rj"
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
        "thumbnail": pick_thumbnail(item.get("thumbnails")),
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


def safe_search(query: str, filter_type: str = "songs", limit: int = 12) -> List[Dict[str, Any]]:
    try:
        return ytm.search(query=query, filter=filter_type, limit=limit) or []
    except Exception:
        return []


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "version": "4.0.0",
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
        charts = ytm.get_charts(country=cache_key)
    except Exception:
        charts = {}

    trending_raw = (
        charts.get("songs", {}).get("items")
        or charts.get("videos", {}).get("items")
        or safe_search("Top V-Pop thịnh hành Việt Nam", "songs", 15)
    )
    trending = dedupe_by_id([t for t in (normalize_track(x) for x in trending_raw) if t])[:16]

    top_artists = []
    for a in (charts.get("artists", {}).get("items") or [])[:12]:
        if a.get("browseId"):
            top_artists.append({
                "id": a.get("browseId"),
                "name": a.get("title", ""),
                "subscribers": a.get("subscribers", ""),
                "thumbnail": pick_thumbnail(a.get("thumbnails")),
                "type": "artist",
            })

    sections = []
    try:
        shelves = ytm.get_home(limit=5)
        for shelf in shelves:
            items = []
            for content in shelf.get("contents", []):
                if content.get("videoId"):
                    track = normalize_track(content)
                    if track:
                        items.append({"type": "track", **track})
                elif content.get("playlistId"):
                    items.append({
                        "type": "playlist",
                        "id": content.get("playlistId"),
                        "title": content.get("title", ""),
                        "subtitle": content.get("description", ""),
                        "thumbnail": pick_thumbnail(content.get("thumbnails")),
                    })
                elif content.get("browseId"):
                    items.append({
                        "type": "album",
                        "id": content.get("browseId"),
                        "title": content.get("title", ""),
                        "thumbnail": pick_thumbnail(content.get("thumbnails")),
                    })
            if items:
                sections.append({"title": shelf.get("title", "Khám phá"), "items": items[:12]})
    except Exception:
        pass

    result = {
        "country": cache_key,
        "trending": trending,
        "popularArtists": top_artists,
        "sections": sections,
    }
    home_cache.set(cache_key, result)
    return result


@app.get("/api/vietnam/discovery")
@limiter.limit(RATE_LIMIT)
def get_vietnam_discovery(request: Request):
    """Khám phá Nhạc Việt Nam: Trending, Remix & DJ, Nhạc Việt, Nghệ sĩ, Album, Playlist."""
    cache_key = "discovery_v4"
    cached = vn_cache.get(cache_key)
    if cached:
        return cached

    try:
        charts = ytm.get_charts(country="VN")
        trending_raw = charts.get("songs", {}).get("items") or charts.get("videos", {}).get("items") or []
    except Exception:
        trending_raw = []
    if not trending_raw:
        trending_raw = safe_search("Nhạc Việt thịnh hành 2026", "songs", 15)
    trending_vn = dedupe_by_id([t for t in (normalize_track(x) for x in trending_raw) if t])[:14]

    remix_raw = (
        safe_search("Nhạc trẻ Remix TikTok Việt Nam", "videos", 10)
        + safe_search("Vinahouse Nonstop Việt Nam DJ Remix", "videos", 8)
    )
    remix_tracks = dedupe_by_id([t for t in (normalize_track(x) for x in remix_raw) if t])[:16]

    vpop_raw = (
        safe_search("V-Pop nhạc trẻ hay nhất", "songs", 10)
        + safe_search("Rap Việt hit mới nhất", "songs", 8)
    )
    vietnamese_music = dedupe_by_id([t for t in (normalize_track(x) for x in vpop_raw) if t])[:16]

    featured_vn_names = [
        "Sơn Tùng M-TP", "RPT MCK", "HIEUTHUHAI", "SOOBIN", "Đen Vâu", "MONO",
        "Hoàng Thùy Linh", "Hòa Minzy", "Tăng Duy Tân", "Mỹ Tâm", "Hà Anh Tuấn",
    ]
    vn_artists = []
    seen_artist_ids = set()
    for artist_name in featured_vn_names:
        found = safe_search(artist_name, "artists", 2)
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

    albums_raw = (
        safe_search("Album V-Pop Việt Nam", "albums", 8)
        + safe_search("Album Rap Việt MCK Obito Wxrdie", "albums", 8)
    )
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

    playlists_raw = (
        safe_search("Top 50 V-Pop Nhạc Việt", "playlists", 6)
        + safe_search("Nhạc Remix Hot Vinahouse Việt Nam", "playlists", 6)
        + safe_search("Rap Việt Nhạc Chill Việt Nam", "playlists", 6)
    )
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
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Mood playlists error: {e}")


@app.get("/api/search")
@limiter.limit(RATE_LIMIT)
def search_music(
    request: Request,
    q: str = Query(..., min_length=1),
    filter: str = Query("songs", pattern="^(songs|videos|albums|artists|playlists|remix)$"),
    limit: int = Query(20, ge=1, le=50),
):
    actual_query = f"{q} remix" if filter == "remix" and "remix" not in q.lower() else q
    yt_filter = "videos" if filter == "remix" else filter

    cache_key = f"{actual_query.lower().strip()}:{yt_filter}:{limit}"
    cached = search_cache.get(cache_key)
    if cached:
        return cached

    try:
        raw = ytm.search(query=actual_query, filter=yt_filter, limit=limit) or []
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

        result = {"query": q, "filter": filter, "items": dedupe_by_id(items)}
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
            "subscribers": data.get("subscribers") or "",
            "thumbnail": pick_thumbnail(data.get("thumbnails")),
            "songs": songs,
            "albums": albums,
            "singles": singles,
            "relatedArtists": related,
        }
        detail_cache.set(cache_key, result)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Artist error: {e}")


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
        raise HTTPException(status_code=500, detail=f"Album error: {e}")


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


@app.get("/api/lyrics")
@limiter.limit(RATE_LIMIT)
async def get_lyrics(
    request: Request,
    title: str = Query(..., min_length=1),
    artist: str = Query(""),
    video_id: Optional[str] = Query(None),
    duration: Optional[int] = Query(None),
):
    cache_key = f"{video_id or ''}:{title.lower()}:{artist.lower()}"
    cached = lyrics_cache.get(cache_key)
    if cached:
        return cached

    try:
        params = {"track_name": title}
        if artist:
            params["artist_name"] = artist
        if duration and duration > 0:
            params["duration"] = duration

        async with httpx.AsyncClient(timeout=6.0) as client:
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

            search_resp = await client.get(
                "https://lrclib.net/api/search",
                params={"q": f"{title} {artist}".strip()},
            )
            if search_resp.status_code == 200:
                matches = search_resp.json()
                if matches:
                    best = next((m for m in matches if m.get("syncedLyrics")), matches[0])
                    if best.get("syncedLyrics") or best.get("plainLyrics"):
                        result = {
                            "found": True,
                            "syncedLyrics": best.get("syncedLyrics"),
                            "plainLyrics": best.get("plainLyrics"),
                            "source": "LRCLIB",
                        }
                        lyrics_cache.set(cache_key, result)
                        return result
    except Exception:
        pass

    if video_id:
        try:
            watch = ytm.get_watch_playlist(videoId=video_id, limit=1)
            browse_id = watch.get("lyrics")
            if browse_id:
                yt_lyrics = ytm.get_lyrics(browse_id)
                if yt_lyrics and yt_lyrics.get("lyrics"):
                    result = {
                        "found": True,
                        "syncedLyrics": None,
                        "plainLyrics": yt_lyrics.get("lyrics"),
                        "source": yt_lyrics.get("source") or "YouTube Music",
                    }
                    lyrics_cache.set(cache_key, result)
                    return result
        except Exception:
            pass

    return {"found": False, "syncedLyrics": None, "plainLyrics": None, "source": None}
