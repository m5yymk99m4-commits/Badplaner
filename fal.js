// FLUX (Black Forest Labs) über fal.ai – alternative Bild-KI mit einstellbarem Sicherheitsfilter
// Mit Vorlagen: blackforestlabs/flux-3/edit-image (bis zu 10 Bilder), ohne: blackforestlabs/flux-3/text-to-image
'use strict';
const { AiError } = require('./ai');

const BASE = () => (process.env.FAL_BASE_URL || 'https://fal.run').replace(/\/$/, '');

// refs: Buffer[] (JPEG/PNG), quality: 'medium' | 'high', safety: 0 (streng) … 4 (locker)
// opts.kontext: FLUX Kontext Max (fal-ai/flux-pro/kontext/max/multi) – offizielle Filterstufe 1 (streng) … 6 (locker), max. 4 Vorlagen
async function falImage(cfg, prompt, refs, quality, safety = 2, aspect = '2:3', opts = {}) {
  if (!cfg.falKey) throw new AiError(400, 'Für FLUX fehlt noch der fal.ai-Schlüssel. Ein Admin kann ihn unter „KI“ eintragen.');
  const edit = refs.length > 0;
  const kontext = !!opts.kontext && edit;
  const body = kontext ? {
    prompt: prompt.slice(0, 6000),
    image_urls: refs.slice(0, 4).map(b => 'data:image/jpeg;base64,' + b.toString('base64')),
    aspect_ratio: aspect,
    safety_tolerance: String(Math.min(Math.max(Math.round(safety), 1), 6)),
    output_format: 'jpeg',
    num_images: 1,
    sync_mode: true,
  } : {
    prompt: prompt.slice(0, 9000),
    aspect_ratio: aspect, // Posts 2:3 (wie bei OpenAI, beim Teilen mittig auf 4:5), Storys 9:16
    resolution: quality === 'high' ? '2k' : '1k',
    safety_tolerance: Math.min(Math.max(Math.round(safety), 0), 4),
    output_format: 'jpeg',
    sync_mode: true,
  };
  if (edit && !kontext) body.image_urls = refs.slice(0, 10).map(b => 'data:image/jpeg;base64,' + b.toString('base64'));
  const url = kontext ? BASE() + '/fal-ai/flux-pro/kontext/max/multi' : BASE() + '/blackforestlabs/flux-3/' + (edit ? 'edit-image' : 'text-to-image');
  let r, data;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Key ' + cfg.falKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(400000) });
    data = await r.json().catch(() => ({}));
  } catch { throw new AiError(504, 'FLUX hat nicht rechtzeitig geantwortet.'); }
  if (!r.ok) {
    const msg = typeof data?.detail === 'string' ? data.detail : Array.isArray(data?.detail) ? data.detail.map(d => d.msg || JSON.stringify(d)).join('; ') : data?.error || data?.message || '';
    const orig = msg ? ` (fal.ai: ${String(msg).slice(0, 300)})` : ` (Fehlercode ${r.status})`;
    if (r.status === 401 || r.status === 403) throw new AiError(502, 'Der fal.ai-Schlüssel ist ungültig. Bitte unter „KI“ prüfen.' + orig);
    if (r.status === 402 || /balance|credit|billing|payment|exhausted/i.test(msg)) throw new AiError(402, 'Das Guthaben bei fal.ai reicht nicht. Bitte unter fal.ai → Billing aufladen.' + orig);
    if (/nsfw|safety|content.?policy|moderat|flagged|content.?checker|inappropriate/i.test(msg)) throw new AiError(422, 'FLUX hat dieses Bild aus Sicherheitsgründen abgelehnt.' + orig);
    if (r.status === 429) throw new AiError(503, 'FLUX ist gerade ausgelastet.' + orig);
    throw new AiError(502, 'FLUX hat einen Fehler gemeldet.' + orig);
  }
  if (Array.isArray(data?.has_nsfw_concepts) && data.has_nsfw_concepts.some(Boolean)) throw new AiError(422, 'FLUX hat dieses Bild aus Sicherheitsgründen abgelehnt.');
  const img = data?.images?.[0];
  const src = img?.url || '';
  if (!src) throw new AiError(502, 'FLUX hat kein Bild geliefert.');
  if (src.startsWith('data:')) return Buffer.from(src.slice(src.indexOf(',') + 1), 'base64');
  try { const d = await fetch(src, { signal: AbortSignal.timeout(60000) }); if (!d.ok) throw new Error(); return Buffer.from(await d.arrayBuffer()); }
  catch { throw new AiError(502, 'Das Bild von FLUX konnte nicht geladen werden.'); }
}

