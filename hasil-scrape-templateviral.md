# Laporan Teknis Scrape `templateviral.web.id`

Tanggal scrape: 2026-12-16
Target: `https://templateviral.web.id/id`
Hasil: **196 template** diekstrak penuh (katalog + skema timeline/slot) ke `catalog.json` dan `templates/*.json`.
Catatan jumlah: brief menyebut "Semua 193"; API live saat scraping melaporkan `counts.all = 196`. Scraper mengambil seluruh katalog yang tersedia saat runtime (tidak di-hardcode 193).

---

## 1. Tech Stack & Arsitektur

**Frontend**
- SPA **React + Vite** (`react-vendor-*.js`, `ui-vendor-*.js`, `index-*.js`), bukan Next.js.
- Aset disajikan dengan prefix rilis ber-hash:
  `/releases/2303f2da52b5233e65f3a972db914ce0cfee0b18/dist/assets/...`
- Halaman awal (`/id`, `/id/t/:id`) berupa HTML statis dengan konten SSR-friendly:
  daftar tautan template, JSON-LD (`Organization`, `WebSite`, `WebApplication`),
  dan data hidrasi `window.__TV_INITIAL__` (metadata template + `related`), lalu SPA melakukan hydrate.
- i18n dua bahasa (en/id) dibundel di `index-*.js`.
- Import map browser: `"mediabunny": "/releases/<hash>/lib/mediabunny.mjs"`.
- Player terpisah: `/releases/<hash>/app/player.js` (dimuat lazy oleh SPA saat route player aktif), beserta modul pendukung `compat.js`, `photo-decode.js`, `editor-controls.js`, `mp4-export.js`, `capcut/engine.js`, `am/engine.js`.

**Backend API (same-origin `/api/*`)**
- REST JSON. Autentikasi bergaya better-auth: `POST /api/auth/sign-in/social` (Google), `POST /api/auth/sign-out`, `GET /api/me`.
- Endpoint utama terverifikasi: lihat tabel bagian 2.
- Parameter query yang dikirim frontend ke katalog: `q`, `offset`, `limit` (maks 60 di server), `seed`, `before`, `app`, `slots`, `ratio`, `hide`.

---

## 2. Katalog & Search API

**Endpoint:** `GET /api/templates`

Query yang didukung (dari bundle frontend): `q` (pencarian judul/lagu/teks), `offset`, `limit` (default 24, server cap 60), `app` (`alight-motion` | `capcut`), `slots`, `ratio`, `seed`, `before`, `hide` (dipisah koma).

**Paginasi:** respons berisi `items`, `next` (offset berikutnya, string), dan `counts` (`{all, ai, mine}`).
Contoh: `GET /api/templates?limit=500` tetap mengembalikan 60 item, `next: "60"`.

**Item katalog (bersih):**
```json
{
  "id": "68",
  "title": "Datang Lagi Lagi",
  "app": "alight-motion",
  "tier": "free",
  "ratio": "1:1",
  "width": 1080,
  "height": 1080,
  "duration_s": 18.6,
  "slots": 6,
  "ai": false,
  "preview": true,
  "preview_v": "sfkj-tptqho-dqpa"
}
```
Item dengan `package_id` menyertakan `projects[]` (varian rasio/proyek dari paket yang sama); 59 dari 196 item memiliki `package_id`.

**Detail / timeline endpoint:**
- `GET /api/t/:id` -> metadata (`id`, `title`, `app`, `ratio`, `width`, `height`, `duration_s`, `slots`, `songs`, `related`, dll.).
- `GET /api/t/:id/job` -> **sumber sebenarnya** skema timeline/slot/audio/efek. Dua varian engine:

### 2a. Engine Alight Motion (`engine: "am"`, 177 template)
Top-level `job`: `engine`, `scene`, `slots`, `texts`, `meta`, `tier`, `status`, `assetVersion`, `previewVersion`, `amPack`.

