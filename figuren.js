// Figuren – eigene, unverwechselbare Figuren (Menschen, Tiere, Gegenstände, Fantasiewesen) von Kopf bis Fuß gestalten.
// Claude macht aus dem Baukasten eine genaue Beschreibung, die Bild-KI ein Figuren-Blatt (Vorder-, Seiten-, Rückansicht,
// Gesichtsausdrücke), damit die Figur später in Videos und Bildern immer gleich aussieht. Nur eigene Figuren:
// keine Nachahmung bekannter Figuren, Maskottchen, Marken oder echter Personen.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ai = require('./ai');
const { falImage } = require('./fal');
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
  const out = f => { const { bau_json, profil_json, verlauf_json, file, ...rest } = f; const v = parse(verlauf_json, []);
    return { ...rest, bau: parse(bau_json, {}), profil: parse(profil_json, {}), has_image: !!file, verlauf: v.map(x => ({ notiz: x.notiz || '', at: x.at })) }; };
  const needKeys = () => { const c = aiConfig();
    if (!c.key) throw new HttpError(400, 'Es ist noch kein KI-Schlüssel (Anthropic) hinterlegt. Ein Admin kann ihn unter „KI“ eintragen.');
    if (!c.falKey && !c.openaiKey) throw new HttpError(400, 'Für die Bilder fehlt noch ein Schlüssel (fal.ai oder OpenAI). Ein Admin kann ihn unter „KI“ eintragen.'); };

  async function askTool(cfg, system, content, tool, maxTokens = 6000) {
    const messages = [{ role: 'user', content }];
    for (let attempt = 0; attempt < 3; attempt++) {
      const data = await ai.request(cfg, { max_tokens: maxTokens, system, tools: [tool], tool_choice: { type: 'auto' }, messages }, 240000);
      const use = (data.content || []).find(c => c.type === 'tool_use' && c.name === tool.name);
      if (use) return use.input;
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
Scene: ${b.wunsch || 'both side by side, confident and friendly, looking into the camera, strong simple background in black and red, dramatic but clean studio lighting'}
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
