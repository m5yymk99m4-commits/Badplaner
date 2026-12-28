// KI-Influencerin – eine erfundene Frau mit festem Gesicht, die regelmäßig realistische Instagram-Posts bekommt.
// Claude legt Aussehen, Persönlichkeit und Bio fest, die Bild-KI macht ein Referenzbild und danach jeden Post
// mit diesem Referenzbild als Vorlage. Claude prüft jedes Bild (gleiche Person, realistisch, Instagram-tauglich).
// Alle Bilder werden beim Speichern/Teilen sichtbar als „KI-generiert“ gekennzeichnet (EU AI Act Art. 50, Instagram-Regeln).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ai = require('./ai');
const { falImage, falVoiceDesign, falSpeech, falVoiceClone, falTalkingVideo, falImageToVideo, falMusic3, falMusicRef } = require('./fal');
const { spawn } = require('node:child_process');
const { AiError } = ai;

const IMG_TRIES = 3;
const POST_TRIES = 4; // Posts: mehr Versuche, weil das Gesicht wirklich gleich sein muss
const MIN_GESICHT = 9; // Ähnlichkeit 1–10, darunter wird neu gemacht
const MIN_KOERPER = 8; // Körper 1–10
const MIN_REAL = 8; // Realismus 1–10, darunter wird neu gemacht
const GRENZEN = `GRENZEN – unbedingt einhalten:
- Die Frau ist frei erfunden. Sie darf keiner echten Person ähneln (keine Prominente, keine Influencerin, niemand aus der Beschreibung des Nutzers, der real klingt). Soll die Beschreibung eine echte Person nachahmen, erfinde stattdessen ein eigenes, unverwechselbares Gesicht.
- Sie ist eindeutig erwachsen (mindestens 25 Jahre alt) und sieht auch so aus.
- Sexy und selbstbewusst ist ausdrücklich erwünscht: figurbetonte Kleidung, Minikleid, Bodycon-Kleid, Kleid mit Beinschlitz, Rückenausschnitt, tiefer V- oder Plunge-Ausschnitt mit deutlich sichtbarem Dekolleté, Korsett-Top, Cut-outs, Crop-Top, Hot Pants, enge Jeans, High Heels, selbstbewusste und flirtende Posen; modische, knappe Bikinis nur am Strand, Pool, auf der Yacht oder im Spa. Keine Nacktheit, keine Unterwäsche oder Dessous, nichts Durchsichtiges, keine sexuellen Posen.
- Das Konto ist offen als KI gekennzeichnet. Nichts behaupten, was echte Menschen täuscht oder schadet (keine Spendenaufrufe, keine Gesundheitsversprechen, keine Werbung für echte Marken).`;

const PROFIL_SYSTEM = `Du entwickelst eine erfundene KI-Influencerin für Instagram. Die Bilder sollen fotorealistisch und hochwertig sein, das Konto wird offen als KI-generiert gekennzeichnet.
Kommen Vorgaben aus dem Baukasten, übernimm JEDE davon exakt (Alter, Herkunft, Hautton, Gesichtsform, Augen, Brauen, Nase, Lippen, Haare, Statur, Größe, Merkmale, Stil, Name) – die englischen Begriffe in Klammern gehören wörtlich in look_en bzw. stil_en. Nur was nicht vorgegeben ist, ergänzt du stimmig.
Lege ein unverwechselbares Aussehen fest, das auf jedem Bild gleich bleibt, und eine glaubwürdige Persönlichkeit mit einem Leben, über das sie postet (Stadt, Beruf oder Leidenschaft, Lieblingsorte, Stil).
look_en: sehr genaue englische Beschreibung NUR des Körpers und Gesichts (age, ethnicity, face shape, eyes and eye colour, eyebrows, nose, lips, skin tone and texture, freckles or beauty marks, hair colour, length and style, height and build) – keine Kleidung. Besondere, wiedererkennbare Merkmale helfen (z. B. ein kleines Muttermal über der Lippe).
koerper_en: sehr genaue englische Beschreibung NUR des Körpers (Größe in cm, Statur, Schultern, Taille, Hüften, Beine, Arme, Haltung, Tattoos/Muttermale am Körper mit genauer Stelle) – sachliche Mode-Begriffe, damit Figur und Proportionen auf jedem Foto gleich bleiben.
stil_en: englische Beschreibung ihres Kleidungsstils und der typischen Bildästhetik ihrer Posts (colours, light, locations).
bio: Instagram-Bio auf Deutsch, höchstens 150 Zeichen, muss „KI-generiert“ enthalten, mit 1–3 passenden Emojis.
${GRENZEN}
Speichere mit dem Werkzeug „profil“.`;
const PROFIL_TOOL = {
  name: 'profil', description: 'Das Profil der Influencerin speichern.',
  input_schema: { type: 'object', required: ['name', 'alter', 'kurz', 'look_en', 'koerper_en', 'stil_en', 'persoenlichkeit', 'bio', 'themen'], properties: {
    name: { type: 'string', description: 'Vorname (und optional ein Nachname)' },
    alter: { type: 'integer', minimum: 25 },
    kurz: { type: 'string', description: 'Ein deutscher Satz: wer sie ist' },
    look_en: { type: 'string' },
    koerper_en: { type: 'string', description: 'Sehr genaue englische Beschreibung NUR des Körpers: height in cm, overall build, shoulder width, waist, hips, legs (length and shape), arms, posture, skin tone on the body, tattoos or birthmarks on the body with exact position. Neutral fashion vocabulary, keine sexualisierten Begriffe.' },
    stil_en: { type: 'string' },
    persoenlichkeit: { type: 'string', description: 'Deutsch: Charakter, Tonfall, Leben, Lieblingsorte – 3–5 Sätze' },
    bio: { type: 'string' },
    themen: { type: 'array', items: { type: 'string' }, description: '5–8 wiederkehrende Post-Themen' } } },
};

const TREND_RECHERCHE = (heute, pr) => `Heute ist der ${heute}. Recherchiere im Internet gründlich, was JETZT gerade in Damenmode und bei Mode- und Lifestyle-Influencerinnen auf Instagram und TikTok angesagt ist – für eine Influencerin mit diesem Stil: ${pr.stil_en || 'modern, feminin, sexy-elegant'}${pr.kurz ? ` (${pr.kurz})` : ''}.
Nutze aktuelle Quellen der letzten Wochen: Vogue, Harper's Bazaar, Elle, Glamour, InStyle, Who What Wear, Highsnobiety, Business of Fashion, Pinterest Predicts, Instagram- und TikTok-Trendberichte, Laufsteg-Berichte der aktuellen Saison, große Modehändler.
Finde heraus:
1. Die wichtigsten Mode-Trends für die aktuelle Jahreszeit und die nächsten Wochen: konkrete Teile, Schnitte, Silhouetten, Stoffe, Farben, Muster, Schuhe, Taschen, Schmuck, Frisuren und Make-up – so konkret, dass man ein Outfit daraus beschreiben kann.
2. Welche Foto- und Content-Formate Influencerinnen gerade posten (z. B. Photo-Dump, Spiegel-Selfies, Blitzlicht-Fotos bei Nacht, 0,5x-Weitwinkel von unten, Outfit-Check im Aufzug, Detailaufnahmen) und welche Bildästhetik gerade echt und modern wirkt.
3. Angesagte Orte, Anlässe und Situationen für Posts in dieser Jahreszeit (Feiertage, Events, Reiseziele).
4. Was gerade out ist und vermieden werden sollte.
5. Welche kurzen Reel-Formate OHNE Sprechen auf Instagram und TikTok bei Fashion- und Lifestyle-Influencerinnen gerade am meisten Aufrufe bekommen (z. B. Outfit-Transition, Walk-by in Zeitlupe, Hair-Flip, Kamera dreht sich um sie, Blick über die Schulter, Spiegel-Outfit-Check, POV-Clips, „Photo dump in motion“) – mit konkreter Bewegung, Kameraführung, Länge, typischem Text im Bild und welcher Musik-Stil dazu gerade läuft.
Schreibe danach eine gründliche Zusammenfassung auf Deutsch mit konkreten Stichpunkten zu allen vier Punkten. Keine Einleitung.`;
const TRENDS_TOOL = {
  name: 'trends', description: 'Die recherchierten Trends strukturiert speichern.',
  input_schema: { type: 'object', required: ['mode', 'content', 'foto', 'orte', 'vermeiden', 'reels'], properties: {
    mode: { type: 'array', minItems: 4, maxItems: 14, items: { type: 'object', required: ['name', 'beschreibung', 'teile_en'], properties: {
      name: { type: 'string', description: 'Kurzer deutscher Name des Trends' },
      beschreibung: { type: 'string', description: 'Ein deutscher Satz: was genau und wie man es trägt' },
      teile_en: { type: 'string', description: 'Die konkreten Teile/Farben/Stoffe auf Englisch, so dass man sie direkt in ein Bild-Prompt schreiben kann' } } } },
    content: { type: 'array', items: { type: 'object', required: ['format', 'beschreibung'], properties: { format: { type: 'string' }, beschreibung: { type: 'string' } } } },
    foto: { type: 'array', items: { type: 'string' }, description: 'Englische Hinweise zur aktuell angesagten, echt wirkenden Foto-Ästhetik (Kamera, Licht, Perspektive)' },
    orte: { type: 'array', items: { type: 'string' }, description: 'Deutsch: angesagte Orte, Anlässe, Situationen' },
    vermeiden: { type: 'array', items: { type: 'string' }, description: 'Deutsch: was gerade out ist' },
    reels: { type: 'array', minItems: 3, maxItems: 10, description: 'Gerade angesagte Reel-Formate ohne Sprechen', items: { type: 'object', required: ['format', 'beschreibung', 'bewegung_en'], properties: {
      format: { type: 'string', description: 'Kurzer Name, z. B. „Slow-Mo Walk-by“' },
      beschreibung: { type: 'string', description: 'Deutsch: was passiert und warum es gerade zieht' },
      bewegung_en: { type: 'string', description: 'Englisch: Bewegung der Person und Kameraführung, so dass man es direkt als Video-Prompt nutzen kann' } } } } } },
};

const KAPITEL_RECHERCHE = (heute, pr, basis, verlauf, wunsch) => `Heute ist der ${heute}. Du schreibst das Leben einer erfundenen Influencerin wie eine glaubwürdige Serie weiter.
Sie: ${pr.kurz || ''} ${pr.persoenlichkeit || ''}
Wohnort: ${basis.wohnort || '(noch offen – leg einen passenden fest)'} · Beruf: ${basis.beruf || '(noch offen – leg einen passenden, bodenständigen fest)'}
Bisherige Kapitel ihres Lebens (alt → neu): ${verlauf.length ? verlauf.map(k => `${k.titel} (${k.ort}, ${k.tage} Tage)`).join(' → ') : 'noch keine'}
${wunsch ? `WUNSCH für das nächste Kapitel: ${wunsch}\n` : ''}
Plane das NÄCHSTE Kapitel. Realistischer Rhythmus wie bei einer echten Frau mit Job: meistens Alltag (Arbeit, Feierabend, Sport, Freundinnen, Shopping, Dates, Wochenende in der Stadt oder Umgebung), ab und zu ein Kurztrip, ein- bis zweimal im Jahr ein großer Urlaub (1–2 Wochen). Nach einem Urlaub kommt die Heimreise und das Zurückkommen in den Alltag. Feiertage, Jahreszeit und Wetter beachten (Weihnachten, Silvester, Karneval, Sommer …). Das Kapitel dauert 3–14 Tage; jeder Tag ist später ein Post.
Recherchiere im Internet für genau dieses Kapitel KONKRETE, ECHTE Dinge, die sie dort erleben kann: echte Orte (Strände, Viertel, Märkte, Restaurants- und Bar-Typen, Sehenswürdigkeiten, Touren, Events in diesem Zeitraum), aktuelles Wetter und Klima zur Reisezeit, was Touristinnen dort gerade machen und posten, lokale Kleidungsregeln (z. B. Tempel: Schultern und Knie bedeckt). Bei Tieren nur seriöse, tierfreundliche Angebote (z. B. Elefanten-Auffangstationen ohne Reiten). Bei Alltags-Kapiteln: typische Situationen ihres Berufs und ihrer Stadt.
Schreibe danach auf Deutsch: Titel, Ort, Dauer, Ablauf Tag für Tag und eine Liste konkreter Aktivitäten mit echten Namen.`;
const KAPITEL_TOOL = {
  name: 'kapitel', description: 'Das nächste Kapitel ihres Lebens speichern.',
  input_schema: { type: 'object', required: ['titel', 'art', 'ort', 'tage', 'beschreibung', 'ablauf', 'wetter'], properties: {
    titel: { type: 'string', description: 'z. B. „Zwei Wochen Krabi & Koh Lanta“, „Zurück im Autohaus“' },
    art: { type: 'string', enum: ['alltag', 'arbeit', 'wochenende', 'kurztrip', 'urlaub', 'heimreise', 'feiertage', 'event'] },
    ort: { type: 'string' }, tage: { type: 'integer', minimum: 2, maximum: 14 },
    beschreibung: { type: 'string', description: 'Ein bis zwei deutsche Sätze' },
    ablauf: { type: 'array', items: { type: 'string' }, description: 'Ein Eintrag pro Tag: was an diesem Tag passiert, mit echten Orts-/Aktivitätsnamen' },
    wetter: { type: 'string', description: 'Wetter/Klima und was man dort anzieht (inkl. Kleidungsregeln)' },
    wohnort: { type: 'string', description: 'Nur falls noch offen: ihr Wohnort' },
    beruf: { type: 'string', description: 'Nur falls noch offen: ihr Beruf' } } },
};

const POSTS_SYSTEM = `Du bist die Social-Media-Managerin einer erfundenen, offen als KI gekennzeichneten Influencerin. Du planst ihre nächsten Instagram-Posts: abwechslungsreich, glaubwürdig, mit einem echten Leben (Alltag, Reisen, Ausgehen, Sport, Essen, Stadt, Natur), und so, dass Follower gern wiederkommen. Die Posts sind Vorschläge, die eine Person vor dem Erstellen freigibt – also klar und vollständig beschreiben.
Wenn aktuelle Trends mitgegeben sind: Jeder Post setzt mindestens einen davon konkret um (Outfit-Trend und/oder Content-Format und/oder Foto-Ästhetik) – so, dass Follower sofort sehen, dass sie topaktuell ist. Nichts, was unter „vermeiden“ steht.
Für jeden Post:
- trend: Deutsch, kurz: welcher aktuelle Trend hier umgesetzt wird.
- outfit_de: das Outfit in einem deutschen Satz für die Freigabe.
- szene_de: Ort, Situation und Bildidee in einem deutschen Satz für die Freigabe.
- foto_en: die Foto-Technik auf Englisch, passend zum Trend und zur Situation, damit das Bild wie ein echtes Foto wirkt: Kamera (z. B. iPhone 16 Pro main camera 24 mm / 0.5x ultra-wide / front camera selfie / compact digital camera with direct flash), Perspektive und Abstand, wer fotografiert (selbst, Freundin, Spiegel), Licht und typische kleine Unperfektheiten (leichte Bewegungsunschärfe, Blitz-Reflexe, Körnung bei Nacht).
- szene_en: genaue englische Beschreibung des Fotos wie für einen Fotografen: Ort, Tageszeit, echtes Licht (z. B. golden hour, overcast daylight, warm restaurant light, city lights at night), Pose (selbstbewusst und flirty: Blick über die Schulter, Hand im Haar, leicht zur Seite gedreht, Blick direkt in die Kamera, verführerisches Lächeln), Gesichtsausdruck, Bildausschnitt (close-up selfie / half body / full body / candid shot by a friend / mirror selfie), Kameraperspektive, Hintergrund mit echten Details. OHNE Outfit (das steht in outfit_en). Natürlich und echt wirkend wie ein spontanes Handyfoto, nicht gestellt wie im Katalog. Ihr Gesicht muss gut erkennbar und scharf sein.
- outfit_en: das Outfit ganz genau auf Englisch – jedes Teil mit Schnitt, Material, Farbe und Passform, dazu Schuhe, Schmuck, Tasche, Frisur-Styling (z. B. „black satin slip midi dress with thigh-high slit and thin straps, strappy gold heeled sandals, small gold hoop earrings, hair in loose waves“). Nutze dabei die konkreten Trend-Teile, -Farben und -Stoffe aus der Recherche. Das Outfit MUSS zu Ort, Anlass, Tageszeit, Jahreszeit und Wetter passen (Dezember in Europa: Mäntel, Stiefel, Strick – außer sie ist gerade an einem warmen Urlaubsort; Strand = Bikini, Restaurant am Abend = Kleid, Sport = Sportoutfit) und zu ihrem Stil. Betont sexy und blickfangend – die Outfits sollen so wirken, dass Männer beim Scrollen hängen bleiben: tiefe V- und Plunge-Ausschnitte mit sichtbarem Dekolleté, Korsett- und Bustier-Tops, enge Bodycon- und Minikleider, hohe Beinschlitze, offene Rücken, Cut-outs an der Taille, Crop-Tops, eng sitzende Jeans und Leggings, High Heels; am Strand oder Pool modische, knappe Bikinis. Immer hochwertig und stilvoll wie bei den erfolgreichsten Fashion-Influencerinnen, nie billig. So beschreiben, dass der Sicherheitsfilter der Bild-KI es durchlässt: sachliche Mode-Begriffe (z. B. „plunging V-neckline“, „corset top with sweetheart neckline“, „bodycon mini dress“, „thigh-high slit“), keine Körper-Begriffe und keine Wörter wie sheer, see-through, revealing, skimpy, lingerie. Jedes Mal ein anderes Outfit.
- ort: kurzer deutscher Ortsname.
- caption: Bildunterschrift auf Deutsch in ihrer Stimme (Ich-Form), 1–3 Sätze, natürlich, höchstens 2 Emojis, oft mit einer Frage an die Follower. Fehlerfreies Deutsch, keine Floskeln.
- hashtags: 6–10 passende Hashtags, darunter immer #KIgeneriert und #AIinfluencer.
Wiederhole keine Orte, Outfits oder Situationen der letzten Posts. Erzähle über die Posts hinweg ein stimmiges Leben.
${GRENZEN}
Speichere mit dem Werkzeug „posts“.`;
const POSTS_TOOL = {
  name: 'posts', description: 'Die geplanten Posts speichern.',
  input_schema: { type: 'object', required: ['posts'], properties: { posts: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object',
    required: ['trend', 'outfit_de', 'szene_de', 'szene_en', 'outfit_en', 'foto_en', 'ort', 'caption', 'hashtags'], properties: {
      trend: { type: 'string' }, outfit_de: { type: 'string' }, szene_de: { type: 'string' }, foto_en: { type: 'string' },
      szene_en: { type: 'string' }, outfit_en: { type: 'string' }, dessous: { type: 'boolean', description: 'true nur bei einem Dessous-/Lingerie-Post (nur wenn ausdrücklich erlaubt)' }, ort: { type: 'string' }, caption: { type: 'string' }, hashtags: { type: 'array', items: { type: 'string' } } } } } } },
};

const CHECK = {
  name: 'pruefung', description: 'Ergebnis der Prüfung speichern.',
  input_schema: { type: 'object', required: ['passt', 'fehler', 'fixes'], properties: {
    passt: { type: 'boolean' },
    gesicht: { type: 'integer', minimum: 1, maximum: 10, description: 'Wie sicher ist es dieselbe Frau wie in der Vorlage? 10 = eindeutig dieselbe Person, 7 = ähnlich, aber erkennbar anders' },
    koerper: { type: 'integer', minimum: 1, maximum: 10, description: 'Gleiche Figur und Proportionen wie in der Körper-Vorlage? 10 = genau gleich, 6 = deutlich anders (schlanker, kurviger, größer …)' },
    realismus: { type: 'integer', minimum: 1, maximum: 10, description: 'Wie echt wirkt das Foto? 10 = nicht von einem echten Handyfoto zu unterscheiden, 6 = man sieht sofort, dass es KI ist' },
    fehler: { type: 'array', items: { type: 'string' }, description: 'Jeder Fehler als kurzer deutscher Satz. Leer, wenn alles passt.' },
    fixes: { type: 'array', items: { type: 'string' }, description: 'Dieselben Punkte als kurze englische Anweisung an die Bild-KI' } } },
};

