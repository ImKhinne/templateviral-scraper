#!/usr/bin/env node
// Clean scraper for templateviral.web.id
// Endpoints (unauthenticated):
//   GET  /api/templates?limit=60&offset=N     catalog (196 items, server caps limit at 60)
//   GET  /api/t/:id                            template metadata
//   GET  /api/t/:id/job                        timeline: AM scene/layers/audio/slots or CapCut draft/slots
//   POST /api/resolve-link {url,key}           TikTok/YouTube -> presets
//   POST /api/imports {url,source_post?}       CapCut/Alight Motion link -> template import

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://templateviral.web.id';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
  'user-agent': UA,
  referer: `${ORIGIN}/id`,
  accept: 'application/json',
  origin: ORIGIN,
};

const ROOT = dirname(fileURLToPath(import.meta.url));
const CATALOG_FILE = join(ROOT, 'catalog.json');
const TEMPLATES_DIR = join(ROOT, 'templates');

const round3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const usToS = (us) => round3(Number(us || 0) / 1e6);

async function request(url, { method = 'GET', body, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: { ...HEADERS, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30000),
      });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
      if (!res.ok) {
        const msg = (data && data.error) || `HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        err.data = data;
        if (res.status >= 400 && res.status < 500) throw err; // do not retry client errors
        throw err;
      }
      return data;
    } catch (err) {
      lastErr = err;
      if (err.status >= 400 && err.status < 500) throw err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const getJson = (path) => request(`${ORIGIN}${path}`);
const postJson = (path, body) => request(`${ORIGIN}${path}`, { method: 'POST', body });

function cleanCatalogItem(t) {
  const out = {
    id: String(t.id),
    title: t.title ?? '',
    app: t.app ?? '',
    tier: t.tier ?? 'free',
    ratio: t.ratio ?? '',
    width: t.width ?? null,
    height: t.height ?? null,
    duration_s: t.duration_s ?? null,
    slots: t.slots ?? null,
    ai: !!t.ai,
    preview: !!t.preview,
  };
  if (t.preview_v) out.preview_v = t.preview_v;
  if (t.package_id) out.package_id = String(t.package_id);
  if (Array.isArray(t.projects) && t.projects.length) {
    out.projects = t.projects.map((p) => ({
      id: String(p.id),
      title: p.title ?? '',
      ratio: p.ratio ?? '',
    }));
  }
  return out;
}

async function fetchCatalog() {
  const items = [];
  let offset = 0;
  let counts = null;
  for (let page = 0; page < 50; page++) {
    const data = await getJson(`/api/templates?limit=60&offset=${offset}`);
    counts = data.counts || counts;
    items.push(...(data.items || []));
    if (!data.next) break;
    offset = Number(data.next);
  }
  const seen = new Set();
  const unique = items.filter((t) => (seen.has(String(t.id)) ? false : seen.add(String(t.id))));
  return { counts, items: unique.map(cleanCatalogItem) };
}

function compactAmLayer(l) {
  return {
    id: l.id,
    label: l.label ?? '',
    kind: l.kind ?? '',
    start_frame: l.start ?? null,
    stop_frame: l.stop ?? null,
    z: l.z ?? null,
    opacity: l.opacity ?? null,
    effects: Array.isArray(l.effects) ? l.effects.length : 0,
    clips: Array.isArray(l.clips) ? l.clips.length : 0,
  };
}

function cleanSlot(s) {
  return {
    key: s.key,
    am_key: s.am_key ?? undefined,
    file: s.file ?? undefined,
    type: s.type ?? '',
    width: s.width ?? null,
    height: s.height ?? null,
    start_us: s.start_us ?? null,
    start_s: usToS(s.start_us),
    own: s.own ?? null,
    default: s.default ?? null,
    materials: s.materials ?? [],
    images: s.images ?? [],
  };
}

function cleanText(t) {
  return {
    key: t.key,
    id: t.id ?? undefined,
    text: t.text ?? '',
    start_us: t.start_us ?? null,
    start_s: usToS(t.start_us),
    align: t.align ?? undefined,
    font_key: t.font_key ?? undefined,
    font_name: t.font_name ?? undefined,
    has_stroke: !!t.has_stroke,
    bitmap: !!t.bitmap,
    files: t.files ?? [],
  };
}

function cleanAmJob(job, meta) {
  const scene = job.scene || {};
  const fps = scene.fps || meta.fps || 30;
  const layers = Array.isArray(scene.root?.layers) ? scene.root.layers.map(compactAmLayer) : [];
  return {
    engine: 'alight-motion',
    timeline: {
      engine: 'am',
      scene: {
        version: scene.version ?? null,
        videoSourceVersion: scene.videoSourceVersion ?? null,
        videoAudioTimelineVersion: scene.videoAudioTimelineVersion ?? null,
        width: scene.width ?? meta.width,
        height: scene.height ?? meta.height,
        fps,
        frames: scene.frames ?? null,
        bg: scene.bg ?? null,
        tracks: scene.tracks ?? null,
        tracksBytes: scene.tracksBytes ?? null,
        liveText: scene.liveText ?? null,
        missingVideoSlots: scene.missingVideoSlots ?? {},
        shader_count: scene.shaders ? Object.keys(scene.shaders).length : 0,
        effectImage_count: scene.effectImages ? Object.keys(scene.effectImages).length : 0,
        audio: scene.audio || [],
      },
      layers,
      layer_total: layers.length,
      amPack: job.amPack || null,
    },
  };
}

function compactSegment(seg) {
  return {
    id: seg.id,
    material_id: seg.material_id,
    target_timerange: seg.target_timerange,
    source_timerange: seg.source_timerange,
    speed: seg.speed ?? null,
    volume: seg.volume ?? null,
    visible: seg.visible ?? null,
    is_placeholder: seg.is_placeholder ?? null,
    reverse: seg.reverse ?? null,
    common_keyframes: seg.common_keyframes ?? [],
    extra_material_refs: seg.extra_material_refs ?? [],
  };
}

function compactDraft(draft) {
  const tracks = (draft.tracks || []).map((t) => ({
    id: t.id,
    type: t.type,
    name: t.name ?? '',
    attribute: t.attribute ?? 0,
    flag: t.flag ?? 0,
    segments: (t.segments || []).map(compactSegment),
  }));
  const materials = {};
  for (const [k, v] of Object.entries(draft.materials || {})) {
    if (Array.isArray(v) && v.length) materials[k] = v;
  }
  return {
    canvas_config: draft.canvas_config || null,
    fps: draft.fps ?? null,
    duration: draft.duration ?? null,
    config: draft.config || null,
    keyframes: draft.keyframes || null,
    tracks,
    materials,
  };
}

function cleanCapcutJob(job, meta) {
  const draft = job.draft || {};
  return {
    engine: 'capcut',
    timeline: {
      engine: 'capcut',
      draft: compactDraft(draft),
      effects: (job.effects || []).map((e) => ({
        name: String(e.path || '').split('/').pop(),
        files: Array.isArray(e.files) ? e.files.length : 0,
      })),
      mediaIds: job.mediaIds || [],
      mediaBytes: job.mediaBytes || {},
      proxyMedia: job.proxyMedia || [],
    },
  };
}

function cleanJob(id, job, info = {}) {
  const meta = {
    title: job.meta?.title || info.title || '',
    width: job.meta?.width ?? info.width ?? null,
    height: job.meta?.height ?? info.height ?? null,
    fps: job.meta?.fps ?? null,
    duration_s: job.meta?.duration_s ?? info.duration_s ?? null,
    ratio: info.ratio ?? null,
    app: info.app ?? null,
  };
  const isAm = job.engine === 'am' || !!job.scene;
  const engineBlock = isAm ? cleanAmJob(job, meta) : cleanCapcutJob(job, meta);
  return {
    slug: String(id),
    id: String(id),
    title: meta.title,
    app: meta.app || engineBlock.engine,
    tier: job.tier ?? info.tier ?? 'free',
    status: job.status ?? null,
    previewVersion: job.previewVersion ?? null,
    assetVersion: job.assetVersion ?? null,
    meta,
    slots: (job.slots || []).map(cleanSlot),
    texts: (job.texts || []).map(cleanText),
    ...engineBlock,
  };
}

function classifyLink(raw) {
  const txt = String(raw || '').trim();
  if (/^\d{15,25}$/.test(txt)) {
    return { kind: 'template', app: 'capcut', url: `https://www.capcut.com/template-detail/${txt}` };
  }
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(txt) ? txt : `https://${txt}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname || '/';
  if (/(^|\.)capcut\.(com|net)$/.test(host)) {
    const m = /(?:template-detail|templates?)\/(?:[^/]*\/)?(\d{15,25})/.exec(path);
    const id =
      m?.[1] ||
      [u.searchParams.get('templateId'), u.searchParams.get('template_id'), u.searchParams.get('create_id')].find(
        (v) => /^\d{15,25}$/.test(v || '')
      );
    if (!id) return null;
    return { kind: 'template', app: 'capcut', url: `https://www.capcut.com/template-detail/${id}` };
  }
  if (host === 'alight.link' || host === 'alight.page.link') {
    return path.length >= 3 ? { kind: 'template', app: 'alight-motion', url: `https://${host}${path}` } : null;
  }
  if (/\/share\/u\/[A-Za-z0-9_-]+\/p\/[A-Za-z0-9_-]+/.test(path)) {
    return { kind: 'template', app: 'alight-motion', url: `https://${host}${path}` };
  }
  if (
    ['vt.tiktok.com', 'vm.tiktok.com', 'vt.tt.site', 'vm.tt.site'].includes(host) ||
    (['tiktok.com', 'tt.site'].includes(host) && /^\/t\/[A-Za-z0-9_-]+/i.test(path)) ||
    (host === 'tt.site' && /^\/[A-Za-z0-9_-]{4,}/i.test(path))
  ) {
    return { kind: 'social', platform: 'tiktok', url: u.href };
  }
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const m = /\/(?:@([^/]+)\/)?(?:video|photo|v)\/(\d{15,25})/i.exec(path);
    if (m) {
      const url = m[1]
        ? `https://www.tiktok.com/@${m[1].replace(/^@/, '')}/video/${m[2]}`
        : `https://www.tiktok.com/video/${m[2]}`;
      return { kind: 'social', platform: 'tiktok', url };
    }
  }
  if (host === 'youtu.be') {
    const m = /^\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(path);
    if (m) return { kind: 'social', platform: 'youtube', url: `https://www.youtube.com/watch?v=${m[1]}` };
  }
  if (['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
    const v = u.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) {
      return { kind: 'social', platform: 'youtube', url: `https://www.youtube.com/watch?v=${v}` };
    }
    const m = /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(path);
    if (m) return { kind: 'social', platform: 'youtube', url: `https://www.youtube.com/watch?v=${m[1]}` };
  }
  return null;
}

