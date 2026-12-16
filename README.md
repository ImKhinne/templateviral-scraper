# templateviral-scraper

Scraper Node.js (ESM, tanpa dependency eksternal) untuk katalog publik
[templateviral.web.id](https://templateviral.web.id/id): katalog template,
skema timeline/slot foto (Alight Motion & CapCut), dan pemanggil endpoint
konverter link (CapCut / Alight Motion / TikTok / YouTube).

## Kebutuhan

- Node.js 18+ (memakai `fetch` bawaan; diuji di Node 26)
- Tidak ada `npm install`

## Penggunaan CLI

```bash
# 1. Ambil seluruh katalog -> catalog.json, cetak daftar ke stdout
node scrape-templateviral.js --list

# 2. Ambil katalog + timeline/slot semua template -> catalog.json + templates/<id>.json
node scrape-templateviral.js --all

# 3. Ambil satu template (metadata + timeline/slot) -> templates/<id>.json + ringkasan
node scrape-templateviral.js --slug 68
node scrape-templateviral.js --slug 61

# 4. Panggil endpoint konverter link
#    - CapCut / Alight Motion -> POST /api/imports
#    - TikTok / YouTube       -> POST /api/resolve-link
node scrape-templateviral.js --import-link "https://www.capcut.com/template-detail/..."
node scrape-templateviral.js --import-link "https://vt.tiktok.com/..."
node scrape-templateviral.js --import-link "https://youtu.be/..."
```

## Output

| File | Isi |
| --- | --- |
| `catalog.json` | Katalog bersih: `counts` API, `total`, `items[]` (id, title, app, tier, ratio, width, height, duration_s, slots, preview_v, package_id/projects) |
| `templates/<id>.json` | Detail satu template: `meta`, `slots[]` (key, file/am_key, ukuran, `start_us`, `start_s`, materials), `texts[]`, dan `timeline` |

### Bentuk `timeline`

- **Alight Motion** (`engine: "alight-motion"`): `timeline.engine = "am"`,
  `timeline.scene` (canvas, fps, frames, audio tracks + keyframe volume,
  `tracks` ↔ `tracks.bin.gz`, `liveText`), `timeline.layers[]` (ringkas per
  layer: id, label, kind, start/stop frame, z, opacity, jumlah efek/clip),
  `timeline.amPack` (version, wire, size, count).
- **CapCut** (`engine: "capcut"`): `timeline.engine = "capcut"`,
  `timeline.draft` (`canvas_config`, `fps`, `duration`, `config`, `keyframes`,
  `tracks[]` dengan segmen `target_timerange`/`source_timerange`/`material_id`/
  `common_keyframes`/`extra_material_refs`, dan `materials` non-kosong),
  `timeline.effects[]`, `timeline.mediaIds`, `timeline.mediaBytes`,
  `timeline.proxyMedia`.

### Pembersihan data

Field internal/bloat tidak disimpan: shader map & effect image map AM, layer
tree mentah AM (diganti ringkasan layer), `keyframe_graph_list` CapCut,
`function_assistant_info`, `mutable_config`, `preview_id`. Tidak ada field
auth/tracker yang tersimpan. File media (`.mp4/.mp3/.jpg/.png/.webp/.zip`)
tidak pernah diunduh dan di-ignore oleh `.gitignore`.

## Endpoint sumber

| Method | Path | Fungsi |
| --- | --- | --- |
| GET | `/api/templates?limit=60&offset=N[&q=&app=&slots=&ratio=]` | Katalog terpaginasi (server membatasi `limit` maks 60) |
| GET | `/api/t/:id` | Metadata template + related |
| GET | `/api/t/:id/job` | Timeline/slot/audio/efek mentah |
| GET | `/api/t/:id/preview` | Preview MP4 (opsional `?codec=av1&v=`) |
| GET | `/api/t/:id/cover` | Cover |
| POST | `/api/resolve-link` | Konversi link TikTok/YouTube -> `{post, presets, external_links, scanned}` |
| POST | `/api/imports` | Impor link CapCut/Alight Motion -> job antrean |
| GET | `/api/resolve-queue?key=` | Status antrean resolve |
| GET | `/api/me` | Status akun (`user`, `isAdmin`, `canUsePro`) |

## Catatan

- Jumlah katalog bersifat dinamis. Saat scrape terakhir API melaporkan
  `counts.all = 196` (177 Alight Motion, 19 CapCut), seluruhnya `tier: free`,
  59 item memiliki `package_id`/`projects`.
- Endpoint katalog, job, `resolve-link`, dan `imports` dapat dipanggil tanpa
  login. `POST /api/imports` membuat job antrean nyata di server — gunakan
  link valid saat menguji, karena import dapat masuk antrean/review.
- Scraper ini hanya untuk riset/arsip data publik. Hormati Terms of Service
  dan hak cipta pemilik template.
