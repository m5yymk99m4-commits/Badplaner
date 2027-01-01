// Figuren – eigene, unverwechselbare Figuren (Menschen, Tiere, Gegenstände, Fantasiewesen) von Kopf bis Fuß gestalten.
// Claude macht aus dem Baukasten eine genaue Beschreibung, die Bild-KI ein Figuren-Blatt (Vorder-, Seiten-, Rückansicht,
// Gesichtsausdrücke), damit die Figur später in Videos und Bildern immer gleich aussieht. Nur eigene Figuren:
// keine Nachahmung bekannter Figuren, Maskottchen, Marken oder echter Personen.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ai = require('./ai');
const { falImage, falVoiceDesign, falSpeech, falTalkingVideo, falDuoVideo } = require('./fal');
const { spawn } = require('node:child_process');
const { AiError } = ai;

const FELDER = ['art', 'stil', 'name', 'thema', 'persoenlichkeit', 'markenzeichen', 'kopf', 'augen', 'haare', 'kopfbedeckung', 'statur', 'tattoos', 'oberteil', 'unterteil', 'schuhe', 'accessoires', 'farben', 'extra'];
const ORIGINAL = 'Die Figur ist komplett NEU und EIGEN: Sie darf keiner bekannten Figur aus Filmen, Serien, Spielen, Comics, Werbung oder einem Marken-Maskottchen ähneln (keine Studio- oder Künstlernamen, keine Markenlogos) und keiner echten Person.';

const FIGUR_SYSTEM = `Du bist Charakter-Designerin für Erklärvideos und Social-Media-Serien. Du entwirfst Figuren, die man nach einer Sekunde wiedererkennt und nie vergisst: eine klare Silhouette, ein auffälliges Markenzeichen, wenige starke Farben, ein Detail, das überrascht.
Übernimm JEDE Vorgabe aus dem Baukasten genau; fülle Lücken passend und mutig.
look_en: sehr genaue englische Beschreibung der Figur von Kopf bis Fuß (species/type, proportions, head shape, face, eyes, hair/fur, headwear, top, bottom, shoes/feet, accessories, exact colours with names, materials, signature item, size) – so genau, dass ein Zeichner sie jedes Mal identisch zeichnet.
stil_en: englische Beschreibung des Darstellungsstils (z. B. high-end 3D animated feature film look with soft global illumination, stop-motion clay, hand-drawn 2D cartoon, plush toy, photoreal) – ohne Studio- oder Künstlernamen.
${ORIGINAL}
Muskeln, Tattoos und Sportkleidung (Tanktop, Sport-BH, kurze Hosen, oberkörperfrei beim Mann) sind in Ordnung, aber nichts Sexualisiertes, keine Posen in Unterwäsche. Bei Menschen: eindeutig erwachsen, und sie dürfen keinem echten Sportler, Bodybuilder oder Prominenten ähneln. Tattoos ohne lesbare Schrift. Speichere mit dem Werkzeug „figur“.`;
const FIGUR_TOOL = { name: 'figur', description: 'Die Figur speichern.', input_schema: { type: 'object', required: ['name', 'kurz', 'persoenlichkeit', 'catchphrase', 'look_en', 'stil_en'], properties: {
  name: { type: 'string', description: 'Einprägsamer Name' },
  kurz: { type: 'string', description: 'Ein deutscher Satz: wer oder was die Figur ist' },
  persoenlichkeit: { type: 'string', description: 'Deutsch, 2–3 Sätze: Charakter, Macken, wie sie spricht' },
  catchphrase: { type: 'string', description: 'Ein deutscher Spruch, den sie immer sagt' },
  look_en: { type: 'string' }, stil_en: { type: 'string' } } } };
const ANPASSEN_TOOL = { name: 'anpassen', description: 'Die geänderte Figur speichern.', input_schema: { type: 'object', required: ['look_en', 'aenderung_en', 'aenderung_de'], properties: {
  look_en: { type: 'string', description: 'Die komplette Beschreibung von Kopf bis Fuß MIT der Änderung, alles andere unverändert' },
  aenderung_en: { type: 'string', description: 'Nur die Änderung, englisch, als klare Anweisung für die Bild-KI' },
  aenderung_de: { type: 'string', description: 'Die Änderung in wenigen deutschen Wörtern' },
  name: { type: 'string', description: 'Nur falls sich der Name ändern soll' } } } };
const IDEEN_TOOL = { name: 'ideen', description: 'Figuren-Ideen speichern.', input_schema: { type: 'object', required: ['ideen'], properties: {
  ideen: { type: 'array', minItems: 6, maxItems: 6, items: { type: 'object', required: ['titel', 'warum', ...FELDER.filter(f => f !== 'extra')], properties: {
    titel: { type: 'string', description: 'Kurze, griffige Beschreibung der Idee (z. B. „Ein grantiger Toaster, der Steuern erklärt“)' },
    warum: { type: 'string', description: 'Ein Satz, warum man sie nicht vergisst' },
    ...Object.fromEntries(FELDER.map(f => [f, { type: 'string', description: 'Deutsch, kurz und konkret' }])) } } } } } };