async function saveJson(file, data, pretty = true) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, (pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data)) + '\n');
}

async function runList({ saveCatalog = true } = {}) {
  const { counts, items } = await fetchCatalog();
  if (saveCatalog) {
    await saveJson(CATALOG_FILE, {
      scraped_at: new Date().toISOString(),
      source: `${ORIGIN}/id`,
      counts,
      total: items.length,
      items,
    });
  }
  console.log(`Catalog: ${items.length} templates (API counts.all=${counts?.all ?? '?'})`);
  for (const t of items) {
    console.log(
      [t.id.padStart(4), t.app.padEnd(14), `${t.slots ?? '?'} slots`.padEnd(9), `${t.duration_s ?? '?'}s`.padEnd(9), t.ratio.padEnd(5), t.title].join('  ')
    );
  }
  return { counts, items };
}

async function pool(items, limit, worker) {
  let i = 0;
  const results = new Array(items.length);
  async function run() {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function runAll() {
  const { counts, items } = await runList({ saveCatalog: true });
  await mkdir(TEMPLATES_DIR, { recursive: true });
  let ok = 0;
  const failed = [];
  await pool(items, 5, async (t) => {
    try {
      const job = await getJson(`/api/t/${encodeURIComponent(t.id)}/job`);
      const clean = cleanJob(t.id, job, t);
      await saveJson(join(TEMPLATES_DIR, `${t.id}.json`), clean, false);
      ok++;
      if (ok % 20 === 0 || ok === items.length) console.log(`  saved ${ok}/${items.length} templates...`);
    } catch (err) {
      failed.push({ id: t.id, error: err.message });
    }
  });
  console.log(`Done: ${ok}/${items.length} templates saved to templates/ (counts.all=${counts?.all ?? '?'})`);
  if (failed.length) {
    console.log(`Failed (${failed.length}):`);
    for (const f of failed) console.log(`  - ${f.id}: ${f.error}`);
  }
  return { ok, failed, total: items.length };
}

async function runSlug(id) {
  if (!id) throw new Error('Usage: node scrape-templateviral.js --slug <id>');
  const info = await getJson(`/api/t/${encodeURIComponent(id)}`);
  const job = await getJson(`/api/t/${encodeURIComponent(id)}/job`);
  const clean = cleanJob(id, job, info);
  await saveJson(join(TEMPLATES_DIR, `${id}.json`), clean, false);
  console.log(`Template ${clean.id}: ${clean.title}`);
  console.log(`  app=${clean.app} tier=${clean.tier} engine=${clean.engine}`);
  console.log(`  canvas=${clean.meta.width}x${clean.meta.height} ratio=${clean.meta.ratio ?? '?'} fps=${clean.meta.fps} duration=${clean.meta.duration_s}s`);
  console.log(`  slots=${clean.slots.length} texts=${clean.texts.length}`);
  const tl = clean.timeline;
  if (tl.engine === 'am') {
    console.log(`  AM layers=${tl.layer_total} audio_tracks=${tl.scene.audio.length} frames=${tl.scene.frames} shaders=${tl.scene.shader_count}`);
    console.log(`  amPack=${JSON.stringify(tl.amPack)}`);
    console.log('  slot timing:');
    for (const s of clean.slots) {
      console.log(`    - ${s.key} (${s.type}, ${s.width}x${s.height}) start=${s.start_s}s`);
    }
  } else {
    const d = tl.draft;
    console.log(`  CapCut draft tracks=${d.tracks.length} materials_groups=${Object.keys(d.materials).length} fps=${d.fps} duration=${d.duration}`);
    console.log(`  effects=${tl.effects.length}`);
    for (const s of clean.slots) {
      console.log(`    - ${s.key ?? s.file} (${s.type}, ${s.width}x${s.height}) start=${s.start_s}s`);
    }
  }
  console.log(`  saved templates/${id}.json`);
  return clean;
}

async function runImportLink(url) {
  if (!url) throw new Error('Usage: node scrape-templateviral.js --import-link <url>');
  const parsed = classifyLink(url);
  if (!parsed) {
    throw new Error('Unsupported link. Provide a CapCut, Alight Motion, TikTok, or YouTube link.');
  }
  console.log(`Link classified: ${parsed.kind}${parsed.platform ? '/' + parsed.platform : ''}${parsed.app ? ' (' + parsed.app + ')' : ''}`);
  console.log(`Normalized URL : ${parsed.url}`);
  if (parsed.kind === 'social') {
    const key = globalThis.crypto?.randomUUID
      ? globalThis.crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const res = await postJson('/api/resolve-link', { url: parsed.url, key });
    console.log('POST /api/resolve-link ->');
    console.log(JSON.stringify(res, null, 2));
    return res;
  }
  const res = await postJson('/api/imports', { url: parsed.url });
  console.log('POST /api/imports ->');
  console.log(JSON.stringify(res, null, 2));
  return res;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = args[0];
  if (!flag || flag === '--help' || flag === '-h') {
    console.log(`Usage: node scrape-templateviral.js <command>

Commands:
  --list                 Fetch catalog -> catalog.json and print list
  --all                  Fetch catalog + every template timeline -> catalog.json, templates/<id>.json
  --slug <id>            Fetch one template detail + timeline -> templates/<id>.json
  --import-link <url>    Call link converter (CapCut/Alight -> /api/imports, TikTok/YouTube -> /api/resolve-link)`);
    return;
  }
  if (flag === '--list') return void (await runList());
  if (flag === '--all') return void (await runAll());
  if (flag === '--slug') return void (await runSlug(args[1]));
  if (flag === '--import-link') return void (await runImportLink(args[1]));
  throw new Error(`Unknown command: ${flag}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