```json
{
  "engine": "am",
  "meta": { "title": "Datang Lagi Lagi", "width": 1080, "height": 1080, "fps": 60, "duration_s": 18.6 },
  "scene": {
    "version": 2, "width": 1080, "height": 1080, "fps": 60, "frames": 1116,
    "bg": [0, 0, 0, 1],
    "tracks": "tracks.bin.gz", "tracksBytes": 673149,
    "shaders": { "com.alightcreative.effects.tile__g0": "shaders/...frag", "...": "..." },
    "effectImages": {},
    "audio": [
      {
        "file": "media/audio.mp4", "start": 0, "dur": 18.576, "src": 0, "volume": 1,
        "keyframes": { "KFTypeVolume": [[0, 1], [5.883, 0.998], [6.6, 0.8]] }
      }
    ],
    "liveText": "assets/text-data.bin",
    "missingVideoSlots": {},
    "root": { "width": 1080, "height": 1080, "bg": [0,0,0,1], "layers": ["... 60 layer ..."] }
  },
  "slots": [
    {
      "key": "data/templates/68/media/slot-1.jpg",
      "am_key": "media/slot-1.jpg",
      "type": "photo", "width": 1080, "height": 1080,
      "start_us": 2300000, "own": true, "default": false,
      "materials": [], "images": []
    }
  ],
  "texts": [
    {
      "key": "9971397253829:assets/text-mask-0.amtext", "id": "9971397253829",
      "text": "Adakah", "start_us": 200000, "align": "center",
      "font_key": "d73bb981036d7ed0", "font_name": "Modak",
      "has_stroke": false, "bitmap": false, "files": ["assets/text-mask-0.amtext"]
    }
  ],
  "amPack": { "version": "3685c6c022ca5006", "wire": 834262, "size": 5319629, "count": 31 }
}
```
Timeline AM disimpan sebagai `scene.root.layers[]` (tree layer dengan `start`/`stop` dalam frame, transform, efek, clip) + `scene.audio[]` (source audio, offset, durasi, keyframe volume). `tracks.bin.gz` dan am-pack adalah biner terpisah yang diambil player via `/api/t/:id/...` (lihat bagian 5).

### 2b. Engine CapCut (`draft`, 19 template)
Top-level `job`: `draft`, `slots`, `texts`, `meta`, `tier`, `status`, `assetVersion`, `previewVersion`, `mediaIds`, `proxyMedia`, `effects`, `mediaBytes`, `effectsVersion`, `effectsBytes`.

`draft` adalah draft JSON CapCut (tracks, materials, keyframes, canvas_config, config). Slot merujuk material via UUID:
```json
{
  "slots": [
    {
      "key": "data/groups/cafe-cakes-and-drinks/007.jpg",
      "file": "data/groups/cafe-cakes-and-drinks/007.jpg",
      "materials": ["JR3SY0K9-02Z3-YJP0-TXTA-XRGMYNFO69OF"],
      "width": 1080, "height": 1920, "type": "photo",
      "start_us": 0, "own": true, "default": true, "images": []
    }
  ],
  "draft": {
    "canvas_config": { "height": 1920, "ratio": "original", "width": 1080 },
    "fps": 30, "duration": 25467000,
    "tracks": [
      {
        "type": "video",
        "segments": [
          {
            "material_id": "WKPR7YM0-E5DX-P5VF-LU2B-W4O7C2SVFYJT",
            "target_timerange": { "start": 0, "duration": 3000000 },
            "source_timerange": { "start": 0, "duration": 3000000 },
            "speed": 1, "volume": 1, "visible": true,
            "common_keyframes": [],
            "extra_material_refs": ["..."]
          }
        ]
      }
    ],
    "materials": { "videos": ["..."], "video_effects": ["..."], "audios": ["..."], "texts": ["..."], "...": [] },
    "keyframes": { "adjusts": [], "videos": [], "effects": [], "texts": [] }
  },
  "effects": [ { "path": "/data/.../Chroma_V1370", "files": ["..."] } ]
}
```
`target_timerange`/`source_timerange` dalam mikrodetik; `materials[].placeholder_infos`/`materials[].videos` mengikat slot foto ke segmen timeline; `material_animations`, `transitions`, `video_effects`, `keyframes` membawa animasi/transisi CapCut.

---

## 3. Link-to-Template Importer API ("Bikin template dari link")

Dua jalur berdasarkan klasifikasi URL di frontend (ternormalisasi):

1. **CapCut / Alight Motion (langsung):** `POST /api/imports` body `{ "url": "<url>" }`.
   - CapCut: `capcut.com|capcut.net` -> dinormalisasi ke `https://www.capcut.com/template-detail/<id 15–25 digit>`; input angka murni 15–25 digit juga diterima.
   - Alight Motion: `alight.link`, `alight.page.link`, atau host dengan path `/share/u/<x>/p/<y>` -> `kind: template`, `app: alight-motion`.
   - Respons: `{ id, status: "queued", title, templates[], missing_fonts[], position, app }` atau `status: "exists"` dengan `templates[]`.
2. **TikTok / YouTube (sosial):** `POST /api/resolve-link` body `{ "url": "...", "key": "<uuid-hex>" }`.
   - Normalisasi: `vt.tiktok.com`/`vm.tiktok.com`/`tt.site`, `tiktok.com/@user/video/<id>` -> canonical `tiktok.com/.../video/<id>`; `youtu.be/<id>`, `youtube.com/watch?v=`, `/shorts/`, `/embed/`, `/live/` -> `https://www.youtube.com/watch?v=<id>`.
   - Respons teramati: `{ post: { platform, id, url, author, title, cover }, presets: [], external_links: [], scanned: { caption, comments, replies, bio, chained_youtube } }`.
   - Preset yang ditemukan (`presets[]`) lalu diantrekan lewat `POST /api/imports` dengan `{ url, source_post }`; progres dipolling via `GET /api/resolve-queue?key=<key>` -> `{ position, state }`.
   - Error validasi: `400 {"error":"Paste a TikTok, YouTube, CapCut, or Alight Motion link."}` (imports) / `{"error":"Paste a valid TikTok or YouTube video link."}` (resolve-link). Keduanya terbuka tanpa wajib login (diuji dari CLI).