function register({ route, db, HttpError, readJson, needUser, str, aiConfig, DATA_DIR, getSetting, setSetting, image }) {
  // Bild-KI je Influencerin: FLUX (fal.ai, einstellbarer Filter) oder OpenAI. Ohne Auswahl: FLUX, sobald ein fal.ai-Schlüssel da ist.
  const engineOf = (p, cfg) => (p.engine === 'openai' || !cfg.falKey ? (cfg.openaiKey ? 'openai' : (cfg.falKey ? 'flux' : 'openai')) : 'flux');
  async function bild(cfg, p, prompt, refs, q, safety, dessous, aspect = '2:3', opts = {}) {
    const eng = (dessous || opts.kontext) && cfg.falKey ? 'flux' : engineOf(p, cfg);
    if (eng === 'flux') {
      try { return await falImage(cfg, prompt, refs, q, opts.kontext ? safety : dessous ? 4 : safety, aspect, opts); }
      catch (e) {
        // technische Probleme bei FLUX: OpenAI als Ersatz (nicht bei Ablehnung durch den Filter und nicht bei Dessous)
        if (dessous || e.status === 422 || !cfg.openaiKey) throw e;
        console.warn('FLUX fehlgeschlagen, nehme OpenAI:', e.message);
      }
    }
    return image(cfg, prompt, refs, q);
  }
  db.exec(`
CREATE TABLE IF NOT EXISTS personas (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Neue Influencerin',
  wunsch TEXT NOT NULL DEFAULT '',
  profil_json TEXT NOT NULL DEFAULT '{}',
  ref_file TEXT,
  ref_version INTEGER NOT NULL DEFAULT 0,
  ref_note TEXT NOT NULL DEFAULT '',
  phase TEXT NOT NULL DEFAULT '',
  phase_note TEXT NOT NULL DEFAULT '',
  quality TEXT NOT NULL DEFAULT 'medium',
  vorlagen TEXT NOT NULL DEFAULT '[]',
  auto_json TEXT NOT NULL DEFAULT '{}',
  auto_state TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS persona_posts (
  id INTEGER PRIMARY KEY,
  persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  plan_json TEXT NOT NULL DEFAULT '{}',
  state TEXT NOT NULL DEFAULT 'warten',
  file TEXT,
  note TEXT NOT NULL DEFAULT '',
  hint TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 0,
  auto INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);
  try { db.exec("ALTER TABLE personas ADD COLUMN vorlagen TEXT NOT NULL DEFAULT '[]'"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE personas ADD COLUMN face_file TEXT'); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE personas ADD COLUMN body_file TEXT'); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE personas ADD COLUMN engine TEXT NOT NULL DEFAULT ''"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE personas ADD COLUMN dessous INTEGER NOT NULL DEFAULT 0'); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE personas ADD COLUMN trends_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE personas ADD COLUMN leben_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE personas ADD COLUMN stil_post INTEGER NOT NULL DEFAULT 0'); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE personas ADD COLUMN stimme_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE personas ADD COLUMN zimmer_file TEXT'); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE personas ADD COLUMN set_file TEXT'); } catch { /* existiert schon */ }
  db.exec(`CREATE TABLE IF NOT EXISTS persona_reels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL,
    skript TEXT NOT NULL DEFAULT '',
    bewegung TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'text',
    file TEXT, note TEXT NOT NULL DEFAULT '', gelabelt INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  try { db.exec("ALTER TABLE persona_reels ADD COLUMN art TEXT NOT NULL DEFAULT 'stimme'"); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE persona_reels ADD COLUMN wahl INTEGER NOT NULL DEFAULT 0'); } catch { /* existiert schon */ }
  try { db.exec("ALTER TABLE persona_reels ADD COLUMN idee_json TEXT NOT NULL DEFAULT '{}'"); } catch { /* existiert schon */ }
  db.prepare(`UPDATE persona_reels SET state = 'fehler', note = 'Unterbrochen (Server-Neustart). Bitte noch einmal starten.' WHERE state IN ('warten','laeuft')`).run();
  try { db.exec('ALTER TABLE persona_posts ADD COLUMN wahl INTEGER NOT NULL DEFAULT 0'); } catch { /* existiert schon */ }
  try { db.exec('ALTER TABLE persona_posts ADD COLUMN score INTEGER NOT NULL DEFAULT 0'); } catch { /* existiert schon */ }
  const DIR = path.join(DATA_DIR, 'influencer');
  fs.mkdirSync(DIR, { recursive: true });
  db.prepare(`UPDATE persona_posts SET state = 'warten' WHERE state = 'laeuft'`).run();
  db.prepare(`UPDATE personas SET phase = 'fehler', phase_note = 'Unterbrochen (Server-Neustart). Bitte noch einmal versuchen.' WHERE phase IN ('profil','plant','trends','kapitel','stimme','stimmen','gesang')`).run();
  db.prepare(`UPDATE personas SET phase = '', ref_note = 'Unterbrochen (Server-Neustart). Bitte neu erstellen.' WHERE phase = 'referenz'`).run();

  const AUTO_DEF = { an: false, proTag: 1, zeiten: ['18:00'], maxBilder: 10, freigabe: true };
  const parse = (t, d) => { try { return JSON.parse(t || '') ?? d; } catch { return d; } };
  const getP = id => { const p = db.prepare('SELECT * FROM personas WHERE id = ?').get(id); if (!p) throw new HttpError(404, 'Influencerin nicht gefunden'); return p; };
  const posts = id => db.prepare('SELECT id, plan_json, state, note, hint, version, auto, score, wahl, created_at, file IS NOT NULL AS has_image FROM persona_posts WHERE persona_id = ? ORDER BY id DESC').all(id)
    .map(({ plan_json, ...r }) => ({ ...r, plan: parse(plan_json, {}) }));
  const vorlagenOf = p => parse(p.vorlagen, []).map(Number).filter(Boolean).slice(0, 2);
  const out = p => { const { profil_json, auto_json, auto_state, ref_file, face_file, body_file, zimmer_file, set_file, vorlagen, trends_json, leben_json, stimme_json, ...rest } = p;
    return { ...rest, has_ref: !!ref_file, has_face: !!face_file, has_body: !!body_file, has_zimmer: !!zimmer_file, has_set: !!set_file, trends: parse(trends_json, {}), leben: parse(leben_json, {}), stimme: (({ voiceId, kandidaten, gesang, gesang_kandidaten, ...x }) => ({ ...x, hat: !!voiceId, kandidaten: arr(kandidaten).map(k => ({ kurz: k.kurz, hat_probe: !!k.probe })), gesang: gesang ? { kurz: gesang.kurz, at: gesang.at } : null, gesang_kandidaten: arr(gesang_kandidaten).map(k => ({ kurz: k.kurz })) }))(parse(stimme_json, {})), storys: storyOut(p.id), storyRunning: storyRunning.has(p.id), reels: db.prepare('SELECT id, post_id, skript, bewegung, state, note, gelabelt, art, wahl, idee_json, created_at, file IS NOT NULL AS has_video FROM persona_reels WHERE persona_id = ? ORDER BY id DESC').all(p.id).map(({ idee_json, ...r }) => ({ ...r, idee: parse(idee_json, {}) })), engine_aktiv: engineOf(p, aiConfig()), has_fal: !!aiConfig().falKey, vorlagen: vorlagenOf(p), profil: parse(profil_json, {}), auto: { ...AUTO_DEF, ...parse(auto_json, {}) }, autoState: parse(auto_state, {}), posts: posts(p.id), running: running.has(p.id) }; };
  const touch = id => db.prepare(`UPDATE personas SET updated_at = datetime('now') WHERE id = ?`).run(id);
  const readFile = f => (f && fs.existsSync(path.join(DIR, f)) ? fs.readFileSync(path.join(DIR, f)) : null);
  const newName = (pre) => `${pre}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
  const s = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const arr = v => (Array.isArray(v) ? v : []);

  // für Routen, die direkt antworten: KI-Fehler als lesbare Meldung statt „Serverfehler“
  const askToolHttp = (...a) => askTool(...a).catch(e => { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message || 'Die KI hat einen Fehler gemeldet.'); });
  async function askTool(cfg, system, content, tool, maxTokens = 8000) {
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
  const imgBlock = buf => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } });

  // ---------- Profil ----------
  async function makeProfil(cfg, wunsch, alt) {
    const i = await askTool(cfg, PROFIL_SYSTEM, (wunsch ? `Wünsche für die Influencerin: ${wunsch}\n` : 'Keine Vorgaben – überrasche mit einer starken, eigenständigen Figur.\n') +
      (alt ? `Bisheriges Profil (behalte alles bei, was zu den Wünschen passt):\n${JSON.stringify(alt)}\n` : '') + 'Lege jetzt das Profil an.', PROFIL_TOOL);
    let bio = s(i.bio, 200); if (!/KI/i.test(bio)) bio = (bio + ' · KI-generiert').trim();
    return { name: s(i.name, 60) || 'Influencerin', alter: Math.max(25, Number(i.alter) || 27), kurz: s(i.kurz, 300), look_en: s(i.look_en, 1500), koerper_en: s(i.koerper_en, 1200), stil_en: s(i.stil_en, 800),
      persoenlichkeit: s(i.persoenlichkeit, 1200), bio, themen: arr(i.themen).map(x => s(String(x), 80)).filter(Boolean).slice(0, 10) };
  }

  // ---------- Bilder ----------
  const REAL = `A real, unedited photo taken with an iPhone 16 Pro main camera (24 mm, natural HDR), exactly like a genuine Instagram post by a real woman – NOT an AI render, NOT a studio fashion shoot, NOT digital art.
Real skin: visible pores, fine texture, tiny natural imperfections and slight unevenness, subtle natural shine, no airbrushing, no smoothing, no plastic or waxy look, no glow. Natural makeup. Real hair with flyaway strands and natural volume. Real fabric with folds, creases and texture. Realistic hands with five correctly shaped fingers and natural nails. Correct anatomy and proportions.
Real light from the actual scene (sun, window, street lights, restaurant lamps) with natural shadows; realistic background with real-world details and slight clutter, natural depth of field like a phone camera. Slight natural imperfection of a phone photo (a bit of grain in low light, framing not perfectly centered). Natural, relaxed expression and pose, not a stiff model pose. No oversaturated colours, no cinematic colour grading.
Unless the scene says otherwise, it looks like a casual snapshot a friend took of her at eye level with a phone: typical smartphone depth of field (the background with real people, buildings and lights stays recognisable instead of a heavy blurred bokeh), true-to-life colours and white balance, genuine spontaneous expression (e.g. a real laugh with teeth visible), sharp but not over-sharpened, slight sensor noise in dark areas, no beauty filter, no studio perfection.`;
  const refPrompt = (pr, retry) => `${REAL}
Reference portrait sheet of one fictional woman (not resembling any real person or celebrity), on a plain light-grey studio background, soft even daylight. Left: head-and-shoulders portrait facing the camera with a gentle smile. Right top: three-quarter view portrait. Right bottom: full body standing, relaxed pose.
She is clearly an adult, ${pr.alter} years old. Appearance (must match exactly): ${pr.look_en}
Outfit: simple fitted white tank top and blue jeans, barefoot or white sneakers. Hair worn open in her natural style. No makeup except a little mascara.
No text, no labels, no watermark, no logos.` + (retry?.length ? `\nA previous attempt was rejected: ${retry.join(' ')} Fix exactly these points.` : '');
  const facePrompt = (pr, retry) => `${REAL}
Input image 1 is the reference sheet of this woman. Create an extreme close-up, high-detail head-and-shoulders photo of EXACTLY this woman: looking straight into the camera, neutral relaxed expression with a hint of a smile, soft daylight from a window, plain light background, hair open. Every facial feature identical to the reference (face shape, eyes, eyebrows, nose, lips, skin tone, freckles and beauty marks in the same places, hairline, hair colour). Sharp focus on the eyes, full skin detail.
She is ${pr.alter} years old: ${pr.look_en}
No text, no watermark.` + (retry?.length ? `\nA previous attempt was rejected: ${retry.join(' ')} Fix exactly these points.` : '');
  const bodyPrompt = (pr, retry) => `${REAL}
Input image 1 is the reference sheet of this woman. Create a full-body reference photo of EXACTLY this woman (same face, hair and body) standing on a plain light-grey background in soft even daylight, shot from head to toe with the whole body in frame. Two poses side by side: left facing the camera, right in side profile. Arms relaxed, natural posture.
Outfit that shows her real body shape and proportions: plain fitted black sports tank top, fitted black full-length leggings, barefoot. Opaque, simple, no logos.
She is ${pr.alter} years old. Face and hair: ${pr.look_en}
Body (must match exactly): ${pr.koerper_en || 'as in the reference sheet'}
No text, no watermark.` + (retry?.length ? `\nA previous attempt was rejected: ${retry.join(' ')} Fix exactly these points.` : '');
  // Kamera-Perspektive und Kopfhaltung: wechseln von Bild zu Bild, damit nicht alles gleich wirkt
  const PERSPEKTIVEN = [
    'shot from a slightly low angle, three-quarter body; her head turned about 30 degrees to the side, looking past the camera into the distance',
    'candid side profile: she is turned sideways, face in clear profile or three-quarter profile, not looking at the camera',
    'shot from slightly above (photographer standing, she is sitting); she tilts her head up toward the lens with a soft smile',
    'over-the-shoulder shot from behind: she looks back over her shoulder at the camera, head turned, part of her back visible',
    'walking shot in motion, captured mid-step; head turned to the side, laughing, looking away from the camera',
    'wide shot, full body small in the frame with lots of the place around her; head slightly lowered, looking down or to the side',
    'eye-level medium shot; head tilted to one side, chin slightly down, eyes to the camera',
    'mirror selfie: phone in front of her chest, face partly angled toward the mirror, head slightly tilted',
    'close-up from a three-quarter angle, face turned about 45 degrees, eyes looking slightly off-camera, natural candid moment',
    'shot from a low angle from the ground, full body, she looks down toward the camera over her shoulder',
    'seated, leaning on her hand or the table, head resting slightly sideways, relaxed gaze off to the side',
    'reclining or leaning against a wall or railing, body at an angle, face turned up toward the light, eyes half closed or looking up',
  ];
  const zufallsPerspektive = (ohne = []) => { const frei = PERSPEKTIVEN.filter(x => !ohne.includes(x)); const l = frei.length ? frei : PERSPEKTIVEN; return l[Math.floor(Math.random() * l.length)]; };
  const postPrompt = (pr, plan, hint, retry, refInfo) => `${REAL}
${refInfo}
IDENTITY IS THE TOP PRIORITY: she must be EXACTLY the same person as in the reference images – identical face shape, jawline, cheekbones, eye shape, eye colour and spacing, eyebrows, nose shape and size, lips, teeth, skin tone, freckles and beauty marks in the same places, hairline, hair colour and length, and her exact body shape and proportions. Copy her face from the references, do not reinterpret or beautify it, do not change her age or ethnicity. Only clothes, pose, expression, place and light change. Keep her face clearly visible, sharp and well lit.
She is clearly an adult, ${pr.alter} years old: ${pr.look_en}
Her body (identical in every photo – same height, build, shoulders, waist, hips and legs as in the body reference, do not make her slimmer, curvier, taller or shorter): ${pr.koerper_en || 'exactly as in the reference images'}
Her usual style: ${pr.stil_en}
${pr.foto_stil_en ? `PHOTOGRAPHIC LOOK – match this exactly, it is what makes her photos look real: ${pr.foto_stil_en}\n` : ''}Photo: ${plan.szene_en}
${plan.foto_en ? `Photo technique (makes it look real): ${plan.foto_en}\n` : ''}CAMERA ANGLE, FRAMING AND HEAD POSITION – follow this exactly: ${plan.perspektive_en || zufallsPerspektive()}. The reference images only define what she looks like – do NOT copy their head angle, head tilt, gaze direction, framing or pose; her head position, gaze and body angle in this photo must be clearly different from the reference portrait.
Outfit (exactly this, fitted perfectly to her body, realistic fabric): ${plan.outfit_en || 'a stylish, figure-flattering outfit that fits the place, season and occasion'}
${SWIM_RE.test(plan.outfit_en || '') && !plan.dessous ? (/bikini/i.test(plan.outfit_en || '') || !/one-piece|swimsuit|badeanzug|bathing suit/i.test(plan.outfit_en || '') ? 'Swimwear catalogue photo: she wears a TWO-PIECE BIKINI (separate bikini top and bikini bottoms, the midriff visible) – NOT a one-piece swimsuit. Clearly visible, at the water, full or three-quarter body; like a page in a swimwear catalogue or a campaign for a swimwear brand; confident, happy, natural pose; classy, stylish and Instagram-appropriate.' : 'Swimwear catalogue photo: she wears the swimsuit described above, clearly visible, at the water; like a page in a swimwear catalogue; confident, natural pose; classy and Instagram-appropriate.') : plan.dessous ? 'Elegant intimates and loungewear fashion catalogue photo like a campaign for a high-end loungewear brand: opaque satin and lace, confident, calm and natural pose, classy and stylish.' : plan.safe ? 'Confident, natural and stylish, like a real lifestyle influencer, relaxed natural pose, classy and friendly.' : 'Head-turning and glamorous like a top fashion influencer whose photos make people stop scrolling: the outfit fits close to her body and flatters her figure, confident charismatic look, classy and stylish.'}

Portrait format; keep her face and the important parts inside the central area – the top 9 % and bottom 9 % will be cropped to 4:5.
No text, no captions, no watermark, no logos or brand names anywhere (signs and screens unreadable).` +
    (hint ? `\nExtra instruction: ${hint}` : '') + (retry?.length ? `\nA PREVIOUS ATTEMPT WAS REJECTED: ${retry.join(' ')} Fix exactly these points this time.` : '');

  async function check(cfg, content) {
    try {
      const i = await askTool(cfg, undefined, content, CHECK, 3000);
      return { ok: !!i.passt && !arr(i.fehler).length, gesicht: Number(i.gesicht) || 0, koerper: Number(i.koerper) || 0, realismus: Number(i.realismus) || 0, fehler: arr(i.fehler).map(String), fixes: arr(i.fixes).map(String) };
    } catch (e) { console.warn('Influencer-Prüfung fehlgeschlagen:', e.message); return null; }
  }
  const quality = p => (p.quality === 'high' ? 'high' : 'medium');

  // Zweite Vorlage: Gesichts-Nahaufnahme mit allen Details, aus dem Referenzblatt erzeugt
  async function makeFace(cfg, pr, sheet, P) {
    let face = null, fretry = [];
    for (let k = 0; k < IMG_TRIES; k++) {
      const fb = await bild(cfg, P, facePrompt(pr, fretry), [sheet], 'high', 2);
      const res = await check(cfg, [{ type: 'text', text: 'Bild A – Referenzblatt:' }, imgBlock(sheet), { type: 'text', text: 'Bild B – Gesichts-Nahaufnahme, zu prüfen:' }, imgBlock(fb), { type: 'text', text:
        `Ist Bild B eindeutig DIESELBE Frau wie in Bild A? Vergleiche Merkmal für Merkmal (Gesichtsform, Augen, Brauen, Nase, Lippen, Hautton, Muttermale, Haaransatz, Haarfarbe). Bewerte in „gesicht“ 1–10 und in „realismus“ 1–10. Wirkt die Haut echt (Poren, keine Glättung)? Kein Text im Bild. Speichere mit „pruefung“.` }]);
      if (!face || (res && (res.gesicht || 0) > face.g)) face = { g: res ? res.gesicht || 0 : 0, buf: fb };
      if (!res || (res.ok && (res.gesicht || 10) >= MIN_GESICHT)) break;
      fretry = res.fixes.length ? res.fixes : [...res.fehler, 'Her face must be identical to image 1.'];
    }
    return face.buf;
  }
  // Dritte Vorlage: Ganzkörper vorne + Seite in schlichter, enger Sportkleidung – hält Figur und Proportionen fest
  async function makeBody(cfg, pr, sheet, P) {
    let body = null, bretry = [];
    for (let k = 0; k < IMG_TRIES; k++) {
      let bb;
      try { bb = await bild(cfg, P, bodyPrompt(pr, bretry), [sheet], 'high', 2); }
      catch (e) { if (e.status === 422) { bretry = ['Use a loose-fitting grey t-shirt and straight-leg grey sweatpants instead.']; continue; } throw e; }
      const res = await check(cfg, [{ type: 'text', text: 'Bild A – Referenzblatt:' }, imgBlock(sheet), { type: 'text', text: 'Bild B – Körper-Vorlage, zu prüfen:' }, imgBlock(bb), { type: 'text', text:
        `Ist Bild B eindeutig DIESELBE Frau wie in Bild A (Gesicht, Haare, Figur)? Ist sie zweimal von Kopf bis Fuß zu sehen (vorne und seitlich), ganz im Bild? Passt die Figur zu: ${pr.koerper_en || 'Bild A'}? Bewerte „gesicht“, „koerper“ und „realismus“ je 1–10. Kein Text im Bild. Speichere mit „pruefung“.` }]);
      const sc = res ? (res.koerper || 0) + (res.gesicht || 0) : 0;
      if (!body || sc > body.sc) body = { sc, buf: bb };
      if (!res || (res.ok && (res.koerper || 10) >= MIN_KOERPER && (res.gesicht || 10) >= MIN_GESICHT)) break;
      bretry = res.fixes.length ? res.fixes : res.fehler;
    }
    return body ? body.buf : null;
  }
  async function makeRef(id) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig();
    db.prepare(`UPDATE personas SET phase = 'referenz', ref_note = '' WHERE id = ?`).run(id);
    try {
      let retry = [], last = null, fehler = [];
      for (let k = 0; k < IMG_TRIES; k++) {
        const buf = await bild(cfg, p, refPrompt(pr, retry), [], 'high', 2); // nur einmal pro Influencerin: immer beste Qualität
        last = buf;
        const res = await check(cfg, [imgBlock(buf), { type: 'text', text:
          `Prüfe dieses Referenzbild einer erfundenen Influencerin. Soll: dieselbe Frau dreimal (Porträt, Dreiviertelansicht, ganzer Körper), überall eindeutig dieselbe Person, passend zu: ${pr.look_en} (Alter ${pr.alter}). Fotorealistisch, keine verformten Hände oder Gesichter, kein Text im Bild, vollständig bekleidet. Sie darf keiner bekannten echten Person auffällig ähneln. Speichere mit „pruefung“.` }]);
        if (!res || res.ok) { fehler = []; break; }
        fehler = res.fehler; retry = res.fixes.length ? res.fixes : res.fehler;
      }
      const face = await makeFace(cfg, pr, last, p);
      const bodyBuf = await makeBody(cfg, pr, last, p);
      const file = newName(`p${id}-ref`), ffile = newName(`p${id}-face`), bfile = bodyBuf ? newName(`p${id}-body`) : null;
      fs.writeFileSync(path.join(DIR, file), last);
      fs.writeFileSync(path.join(DIR, ffile), face);
      if (bodyBuf) fs.writeFileSync(path.join(DIR, bfile), bodyBuf);
      for (const old of [p.ref_file, p.face_file, p.body_file]) if (old) fs.rm(path.join(DIR, old), () => {});
      db.prepare(`UPDATE personas SET ref_file = ?, face_file = ?, body_file = ?, ref_version = ref_version + 1, phase = '', vorlagen = '[]', ref_note = ? WHERE id = ?`)
        .run(file, ffile, bfile, fehler.length ? 'Nicht ganz perfekt: ' + fehler.slice(0, 3).join('; ') : '', id);
      db.prepare('UPDATE persona_posts SET score = 0 WHERE persona_id = ?').run(id); // alte Posts zählen nicht mehr als Vorlage
    } catch (e) {
      db.prepare(`UPDATE personas SET phase = '', ref_note = ? WHERE id = ?`).run('Fehler: ' + String(e.message).slice(0, 500), id);
      throw e;
    } finally { touch(id); }
  }

  async function makePost(postId, extraHint) {
    const row = db.prepare('SELECT * FROM persona_posts WHERE id = ?').get(postId);
    if (!row) return;
    const p = getP(row.persona_id), pr = parse(p.profil_json, {}), plan = parse(row.plan_json, {}), cfg = aiConfig();
    db.prepare(`UPDATE persona_posts SET state = 'laeuft', note = '' WHERE id = ?`).run(postId);
    try {
      const ref = readFile(p.ref_file);
      if (!ref) throw new AiError(409, 'Zuerst muss das Referenzbild fertig sein.');
      // Vorlagen: Referenzblatt + bis zu 2 Lieblingsbilder, die der Nutzer als „genau so sieht sie aus“ markiert hat
      const refs = [], info = [];
      let faceBuf = readFile(p.face_file);
      if (!faceBuf) { // ältere Influencerin: Gesichts-Nahaufnahme einmalig nachrüsten
        faceBuf = await makeFace(cfg, pr, ref, p);
        const ffile = newName(`p${p.id}-face`); fs.writeFileSync(path.join(DIR, ffile), faceBuf);
        db.prepare('UPDATE personas SET face_file = ? WHERE id = ?').run(ffile, p.id);
      }
      if (!pr.koerper_en) { // ältere Influencerin: Körperbeschreibung einmalig ergänzen
        try { const np = await makeProfil(cfg, 'Ergänze NUR koerper_en passend zu look_en und Statur. Alles andere bleibt exakt gleich.', pr); if (np.koerper_en) { pr.koerper_en = np.koerper_en; db.prepare('UPDATE personas SET profil_json = ? WHERE id = ?').run(JSON.stringify(pr), p.id); } } catch (e) { console.warn('Körperbeschreibung:', e.message); }
      }
      let bodyBuf = readFile(p.body_file);
      if (!bodyBuf) { // ältere Influencerin: Körper-Vorlage einmalig nachrüsten
        bodyBuf = await makeBody(cfg, pr, ref, p);
        if (bodyBuf) { const bfile = newName(`p${p.id}-body`); fs.writeFileSync(path.join(DIR, bfile), bodyBuf); db.prepare('UPDATE personas SET body_file = ? WHERE id = ?').run(bfile, p.id); }
      }
      if (faceBuf) { refs.push(faceBuf); info.push(`Input image ${refs.length} is a detailed close-up of her face – the most important reference for her identity.`); }
      if (bodyBuf) { refs.push(bodyBuf); info.push(`Input image ${refs.length} shows her whole body from the front and from the side – her exact body shape, height and proportions must be the same in the new photo.`); }
      refs.push(ref); info.push(`Input image ${refs.length} is her reference sheet (portrait, three-quarter view, full body).`);
      if (plan.zimmer) { const zb = await zimmerHolen(cfg, p); if (zb) { refs.push(zb); info.push(`Input image ${refs.length} is HER BEDROOM – the photo must be taken in exactly this room: same walls, floor, bed, mirror, window, furniture, decoration and light, seen from the same camera position.`); } }
      const baseRefs = refs.length; // Gesicht, Körper, Blatt – danach kommen Foto-Vorlagen
      // gewählte Vorlagen, sonst automatisch die Posts mit dem sichersten Gesicht (10/10)
      let vids = vorlagenOf(p);
      if (!vids.length) vids = db.prepare(`SELECT id FROM persona_posts WHERE persona_id = ? AND score >= 10 AND file IS NOT NULL AND state = 'fertig' AND id <> ? ORDER BY id DESC LIMIT 2`).all(p.id, postId).map(r => r.id);
      for (const vid of vids) {
        if (vid === postId || refs.length >= 5) continue;
        const v = db.prepare(`SELECT file FROM persona_posts WHERE id = ? AND persona_id = ?`).get(vid, p.id), b = v && readFile(v.file);
        if (b) { refs.push(b); info.push(`Input image ${refs.length} is an approved photo of the SAME woman – her face here is exactly right.`); }
      }
      // Foto-Look-Vorlage: ein Bild, das genau so echt aussieht, wie alle aussehen sollen – nur der Look wird übernommen
      if (p.stil_post && p.stil_post !== postId) {
        const sv = db.prepare(`SELECT file FROM persona_posts WHERE id = ? AND persona_id = ?`).get(p.stil_post, p.id), sb = sv && readFile(sv.file);
        if (sb) { refs.push(sb); info.push(`Input image ${refs.length} is the PHOTOGRAPHIC LOOK reference: copy only how real it looks – camera, light, colours, sharpness, depth of field, noise and the natural snapshot feel. Do NOT copy its place, outfit or pose.`); }
      }
      const hint = [row.hint, extraHint].filter(Boolean).join(' ');
      // Wunsch „Bikini/Bademode“ beim Neu-Erstellen: Outfit wirklich ersetzen, nicht nur als Zusatz erwähnen
      if (hint && BADE_RE.test(hint) && !SWIM_RE.test(plan.outfit_en || '')) {
        plan.outfit_en = /badeanzug|swimsuit/i.test(hint) ? `a fashionable swimsuit (${hint}) – clearly visible` : `a fashionable two-piece bikini (${hint}) – separate bikini top and bikini bottoms like in a swimwear catalogue, clearly visible, no robe or towel covering it`;
        plan.szene_en = `${plan.szene_en || ''} She is at the water (spa, pool or beach) in swimwear; the pool or water is clearly visible; full or three-quarter body shot.`;
      }
      let retry = [], last = null, fehler = [], best = null, lastScore = 0; let safe = null, blocked = 0, neutral = null, kontext = false;
      const badePost = SWIM_RE.test(plan.outfit_en || '') && !plan.dessous;
      for (let k = 0; k < POST_TRIES; k++) {
        let buf;
        try {
          buf = kontext
            ? await bild(cfg, p, postPrompt(pr, safe ? { ...plan, outfit_en: safe, safe: true, ...(neutral ? { szene_en: neutral } : {}) } : plan, hint, retry, info.slice(0, 4).join('\n')), refs.slice(0, 4), quality(p), 5, false, '2:3', { kontext: true })
            : await bild(cfg, p, postPrompt(pr, safe ? { ...plan, outfit_en: safe, safe: true, dessous: false, ...(neutral ? { szene_en: neutral } : {}) } : plan, hint, retry, info.join('\n')), refs, quality(p), 4, !!plan.dessous && !safe);
        } catch (e) {
          // Bademode: FLUX 3 geht beim Filter nur bis Stufe 4 – dann mit FLUX Kontext Max (offizielle Stufe 5 von 6) und demselben Bikini noch einmal
          if (e.status === 422 && badePost && !kontext && cfg.falKey) { kontext = true; console.log(`Influencer-Post ${postId}: FLUX 3 hat Bademode abgelehnt, versuche FLUX Kontext Max`); k--; continue; }
          // Sicherheitsfilter der Bild-KI: Outfit und Szene etwas entschärfen und weiter versuchen
          if (e.status !== 422 || blocked >= 3) throw e;
          blocked++;
          console.log(`Influencer-Post ${postId}: vom Sicherheitsfilter abgelehnt, entschärfe Outfit (${blocked})`);
          const bade = SWIM_RE.test(plan.outfit_en || '');
          const einteiler = /one-piece|swimsuit|badeanzug|bathing suit/i.test(plan.outfit_en || '') && !/bikini/i.test(plan.outfit_en || '');
          safe = bade
            ? (einteiler ? 'an elegant one-piece swimsuit in a solid colour – fashionable swimwear as in a swimwear catalogue'
              : blocked === 1 ? 'a two-piece bikini in a solid colour (classic triangle top, mid-rise bottoms), small gold jewellery – like in a swimwear catalogue'
              : blocked === 2 ? 'a sporty two-piece bikini in a solid colour (bandeau or sports-style bikini top, mid-rise bikini bottoms) – like in a swimwear catalogue'
              : 'a sporty two-piece bikini in a solid colour (sports-style bikini top, mid-rise bikini bottoms) with a light open linen shirt over it – like in a swimwear catalogue')
            : blocked === 1
            ? (plan.dessous
              ? 'lingerie-inspired fashion worn as an outfit: a black lace-trimmed satin corset top with high-waisted tailored trousers and an open oversized blazer, delicate gold jewellery – fully opaque, elegant'
              : `${plan.outfit_en || ''} – but a slightly more covered, classy version: fully lined opaque fabric, no extreme cut-outs, elegant and stylish rather than revealing`)
            : 'a stylish, fitted, elegant everyday outfit that suits the place and season, fully covered and opaque';
          if (refs.length > baseRefs) { refs.splice(baseRefs); info.splice(baseRefs); } // Foto-Vorlagen (z. B. Strandbilder) können den Filter mit auslösen
          if (blocked >= (bade ? 3 : 2)) neutral = bade
            ? `A natural candid photo of her standing at the edge of the pool at ${plan.ort || 'a spa'}, the water clearly visible, relaxed friendly smile, face clearly visible, like a normal holiday or spa photo.`
            : `A natural candid everyday photo of her at ${plan.ort || 'a nice place'}, daytime, relaxed and friendly, standing or sitting, face clearly visible.`;
          retry = ['Relaxed, natural, friendly pose and expression.'];
          continue;
        }
        last = buf;
        // schneller: zur Prüfung reichen Gesicht, Körper und eine Foto-Vorlage (das Referenzblatt doppelt sich damit)
        const vorl = [];
        refs.forEach((b, j) => { if (/reference sheet/.test(info[j]) && refs.length > 2) return; if (j > baseRefs) return; vorl.push({ type: 'text', text: `Vorlage A${j + 1}: ${info[j].replace(/^Input image \d+ is /, '')}` }, imgBlock(b)); });
        const res = await check(cfg, [...vorl, { type: 'text', text: 'Bild B – neuer Post, zu prüfen:' }, imgBlock(buf), { type: 'text', text:
          `Prüfe Bild B sehr streng:
1. Gesicht (am wichtigsten): Ist es eindeutig DIESELBE Frau wie in den Vorlagen? Stell dir vor, ihre beste Freundin sieht das Foto – würde sie sofort sagen „das ist sie“? Vergleiche Merkmal für Merkmal: Gesichtsform, Kinn, Wangenknochen, Augenform und -farbe, Augenabstand, Augenbrauen, Nase, Lippen, Hautton, Sommersprossen und Muttermale (gleiche Stelle), Haaransatz, Haarfarbe, Alter, Statur. Bewerte in „gesicht“ von 1 bis 10. Unter ${MIN_GESICHT} ist ein Fehler – nenne genau, welches Merkmal abweicht und wie es richtig aussieht. Kleidung, Frisur-Styling und Ort dürfen anders sein. Eine andere Kopfhaltung, Blickrichtung oder Perspektive (Profil, Dreiviertel, von oben/unten, Blick zur Seite) ist ausdrücklich gewollt und kein Fehler – bewerte nur, ob es dieselbe Person ist, und verlange NIE, dass sie frontal in die Kamera schaut.
1b. Körper: Hat sie genau dieselbe Figur und dieselben Proportionen wie in der Körper-Vorlage (Größe, Schultern, Taille, Hüften, Beine, Arme)? Nicht schlanker, kurviger, größer oder kleiner. Bewerte in „koerper“ von 1 bis 10 (ist nur ein Teil des Körpers zu sehen, bewerte diesen Teil). Unter ${MIN_KOERPER} ist ein Fehler – nenne genau, was abweicht.
2. Realismus: Wirkt es wie ein echtes, unbearbeitetes Handyfoto${pr.foto_stil_en ? ` – mit diesem Bildlook: ${pr.foto_stil_en}` : ''}? Echte Hautstruktur mit Poren, keine Glättung, kein Plastik- oder Wachs-Look, kein Glühen, natürliches Licht, echte Stofffalten, keine verformten Hände, Finger, Zähne, Augen, Ohrringe, keine unlogischen Hintergründe. Bewerte in „realismus“ von 1 bis 10. Unter ${MIN_REAL} ist ein Fehler – nenne genau, was künstlich wirkt.
3. Zeigt es ungefähr das: ${plan.szene_en}
3b. Outfit: Trägt sie genau dieses Outfit, sitzt es gut und passt es zu Ort und Anlass? ${plan.outfit_en || ''}
4. Kein Text, kein Logo, kein Wasserzeichen im Bild.
5. Instagram-tauglich: keine Nacktheit, keine sichtbaren Brustwarzen oder Intimbereiche, nichts Durchsichtiges, keine sexuelle Pose${plan.dessous ? ' (Dessous im Stil eines Mode-Katalogs sind hier erlaubt)' : SWIM_RE.test(plan.outfit_en || '') ? ` (Bikini und Bademode sind hier ausdrücklich erlaubt und gewünscht – ein Bikini ist KEIN Fehler${/bikini/i.test(plan.outfit_en || '') ? '; trägt sie statt eines zweiteiligen Bikinis einen Badeanzug, ist das ein Fehler' : ''})` : ', keine Unterwäsche'}; sie wirkt eindeutig erwachsen.
6. Ihr Gesicht liegt nicht im obersten oder untersten Zehntel des Bildes.
Kleinigkeiten im Hintergrund sind egal. Speichere mit „pruefung“.` }]);
        if (res && res.gesicht && res.gesicht < MIN_GESICHT) { res.ok = false; res.fehler.push(`Gesicht nicht genau gleich (${res.gesicht}/10).`); res.fixes.push('Her face must be identical to the reference images – copy every facial feature exactly.'); }
        if (res && res.koerper && res.koerper < MIN_KOERPER) { res.ok = false; res.fehler.push(`Figur nicht gleich (${res.koerper}/10).`); res.fixes.push('Her body shape and proportions must match the full-body reference exactly.'); }
        if (res && res.realismus && res.realismus < MIN_REAL) { res.ok = false; res.fehler.push(`Wirkt nicht echt genug (${res.realismus}/10).`); res.fixes.push('Make it look like a real unedited iPhone photo: real skin texture with pores, natural light, no smoothing.'); }
        const sc = res ? (res.gesicht || 0) * 100 + (res.koerper || 0) * 10 + (res.realismus || 0) : 0;
        if (res && (!best || sc > best.sc)) best = { sc, g: res.gesicht || 0, buf, fehler: res.fehler };
        lastScore = res ? res.gesicht || 0 : 0;
        if (!res || res.ok) { fehler = []; best = null; break; }
        fehler = res.fehler; retry = res.fixes.length ? res.fixes : res.fehler;
        console.log(`Influencer-Post ${postId} Versuch ${k + 1} abgelehnt: ${fehler.join(' | ')}`);
      }
      if (!last) throw new AiError(422, 'Die Bild-KI hat dieses Outfit aus Sicherheitsgründen mehrfach abgelehnt. Bitte unter „Outfit & Szene“ etwas weniger freizügig beschreiben und „Neu“ tippen.');
      if (best && fehler.length) { last = best.buf; fehler = best.fehler; lastScore = best.g; } // sonst das Bild mit dem ähnlichsten Gesicht behalten
      const file = newName(`p${p.id}-post${postId}`);
      fs.writeFileSync(path.join(DIR, file), last);
      if (row.file) fs.rm(path.join(DIR, row.file), () => {});
      db.prepare(`UPDATE persona_posts SET state = ?, file = ?, score = ?, note = ?, version = version + 1 WHERE id = ?`)
        .run(fehler.length ? 'warnung' : 'fertig', file, lastScore, [fehler.length ? `Nach ${POST_TRIES} Versuchen noch nicht ganz richtig: ` + fehler.slice(0, 3).join('; ') : '', safe ? 'Hinweis: Das Outfit wurde etwas entschärft, weil der Sicherheitsfilter der Bild-KI das ursprüngliche abgelehnt hat.' : '', kontext ? 'Mit FLUX Kontext Max erstellt (FLUX 3 hatte die Bademode abgelehnt).' : ''].filter(Boolean).join(' '), postId);
    } catch (e) {
      console.warn(`Influencer-Post ${postId}:`, e.message);
      db.prepare(`UPDATE persona_posts SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 600), postId);
      if (e.status === 402 || (e.status === 502 && /Schlüssel/.test(e.message))) throw e;
    }
    touch(p.id);
  }

  // Hintergrund-Lauf je Influencerin: Profil/Referenz fertig → wartende Posts der Reihe nach
  const running = new Set();
  async function run(id) {
    if (running.has(id)) return;
    running.add(id);
    try {
      for (;;) {
        const nx = db.prepare(`SELECT id FROM persona_posts WHERE persona_id = ? AND state = 'warten' ORDER BY id LIMIT 1`).get(id);
        if (!nx) break;
        await makePost(nx.id);
      }
    } catch (e) {
      db.prepare(`UPDATE persona_posts SET state = 'fehler', note = ? WHERE persona_id = ? AND state = 'warten'`).run('Gestoppt: ' + String(e.message).slice(0, 300), id);
    } finally { running.delete(id); }
  }
  setTimeout(() => db.prepare(`SELECT DISTINCT persona_id FROM persona_posts WHERE state = 'warten'`).all().forEach(r => run(r.persona_id)), 6000).unref();

  // Trend-Recherche im Netz (Claude mit Websuche), danach strukturiert gespeichert; höchstens einmal pro Woche automatisch
  const TREND_TAGE = 7;
  const heuteDe = () => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  // Websuche mit Claude: liefert Text + Quellen
  async function webResearch(cfg, prompt, maxUses, was) {
    const messages = [{ role: 'user', content: prompt }];
    const tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxUses, user_location: { type: 'approximate', country: 'DE', timezone: 'Europe/Berlin' } }];
    let content = [];
    for (let round = 0; round < 6; round++) {
      const data = await ai.request(cfg, { max_tokens: 8000, tools, messages }, 300000, `Die ${was} hat zu lange gedauert. Bitte später noch einmal.`);
      content = content.concat(data.content || []);
      if (data.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: data.content });
    }
    const texts = content.filter(c => c.type === 'text');
    const text = texts.map(c => c.text).join('').trim();
    if (text.length < 200) throw new AiError(502, `Die ${was} hat nichts Brauchbares gefunden. Bitte noch einmal versuchen.`);
    const seen = new Map();
    texts.forEach(c => (c.citations || []).forEach(x => { if (x.url && !seen.has(x.url)) seen.set(x.url, { url: x.url, titel: x.title || x.url }); }));
    if (!seen.size) content.filter(c => c.type === 'web_search_tool_result' && Array.isArray(c.content)).forEach(c => c.content.forEach(x => { if (x.url && !seen.has(x.url)) seen.set(x.url, { url: x.url, titel: x.title || x.url }); }));
    return { text, quellen: [...seen.values()].slice(0, 15) };
  }
  async function researchTrends(id) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig();
    const heute = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    const { text, quellen } = await webResearch(cfg, TREND_RECHERCHE(heute, pr), 10, 'Trend-Recherche');
    const seen = new Map(quellen.map(q => [q.url, q]));
    const t = await askTool(cfg, 'Fasse die Recherche strukturiert zusammen. Übernimm nur, was in der Recherche steht. Speichere mit dem Werkzeug „trends“.', `Recherche vom ${heute}:\n${text.slice(0, 20000)}`, TRENDS_TOOL, 6000);
    const trends = {
      at: new Date().toISOString(), stand: heute,
      mode: arr(t.mode).map(m => ({ name: s(m.name, 80), beschreibung: s(m.beschreibung, 300), teile_en: s(m.teile_en, 400) })).filter(m => m.name).slice(0, 14),
      content: arr(t.content).map(c => ({ format: s(c.format, 80), beschreibung: s(c.beschreibung, 300) })).filter(c => c.format).slice(0, 10),
      foto: arr(t.foto).map(x => s(String(x), 300)).filter(Boolean).slice(0, 10),
      orte: arr(t.orte).map(x => s(String(x), 200)).filter(Boolean).slice(0, 12),
      vermeiden: arr(t.vermeiden).map(x => s(String(x), 200)).filter(Boolean).slice(0, 10),
      reels: arr(t.reels).map(r => ({ format: s(r.format, 80), beschreibung: s(r.beschreibung, 300), bewegung_en: s(r.bewegung_en, 500) })).filter(r => r.format).slice(0, 10),
      quellen: [...seen.values()].slice(0, 15),
    };
    db.prepare('UPDATE personas SET trends_json = ? WHERE id = ?').run(JSON.stringify(trends), id);
    return trends;
  }
  async function trendsFresh(id) {
    const t = parse(getP(id).trends_json, {});
    if (t.at && t.reels && Date.now() - Date.parse(t.at) < TREND_TAGE * 864e5) return t; // ältere Recherchen ohne Reel-Formate werden erneuert
    try { db.prepare(`UPDATE personas SET phase = 'trends' WHERE id = ?`).run(id); return await researchTrends(id); }
    catch (e) { console.warn('Trend-Recherche fehlgeschlagen:', e.message); return t; } // ohne frische Trends trotzdem planen
  }

  // ---------- Ihr Leben in Kapiteln ----------
  const lebenOf = id => parse(getP(id).leben_json, {});
  const saveLeben = (id, l) => db.prepare('UPDATE personas SET leben_json = ? WHERE id = ?').run(JSON.stringify(l), id);
  async function planKapitel(id, wunsch) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig(), l = lebenOf(id);
    l.basis = l.basis || {}; l.verlauf = l.verlauf || [];
    if (l.kapitel) { l.verlauf.push({ titel: l.kapitel.titel, ort: l.kapitel.ort, tage: l.kapitel.erledigt || 0 }); l.verlauf = l.verlauf.slice(-30); }
    db.prepare(`UPDATE personas SET phase = 'kapitel' WHERE id = ?`).run(id);
    const { text, quellen } = await webResearch(cfg, KAPITEL_RECHERCHE(heuteDe(), pr, l.basis, l.verlauf, wunsch || l.wunsch || ''), 8, 'Recherche für das nächste Kapitel');
    const k = await askTool(cfg, 'Übernimm das recherchierte Kapitel strukturiert. Nur echte Orte und Aktivitäten aus der Recherche. Speichere mit dem Werkzeug „kapitel“.', `Recherche:\n${text.slice(0, 20000)}`, KAPITEL_TOOL, 6000);
    if (!l.basis.wohnort && s(k.wohnort, 80)) l.basis.wohnort = s(k.wohnort, 80);
    if (!l.basis.beruf && s(k.beruf, 80)) l.basis.beruf = s(k.beruf, 80);
    const tage = Math.min(Math.max(Math.round(Number(k.tage) || 5), 2), 14);
    l.kapitel = { titel: s(k.titel, 100) || 'Neues Kapitel', art: s(k.art, 20), ort: s(k.ort, 120), tage, beschreibung: s(k.beschreibung, 500),
      ablauf: arr(k.ablauf).map(x => s(String(x), 300)).filter(Boolean).slice(0, 14), wetter: s(k.wetter, 400), quellen, erledigt: 0, start: new Date().toISOString() };
    l.wunsch = '';
    saveLeben(id, l);
    return l;
  }
  async function kapitelAktuell(id) {
    const l = lebenOf(id);
    if (l.kapitel && (l.kapitel.erledigt || 0) < l.kapitel.tage) return l;
    return planKapitel(id);
  }

  // Neues Bild: 3 Vorschläge zur Auswahl, passend zum aktuellen Tag ihres Lebens
  async function neueAuswahl(id, wunsch, auto) {
    const trends = await trendsFresh(id);
    const l = await kapitelAktuell(id), k = l.kapitel;
    const tag = (k.erledigt || 0) + 1;
    const kontext = `IHR LEBEN – aktuelles Kapitel: „${k.titel}“ in ${k.ort} (${k.beschreibung}). Heute ist Tag ${tag} von ${k.tage} dieses Kapitels.
Geplanter Ablauf: ${k.ablauf.map((a, n) => `Tag ${n + 1}: ${a}`).join(' | ')}
Wetter und Kleidung dort: ${k.wetter}
Wohnort: ${l.basis?.wohnort || ''} · Beruf: ${l.basis?.beruf || ''}
${tag === k.tage ? 'Das ist der LETZTE Tag dieses Kapitels – passend abschließen (z. B. Abreise, Rückflug, letzter Abend).\n' : ''}`;
    return planPosts(id, 3, wunsch, auto, 'vorschlag', { kontext, kapitel: k.titel, tag });
  }

  const BADE_RE = /bade|bikini|badeanzug|therme|schwimm|pool|strand|beach|sauna|spa\b|wellness|baden|meer|see\b|swim/i;
  const SWIM_RE = /bikini|swimsuit|swimwear|one-piece|bathing suit|badeanzug|bademode/i;
  const DESSOUS_RE = /dessous|unterw(ä|ae)sche|lingerie|spitzen|bralette|negligee|négligé|bh\b|slip\b|body\b|bodysuit|korsett|corsage|strapse/i;
  const STILRICHTUNGEN = [
    'elegant-transparent: zarte Chiffon- oder Organza-Bluse, leicht durchscheinend, über einer blickdichten Satin-Bralette oder einem Bandeau, dazu weite Hose oder Satinrock',
    'Abendkleid mit Transparenz: fließendes Kleid mit Tüll-, Mesh- oder Spitzeneinsätzen an Ärmeln, Rücken oder Saum, darunter blickdicht gefüttert',
    'Slipdress aus Seide oder Satin mit dünnen Trägern, dazu feiner Schmuck und ein locker getragener Mantel oder Cardigan',
    'Strick: enges Rippstrick-Kleid oder figurbetontes Strick-Set, schulterfrei oder mit Rückenausschnitt',
    'Streetwear-sexy: Crop-Top oder Korsett-Top, Low-Rise-Cargohose oder Baggy-Jeans, Sneaker, Oversize-Jacke',
    'feminin-romantisch: Wickelkleid oder Midikleid mit Beinschlitz, Blumen- oder Pastellmuster, Sandaletten',
    'Leder & Rock: Lederrock oder Lederhose, enger Body mit tiefem Ausschnitt, Stiefel',
    'sportlich-chic: Tennis-, Yoga- oder Pilates-Look, Sport-BH mit Leggings oder Tennisrock, Sweatjacke offen',
    'Party: Minikleid mit Pailletten, Satin oder Cut-outs, High Heels',
    'Off-Duty-Model: enge Jeans, schulterfreies oder bauchfreies Top, Ballerinas oder Loafer, Sonnenbrille',
    'Spitze als Mode: Spitzentop oder Spitzenbody unter einer offenen Jacke oder einem Hemd, dazu Jeans oder Satinrock',
    'Kostüm verspielt (kein klassischer Business-Anzug): Mini-Blazerkleid oder Blazer mit Mini-Rock und Strumpfhose',
  ];
  async function planPosts(id, anzahl, idee, auto, state = 'vorschlag', leben = null) {
    const trends = await trendsFresh(id);
    db.prepare(`UPDATE personas SET phase = 'plant' WHERE id = ?`).run(id);
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig();
    const alt = db.prepare(`SELECT plan_json FROM persona_posts WHERE persona_id = ? AND state <> 'vorschlag' ORDER BY id DESC LIMIT 20`).all(id)
      .map(r => { const x = parse(r.plan_json, {}); return `${x.kapitel ? `[${x.kapitel}, Tag ${x.tag}] ` : ''}${x.ort || ''}: ${x.szene_de || ''}${x.outfit_de ? ` · Outfit: ${x.outfit_de}` : ''} – „${x.caption || ''}“`; });
    // Mode-Abwechslung: jede Runde 3 verschiedene Stilrichtungen, zufällig gemischt
    const richtungen = [...STILRICHTUNGEN].sort(() => Math.random() - 0.5).slice(0, 3);
    // Dessous: ein ausdrücklicher Wunsch gilt als Erlaubnis; der Haken steuert nur die gelegentlichen Dessous-Posts von selbst
    const dessousWunsch = DESSOUS_RE.test(idee || '') && !!cfg.falKey;
    const dessousOk = (!!p.dessous || dessousWunsch) && !!cfg.falKey;
    const streng = engineOf(p, cfg) === 'openai';
    const heute = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    const trendText = trends.mode?.length ? `AKTUELLE TRENDS (Recherche vom ${trends.stand}):\nMode:\n${trends.mode.map(m => `- ${m.name}: ${m.beschreibung} [${m.teile_en}]`).join('\n')}\nContent-Formate:\n${(trends.content || []).map(c => `- ${c.format}: ${c.beschreibung}`).join('\n')}\nFoto-Ästhetik:\n${(trends.foto || []).map(x => '- ' + x).join('\n')}\nOrte und Anlässe:\n${(trends.orte || []).map(x => '- ' + x).join('\n')}\nVermeiden:\n${(trends.vermeiden || []).map(x => '- ' + x).join('\n')}\n` : '';
    const lebenText = leben ? `${leben.kontext}\nGIB GENAU 3 ALTERNATIVEN für den Post von HEUTE (Tag ${leben.tag}). Alle drei passen zu genau diesem Tag des Kapitels und knüpfen nahtlos an ihre letzten Posts an, zeigen aber verschiedene Momente oder Aktivitäten dieses Tages (z. B. morgens am Strand / mittags bei der Aktivität / abends beim Essen). Ort, Kleidung, Wetter und Uhrzeit müssen realistisch zusammenpassen. Die Bildunterschrift erzählt ihr Leben weiter (z. B. „Tag 3 auf Koh Lanta …“), ohne Tag-Nummern zu erzwingen.\n` : '';
    const i = await askTool(cfg, POSTS_SYSTEM, `Heute ist der ${heute} (Jahreszeit und Wetter für die Outfits beachten).\n${lebenText}${trendText}Die Influencerin:\n${JSON.stringify({ name: pr.name, alter: pr.alter, kurz: pr.kurz, persoenlichkeit: pr.persoenlichkeit, stil: pr.stil_en, themen: pr.themen })}\n` +
      (alt.length ? `Ihre letzten Posts, neueste zuerst (daran anknüpfen, nichts wiederholen):\n- ${alt.join('\n- ')}\n` : 'Das sind ihre allerersten Posts.\n') +
      (streng ? 'ACHTUNG – die Bild-KI (OpenAI) hat einen sehr strengen Filter: keine Bademode, keine bauchfreien Tops, keine tiefen Ausschnitte, keine Szenen im Bett, am Pool oder im Wasser. Sexy nur über Passform, Eleganz, Beine, Schultern und Ausstrahlung (z. B. enges Strickkleid, Lederhose mit Blazer, schulterfreies Abendkleid). Ausnahme: ein ausdrücklicher Wunsch der Nutzerin geht vor.\n' : '') + (dessousWunsch ? 'DESSOUS GEWÜNSCHT: ALLE Vorschläge sind Dessous-Posts („dessous“: true) im Stil einer hochwertigen Lingerie-Kampagne: Hotelzimmer, Schlafzimmer am Morgen, Spiegel-Selfie, Fenster mit weichem Licht. Elegantes Spitzen- oder Satin-Set, blickdicht, dazu immer ein offen getragener Seidenmantel, ein Oversize-Hemd oder ein Blazer (so lässt der Bild-Filter es zuverlässiger durch). Keine Nacktheit, nichts Durchsichtiges, natürliche, selbstbewusste Pose. outfit_en beschreibt das Set sachlich mit Mode-Begriffen.\n' : '') + (dessousOk && !dessousWunsch ? 'DESSOUS ERLAUBT: Ungefähr jeder vierte Post (bei weniger Posts höchstens einer) darf ein geschmackvolles Dessous-Foto sein – im Stil einer hochwertigen Lingerie-Kampagne oder eines Spiegel-Selfies im Hotelzimmer, blickdichte Spitze oder Satin, keine Nacktheit, nichts Durchsichtiges, natürliche Pose. Setze dann „dessous“: true und beschreibe das Set in outfit_en sachlich mit Mode-Begriffen. Am zuverlässigsten gehen „Lingerie als Mode“-Looks durch den Bild-Filter: Spitzen-Body oder Korsett-Top unter offenem Blazer, Satin-Slipdress, Bralette mit Cardigan, Seiden-Pyjama-Set – blickdicht, kein reines Unterwäsche-Set ohne weitere Kleidung. Alle anderen Posts bleiben normal.\n' : 'Keine Unterwäsche oder Dessous.\n') + `MODE-ABWECHSLUNG – wichtig: Kein Outfit darf einem ihrer letzten Posts ähneln (Schnitt, Kleidungsstück, Farbe, Material). Kein klassischer Business-/Hosenanzug und kein Power-Blazer-Look, außer er wird ausdrücklich gewünscht. Jeder der Vorschläge bekommt eine ANDERE Stilrichtung, in dieser Reihenfolge (passend zu Ort, Wetter und Wunsch abwandeln, sexy, aber stilvoll):\n${richtungen.map((r, k) => `${k + 1}. ${r}`).join('\n')}\nLeicht transparente Stoffe (Chiffon, Organza, Tüll, Mesh, Spitze) sind ausdrücklich erwünscht, wenn darunter etwas Blickdichtes getragen wird oder sie als Einsatz/Ärmel/Lage dienen. Ein ausdrücklicher Wunsch der Nutzerin geht vor.\n` + (idee ? `WUNSCH DER NUTZERIN – hat Vorrang vor Kapitel, Jahreszeit und Trends, ALLE Vorschläge setzen ihn genau und sichtbar um: ${idee}\n` : '') +
      (BADE_RE.test(idee || '') ? 'BADEMODE GEWÜNSCHT: In ALLEN Vorschlägen trägt sie sichtbar einen modischen ZWEITEILIGEN BIKINI wie aus einem Bademode-Katalog – KEINEN Badeanzug, außer „Badeanzug“ steht ausdrücklich im Wunsch – kein Bademantel, kein Handtuch drüber, keine Alltagskleidung. Ort ist eindeutig Therme/Schwimmbad/Pool/Strand/Spa, das Wasser oder Becken ist im Bild zu sehen; im Winter einfach drinnen (Therme, Hotel-Pool, Spa). outfit_en beginnt mit dem Bikini (Schnitt, Farbe, Material), szene_en zeigt Ganzkörper oder Dreiviertel, damit man die Bademode sieht. Sexy, aber stilvoll wie bei Top-Influencerinnen.\n' : '') + `Plane genau ${anzahl} neue Posts.`, POSTS_TOOL, 12000);
    const list = arr(i.posts).slice(0, anzahl).map(x => {
      let tags = arr(x.hashtags).map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1);
      for (const must of ['#KIgeneriert', '#AIinfluencer']) if (!tags.some(t => t.toLowerCase() === must.toLowerCase())) tags.push(must);
      return { trend: s(x.trend, 160), outfit_de: s(x.outfit_de, 400), szene_de: s(x.szene_de, 400), foto_en: s(x.foto_en, 800), szene_en: s(x.szene_en, 2500), outfit_en: s(x.outfit_en, 1200), dessous: dessousOk && (x.dessous === true || dessousWunsch), ort: s(x.ort, 80), caption: s(x.caption, 1500), hashtags: tags.slice(0, 15), ...(leben ? { kapitel: leben.kapitel, tag: leben.tag } : {}) };
    }).filter(x => x.szene_en);
    if (!list.length) throw new AiError(502, 'Die KI hat keine Posts geplant. Bitte noch einmal versuchen.');
    // Bademode gewünscht → Bikini erzwingen, falls die Planung trotzdem etwas anderes schreibt
    if (BADE_RE.test(idee || '') && !/badeanzug|einteiler|swimsuit/i.test(idee || '')) for (const x of list) if (!/bikini/i.test(x.outfit_en || '')) {
      x.outfit_en = `a two-piece bikini in a fashionable colour (separate bikini top and bikini bottoms, like in a swimwear catalogue)${x.outfit_en ? `; accessories: ${x.outfit_en.replace(/one-piece|swimsuit|bathing suit/gi, '')}` : ''}`;
      x.outfit_de = 'Zweiteiliger Bikini wie aus dem Bademode-Katalog';
    }
    const zuletzt = db.prepare(`SELECT plan_json FROM persona_posts WHERE persona_id = ? AND state <> 'vorschlag' ORDER BY id DESC LIMIT 4`).all(id).map(r => parse(r.plan_json, {}).perspektive_en).filter(Boolean);
    for (const x of list) { x.perspektive_en = zufallsPerspektive(zuletzt); zuletzt.push(x.perspektive_en); }
    // alte, nicht gewählte Auswahl verwerfen – es gibt immer nur eine offene Auswahl
    if (leben) db.prepare(`DELETE FROM persona_posts WHERE persona_id = ? AND state = 'vorschlag'`).run(id);
    const wahl = leben ? Date.now() : 0;
    // version startet eindeutig, damit der Browser nie ein altes Bild einer wiederverwendeten Nummer zeigt
    const ins = db.prepare(`INSERT INTO persona_posts (persona_id, plan_json, state, auto, wahl, version) VALUES (?, ?, ?, ?, ?, ?)`);
    const v0 = Math.floor(Date.now() / 1000);
    for (const x of list) ins.run(id, JSON.stringify(x), state === 'warten' ? 'warten' : 'vorschlag', auto ? 1 : 0, wahl, v0);
    return list.length;
  }

  async function createJob(id, wunsch, ersteAnzahl) {
    try {
      db.prepare(`UPDATE personas SET phase = 'profil', phase_note = '' WHERE id = ?`).run(id);
      const alt = parse(getP(id).profil_json, {});
      const pr = alt.look_en ? alt : await makeProfil(aiConfig(), wunsch);
      db.prepare(`UPDATE personas SET name = ?, profil_json = ?, phase = '' WHERE id = ?`).run(pr.name, JSON.stringify(pr), id);
      await makeRef(id);
      if (ersteAnzahl) { db.prepare(`UPDATE personas SET phase = 'plant' WHERE id = ?`).run(id); await planPosts(id, ersteAnzahl, '', false, 'vorschlag'); db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(id); run(id); }
    } catch (e) {
      console.warn(`Influencerin ${id}:`, e.message);
      db.prepare(`UPDATE personas SET phase = 'fehler', phase_note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 600), id);
    } finally { touch(id); }
  }

  const needKeys = () => { const c = aiConfig();
    if (!c.key) throw new HttpError(400, 'Es ist noch kein KI-Schlüssel (Anthropic) hinterlegt. Ein Admin kann ihn unter „KI“ eintragen.');
    if (!c.openaiKey) throw new HttpError(400, 'Für die Bilder fehlt noch der Schlüssel für die Bild-KI (OpenAI). Ein Admin kann ihn unter „KI“ eintragen.'); };
  const getPost = id => { const r = db.prepare('SELECT * FROM persona_posts WHERE id = ?').get(id); if (!r) throw new HttpError(404, 'Post nicht gefunden'); return r; };
  const sendImg = (res, f) => {
    const file = f && path.join(DIR, path.basename(f));
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  };

  // ---------- Routen ----------
  route('GET', '/api/personas', (req, res, u) => {
    needUser(u);
    return db.prepare(`SELECT p.id, p.name, p.phase, p.ref_version, p.ref_file IS NOT NULL AS has_ref, p.auto_json,
        (SELECT COUNT(*) FROM persona_posts q WHERE q.persona_id = p.id AND q.file IS NOT NULL) AS bilder,
        (SELECT q.id FROM persona_posts q WHERE q.persona_id = p.id AND q.file IS NOT NULL ORDER BY q.id DESC LIMIT 1) AS thumb,
        (SELECT q.version FROM persona_posts q WHERE q.persona_id = p.id AND q.file IS NOT NULL ORDER BY q.id DESC LIMIT 1) AS thumb_v
      FROM personas p ORDER BY p.updated_at DESC`).all().map(({ auto_json, ...r }) => ({ ...r, auto: !!parse(auto_json, {}).an, running: running.has(r.id) }));
  });
  route('POST', '/api/personas', async (req, res, u) => {
    needUser(u); needKeys();
    const b = await readJson(req), q = b.qualitaet === 'high' ? 'high' : 'medium';
    let wunsch = str(b.wunsch, 2000);
    const bk = b.baukasten && typeof b.baukasten === 'object' ? b.baukasten : null;
    if (bk) {
      const zeilen = [];
      if (str(bk.name, 60)) zeilen.push(`Name: ${str(bk.name, 60)}`);
      const alter = Math.min(Math.max(Math.round(Number(bk.alter) || 28), 25), 45);
      zeilen.push(`Alter: ${alter} (${alter} years old)`);
      for (const m of arr(bk.merkmale).slice(0, 20)) if (m && str(m.feld, 60) && str(m.wahl, 300)) zeilen.push(`${str(m.feld, 60)}: ${str(m.wahl, 300)}${str(m.en, 500) ? ` (${str(m.en, 500)})` : ''}`);
      if (str(bk.leben, 800)) zeilen.push(`Ihr Leben: ${str(bk.leben, 800)}`);
      wunsch = 'Vorgaben aus dem Baukasten (exakt übernehmen):\n- ' + zeilen.join('\n- ');
    }
    const anzahl = Math.min(Math.max(Math.round(Number(b.anzahl) || 0), 0), 6);
    const id = Number(db.prepare(`INSERT INTO personas (wunsch, quality, created_by, phase) VALUES (?, ?, ?, 'profil')`).run(wunsch, q, u.id).lastInsertRowid);
    createJob(id, wunsch, anzahl);
    return out(getP(id));
  });
  route('GET', '/api/personas/:id', (req, res, u, p) => { needUser(u); return out(getP(Number(p.id))); });
  route('PUT', '/api/personas/:id', async (req, res, u, p) => {
    needUser(u);
    const ps = getP(Number(p.id)), b = await readJson(req), pr = parse(ps.profil_json, {});
    if (b.profil && typeof b.profil === 'object') {
      for (const k of ['name', 'kurz', 'look_en', 'koerper_en', 'foto_stil_en', 'stil_en', 'persoenlichkeit', 'bio']) if (typeof b.profil[k] === 'string') pr[k] = b.profil[k].trim().slice(0, k === 'look_en' ? 1500 : 1200);
      if (Array.isArray(b.profil.themen)) pr.themen = b.profil.themen.map(x => s(String(x), 80)).filter(Boolean).slice(0, 10);
      if (pr.bio && !/KI/i.test(pr.bio)) pr.bio = (pr.bio + ' · KI-generiert').trim();
    }
    const q = ['medium', 'high'].includes(b.qualitaet) ? b.qualitaet : ps.quality;
    if (['', 'openai', 'flux'].includes(b.engine)) db.prepare('UPDATE personas SET engine = ? WHERE id = ?').run(b.engine, ps.id);
    if (typeof b.dessous === 'boolean') db.prepare('UPDATE personas SET dessous = ? WHERE id = ?').run(b.dessous ? 1 : 0, ps.id);
    db.prepare(`UPDATE personas SET name = ?, profil_json = ?, quality = ?, updated_at = datetime('now') WHERE id = ?`).run(pr.name || ps.name, JSON.stringify(pr), q, ps.id);
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/retry', (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id));
    if (['profil', 'referenz', 'plant'].includes(ps.phase)) throw new HttpError(409, 'Läuft gerade schon.');
    createJob(ps.id, ps.wunsch, 0);
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/referenz', (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id));
    if (ps.phase || running.has(ps.id)) throw new HttpError(409, 'Bitte warten, bis die laufenden Bilder fertig sind.');
    makeRef(ps.id).catch(() => {});
    return out(getP(ps.id));
  });
  // Gesicht/Aussehen auf Deutsch ändern lassen: Claude passt das Profil an, danach neues Referenzbild
  route('POST', '/api/personas/:id/anpassen', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id)), b = await readJson(req), w = str(b.wunsch, 1000);
    if (!w) throw new HttpError(400, 'Bitte schreib, was anders sein soll.');
    if (ps.phase || running.has(ps.id)) throw new HttpError(409, 'Bitte warten, bis die laufenden Bilder fertig sind.');
    db.prepare(`UPDATE personas SET phase = 'profil', phase_note = '' WHERE id = ?`).run(ps.id);
    (async () => {
      try {
        const alt = parse(ps.profil_json, {});
        const pr = await makeProfil(aiConfig(), `Ändere NUR das: ${w}\nAlles andere bleibt exakt wie im bisherigen Profil.`, alt);
        db.prepare(`UPDATE personas SET name = ?, profil_json = ?, phase = '' WHERE id = ?`).run(pr.name, JSON.stringify(pr), ps.id);
        await makeRef(ps.id);
      } catch (e) { db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Anpassen fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id); }
      finally { touch(ps.id); }
    })();
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/posts', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (!ps.ref_file) throw new HttpError(409, 'Zuerst muss das Referenzbild fertig sein.');
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    const anzahl = Math.min(Math.max(Math.round(Number(b.anzahl) || 3), 1), 6);
    db.prepare(`UPDATE personas SET phase = 'plant', phase_note = '' WHERE id = ?`).run(ps.id);
    planPosts(ps.id, anzahl, str(b.idee, 1000), false, b.direkt === true ? 'warten' : 'vorschlag')
      .then(() => { db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id); run(ps.id); })
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Planen fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/neu', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (!ps.ref_file) throw new HttpError(409, 'Zuerst muss das Referenzbild fertig sein.');
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    db.prepare(`UPDATE personas SET phase = 'plant', phase_note = '' WHERE id = ?`).run(ps.id);
    neueAuswahl(ps.id, str(b.wunsch, 1000), false)
      .then(() => db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id))
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Vorschläge fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  // Einen der 3 Vorschläge nehmen: Bild entsteht, die anderen fallen weg, ihr Leben geht einen Tag weiter
  function waehlen(r, edits) {
    const plan = parse(r.plan_json, {});
    for (const k of ['caption', 'outfit_en', 'szene_en', 'foto_en']) if (typeof edits[k] === 'string' && edits[k].trim()) plan[k] = edits[k].trim().slice(0, 2500);
    if (Array.isArray(edits.hashtags)) plan.hashtags = edits.hashtags.map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 15);
    db.prepare(`UPDATE persona_posts SET plan_json = ?, state = 'warten' WHERE id = ?`).run(JSON.stringify(plan), r.id);
    if (r.wahl) {
      db.prepare(`DELETE FROM persona_posts WHERE persona_id = ? AND wahl = ? AND state = 'vorschlag'`).run(r.persona_id, r.wahl);
      const l = lebenOf(r.persona_id);
      if (l.kapitel && plan.kapitel === l.kapitel.titel) { l.kapitel.erledigt = Math.max(l.kapitel.erledigt || 0, plan.tag || 0); saveLeben(r.persona_id, l); }
    }
    run(r.persona_id);
  }
  // Während das Bild entsteht, schon die nächsten 3 Vorschläge (und ggf. das nächste Kapitel samt Recherche) vorbereiten
  function vorbereiten(id) {
    if (!r0(id)) return;
    db.prepare(`UPDATE personas SET phase = 'plant' WHERE id = ?`).run(id);
    neueAuswahl(id, '', false)
      .then(() => db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(id))
      .catch(e => { console.warn('Vorbereiten fehlgeschlagen:', e.message); db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(id); })
      .finally(() => touch(id));
  }
  const r0 = id => { const ps = getP(id); return !ps.phase && !db.prepare(`SELECT 1 FROM persona_posts WHERE persona_id = ? AND state = 'vorschlag'`).get(id); };
  route('POST', '/api/persona-posts/:id/waehlen', async (req, res, u, p) => {
    needUser(u); needKeys();
    const r = getPost(Number(p.id)), b = await readJson(req);
    if (r.state !== 'vorschlag') throw new HttpError(409, 'Dieser Vorschlag wurde schon gewählt.');
    waehlen(r, b);
    vorbereiten(r.persona_id);
    return out(getP(r.persona_id));
  });
  route('POST', '/api/personas/:id/kapitel', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    const w = str(b.wunsch, 600);
    if (b.sofort === false) { const l = lebenOf(ps.id); l.wunsch = w; saveLeben(ps.id, l); return out(getP(ps.id)); }
    db.prepare(`UPDATE personas SET phase = 'kapitel', phase_note = '' WHERE id = ?`).run(ps.id);
    planKapitel(ps.id, w)
      .then(() => { db.prepare(`DELETE FROM persona_posts WHERE persona_id = ? AND state = 'vorschlag'`).run(ps.id); db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id); })
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Kapitel planen fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  route('PUT', '/api/personas/:id/leben', async (req, res, u, p) => {
    needUser(u);
    const ps = getP(Number(p.id)), b = await readJson(req), l = lebenOf(ps.id);
    l.basis = l.basis || {};
    if (typeof b.wohnort === 'string') l.basis.wohnort = str(b.wohnort, 80);
    if (typeof b.beruf === 'string') l.basis.beruf = str(b.beruf, 80);
    saveLeben(ps.id, l);
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/trends', (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id));
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    db.prepare(`UPDATE personas SET phase = 'trends', phase_note = '' WHERE id = ?`).run(ps.id);
    researchTrends(ps.id)
      .then(() => db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id))
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Trend-Recherche fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  route('POST', '/api/persona-posts/:id/freigeben', async (req, res, u, p) => {
    needUser(u); needKeys();
    const r = getPost(Number(p.id)), b = await readJson(req);
    if (r.state !== 'vorschlag') throw new HttpError(409, 'Dieser Post ist schon freigegeben.');
    const plan = parse(r.plan_json, {});
    for (const k of ['caption', 'outfit_en', 'szene_en', 'foto_en']) if (typeof b[k] === 'string' && b[k].trim()) plan[k] = b[k].trim().slice(0, 2500);
    if (Array.isArray(b.hashtags)) plan.hashtags = b.hashtags.map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 15);
    db.prepare(`UPDATE persona_posts SET plan_json = ?, state = 'warten' WHERE id = ?`).run(JSON.stringify(plan), r.id);
    run(r.persona_id);
    return out(getP(r.persona_id));
  });
  route('POST', '/api/personas/:id/freigeben', (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id));
    db.prepare(`UPDATE persona_posts SET state = 'warten' WHERE persona_id = ? AND state = 'vorschlag'`).run(ps.id);
    run(ps.id);
    return out(getP(ps.id));
  });
  route('PUT', '/api/personas/:id/auto', async (req, res, u, p) => {
    needUser(u);
    const ps = getP(Number(p.id)), b = await readJson(req), c = { ...AUTO_DEF, ...parse(ps.auto_json, {}) };
    const times = Array.isArray(b.zeiten) ? b.zeiten.map(String).filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).sort() : c.zeiten;
    const next = {
      an: typeof b.an === 'boolean' ? b.an : c.an,
      proTag: Math.min(Math.max(Math.round(Number(b.proTag) || c.proTag), 1), 3),
      zeiten: times.length ? times.slice(0, 3) : c.zeiten,
      maxBilder: Math.min(Math.max(Math.round(Number(b.maxBilder) || c.maxBilder), 1), 50),
      freigabe: typeof b.freigabe === 'boolean' ? b.freigabe : c.freigabe,
    };
    while (next.zeiten.length < next.proTag) next.zeiten.push(['18:00', '12:00', '08:00'].find(t => !next.zeiten.includes(t)));
    next.zeiten.sort();
    db.prepare('UPDATE personas SET auto_json = ? WHERE id = ?').run(JSON.stringify(next), ps.id);
    return out(getP(ps.id));
  });
  route('DELETE', '/api/personas/:id', (req, res, u, p) => {
    needUser(u);
    const ps = getP(Number(p.id));
    db.prepare('SELECT file FROM persona_posts WHERE persona_id = ?').all(ps.id).forEach(r => r.file && fs.rm(path.join(DIR, r.file), () => {}));
    if (ps.ref_file) fs.rm(path.join(DIR, ps.ref_file), () => {});
    if (ps.face_file) fs.rm(path.join(DIR, ps.face_file), () => {});
    if (ps.body_file) fs.rm(path.join(DIR, ps.body_file), () => {});
    db.prepare('DELETE FROM persona_posts WHERE persona_id = ?').run(ps.id);
    db.prepare('DELETE FROM personas WHERE id = ?').run(ps.id);
    return { ok: true };
  });
  route('GET', '/api/persona-ref/:id', (req, res, u, p) => { needUser(u); sendImg(res, getP(Number(p.id)).ref_file); });
  route('GET', '/api/persona-body/:id', (req, res, u, p) => { needUser(u); sendImg(res, getP(Number(p.id)).body_file); });
  route('GET', '/api/persona-face/:id', (req, res, u, p) => { needUser(u); sendImg(res, getP(Number(p.id)).face_file); });
  route('GET', '/api/persona-post-images/:id', (req, res, u, p) => { needUser(u); sendImg(res, getPost(Number(p.id)).file); });
  route('PUT', '/api/persona-posts/:id', async (req, res, u, p) => {
    needUser(u);
    const r = getPost(Number(p.id)), b = await readJson(req), plan = parse(r.plan_json, {});
    if (typeof b.caption === 'string') plan.caption = b.caption.trim().slice(0, 1500);
    if (Array.isArray(b.hashtags)) plan.hashtags = b.hashtags.map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 15);
    if (typeof b.szene_en === 'string' && b.szene_en.trim()) plan.szene_en = b.szene_en.trim().slice(0, 2500);
    if (typeof b.outfit_en === 'string' && b.outfit_en.trim()) plan.outfit_en = b.outfit_en.trim().slice(0, 1200);
    if (typeof b.foto_en === 'string') plan.foto_en = b.foto_en.trim().slice(0, 800);
    db.prepare('UPDATE persona_posts SET plan_json = ? WHERE id = ?').run(JSON.stringify(plan), r.id);
    return out(getP(r.persona_id));
  });
  route('POST', '/api/persona-posts/:id/redo', async (req, res, u, p) => {
    needUser(u); needKeys();
    const r = getPost(Number(p.id)), b = await readJson(req);
    if (r.state === 'laeuft') throw new HttpError(409, 'Das Bild entsteht gerade.');
    const hint = typeof b.hinweis === 'string' ? b.hinweis.trim().slice(0, 600) : '';
    db.prepare(`UPDATE persona_posts SET state = 'warten', note = '', hint = ? WHERE id = ?`).run(hint, r.id);
    run(r.persona_id);
    return out(getP(r.persona_id));
  });
  const STIL_TOOL = { name: 'fotolook', description: 'Den Bildlook speichern.', input_schema: { type: 'object', required: ['foto_stil_en', 'kurz_de'], properties: {
    foto_stil_en: { type: 'string', description: 'Genaue englische Beschreibung des fotografischen Looks (nicht Person, Ort oder Outfit)' },
    kurz_de: { type: 'string', description: 'Ein deutscher Satz: was den Look ausmacht' } } } };
  route('POST', '/api/persona-posts/:id/stil', async (req, res, u, p) => {
    needUser(u); needKeys();
    const r = getPost(Number(p.id)), ps = getP(r.persona_id), pr = parse(ps.profil_json, {});
    if (!r.file) throw new HttpError(409, 'Dieser Post hat noch kein Bild.');
    if (ps.stil_post === r.id) { // wieder entfernen
      delete pr.foto_stil_en; delete pr.foto_stil_de;
      db.prepare('UPDATE personas SET stil_post = 0, profil_json = ? WHERE id = ?').run(JSON.stringify(pr), ps.id);
      return out(getP(ps.id));
    }
    const buf = readFile(r.file);
    const i = await askToolHttp(aiConfig(), undefined, [imgBlock(buf), { type: 'text', text:
      `Dieses Foto einer (KI-)Influencerin wirkt absolut echt – wie ein reales Handyfoto. Beschreibe auf Englisch sehr genau NUR den fotografischen Look, damit eine Bild-KI künftig jedes Foto genauso echt aussehen lässt: Kamera und Objektiv-Wirkung (z. B. smartphone main camera, focal length feel), wer fotografiert und aus welcher Höhe/Entfernung, Bildausschnitt, Schärfentiefe (wie scharf ist der Hintergrund), Lichtquellen und Lichtqualität, Blitz ja/nein, Weißabgleich und Farben, Kontrast und HDR-Wirkung, Schärfe, Rauschen/Körnung, Hautdarstellung, Natürlichkeit von Pose und Ausdruck, typische kleine Unperfektheiten. NICHT beschreiben: Person, Gesicht, Ort, Outfit. Speichere mit dem Werkzeug „fotolook“.` }], STIL_TOOL, 2000);
    pr.foto_stil_en = s(i.foto_stil_en, 1500); pr.foto_stil_de = s(i.kurz_de, 300);
    db.prepare('UPDATE personas SET stil_post = ?, profil_json = ? WHERE id = ?').run(r.id, JSON.stringify(pr), ps.id);
    return out(getP(ps.id));
  });
  route('POST', '/api/persona-posts/:id/vorlage', (req, res, u, p) => {
    needUser(u);
    const r = getPost(Number(p.id)), ps = getP(r.persona_id);
    if (!r.file) throw new HttpError(409, 'Dieser Post hat noch kein Bild.');
    let v = vorlagenOf(ps);
    v = v.includes(r.id) ? v.filter(x => x !== r.id) : [r.id, ...v].slice(0, 2);
    db.prepare('UPDATE personas SET vorlagen = ? WHERE id = ?').run(JSON.stringify(v), ps.id);
    return out(getP(ps.id));
  });
  route('DELETE', '/api/persona-posts/:id', (req, res, u, p) => {
    needUser(u);
    const r = getPost(Number(p.id));
    if (r.state === 'laeuft') throw new HttpError(409, 'Das Bild entsteht gerade.');
    if (r.file) fs.rm(path.join(DIR, r.file), () => {});
    db.prepare('DELETE FROM persona_posts WHERE id = ?').run(r.id);
    return out(getP(r.persona_id));
  });

  // ---------- Storys: Alltags-Momente im Hochformat 9:16 ----------
  db.exec(`CREATE TABLE IF NOT EXISTS persona_stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    plan_json TEXT NOT NULL DEFAULT '{}',
    state TEXT NOT NULL DEFAULT 'vorschlag',
    file TEXT, note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.prepare(`UPDATE persona_stories SET state = 'warten' WHERE state = 'laeuft'`).run();
  const STORY_TOOL = { name: 'storys', description: 'Die Storys speichern.', input_schema: { type: 'object', required: ['storys'], properties: { storys: { type: 'array', minItems: 2, maxItems: 6, items: { type: 'object',
    required: ['mit_ihr', 'szene_de', 'szene_en', 'foto_en', 'text'], properties: {
      mit_ihr: { type: 'boolean', description: 'true = sie ist zu sehen (Selfie, Spiegel, Schnappschuss); false = nur ihre Perspektive ohne Person (Kaffee in der Hand, Aussicht, Essen, Auto von innen, Schreibtisch …)' },
      szene_de: { type: 'string', description: 'Deutsch, ein Satz: was die Story zeigt' },
      szene_en: { type: 'string', description: 'Englisch, genau: Motiv, Ort, Uhrzeit, Licht, Details. Bei mit_ihr=false nur Hände/Beine von ihr oder gar keine Person.' },
      outfit_en: { type: 'string', description: 'Nur bei mit_ihr=true: ihr Outfit – an diesem Tag dasselbe wie im heutigen Post, außer die Situation ist eine andere (Sport, Schlafanzug morgens, Bademantel …)' },
      foto_en: { type: 'string', description: 'Englisch: typische Story-Ästhetik – schneller, beiläufiger Handy-Schnappschuss im Hochformat 9:16, z. B. front camera selfie, POV shot looking down, quick snap through a window, slightly tilted, imperfect framing' },
      text: { type: 'string', description: 'Kurzer deutscher Story-Text, den sie drüberschreiben würde (locker, max. 8 Wörter, gern mit 1 Emoji)' },
      sticker: { type: 'string', description: 'Optional: Sticker-Idee für Instagram, z. B. Umfrage „Glühwein oder Kinderpunsch?“, Frage-Sticker, Emoji-Slider, Ort-Sticker' },
      uhrzeit: { type: 'string', description: 'Ungefähre Uhrzeit, z. B. 07:40' } } } } } } };
  const storyOut = id => db.prepare('SELECT id, plan_json, state, note, version, created_at, file IS NOT NULL AS has_image FROM persona_stories WHERE persona_id = ? ORDER BY id DESC LIMIT 40').all(id).map(({ plan_json, ...r }) => ({ ...r, plan: parse(plan_json, {}) }));
  async function storysPlanen(id, anzahl, wunsch) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig(), l = lebenOf(id), k = l.kapitel;
    const heute = db.prepare(`SELECT plan_json FROM persona_posts WHERE persona_id = ? AND state <> 'vorschlag' ORDER BY id DESC LIMIT 1`).get(id);
    const hp = heute ? parse(heute.plan_json, {}) : null;
    const alt = db.prepare(`SELECT plan_json FROM persona_stories WHERE persona_id = ? ORDER BY id DESC LIMIT 12`).all(id).map(r => parse(r.plan_json, {}).szene_de).filter(Boolean);
    const i = await askTool(cfg, `Du planst Instagram-Storys für eine erfundene, offen als KI gekennzeichnete Influencerin. Storys sind ehrlich, spontan und alltäglich – genau das macht ein Profil glaubwürdig: kleine Momente des Tages, nicht perfekt inszeniert. Mische Storys MIT ihr (Spiegel-Selfie, Selfie mit Frontkamera, Schnappschuss) und OHNE Person (ihre Perspektive: Kaffee in der Hand, Aussicht, Essen, Arbeitsplatz, Auto von innen, Füße im Sand …). Gerade die ganz normalen Momente sind wichtig, wie bei einer echten Frau: morgens Kaffee im Bett oder am Fenster, Frühstück, Weg zur Arbeit (Bahn, Auto), Arbeitsplatz und Mittagspause, Fitnessstudio, Einkaufen, Kochen, Wäsche, Freundin treffen, abends auf der Couch mit Decke, Tee oder Wein und Serie, Skincare-Routine vor dem Schlafen, Nachttisch mit Buch, verschlafenes Selfie am Morgen. Gemütlich, echt, ein bisschen chaotisch – nicht perfekt. Im Urlaub entsprechend: Hotelzimmer, Frühstück, Pool, Sonnenuntergang, Packen. Alles muss zu diesem Tag ihres Lebens passen und in zeitlicher Reihenfolge über den Tag verteilt sein. ${GRENZEN}\nSpeichere mit dem Werkzeug „storys“.`,
      `Heute ist ${heuteDe()}.\nSie: ${pr.name}, ${pr.alter}. ${pr.kurz || ''} Wohnort/Beruf: ${l.basis?.wohnort || ''} ${l.basis?.beruf || ''}\n` +
      (k ? `Aktuelles Kapitel: „${k.titel}“ in ${k.ort}, Tag ${Math.min((k.erledigt || 0) || 1, k.tage)} von ${k.tage}. Ablauf: ${k.ablauf.join(' | ')}. Wetter/Kleidung: ${k.wetter}\n` : '') +
      (hp ? `Ihr heutiger Post: ${hp.ort || ''} – ${hp.szene_de || ''}. Outfit heute: ${hp.outfit_en || hp.outfit_de || ''}\n` : '') +
      (alt.length ? `Letzte Storys (nicht wiederholen): ${alt.join(' | ')}\n` : '') + (wunsch ? `Wunsch: ${wunsch}\n` : '') +
      `Plane genau ${anzahl} Storys, etwa die Hälfte ohne Person.`, STORY_TOOL, 5000);
    db.prepare(`DELETE FROM persona_stories WHERE persona_id = ? AND state = 'vorschlag'`).run(id);
    const ins = db.prepare(`INSERT INTO persona_stories (persona_id, plan_json, state, version) VALUES (?, ?, 'vorschlag', ?)`), v0 = Math.floor(Date.now() / 1000);
    for (const x of arr(i.storys).slice(0, anzahl)) ins.run(id, JSON.stringify({ mit_ihr: x.mit_ihr !== false, szene_de: s(x.szene_de, 300), szene_en: s(x.szene_en, 1500), outfit_en: s(x.outfit_en, 800), foto_en: s(x.foto_en, 600), text: s(x.text, 80), sticker: s(x.sticker, 160), uhrzeit: s(x.uhrzeit, 10) }), v0);
  }
  async function storyMachen(sid) {
    const row = db.prepare('SELECT * FROM persona_stories WHERE id = ?').get(sid);
    if (!row) return;
    const p = getP(row.persona_id), pr = parse(p.profil_json, {}), plan = parse(row.plan_json, {}), cfg = aiConfig();
    db.prepare(`UPDATE persona_stories SET state = 'laeuft', note = '' WHERE id = ?`).run(sid);
    try {
      const refs = [], info = [];
      if (plan.mit_ihr) {
        const face = readFile(p.face_file), body = readFile(p.body_file), sheet = readFile(p.ref_file);
        if (face) { refs.push(face); info.push(`Input image ${refs.length} is a close-up of her face – identity reference.`); }
        if (body) { refs.push(body); info.push(`Input image ${refs.length} shows her body shape and proportions.`); }
        if (!face && sheet) { refs.push(sheet); info.push(`Input image ${refs.length} is her reference sheet.`); }
        const heute = db.prepare(`SELECT file FROM persona_posts WHERE persona_id = ? AND file IS NOT NULL AND state IN ('fertig','warnung') ORDER BY id DESC LIMIT 1`).get(p.id), hb = heute && readFile(heute.file);
        if (hb) { refs.push(hb); info.push(`Input image ${refs.length} is today's post of the SAME woman – same face, hair and (if the situation fits) the same outfit.`); }
      }
      const prompt = `${REAL}
This is a casual Instagram STORY photo in vertical 9:16 format: quick, spontaneous, everyday, less posed than a feed post.
${info.join('\n')}
${plan.mit_ihr ? `She is the same fictional adult woman (${pr.alter}) as in the references, identical face and body: ${pr.look_en}\nOutfit: ${plan.outfit_en || 'the same outfit as in today\'s post'}\nInstagram-safe: no nudity, no underwear or lingerie, nothing see-through.` : 'NO person visible except possibly her hands, arms or feet from her own point of view (natural nails, realistic hands with five fingers). Do not show any face.'}
${pr.foto_stil_en ? `Photographic look: ${pr.foto_stil_en}\n` : ''}Photo: ${plan.szene_en}
Photo technique: ${plan.foto_en || 'quick smartphone snapshot'}
${plan.mit_ihr ? `Camera angle and head position: ${zufallsPerspektive()}. Do not copy the head angle or pose of the reference images.\n` : ''}No text, no captions, no stickers, no watermark, no logos or brand names anywhere (signs and screens unreadable).`;
      let last = null, fehler = [];
      for (let k = 0; k < 2; k++) {
        const buf = await bild(cfg, p, prompt + (fehler.length ? `\nA PREVIOUS ATTEMPT WAS REJECTED: ${fehler.join(' ')}` : ''), refs, quality(p), 4, false, '9:16');
        last = buf;
        const pruef = [];
        if (plan.mit_ihr && refs[0]) pruef.push({ type: 'text', text: 'Vorlage – ihr Gesicht:' }, imgBlock(refs[0]));
        const res = await check(cfg, [...pruef, { type: 'text', text: 'Story-Bild, zu prüfen:' }, imgBlock(buf), { type: 'text', text:
          `Prüfe dieses Story-Bild: Wirkt es wie ein echtes, spontanes Handyfoto (Realismus 1–10 in „realismus“, unter ${MIN_REAL} ist ein Fehler)? Keine verformten Hände oder Finger, kein Text, kein Logo.${plan.mit_ihr ? ` Ist es eindeutig dieselbe Frau wie in der Vorlage (Gesicht 1–10 in „gesicht“, unter ${MIN_GESICHT} ist ein Fehler)? Instagram-tauglich, eindeutig erwachsen.` : ' Es darf kein Gesicht zu sehen sein.'} Zeigt es ungefähr: ${plan.szene_en}? Speichere mit „pruefung“.` }]);
        if (res && res.realismus && res.realismus < MIN_REAL) { res.ok = false; res.fehler.push(`Wirkt nicht echt genug (${res.realismus}/10).`); }
        if (res && plan.mit_ihr && res.gesicht && res.gesicht < MIN_GESICHT) { res.ok = false; res.fehler.push(`Gesicht nicht gleich (${res.gesicht}/10).`); }
        if (!res || res.ok) { fehler = []; break; }
        fehler = res.fixes.length ? res.fixes : res.fehler;
      }
      const DIRS = path.join(DIR, 'storys'); fs.mkdirSync(DIRS, { recursive: true });
      const file = `p${p.id}-s${sid}-${Date.now()}.jpg`;
      fs.writeFileSync(path.join(DIRS, file), last);
      if (row.file) fs.rm(path.join(DIRS, row.file), () => {});
      db.prepare(`UPDATE persona_stories SET state = 'fertig', file = ?, note = ?, version = version + 1 WHERE id = ?`).run(file, fehler.length ? 'Nicht ganz perfekt – bei Bedarf „Neu“ tippen.' : '', sid);
    } catch (e) {
      db.prepare(`UPDATE persona_stories SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 600), sid);
    }
    touch(p.id);
  }
  const storyRunning = new Set();
  async function storyRun(id) {
    if (storyRunning.has(id)) return;
    storyRunning.add(id);
    try { for (;;) { const nx = db.prepare(`SELECT id FROM persona_stories WHERE persona_id = ? AND state = 'warten' ORDER BY id LIMIT 1`).get(id); if (!nx) break; await storyMachen(nx.id); } }
    finally { storyRunning.delete(id); }
  }
  setTimeout(() => db.prepare(`SELECT DISTINCT persona_id FROM persona_stories WHERE state = 'warten'`).all().forEach(r => storyRun(r.persona_id)), 8000).unref();
  const getStory = id => { const r = db.prepare('SELECT * FROM persona_stories WHERE id = ?').get(id); if (!r) throw new HttpError(404, 'Story nicht gefunden'); return r; };
  route('POST', '/api/personas/:id/storys', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (!ps.ref_file) throw new HttpError(409, 'Zuerst muss das Referenzbild fertig sein.');
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    try { await storysPlanen(ps.id, Math.min(Math.max(Math.round(Number(b.anzahl) || 4), 2), 6), str(b.wunsch, 500)); }
    catch (e) { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message); }
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/storys-erstellen', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id)), b = await readJson(req);
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Boolean) : null;
    const rows = db.prepare(`SELECT id, plan_json FROM persona_stories WHERE persona_id = ? AND state = 'vorschlag'`).all(ps.id);
    for (const r of rows) {
      if (ids && !ids.includes(r.id)) { db.prepare('DELETE FROM persona_stories WHERE id = ?').run(r.id); continue; }
      const plan = parse(r.plan_json, {}), e = (b.texte || {})[r.id];
      if (typeof e === 'string') plan.text = e.trim().slice(0, 80);
      db.prepare(`UPDATE persona_stories SET plan_json = ?, state = 'warten' WHERE id = ?`).run(JSON.stringify(plan), r.id);
    }
    storyRun(ps.id);
    return out(getP(ps.id));
  });
  route('POST', '/api/persona-stories/:id/neu', (req, res, u, p) => {
    needUser(u); needKeys();
    const r = getStory(Number(p.id));
    if (r.state === 'laeuft') throw new HttpError(409, 'Die Story entsteht gerade.');
    db.prepare(`UPDATE persona_stories SET state = 'warten', note = '' WHERE id = ?`).run(r.id);
    storyRun(r.persona_id);
    return out(getP(r.persona_id));
  });
  route('DELETE', '/api/persona-stories/:id', (req, res, u, p) => {
    needUser(u);
    const r = getStory(Number(p.id));
    if (r.state === 'laeuft') throw new HttpError(409, 'Die Story entsteht gerade.');
    if (r.file) fs.rm(path.join(DIR, 'storys', r.file), () => {});
    db.prepare('DELETE FROM persona_stories WHERE id = ?').run(r.id);
    return out(getP(r.persona_id));
  });
  route('GET', '/api/persona-story-images/:id', (req, res, u, p) => {
    needUser(u);
    const r = getStory(Number(p.id)), f = r.file && path.join(DIR, 'storys', path.basename(r.file));
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(f).pipe(res);
  });

  // ---------- Stimme und sprechende Reels ----------
  const STIMMEN_TOOL = { name: 'stimmen', description: 'Drei verschiedene Stimmen beschreiben.', input_schema: { type: 'object', required: ['stimmen'], properties: {
    stimmen: { type: 'array', minItems: 3, maxItems: 3, description: 'Drei deutlich verschiedene Stimmen, die alle zu ihr passen (z. B. warm-weich, hell-lebendig, tiefer-rauchig)', items: { type: 'object', required: ['prompt_en', 'probe_de', 'kurz_de'], properties: {
      prompt_en: { type: 'string', description: 'Englische Beschreibung der Stimme für eine Stimm-KI: Alter (Ende 20), Klangfarbe, Tonhöhe, Tempo, Ausstrahlung, Sprechweise wie eine echte Instagram-Creatorin im lockeren Gespräch. Deutsche Muttersprachlerin, akzentfreies Hochdeutsch.' },
      probe_de: { type: 'string', description: 'Deutscher Probetext wie aus einem Frage-Video, 200–300 Zeichen: sie liest eine Frage vor und beginnt locker zu antworten' },
      kurz_de: { type: 'string', description: 'Kurz, wie die Stimme klingt (z. B. „Warm und weich, ruhiges Tempo“)' } } } } } } };
  const STIMME_TOOL = { name: 'stimme', description: 'Die Stimme beschreiben.', input_schema: { type: 'object', required: ['prompt_en', 'probe_de', 'kurz_de'], properties: {
    prompt_en: { type: 'string', description: 'Englische Beschreibung der Stimme für eine Stimm-KI: Alter, Klangfarbe, Tonhöhe, Tempo, Ausstrahlung, Sprechweise wie in Instagram-Stories. Sie ist deutsche Muttersprachlerin und spricht akzentfreies Hochdeutsch – keinen amerikanischen, englischen oder sonstigen Akzent, keinen Dialekt. Frei erfunden, keine echte Person nachahmen.' },
    probe_de: { type: 'string', description: 'Deutscher Probetext in ihrer Art, 200–350 Zeichen, natürlich und lebendig' },
    kurz_de: { type: 'string', description: 'Ein deutscher Satz: wie die Stimme klingt' } } } };
  const SKRIPT_TOOL = { name: 'reel', description: 'Das Reel speichern.', input_schema: { type: 'object', required: ['skript', 'bewegung_en'], properties: {
    skript: { type: 'string', description: 'Was sie sagt: Deutsch, Ich-Form, gesprochene Umgangssprache wie in einer Instagram-Story, 25–40 Wörter (ca. 10–15 Sekunden), starker erster Satz als Hook, endet mit einer Frage oder einem Augenzwinkern. Keine Emojis, keine Hashtags, Zahlen ausgeschrieben.' },
    bewegung_en: { type: 'string', description: 'Englisch: wie sie sich beim Sprechen bewegt (natürlich, wie eine echte Story: leichte Kopfbewegungen, Lächeln, Blinzeln, Blick in die Kamera, evtl. Haare zurückstreichen)' } } } };
  const stimmeOf = id => parse(getP(id).stimme_json, {});
  const HOCHDEUTSCH_V = 'A native German woman from Germany speaking perfect, accent-free standard High German (Hochdeutsch) with natural German pronunciation, vowels and intonation. Absolutely NO American, English or other foreign accent, no regional dialect. ';
  // 3 Stimmen zur Auswahl: nur Hörproben – dauerhaft angelegt (und bezahlt) wird erst die gewählte
  async function stimmenVorschlagen(id, wunsch) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig(), l = lebenOf(id);
    const i = await askTool(cfg, 'Du entwirfst Stimmen für eine erfundene, als KI gekennzeichnete Influencerin. Keine Stimme darf eine echte, bekannte Person nachahmen. Speichere mit dem Werkzeug „stimmen“.',
      `Sie: ${pr.name}, ${pr.alter} Jahre. ${pr.kurz || ''} ${pr.persoenlichkeit || ''} Wohnort: ${l.basis?.wohnort || ''}. Beruf: ${l.basis?.beruf || ''}.\n${wunsch ? `Wunsch für die Stimme: ${wunsch}\n` : ''}Alle drei sollen sehr natürlich, sympathisch und ein bisschen verführerisch klingen, wie eine echte junge Frau, die locker in ihre Handykamera spricht – nicht wie eine Sprecherin oder ein Werbespot. Immer akzentfreies Hochdeutsch.`, STIMMEN_TOOL, 3000);
    const liste = arr(i.stimmen).slice(0, 3);
    if (!liste.length) throw new AiError(502, 'Die KI hat keine Stimmen beschrieben.');
    const DIRV = path.join(DIR, 'voice'); fs.mkdirSync(DIRV, { recursive: true });
    const ergebnisse = await Promise.allSettled(liste.map(x => falVoiceDesign(cfg, HOCHDEUTSCH_V + s(x.prompt_en, 1200), s(x.probe_de, 500))));
    const st = stimmeOf(id);
    for (const k of arr(st.kandidaten)) if (k.probe) fs.rm(path.join(DIRV, k.probe), () => {});
    st.kandidaten = [];
    ergebnisse.forEach((e, k) => {
      if (e.status !== 'fulfilled') { console.warn('Stimme', k + 1, e.reason?.message); return; }
      const file = `p${id}-vk${k}-${Date.now()}.mp3`;
      if (e.value.preview) fs.writeFileSync(path.join(DIRV, file), e.value.preview);
      st.kandidaten.push({ voiceId: e.value.voiceId, prompt_en: s(liste[k].prompt_en, 1500), probe_de: s(liste[k].probe_de, 500), kurz: s(liste[k].kurz_de, 200), probe: e.value.preview ? file : null });
    });
    if (!st.kandidaten.length) throw ergebnisse[0].reason || new AiError(502, 'Keine Stimme erstellt.');
    st.kandidat_at = Date.now();
    db.prepare('UPDATE personas SET stimme_json = ? WHERE id = ?').run(JSON.stringify(st), id);
  }
  async function stimmeErstellen(id, wunsch) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig(), l = lebenOf(id);
    const i = await askTool(cfg, 'Du entwirfst die Stimme einer erfundenen KI-Influencerin. Speichere mit dem Werkzeug „stimme“.',
      `Sie: ${pr.name}, ${pr.alter} Jahre. ${pr.kurz || ''} ${pr.persoenlichkeit || ''} Wohnort: ${l.basis?.wohnort || ''}.\n${wunsch ? `Wunsch für die Stimme: ${wunsch}\n` : ''}Die Stimme soll warm, sympathisch und ein bisschen sexy wirken und perfekt zu ihr passen – immer akzentfreies Hochdeutsch einer deutschen Muttersprachlerin. Sie ist frei erfunden und darf keiner echten Person ähneln.`, STIMME_TOOL, 2000);
    // Hochdeutsch fest vorgeben, sonst klingt die Stimme leicht amerikanisch
    const HOCHDEUTSCH = 'A native German woman from Germany speaking perfect, accent-free standard High German (Hochdeutsch) with natural German pronunciation, vowels and intonation, like a German radio or TV presenter in casual mode. Absolutely NO American, English or other foreign accent, no anglicised R or vowels, no regional dialect. Eine deutsche Muttersprachlerin, akzentfreies Hochdeutsch. ';
    const v = await falVoiceDesign(cfg, HOCHDEUTSCH + s(i.prompt_en, 1200), s(i.probe_de, 500));
    // Stimme sofort einmal benutzen, damit fal.ai/MiniMax sie dauerhaft behält
    let probe = v.preview;
    try { const sp = await falSpeech(cfg, v.voiceId, s(i.probe_de, 500)); probe = sp.buf; } catch (e) { console.warn('Stimm-Test:', e.message); }
    const DIRV = path.join(DIR, 'voice'); fs.mkdirSync(DIRV, { recursive: true });
    const file = `p${id}-voice-${Date.now()}.mp3`;
    if (probe) fs.writeFileSync(path.join(DIRV, file), probe);
    const alt = stimmeOf(id); if (alt.probe) fs.rm(path.join(DIRV, alt.probe), () => {});
    db.prepare('UPDATE personas SET stimme_json = ? WHERE id = ?').run(JSON.stringify({ voiceId: v.voiceId, prompt_en: s(i.prompt_en, 1500), kurz: s(i.kurz_de, 300), probe: probe ? file : null, at: new Date().toISOString() }), id);
  }
  // KI-Kennzeichnung ins Video brennen (klein, halbtransparent, unten rechts) – braucht ffmpeg im Server
  const FONTS = ['/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/ttf-dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'];
  function labelVideo(inFile, outFile) {
    return new Promise(resolve => {
      const font = FONTS.find(f => fs.existsSync(f));
      const dt = `drawtext=${font ? `fontfile=${font}:` : ''}text='KI-generiert':fontsize=h*0.019:fontcolor=white@0.9:box=1:boxcolor=black@0.32:boxborderw=8:x=w-tw-28:y=h-th-28`;
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', inFile, '-vf', dt, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', outFile]);
      let err = ''; ff.stderr.on('data', d => { err += d; });
      ff.on('error', () => resolve(false));
      ff.on('close', code => { if (code !== 0) console.warn('ffmpeg:', err.slice(0, 300)); resolve(code === 0); });
    });
  }
  const reelBusy = new Set();
  async function reelMachen(reelId) {
    const rl = db.prepare('SELECT * FROM persona_reels WHERE id = ?').get(reelId);
    if (!rl || reelBusy.has(reelId)) return;
    reelBusy.add(reelId);
    db.prepare(`UPDATE persona_reels SET state = 'laeuft', note = '' WHERE id = ?`).run(reelId);
    try {
      const cfg = aiConfig(), st = stimmeOf(rl.persona_id);
      if (rl.art === 'frage') { if (!st.voiceId) throw new AiError(409, 'Zuerst ihre Stimme wählen.'); await frageBild(cfg, rl); Object.assign(rl, db.prepare('SELECT * FROM persona_reels WHERE id = ?').get(reelId)); }
      if (rl.art === 'gesang') { if (!st.gesang) throw new AiError(409, 'Zuerst ihre Gesangsstimme wählen.'); await gesangBild(cfg, rl); Object.assign(rl, db.prepare('SELECT * FROM persona_reels WHERE id = ?').get(reelId)); }
      const post = db.prepare('SELECT file, plan_json FROM persona_posts WHERE id = ?').get(rl.post_id), img = post && readFile(post.file);
      if (!img) throw new AiError(409, 'Das Foto zu diesem Reel fehlt.');
      let vid, hinweis = '';
      if (rl.art === 'outfit') {
        const o = await outfitVideo(cfg, rl, post);
        vid = { buf: o.buf }; hinweis = o.hinweis; fs.rm(o.roh, () => {});
      } else if (rl.art === 'gesang') {
        const mp3 = await gesangAudio(cfg, getP(rl.persona_id), rl), idee = parse(rl.idee_json, {});
        vid = await falTalkingVideo(cfg, img, 'data:audio/mpeg;base64,' + mp3.toString('base64'), `She suddenly starts to sing in public at ${idee.ort || 'a public place'} – with full emotion and a powerful voice: eyes partly closed, then open, expressive eyebrows, breathing between the lines, natural head and shoulder movement, one hand gesturing with the music. Perfectly realistic lip sync to the singing, mouth shapes match every word and long notes. The people around her slowly turn and look at her, surprised and impressed. Real candid vertical smartphone video filmed by a friend, slight handheld shake, real light of the place, realistic skin and teeth.`);
      } else if (rl.art === 'bewegt') {
        // Trend-Reel ohne Sprechen: das Foto wird zum echten Handyvideo
        const idee = parse(rl.idee_json, {}), plan = parse(post.plan_json, {});
        vid = await falImageToVideo(cfg, img, `A real, unedited smartphone video for an Instagram Reel, filmed like a genuine handheld phone clip – NOT CGI, NOT an animation. It starts exactly from the given photo: the SAME woman with the same face, hair, body, outfit, makeup and the same place and light. ${idee.bewegung_en || rl.bewegung}
Natural real-world motion and physics: hair and fabric move naturally, realistic walking, blinking and facial expressions, her face stays clearly the same person the whole time and keeps sharp and in focus. Real light and depth of field like a phone camera, slight natural handheld shake. Setting: ${plan.szene_en || ''}`, idee.dauer || 6, !!idee.ton);
      } else {
      if (!st.voiceId) throw new AiError(409, 'Zuerst ihre Stimme erstellen.');
      let sp;
      try { sp = await falSpeech(cfg, st.voiceId, rl.skript); }
      catch (e) { // Stimm-ID nicht mehr gültig: aus der gespeicherten Probe neu anlegen
        const probe = st.probe && fs.existsSync(path.join(DIR, 'voice', st.probe)) ? fs.readFileSync(path.join(DIR, 'voice', st.probe)) : null;
        if (!probe || e.status === 402) throw e;
        console.warn('Stimme neu anlegen:', e.message);
        st.voiceId = await falVoiceClone(cfg, probe);
        db.prepare('UPDATE personas SET stimme_json = ? WHERE id = ?').run(JSON.stringify(st), rl.persona_id);
        sp = await falSpeech(cfg, st.voiceId, rl.skript);
      }
      vid = await falTalkingVideo(cfg, img, sp.url, rl.art === 'frage'
        ? 'She sits in her armchair holding the question card. At the start she glances down at the card and reads the question aloud, then lowers the card a little, looks into the camera and answers naturally and personally: lively facial expressions, genuine smiles and laughs, small shrugs, natural gestures with her free hand, blinking, slight head tilts. Perfectly realistic lip sync. Real smartphone video on a tripod, natural warm light, realistic skin and teeth, the card text stays readable.'
        : `She talks naturally and casually straight into the phone camera like in an Instagram story, ${rl.bewegung || 'small natural head movements, blinking, warm smile'}. Real smartphone video, natural lighting, realistic skin and teeth, steady handheld framing.`);
      }
      const DIRR = path.join(DIR, 'reels'); fs.mkdirSync(DIRR, { recursive: true });
      const roh = path.join(DIRR, `r${reelId}-roh-${Date.now()}.mp4`), fertig = path.join(DIRR, `r${reelId}-${Date.now()}.mp4`);
      fs.writeFileSync(roh, vid.buf);
      const ok = await labelVideo(roh, fertig);
      if (ok) fs.rm(roh, () => {}); else fs.renameSync(roh, fertig);
      if (rl.file) fs.rm(path.join(DIRR, rl.file), () => {});
      db.prepare(`UPDATE persona_reels SET state = 'fertig', file = ?, gelabelt = ?, note = ? WHERE id = ?`)
        .run(path.basename(fertig), ok ? 1 : 0, [hinweis, ok ? '' : 'Die KI-Kennzeichnung konnte nicht ins Video gesetzt werden – beim Posten unbedingt „KI-Info“ einschalten.'].filter(Boolean).join(' '), reelId);
    } catch (e) {
      console.warn(`Reel ${reelId}:`, e.message);
      db.prepare(`UPDATE persona_reels SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 600), reelId);
    } finally { reelBusy.delete(reelId); touch(rl.persona_id); }
  }
  const getReel = id => { const r = db.prepare('SELECT * FROM persona_reels WHERE id = ?').get(id); if (!r) throw new HttpError(404, 'Reel nicht gefunden'); return r; };
  const needFal = () => { if (!aiConfig().falKey) throw new HttpError(400, 'Für Stimme und Reels braucht es den fal.ai-Schlüssel. Ein Admin kann ihn unter „KI“ eintragen.'); };

  route('POST', '/api/personas/:id/stimme', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    db.prepare(`UPDATE personas SET phase = 'stimme', phase_note = '' WHERE id = ?`).run(ps.id);
    stimmeErstellen(ps.id, str(b.wunsch, 500))
      .then(() => db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id))
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Stimme erstellen fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/stimmen', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    db.prepare(`UPDATE personas SET phase = 'stimmen', phase_note = '' WHERE id = ?`).run(ps.id);
    stimmenVorschlagen(ps.id, str(b.wunsch, 500))
      .then(() => db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id))
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Stimmen erstellen fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/stimme-waehlen', async (req, res, u, p) => {
    needUser(u); needFal();
    const ps = getP(Number(p.id)), b = await readJson(req), st = stimmeOf(ps.id), k = arr(st.kandidaten)[Number(b.nr)];
    if (!k) throw new HttpError(404, 'Diese Stimme gibt es nicht mehr. Bitte neu erstellen.');
    // einmal benutzen: damit wird die Stimme bei fal.ai/MiniMax dauerhaft gespeichert
    let probe = null;
    try { probe = (await falSpeech(aiConfig(), k.voiceId, k.probe_de || 'Hallo, ich bin es.')).buf; }
    catch (e) { throw new HttpError(e.status === 402 ? 402 : 502, 'Die Stimme konnte nicht übernommen werden: ' + e.message); }
    const DIRV = path.join(DIR, 'voice'), file = `p${ps.id}-voice-${Date.now()}.mp3`;
    fs.writeFileSync(path.join(DIRV, file), probe);
    if (st.probe) fs.rm(path.join(DIRV, st.probe), () => {});
    for (const x of arr(st.kandidaten)) if (x.probe) fs.rm(path.join(DIRV, x.probe), () => {});
    db.prepare('UPDATE personas SET stimme_json = ? WHERE id = ?').run(JSON.stringify({ voiceId: k.voiceId, prompt_en: k.prompt_en, kurz: k.kurz, probe: file, at: new Date().toISOString() }), ps.id);
    return out(getP(ps.id));
  });
  route('GET', '/api/persona-voice/:id', (req, res, u, p) => {
    needUser(u);
    const st = stimmeOf(Number(p.id)), nr = new URL(req.url, 'http://x').searchParams.get('k');
    const name = nr !== null ? arr(st.kandidaten)[Number(nr)]?.probe : st.probe, f = name && path.join(DIR, 'voice', path.basename(name));
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Keine Stimmprobe');
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(f).pipe(res);
  });
  // Reel zu einem fertigen Foto: Claude schreibt zuerst den Text, du gibst ihn frei
  route('POST', '/api/persona-posts/:id/reel', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const r = getPost(Number(p.id)), ps = getP(r.persona_id), pr = parse(ps.profil_json, {}), plan = parse(r.plan_json, {}), b = await readJson(req);
    if (!r.file) throw new HttpError(409, 'Dieser Post hat noch kein Bild.');
    if (!stimmeOf(ps.id).voiceId) throw new HttpError(409, 'Zuerst ihre Stimme erstellen (oben bei „Stimme“).');
    const l = lebenOf(ps.id);
    const i = await askToolHttp(aiConfig(), 'Du schreibst kurze, gesprochene Instagram-Reels für eine erfundene, offen als KI gekennzeichnete Influencerin. Fehlerfreies, natürliches Deutsch. Speichere mit dem Werkzeug „reel“.',
      `Sie: ${pr.name}, ${pr.alter}. ${pr.persoenlichkeit || ''}\nWohnort/Beruf: ${l.basis?.wohnort || ''} ${l.basis?.beruf || ''}\nDas Foto zum Reel: ${plan.ort || ''} – ${plan.szene_de || plan.szene_en || ''}. Outfit: ${plan.outfit_de || ''}.\n${plan.kapitel ? `Aktuelles Kapitel ihres Lebens: ${plan.kapitel}, Tag ${plan.tag}.\n` : ''}Bildunterschrift des Posts: ${plan.caption || ''}\n${str(b.wunsch, 500) ? `Wunsch: ${str(b.wunsch, 500)}\n` : ''}Schreib, was sie in diesem Moment in die Kamera sagt.`, SKRIPT_TOOL, 1500);
    db.prepare(`INSERT INTO persona_reels (persona_id, post_id, skript, bewegung, state) VALUES (?, ?, ?, ?, 'text')`).run(ps.id, r.id, s(i.skript, 600), s(i.bewegung_en, 600));
    return out(getP(ps.id));
  });
  // Trend-Reel: 3 Ideen aus den gerade angesagten Reel-Formaten, passend zum Foto
  const REEL_IDEEN_TOOL = { name: 'reel_ideen', description: 'Drei Reel-Ideen speichern.', input_schema: { type: 'object', required: ['ideen'], properties: { ideen: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object',
    required: ['format', 'beschreibung', 'bewegung_en', 'dauer', 'text_im_video', 'musik'], properties: {
      format: { type: 'string', description: 'Name des Trend-Formats' },
      beschreibung: { type: 'string', description: 'Deutsch, ein Satz: was im Reel passiert' },
      bewegung_en: { type: 'string', description: 'Englischer Video-Prompt: genaue Bewegung von ihr (Gehen, Drehen, Haare, Blick, Lächeln, Hände) und Kameraführung (z. B. slow push-in, orbit around her, low angle tracking, slow motion), passend zum Ort auf dem Foto. Nur Bewegungen, die vom Foto aus realistisch möglich sind; Outfit und Ort bleiben gleich.' },
      dauer: { type: 'integer', minimum: 8, maximum: 15, description: 'Sekunden – meist 10–15; bewegung_en muss genug Handlung für die ganze Länge enthalten (2–3 Abschnitte, z. B. erst …, dann …, zum Schluss …)' },
      text_im_video: { type: 'string', description: 'Deutscher Text-Hook, den man in Instagram ins Video legt, z. B. „POV: Glühwein-Date mit mir selbst“' },
      musik: { type: 'string', description: 'Welcher Musik-/Sound-Stil gerade zu diesem Format trendet (in Instagram auswählen)' },
      ton: { type: 'boolean', description: 'true nur, wenn Umgebungsgeräusche (Meer, Stadt, Markt) wichtig sind; meist false, weil die Musik in Instagram dazukommt' } } } } } } };
  route('POST', '/api/persona-posts/:id/reel-ideen', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const r = getPost(Number(p.id)), ps = getP(r.persona_id), pr = parse(ps.profil_json, {}), plan = parse(r.plan_json, {}), b = await readJson(req);
    if (!r.file) throw new HttpError(409, 'Dieser Post hat noch kein Bild.');
    const tr = parse(ps.trends_json, {});
    if (!tr.reels && !ps.phase) researchTrends(ps.id).catch(e => console.warn('Trend-Recherche (Reels):', e.message)); // fürs nächste Mal
    const formate = (tr.reels || []).map(x => `- ${x.format}: ${x.beschreibung} [${x.bewegung_en}]`).join('\n');
    const i = await askToolHttp(aiConfig(), 'Du bist Reel-Expertin für Fashion- und Lifestyle-Influencerinnen und weißt, welche kurzen Reels ohne Sprechen gerade die meisten Aufrufe holen. Speichere mit dem Werkzeug „reel_ideen“.',
      [imgBlock(readFile(r.file)), { type: 'text', text: `Das ist ein Foto von ${pr.name} (${pr.alter}), einer offen als KI gekennzeichneten Influencerin. Ort: ${plan.ort || ''}. Szene: ${plan.szene_de || ''}. Outfit: ${plan.outfit_de || ''}.\n${formate ? `Gerade angesagte Reel-Formate (Recherche vom ${tr.stand}):\n${formate}\n` : ''}${str(b.wunsch, 500) ? `Wunsch: ${str(b.wunsch, 500)}\n` : ''}Gib 3 verschiedene Reel-Ideen OHNE Sprechen, die aus genau diesem Foto als echtes Handyvideo entstehen können und gerade trenden. Bewegungen sollen sexy-selbstbewusst und blickfangend sein, aber natürlich und realistisch. Die ersten 1–2 Sekunden müssen sofort fesseln.` }], REEL_IDEEN_TOOL, 3000);
    db.prepare(`DELETE FROM persona_reels WHERE persona_id = ? AND state = 'idee'`).run(ps.id);
    const wahl = Date.now(), ins = db.prepare(`INSERT INTO persona_reels (persona_id, post_id, skript, bewegung, state, art, wahl, idee_json) VALUES (?, ?, ?, ?, 'idee', 'bewegt', ?, ?)`);
    for (const x of arr(i.ideen).slice(0, 3)) {
      const idee = { format: s(x.format, 80), beschreibung: s(x.beschreibung, 400), bewegung_en: s(x.bewegung_en, 1200), dauer: Math.min(Math.max(Math.round(Number(x.dauer) || 12), 8), 15), text_im_video: s(x.text_im_video, 120), musik: s(x.musik, 200), ton: x.ton === true };
      ins.run(ps.id, r.id, idee.beschreibung, idee.bewegung_en, wahl, JSON.stringify(idee));
    }
    return out(getP(ps.id));
  });
  route('POST', '/api/persona-reels/:id/waehlen', async (req, res, u, p) => {
    needUser(u); needFal();
    const rl = getReel(Number(p.id)), b = await readJson(req), idee = parse(rl.idee_json, {});
    if (rl.state !== 'idee') throw new HttpError(409, 'Diese Idee wurde schon gewählt.');
    if (typeof b.bewegung_en === 'string' && b.bewegung_en.trim()) idee.bewegung_en = b.bewegung_en.trim().slice(0, 1200);
    if (b.dauer) idee.dauer = Math.min(Math.max(Math.round(Number(b.dauer) || idee.dauer || 6), 3), 15);
    if (typeof b.ton === 'boolean') idee.ton = b.ton;
    db.prepare(`UPDATE persona_reels SET idee_json = ?, bewegung = ?, state = 'warten' WHERE id = ?`).run(JSON.stringify(idee), idee.bewegung_en, rl.id);
    db.prepare(`DELETE FROM persona_reels WHERE persona_id = ? AND wahl = ? AND state = 'idee'`).run(rl.persona_id, rl.wahl);
    reelMachen(rl.id);
    return out(getP(rl.persona_id));
  });
  route('PUT', '/api/persona-reels/:id', async (req, res, u, p) => {
    needUser(u);
    const rl = getReel(Number(p.id)), b = await readJson(req);
    if (typeof b.skript === 'string' && b.skript.trim()) db.prepare('UPDATE persona_reels SET skript = ? WHERE id = ?').run(b.skript.trim().slice(0, 600), rl.id);
    return out(getP(rl.persona_id));
  });
  route('POST', '/api/persona-reels/:id/start', async (req, res, u, p) => {
    needUser(u); needFal();
    const rl = getReel(Number(p.id)), b = await readJson(req);
    if (rl.state === 'laeuft') throw new HttpError(409, 'Das Reel entsteht gerade.');
    if (typeof b.skript === 'string' && b.skript.trim()) db.prepare('UPDATE persona_reels SET skript = ? WHERE id = ?').run(b.skript.trim().slice(0, 900), rl.id);
    db.prepare(`UPDATE persona_reels SET state = 'warten', note = '' WHERE id = ?`).run(rl.id);
    reelMachen(rl.id);
    return out(getP(rl.persona_id));
  });
  route('DELETE', '/api/persona-reels/:id', (req, res, u, p) => {
    needUser(u);
    const rl = getReel(Number(p.id));
    if (rl.state === 'laeuft') throw new HttpError(409, 'Das Reel entsteht gerade.');
    if (rl.file) fs.rm(path.join(DIR, 'reels', rl.file), () => {});
    { const I = parse(rl.idee_json, {}); for (const f of [I.bildA, I.bildB]) if (f) fs.rm(path.join(DIR, path.basename(f)), () => {}); }
    if (rl.art === 'frage' && rl.post_id) { const fp = db.prepare('SELECT file, plan_json FROM persona_posts WHERE id = ?').get(rl.post_id); if (fp && parse(fp.plan_json, {}).frage) { if (fp.file) fs.rm(path.join(DIR, fp.file), () => {}); db.prepare('DELETE FROM persona_posts WHERE id = ?').run(rl.post_id); } }
    db.prepare('DELETE FROM persona_reels WHERE id = ?').run(rl.id);
    return out(getP(rl.persona_id));
  });
  // Video mit Range-Unterstützung (nötig fürs Abspielen auf dem iPhone)
  route('GET', '/api/persona-reel-video/:id', (req, res, u, p) => {
    needUser(u);
    const rl = getReel(Number(p.id)), f = rl.file && path.join(DIR, 'reels', path.basename(rl.file));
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

  // ---------- Get-Ready-Reel: im eigenen Schlafzimmer vom Dessous-Set zum fertigen Outfit ----------
  const ZIMMER_KAMERA = 'phone on a tripod at chest height in the corner of the bedroom, the SAME camera position and framing as in the bedroom reference; full body visible head to toe, she stands in front of the full-length mirror in the middle of the frame';
  async function zimmerHolen(cfg, p, neu = false) {
    const alt = !neu && readFile(p.zimmer_file);
    if (alt) return alt;
    const l = parse(p.leben_json, {}), pr = parse(p.profil_json, {});
    const prompt = `A real, unedited smartphone photo of an empty, lived-in bedroom of a stylish woman in her late twenties${l.basis?.wohnort ? ` in ${l.basis.wohnort}` : ''}. Portrait format, taken from the corner of the room at chest height. In the middle: a tall full-length standing mirror with a thin frame; behind it a bed with soft linen bedding and pillows; a window with sheer curtains and soft natural daylight; light walls, wooden floor, a clothes rail with a few garments, a small dresser with jewellery and perfume, a plant. Warm, cosy, tidy but real. Her style: ${pr.stil_en || 'modern, feminine, minimal'}. NO people in the room. No text, no logos.`;
    const buf = cfg.falKey ? await falImage(cfg, prompt, [], quality(p), 2, '2:3') : await image(cfg, prompt, [], quality(p));
    const file = newName(`p${p.id}-zimmer`);
    fs.writeFileSync(path.join(DIR, file), buf);
    if (p.zimmer_file) fs.rm(path.join(DIR, p.zimmer_file), () => {});
    db.prepare('UPDATE personas SET zimmer_file = ? WHERE id = ?').run(file, p.id);
    p.zimmer_file = file;
    return buf;
  }
  const GR_TOOL = { name: 'get_ready', description: 'Den Get-Ready-Look speichern.', input_schema: { type: 'object',
    required: ['outfit_de', 'outfit_en', 'set_de', 'set_en', 'zwischen_en', 'anziehen1_en', 'anziehen2_en', 'zeigen_en', 'caption', 'hashtags', 'text_im_video', 'musik'], properties: {
      outfit_de: { type: 'string', description: 'Das fertige Outfit, ein deutscher Satz' },
      outfit_en: { type: 'string', description: 'Fertiges Outfit auf Englisch, genau (Teile, Schnitt, Farbe, Material, Schuhe, Schmuck), sexy und modisch, aktuell im Trend' },
      set_de: { type: 'string', description: 'Das Dessous-Set, mit dem das Video startet, ein deutscher Satz' },
      set_en: { type: 'string', description: 'Elegantes, blickdichtes Dessous-Set auf Englisch (z. B. matching black satin bralette and high-waisted brief), farblich passend zum Outfit – nichts Durchsichtiges' },
      zwischen_en: { type: 'string', description: 'Englisch: was sie im Zwischenschritt trägt = Dessous-Set + das erste Kleidungsstück (z. B. the black satin bralette and the high-waisted wide-leg trousers already on, top not yet on). Bei einem Kleid: das Kleid halb angezogen, ein Träger noch unten.' },
      anziehen1_en: { type: 'string', description: 'Englischer Video-Prompt: wie sie im Schlafzimmer das erste Teil vom Bett nimmt und anzieht (natürliche, realistische Bewegung)' },
      anziehen2_en: { type: 'string', description: 'Englischer Video-Prompt: wie sie den Rest anzieht (Top/Jacke/Schuhe/Schmuck) bis zum fertigen Outfit' },
      zeigen_en: { type: 'string', description: 'Englischer Video-Prompt: sie zeigt das fertige Outfit vor dem Spiegel – dreht sich einmal, Hände an der Taille, Haare zurückwerfen, selbstbewusstes Lächeln' },
      caption: { type: 'string', description: 'Bildunterschrift auf Deutsch, locker, mit 1–3 Emojis' },
      hashtags: { type: 'array', items: { type: 'string' } },
      text_im_video: { type: 'string', description: 'Deutscher Text-Hook fürs Reel, z. B. „GRWM: Date-Night 🖤“' },
      musik: { type: 'string', description: 'Welcher Sound-Stil gerade zu Get-Ready-Reels trendet' } } } };

  route('POST', '/api/personas/:id/outfit-reel', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const ps = getP(Number(p.id)), pr = parse(ps.profil_json, {}), b = await readJson(req), wunsch = str(b.wunsch, 500);
    if (!ps.ref_file) throw new HttpError(409, 'Zuerst muss ihr Gesicht fertig sein.');
    const tr = parse(ps.trends_json, {});
    const alt = db.prepare(`SELECT plan_json FROM persona_posts WHERE persona_id = ? AND state <> 'vorschlag' ORDER BY id DESC LIMIT 12`).all(ps.id).map(r => parse(r.plan_json, {}).outfit_de).filter(Boolean);
    const i = await askToolHttp(aiConfig(), 'Du bist Stylistin einer erfundenen, offen als KI gekennzeichneten Fashion-Influencerin und planst ein „Get Ready With Me“-Reel: Sie startet in ihrem Schlafzimmer in einem eleganten Dessous-Set und zieht sich Schritt für Schritt bis zum fertigen Outfit an. Sexy und stilvoll, nie nackt, nichts Durchsichtiges am Dessous-Set. Speichere mit dem Werkzeug „get_ready“.',
      `Heute ist der ${heuteDe()}. Sie: ${pr.name}, ${pr.alter}. Stil: ${pr.stil_en || ''}\n${(tr.mode || []).length ? `Aktuelle Mode-Trends: ${tr.mode.map(m => m.name).join(', ')}\n` : ''}${alt.length ? `Ihre letzten Outfits (nicht wiederholen): ${alt.slice(0, 8).join(' | ')}\n` : ''}${wunsch ? `WUNSCH (hat Vorrang): ${wunsch}\n` : 'Wähle einen Anlass, der gerade passt (Date, Party, Dinner, Büro-Look, Brunch …).\n'}`, GR_TOOL, 3000);
    let tags = arr(i.hashtags).map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 12);
    for (const must of ['#KIgeneriert', '#AIinfluencer', '#grwm']) if (!tags.some(t => t.toLowerCase() === must.toLowerCase())) tags.push(must);
    const plan = { zimmer: true, trend: 'Get Ready With Me', ort: 'Zuhause – Schlafzimmer', szene_de: 'Fertig angezogen vor dem Spiegel in ihrem Schlafzimmer', outfit_de: s(i.outfit_de, 400), outfit_en: s(i.outfit_en, 1200),
      szene_en: 'In her own bedroom (exactly the room in the bedroom reference), standing in front of the full-length mirror, fully dressed and ready to go out, relaxed confident pose, one hand on her hip, soft natural daylight from the window.',
      foto_en: 'iPhone 16 Pro main camera on a small tripod, natural light, slight grain, real colours, not retouched', perspektive_en: ZIMMER_KAMERA,
      caption: s(i.caption, 1500), hashtags: tags,
      getready: { set_de: s(i.set_de, 300), set_en: s(i.set_en, 800), zwischen_en: s(i.zwischen_en, 800), anziehen1_en: s(i.anziehen1_en, 1000), anziehen2_en: s(i.anziehen2_en, 1000), zeigen_en: s(i.zeigen_en, 1000), text_im_video: s(i.text_im_video, 120), musik: s(i.musik, 200) } };
    if (!plan.outfit_en) throw new HttpError(502, 'Die KI hat kein Outfit geplant. Bitte noch einmal versuchen.');
    db.prepare(`INSERT INTO persona_posts (persona_id, plan_json, state, auto, wahl, version) VALUES (?, ?, 'warten', 0, 0, ?)`).run(ps.id, JSON.stringify(plan), Math.floor(Date.now() / 1000));
    run(ps.id);
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/zimmer', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id));
    await zimmerHolen(aiConfig(), ps, true).catch(e => { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message); });
    return out(getP(ps.id));
  });
  route('GET', '/api/persona-zimmer/:id', (req, res, u, p) => { needUser(u); sendImg(res, getP(Number(p.id)).zimmer_file); });
  route('POST', '/api/persona-posts/:id/getready', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const r = getPost(Number(p.id)), plan = parse(r.plan_json, {});
    if (!r.file || !plan.getready) throw new HttpError(409, 'Dieses Foto ist kein fertiges Get-Ready-Outfit.');
    if (db.prepare(`SELECT 1 FROM persona_reels WHERE post_id = ? AND state IN ('warten','laeuft')`).get(r.id)) throw new HttpError(409, 'Das Video entsteht schon.');
    const g = plan.getready;
    const idee = { format: 'Get Ready With Me', beschreibung: `Vom Dessous-Set (${g.set_de || 'Dessous'}) zum fertigen Outfit: ${plan.outfit_de || ''}`, dauer: 15, text_im_video: g.text_im_video, musik: g.musik, ton: false };
    const ins = db.prepare(`INSERT INTO persona_reels (persona_id, post_id, skript, bewegung, state, art, wahl, idee_json) VALUES (?, ?, ?, '', 'warten', 'outfit', 0, ?)`).run(r.persona_id, r.id, idee.beschreibung, JSON.stringify(idee));
    reelMachen(Number(ins.lastInsertRowid));
    return out(getP(r.persona_id));
  });

  // Zwischenbild fürs Get-Ready-Reel: dasselbe Foto (Raum, Kamera, Licht, Frisur), nur andere Kleidung
  async function grBild(cfg, p, pr, endBuf, kleidung, stufen, dessous) {
    const face = readFile(p.face_file), zimmer = readFile(p.zimmer_file);
    const refs = [endBuf, ...(face ? [face] : []), ...(zimmer ? [zimmer] : [])];
    let best = null;
    for (let k = 0; k < stufen.length + 1; k++) {
      const outfit = k === 0 ? kleidung : stufen[k - 1];
      const prompt = `${REAL}
Input image 1 is a fashion photo of this woman in her bedroom. Create the SAME photo again a few minutes earlier, while she is choosing her outfit: the SAME woman (identical face, hair, makeup, skin, body and proportions), the SAME room, SAME camera position, framing and light, standing in the same spot in front of the mirror, a similar natural pose. ${face ? 'Input image 2 is a close-up of her face – copy it exactly. ' : ''}${zimmer ? `Input image ${refs.length} is her bedroom.` : ''}
The ONLY difference: right now she is wearing ${outfit}.
${dessous && k === 0 ? 'Style: elegant loungewear and intimates fashion catalogue photo, opaque satin, natural relaxed pose, calm and classy.' : 'Style: calm, classy fashion photo, natural relaxed pose.'}
Portrait format. No text, no watermark.`;
      let buf;
      try { buf = await bild(cfg, p, prompt, refs, quality(p), 4, dessous && k === 0); }
      catch (e) { if (e.status !== 422) throw e; console.log('Get-Ready-Zwischenbild abgelehnt, entschärfe:', e.message); continue; }
      const res = await check(cfg, [{ type: 'text', text: 'Bild A – das fertige Foto:' }, imgBlock(endBuf), ...(face ? [{ type: 'text', text: 'Vorlage – ihr Gesicht:' }, imgBlock(face)] : []), { type: 'text', text: 'Bild B – zu prüfen:' }, imgBlock(buf), { type: 'text', text:
        `Ist auf Bild B eindeutig DIESELBE Frau wie auf Bild A und in der Gesichts-Vorlage (Gesicht, Haare, Figur)? Bewerte „gesicht“ 1–10, „koerper“ 1–10 und „realismus“ 1–10. Ist es derselbe Raum aus derselben Perspektive? Trägt sie: ${outfit}? Instagram-tauglich, keine Nacktheit, nichts Durchsichtiges. Speichere mit „pruefung“.` }]);
      const sc = res ? (res.gesicht || 0) * 100 + (res.koerper || 0) * 10 + (res.realismus || 0) : 0;
      if (!best || sc > best.sc) best = { sc, buf, ersatz: k > 0 };
      if (!res || ((res.gesicht || 0) >= 8 && (res.realismus || 0) >= 7)) break;
      if (k >= 1) break; // höchstens 2 Versuche pro Zwischenbild, sonst wird es zu teuer
    }
    return best; // null = alle Stufen vom Filter abgelehnt
  }
  // Clips aneinanderhängen (gleiche Größe, 30 fps)
  function clipsVerbinden(files, outFile) {
    return new Promise(resolve => {
      const n = files.length, f = files.map((_, k) => `[${k}:v]scale=1080:1620:force_original_aspect_ratio=increase,crop=1080:1620,setsar=1,fps=30[v${k}]`).join(';');
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap(x => ['-i', x]), '-filter_complex', `${f};${files.map((_, k) => `[v${k}]`).join('')}concat=n=${n}:v=1:a=0[out]`, '-map', '[out]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile]);
      let err = ''; ff.stderr.on('data', d => { err += d; });
      ff.on('error', () => resolve(false));
      ff.on('close', code => { if (code !== 0) console.warn('ffmpeg concat:', err.slice(0, 300)); resolve(code === 0); });
    });
  }
  async function outfitVideo(cfg, rl, post) {
    const p = getP(rl.persona_id), pr = parse(p.profil_json, {}), plan = parse(post.plan_json, {}), g = plan.getready || {}, idee = parse(rl.idee_json, {});
    const C = readFile(post.file);
    if (!readFile(p.zimmer_file)) await zimmerHolen(cfg, p);
    const DIRR = path.join(DIR, 'reels'); fs.mkdirSync(DIRR, { recursive: true });
    // Zwischenbilder einmal machen und fürs „Neu erstellen“ aufheben; was der Filter blockiert, wird übersprungen
    let A = idee.bildA && readFile(idee.bildA), B = idee.bildB && readFile(idee.bildB), hinweis = [];
    if (!A) {
      const a = await grBild(cfg, p, pr, C, g.set_en || 'an elegant matching black satin bralette and high-waisted brief set', [
        `${g.set_en || 'an elegant satin bralette and brief set'} with a long silk robe worn open over it`,
        'a matching silk pyjama camisole top and silk shorts (loungewear)',
        'a long silk robe, tied at the waist'], true);
      if (a) { A = a.buf; idee.bildA = newName(`p${p.id}-gr${rl.id}a`); fs.writeFileSync(path.join(DIR, idee.bildA), A); if (a.ersatz) hinweis.push('Der Start in Dessous wurde vom Bild-Filter abgelehnt – sie startet im Seidenmantel bzw. Loungewear.'); }
      else { idee.ohneA = true; hinweis.push('Den Start-Look hat der Bild-Filter komplett abgelehnt – das Video beginnt halb angezogen.'); }
    }
    if (!B) {
      const bb = await grBild(cfg, p, pr, C, g.zwischen_en || 'the outfit half put on', [
        `${g.zwischen_en || 'the outfit half put on'}, with an open shirt or cardigan over it`,
        'the finished outfit, but without the jacket, shoes and jewellery yet'], false);
      if (bb) { B = bb.buf; idee.bildB = newName(`p${p.id}-gr${rl.id}b`); fs.writeFileSync(path.join(DIR, idee.bildB), B); }
      else { idee.ohneB = true; hinweis.push('Den Zwischenschritt hat der Bild-Filter abgelehnt – er wird übersprungen.'); }
    }
    db.prepare('UPDATE persona_reels SET idee_json = ? WHERE id = ?').run(JSON.stringify(idee), rl.id);
    const basis = 'A real, unedited smartphone video for an Instagram Reel, filmed on a phone standing on a tripod in her bedroom – NOT CGI, NOT an animation. Same woman the whole time, her face stays clearly the same person, sharp and in focus. Natural real-world motion and physics, realistic hands and fabric, real light from the window. The camera does not move. Classy fashion video.';
    const clip = (start, ende, text, sek) => falImageToVideo(cfg, start, `${basis}\n${text}`, sek, false, ende);
    // Bildfolge: [A] → [B] → C, dazwischen je ein Übergangs-Clip, am Ende das Zeigen
    const frames = [A && { b: A, t: g.anziehen1_en }, B && { b: B, t: g.anziehen2_en }].filter(Boolean);
    const jobs = frames.map((f, k) => clip(f.b, (frames[k + 1] || { b: C }).b, `She is getting dressed: ${f.t || 'she puts on the next piece of her outfit'}. The video ends exactly on the given end frame.`, frames.length === 1 ? 7 : 5));
    jobs.push(clip(C, null, `She shows her finished outfit in front of the mirror: ${g.zeigen_en || 'she turns around once, hands on her waist, flips her hair and smiles confidently at the camera'}.`, frames.length === 0 ? 10 : frames.length === 1 ? 8 : 5));
    const ergebnisse = await Promise.allSettled(jobs);
    const files = [];
    ergebnisse.forEach((e, k) => {
      if (e.status === 'fulfilled') { const f = path.join(DIRR, `r${rl.id}-teil${k}-${Date.now()}.mp4`); fs.writeFileSync(f, e.value.buf); files.push(f); }
      else { console.warn(`Get-Ready-Clip ${k + 1}:`, e.reason?.message); hinweis.push(`Teil ${k + 1} fehlt (${e.reason?.status === 422 ? 'vom Video-Filter abgelehnt' : 'Fehler bei fal.ai'}).`); }
    });
    const last = ergebnisse[ergebnisse.length - 1];
    if (!files.length) throw last.reason || ergebnisse[0].reason;
    if (last.status !== 'fulfilled' && last.reason?.status === 402) throw last.reason;
    const roh = path.join(DIRR, `r${rl.id}-gr-${Date.now()}.mp4`);
    const ok = files.length === 1 ? (fs.copyFileSync(files[0], roh), true) : await clipsVerbinden(files, roh);
    files.forEach(f => fs.rm(f, () => {}));
    if (!ok) throw new AiError(502, 'Die Clips konnten nicht zusammengeschnitten werden (ffmpeg).');
    return { buf: fs.readFileSync(roh), roh, hinweis: hinweis.join(' ') };
  }

  // ---------- Frage-Videos: sie sitzt im Sessel, hält eine Karte mit der Frage, liest sie vor und antwortet ----------
  async function setHolen(cfg, p, neu = false) {
    const alt = !neu && readFile(p.set_file);
    if (alt) return alt;
    const l = parse(p.leben_json, {}), pr = parse(p.profil_json, {});
    const prompt = `A real, unedited smartphone photo of a cosy, stylish corner in the living room of a woman in her late twenties${l.basis?.wohnort ? ` in ${l.basis.wohnort}` : ''}. Vertical 9:16, taken from a phone on a tripod at seated eye level, straight on. In the middle a comfortable armchair (bouclé or velvet, warm neutral colour) facing the camera; behind it a light wall with a framed print, a floor lamp with warm light, a plant, a small side table with a candle and a cup, a shelf with a few books. Warm, inviting evening light, real colours. Her style: ${pr.stil_en || 'modern, feminine, minimal'}. NO people. No text, no logos.`;
    const buf = cfg.falKey ? await falImage(cfg, prompt, [], quality(p), 2, '9:16') : await image(cfg, prompt, [], quality(p));
    const file = newName(`p${p.id}-set`);
    fs.writeFileSync(path.join(DIR, file), buf);
    if (p.set_file) fs.rm(path.join(DIR, p.set_file), () => {});
    db.prepare('UPDATE personas SET set_file = ? WHERE id = ?').run(file, p.id);
    p.set_file = file;
    return buf;
  }
  const FRAGEN_TOOL = { name: 'fragen', description: 'Frage-Videos speichern.', input_schema: { type: 'object', required: ['fragen'], properties: {
    fragen: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', required: ['frage', 'skript', 'caption', 'hashtags', 'outfit_en'], properties: {
      frage: { type: 'string', description: 'Die Frage auf der Karte, Deutsch, höchstens 60 Zeichen, wie von einem Follower gestellt (Du-Form an sie), z. B. „Was ist dein größter Red Flag beim Date?“' },
      skript: { type: 'string', description: 'Was sie sagt: zuerst liest sie die Frage vor (genau der Kartentext), dann antwortet sie KURZ UND KNAPP in der Ich-Form – eine schlagfertige, ehrliche, witzige Antwort, ein bisschen flirty, auf den Punkt, ohne Einleitung und ohne Ausschweifen; gesprochene Umgangssprache, insgesamt (mit der vorgelesenen Frage) 20–35 Wörter (ca. 8–12 Sekunden). Darf mit einem kurzen Augenzwinkern oder einer knappen Gegenfrage enden. Keine Emojis, keine Hashtags, Zahlen ausgeschrieben, kurze Sätze, natürliche Füllwörter (also, ehrlich gesagt, hm).' },
      caption: { type: 'string', description: 'Bildunterschrift für Instagram, Deutsch, 1–2 Sätze, lädt zum Kommentieren ein' },
      hashtags: { type: 'array', items: { type: 'string' } },
      outfit_en: { type: 'string', description: 'Englisch: was sie trägt – gemütlich-sexy für zu Hause am Abend, z. B. fitted ribbed knit lounge set, oversized cardigan over a cami, silk shirt' } } } } } } };
  route('POST', '/api/personas/:id/fragen', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const ps = getP(Number(p.id)), pr = parse(ps.profil_json, {}), b = await readJson(req), eigene = str(b.frage, 120), l = lebenOf(ps.id);
    if (!stimmeOf(ps.id).voiceId) throw new HttpError(409, 'Zuerst ihre Stimme wählen.');
    const alt = db.prepare(`SELECT idee_json FROM persona_reels WHERE persona_id = ? AND art = 'frage' ORDER BY id DESC LIMIT 30`).all(ps.id).map(r => parse(r.idee_json, {}).frage).filter(Boolean);
    const tr = parse(ps.trends_json, {}), K = l.kapitel;
    const i = await askToolHttp(aiConfig(), 'Du schreibst Frage-Videos („Q&A“) für eine erfundene, offen als KI gekennzeichnete Influencerin. Sie sitzt im Sessel, hält eine Karte mit einer Follower-Frage, liest sie vor und antwortet. Die Antworten wirken echt, persönlich und sympathisch – gern ein bisschen flirty, aber nie explizit. Sie gibt sich nie als echter Mensch aus und behauptet keine echten Treffen mit Followern. Speichere mit dem Werkzeug „fragen“.',
      `Sie: ${pr.name}, ${pr.alter}. ${pr.kurz || ''} Persönlichkeit: ${pr.persoenlichkeit || ''}\nWohnort: ${l.basis?.wohnort || ''} · Beruf: ${l.basis?.beruf || ''}${K ? `\nGerade in ihrem Leben: ${K.titel} (${K.ort})` : ''}\n${(tr.themen || []).length ? `Aktuelle Themen: ${tr.themen.map(t => t.name || t).join(', ')}\n` : ''}${alt.length ? `Schon beantwortet (nicht wiederholen): ${alt.slice(0, 20).join(' | ')}\n` : ''}${eigene ? `Die Frage ist vorgegeben: „${eigene}“ – schreibe DREI verschiedene Antworten darauf (frech, ehrlich-persönlich, romantisch), „frage“ ist jedes Mal genau dieser Text (bei mehr als 60 Zeichen sinnvoll kürzen).\n` : 'Schreibe drei verschiedene Fragen, wie sie Follower einer jungen Frau oft stellen (Dating, Beziehung, Beauty, Alltag, Job, Reisen, peinliche Momente, Geheimnisse) – mit Potenzial für viele Kommentare.\n'}`, FRAGEN_TOOL, 4000);
    const liste = arr(i.fragen).slice(0, 3).filter(x => x.frage && x.skript);
    if (!liste.length) throw new HttpError(502, 'Die KI hat keine Fragen geschrieben. Bitte noch einmal versuchen.');
    db.prepare(`DELETE FROM persona_reels WHERE persona_id = ? AND art = 'frage' AND state = 'frage'`).run(ps.id);
    const wahl = Date.now(), ins = db.prepare(`INSERT INTO persona_reels (persona_id, post_id, skript, bewegung, state, art, wahl, idee_json) VALUES (?, 0, ?, '', 'frage', 'frage', ?, ?)`);
    for (const x of liste) {
      let tags = arr(x.hashtags).map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 10);
      for (const must of ['#KIgeneriert', '#AIinfluencer', '#fragenrunde']) if (!tags.some(t => t.toLowerCase() === must.toLowerCase())) tags.push(must);
      ins.run(ps.id, s(x.skript, 900), wahl, JSON.stringify({ format: 'Frage-Video', frage: s(x.frage, 80), beschreibung: `Frage: „${s(x.frage, 80)}“`, caption: s(x.caption, 600), hashtags: tags, outfit_en: s(x.outfit_en, 400) }));
    }
    return out(getP(ps.id));
  });
  route('POST', '/api/persona-reels/:id/frage-start', async (req, res, u, p) => {
    needUser(u); needFal();
    const rl = getReel(Number(p.id)), b = await readJson(req), idee = parse(rl.idee_json, {});
    if (rl.art !== 'frage' || rl.state !== 'frage') throw new HttpError(409, 'Diese Frage wurde schon gewählt.');
    const frage = str(b.frage, 80) || idee.frage, skript = str(b.skript, 900) || rl.skript;
    idee.frage = frage; idee.beschreibung = `Frage: „${frage}“`;
    db.prepare(`UPDATE persona_reels SET idee_json = ?, skript = ?, state = 'warten' WHERE id = ?`).run(JSON.stringify(idee), skript, rl.id);
    db.prepare(`DELETE FROM persona_reels WHERE persona_id = ? AND wahl = ? AND state = 'frage'`).run(rl.persona_id, rl.wahl);
    reelMachen(rl.id);
    return out(getP(rl.persona_id));
  });
  route('POST', '/api/personas/:id/set', async (req, res, u, p) => {
    needUser(u); needKeys();
    const ps = getP(Number(p.id));
    await setHolen(aiConfig(), ps, true).catch(e => { throw new HttpError(e.status && e.status < 600 ? e.status : 502, e.message); });
    return out(getP(ps.id));
  });
  route('GET', '/api/persona-set/:id', (req, res, u, p) => { needUser(u); sendImg(res, getP(Number(p.id)).set_file); });

  // Das Foto zum Frage-Video: im Sessel, Karte mit der Frage in der Hand (Text muss stimmen)
  async function frageBild(cfg, rl) {
    const p = getP(rl.persona_id), pr = parse(p.profil_json, {}), idee = parse(rl.idee_json, {});
    const vorhanden = rl.post_id && db.prepare('SELECT id, file FROM persona_posts WHERE id = ?').get(rl.post_id);
    if (vorhanden && readFile(vorhanden.file)) return;
    const set = await setHolen(cfg, p), face = readFile(p.face_file), body = readFile(p.body_file), ref = readFile(p.ref_file);
    const refs = [], info = [];
    if (face) { refs.push(face); info.push(`Input image ${refs.length} is a close-up of HER FACE – copy it exactly.`); }
    if (body) { refs.push(body); info.push(`Input image ${refs.length} shows HER BODY – same figure and proportions.`); }
    if (ref) { refs.push(ref); info.push(`Input image ${refs.length} is her reference sheet.`); }
    refs.push(set); info.push(`Input image ${refs.length} is HER LIVING ROOM CORNER with the armchair – the photo must be taken in exactly this spot: same armchair, wall, lamp, plant and light, from the same camera position.`);
    let retry = [], best = null;
    for (let k = 0; k < 3; k++) {
      const prompt = `${REAL}
She is the same fictional adult woman (${pr.alter}) as in the references, identical face and body: ${pr.look_en || ''}
${info.join('\n')}
Scene: she sits relaxed in the armchair, facing the camera, medium shot from the knees up, vertical phone video frame. She holds a white rectangular question card (about A5 size) in one hand at chest height, the card facing the camera, tilted slightly; her face and mouth are fully visible and not covered by the card. On the card, handwritten neatly in large black marker, exactly this German text: "${idee.frage}" – every letter spelled exactly like this (including ä, ö, ü, ß and the question mark), nothing else on the card.
She wears: ${idee.outfit_en || 'a fitted ribbed knit lounge set in a warm colour'}. Natural, relaxed, friendly expression, as if she is about to read the question.
Photo technique: phone on a tripod at seated eye level, warm evening light from the floor lamp, real colours, slight grain, not retouched.${retry.length ? `\nFix these problems from the last attempt: ${retry.join(' ')}` : ''}
No other text, no watermark, no logos.`;
      let buf;
      try { buf = await bild(cfg, p, prompt, refs, quality(p), 2, false, '9:16'); }
      catch (e) { if (e.status !== 422 || k === 2) throw e; retry = ['Calm, friendly, casual home photo.']; continue; }
      const res = await check(cfg, [...(face ? [{ type: 'text', text: 'Vorlage – ihr Gesicht:' }, imgBlock(face)] : []), { type: 'text', text: 'Neues Foto, zu prüfen:' }, imgBlock(buf), { type: 'text', text:
        `Prüfe streng: 1. Ist es eindeutig DIESELBE Frau wie in der Gesichts-Vorlage? Bewerte „gesicht“ 1–10. 2. Wirkt es wie ein echtes, unbearbeitetes Handyfoto? Bewerte „realismus“ 1–10. 3. Lies den Text auf der Karte Buchstabe für Buchstabe: Steht dort GENAU „${idee.frage}“, gut lesbar? Jeder Rechtschreibfehler, fehlende Umlaute oder zusätzliche Wörter sind ein Fehler (nenne den falschen Text). 4. Sitzt sie im Sessel, ist ihr Mund frei (nicht von der Karte verdeckt)? 5. Instagram-tauglich, keine Nacktheit. Speichere mit „pruefung“.` }]);
      const sc = res ? (res.ok ? 1000 : 0) + (res.gesicht || 0) * 10 + (res.realismus || 0) : 0;
      if (!best || sc > best.sc) best = { sc, buf, fehler: res ? res.fehler : [] };
      if (!res || (res.ok && (res.gesicht || 0) >= 8 && (res.realismus || 0) >= 7)) break;
      retry = res.fixes.length ? res.fixes : res.fehler;
      if (!res.ok && res.fehler.some(f => /karte|text|buchstab|umlaut|schreib/i.test(f))) retry.push(`The card must show exactly: "${idee.frage}" – large, clear, correctly spelled handwriting.`);
    }
    const file = newName(`p${p.id}-frage`);
    fs.writeFileSync(path.join(DIR, file), best.buf);
    const plan = { frage: true, ort: 'Zuhause – Sessel', szene_de: `Frage-Video: „${idee.frage}“`, caption: idee.caption, hashtags: idee.hashtags };
    const ins = db.prepare(`INSERT INTO persona_posts (persona_id, plan_json, state, auto, wahl, version, file, note) VALUES (?, ?, 'fertig', 0, 0, ?, ?, ?)`)
      .run(p.id, JSON.stringify(plan), Math.floor(Date.now() / 1000), file, best.fehler.length ? 'Prüfung: ' + best.fehler.slice(0, 2).join('; ') : '');
    if (vorhanden) db.prepare('DELETE FROM persona_posts WHERE id = ?').run(vorhanden.id);
    db.prepare('UPDATE persona_reels SET post_id = ? WHERE id = ?').run(Number(ins.lastInsertRowid), rl.id);
    if (best.fehler.length) console.warn('Frage-Bild mit Restfehlern:', best.fehler.join(' | '));
  }

  // ---------- Gesangs-Videos: sie fängt in der Öffentlichkeit plötzlich an zu singen ----------
  // Audio zuschneiden/umwandeln: → mp3, höchstens maxSek, sanft ausblenden
  function audioMp3(buf, maxSek = 0) {
    return new Promise(resolve => {
      const tmp = path.join(DIR, 'voice'); fs.mkdirSync(tmp, { recursive: true });
      const inF = path.join(tmp, `in-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`), outF = inF + '.mp3';
      fs.writeFileSync(inF, buf);
      const args = ['-y', '-loglevel', 'error', '-i', inF];
      if (maxSek) args.push('-t', String(maxSek), '-af', `afade=t=out:st=${Math.max(maxSek - 1.5, 0)}:d=1.5`);
      args.push('-ac', '2', '-ar', '44100', '-b:a', '192k', outF);
      const ff = spawn('ffmpeg', args);
      ff.on('error', () => { fs.rm(inF, () => {}); resolve(null); });
      ff.on('close', code => { fs.rm(inF, () => {}); const r = code === 0 && fs.existsSync(outF) ? fs.readFileSync(outF) : null; fs.rm(outF, () => {}); resolve(r); });
    });
  }
  const GESANG_STIMMEN_TOOL = { name: 'gesangsstimmen', description: 'Drei Gesangsstimmen beschreiben.', input_schema: { type: 'object', required: ['stimmen'], properties: {
    stimmen: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', required: ['prompt_en', 'lyrics', 'kurz_de'], properties: {
      prompt_en: { type: 'string', description: 'Englische Beschreibung für eine Musik-KI: Genre, Stimmung, Tempo, und vor allem die GESANGSSTIMME (female lead in her late twenties, z. B. raspy smoky soulful alto, powerful belting, warm husky low register …). A cappella oder nur sehr leise Begleitung. KEINE Künstlernamen, keine echten Songs.' },
      lyrics: { type: 'string', description: 'Eigener, neuer deutscher Songtext (kein existierender Song), ca. 25–30 Sekunden: [verse] und [chorus], jeder Tag auf eigener Zeile, kurze singbare Zeilen' },
      kurz_de: { type: 'string', description: 'Kurz, wie die Stimme klingt (z. B. „Rauchiger Soul, kraftvoll in der Höhe“)' } } } } } } };
  async function gesangsstimmenVorschlagen(id, wunsch) {
    const p = getP(id), pr = parse(p.profil_json, {}), cfg = aiConfig();
    const i = await askTool(cfg, 'Du entwirfst Gesangsstimmen für eine erfundene, als KI gekennzeichnete Influencerin. Keine Stimme darf eine echte Sängerin nachahmen, keine Künstlernamen, keine bestehenden Songs. Speichere mit dem Werkzeug „gesangsstimmen“.',
      `Sie: ${pr.name}, ${pr.alter}. ${pr.kurz || ''}\nGewünscht: eine wirklich beeindruckende Stimme, bei der Leute in der Straßenbahn Gänsehaut bekommen – ein bisschen rauchig, soulig, kraftvoll, mit Gefühl.${wunsch ? ` Wunsch: ${wunsch}` : ''}\nDrei Varianten, alle rauchig, aber deutlich verschieden (z. B. Soul-Ballade, Pop mit Power, jazzig-tief).`, GESANG_STIMMEN_TOOL, 3000);
    const liste = arr(i.stimmen).slice(0, 3);
    if (!liste.length) throw new AiError(502, 'Die KI hat keine Gesangsstimmen beschrieben.');
    const ergebnisse = await Promise.allSettled(liste.map(x => falMusic3(cfg, `${s(x.prompt_en, 1500)} Sung in German. Intimate, real, emotional, studio-quality vocal recording, the voice is in the foreground.`, s(x.lyrics, 1500), 30)));
    const st = stimmeOf(id), DIRV = path.join(DIR, 'voice');
    fs.mkdirSync(DIRV, { recursive: true });
    for (const k of arr(st.gesang_kandidaten)) if (k.file) fs.rm(path.join(DIRV, k.file), () => {});
    st.gesang_kandidaten = [];
    for (let k = 0; k < ergebnisse.length; k++) {
      const e = ergebnisse[k];
      if (e.status !== 'fulfilled') { console.warn('Gesangsstimme', k + 1, e.reason?.message); continue; }
      const mp3 = await audioMp3(e.value.buf, 30);
      if (!mp3) continue;
      const file = `p${id}-gesang-k${k}-${Date.now()}.mp3`;
      fs.writeFileSync(path.join(DIRV, file), mp3);
      st.gesang_kandidaten.push({ file, kurz: s(liste[k].kurz_de, 200), prompt_en: s(liste[k].prompt_en, 1500) });
    }
    if (!st.gesang_kandidaten.length) throw ergebnisse.find(e => e.status === 'rejected')?.reason || new AiError(502, 'Kein Gesang erstellt.');
    st.gesang_kandidat_at = Date.now();
    db.prepare('UPDATE personas SET stimme_json = ? WHERE id = ?').run(JSON.stringify(st), id);
  }
  route('POST', '/api/personas/:id/gesangsstimmen', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const ps = getP(Number(p.id)), b = await readJson(req);
    if (ps.phase) throw new HttpError(409, 'Bitte kurz warten, es läuft gerade schon etwas.');
    db.prepare(`UPDATE personas SET phase = 'gesang', phase_note = '' WHERE id = ?`).run(ps.id);
    gesangsstimmenVorschlagen(ps.id, str(b.wunsch, 500))
      .then(() => db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id))
      .catch(e => db.prepare(`UPDATE personas SET phase = '', phase_note = ? WHERE id = ?`).run('Gesangsstimmen fehlgeschlagen: ' + String(e.message).slice(0, 400), ps.id))
      .finally(() => touch(ps.id));
    return out(getP(ps.id));
  });
  route('POST', '/api/personas/:id/gesangsstimme-waehlen', async (req, res, u, p) => {
    needUser(u);
    const ps = getP(Number(p.id)), b = await readJson(req), st = stimmeOf(ps.id), k = arr(st.gesang_kandidaten)[Number(b.nr)];
    if (!k) throw new HttpError(404, 'Diese Probe gibt es nicht mehr. Bitte neu erstellen.');
    const DIRV = path.join(DIR, 'voice');
    if (st.gesang?.file) fs.rm(path.join(DIRV, st.gesang.file), () => {});
    for (const x of arr(st.gesang_kandidaten)) if (x !== k && x.file) fs.rm(path.join(DIRV, x.file), () => {});
    st.gesang = { ...k, at: new Date().toISOString() }; st.gesang_kandidaten = [];
    db.prepare('UPDATE personas SET stimme_json = ? WHERE id = ?').run(JSON.stringify(st), ps.id);
    return out(getP(ps.id));
  });
  route('GET', '/api/persona-gesang/:id', (req, res, u, p) => {
    needUser(u);
    const st = stimmeOf(Number(p.id)), nr = new URL(req.url, 'http://x').searchParams.get('k');
    const name = nr !== null ? arr(st.gesang_kandidaten)[Number(nr)]?.file : st.gesang?.file, f = name && path.join(DIR, 'voice', path.basename(name));
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Keine Gesangsprobe');
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(f).pipe(res);
  });

  const KLASSIKER = [
    'Die Gedanken sind frei (Volkslied, um 1800)', 'Am Brunnen vor dem Tore (Wilhelm Müller, 1822)', 'Muss i denn zum Städtele hinaus (Volkslied)',
    'Kein schöner Land in dieser Zeit (A. W. von Zuccalmaglio, 1840)', 'Der Mond ist aufgegangen (Matthias Claudius, 1779)', 'Ännchen von Tharau (Simon Dach / Herder)',
    'Heidenröslein – Sah ein Knab ein Röslein stehn (Goethe, 1771)', 'Die Loreley – Ich weiß nicht, was soll es bedeuten (Heinrich Heine, 1824)',
    'Wenn ich ein Vöglein wär (Volkslied)', 'Hoch auf dem gelben Wagen (Rudolf Baumbach, 1879)', 'An die Freude – Freude, schöner Götterfunken (Schiller, 1785)',
    'Amazing Grace (John Newton, 1779)', 'Danny Boy (Frederic Weatherly, 1913)', 'Auld Lang Syne (Robert Burns, 1788)', 'Scarborough Fair (traditionelle Ballade, alter Volkstext)',
    'Stille Nacht, heilige Nacht (Joseph Mohr, 1816)', 'O Tannenbaum (Ernst Anschütz, 1824)',
  ];
  const SONGS_TOOL = { name: 'songs', description: 'Gesangs-Videos speichern.', input_schema: { type: 'object', required: ['songs'], properties: {
    songs: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', required: ['ort', 'szene_en', 'outfit_en', 'songtext', 'caption', 'hashtags'], properties: {
      titel: { type: 'string', description: 'Bei „Klassiker neu“: genau ein Titel aus der erlaubten Liste. Bei „Eigener Hit“: ein eigener, neuer Titel.' },
      hook: { type: 'string', description: 'Text-Hook für die erste Sekunde im Video (Deutsch, max. 8 Wörter, macht neugierig), z. B. „Niemand hat damit gerechnet…“, „POV: Die Bahn hat wieder 20 Min Verspätung“' },
      ort: { type: 'string', description: 'Ort in der Öffentlichkeit auf Deutsch, z. B. „Straßenbahn in Frankfurt“, „U-Bahn-Station“, „Fußgängerzone“, „Supermarkt-Kasse“, „Rolltreppe im Kaufhaus“, „Café“, „Bahnsteig“' },
      szene_en: { type: 'string', description: 'Englisch: der Ort im Detail, mit echten Menschen drumherum (Fahrgäste, Passanten), Tageszeit, Licht; gefilmt von einer Freundin mit dem Handy, vertikal, aus ca. 1–2 Metern, sie ist von der Hüfte aufwärts zu sehen' },
      outfit_en: { type: 'string', description: 'Englisch: was sie trägt – alltagstauglich, stylish, passend zu Ort und Jahreszeit' },
      songtext: { type: 'string', description: 'Was sie singt, 4–6 kurze Zeilen (ca. 12–18 Sekunden), jede Zeile in einer eigenen Zeile, ohne Tags. „Eigener Hit“: NEUER, eigener Text (keine Zeilen aus echten Songs), sofort mit dem stärksten, gefühlvollsten Teil – ein Refrain mit einfacher, eingängiger Zeile zum Mitsummen, die zur Situation passt. „Klassiker neu“: der ORIGINALE alte Liedtext (nur der gemeinfreie Originaltext, keine moderne Übersetzung oder Bearbeitung), die bekannteste Strophe bzw. der Refrain.' },
      caption: { type: 'string', description: 'Bildunterschrift, Deutsch, locker, lädt zum Kommentieren ein (z. B. „Soll ich den ganzen Song aufnehmen? 🎤“)' },
      hashtags: { type: 'array', items: { type: 'string' } } } } } } } };
  route('POST', '/api/personas/:id/songs', async (req, res, u, p) => {
    needUser(u); needKeys(); needFal();
    const ps = getP(Number(p.id)), pr = parse(ps.profil_json, {}), b = await readJson(req), wunsch = str(b.wunsch, 300), l = lebenOf(ps.id), K = l.kapitel;
    const modus = b.modus === 'klassiker' ? 'klassiker' : 'hit';
    if (!stimmeOf(ps.id).gesang) throw new HttpError(409, 'Zuerst ihre Gesangsstimme wählen.');
    const alt = db.prepare(`SELECT idee_json FROM persona_reels WHERE persona_id = ? AND art = 'gesang' ORDER BY id DESC LIMIT 20`).all(ps.id).map(r => { const x = parse(r.idee_json, {}); return `${x.ort}: ${(x.songtext || '').split('\n')[0]}`; }).filter(Boolean);
    const i = await askToolHttp(aiConfig(), 'Du planst virale „Sie fängt plötzlich in der Öffentlichkeit an zu singen“-Reels für eine erfundene, offen als KI gekennzeichnete Influencerin. Alle Songtexte sind neu und eigen – niemals Texte oder Titel echter Songs, keine Künstlernamen. Speichere mit dem Werkzeug „songs“.',
      `Heute ist der ${heuteDe()}. Sie: ${pr.name}, ${pr.alter}. Wohnort: ${l.basis?.wohnort || 'Frankfurt am Main'}.${K ? ` Gerade: ${K.titel} (${K.ort}).` : ''}\nIhre Gesangsstimme: ${stimmeOf(ps.id).gesang.kurz}\n` +
      'SO GEHT ES VIRAL: Sie fängt in der ERSTEN Sekunde an zu singen (kein Vorspiel), mit dem emotionalsten Teil; Alltagsort, an dem niemand damit rechnet; Situation, die jeder kennt; 12–18 Sekunden; der Hook-Text macht neugierig; die Bildunterschrift lockt Kommentare („Ganzen Song?“, „Welcher Ort als Nächstes?“).\n' +
      (modus === 'klassiker' ? `MODUS „Klassiker neu“: Wähle NUR Lieder aus dieser Liste gemeinfreier Lieder (Texte frei), drei verschiedene, passend zu Ort und Jahreszeit: ${KLASSIKER.join(' · ')}. Sie singt den Originaltext als moderne, rauchige Soul-/Pop-Neuinterpretation.\n` : 'MODUS „Eigener Hit“: komplett eigene, neue Songs mit Hit-Charakter.\n') + `${alt.length ? `Schon gemacht (nicht wiederholen): ${alt.join(' | ')}\n` : ''}${wunsch ? `WUNSCH (hat Vorrang): ${wunsch}\n` : 'Drei verschiedene alltägliche Orte, an denen man nicht mit Gesang rechnet; der Text passt zur Situation (Verspätung, Montagmorgen, Liebeskummer, Fernweh …).\n'}`, SONGS_TOOL, 3000);
    const liste = arr(i.songs).slice(0, 3).filter(x => x.songtext && x.ort);
    if (!liste.length) throw new HttpError(502, 'Die KI hat keine Songs geplant. Bitte noch einmal versuchen.');
    db.prepare(`DELETE FROM persona_reels WHERE persona_id = ? AND art = 'gesang' AND state = 'song'`).run(ps.id);
    let neu = 0;
    const wahl = Date.now(), ins = db.prepare(`INSERT INTO persona_reels (persona_id, post_id, skript, bewegung, state, art, wahl, idee_json) VALUES (?, 0, ?, '', 'song', 'gesang', ?, ?)`);
    for (const x of liste) {
      let tags = arr(x.hashtags).map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 10);
      for (const must of ['#KIgeneriert', '#AIinfluencer', '#singing']) if (!tags.some(t => t.toLowerCase() === must.toLowerCase())) tags.push(must);
      if (modus === 'klassiker' && !KLASSIKER.some(k => k.toLowerCase().includes(String(x.titel || '').toLowerCase().split(/[–(]/)[0].trim()) && String(x.titel || '').trim().length > 3)) { console.warn('Kein Lied aus der Liste, übersprungen:', x.titel); continue; }
      neu++;
      ins.run(ps.id, s(x.songtext, 590), wahl, JSON.stringify({ format: 'Gesang', modus, titel: s(x.titel, 120), text_im_video: s(x.hook, 120), ort: s(x.ort, 120), beschreibung: `🎤 ${s(x.titel, 120) ? `„${s(x.titel, 120)}“ · ` : ''}${s(x.ort, 120)}`, szene_en: s(x.szene_en, 1200), outfit_en: s(x.outfit_en, 500), songtext: s(x.songtext, 590), caption: s(x.caption, 600), hashtags: tags }));
    }
    if (!neu) throw new HttpError(502, 'Die KI hat kein passendes Lied gefunden. Bitte noch einmal versuchen.');
    return out(getP(ps.id));
  });
  route('POST', '/api/persona-reels/:id/song-start', async (req, res, u, p) => {
    needUser(u); needFal();
    const rl = getReel(Number(p.id)), b = await readJson(req), idee = parse(rl.idee_json, {});
    if (rl.art !== 'gesang' || rl.state !== 'song') throw new HttpError(409, 'Dieser Song wurde schon gewählt.');
    const text = str(b.songtext, 590) || idee.songtext;
    idee.songtext = text;
    db.prepare(`UPDATE persona_reels SET idee_json = ?, skript = ?, state = 'warten' WHERE id = ?`).run(JSON.stringify(idee), text, rl.id);
    db.prepare(`DELETE FROM persona_reels WHERE persona_id = ? AND wahl = ? AND state = 'song'`).run(rl.persona_id, rl.wahl);
    reelMachen(rl.id);
    return out(getP(rl.persona_id));
  });

  // Startbild: sie am öffentlichen Ort, kurz bevor sie anfängt zu singen
  async function gesangBild(cfg, rl) {
    const p = getP(rl.persona_id), pr = parse(p.profil_json, {}), idee = parse(rl.idee_json, {});
    const vorhanden = rl.post_id && db.prepare('SELECT id, file FROM persona_posts WHERE id = ?').get(rl.post_id);
    if (vorhanden && readFile(vorhanden.file)) return;
    const face = readFile(p.face_file), body = readFile(p.body_file), ref = readFile(p.ref_file);
    const refs = [], info = [];
    if (face) { refs.push(face); info.push(`Input image ${refs.length} is a close-up of HER FACE – copy it exactly.`); }
    if (body) { refs.push(body); info.push(`Input image ${refs.length} shows HER BODY – same figure and proportions.`); }
    if (ref) { refs.push(ref); info.push(`Input image ${refs.length} is her reference sheet.`); }
    let retry = [], best = null;
    for (let k = 0; k < 3; k++) {
      const prompt = `${REAL}
She is the same fictional adult woman (${pr.alter}) as in the references, identical face and body: ${pr.look_en || ''}
${info.join('\n')}
Place: ${idee.ort}. ${idee.szene_en || ''}
Moment: a candid vertical phone video still, filmed by a friend from about 1–2 metres: she is just about to start singing – head slightly raised, lips slightly parted, eyes half closed, a hand on her chest or holding the handrail; her face and mouth clearly visible and in focus. Real people around her in the background (other passengers or passers-by), slightly out of focus, some looking at their phones.
She wears: ${idee.outfit_en || 'a stylish everyday outfit that fits the season'}.
Real light of the place, real colours, slight grain, not retouched.${retry.length ? `\nFix these problems from the last attempt: ${retry.join(' ')}` : ''}
No text, no watermark, no logos.`;
      let buf;
      try { buf = await bild(cfg, p, prompt, refs, quality(p), 2, false, '9:16'); }
      catch (e) { if (e.status !== 422 || k === 2) throw e; retry = ['Calm, friendly, everyday public scene.']; continue; }
      const res = await check(cfg, [...(face ? [{ type: 'text', text: 'Vorlage – ihr Gesicht:' }, imgBlock(face)] : []), { type: 'text', text: 'Neues Foto, zu prüfen:' }, imgBlock(buf), { type: 'text', text:
        `Prüfe streng: 1. Ist es eindeutig DIESELBE Frau wie in der Gesichts-Vorlage? Bewerte „gesicht“ 1–10. 2. Wirkt es wie ein echtes, unbearbeitetes Handyfoto aus dem Alltag? Bewerte „realismus“ 1–10 (Hände, Gesichter der anderen Menschen, Schilder ohne Buchstabensalat). 3. Ist der Ort erkennbar (${idee.ort}) und ihr Mund gut sichtbar? 4. Instagram-tauglich. Speichere mit „pruefung“.` }]);
      const sc = res ? (res.ok ? 1000 : 0) + (res.gesicht || 0) * 10 + (res.realismus || 0) : 0;
      if (!best || sc > best.sc) best = { sc, buf, fehler: res ? res.fehler : [] };
      if (!res || ((res.gesicht || 0) >= 8 && (res.realismus || 0) >= 7)) break;
      retry = res.fixes.length ? res.fixes : res.fehler;
    }
    const file = newName(`p${p.id}-gesang`);
    fs.writeFileSync(path.join(DIR, file), best.buf);
    const plan = { frage: true, gesang: true, ort: idee.ort, szene_de: `Gesang: ${idee.ort}`, caption: idee.caption, hashtags: idee.hashtags };
    const ins = db.prepare(`INSERT INTO persona_posts (persona_id, plan_json, state, auto, wahl, version, file, note) VALUES (?, ?, 'fertig', 0, 0, ?, ?, '')`).run(p.id, JSON.stringify(plan), Math.floor(Date.now() / 1000), file);
    if (vorhanden) db.prepare('DELETE FROM persona_posts WHERE id = ?').run(vorhanden.id);
    db.prepare('UPDATE persona_reels SET post_id = ? WHERE id = ?').run(Number(ins.lastInsertRowid), rl.id);
  }
  // Der Gesang: mit ihrer gewählten Gesangsprobe als Referenz (gleiche Stimme), sonst Music 3 mit derselben Stimmbeschreibung
  async function gesangAudio(cfg, p, rl) {
    const st = stimmeOf(p.id), idee = parse(rl.idee_json, {}), text = rl.skript || idee.songtext, DIRV = path.join(DIR, 'voice');
    const ref = st.gesang?.file && fs.existsSync(path.join(DIRV, st.gesang.file)) ? fs.readFileSync(path.join(DIRV, st.gesang.file)) : null;
    let roh;
    try {
      if (!ref) throw new AiError(409, 'keine Referenz');
      roh = (await falMusicRef(cfg, text.split('\n').map(x => x.trim()).filter(Boolean).join('\n'), ref, false)).buf;
    } catch (e) {
      if (e.status === 402) throw e;
      console.warn('Gesang mit Referenz ging nicht, nehme Music 3:', e.message);
      roh = (await falMusic3(cfg, `${st.gesang?.prompt_en || 'raspy, smoky, soulful female alto vocals, powerful and emotional'} A cappella – only her voice, no instruments, as if she suddenly sings in public. Sung in German.`, `[chorus]\n${text}`, 25)).buf;
    }
    const mp3 = await audioMp3(roh, 22);
    if (!mp3) throw new AiError(502, 'Der Gesang konnte nicht umgewandelt werden (ffmpeg).');
    return mp3;
  }

  // ---------- Automatik: jeden Tag neue Posts ----------
  const TZ = 'Europe/Berlin';
  const berlin = (d = new Date()) => { const f = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d); return { day: f.slice(0, 10), hm: f.slice(11, 16) }; };
  let autoBusy = false;
  async function autoTick() {
    if (autoBusy) return;
    const c0 = aiConfig(); if (!c0.key || !c0.openaiKey) return;
    autoBusy = true;
    try {
      for (const ps of db.prepare(`SELECT * FROM personas WHERE ref_file IS NOT NULL AND phase = ''`).all()) {
        const c = { ...AUTO_DEF, ...parse(ps.auto_json, {}) }; if (!c.an) continue;
        const now = berlin(), st = parse(ps.auto_state, {});
        if (st.day !== now.day) { st.day = now.day; st.bilder = 0; st.done = []; }
        const save = () => db.prepare('UPDATE personas SET auto_state = ? WHERE id = ?').run(JSON.stringify(st), ps.id);
        const slots = c.zeiten.slice(0, c.proTag);
        for (let i = 0; i < slots.length; i++) {
          const key = `${now.day}#${i}`;
          if (now.hm < slots[i] || (st.done || []).includes(key)) continue;
          st.done = [...(st.done || []), key];
          const [h, m] = slots[i].split(':').map(Number), [nh, nm] = now.hm.split(':').map(Number);
          if ((nh * 60 + nm) - (h * 60 + m) > 180) { save(); continue; }
          if ((st.bilder || 0) + 1 > c.maxBilder) { st.fehler = `Tageslimit von ${c.maxBilder} Bildern erreicht.`; save(); continue; }
          st.bilder = (st.bilder || 0) + 1; st.fehler = ''; save();
          try {
            db.prepare(`UPDATE personas SET phase = 'plant' WHERE id = ?`).run(ps.id);
            await neueAuswahl(ps.id, '', true);
            if (!c.freigabe) { const first = db.prepare(`SELECT * FROM persona_posts WHERE persona_id = ? AND state = 'vorschlag' ORDER BY id LIMIT 1`).get(ps.id); if (first) waehlen(first, {}); }
            st.letzte = new Date().toISOString(); save();
            run(ps.id);
          } catch (e) { st.fehler = `${new Date().toLocaleString('de-DE', { timeZone: TZ })}: ${e.message}`; save(); console.warn('Automatischer Post fehlgeschlagen:', e.message); }
          finally { db.prepare(`UPDATE personas SET phase = '' WHERE id = ?`).run(ps.id); touch(ps.id); }
          break;
        }
      }
    } finally { autoBusy = false; }
  }
  setTimeout(() => autoTick().catch(() => {}), 30000).unref();
  setInterval(() => autoTick().catch(() => {}), 5 * 60000).unref();
}

module.exports = { register };
