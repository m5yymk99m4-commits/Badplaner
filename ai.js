// Zugang zu den KIs: Claude (Anthropic) für Texte und Prüfungen, OpenAI-Verbindungstest für die Bild-KI
'use strict';

class AiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const API_VERSION = '2026-10-21';
const PREFERRED = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'];
const apiBase = () => (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
const headers = cfg => ({ 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': API_VERSION });

// Verständliche Fehlermeldung, immer mit dem Originaltext von Anthropic
function explain(status, data) {
  const type = data?.error?.type || '', msg = data?.error?.message || '';
  const orig = msg ? ` (Anthropic: ${msg})` : ` (Fehlercode ${status})`;
  if (status === 401 || type === 'authentication_error') return new AiError(502, 'Der KI-Schlüssel ist ungültig. Bitte unter „KI“ einen neuen eintragen.' + orig);
  if (/credit|balance|billing|purchase/i.test(msg) || type === 'billing_error') return new AiError(402, 'Das KI-Guthaben reicht nicht. Bitte in der Anthropic Console unter Billing Guthaben aufladen.' + orig);
  if (/web search/i.test(msg)) return new AiError(502, 'Die Websuche ist in deinem Anthropic-Konto ausgeschaltet. Bitte in der Anthropic Console unter Settings → Capabilities einschalten.' + orig);
  if (status === 403 || type === 'permission_error') return new AiError(502, 'Dein Anthropic-Konto darf das gerade nicht nutzen.' + orig);
  if (status === 429 || status === 529 || type === 'rate_limit_error' || type === 'overloaded_error') return new AiError(503, 'Die KI ist gerade ausgelastet. Bitte in einer Minute noch einmal versuchen.' + orig);
  return new AiError(502, 'Die KI hat einen Fehler gemeldet.' + orig);
}
const modelProblem = (status, data) => status === 404 || data?.error?.type === 'not_found_error' || (status === 400 && /model/i.test(data?.error?.message || '') && !/credit|balance|billing/i.test(data?.error?.message || ''));

async function listModels(cfg) {
  try {
    const r = await fetch(apiBase() + '/v1/models?limit=100', { headers: headers(cfg), signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return [];
    return (d.data || []).filter(m => !m.lifecycle || m.lifecycle === 'active').map(m => m.id);
  } catch { return []; }
}
function pickModel(ids, avoid) {
  const ok = ids.filter(id => id !== avoid);
  return PREFERRED.find(p => ok.includes(p)) || ok.find(id => /sonnet/.test(id)) || ok.find(id => /opus/.test(id)) || ok[0] || null;
}

// Zentraler Aufruf: bei Modell-Problemen automatisch auf ein verfügbares Modell wechseln
async function request(cfg, body, timeoutMs, timeoutMsg) {
  let model = cfg.model;
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try { r = await fetch(apiBase() + '/v1/messages', { method: 'POST', headers: headers(cfg), body: JSON.stringify({ ...body, model }), signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new AiError(504, timeoutMsg || 'Die KI hat nicht rechtzeitig geantwortet. Bitte noch einmal versuchen.'); }
    const data = await r.json().catch(() => ({}));
    if (r.ok) { if (model !== cfg.model) { cfg.model = model; if (cfg.onModel) cfg.onModel(model); } return data; }
    if (attempt === 0 && modelProblem(r.status, data)) {
      const next = pickModel(await listModels(cfg), model);
      if (next) { console.warn(`KI-Modell ${model} nicht nutzbar, wechsle zu ${next}: ${data?.error?.message || r.status}`); model = next; continue; }
    }
    throw explain(r.status, data);
  }
}


async function test(cfg) {
  if (!cfg.key) throw new AiError(400, 'Kein Schlüssel eingetragen.');
  const data = await request(cfg, { max_tokens: 20, messages: [{ role: 'user', content: 'Antworte nur mit: OK' }] }, 30000, 'Keine Verbindung zur KI.');
  return { ok: true, model: cfg.model, answer_model: data.model || cfg.model, models: await listModels(cfg) };
}

// ---------- Trend-Recherche im Internet ----------
async function testImage(cfg) {
  if (!cfg.openaiKey) throw new AiError(400, 'Kein Schlüssel für die Bild-KI eingetragen.');
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com').replace(/\/$/, '');
  let r; try { r = await fetch(base + '/v1/models', { headers: { authorization: 'Bearer ' + cfg.openaiKey }, signal: AbortSignal.timeout(20000) }); } catch { throw new AiError(504, 'Keine Verbindung zu OpenAI.'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) throw new AiError(400, 'Der Schlüssel ist ungültig.');
  if (!r.ok) throw new AiError(400, 'OpenAI meldet: ' + (d?.error?.message || r.status));
  const img = (d.data || []).map(m => m.id).filter(id => /image/.test(id));
  return { ok: true, models: img };
}

module.exports = { request, listModels, test, testImage, AiError };