// ---------- Allgemein: fal-Modell über die Warteschlange aufrufen (für lange Aufgaben wie Videos) ----------
const QBASE = () => (process.env.FAL_QUEUE_URL || 'https://queue.fal.run').replace(/\/$/, '');
function falError(r, data, was) {
  const msg = typeof data?.detail === 'string' ? data.detail : Array.isArray(data?.detail) ? data.detail.map(d => d.msg || JSON.stringify(d)).join('; ') : data?.error || data?.message || '';
  const orig = msg ? ` (fal.ai: ${String(msg).slice(0, 300)})` : ` (Fehlercode ${r.status})`;
  if (r.status === 401 || r.status === 403) return new AiError(502, 'Der fal.ai-Schlüssel ist ungültig. Bitte unter „KI“ prüfen.' + orig);
  if (r.status === 402 || /balance|credit|billing|payment|exhausted/i.test(msg)) return new AiError(402, 'Das Guthaben bei fal.ai reicht nicht. Bitte unter fal.ai → Billing aufladen.' + orig);
  if (/nsfw|safety|content.?policy|moderat|flagged|content.?checker|inappropriate/i.test(msg)) return new AiError(422, `${was} wurde vom Sicherheitsfilter abgelehnt.` + orig);
  return new AiError(502, `${was}: fal.ai hat einen Fehler gemeldet.` + orig);
}
async function falQueue(cfg, endpoint, input, was, maxMs = 20 * 60000) {
  if (!cfg.falKey) throw new AiError(400, 'Dafür fehlt noch der fal.ai-Schlüssel. Ein Admin kann ihn unter „KI“ eintragen.');
  const headers = { 'content-type': 'application/json', authorization: 'Key ' + cfg.falKey };
  let r = await fetch(`${QBASE()}/${endpoint}`, { method: 'POST', headers, body: JSON.stringify(input), signal: AbortSignal.timeout(120000) }).catch(() => null);
  if (!r) throw new AiError(504, `${was}: fal.ai nicht erreichbar.`);
  let data = await r.json().catch(() => ({}));
  if (!r.ok) throw falError(r, data, was);
  const statusUrl = data.status_url || `${QBASE()}/${endpoint}/requests/${data.request_id}/status`;
  const responseUrl = data.response_url || `${QBASE()}/${endpoint}/requests/${data.request_id}`;
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > maxMs) throw new AiError(504, `${was} hat zu lange gedauert.`);
    await new Promise(res => setTimeout(res, 4000));
    const st = await fetch(statusUrl, { headers, signal: AbortSignal.timeout(30000) }).then(x => x.json()).catch(() => null);
    if (!st) continue;
    if (st.status === 'COMPLETED') break;
    if ((st.status === 'FAILED' || st.status === 'ERROR' || st.error) && /nsfw|safety|content.?policy|moderat|flagged|content.?checker|inappropriate/i.test(String(st.error || ''))) throw new AiError(422, `${was} wurde vom Sicherheitsfilter abgelehnt. (${String(st.error).slice(0, 300)})`);
    if (st.status === 'FAILED' || st.status === 'ERROR' || st.error) throw new AiError(502, `${was} ist bei fal.ai fehlgeschlagen.${st.error ? ' (' + String(st.error).slice(0, 300) + ')' : ''}`);
  }
  r = await fetch(responseUrl, { headers, signal: AbortSignal.timeout(60000) });
  data = await r.json().catch(() => ({}));
  if (!r.ok) throw falError(r, data, was);
  return data;
}
async function download(url, was) {
  if (url.startsWith('data:')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  const d = await fetch(url, { signal: AbortSignal.timeout(180000) }).catch(() => null);
  if (!d || !d.ok) throw new AiError(502, `${was} konnte nicht geladen werden.`);
  return Buffer.from(await d.arrayBuffer());
}

// ---------- Stimme (MiniMax über fal.ai) ----------
// Eigene Stimme aus einer Beschreibung erstellen → { voiceId, preview: Buffer (mp3) }
async function falVoiceDesign(cfg, prompt, previewText) {
  const d = await falQueue(cfg, 'fal-ai/minimax/voice-design', { prompt: prompt.slice(0, 2000), preview_text: previewText.slice(0, 500) }, 'Die Stimme', 5 * 60000);
  if (!d.custom_voice_id) throw new AiError(502, 'fal.ai hat keine Stimme geliefert.');
  return { voiceId: d.custom_voice_id, preview: d.audio?.url ? await download(d.audio.url, 'Die Stimmprobe') : null };
}
// Text mit ihrer Stimme sprechen → { url (fal-Adresse, für das Video), buf (mp3), sekunden }
async function falSpeech(cfg, voiceId, text) {
  const d = await falQueue(cfg, 'fal-ai/minimax/speech-02-hd', { text: text.slice(0, 2000), voice_setting: { voice_id: voiceId, speed: 1 }, language_boost: 'German', output_format: 'url' }, 'Die Sprachausgabe', 5 * 60000);
  const url = d.audio?.url;
  if (!url) throw new AiError(502, 'fal.ai hat keine Sprachausgabe geliefert.');
  return { url, buf: await download(url, 'Die Sprachausgabe'), sekunden: (d.duration_ms || 0) / 1000 };
}
// Stimme aus einer Probe neu anlegen (falls die alte Stimm-ID nicht mehr gilt)
async function falVoiceClone(cfg, sampleMp3) {
  const d = await falQueue(cfg, 'fal-ai/minimax/voice-clone', { audio_url: 'data:audio/mpeg;base64,' + sampleMp3.toString('base64'), noise_reduction: false }, 'Die Stimme', 5 * 60000);
  if (!d.custom_voice_id) throw new AiError(502, 'fal.ai hat die Stimme nicht neu anlegen können.');
  return d.custom_voice_id;
}

// ---------- Sprechendes Video (Kling AI Avatar v2 Pro über fal.ai) ----------
async function falTalkingVideo(cfg, imageJpg, audioUrl, prompt) {
  const d = await falQueue(cfg, 'fal-ai/kling-video/ai-avatar/v2/pro', { image_url: 'data:image/jpeg;base64,' + imageJpg.toString('base64'), audio_url: audioUrl, prompt: (prompt || '.').slice(0, 2000) }, 'Das Video', 25 * 60000);
  const url = d.video?.url;
  if (!url) throw new AiError(502, 'fal.ai hat kein Video geliefert.');
  return { buf: await download(url, 'Das Video'), sekunden: d.duration || 0 };
}

// ---------- Foto → kurzes Video ohne Sprechen (Kling v3 Pro über fal.ai) ----------
async function falImageToVideo(cfg, imageJpg, prompt, sekunden, ton, endJpg) {
  const d = await falQueue(cfg, 'fal-ai/kling-video/v3/pro/image-to-video', {
    start_image_url: 'data:image/jpeg;base64,' + imageJpg.toString('base64'),
    ...(endJpg ? { end_image_url: 'data:image/jpeg;base64,' + endJpg.toString('base64') } : {}),
    prompt: prompt.slice(0, 2400),
    duration: String(Math.min(Math.max(Math.round(sekunden || 6), 3), 15)),
    generate_audio: !!ton,
    negative_prompt: 'blur, distort, low quality, face change, different person, morphing face, deformed hands, extra fingers, plastic skin, cartoon, CGI look, text, watermark, logo',
  }, 'Das Video', 25 * 60000);
  const url = d.video?.url;
  if (!url) throw new AiError(502, 'fal.ai hat kein Video geliefert.');
  return { buf: await download(url, 'Das Video') };
}

// ---------- Zwei Figuren in EINER Einstellung im Gespräch (LongCat Multi-Avatar über fal.ai) ----------
// wavLinks/wavRechts: Tonspuren gleicher Länge (Stille, während die andere Person spricht), 'para' = gleichzeitig abspielen
async function falDuoVideo(cfg, imageJpg, wavLinks, wavRechts, prompt, segmente, aufloesung = '720p') {
  const d = await falQueue(cfg, 'fal-ai/longcat-multi-avatar/image-audio-to-video', {
    image_url: 'data:image/jpeg;base64,' + imageJpg.toString('base64'),
    audio_url_person1: 'data:audio/wav;base64,' + wavLinks.toString('base64'),
    audio_url_person2: 'data:audio/wav;base64,' + wavRechts.toString('base64'),
    audio_type: 'para',
    prompt: prompt.slice(0, 2000),
    resolution: aufloesung === '480p' ? '480p' : '720p',
    num_segments: Math.min(Math.max(Math.round(segmente), 1), 10),
    enable_safety_checker: true,
  }, 'Das Duo-Video', 40 * 60000);
  const url = d.video?.url;
  if (!url) throw new AiError(502, 'fal.ai hat kein Video geliefert.');
  return { buf: await download(url, 'Das Video') };
}

// ---------- Gesang ----------
// MiniMax Music 3: kompletter Song aus Stilbeschreibung + Text (für die Gesangsproben). Liefert WAV.
async function falMusic3(cfg, prompt, lyrics, sekunden = 30, seed) {
  const d = await falQueue(cfg, 'minimax/music-3', { prompt: prompt.slice(0, 2000), lyrics: lyrics.slice(0, 3000), duration: Math.min(Math.max(sekunden, 5), 120), ...(seed ? { seed } : {}) }, 'Der Gesang', 10 * 60000);
  const url = d.audio?.url;
  if (!url) throw new AiError(502, 'fal.ai hat keinen Gesang geliefert.');
  return { url, buf: await download(url, 'Der Gesang') };
}
// MiniMax Music (mit Referenz-Song): singt neuen Text im Stil und mit der Stimme der Referenz (mp3, > 15 Sek.)
async function falMusicRef(cfg, lyrics, refMp3, begleitung = false) {
  const text = lyrics.replace(/\r/g, '').trim().slice(0, 590);
  const d = await falQueue(cfg, 'fal-ai/minimax-music', { prompt: begleitung ? `##${text}##` : text, reference_audio_url: 'data:audio/mpeg;base64,' + refMp3.toString('base64') }, 'Der Gesang', 10 * 60000);
  const url = d.audio?.url;
  if (!url) throw new AiError(502, 'fal.ai hat keinen Gesang geliefert.');
  return { url, buf: await download(url, 'Der Gesang') };
}

module.exports = { falImage, falVoiceDesign, falSpeech, falVoiceClone, falTalkingVideo, falImageToVideo, falMusic3, falMusicRef, falDuoVideo };