Konversi link menghasilkan job yang mengekstrak draft CapCut / scene AM menjadi profil template (`slots[]`, `texts[]`, timeline, efek, font). Kasus tertentu masuk status `awaiting_review` (moderasi) dan font yang hilang dilaporkan di `missing_fonts`.

---

## 4. Pipeline Render MP4 & Pembatasan Akun

**Rendering sepenuhnya di browser (client-side), bukan backend FFmpeg/Remotion.**
- Player `app/player.js` memuat engine wasm:
  - CapCut: `capcut/engine.js` (CapCut engine wasm memiliki canvas `#video-editor-canvas`).
  - Alight Motion: `am/engine.js` + `am/assets.js` (`parseAmPack` atas `/api/t/:id/am-pack`, shader/efek via `/api/t/:id/effect/...`, font via `/api/t/:id/font/...`, media via `/api/t/:id/media/...`).
- Foto user di-decode lokal (`photo-decode.js`) lalu dipetakan ke slot (`slots[].key` / `am_key`) dan dirender oleh engine di canvas; teks/overlay dari `texts[]`/`liveText`.
- Audio: WebAudio; preview memakai gain node, export memakai `OfflineAudioContext` + `capcut/audio.js` (`mixDraftAudio`).
- Ekspor MP4: `app/mp4-export.js`, `MAX_EXPORT_FPS = 60`, nama file `templateviral_exported.mp4`, codec kandidat `avc`/`hevc`/`vp9`; encoding via **WebCodecs** + muxing **mediabunny** (`/lib/mediabunny.mjs`). Resolusi keluaran dipilih di sheet export (default mobile 720p, desktop 1080p); mode mobile memaksa canvas preview 720px.
- Server hanya menyimpan aset (pack/tracks/media/effects/fonts), menyajikan preview MP4 (`/api/t/:id/preview`, opsional AV1) dan cover, serta menerima telemetri ekspor `POST /api/t/:id/exports`.

**Pembatasan akun / `G Masuk`:**
- `GET /api/me` (tanpa sesi): `{"user":null,"isAdmin":false,"canUsePro":false}`.
- Gate ekspor di `player.js`: hanya jika `job.tier === "pro"` dan `!userAccess.canUsePro`, muncul toast:
  `"This is a Pro template. ... Sign in with Google with a Pro account to export."`
  (atau minta upgrade jika sudah login). Ini satu-satunya gate ekspor yang ditemukan.
- **Tidak ada kode watermark** di player maupun `mp4-export.js` (0 kemunculan `watermark`).
- Semua 196 template katalog saat ini `tier: "free"`, sehingga ekspor MP4 tidak memerlukan login. Google Auth (`/api/auth/sign-in/social`) diperlukan untuk fitur akun: template Pro, admin mode (`?edit=1`), dan "Template saya" (`/api/groups`, `/api/imports` milik user).
- Tidak ada pembatasan FPS selain `MAX_EXPORT_FPS = 60`; tidak ditemukan limit jumlah ekspor di klien (hanya pelaporan `exports`).

---

## 5. Statistik Hasil Scrape (196 template)

**Umum**
| Metrik | Nilai |
| --- | --- |
| Total template | 196 |
| Alight Motion | 177 (90.3%) |
| CapCut | 19 (9.7%) |
| Tier | free 196 |
| Total slot foto | 1.127 |
| Item ber-`package_id` | 59 |
| AM dengan `amPack` | 177 |

**Distribusi rasio aspek**
| Rasio | Jumlah |
| --- | --- |
| 9:16 | 127 |
| 1:1 | 45 |
| 4:5 | 14 |
| 4:3 | 2 |
| 16:9 | 2 |
| 3:4 | 2 |
| 1920:3413 | 2 |
| 1957:3480 | 1 |
| 440:783 | 1 |

**Distribusi jumlah slot foto**
| Slot | Jumlah template |
| --- | --- |
| 1 | 1 |
| 2 | 3 |
| 3 | 99 |
| 4 | 32 |
| 5 | 8 |
| 6 | 7 |
| 7 | 9 |
| 8 | 3 |
| 9 | 6 |
| 10 | 1 |
| 11 | 1 |
| 12 | 5 |
| 13 | 2 |
| 14 | 1 |
| 15 | 3 |
| 16 | 4 |
| 17 | 3 |
| 18 | 3 |
| 23 | 1 |
| 27 | 2 |
| 28 | 1 |
| 32 | 1 |