function register({ route, db, HttpError, readJson, needUser, str, aiConfig, DATA_DIR, image }) {
  db.exec(`CREATE TABLE IF NOT EXISTS figuren (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT '',
    bau_json TEXT NOT NULL DEFAULT '{}',
    profil_json TEXT NOT NULL DEFAULT '{}',
    file TEXT,
    verlauf_json TEXT NOT NULL DEFAULT '[]',
    state TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.exec(`CREATE TABLE IF NOT EXISTS figur_bilder (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    figur_ids TEXT NOT NULL DEFAULT '[]',
    wunsch TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL DEFAULT '1:1',
    file TEXT,
    state TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.prepare(`UPDATE figur_bilder SET state = 'fehler', note = 'Unterbrochen (Server-Neustart). Bitte neu erstellen.' WHERE state = 'laeuft'`).run();
  try { db.exec("ALTER TABLE figuren ADD COLUMN stimme_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE figuren ADD COLUMN sprech_file TEXT'); } catch { /* existiert schon */ }
  db.exec(`CREATE TABLE IF NOT EXISTS figur_videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    figur_ids TEXT NOT NULL DEFAULT '[]',
    art TEXT NOT NULL DEFAULT '',
    thema TEXT NOT NULL DEFAULT '',
    zeilen_json TEXT NOT NULL DEFAULT '[]',
    caption TEXT NOT NULL DEFAULT '',
    hashtags TEXT NOT NULL DEFAULT '[]',
    file TEXT,
    state TEXT NOT NULL DEFAULT 'vorschlag',
    note TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.prepare(`UPDATE figur_videos SET state = 'fehler', note = 'Unterbrochen (Server-Neustart). Bitte neu starten.' WHERE state IN ('warten','laeuft')`).run();
  try { db.exec('ALTER TABLE figur_videos ADD COLUMN gruppe INTEGER NOT NULL DEFAULT 0'); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE figur_videos ADD COLUMN titel TEXT NOT NULL DEFAULT ''"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE figur_videos ADD COLUMN dauer INTEGER NOT NULL DEFAULT 30'); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE figur_videos ADD COLUMN opts_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* existiert schon */ }
  db.exec('CREATE TABLE IF NOT EXISTS figur_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime(\'now\')))');
  const kvGet = k => db.prepare('SELECT v, at FROM figur_kv WHERE k = ?').get(k);
  const kvSet = (k, v) => db.prepare('INSERT INTO figur_kv (k, v, at) VALUES (?, ?, datetime(\'now\')) ON CONFLICT(k) DO UPDATE SET v = excluded.v, at = excluded.at').run(k, v);
  const DIR = path.join(DATA_DIR, 'figuren');
  fs.mkdirSync(DIR, { recursive: true });
  db.prepare(`UPDATE figuren SET state = 'fehler', note = 'Unterbrochen (Server-Neustart). Bitte noch einmal versuchen.' WHERE state = 'laeuft'`).run();
  // falsche Warnungen aus der ersten Version („erinnert an Keine …“) entfernen
  db.prepare(`UPDATE figuren SET note = '' WHERE note LIKE 'Achtung: erinnert an Kein%' OR note LIKE 'Achtung: erinnert an kein%'`).run();

  const parse = (t, d) => { try { return JSON.parse(t || '') ?? d; } catch { return d; } };
  const s = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const arr = v => (Array.isArray(v) ? v : []);
  const readFile = f => (f && fs.existsSync(path.join(DIR, path.basename(f))) ? fs.readFileSync(path.join(DIR, path.basename(f))) : null);
  const newName = id => `f${id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
  const imgBlock = buf => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } });
  const getF = id => { const f = db.prepare('SELECT * FROM figuren WHERE id = ?').get(id); if (!f) throw new HttpError(404, 'Figur nicht gefunden'); return f; };
  const out = f => { const { bau_json, profil_json, verlauf_json, file, stimme_json, sprech_file, ...rest } = f; const v = parse(verlauf_json, []), st = parse(stimme_json, {});
    return { ...rest, bau: parse(bau_json, {}), profil: parse(profil_json, {}), has_image: !!file, has_sprech: !!sprech_file, verlauf: v.map(x => ({ notiz: x.notiz || '', at: x.at })),
      stimme: { hat: !!st.voiceId, kurz: st.kurz || '', at: st.at || '', laeuft: !!st.laeuft, fehler: st.fehler || '', kandidaten: arr(st.kandidaten).map(k => ({ kurz: k.kurz })), kandidat_at: st.kandidat_at || 0 } }; };
  const needKeys = () => { const c = aiConfig();
    if (!c.key) throw new HttpError(400, 'Es ist noch kein KI-Schlüssel (Anthropic) hinterlegt. Ein Admin kann ihn unter „KI“ eintragen.');
    if (!c.falKey && !c.openaiKey) throw new HttpError(400, 'Für die Bilder fehlt noch ein Schlüssel (fal.ai oder OpenAI). Ein Admin kann ihn unter „KI“ eintragen.'); };

  async function askTool(cfg, system, content, tool, maxTokens = 6000) {
    const messages = [{ role: 'user', content }];
    for (let attempt = 0; attempt < 3; attempt++) {
      const data = await ai.request(cfg, { max_tokens: maxTokens, system, tools: [tool], tool_choice: { type: 'auto' }, messages }, 240000);
      const use = (data.content || []).find(c => c.type === 'tool_use' && c.name === tool.name);
      if (use && data.stop_reason !== 'max_tokens') return use.input;
      if (use) { console.warn(`KI-Antwort für „${tool.name}“ abgeschnitten (max_tokens ${maxTokens})`); maxTokens = Math.min(maxTokens * 2, 16000); messages.length = 1; continue; }
      messages.push({ role: 'assistant', content: data.content && data.content.length ? data.content : [{ type: 'text', text: '…' }] });
      messages.push({ role: 'user', content: `Bitte speichere das Ergebnis jetzt mit dem Werkzeug „${tool.name}“.` });
    }
    throw new AiError(502, 'Die KI hat kein gültiges Ergebnis geliefert. Bitte noch einmal versuchen.');
  }
  const askToolHttp = (...a) => askTool(...a).catch(e => { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message || 'Die KI hat einen Fehler gemeldet.'); });
  const bild = (cfg, prompt, refs) => (cfg.falKey ? falImage(cfg, prompt, refs, 'high', 2, '3:2') : image(cfg, prompt, refs, 'high'));
  const bauText = b => FELDER.filter(k => b[k]).map(k => `${k}: ${b[k]}`).join('\n');

  const blattPrompt = (pr, extra) => `Character design sheet of ONE original character, on a clean light neutral background, landscape format.
Style: ${pr.stil_en}
The character: ${pr.look_en}
Layout: large full-body front view in the centre-left; a full-body side view and a full-body back view to the right; a row of 4 small head close-ups along the bottom with 4 CLEARLY DIFFERENT, lively, animated expressions: a big open-mouthed laugh, a warm friendly smile, a cheeky grin with a wink, and a funny over-the-top surprised face – each face must look clearly different, never four times the same look. Every view shows exactly the same character with identical proportions, colours, clothes and accessories. Even, soft studio lighting. Clean, professional, high detail.
It is an original design and must not resemble any existing character, mascot or brand. No text, no labels, no logos, no watermark.${extra ? `\n${extra}` : ''}`;

  const PRUEF_TOOL = { name: 'pruefung', description: 'Ergebnis der Prüfung.', input_schema: { type: 'object', required: ['passt', 'aehnlich', 'fehler'], properties: {
    passt: { type: 'boolean', description: 'Figuren-Blatt sauber und passt zur Beschreibung' },
    aehnlich: { type: 'boolean', description: 'true NUR wenn die Figur einer konkreten, namentlich bekannten Figur, Marke oder Person deutlich ähnelt' },
    aehnlich_bekannt: { type: 'string', description: 'Nur wenn aehnlich = true: der Name dieser Figur/Marke/Person, sonst leer' },
    fehler: { type: 'array', items: { type: 'string' }, description: 'Konkrete Probleme, englisch als Anweisung zum Beheben (z. B. „side view has different shoes than front view“)' } } } };
  async function pruefen(cfg, buf, pr) {
    try {
      return await askTool(cfg, 'Du prüfst Figuren-Blätter für eine Bild-KI streng und sachlich. Speichere mit „pruefung“.', [imgBlock(buf), { type: 'text', text:
        `Soll-Beschreibung: ${pr.look_en}\nStil: ${pr.stil_en}\nPrüfe: 1. Zeigt das Blatt eine Figur in Vorder-, Seiten- und Rückansicht plus Gesichtsausdrücke, überall identisch (Farben, Kleidung, Proportionen)? 2. Passt sie zur Beschreibung? 3. Gibt es Buchstabensalat, Text oder Logos? 4. Ähnelt sie deutlich einer KONKRETEN, namentlich bekannten Figur, einem Maskottchen, einer Marke oder einer echten Person? Nur dann „aehnlich“ = true und den Namen angeben. Ein allgemeiner Stil (z. B. 3D-Animationsfilm-Look) oder ein typischer Look (z. B. „typischer Kämpfer“) ist KEINE Ähnlichkeit.` }], PRUEF_TOOL, 1500);
    } catch (e) { console.warn('Figur-Prüfung übersprungen:', e.message); return null; }
  }
  // nur eine echte Ähnlichkeit zählt – „keine Ähnlichkeit …“ o. Ä. ist keine Warnung
  const aehnlichWer = p => (p && p.aehnlich === true ? s(p.aehnlich_bekannt, 200).replace(/^(kein|keine|nein|none|n\/a|-)\b.*$/i, '') || 'einer bekannten Figur' : '');
  async function blattMachen(cfg, pr, refs, extra) {
    let best = null, fix = [];
    for (let k = 0; k < 2; k++) {
      const buf = await bild(cfg, blattPrompt(pr, [extra, fix.length ? `Fix: ${fix.join(' ')}` : ''].filter(Boolean).join('\n')), refs);
      const p = await pruefen(cfg, buf, pr);
      const wer = aehnlichWer(p);
      const ok = !p || (p.passt && !wer);
      const sc = !p ? 1 : (p.passt ? 2 : 0) + (wer ? -5 : 0);
      if (!best || sc > best.sc) best = { buf, sc, note: wer ? `Achtung: erinnert an ${wer} – lieber anpassen.` : '' };
      if (ok) break;
      fix = [...arr(p.fehler).slice(0, 4), ...(wer ? [`Make the design clearly different from ${wer}: change silhouette, colours and signature details.`] : [])];
    }
    return best;
  }
  function speichern(f, buf, notiz, note) {
    const file = newName(f.id);
    fs.writeFileSync(path.join(DIR, file), buf);
    const v = parse(f.verlauf_json, []);
    if (f.file) v.unshift({ file: f.file, notiz: f._altNotiz || 'vorher', at: new Date().toISOString() });
    for (const alt of v.slice(8)) fs.rm(path.join(DIR, path.basename(alt.file)), () => {});
    db.prepare(`UPDATE figuren SET file = ?, verlauf_json = ?, state = '', note = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`)
      .run(file, JSON.stringify(v.slice(0, 8)), note || '', f.id);
  }
  const fehler = (id, e) => { console.warn(`Figur ${id}:`, e.message); db.prepare(`UPDATE figuren SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 500), id); };

  async function neuMachen(id, mitProfil) {
    const cfg = aiConfig();
    try {
      let f = getF(id), pr = parse(f.profil_json, {});
      if (mitProfil || !pr.look_en) {
        const b = parse(f.bau_json, {});
        const i = await askTool(cfg, FIGUR_SYSTEM, `Baukasten:\n${bauText(b) || '(leer – überrasche mit einer völlig verrückten, unvergesslichen Figur)'}\nEntwirf die Figur jetzt.`, FIGUR_TOOL);
        pr = { name: s(i.name, 60) || s(b.name, 60) || 'Neue Figur', kurz: s(i.kurz, 300), persoenlichkeit: s(i.persoenlichkeit, 800), catchphrase: s(i.catchphrase, 200), look_en: s(i.look_en, 3000), stil_en: s(i.stil_en, 800) };
        db.prepare(`UPDATE figuren SET name = ?, profil_json = ? WHERE id = ?`).run(pr.name, JSON.stringify(pr), id);
        f = getF(id);
      }
      const best = await blattMachen(cfg, pr, [], '');
      f._altNotiz = 'vorher';
      speichern(f, best.buf, 'neu', best.note);
    } catch (e) { fehler(id, e); }
  }
  async function anpassen(id, wunsch) {
    const cfg = aiConfig();
    try {
      const f = getF(id), pr = parse(f.profil_json, {}), alt = readFile(f.file);
      const i = await askTool(cfg, `Du änderst eine bestehende Figur genau nach Wunsch und lässt alles andere unverändert. ${ORIGINAL} Speichere mit „anpassen“.`,
        `Aktuelle Beschreibung: ${pr.look_en}\nStil: ${pr.stil_en}\nName: ${pr.name}\nWunsch: ${wunsch}`, ANPASSEN_TOOL, 4000);
      const neu = { ...pr, look_en: s(i.look_en, 3000) || pr.look_en, ...(s(i.name, 60) ? { name: s(i.name, 60) } : {}) };
      const extra = alt ? `Input image 1 is the current character sheet: keep EVERYTHING identical (style, proportions, face, colours, layout; the 4 expression close-ups stay 4 clearly different, lively expressions) and change ONLY this: ${s(i.aenderung_en, 600) || wunsch}` : '';
      const best = await blattMachen(cfg, neu, alt ? [alt] : [], extra);
      db.prepare(`UPDATE figuren SET name = ?, profil_json = ? WHERE id = ?`).run(neu.name, JSON.stringify(neu), id);
      const g = getF(id); g._altNotiz = `vor: ${s(i.aenderung_de, 80) || s(wunsch, 80)}`;
      speichern(g, best.buf, s(i.aenderung_de, 80), best.note);
    } catch (e) { fehler(id, e); }
  }

  // ---------- Gemeinsame Bilder: mehrere Figuren in einem Bild (Profilbild, Post, Reel-Cover) ----------
  const FORMATE = { '1:1': 'square profile picture (the faces large and centred, works when cropped to a circle)', '4:5': 'portrait Instagram post', '9:16': 'vertical reel cover / story' };
  const bildOut = b => { const { figur_ids, file, ...rest } = b; return { ...rest, figuren: parse(figur_ids, []), has_image: !!file }; };
  async function teamBildMachen(id) {
    const cfg = aiConfig();
    try {
      const b = db.prepare('SELECT * FROM figur_bilder WHERE id = ?').get(id);
      const figs = parse(b.figur_ids, []).map(i => db.prepare('SELECT * FROM figuren WHERE id = ?').get(i)).filter(Boolean);
      if (!figs.length) throw new AiError(400, 'Die Figuren gibt es nicht mehr.');
      const refs = [], info = [];
      for (const f of figs) { const buf = readFile(f.file); const pr = parse(f.profil_json, {}); if (buf) { refs.push(buf); info.push(`Input image ${refs.length} is the character sheet of ${pr.name || f.name}: ${pr.look_en || ''}`); } }
      if (!refs.length) throw new AiError(400, 'Die Figuren haben noch kein Figuren-Blatt.');
      const stil = parse(figs[0].profil_json, {}).stil_en || 'high-end 3D animated feature film look';
      const prompt = `A single new image showing these ${figs.length} original characters TOGETHER in one scene. Each character must look EXACTLY like on their character sheet: identical face, hair, body, tattoos, clothes, accessories and colours – do not change or mix them.
${info.join('\n')}
Style: ${stil}
Format: ${FORMATE[b.format] || FORMATE['1:1']}.
Scene: ${b.wunsch || 'both side by side, confident and friendly, looking into the camera; ' + MARKE}
Only these characters, no other people. No text, no letters, no logos, no watermark. Not a character sheet – one single picture.`;
      const buf = cfg.falKey ? await falImage(cfg, prompt, refs, 'high', 2, b.format) : await image(cfg, prompt, refs, 'high');
      const file = `t${id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(DIR, file), buf);
      if (b.file) fs.rm(path.join(DIR, path.basename(b.file)), () => {});
      db.prepare(`UPDATE figur_bilder SET file = ?, state = '', note = '', version = version + 1 WHERE id = ?`).run(file, id);
    } catch (e) { console.warn(`Team-Bild ${id}:`, e.message); db.prepare(`UPDATE figur_bilder SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 500), id); }
  }
  route('GET', '/api/figuren-bilder', (req, res, u) => { needUser(u); return db.prepare('SELECT * FROM figur_bilder ORDER BY id DESC LIMIT 60').all().map(bildOut); });
  route('POST', '/api/figuren-bilder', async (req, res, u) => {
    needUser(u); needKeys();
    const b = await readJson(req), ids = arr(b.ids).map(Number).filter(Boolean).slice(0, 4), format = FORMATE[b.format] ? b.format : '1:1';
    if (!ids.length) throw new HttpError(400, 'Bitte mindestens eine Figur auswählen.');
    for (const i of ids) { const f = getF(i); if (!f.file) throw new HttpError(409, `${f.name} hat noch kein Figuren-Blatt.`); }
    const r = db.prepare(`INSERT INTO figur_bilder (figur_ids, wunsch, format, state, version) VALUES (?, ?, ?, 'laeuft', ?)`).run(JSON.stringify(ids), str(b.wunsch, 600), format, Math.floor(Date.now() / 1000));
    teamBildMachen(Number(r.lastInsertRowid));
    return bildOut(db.prepare('SELECT * FROM figur_bilder WHERE id = ?').get(r.lastInsertRowid));
  });
  route('POST', '/api/figuren-bilder/:id/neu', async (req, res, u, p) => {
    needUser(u); needKeys();
    const b = db.prepare('SELECT * FROM figur_bilder WHERE id = ?').get(Number(p.id));
    if (!b) throw new HttpError(404, 'Bild nicht gefunden');
    if (b.state === 'laeuft') throw new HttpError(409, 'Das Bild entsteht gerade schon.');
    db.prepare(`UPDATE figur_bilder SET state = 'laeuft', note = '' WHERE id = ?`).run(b.id);
    teamBildMachen(b.id);
    return { ok: true };
  });
  route('DELETE', '/api/figuren-bilder/:id', (req, res, u, p) => {
    needUser(u);
    const b = db.prepare('SELECT * FROM figur_bilder WHERE id = ?').get(Number(p.id));
    if (b && b.file) fs.rm(path.join(DIR, path.basename(b.file)), () => {});
    db.prepare('DELETE FROM figur_bilder WHERE id = ?').run(Number(p.id));
    return { ok: true };
  });
  route('GET', '/api/figur-team-bild/:id', (req, res, u, p) => {
    needUser(u);
    const b = db.prepare('SELECT file FROM figur_bilder WHERE id = ?').get(Number(p.id)), file = b && b.file && path.join(DIR, path.basename(b.file));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  });

  // ---------- Stimmen, Sprech-Bilder und Duo-Videos ----------
  const MARKE = 'brand look: a clean studio with a deep black background and a red neon accent light from the side, subtle red rim light – always the same';
  const VDIR = path.join(DIR, 'videos'); fs.mkdirSync(VDIR, { recursive: true });
  const stOf = f => parse(f.stimme_json, {});
  const setSt = (id, st) => db.prepare('UPDATE figuren SET stimme_json = ? WHERE id = ?').run(JSON.stringify(st), id);
  const HOCHDEUTSCH = 'A native German speaker from Germany speaking natural, accent-free standard German (Hochdeutsch) with natural German pronunciation and intonation. No American or English accent. ';
  const STIMMEN_TOOL = { name: 'stimmen', description: 'Drei Stimmen beschreiben.', input_schema: { type: 'object', required: ['stimmen'], properties: {
    stimmen: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', required: ['prompt_en', 'probe_de', 'kurz_de'], properties: {
      prompt_en: { type: 'string', description: 'Englische Beschreibung der Stimme für eine Stimm-KI: Geschlecht, Alter, Klangfarbe, Tonhöhe, Tempo, Ausstrahlung, Sprechweise – passend zu Figur und Persönlichkeit. Keine echte, bekannte Person nachahmen.' },
      probe_de: { type: 'string', description: 'Deutscher Probetext, 150–250 Zeichen, so wie die Figur in einem Video sprechen würde' },
      kurz_de: { type: 'string', description: 'Kurz, wie die Stimme klingt' } } } } } } };
  async function stimmenMachen(id, wunsch) {
    const cfg = aiConfig(), f = getF(id), pr = parse(f.profil_json, {});
    try {
      const sheet = readFile(f.file);
      const text = `Figur: ${pr.name || f.name}. ${pr.kurz || ''}\nPersönlichkeit: ${pr.persoenlichkeit || ''}\nAussehen: ${(pr.look_en || '').slice(0, 600)}\n${wunsch ? `Wunsch für die Stimme: ${wunsch}\n` : ''}${sheet ? 'Das Bild oben ist ihr Figuren-Blatt: Schau dir Gesicht, Alter, Statur, Kleidung und Ausstrahlung genau an – die Stimme muss zu 100 % zu diesem Aussehen passen, so dass man beim ersten Hören denkt: genau so klingt die/der.\n' : ''}Natürlich und echt, wie jemand, der locker in eine Handykamera spricht – kein Sprecher, kein Werbespot. Die Stimme hört man in jedem Video, sie muss unverwechselbar und angenehm sein.`;
      const i = await askTool(cfg, 'Du bist Casting-Direktorin für Stimmen und entwirfst Stimmen für erfundene, als KI gekennzeichnete Figuren eines deutschen Kanals. Keine Stimme darf eine echte, bekannte Person nachahmen. Drei deutlich verschiedene Varianten, jede passt zur Figur, die erste ist dein Favorit. Speichere mit „stimmen“.',
        sheet ? [imgBlock(sheet), { type: 'text', text }] : text, STIMMEN_TOOL, 3000);
      const liste = arr(i.stimmen).slice(0, 3);
      const erg = await Promise.allSettled(liste.map(x => falVoiceDesign(cfg, HOCHDEUTSCH + s(x.prompt_en, 1200), s(x.probe_de, 400))));
      const st = stOf(getF(id));
      for (const k of arr(st.kandidaten)) if (k.probe) fs.rm(path.join(VDIR, k.probe), () => {});
      st.kandidaten = [];
      erg.forEach((e, k) => {
        if (e.status !== 'fulfilled') { console.warn('Figur-Stimme', k + 1, e.reason?.message); return; }
        const file = `f${id}-vk${k}-${Date.now()}.mp3`;
        if (e.value.preview) fs.writeFileSync(path.join(VDIR, file), e.value.preview);
        st.kandidaten.push({ voiceId: e.value.voiceId, kurz: s(liste[k].kurz_de, 200), probe_de: s(liste[k].probe_de, 400), probe: e.value.preview ? file : null });
      });
      st.laeuft = false; st.fehler = st.kandidaten.length ? '' : String(erg[0]?.reason?.message || 'Keine Stimme erstellt.').slice(0, 300); st.kandidat_at = Date.now();
      setSt(id, st);
    } catch (e) { const st = stOf(getF(id)); st.laeuft = false; st.fehler = String(e.message).slice(0, 300); setSt(id, st); }
  }
  async function sprechBild(cfg, f, neu = false) {
    const alt = !neu && readFile(f.sprech_file);
    if (alt) return alt;
    const sheet = readFile(f.file), pr = parse(f.profil_json, {});
    if (!sheet) throw new AiError(409, `${pr.name || f.name} hat noch kein Figuren-Blatt.`);
    const prompt = `Input image 1 is the character sheet of ${pr.name || f.name}. Create ONE single vertical image (9:16) of exactly this character – identical face, hair, body, tattoos, clothes, accessories and colours.
Framing: medium shot from the hips up, centred, facing the camera, relaxed friendly expression, mouth closed, ready to talk; hands visible at the sides or slightly in front.
Background: ${MARKE}.
Style: ${pr.stil_en || 'high-end 3D animated feature film look'}. Not a character sheet – one single picture. No text, no letters, no logos, no watermark.`;
    const buf = cfg.falKey ? await falImage(cfg, prompt, [sheet], 'high', 2, '9:16') : await image(cfg, prompt, [sheet], 'high');
    const file = `s${f.id}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(DIR, file), buf);
    if (f.sprech_file) fs.rm(path.join(DIR, path.basename(f.sprech_file)), () => {});
    db.prepare('UPDATE figuren SET sprech_file = ? WHERE id = ?').run(file, f.id);
    f.sprech_file = file;
    return buf;
  }

  async function sprechBildOrt(cfg, f, ort) {
    if (ort !== 'kaefig' && ort !== 'gruen') return sprechBild(cfg, f);
    const key = `sprech:${f.id}v${f.version}:${ort}`, alt = kvGet(key);
    if (alt) { const b = readFile(alt.v); if (b) return b; }
    const sheet = readFile(f.file), pr = parse(f.profil_json, {});
    if (!sheet) throw new AiError(409, `${pr.name || f.name} hat noch kein Figuren-Blatt.`);
    const prompt = `Input image 1 is the character sheet of ${pr.name || f.name}. Create ONE single vertical image (9:16) of exactly this character – identical face, hair, body, tattoos, clothes, accessories and colours.
Framing: medium shot from the hips up, centred, facing the camera, relaxed friendly expression, mouth closed, ready to talk; hands visible.
${ort === 'gruen' ? 'Background: a completely flat, evenly lit, pure bright chroma-key green (#00FF00) background, no shadows, no floor, no objects, no green on the character (no green clothes or props). Crisp clean edges around hair and body. Soft front light on the character.' : `Location: ${ORTE.kaefig}.`}
Style: ${pr.stil_en || 'high-end 3D animated feature film look'}, cinematic lighting. Not a character sheet – one single picture. No text, no letters, no logos, no watermark.`;
    const buf = cfg.falKey ? await falImage(cfg, prompt, [sheet], 'high', 2, '9:16') : await image(cfg, prompt, [sheet], 'high');
    const file = `sk${f.id}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(DIR, file), buf);
    if (alt) fs.rm(path.join(DIR, path.basename(alt.v)), () => {});
    kvSet(key, file);
    return buf;
  }
  const FONTS = ['/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/ttf-dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'];
  const ffmpeg = args => new Promise(resolve => { const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args]); let err = ''; ff.stderr.on('data', d => { err += d; }); ff.on('error', () => resolve(false)); ff.on('close', code => { if (code !== 0) console.warn('ffmpeg:', err.slice(0, 300)); resolve(code === 0); }); });
  // Clips (mit Ton) aneinanderhängen, auf 720×1280. Kein eingebranntes KI-Label: die Figuren sind eindeutig animiert/gezeichnet
  // (Instagram verlangt die Kennzeichnung nur für realistische KI-Inhalte); offen als KI-Figuren ausgewiesen wird in Bio und Text.
  async function clipsZuVideo(files, outFile, label = 'null') {
    const n = files.length, v = files.map((_, k) => `[${k}:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30[v${k}];[${k}:a]aresample=44100,aformat=channel_layouts=stereo[a${k}]`).join(';');
    return ffmpeg([...files.flatMap(x => ['-i', x]), '-filter_complex', `${v};${files.map((_, k) => `[v${k}][a${k}]`).join('')}concat=n=${n}:v=1:a=1[vv][aa];[vv]${label}[vo]`, '-map', '[vo]', '-map', '[aa]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', outFile]);
  }

  const dauerVon = file => new Promise(resolve => { const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]); let o = ''; p.stdout.on('data', d => { o += d; }); p.on('error', () => resolve(0)); p.on('close', () => resolve(Number(o.trim()) || 0)); });
  // Eine Tonspur aus Zeilen mit Startzeit bauen (Stille dazwischen), genau T Sekunden lang
  async function spur(teile, T, outFile, rate, kanaele) {
    if (!teile.length) return ffmpeg(['-f', 'lavfi', '-i', `anullsrc=r=${rate}:cl=${kanaele === 1 ? 'mono' : 'stereo'}`, '-t', T.toFixed(2), outFile]);
    const f = teile.map((t, k) => `[${k}:a]aresample=${rate},aformat=channel_layouts=${kanaele === 1 ? 'mono' : 'stereo'},adelay=delays=${Math.round(t.start * 1000)}:all=1[a${k}]`).join(';');
    const mix = teile.length > 1 ? `${teile.map((_, k) => `[a${k}]`).join('')}amix=inputs=${teile.length}:normalize=0:dropout_transition=0[m]` : '[a0]anull[m]';
    return ffmpeg([...teile.flatMap(t => ['-i', t.file]), '-filter_complex', `${f};${mix};[m]apad,atrim=0:${T.toFixed(2)}[o]`, '-map', '[o]', '-ar', String(rate), '-ac', String(kanaele), outFile]);
  }
  // Untertitel wie in Reels: kurze Häppchen (max. 7 Wörter), zeitlich passend zur gesprochenen Zeile
  function untertitelFilter(timeline, tmpDir, tmp) {
    const font = FONTS.find(f => fs.existsSync(f)), teile = [];
    timeline.forEach((z, zi) => {
      const w = z.text.replace(/\s+/g, ' ').trim().split(' '), n = Math.ceil(w.length / 7), dur = z.ende - z.start;
      for (let k = 0; k < n; k++) {
        const stueck = w.slice(Math.round(k * w.length / n), Math.round((k + 1) * w.length / n));
        const a = z.start + dur * (Math.round(k * w.length / n) / w.length), b = z.start + dur * (Math.round((k + 1) * w.length / n) / w.length);
        const zeilen = []; let cur = '';
        for (const x of stueck) { if ((cur + ' ' + x).trim().length > 21 && cur) { zeilen.push(cur); cur = x; } else cur = (cur + ' ' + x).trim(); }
        if (cur) zeilen.push(cur);
        zeilen.forEach((zl, r) => {
          const tf = path.join(tmpDir, `ut-${Date.now()}-${zi}-${k}-${r}.txt`); fs.writeFileSync(tf, zl); tmp.push(tf);
          teile.push(`drawtext=${font ? `fontfile=${font}:` : ''}textfile=${tf}:fontsize=46:fontcolor=${z.farbe}:borderw=6:bordercolor=black@0.85:x=(w-tw)/2:y=h*0.72+${Math.round((r - zeilen.length / 2) * 58)}:enable='between(t,${a.toFixed(2)},${b.toFixed(2)})'`);
        });
      }
    });
    return teile.length ? teile.join(',') : 'null';
  }
  // Ein Bild mit beiden Figuren zusammen (links/rechts) – im Käfig oder im Studio; bleibt pro Paar gleich (Wiedererkennung)
  const ORTE = {
    kaefig: 'inside an empty MMA fighting cage (octagon-shaped cage with black chain-link fence and red padded corner posts) in a dark arena, dramatic red and white spotlights from above, light haze in the air, deep black background – black and red brand colours. No logos, no text, no sponsor banners, no audience in focus',
    studio: MARKE };
  async function szeneBild(cfg, figs, ort, neu) {
    const key = `szene:${figs.map(f => `${f.id}v${f.version}`).join('-')}:${ort}`, alt = kvGet(key);
    if (alt && !neu) { const b = readFile(alt.v); if (b) return b; }
    const pr = figs.map(f => parse(f.profil_json, {})), name = k => pr[k].name || figs[k].name;
    const sheets = figs.map(f => readFile(f.file));
    if (sheets.some(x => !x)) throw new AiError(409, 'Beide Figuren brauchen ein fertiges Figuren-Blatt.');
    const prompt = `Input image 1 is the character sheet of ${name(0)}, input image 2 is the character sheet of ${name(1)}. Create ONE single vertical image (9:16) showing exactly these two characters together – identical faces, hair, bodies, tattoos, clothes, accessories and colours as on their sheets.
${name(0)} stands on the LEFT half of the image, ${name(1)} on the RIGHT half, side by side with a little space between them, bodies slightly turned towards each other, both faces clearly visible and large enough, relaxed friendly expressions, mouths closed, ready to talk. Framing: from the knees up, eye level, both fully in frame.
Location: ${ORTE[ort] || ORTE.kaefig}.
Style: ${pr[0].stil_en || 'high-end 3D animated feature film look'}, cinematic lighting. Not a character sheet – one single picture. No text, no letters, no logos, no watermark.`;
    const buf = cfg.falKey ? await falImage(cfg, prompt, sheets, 'high', 2, '9:16') : await image(cfg, prompt, sheets, 'high');
    const file = `sz-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(DIR, file), buf);
    if (alt) fs.rm(path.join(DIR, path.basename(alt.v)), () => {});
    kvSet(key, file);
    return buf;
  }
  // Beide Figuren in einer durchgehenden Einstellung: Zeilen sprechen, zwei Tonspuren (links/rechts), ein Video, Untertitel
  async function duoSzene(cfg, v, zeilen, figs, opts, tmp) {
    const [L, R] = figs, ort = opts.ort === 'studio' ? 'studio' : 'kaefig';
    const bild = await szeneBild(cfg, [L, R], ort, !!opts.neueSzene);
    const spr = await Promise.all(zeilen.map(z => falSpeech(cfg, stOf(z.wer === L.id ? L : R).voiceId, z.text)));
    const timeline = []; let t = 0.4;
    for (let k = 0; k < zeilen.length; k++) {
      const file = path.join(VDIR, `v${v.id}-l${k}-${Date.now()}.mp3`); fs.writeFileSync(file, spr[k].buf); tmp.push(file);
      const d = (await dauerVon(file)) || spr[k].sekunden || 3;
      timeline.push({ file, start: t, ende: t + d, links: zeilen[k].wer === L.id, text: zeilen[k].text, farbe: zeilen[k].wer === L.id ? 'white' : '0xFFD6D6' });
      t += d + 0.25;
    }
    const T = t + 0.5;
    if (T > 50.5) throw new AiError(400, `Das Skript ist zu lang für eine Szene (ca. ${Math.round(T)} Sek., höchstens 50). Bitte kürzen.`);
    const segmente = Math.max(1, Math.ceil((T - 5.8) / 5) + 1);
    const wl = path.join(VDIR, `v${v.id}-L.wav`), wr = path.join(VDIR, `v${v.id}-R.wav`), mix = path.join(VDIR, `v${v.id}-mix.m4a`); tmp.push(wl, wr, mix);
    const ok1 = await spur(timeline.filter(x => x.links), T, wl, 16000, 1), ok2 = await spur(timeline.filter(x => !x.links), T, wr, 16000, 1);
    const ok3 = await spur(timeline, T, mix.replace(/m4a$/, 'wav'), 44100, 2);
    tmp.push(mix.replace(/m4a$/, 'wav'));
    if (!ok1 || !ok2 || !ok3) throw new AiError(502, 'Die Tonspuren konnten nicht gebaut werden (ffmpeg).');
    const prompt = `Two characters stand together ${ort === 'kaefig' ? 'inside an MMA cage' : 'in a black studio with red accent light'} and have a lively, natural conversation: whoever talks moves the lips in perfect sync, the other listens and reacts (nods, smiles, laughs, raises an eyebrow). They look at each other and sometimes into the camera, with natural head movements and hand gestures. Smooth, steady camera with a very slow push-in. Keep the exact look of both characters and the location.`;
    const vid = await falDuoVideo(cfg, bild, fs.readFileSync(wl), fs.readFileSync(wr), prompt, segmente, opts.qualitaet === 'günstig' ? '480p' : '720p');
    const roh = path.join(VDIR, `v${v.id}-roh-${Date.now()}.mp4`); fs.writeFileSync(roh, vid.buf); tmp.push(roh);
    const outFile = `v${v.id}-${Date.now()}.mp4`;
    const ut = opts.untertitel === false ? 'null' : untertitelFilter(timeline, VDIR, tmp);
    const ok = await ffmpeg(['-i', roh, '-i', mix.replace(/m4a$/, 'wav'), '-filter_complex', `[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${T.toFixed(2)},trim=0:${T.toFixed(2)},setpts=PTS-STARTPTS,${ut}[vo]`, '-map', '[vo]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', path.join(VDIR, outFile)]);
    if (!ok) throw new AiError(502, 'Das Video konnte nicht fertig geschnitten werden (ffmpeg).');
    return outFile;
  }

  const HOOKFONT = [path.join(__dirname, 'fonts', 'Anton-Regular.ttf'), ...FONTS].find(f => fs.existsSync(f));
  // Fertiges Video mit Knall-Einstieg versehen (bei Fehler bleibt das Video ohne)
  async function mitKnall(outFile, opts, tmp) {
    const ziel = path.join(VDIR, outFile), roh = ziel.replace(/\.mp4$/, '-ohne.mp4');
    fs.renameSync(ziel, roh); tmp.push(roh);
    if (!(await knallEinstieg(roh, ziel, opts.knall === false ? '' : opts.hook, tmp, opts.knall !== false))) { console.warn('Knall-Einstieg fehlgeschlagen, Video bleibt ohne'); fs.copyFileSync(roh, ziel); }
  }
  const WM = path.join(__dirname, 'public', 'brand', 'logo-wm.png');
  async function knallEinstieg(inFile, outFile, hook, tmp, effekte = true) {
    const zeilen = []; let cur = '';
    for (const w of String(hook || '').trim().split(/\s+/).filter(Boolean)) { if ((cur + ' ' + w).trim().length > 17 && cur) { zeilen.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
    if (cur) zeilen.push(cur);
    const txt = zeilen.slice(0, 2).map((zl, r) => {
      const tf = path.join(VDIR, `hook-${Date.now()}-${r}.txt`); fs.writeFileSync(tf, zl); tmp.push(tf);
      return `drawtext=${HOOKFONT ? `fontfile=${HOOKFONT}:` : ''}textfile=${tf}:fontsize=66:fontcolor=white:box=1:boxcolor=0xC3001F@0.96:boxborderw=14:x=(w-tw)/2:y=h*0.47+${r * 100}:enable='between(t,0.05,2.9)':alpha='if(lt(t,0.2),t/0.2,if(gt(t,2.6),(2.9-t)/0.3,1))'`;
    });
    const v = [...(effekte ? ['fade=t=in:st=0:d=0.35:color=white'] : []), ...txt].join(',') || 'null';
    const mitLogo = fs.existsSync(WM);
    const boom = "aevalsrc='0.95*sin(2*PI*(48+260*exp(-t*16))*t)*exp(-t*4.5)|0.95*sin(2*PI*(48+260*exp(-t*16))*t)*exp(-t*4.5)':s=44100:d=1.1";
    const hit = 'anoisesrc=d=0.18:c=white:a=0.6:r=44100,afade=t=out:st=0:d=0.18,aformat=channel_layouts=stereo';
    const logoF = mitLogo ? `;[3:v]scale=170:-1,format=rgba,colorchannelmixer=aa=0.9[lg];[v1][lg]overlay=W-w-22:26[vo]` : ';[v1]null[vo]';
    const audio = effekte ? `[0:a]aformat=sample_rates=44100:channel_layouts=stereo[a0];[1:a][2:a]amix=inputs=2:normalize=0,volume=0.6[fx];[a0][fx]amix=inputs=2:normalize=0:duration=first[ao]` : `[0:a]aformat=sample_rates=44100:channel_layouts=stereo[ao]`;
    return ffmpeg(['-i', inFile, '-f', 'lavfi', '-i', boom, '-f', 'lavfi', '-i', hit, ...(mitLogo ? ['-i', WM] : []), '-filter_complex', `[0:v]${v}[v1]${logoF};${audio}`, '-map', '[vo]', '-map', '[ao]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outFile]);
  }

  // ---------- Dynamische Videos: Figur vorn (Green Screen), dahinter schnelle Bildwechsel zum Gesagten ----------
  const BG_STIL = 'Stylised 3D animated feature-film environment in the SAME look as a modern high-end animated movie (like the 3D characters that will stand in front of it): cinematic volumetric light, haze, deep blacks, blood-red and warm accent light, rich textures, shallow depth of field, professional colour grading. Vertical 9:16; the main subject sits in the upper two thirds and is big, clear and readable at a glance (two presenters will stand in front of the lower part). ABSOLUTELY NO people, no humans, no faces, no hands, no body parts, no silhouettes of people – only places, objects, symbols and atmosphere. No logos, no brand names, no text, no letters, no watermark.';
  const BG_TOOL = { name: 'bilder', description: 'B-Roll je Zeile speichern.', input_schema: { type: 'object', required: ['zeilen'], properties: { zeilen: { type: 'array', items: { type: 'object', properties: {
    bilder: { type: 'array', items: { type: 'string' }, description: '1–3 Bildbeschreibungen, Englisch, je ein Satz' },
    clips: { type: 'array', items: { type: 'string' }, description: '1–3 Stock-Video-Suchbegriffe, Englisch, 2–4 Wörter' } } } } } } };
  async function bilderErgaenzen(cfg, zeilen) {
    if (zeilen.every(z => arr(z.bilder).length && arr(z.clips).length)) return zeilen;
    const i = await askTool(cfg, 'Du planst B-Roll für ein Kampfsport-Reel. Für jede Zeile: 1–3 Hintergrundbilder (je ca. 1,5 Sekunden Text eins; Englisch, je ein Satz, zeigt genau das Gesagte als Ort, Objekt oder Symbol – NIEMALS Menschen, Gesichter, Hände oder Körper; groß und sofort erkennbar, filmisch; keine Logos, kein Text) UND 1–3 Suchbegriffe für echte Stock-Videos (Englisch, 2–4 Wörter, wie in einer Stock-Suche). Speichere mit „bilder“ – ein Eintrag pro Zeile in derselben Reihenfolge.',
      zeilen.map((z, k) => `${k + 1}. ${z.text}`).join('\n'), BG_TOOL, 4000);
    const l = arr(i.zeilen);
    return zeilen.map((z, k) => ({ ...z,
      bilder: arr(z.bilder).length ? z.bilder : arr(l[k] && l[k].bilder).map(x => s(String(x), 300)).filter(Boolean).slice(0, 3),
      clips: arr(z.clips).length ? z.clips : arr(l[k] && l[k].clips).map(x => s(String(x), 60)).filter(Boolean).slice(0, 3) }));
  }
  // Echter Clip von Pexels (lizenzfrei, kommerziell nutzbar): Hochformat bevorzugt, jeder Clip nur einmal pro Video
  const PEXELS = () => (process.env.PEXELS_BASE_URL || 'https://api.pexels.com').replace(/\/$/, '');
  async function pexelsClip(cfg, suche, genutzt, tmp, tag) {
    for (const orient of ['portrait', '']) {
      try {
        const u = `${PEXELS()}/videos/search?query=${encodeURIComponent(suche)}&per_page=15&size=medium${orient ? '&orientation=' + orient : ''}`;
        const r = await fetch(u, { headers: { Authorization: cfg.pexelsKey }, signal: AbortSignal.timeout(20000) });
        if (r.status === 401 || r.status === 403) throw new AiError(502, 'Der Pexels-Schlüssel ist ungültig. Bitte unter „KI“ prüfen.');
        if (!r.ok) continue;
        const d = await r.json();
        for (const vid of arr(d.videos)) {
          if (genutzt.has(vid.id) || (vid.duration || 0) < 3) continue;
          const files = arr(vid.video_files).filter(f => /mp4/.test(f.file_type || '') && f.link && f.height >= 640);
          const best = files.sort((a, b) => Math.abs(Math.max(a.width, a.height) - 1280) - Math.abs(Math.max(b.width, b.height) - 1280))[0];
          if (!best) continue;
          genutzt.add(vid.id);
          const dl = await fetch(best.link, { signal: AbortSignal.timeout(90000) });
          if (!dl.ok || Number(dl.headers.get('content-length') || 0) > 80e6) continue;
          const file = path.join(VDIR, `px-${tag}-${vid.id}.mp4`); fs.writeFileSync(file, Buffer.from(await dl.arrayBuffer())); tmp.push(file);
          return { file, video: true };
        }
      } catch (e) { if (e.status) throw e; console.warn('Pexels:', e.message); }
    }
    return null;
  }
  async function bgBild(cfg, idee, tmp, tag) {
    try {
      const buf = await falImage(cfg, `${idee}. ${BG_STIL}`, [], 'high', 2, '9:16');
      const file = path.join(VDIR, `bg-${tag}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.jpg`); fs.writeFileSync(file, buf); tmp.push(file); return file;
    } catch (e) { console.warn('Hintergrundbild:', e.message); return null; }
  }
  // Eine Zeile: Hintergrundbilder mit langsamem Zoom und harten Schnitten, davor die freigestellte Figur, Ton ohne Pause am Ende
  // Eine Zeile: wechselnde Hintergründe; die sprechende Figur groß auf ihrer festen Seite, die zuhörende kleiner und etwas dunkler
  // auf der anderen Seite (wirkt wie ein Gespräch); Schatten und Farblook verbinden Figur und Hintergrund; große Einblendung oben
  async function dynZeile(clip, sprechDauer, bilder, outFile, o = {}) {
    const { nah = false, k0 = 0, rechts = true, zuhoerer = null, einblendung = '', tmp = [] } = o;
    const clipDauer = (await dauerVon(clip)) || sprechDauer || 3;
    const dur = Math.max(0.8, Math.min(clipDauer, (sprechDauer || clipDauer) + 0.12));
    const n = Math.max(1, bilder.length), seg = dur / n;
    const it = bilder.map(b => typeof b === 'string' ? { file: b, video: false } : b);
    const ins = it.flatMap(b => b.video ? ['-stream_loop', '-1', '-t', (seg + 0.3).toFixed(2), '-i', b.file] : ['-loop', '1', '-framerate', '30', '-t', (seg + 0.2).toFixed(2), '-i', b.file]);
    const bg = it.map((b, k) => b.video
      ? `[${k + 1}:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,fps=30,setsar=1,eq=brightness=-0.05:contrast=1.08:saturation=1.05,trim=duration=${seg.toFixed(3)},setpts=PTS-STARTPTS[b${k}]`
      : `[${k + 1}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='${(k0 + k) % 2 ? 'max(1.28-0.0045*on,1.04)' : 'min(1.04+0.0045*on,1.28)'}':x='${(k0 + k) % 3 === 0 ? 'iw/2-(iw/zoom/2)' : (k0 + k) % 3 === 1 ? '(iw-iw/zoom)*on/90' : '(iw-iw/zoom)*(1-on/90)'}':y='ih*0.42-(ih/zoom/2)':d=1:s=720x1280:fps=30,setsar=1,eq=brightness=-0.03:contrast=1.08:saturation=1.08,vignette=PI/5,trim=duration=${seg.toFixed(3)},setpts=PTS-STARTPTS[b${k}]`).join(';');
    let f = `${bg};${it.map((_, k) => `[b${k}]`).join('')}concat=n=${n}:v=1:a=0[bg0]`, last = 'bg0', idx = it.length + 1;
    const extra = [];
    const schatten = (src, name) => `[${src}]split[${name}a][${name}b];[${name}b]colorchannelmixer=rr=0:gg=0:bb=0:aa=0.55,boxblur=16:2[${name}s]`;
    if (zuhoerer) {
      extra.push('-loop', '1', '-framerate', '30', '-t', (dur + 0.2).toFixed(2), '-i', zuhoerer);
      const zw = 400, zx = rechts ? -30 : 720 - zw + 30;
      f += `;[${idx}:v]chromakey=0x00FF00:0.22:0.06,despill=type=green,scale=${zw}:-2,eq=brightness=-0.10:saturation=0.9,trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS[zh];${schatten('zh', 'z')};[${last}][zs]overlay=${zx + 10}:H-h+8[bz1];[bz1][za]overlay=${zx}:H-h[bz]`;
      last = 'bz'; idx++;
    }
    const sw = nah ? 590 : 530, sx = rechts ? 720 - sw + 40 : -40;
    f += `;[0:v]chromakey=0x00FF00:0.22:0.06,despill=type=green,scale=${sw}:-2,eq=contrast=1.05:saturation=1.05,colorbalance=rs=0.04:bs=-0.03[fg];${schatten('fg', 'f')};[${last}][fs]overlay=${sx + 14}:H-h+10[bs1];[bs1][fa]overlay=${sx}:H-h:shortest=1`;
    const eb = String(einblendung || '').trim();
    const font = typeof HOOKFONT === 'string' ? HOOKFONT : null;
    if (eb) {
      const tf = path.join(VDIR, `eb-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.txt`); fs.writeFileSync(tf, eb); tmp.push(tf);
      const fs_ = eb.length <= 6 ? 118 : eb.length <= 12 ? 88 : 66;
      f += `,drawtext=${font ? `fontfile=${font}:` : ''}textfile=${tf}:fontsize=${fs_}:fontcolor=white:box=1:boxcolor=0xC3001F@0.95:boxborderw=18:x=(w-tw)/2:y='h*0.15+max(0,40-t*320)':alpha='min(1,t/0.12)':enable='gte(t,0.05)'`;
    }
    f += `,trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS,format=yuv420p[vo];[0:a]atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS[ao]`;
    return ffmpeg(['-i', clip, ...ins, ...extra, '-filter_complex', f, '-map', '[vo]', '-map', '[ao]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', '-c:a', 'aac', '-b:a', '192k', outFile]);
  }

  const DIALOG_TOOL = { name: 'dialog', description: 'Drei Video-Skripte speichern.', input_schema: { type: 'object', required: ['skripte'], properties: {
   skripte: { type: 'array', minItems: 3, maxItems: 3, description: 'Drei deutlich verschiedene Skripte (anderer Ansatz, anderer Hook, anderer Witz)', items: { type: 'object', required: ['hook_text', 'titel', 'zeilen', 'caption', 'hashtags'], properties: {
    hook_text: { type: 'string', description: 'Schlagzeile, die in den ersten 3 Sekunden groß im Bild steht: 2–6 Wörter, GROSSBUCHSTABEN, macht sofort neugierig (Zahl, Konflikt, Überraschung) – ehrlich, kein falsches Versprechen' },
    titel: { type: 'string', description: 'Kurz, worum es in dieser Variante geht (z. B. „Mila verhört Rocco“)' },
    zeilen: { type: 'array', minItems: 2, maxItems: 14, items: { type: 'object', required: ['wer', 'text', 'bilder', 'clips'], properties: {
      clips: { type: 'array', minItems: 1, maxItems: 3, description: 'Suchbegriffe für ECHTE Stock-Videoclips (Pexels) hinter der sprechenden Figur – je ca. 1,5 Sekunden Text ein Clip. AUF ENGLISCH, 2–4 Wörter, so wie man in einer Stock-Video-Suche sucht, passend zum Gesagten (z. B. „boxer weigh in scale“, „mma gloves closeup“, „fighter training slow motion“, „stadium lights crowd“).', items: { type: 'string' } },
      bilder: { type: 'array', minItems: 1, maxItems: 3, description: 'Hintergrundbilder für schnelle Schnitte hinter den Figuren – je ca. 1,5 Sekunden Text ein Bild. AUF ENGLISCH, je ein Satz, zeigt GENAU das Gesagte als ORT, OBJEKT oder SYMBOL – NIEMALS Menschen, Gesichter, Hände oder Körper (die Figuren stehen schon davor). Groß und sofort erkennbar, filmisch (z. B. „a digital scale at an MMA weigh-in glowing red, display shows 77.6“, „a pair of worn boxing gloves hanging on a cage fence under a spotlight“, „a giant stopwatch frozen at 0:07 in an empty arena“). Keine Logos, kein Text im Bild.', items: { type: 'string' } },
      einblendung: { type: 'string', description: 'Die EINE Kernaussage dieser Zeile als große Einblendung: 1–3 Wörter oder eine Zahl, GROSSBUCHSTABEN (z. B. „29:0“, „–4 KG“, „7 SEKUNDEN“, „RÜCKWÄRTS-FAUST“). Leer lassen, wenn die Zeile nur eine kurze Frage ist.' },
      wer: { type: 'string', description: 'Genau der Name einer der Figuren' },
      text: { type: 'string', description: 'Was sie sagt: gesprochene, lockere deutsche Umgangssprache, kurze Sätze, keine Emojis, Zahlen ausgeschrieben, höchstens 30 Wörter pro Zeile' } } } },
    caption: { type: 'string', description: 'Instagram/TikTok-Bildunterschrift auf Deutsch, 1–2 Sätze, lädt zum Kommentieren ein' },
    hashtags: { type: 'array', items: { type: 'string' } } } } },
   quellen: { type: 'array', description: 'Nur bei News/Trends: die Webseiten aus der Recherche, auf die sich die Fakten stützen', items: { type: 'object', properties: { titel: { type: 'string' }, url: { type: 'string' } } } } } } };
  const ARTEN = {
    vorstellung: 'VORSTELLUNGS-REEL: Die Figuren stellen sich und den Kanal vor – wer sie sind, was man hier bekommt (Kampfsport, Fitness, Mythen, Rekorde), wie sie ticken. Eine Zeile sagt offen und mit Humor, dass sie KI-Figuren sind (z. B. „Ja, wir sind KI – aber das Training ist echt.“). Endet mit einer Frage an die Zuschauer, worüber sie zuerst reden sollen.',
    mythos: 'MYTHOS-CHECK: Eine Figur bringt einen verbreiteten Fitness- oder Kampfsport-Mythos, die andere klärt auf – nur mit gesichertem Wissen, keine Heilversprechen, keine Diät-Zahlen für jedermann.',
    rekord: 'REKORD-STORY: eine spannende, WAHRE Geschichte über einen Rekord oder einen legendären Kampf – nur Fakten, die du sicher weißt; im Zweifel allgemein bleiben statt Zahlen zu erfinden. Echte Personen nur sachlich erwähnen.',
    news: 'MMA-NEWS: Ein aktuelles Thema aus der deutschsprachigen MMA-Szene aus der Recherche unten (z. B. Oktagon-MMA-Events, Ergebnisse, anstehende Kämpfe, deutsche Kämpfer in UFC/PFL). Die eine Figur fragt neugierig nach („Schatz, hast du den Kampf am Samstag gesehen?“), die andere ordnet ein – mit Meinung, aber fair. NUR Fakten, die in der Recherche stehen; keine Gerüchte, keine Beleidigungen echter Kämpfer, keine Verletzungs-Spekulationen. Echte Personen sachlich erwähnen, ihnen nichts in den Mund legen. Die Figuren tun nicht so, als wären sie Teil einer Liga oder kennen die Kämpfer persönlich. Jede der 3 Varianten nimmt ein ANDERES aktuelles Thema.',
    trend: 'TREND-FORMAT: Nimm ein gerade angesagtes Reel-Format aus der Recherche unten (z. B. Paar-Formate, „Rate mal“, „Red Flag/Green Flag“, „Wer würde gewinnen“, POV, Reaktionen) und mach es zu einem Gespräch der beiden im Käfig – mit Kampfsport- oder Fitness-Bezug. Jede der 3 Varianten ein anderes Format. Nur Formate, keine geschützten Songs oder Texte übernehmen.',
    frei: 'FREIES THEMA nach Wunsch.' };
  const RECHERCHE = heute => `Heute ist ${heute}. Recherchiere im Netz kurz und gezielt für einen deutschen Kampfsport-/Fitness-Kanal:
1) Die NEUESTEN Themen der deutschsprachigen MMA-Szene der letzten 2–3 Wochen: Oktagon MMA (letzte Events mit Ergebnissen, nächste Events mit Datum/Ort und Hauptkämpfen, Titelkämpfe), deutsche, österreichische und Schweizer Kämpfer in UFC/PFL/Oktagon, große Schlagzeilen. Nur belegte Fakten mit Datum.
2) Welche Reel-/TikTok-Formate gerade im Kampfsport- und Fitness-Bereich viral gehen (vor allem Paar-/Duo-Formate, Fragen-Formate, Reaktionen).
Schreib eine kompakte Liste auf Deutsch, jeweils mit Datum und Quelle. Keine Gerüchte.`;
  const heuteDe = () => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  async function mmaRecherche(cfg) {
    const alt = kvGet('recherche');
    if (alt && Date.now() - new Date(alt.at + 'Z').getTime() < 20 * 3600 * 1000) return JSON.parse(alt.v);
    const heute = heuteDe();
    const r = { heute, ...(await webSuche(cfg, RECHERCHE(heute), 8)) };
    kvSet('recherche', JSON.stringify(r));
    return r;
  }
  async function webSuche(cfg, prompt, maxUses) {
    const messages = [{ role: 'user', content: prompt }];
    const tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxUses, user_location: { type: 'approximate', country: 'DE', timezone: 'Europe/Berlin' } }];
    let content = [];
    for (let round = 0; round < 6; round++) {
      const data = await ai.request(cfg, { max_tokens: 6000, tools, messages }, 300000, 'Die MMA-Recherche hat zu lange gedauert. Bitte noch einmal versuchen.');
      content = content.concat(data.content || []);
      if (data.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: data.content });
    }
    const texts = content.filter(c => c.type === 'text'), text = texts.map(c => c.text).join('').trim();
    if (text.length < 200) throw new AiError(502, 'Die MMA-Recherche hat nichts Brauchbares gefunden. Bitte noch einmal versuchen.');
    const seen = new Map();
    texts.forEach(c => (c.citations || []).forEach(x => { if (x.url && !seen.has(x.url)) seen.set(x.url, { url: x.url, titel: x.title || x.url }); }));
    if (!seen.size) content.filter(c => c.type === 'web_search_tool_result' && Array.isArray(c.content)).forEach(c => c.content.forEach(x => { if (x.url && !seen.has(x.url)) seen.set(x.url, { url: x.url, titel: x.title || x.url }); }));
    return { text: text.slice(0, 16000), quellen: [...seen.values()].slice(0, 20) };
  }

  // ---------- MMA-Radar: die neuesten News, Highlights und Geschichten aus dem Netz ----------
  const RADAR = heute => `Heute ist ${heute}. Durchsuche das Netz gründlich nach den NEUESTEN Themen aus der MMA- und Kampfsport-Welt (vor allem der letzten 7–14 Tage), für einen deutschen Kampfsport-Kanal:
- Oktagon MMA: letzte Events mit Ergebnissen und Highlights (Knockouts, Submissions, Überraschungen), nächste Events mit Datum, Ort und Hauptkämpfen
- deutsche, österreichische und Schweizer Kämpfer in UFC, PFL, Oktagon, Bellator, GMC, NFC
- UFC: große Kämpfe, Titel, Ergebnisse, anstehende Events
- Geschichten: Comebacks, Rekorde, kuriose Momente, Kämpfer-Storys, virale Clips, Training/Ernährung von Kämpfern
Schreib eine Liste mit mindestens 12 Punkten auf Deutsch: jeweils was passiert ist, das Datum und die Quelle (Webseite). Nur belegte Fakten, keine Gerüchte, keine Spekulationen über Verletzungen oder Privatleben.`;
  const RADAR_TOOL = { name: 'radar', description: 'Die gefundenen Themen strukturiert speichern.', input_schema: { type: 'object', required: ['themen'], properties: {
    themen: { type: 'array', minItems: 4, maxItems: 16, description: 'Neueste zuerst', items: { type: 'object', required: ['titel', 'kurz', 'art'], properties: {
      titel: { type: 'string', description: 'Kurze Schlagzeile auf Deutsch' },
      kurz: { type: 'string', description: '2–3 Sätze mit den Fakten aus der Recherche (Wer, Was, Wann, Ergebnis)' },
      datum: { type: 'string', description: 'z. B. 13. Dez. 2026' },
      art: { type: 'string', enum: ['news', 'highlight', 'ergebnis', 'termin', 'geschichte'] },
      quelle: { type: 'string', description: 'Name der Webseite' },
      url: { type: 'string' },
      video_idee: { type: 'string', description: 'Ein Satz: wie Rocco und Mila daraus ein Reel machen könnten' } } } } } } };
  let radarLaeuft = false, radarFehler = '';
  async function radarSuchen() {
    if (radarLaeuft) return; radarLaeuft = true; radarFehler = '';
    try {
      const cfg = aiConfig(), heute = heuteDe(), r = await webSuche(cfg, RADAR(heute), 14);
      const t = await askTool(cfg, 'Fasse die Recherche strukturiert zusammen. Übernimm NUR, was in der Recherche steht – nichts erfinden. Nimm zu jedem Punkt die passende Quelle (URL) aus der Liste. Speichere mit „radar“.',
        `Recherche vom ${heute}:\n${r.text}\n\nQuellen:\n${r.quellen.map(q => `${q.titel}: ${q.url}`).join('\n')}`, RADAR_TOOL, 6000);
      const themen = arr(t.themen).map(x => ({ titel: s(x.titel, 160), kurz: s(x.kurz, 700), datum: s(x.datum, 40), art: ['news', 'highlight', 'ergebnis', 'termin', 'geschichte'].includes(x.art) ? x.art : 'news', quelle: s(x.quelle, 80), url: /^https?:\/\//.test(x.url || '') ? s(x.url, 400) : '', video_idee: s(x.video_idee, 300) })).filter(x => x.titel && x.kurz);
      if (!themen.length) throw new AiError(502, 'Die Suche hat keine Themen geliefert.');
      kvSet('radar', JSON.stringify({ heute, themen }));
      kvSet('recherche', JSON.stringify({ heute, text: r.text, quellen: r.quellen }));
    } catch (e) { radarFehler = String(e.message || 'Fehler').slice(0, 300); console.warn('MMA-Radar:', e.message); }
    radarLaeuft = false;
  }
  route('GET', '/api/mma-radar', (req, res, u) => { needUser(u); const k = kvGet('radar'); return { ...(k ? JSON.parse(k.v) : { themen: [] }), at: k ? k.at + 'Z' : null, laeuft: radarLaeuft, fehler: radarFehler }; });
  route('POST', '/api/mma-radar', async (req, res, u) => { needUser(u); needKeys(); radarSuchen(); return { laeuft: true }; });
  const vOut = v => { const { figur_ids, zeilen_json, hashtags, file, opts_json, ...rest } = v; return { ...rest, opts: parse(opts_json, {}), figuren: parse(figur_ids, []), zeilen: parse(zeilen_json, []), hashtags: parse(hashtags, []), has_video: !!file }; };
  const getV = id => { const v = db.prepare('SELECT * FROM figur_videos WHERE id = ?').get(id); if (!v) throw new HttpError(404, 'Video nicht gefunden'); return v; };
  const videoBusy = new Set();
  async function videoMachen(id) {
    if (videoBusy.has(id)) return; videoBusy.add(id);
    const cfg = aiConfig();
    db.prepare(`UPDATE figur_videos SET state = 'laeuft', note = '' WHERE id = ?`).run(id);
    const tmp = [];
    try {
      const v = getV(id), zeilen = parse(v.zeilen_json, []).filter(z => z.text);
      const figs = Object.fromEntries(parse(v.figur_ids, []).map(i => [i, getF(i)]));
      for (const f of Object.values(figs)) { if (!stOf(f).voiceId) throw new AiError(409, `${parse(f.profil_json, {}).name || f.name} hat noch keine Stimme. Bitte zuerst eine Stimme wählen.`); }
      const opts = parse(v.opts_json, {}), ids = parse(v.figur_ids, []);
      const modus = opts.modus || (opts.ort === 'einzeln' ? 'einzeln' : 'zusammen'), dyn = modus === 'dynamisch';
      const ort = dyn ? 'gruen' : opts.ort === 'studio' || opts.ort === 'einzeln' ? 'studio' : 'kaefig';
      let zeilenB = zeilen;
      if (dyn) { zeilenB = await bilderErgaenzen(cfg, zeilen).catch(() => zeilen); }
      if (ids.length === 2 && modus === 'zusammen') {
        try {
          const outFile = await duoSzene(cfg, v, zeilen, ids.map(i => figs[i]), opts, tmp);
          await mitKnall(outFile, opts, tmp);
          if (v.file) fs.rm(path.join(VDIR, path.basename(v.file)), () => {});
          if (opts.neueSzene) { delete opts.neueSzene; db.prepare('UPDATE figur_videos SET opts_json = ? WHERE id = ?').run(JSON.stringify(opts), id); }
          db.prepare(`UPDATE figur_videos SET file = ?, state = 'fertig', note = '', version = version + 1 WHERE id = ?`).run(outFile, id);
          return;
        } catch (e) {
          if (e.status === 400 || e.status === 402 || e.status === 409) throw e;
          console.warn(`Duo-Szene ${id} fehlgeschlagen, nehme Einzel-Einstellungen:`, e.message);
          var hinweis = 'Die gemeinsame Szene hat nicht geklappt (' + String(e.message).slice(0, 160) + ') – das Video ist darum aus Einzel-Einstellungen geschnitten.';
        }
      }
      const bilder = {};
      for (const [i, f] of Object.entries(figs)) bilder[i] = await sprechBildOrt(cfg, f, ort);
      const gruenDatei = {};
      if (dyn) for (const [i, b] of Object.entries(bilder)) { const fp = path.join(VDIR, `v${id}-g${i}-${Date.now()}.jpg`); fs.writeFileSync(fp, b); tmp.push(fp); gruenDatei[i] = fp; }
      // Hintergrundbilder schon mal parallel erzeugen (höchstens 4 gleichzeitig)
      const bgListen = zeilenB.map(() => []);
      const quelle = ['ki', 'clips', 'mix'].includes(opts.quelle) ? opts.quelle : 'ki';
      const mitClips = dyn && !!cfg.pexelsKey && quelle !== 'ki', genutzt = new Set();
      const bgJobs = dyn ? zeilenB.flatMap((z, k) => { const bl = arr(z.bilder), cl = arr(z.clips), n = Math.max(1, Math.min(3, Math.max(bl.length, cl.length)));
        return Array.from({ length: n }, (_, i) => { const clip = mitClips && cl.length > 0 && (quelle === 'clips' || (k + i) % 2 === 1);
          return { k, idee: clip ? cl[i % cl.length] : (bl[i % Math.max(1, bl.length)] || cl[i % Math.max(1, cl.length)] || z.text), clip, bild: bl[i % Math.max(1, bl.length)] || z.text }; }); }) : [];
      let bgNext = 0;
      const bgWorker = async () => { while (bgNext < bgJobs.length) { const j = bgJobs[bgNext++];
        let f = j.clip ? await pexelsClip(cfg, j.idee, genutzt, tmp, `v${id}z${j.k}`) : null;
        if (!f) { const b = await bgBild(cfg, j.bild, tmp, `v${id}z${j.k}`); if (b) f = { file: b, video: false }; }
        if (f) bgListen[j.k].push(f); } };
      const bgFertig = Promise.all(Array.from({ length: Math.min(4, bgJobs.length) }, bgWorker));
      const sprechDauer = new Array(zeilen.length).fill(0);
      // Zeilen parallel sprechen und animieren (alle gleichzeitig, höchstens 8)
      const clips = new Array(zeilen.length);
      let next = 0;
      const worker = async () => { while (next < zeilen.length) { const k = next++, z = zeilen[k], f = figs[z.wer];
        if (!f) throw new AiError(400, `Zeile ${k + 1}: unbekannte Figur.`);
        const sp = await falSpeech(cfg, stOf(f).voiceId, z.text);
        if (dyn) { const mp = path.join(VDIR, `v${id}-s${k}-${Date.now()}.mp3`); fs.writeFileSync(mp, sp.buf); tmp.push(mp); sprechDauer[k] = (await dauerVon(mp)) || sp.sekunden || 0; }
        const vid = await falTalkingVideo(cfg, bilder[z.wer], sp.url, `The character talks naturally and expressively straight into the camera like in a lively social media video: real facial expressions, eyebrows, small head movements and natural hand gestures, smiling and reacting to what is said. Perfectly realistic lip sync. Keep the exact look of the character and the ${ort === 'gruen' ? 'plain flat bright green background (it must stay pure green, nothing appears on it)' : ort === 'kaefig' ? 'MMA cage with red and white spotlights' : 'black studio with red accent light'}. The camera stays still.`);
        const file = path.join(VDIR, `v${id}-z${k}-${Date.now()}.mp4`); fs.writeFileSync(file, vid.buf); tmp.push(file); clips[k] = file; } };
      await Promise.all(Array.from({ length: Math.min(8, zeilen.length) }, worker));
      await bgFertig;
      if (!dyn) {
        for (let k = 1; k < clips.length; k += 2) {
          const out = path.join(VDIR, `v${id}-n${k}-${Date.now()}.mp4`);
          if (await ffmpeg(['-i', clips[k], '-vf', 'crop=iw*0.84:ih*0.84:(iw-iw*0.84)/2:ih*0.06,scale=720:1280,setsar=1', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'copy', out])) { tmp.push(out); clips[k] = out; }
        }
      }
      if (dyn) {
        // Zeilen mit Hintergründen zusammensetzen; ohne Bild bleibt nur das Käfig-Licht als Ersatz (Farbfläche)
        for (let k = 0; k < clips.length; k++) {
          let liste = bgListen[k];
          if (!liste.length) liste = bgListen.flat().slice(0, 1);
          if (!liste.length) continue; // kein einziges Bild: Zeile bleibt Green Screen – unten wird darum ein Hinweis gesetzt
          const out = path.join(VDIR, `v${id}-d${k}-${Date.now()}.mp4`);
          const sprecher = zeilen[k].wer, anderer = ids.find(i => i !== sprecher);
          if (await dynZeile(clips[k], sprechDauer[k], liste, out, { nah: k % 2 === 1, k0: k, rechts: sprecher === ids[0], zuhoerer: anderer && gruenDatei[anderer] ? gruenDatei[anderer] : null, einblendung: zeilenB[k].einblendung || '', tmp })) { tmp.push(out); clips[k] = out; }
          else console.warn(`Zeile ${k + 1}: Zusammensetzen fehlgeschlagen`);
        }
        if (!bgListen.flat().length) var hinweis = 'Die Hintergrundbilder konnten nicht erstellt werden – bitte „Neu erstellen“ tippen.';
      }
      const outFile = `v${id}-${Date.now()}.mp4`;
      let ut = 'null';
      if (opts.untertitel !== false) {
        const tl = []; let t0 = 0;
        for (let k = 0; k < clips.length; k++) { const d = (await dauerVon(clips[k])) || 3; tl.push({ start: t0 + 0.1, ende: t0 + d - 0.2, text: zeilen[k].text, farbe: zeilen[k].wer === ids[0] ? 'white' : '0xFFD6D6' }); t0 += d; }
        ut = untertitelFilter(tl, VDIR, tmp);
      }
      const ok = await clipsZuVideo(clips, path.join(VDIR, outFile), ut);
      if (!ok) throw new AiError(502, 'Die Clips konnten nicht zusammengeschnitten werden (ffmpeg).');
      await mitKnall(outFile, opts, tmp);
      if (v.file) fs.rm(path.join(VDIR, path.basename(v.file)), () => {});
      db.prepare(`UPDATE figur_videos SET file = ?, state = 'fertig', note = ?, version = version + 1 WHERE id = ?`).run(outFile, typeof hinweis === 'string' ? hinweis : '', id);
    } catch (e) { console.warn(`Duo-Video ${id}:`, e.message); db.prepare(`UPDATE figur_videos SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 500), id); }
    finally { tmp.forEach(f => fs.rm(f, () => {})); videoBusy.delete(id); }
  }

  route('POST', '/api/figuren/:id/stimmen', async (req, res, u, p) => {
    needUser(u); needKeys();
    if (!aiConfig().falKey) throw new HttpError(400, 'Für Stimmen braucht es den fal.ai-Schlüssel (unter „KI“).');
    const f = getF(Number(p.id)), b = await readJson(req), st = stOf(f);
    if (st.laeuft) throw new HttpError(409, 'Die Stimmen werden gerade schon erstellt.');
    st.laeuft = true; st.fehler = ''; setSt(f.id, st);
    stimmenMachen(f.id, str(b.wunsch, 300));
    return out(getF(f.id));
  });
  route('POST', '/api/figuren/:id/stimme-waehlen', async (req, res, u, p) => {
    needUser(u);
    const f = getF(Number(p.id)), b = await readJson(req), st = stOf(f), k = arr(st.kandidaten)[Number(b.nr)];
    if (!k) throw new HttpError(404, 'Diese Stimme gibt es nicht mehr. Bitte neu erstellen.');
    let probe;
    try { probe = (await falSpeech(aiConfig(), k.voiceId, k.probe_de || 'Hallo, ich bin es.')).buf; }
    catch (e) { throw new HttpError(e.status === 402 ? 402 : 502, 'Die Stimme konnte nicht übernommen werden: ' + e.message); }
    const file = `f${f.id}-voice-${Date.now()}.mp3`;
    fs.writeFileSync(path.join(VDIR, file), probe);
    if (st.probe) fs.rm(path.join(VDIR, st.probe), () => {});
    for (const x of arr(st.kandidaten)) if (x.probe) fs.rm(path.join(VDIR, x.probe), () => {});
    setSt(f.id, { voiceId: k.voiceId, kurz: k.kurz, probe: file, at: new Date().toISOString() });
    return out(getF(f.id));
  });
  route('GET', '/api/figur-stimme/:id', (req, res, u, p) => {
    needUser(u);
    const st = stOf(getF(Number(p.id))), nr = new URL(req.url, 'http://x').searchParams.get('k');
    const name = nr !== null ? arr(st.kandidaten)[Number(nr)]?.probe : st.probe, file = name && path.join(VDIR, path.basename(name));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Keine Stimmprobe');
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  });
  route('POST', '/api/figuren/:id/sprechbild', async (req, res, u, p) => {
    needUser(u); needKeys();
    const f = getF(Number(p.id));
    await sprechBild(aiConfig(), f, true).catch(e => { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message); });
    return out(getF(f.id));
  });
  route('GET', '/api/figur-sprechbild/:id', (req, res, u, p) => {
    needUser(u);
    const f = getF(Number(p.id)), file = f.sprech_file && path.join(DIR, path.basename(f.sprech_file));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  });

  // Hintergrund der App: beide Figuren auf reinem Weiß (wird in der Oberfläche blass und transparent gezeigt)
  let bgLaeuft = false;
  route('GET', '/api/figuren-hintergrund/status', (req, res, u) => { needUser(u); const k = kvGet('hintergrund'); return { has: !!(k && readFile(k.v)), laeuft: bgLaeuft }; });
  // Eigenes App-Symbol für den Home-Bildschirm (öffentlich abrufbar, sonst das Standard-Symbol)
  route('GET', '/api/app-icon/:id', (req, res, u, p) => {
    const n = [180, 192, 512].includes(Number(p.id)) ? Number(p.id) : 180, eigen = path.join(DIR, `app-icon-${n}.png`);
    const file = fs.existsSync(eigen) ? eigen : path.join(__dirname, 'public', `icon-${n}.png`);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  route('POST', '/api/app-icon', async (req, res, u) => {
    needUser(u);
    const b = await readJson(req, 4e6);
    if (b.standard) { for (const n of [180, 192, 512]) fs.rm(path.join(DIR, `app-icon-${n}.png`), () => {}); return { ok: true }; }
    const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.bild || ''));
    if (!m) throw new HttpError(400, 'Bitte ein Bild (JPG oder PNG) schicken.');
    const src = path.join(DIR, `app-icon-src-${Date.now()}.${m[1] === 'png' ? 'png' : 'jpg'}`);
    fs.writeFileSync(src, Buffer.from(m[2], 'base64'));
    try {
      for (const n of [180, 192, 512]) {
        const ok = await ffmpeg(['-i', src, '-vf', `crop='min(iw,ih)':'min(iw,ih)',scale=${n}:${n}:flags=lanczos`, '-frames:v', '1', path.join(DIR, `app-icon-${n}.png`)]);
        if (!ok) throw new HttpError(400, 'Das Bild konnte nicht verarbeitet werden.');
      }
    } finally { fs.rm(src, () => {}); }
    return { ok: true };
  });
  // ---------- Marke: Merch-Entwürfe, Spruch-Ideen, Gründungs-Checkliste ----------
  db.exec(`CREATE TABLE IF NOT EXISTS marke_designs (id INTEGER PRIMARY KEY AUTOINCREMENT, produkt TEXT NOT NULL, motiv TEXT NOT NULL, spruch TEXT NOT NULL DEFAULT '', farbe TEXT NOT NULL DEFAULT '', wunsch TEXT NOT NULL DEFAULT '',
    file TEXT, state TEXT NOT NULL DEFAULT 'laeuft', note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.prepare(`UPDATE marke_designs SET state = 'fehler', note = 'Der Server wurde neu gestartet – bitte „Neu“ tippen.' WHERE state = 'laeuft'`).run();
  const PRODUKTE = {
    shirt: 'a T-shirt', hoodie: 'a hoodie', cap: 'a baseball cap with the design embroidered on the front panel', tank: 'a gym tank top',
    rashguard: 'a long-sleeve MMA rashguard with an all-over sublimation print', shorts: 'MMA fight shorts with the design printed on the leg',
    handschuhe: 'a pair of MMA training gloves (open fingers) with the design printed on the back of the hand', mundschutz: 'a sports mouthguard with its case, the logo on the case',
    sticker: 'a die-cut vinyl sticker', logo: 'LOGO' };
  const FARBEN = { schwarz: 'black', weiss: 'white', rot: 'blood red' };
  const mOut = d => { const { file, ...rest } = d; return { ...rest, has_image: !!file }; };
  const getM = id => { const d = db.prepare('SELECT * FROM marke_designs WHERE id = ?').get(id); if (!d) throw new HttpError(404, 'Entwurf nicht gefunden'); return d; };
  async function designMachen(id) {
    const d = getM(id), cfg = aiConfig();
    try {
      const figs = db.prepare('SELECT * FROM figuren WHERE file IS NOT NULL ORDER BY id ASC LIMIT 2').all();
      const maskott = d.produkt === 'logo' && ['rocco', 'mila'].includes(d.motiv) ? figs[d.motiv === 'mila' ? 1 : 0] : null;
      const LOGO_REF = path.join(__dirname, 'public', 'brand', 'logo-ref.jpg');
      const logoRef = d.produkt !== 'logo' && d.motiv === 'logo' && fs.existsSync(LOGO_REF) ? fs.readFileSync(LOGO_REF) : null;
      const refs = d.motiv === 'figuren' ? figs.map(f => readFile(f.file)).filter(Boolean) : maskott ? [readFile(maskott.file)].filter(Boolean) : logoRef ? [logoRef] : [];
      const maskText = maskott ? ` MASCOT: the character from input image 1 (${parse(maskott.profil_json, {}).name || maskott.name}) as a bold street-art / graffiti mascot – head and shoulders, same face, beard, ears, hair, tattoos and expression style, thick black outlines, flat colours, aggressive but likeable, integrated with the lettering like a sports-team mascot logo.` : '';
      const spruch = d.spruch.replace(/["“”„]/g, '').slice(0, 60);
      const motiv = d.motiv === 'figuren' ? `a bold graphic print of the two cartoon characters from the input images (${figs.map(f => parse(f.profil_json, {}).name || f.name).join(' and ')}), stylised like a fight poster, same faces, tattoos and outfits${spruch ? `, with the words "${spruch}" in big bold condensed letters` : ''}`
        : d.motiv === 'logo' ? (logoRef ? 'EXACTLY the brand logo from input image 1 – the graffiti lettering "FAUST & GLAMOUR" with dripping white letters, black outlines, the crown and the blood-red splatter. Reproduce it faithfully as a printed graphic, same letters, same layout, do not redesign it' : 'the brand logo: a bold monogram "F&G" combined with a clenched fist and a small crown, plus the wordmark "FAUST & GLAMOUR" in a heavy condensed fight-poster typeface')
        : `the words "${spruch || 'FAUST & GLAMOUR'}" in big bold condensed fight-poster letters`;
      const look = 'Brand look: black, white and blood red, a few small blood-splatter accents, raw fight-poster energy, clean and premium – like a modern MMA streetwear brand.';
      const prompt = d.produkt === 'logo'
        ? `A professional logo design for the MMA and fitness brand "FAUST & GLAMOUR" on a plain white background, centred, vector style, flat colours (black, white, blood red), crisp edges, no mockup.${maskText} ${d.wunsch ? `THE DESIGN (follow this exactly, it is the main idea): ${d.wunsch}. Spell the brand name exactly "FAUST & GLAMOUR".` : `Show ${motiv}.`} It must work small and in one colour (for gloves, mouthguards, caps). Original design, no resemblance to existing brands or logos. No other text than the brand name, no watermark.`
        : `Professional e-commerce product photo of ${PRODUKTE[d.produkt] || PRODUKTE.shirt} in ${FARBEN[d.farbe] || 'black'}, on a clean light grey studio background, soft even light, the whole product visible. The print/design: ${motiv}. ${look}${d.wunsch ? ' Wish: ' + d.wunsch : ''} Original design, no existing brand logos, no other text than named, no watermark.`;
      const buf = cfg.falKey ? await falImage(cfg, prompt, refs, 'high', 2, d.produkt === 'logo' ? '1:1' : '4:5') : await image(cfg, prompt, refs, 'high');
      const file = `m${id}-${Date.now()}.jpg`;
      fs.writeFileSync(path.join(DIR, file), buf);
      if (d.file) fs.rm(path.join(DIR, path.basename(d.file)), () => {});
      db.prepare(`UPDATE marke_designs SET file = ?, state = 'fertig', note = '', version = version + 1 WHERE id = ?`).run(file, id);
    } catch (e) { db.prepare(`UPDATE marke_designs SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 400), id); }
  }
  route('GET', '/api/marke-designs', (req, res, u) => { needUser(u); return db.prepare('SELECT * FROM marke_designs ORDER BY id DESC LIMIT 80').all().map(mOut); });
  route('POST', '/api/marke-designs', async (req, res, u) => {
    needUser(u); needKeys();
    const b = await readJson(req), produkt = PRODUKTE[b.produkt] ? b.produkt : 'shirt', motiv = ['spruch', 'logo', 'figuren'].includes(b.motiv) ? b.motiv : 'spruch';
    const lm = ['logo', 'rocco', 'mila'].includes(b.motiv) ? b.motiv : 'logo';
    const r = db.prepare('INSERT INTO marke_designs (produkt, motiv, spruch, farbe, wunsch) VALUES (?, ?, ?, ?, ?)').run(produkt, produkt === 'logo' ? lm : motiv, str(b.spruch, 60), FARBEN[b.farbe] ? b.farbe : 'schwarz', str(b.wunsch, 400));
    const id = Number(r.lastInsertRowid); designMachen(id); return mOut(getM(id));
  });
  route('POST', '/api/marke-designs/:id/neu', async (req, res, u, p) => { needUser(u); needKeys(); const d = getM(Number(p.id)); db.prepare(`UPDATE marke_designs SET state = 'laeuft', note = '' WHERE id = ?`).run(d.id); designMachen(d.id); return mOut(getM(d.id)); });
  route('DELETE', '/api/marke-designs/:id', (req, res, u, p) => { needUser(u); const d = getM(Number(p.id)); if (d.file) fs.rm(path.join(DIR, path.basename(d.file)), () => {}); db.prepare('DELETE FROM marke_designs WHERE id = ?').run(d.id); return { ok: true }; });
  route('GET', '/api/marke-design/:id', (req, res, u, p) => {
    needUser(u);
    const d = getM(Number(p.id)), file = d.file && path.join(DIR, path.basename(d.file));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  });
  const SPRUCH_TOOL = { name: 'sprueche', description: 'Spruch-Ideen speichern.', input_schema: { type: 'object', required: ['sprueche'], properties: { sprueche: { type: 'array', minItems: 8, maxItems: 14, items: { type: 'string', description: 'Kurzer Merch-Spruch auf Deutsch, höchstens 5 Wörter' } } } } };
  route('GET', '/api/marke-sprueche', (req, res, u) => { needUser(u); const k = kvGet('marke_sprueche'); return k ? JSON.parse(k.v) : []; });
  route('POST', '/api/marke-sprueche', async (req, res, u) => {
    needUser(u); needKeys();
    const figs = db.prepare('SELECT profil_json, name FROM figuren ORDER BY id ASC LIMIT 2').all().map(f => { const pr = parse(f.profil_json, {}); return `${pr.name || f.name}: ${pr.persoenlichkeit || ''} Spruch: „${pr.catchphrase || ''}“`; }).join('\n');
    const zeilen = db.prepare(`SELECT zeilen_json FROM figur_videos WHERE state = 'fertig' ORDER BY id DESC LIMIT 6`).all().flatMap(r => parse(r.zeilen_json, []).map(z => z.text)).slice(0, 30).join(' | ');
    const i = await askToolHttp(aiConfig(), 'Du bist Texter für eine deutsche MMA-Streetwear-Marke „Faust & Glamour“ (Duo: er kämpft, sie glänzt). Schreib kurze, freche, druckbare Sprüche für Shirts, Hoodies und Caps: höchstens 5 Wörter, deutsch, mit Kampfsport-Bezug und Augenzwinkern, gut lesbar auf Brust oder Rücken. Keine Namen echter Personen, Ligen oder Marken, keine Songtexte oder bekannten geschützten Slogans, nichts Beleidigendes. Speichere mit „sprueche“.',
      `Figuren:\n${figs}\n${zeilen ? `Sätze aus ihren Videos (gern aufgreifen):\n${zeilen}` : ''}`, SPRUCH_TOOL, 1500);
    const liste = arr(i.sprueche).map(x => s(String(x), 60)).filter(Boolean).slice(0, 14);
    kvSet('marke_sprueche', JSON.stringify(liste));
    return liste;
  });
  route('GET', '/api/marke-check', (req, res, u) => { needUser(u); const k = kvGet('marke_check'); return k ? JSON.parse(k.v) : {}; });
  route('PUT', '/api/marke-check', async (req, res, u) => { needUser(u); const b = await readJson(req), alt = kvGet('marke_check'), c = alt ? JSON.parse(alt.v) : {}; if (typeof b.key === 'string' && b.key.length < 40) c[b.key] = !!b.done; kvSet('marke_check', JSON.stringify(c)); return c; });

  // Bild für das Menü: neuestes Profilbild (1:1) der beiden, sonst das Hintergrundbild
  route('GET', '/api/figuren-avatar', (req, res, u) => {
    needUser(u);
    const b = db.prepare(`SELECT file FROM figur_bilder WHERE format = '1:1' AND file IS NOT NULL ORDER BY id DESC LIMIT 1`).get(), k = kvGet('hintergrund');
    const file = [b && b.file, k && k.v].filter(Boolean).map(f => path.join(DIR, path.basename(f))).find(f => fs.existsSync(f));
    if (!file) throw new HttpError(404, 'Noch kein Bild');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' });
    fs.createReadStream(file).pipe(res);
  });
  route('GET', '/api/figuren-hintergrund', (req, res, u) => {
    needUser(u);
    const k = kvGet('hintergrund'), file = k && path.join(DIR, path.basename(k.v));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Kein Hintergrund');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-cache' });
    fs.createReadStream(file).pipe(res);
  });
  route('POST', '/api/figuren-hintergrund', async (req, res, u) => {
    needUser(u); needKeys();
    if (bgLaeuft) return { laeuft: true };
    const figs = db.prepare('SELECT * FROM figuren WHERE file IS NOT NULL ORDER BY id ASC LIMIT 2').all();
    if (figs.length < 2) throw new HttpError(400, 'Dafür braucht es zwei fertige Figuren.');
    bgLaeuft = true;
    (async () => {
      try {
        const cfg = aiConfig(), pr = figs.map(f => parse(f.profil_json, {})), name = k => pr[k].name || figs[k].name;
        const prompt = `Input image 1 is the character sheet of ${name(0)}, input image 2 is the character sheet of ${name(1)}. Create ONE single vertical image (9:16) of exactly these two characters – identical faces, hair, bodies, tattoos, clothes and colours as on their sheets.
They stand back to back, full body, ${name(0)} on the left and ${name(1)} on the right, arms crossed, confident and cool, looking towards the viewer – like a fight poster.
Background: PURE plain white (#ffffff), nothing else – no floor, no shadow, no scenery, no frame.
Style: ${pr[0].stil_en || 'high-end 3D animated feature film look'}. No text, no letters, no logos, no watermark.`;
        const buf = cfg.falKey ? await falImage(cfg, prompt, figs.map(f => readFile(f.file)), 'high', 2, '9:16') : await image(cfg, prompt, figs.map(f => readFile(f.file)), 'high');
        const file = `bg-${Date.now()}.jpg`, alt = kvGet('hintergrund');
        fs.writeFileSync(path.join(DIR, file), buf);
        if (alt) fs.rm(path.join(DIR, path.basename(alt.v)), () => {});
        kvSet('hintergrund', file);
      } catch (e) { console.warn('Hintergrund:', e.message); }
      bgLaeuft = false;
    })();
    return { laeuft: true };
  });

  route('GET', '/api/figuren-videos', (req, res, u) => { needUser(u); return db.prepare('SELECT * FROM figur_videos ORDER BY id DESC LIMIT 60').all().map(vOut); });
  // Skripte im Hintergrund schreiben: Platzhalter (state 'schreibt') sofort anlegen, die Seite fragt nach
  db.prepare(`UPDATE figur_videos SET state = 'schreibfehler', note = 'Der Server wurde neu gestartet – bitte noch einmal.' WHERE state = 'schreibt'`).run();
  route('POST', '/api/figuren-videos', async (req, res, u) => {
    needUser(u); needKeys();
    const b = await readJson(req), ids0 = arr(b.ids).map(Number).filter(Boolean).slice(0, 3);
    if (!ids0.length) throw new HttpError(400, 'Bitte mindestens eine Figur auswählen.');
    ids0.forEach(getF);
    if (db.prepare(`SELECT id FROM figur_videos WHERE state = 'schreibt'`).get()) throw new HttpError(409, 'Claude schreibt gerade schon Skripte – die erscheinen gleich oben auf der Startseite.');
    db.prepare(`DELETE FROM figur_videos WHERE state = 'schreibfehler'`).run();
    const art0 = ARTEN[b.art] ? b.art : 'vorstellung', titel0 = str(b.radar && b.radar.titel, 160) || str(b.thema, 160) || ({ news: 'MMA-News', trend: 'Trend-Format', vorstellung: 'Vorstellung', mythos: 'Mythos-Check', rekord: 'Rekord-Story' }[art0] || 'Freies Thema');
    const ph = db.prepare(`INSERT INTO figur_videos (figur_ids, art, thema, zeilen_json, caption, hashtags, state, version, titel, dauer) VALUES (?, ?, ?, '[]', '', '[]', 'schreibt', ?, ?, ?)`)
      .run(JSON.stringify(ids0), art0, str(b.thema, 400), Math.floor(Date.now() / 1000), titel0, Number(b.dauer) || 20);
    const phId = Number(ph.lastInsertRowid);
    skripteSchreiben(b).then(() => db.prepare('DELETE FROM figur_videos WHERE id = ?').run(phId))
      .catch(e => { console.warn('Skripte:', e.message); db.prepare(`UPDATE figur_videos SET state = 'schreibfehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 400), phId); });
    return vOut(getV(phId));
  });
  // ---------- Viral-Check: Skript bewerten und gezielt verbessern ----------
  const CHECK_TOOL = { name: 'check', description: 'Bewertung speichern.', input_schema: { type: 'object', required: ['hook', 'spannung', 'tempo', 'ende', 'schwaeche', 'tipp'], properties: {
    hook: { type: 'integer', minimum: 0, maximum: 10, description: 'Packt die erste Zeile in 2 Sekunden? (kurz, steil, Rätsel/Zahl/Konflikt)' },
    spannung: { type: 'integer', minimum: 0, maximum: 10, description: 'Offenes Rätsel, das erst am Ende aufgelöst wird; steigende Fakten' },
    tempo: { type: 'integer', minimum: 0, maximum: 10, description: 'Jede Zeile neue harte Info, keine Füllsätze, kurze Sätze' },
    ende: { type: 'integer', minimum: 0, maximum: 10, description: 'Auflösung + Pointe, Loop zurück zum Anfang, reizt zum Kommentieren' },
    staerke: { type: 'string', description: 'Ein Satz: was am besten ist' },
    schwaeche: { type: 'string', description: 'Ein Satz: die größte Schwachstelle, konkret mit Zeilennummer' },
    tipp: { type: 'string', description: 'Ein Satz: die eine Änderung, die am meisten bringt' } } } };
  const VERB_TOOL = { name: 'skript', description: 'Verbessertes Skript speichern.', input_schema: { type: 'object', required: ['zeilen'], properties: {
    hook_text: { type: 'string' }, zeilen: { type: 'array', items: { type: 'object', required: ['wer', 'text'], properties: { wer: { type: 'string' }, text: { type: 'string' }, bilder: { type: 'array', items: { type: 'string' } }, clips: { type: 'array', items: { type: 'string' } } } } } } } };
  const CHECK_SYS = 'Du bist ein strenger Short-Video-Stratege für TikTok/Instagram Reels (deutsche Kampfsport-Nische). Bewerte das Skript ehrlich und streng – 10 nur, wenn es wirklich nicht besser geht. Kriterien: Hook in den ersten 2 Sekunden, offenes Rätsel mit Auflösung am Ende, harte Fakten ohne Füllsätze, Pointe aus der Reibung Mila (frech) / Rocco (trocken), Loop-Ende, das zurück zum Anfang führt. Speichere mit „check“.';
  const skriptText = (v, namen) => parse(v.zeilen_json, []).map((z, k) => `${k + 1}. ${namen[z.wer] || '?'}: ${z.text}`).join('\n');
  const namenVon = v => Object.fromEntries(parse(v.figur_ids, []).map(i => { const f = getF(i); return [i, parse(f.profil_json, {}).name || f.name]; }));
  async function viralCheck(id) {
    const v = getV(id), namen = namenVon(v), o = parse(v.opts_json, {});
    const c = await askTool(aiConfig(), CHECK_SYS, `Schlagzeile: ${o.hook || '-'}\nSkript:\n${skriptText(v, namen)}`, CHECK_TOOL, 1200);
    const n = x => Math.max(0, Math.min(10, Math.round(Number(x) || 0)));
    const check = { hook: n(c.hook), spannung: n(c.spannung), tempo: n(c.tempo), ende: n(c.ende), staerke: s(c.staerke, 300), schwaeche: s(c.schwaeche, 300), tipp: s(c.tipp, 300) };
    check.gesamt = Math.round((check.hook * 1.5 + check.spannung + check.tempo + check.ende) / 4.5 * 10) / 10;
    const o2 = parse(getV(id).opts_json, {}); o2.check = check;
    db.prepare('UPDATE figur_videos SET opts_json = ? WHERE id = ?').run(JSON.stringify(o2), id);
    return check;
  }
  route('POST', '/api/figuren-videos/:id/check', async (req, res, u, p) => {
    needUser(u); needKeys(); const v = getV(Number(p.id));
    try { await viralCheck(v.id); } catch (e) { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message); }
    return vOut(getV(v.id));
  });
  route('POST', '/api/figuren-videos/:id/verbessern', async (req, res, u, p) => {
    needUser(u); needKeys();
    const v = getV(Number(p.id)), ids = parse(v.figur_ids, []), namen = namenVon(v), o = parse(v.opts_json, {});
    if (v.state !== 'vorschlag') throw new HttpError(409, 'Nur Vorschläge können verbessert werden.');
    try {
      const check = o.check || await viralCheck(v.id);
      const i = await askTool(aiConfig(), `${CHECK_SYS.replace('Speichere mit „check“.', '')} Jetzt verbesserst du das Skript: behebe vor allem die genannte Schwachstelle, setze den Tipp um, behalte Thema, Fakten, Länge (±10 %) und die Sprecher-Verteilung. Erfinde keine neuen Fakten. Liefere je Zeile auch 1–3 „bilder“ (Englisch, je ein Satz) und 1–3 „clips“ (Stock-Suchbegriffe, Englisch, 2–4 Wörter). Bei „wer“ genau einen dieser Namen: ${Object.values(namen).join(', ')}. Speichere mit „skript“.`,
        `Schlagzeile: ${o.hook || '-'}\nSkript:\n${skriptText(v, namen)}\n\nBewertung: Hook ${check.hook}, Spannung ${check.spannung}, Tempo ${check.tempo}, Ende ${check.ende}.\nSchwachstelle: ${check.schwaeche}\nTipp: ${check.tipp}`, VERB_TOOL, 6000);
      const nl = Object.entries(namen);
      const zeilen = arr(i.zeilen).map(z => { const w = String(z.wer || '').toLowerCase().trim(); const t = nl.find(([, n]) => n.toLowerCase() === w) || nl.find(([, n]) => w && n.toLowerCase().split(/\s+/)[0] === w.split(/\s+/)[0]) || nl[0];
        return { wer: Number(t[0]), text: s(z.text, 300), bilder: arr(z.bilder).map(x => s(String(x), 300)).filter(Boolean).slice(0, 3), clips: arr(z.clips).map(x => s(String(x), 60)).filter(Boolean).slice(0, 3) }; }).filter(z => z.text).slice(0, 14);
      if (zeilen.length < 2) throw new AiError(502, 'Die KI hat kein verbessertes Skript geliefert. Bitte noch einmal.');
      const o2 = parse(getV(v.id).opts_json, {}); if (i.hook_text) o2.hook = s(i.hook_text, 60).toUpperCase(); delete o2.check; o2.verbessert = (o2.verbessert || 0) + 1;
      db.prepare('UPDATE figur_videos SET zeilen_json = ?, opts_json = ? WHERE id = ?').run(JSON.stringify(zeilen), JSON.stringify(o2), v.id);
      await viralCheck(v.id).catch(() => {});
    } catch (e) { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message); }
    return vOut(getV(v.id));
  });

  async function skripteSchreiben(b) {
    const ids = arr(b.ids).map(Number).filter(Boolean).slice(0, 3), art = ARTEN[b.art] ? b.art : 'vorstellung', thema = str(b.thema, 400);
    const dauer = [10, 15, 20, 30, 45].includes(Number(b.dauer)) ? Number(b.dauer) : 15, woerter = Math.round(dauer * 2.5);
    if (!ids.length) throw new HttpError(400, 'Bitte mindestens eine Figur auswählen.');
    const figs = ids.map(getF), namen = figs.map(f => parse(f.profil_json, {}).name || f.name);
    const info = figs.map(f => { const pr = parse(f.profil_json, {}); return `${pr.name || f.name}: ${pr.kurz || ''} Persönlichkeit: ${pr.persoenlichkeit || ''} Spruch: „${pr.catchphrase || ''}“`; }).join('\n');
    const alt = db.prepare(`SELECT thema, titel, zeilen_json FROM figur_videos ORDER BY id DESC LIMIT 20`).all().map(r => r.titel || r.thema || (parse(r.zeilen_json, [])[0]?.text || '').slice(0, 60)).filter(Boolean);
    let rech = null;
    const radar = b.radar && typeof b.radar === 'object' ? { titel: str(b.radar.titel, 160), kurz: str(b.radar.kurz, 700), datum: str(b.radar.datum, 40), quelle: str(b.radar.quelle, 80), url: str(b.radar.url, 400) } : null;
    if (art === 'news' || art === 'trend') rech = await mmaRecherche(aiConfig());
    const USER_SYS = `Du schreibst kurze, virale Dialog-Reels (TikTok/Instagram) auf Deutsch für erfundene, offen als KI gekennzeichnete Figuren des Kampfsport- und Fitness-Kanals „Faust & Glamour“ (Instagram/TikTok: @faustundglamour). Den Kanalnamen nur nennen, wo es natürlich passt (Vorstellung, Abschluss „Folgt Faust & Glamour“), nicht in jedem Skript.
FORMAT: Infotainment, KEIN Talk. Die beiden stehen vorne, hinter ihnen laufen im Sekundentakt Bilder zu genau dem, was gesagt wird. Darum: jede Zeile liefert eine harte, konkrete Info – eine Zahl, ein Name, eine Technik, ein Ergebnis, ein Vorher-Nachher, ein Insider-Fakt. Keine Smalltalk-Zeilen, kein „Ach komm“, kein Lachen als Füller, keine Wiederholungen. Mila stellt kurze, knackige Fragen oder Überleitungen (höchstens 8 Wörter: „Und dann?“, „Wie viel genau?“, „Warum ist das so krass?“), Rocco liefert die Fakten in kurzen, dichten Sätzen – gern auch mal umgedreht. Spannungsbogen: Hook → Fakten, die sich steigern → Auflösung oder Pointe. Schreibe so, dass zu jedem Satz ein konkretes Bild passt (für das Feld „bilder“).
RÄTSEL: In den ersten 2 Sekunden wird eine offene Frage oder ein Rätsel aufgemacht („Warum hat er 4 Kilo in 24 Stunden verloren?“), das ERST in der letzten oder vorletzten Zeile aufgelöst wird – vorher Spannung aufbauen, nicht vorher verraten.
LOOP: Der letzte Satz führt nahtlos zurück zum ersten (z. B. endet mit einem Satzanfang oder einer Frage, auf die die erste Zeile passt), damit das Video beim Wiederholen wie ein Kreis wirkt.
ROLLEN: Mila ist frech, neugierig und schlagfertig, Rocco trocken, knallhart und wortkarg. Mindestens eine Pointe pro Video entsteht aus genau dieser Reibung – kurz, nicht albern.
HOOK – das Wichtigste: Das Video muss ab Sekunde 1 knallen, sonst wischen die Leute weg. Die ERSTE Zeile: höchstens 8 Wörter, sofort mitten rein – keine Begrüßung, kein „Hey Leute“, kein „Heute reden wir über“. Nutze eines davon: eine steile Behauptung („Das war der dreckigste Sieg des Jahres.“), eine Zahl, die schockt, einen Streit zwischen den beiden („Sag das nochmal, Schatz.“), eine Frage, die man beantworten MUSS, oder ein offenes Rätsel, das erst am Ende aufgelöst wird. Danach Tempo: jede Zeile bringt etwas Neues, keine Füllsätze. Am Ende eine Pointe oder eine Frage, die zum Kommentieren zwingt („Wer hat recht? Schreibt’s in die Kommentare.“). Halte die vorgegebene Länge genau ein. Jede Figur bleibt in ihrem Charakter und nutzt ihren Spruch, wenn es passt. Witzig, schnell, echt, professionell. Keine Heilversprechen, keine erfundenen Fakten. Speichere drei verschiedene Varianten mit „dialog“.`;
    const USER_TXT = `Figuren:\n${info}\n${ARTEN[art]}\n${radar ? `\nALLE 3 VARIANTEN DREHEN SICH UM DIESES THEMA (verschiedene Blickwinkel, nur diese Fakten): ${radar.titel} (${radar.datum}) – ${radar.kurz} [Quelle: ${radar.quelle}]\n` : ''}${rech ? `\nRECHERCHE vom ${rech.heute} (nur daraus Fakten nehmen):\n${rech.text}\n\n` : ''}LÄNGE: ca. ${dauer} Sekunden = insgesamt ${woerter - 5}–${woerter + 5} Wörter pro Skript, ${Math.max(3, Math.min(14, Math.round(dauer / 3.2)))} Zeilen (±2).\n${thema ? `Thema/Wunsch: ${thema}\n` : ''}${alt.length ? `Schon gemacht (nicht wiederholen): ${alt.join(' | ')}\n` : ''}Bei „wer“ genau einen dieser Namen: ${namen.join(', ')}.`;
    const jsonOder = x => { if (typeof x !== 'string') return x; try { return JSON.parse(x); } catch { return []; } };
    const lies = i => arr(jsonOder(i && i.skripte)).map(sk => ({ ...sk, zeilen: arr(jsonOder(sk && sk.zeilen)).map(z => typeof z === 'string' ? { wer: (z.split(':')[0] || '').trim(), text: z.split(':').slice(1).join(':').trim() || z } : z) })).filter(sk => sk.zeilen.some(z => z && z.text));
    let i = {}, skripte = [];
    for (let versuch = 0; versuch < 2 && !skripte.length; versuch++) {
      i = await askTool(aiConfig(), USER_SYS, USER_TXT, DIALOG_TOOL, 8000);
      skripte = lies(i);
      if (!skripte.length) console.warn('Skripte leer, Antwort:', JSON.stringify(i).slice(0, 400));
    }
    const gruppe = Date.now(), neu = [];
    db.prepare(`DELETE FROM figur_videos WHERE state = 'vorschlag'`).run();
    for (const sk of skripte.slice(0, 3)) {
      const zeilen = arr(sk.zeilen).map(z => { const w = String(z.wer || '').toLowerCase().trim(); let n = namen.findIndex(x => x.toLowerCase() === w); if (n < 0) n = namen.findIndex(x => w && (x.toLowerCase().split(/\s+/)[0] === w.split(/\s+/)[0] || x.toLowerCase().includes(w))); return { wer: ids[n >= 0 ? n : 0], text: s(z.text, 300), bilder: arr(jsonOder(z.bilder)).map(b => s(String(b), 300)).filter(Boolean).slice(0, 3), clips: arr(jsonOder(z.clips)).map(b => s(String(b), 60)).filter(Boolean).slice(0, 3), einblendung: s(String(z.einblendung || ''), 24).toUpperCase() }; }).filter(z => z.text).slice(0, 14);
      if (!zeilen.length) continue;
      let tags = arr(sk.hashtags).map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 10);
      for (const must of ['#faustundglamour', '#KIfiguren']) if (!tags.some(t => t.toLowerCase() === must.toLowerCase())) tags.push(must);
      const r = db.prepare(`INSERT INTO figur_videos (figur_ids, art, thema, zeilen_json, caption, hashtags, state, version, gruppe, titel, dauer, opts_json) VALUES (?, ?, ?, ?, ?, ?, 'vorschlag', ?, ?, ?, ?, ?)`)
        .run(JSON.stringify(ids), art, thema, JSON.stringify(zeilen), s(sk.caption, 600), JSON.stringify(tags), Math.floor(Date.now() / 1000), gruppe, s(sk.titel, 120), dauer, JSON.stringify({ hook: s(sk.hook_text, 60).toUpperCase() }));
      neu.push(Number(r.lastInsertRowid));
      const hook = s(sk.hook_text, 60).toUpperCase();
      if (radar && radar.url) db.prepare('UPDATE figur_videos SET opts_json = ? WHERE id = ?').run(JSON.stringify({ hook, quellen: [{ titel: radar.quelle || radar.titel, url: radar.url }] }), r.lastInsertRowid);
      else if (rech) db.prepare('UPDATE figur_videos SET opts_json = ? WHERE id = ?').run(JSON.stringify({ hook, quellen: (arr(i.quellen).filter(q => /^https?:\/\//.test(q.url || '')).length ? arr(i.quellen) : rech.quellen).slice(0, 6).map(q => ({ titel: s(q.titel || q.url, 160), url: s(q.url, 400) })) }), r.lastInsertRowid);
    }
    if (!neu.length) throw new AiError(502, 'Die KI hat keinen Dialog geschrieben. Bitte noch einmal versuchen.');
    // Gleich bewerten (parallel, Fehler egal)
    await Promise.all(neu.map(nid => viralCheck(nid).catch(e => console.warn('Viral-Check:', e.message))));
    return neu;
  }
  route('PUT', '/api/figuren-videos/:id', async (req, res, u, p) => {
    needUser(u);
    const v = getV(Number(p.id)), b = await readJson(req), ids = parse(v.figur_ids, []);
    if (Array.isArray(b.zeilen)) { const alt = parse(v.zeilen_json, []); const z = b.zeilen.map((x, k) => ({ wer: ids.includes(Number(x.wer)) ? Number(x.wer) : ids[0], text: s(String(x.text || ''), 300), bilder: (alt[k] && alt[k].text === s(String(x.text || ''), 300) ? arr(alt[k].bilder) : []), clips: (alt[k] && alt[k].text === s(String(x.text || ''), 300) ? arr(alt[k].clips) : []), einblendung: typeof x.einblendung === 'string' ? s(x.einblendung, 24).toUpperCase() : (alt[k] && alt[k].text === s(String(x.text || ''), 300) ? alt[k].einblendung || '' : '') })).filter(x => x.text).slice(0, 14); if (z.length) db.prepare('UPDATE figur_videos SET zeilen_json = ? WHERE id = ?').run(JSON.stringify(z), v.id); }
    if (typeof b.caption === 'string') db.prepare('UPDATE figur_videos SET caption = ? WHERE id = ?').run(s(b.caption, 600), v.id);
    if (typeof b.hook === 'string') { const o = parse(v.opts_json, {}); o.hook = s(b.hook, 60).toUpperCase(); db.prepare('UPDATE figur_videos SET opts_json = ? WHERE id = ?').run(JSON.stringify(o), v.id); }
    return vOut(getV(v.id));
  });
  route('POST', '/api/figuren-videos/:id/start', async (req, res, u, p) => {
    needUser(u); needKeys();
    if (!aiConfig().falKey) throw new HttpError(400, 'Für Videos braucht es den fal.ai-Schlüssel (unter „KI“).');
    const v = getV(Number(p.id));
    if (v.state === 'laeuft' || videoBusy.has(v.id)) throw new HttpError(409, 'Das Video entsteht gerade schon.');
    for (const i of parse(v.figur_ids, [])) { const f = getF(i); if (!stOf(f).voiceId) throw new HttpError(409, `${parse(f.profil_json, {}).name || f.name} hat noch keine Stimme. Bitte zuerst bei der Figur eine Stimme wählen.`); }
    const b = await readJson(req).catch(() => ({})), opts = parse(v.opts_json, {});
    if (['kaefig', 'studio'].includes(b.ort)) opts.ort = b.ort;
    if (['zusammen', 'einzeln', 'dynamisch'].includes(b.modus)) opts.modus = b.modus;
    if (['ki', 'clips', 'mix'].includes(b.quelle)) opts.quelle = b.quelle;
    if (['top', 'günstig'].includes(b.qualitaet)) opts.qualitaet = b.qualitaet;
    if (typeof b.untertitel === 'boolean') opts.untertitel = b.untertitel;
    if (typeof b.knall === 'boolean') opts.knall = b.knall;
    if (typeof b.hook === 'string') opts.hook = s(b.hook, 60).toUpperCase();
    if (b.neueSzene) opts.neueSzene = true;
    db.prepare(`UPDATE figur_videos SET state = 'warten', note = '', opts_json = ? WHERE id = ?`).run(JSON.stringify(opts), v.id);
    if (v.state === 'vorschlag' && v.gruppe) db.prepare(`DELETE FROM figur_videos WHERE gruppe = ? AND state = 'vorschlag' AND id <> ?`).run(v.gruppe, v.id);
    videoMachen(v.id);
    return vOut(getV(v.id));
  });
  route('DELETE', '/api/figuren-videos/:id', (req, res, u, p) => {
    needUser(u);
    const v = getV(Number(p.id));
    if (v.file) fs.rm(path.join(VDIR, path.basename(v.file)), () => {});
    db.prepare('DELETE FROM figur_videos WHERE id = ?').run(v.id);
    return { ok: true };
  });
  route('GET', '/api/figur-video/:id', (req, res, u, p) => {
    needUser(u);
    const v = getV(Number(p.id)), f = v.file && path.join(VDIR, path.basename(v.file));
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Video nicht gefunden');
    const size = fs.statSync(f).size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(f, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': size });
      fs.createReadStream(f).pipe(res);
    }
  });

  // ---------- Routen ----------
  route('GET', '/api/figuren', (req, res, u) => { needUser(u); return db.prepare('SELECT * FROM figuren ORDER BY updated_at DESC').all().map(out); });
  route('GET', '/api/figuren/:id', (req, res, u, p) => { needUser(u); return out(getF(Number(p.id))); });
  route('POST', '/api/figuren', async (req, res, u) => {
    needUser(u); needKeys();
    const b = await readJson(req), bau = Object.fromEntries(FELDER.map(k => [k, str(b[k], k === 'extra' ? 800 : 200)]).filter(([, v]) => v));
    const r = db.prepare(`INSERT INTO figuren (name, bau_json, state, version) VALUES (?, ?, 'laeuft', ?)`).run(bau.name || 'Neue Figur', JSON.stringify(bau), Math.floor(Date.now() / 1000));
    const id = Number(r.lastInsertRowid);
    neuMachen(id, true);
    return out(getF(id));
  });
  route('PUT', '/api/figuren/:id', async (req, res, u, p) => {
    needUser(u);
    const f = getF(Number(p.id)), b = await readJson(req), pr = parse(f.profil_json, {});
    for (const k of ['name', 'kurz', 'persoenlichkeit', 'catchphrase']) if (typeof b[k] === 'string') pr[k] = s(b[k], k === 'persoenlichkeit' ? 800 : 300);
    db.prepare(`UPDATE figuren SET name = ?, profil_json = ?, updated_at = datetime('now') WHERE id = ?`).run(pr.name || f.name, JSON.stringify(pr), f.id);
    return out(getF(f.id));
  });
  route('POST', '/api/figuren/:id/neu', async (req, res, u, p) => {
    needUser(u); needKeys();
    const f = getF(Number(p.id)), b = await readJson(req);
    if (f.state === 'laeuft') throw new HttpError(409, 'Die Figur wird gerade schon erstellt.');
    if (b.bau && typeof b.bau === 'object') db.prepare('UPDATE figuren SET bau_json = ? WHERE id = ?').run(JSON.stringify(Object.fromEntries(FELDER.map(k => [k, str(b.bau[k], k === 'extra' ? 800 : 200)]).filter(([, v]) => v))), f.id);
    db.prepare(`UPDATE figuren SET state = 'laeuft', note = '' WHERE id = ?`).run(f.id);
    neuMachen(f.id, !!b.neuEntwerfen || !!b.bau);
    return out(getF(f.id));
  });
  route('POST', '/api/figuren/:id/anpassen', async (req, res, u, p) => {
    needUser(u); needKeys();
    const f = getF(Number(p.id)), b = await readJson(req), w = str(b.wunsch, 500);
    if (!w) throw new HttpError(400, 'Was soll sich ändern?');
    if (f.state === 'laeuft') throw new HttpError(409, 'Die Figur wird gerade schon erstellt.');
    db.prepare(`UPDATE figuren SET state = 'laeuft', note = '' WHERE id = ?`).run(f.id);
    anpassen(f.id, w);
    return out(getF(f.id));
  });
  route('POST', '/api/figuren/:id/version', async (req, res, u, p) => {
    needUser(u);
    const f = getF(Number(p.id)), b = await readJson(req), v = parse(f.verlauf_json, []), nr = Number(b.nr), x = v[nr];
    if (!x) throw new HttpError(404, 'Diese Version gibt es nicht mehr.');
    v.splice(nr, 1);
    if (f.file) v.unshift({ file: f.file, notiz: 'getauscht', at: new Date().toISOString() });
    db.prepare(`UPDATE figuren SET file = ?, verlauf_json = ?, version = version + 1, note = '', updated_at = datetime('now') WHERE id = ?`).run(x.file, JSON.stringify(v.slice(0, 8)), f.id);
    return out(getF(f.id));
  });
  route('DELETE', '/api/figuren/:id', (req, res, u, p) => {
    needUser(u);
    const f = getF(Number(p.id));
    for (const x of [f.file, ...parse(f.verlauf_json, []).map(v => v.file)]) if (x) fs.rm(path.join(DIR, path.basename(x)), () => {});
    db.prepare('DELETE FROM figuren WHERE id = ?').run(f.id);
    return { ok: true };
  });
  route('POST', '/api/figuren-ideen', async (req, res, u) => {
    needUser(u);
    if (!aiConfig().key) throw new HttpError(400, 'Es ist noch kein KI-Schlüssel (Anthropic) hinterlegt.');
    const b = await readJson(req), w = str(b.wunsch, 300), fit = b.modus === 'fitness';
    const alt = db.prepare('SELECT name, profil_json FROM figuren ORDER BY id DESC LIMIT 20').all().map(r => `${r.name}: ${parse(r.profil_json, {}).kurz || ''}`);
    const i = await askToolHttp(aiConfig(), `Du erfindest völlig verrückte, aber sympathische Figuren für Erklärvideos und Social-Media-Serien auf Deutsch – so absurd und eigen, dass man sie nach einem Video nicht mehr vergisst: überraschende Kombinationen (ein Gegenstand mit Beruf, ein Tier mit Macke, ein Gemüse mit Lebenskrise), ein starkes Markenzeichen, eine klare Haltung zum Thema. ${ORIGINAL} Speichere mit „ideen“.`,
      (fit ? 'FITNESS: Alle sechs sind erwachsene MENSCHEN (art: „Mensch“) für einen deutschen Fitness-Kanal mit Erklärvideos, Mythen-Checks und Rekord-Geschichten – sportlich, muskulös oder athletisch, gern mit Tattoos, jede mit starkem, unverwechselbarem Charakter, Markenzeichen und Spruch; verschiedene Sportarten (Kraftsport, Strongman, Calisthenics, Boxen, Laufen, Ernährung), Männer und Frauen gemischt, verschiedene Altersstufen ab 25. Keine Ähnlichkeit mit echten Sportlern.\n' : '') +
      `${w ? `Wunsch: ${w}\n` : fit ? '' : 'Sechs komplett verschiedene Figuren (Mensch, Tier, Gegenstand, Essen, Fantasiewesen, Maschine), jede für ein anderes Erklär-Thema (Geld, Autos, Recht im Alltag, Technik, Gesundheit, Geschichte …).\n'}${alt.length ? `Gibt es schon (nicht wiederholen): ${alt.join(' | ')}\n` : ''}Fülle bei jeder Idee alle Baukasten-Felder kurz und konkret auf Deutsch aus.`, IDEEN_TOOL, 6000);
    return arr(i.ideen).slice(0, 6).map(x => Object.fromEntries(['titel', 'warum', ...FELDER].map(k => [k, s(x[k], k === 'extra' ? 600 : 240)])));
  });
  route('GET', '/api/figur-bild/:id', (req, res, u, p) => {
    needUser(u);
    const f = getF(Number(p.id)), h = new URL(req.url, 'http://x').searchParams.get('h');
    const name = h !== null ? parse(f.verlauf_json, [])[Number(h)]?.file : f.file, file = name && path.join(DIR, path.basename(name));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  });
}

module.exports = { register };
