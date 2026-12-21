// FLUX (Black Forest Labs) über fal.ai – alternative Bild-KI mit einstellbarem Sicherheitsfilter
// Mit Vorlagen: blackforestlabs/flux-3/edit-image (bis zu 10 Bilder), ohne: blackforestlabs/flux-3/text-to-image
'use strict';
const { AiError } = require('./ai');

const BASE = () => (process.env.FAL_BASE_URL || 'https://fal.run').replace(/\/$/, '');

// refs: Buffer[] (JPEG/PNG), quality: 'medium' | 'high', safety: 0 (streng) … 4 (locker)
async function falImage(cfg, prompt, refs, quality, safety = 2) {
  if (!cfg.falKey) throw new AiError(400, 'Für FLUX fehlt noch der fal.ai-Schlüssel. Ein Admin kann ihn unter „KI“ eintragen.');
  const edit = refs.length > 0;
  const body = {
    prompt: prompt.slice(0, 9000),
    aspect_ratio: '2:3', // wie bei OpenAI: Hochformat, wird beim Teilen mittig auf 4:5 zugeschnitten
    resolution: quality === 'high' ? '2k' : '1k',
    safety_tolerance: Math.min(Math.max(Math.round(safety), 0), 4),
    output_format: 'jpeg',
    sync_mode: true,
  };
  if (edit) body.image_urls = refs.slice(0, 10).map(b => 'data:image/jpeg;base64,' + b.toString('base64'));
  const url = BASE() + '/blackforestlabs/flux-3/' + (edit ? 'edit-image' : 'text-to-image');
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
    if (/nsfw|safety|content.?policy|moderat/i.test(msg)) throw new AiError(422, 'FLUX hat dieses Bild aus Sicherheitsgründen abgelehnt.' + orig);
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

module.exports = { falImage };