Statistik slot: min 1, maks 32, rata-rata 5,75, median 3 (p25=3, p75=6).

**Distribusi durasi video**
| Rentang | Jumlah |
| --- | --- |
| < 10 s | 1 |
| 10–15 s | 32 |
| 15–20 s | 47 |
| 20–25 s | 40 |
| 25–30 s | 41 |
| 30–40 s | 23 |
| ≥ 40 s | 12 |

Statistik durasi: min 9,033 s, maks 65,75 s, rata-rata 23,65 s, median 21,234 s (p25=16,417 s, p75=27,85 s).

**Kompleksitas timeline**
- Alight Motion: layer per template min 4, maks 160, rata-rata 47,4, median 37. Jumlah teks: min 0, maks 80, rata-rata 3,8.
- CapCut: track per draft min 2, maks 41, rata-rata 17,7, median 16.

**Contoh struktur JSON hasil bersih** (dari `templates/68.json`):
```json
{
  "slug": "68", "title": "Datang Lagi Lagi", "app": "alight-motion",
  "tier": "free", "status": "published",
  "meta": { "title": "Datang Lagi Lagi", "width": 1080, "height": 1080, "fps": 60, "duration_s": 18.6, "ratio": "1:1", "app": "alight-motion" },
  "slots": [
    { "key": "data/templates/68/media/slot-1.jpg", "am_key": "media/slot-1.jpg", "type": "photo",
      "width": 1080, "height": 1080, "start_us": 2300000, "start_s": 2.3,
      "own": true, "default": false, "materials": [], "images": [] }
  ],
  "texts": [
    { "key": "9971397253829:assets/text-mask-0.amtext", "id": "9971397253829", "text": "Adakah",
      "start_us": 200000, "start_s": 0.2, "align": "center", "font_key": "d73bb981036d7ed0",
      "font_name": "Modak", "has_stroke": false, "bitmap": false, "files": ["assets/text-mask-0.amtext"] }
  ],
  "engine": "alight-motion",
  "timeline": {
    "engine": "am",
    "scene": { "width": 1080, "height": 1080, "fps": 60, "frames": 1116, "tracks": "tracks.bin.gz",
               "tracksBytes": 673149, "shader_count": 29, "audio": [ { "file": "media/audio.mp4",
               "start": 0, "dur": 18.576, "keyframes": { "KFTypeVolume": [[0,1],[5.883,0.998],[6.6,0.8]] } } ] },
    "layers": [ { "id": "9971397254067", "label": "biarin ", "kind": "shape", "start_frame": 0, "stop_frame": 537, "z": 0, "opacity": 1, "effects": 0, "clips": 0 } ],
    "layer_total": 60,
    "amPack": { "version": "3685c6c022ca5006", "wire": 834262, "size": 5319629, "count": 31 }
  }
}
```

---

## 6. Pembersihan Data & Batasan

- Field internal/bloat dihapus saat menyimpan `templates/*.json`: map shader & effect image AM (diganti `shader_count`/`effectImage_count`), tree `scene.root` mentah diganti ringkasan `timeline.layers[]`, `keyframe_graph_list`/`function_assistant_info`/`mutable_config` CapCut, `preview_id`.
- Katalog: field inti dipertahankan; `projects` hanya id/title/ratio; tidak ada field auth/tracker.
- File media berat tidak diunduh dan di-ignore `.gitignore` (`*.mp4`, `*.mp3`, `*.png`, `*.jpg`, `*.webp`, `*.zip`, `tmp/`, `node_modules/`).
- Total berkas hasil: `catalog.json` (~80 KB) + 196 berkas `templates/*.json` (~16.5 MB, mayoritas CapCut karena material/segment keyframes).

## 7. Verifikasi

- `node --check scrape-templateviral.js` -> OK.
- `node scrape-templateviral.js --list` -> 196 template, `catalog.json` tertulis.
- `node scrape-templateviral.js --all` -> `196/196 templates saved`.
- `node scrape-templateviral.js --slug 68` & `--slug 61` -> ringkasan AM (60 layer, 6 slot, 6 teks) & CapCut (20 track, 3 slot) berhasil.
- `node scrape-templateviral.js --import-link "https://youtu.be/aaaaaaaaaaa"` -> `POST /api/resolve-link` mengembalikan `{post, presets: [], ...}`.
- `node scrape-templateviral.js --import-link "https://www.capcut.com/template-detail/00000000000000000000"` -> `POST /api/imports` mengembalikan `{status:"queued", app:"capcut", position:1}` (uji format endpoint; job antrean akan gagal/expire karena ID palsu).
