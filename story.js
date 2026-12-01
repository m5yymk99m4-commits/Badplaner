// Bildgeschichten – Instagram-Karussells aus KI-Bildern
// Claude schreibt die Geschichte (Figuren, Szenen, Sprechblasen, Beitragstext),
// die OpenAI-Bild-KI zeichnet zuerst ein Figurenblatt und dann jede Szene mit diesem Blatt als Vorlage,
// damit die Figuren auf allen Bildern gleich aussehen. Claude prüft jedes Bild (Texte, Figuren) und lässt es bei Fehlern neu zeichnen.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ai = require('./ai');
const { AiError } = ai;

const STYLES = {
  gold: { name: 'Business Noir', en: 'bold cinematic graphic-novel illustration, high-contrast chiaroscuro lighting, deep blacks with rich gold and amber highlights and a single cool teal accent, dramatic rim light, strong silhouettes, dynamic low and high camera angles, crisp confident ink lines, subtle film grain – premium, striking and instantly eye-catching on a phone screen' },
  kino: { name: 'Kinoplakat', en: 'epic cinematic movie-still illustration, painterly semi-realistic digital painting, volumetric light beams, intense orange-and-teal colour grading, strong contrast, heroic camera angles, atmospheric depth like a blockbuster film' },
  retro: { name: 'Vintage-Magazin', en: 'mid-century vintage magazine illustration, bold flat colours with a limited palette of red, cream, navy and mustard, halftone dot texture, confident brush inking, strong graphic poster-like composition, retro print feel' },
  comic: { name: 'Comic warm', en: 'warm hand-drawn European comic illustration, clean confident ink outlines, soft painterly colouring, golden warm light, cosy detailed backgrounds, expressive but natural faces, light film grain' },
  aquarell: { name: 'Aquarell', en: 'soft watercolour storybook illustration, delicate pencil lines, gentle washes of colour, paper texture, warm and nostalgic' },
  anim: { name: '3D-Animationsfilm', en: 'polished 3D animated feature film look, soft global illumination, appealing stylised characters with large expressive eyes, rich colours, shallow depth of field' },
  skizze: { name: 'Bleistift', en: 'expressive graphite pencil drawing with light colour accents, sketchbook feel, cross-hatching, warm paper' },
  manga: { name: 'Manga', en: 'clean modern manga / anime illustration, crisp line art, cel shading, soft pastel background colours, emotional close-ups' },
};
const SIZE = '1024x1536'; // wird beim Herunterladen mittig auf 4:5 (Instagram) zugeschnitten
const IMG_TRIES = 3;

const HANDWERK = `SO ENTSTEHT SOG – jeder Leser soll bis zum letzten Bild wischen:
- Mitten hinein ab Bild 1: Steig im dramatischsten Moment ein – die Firma steht kurz vor dem Aus, jemand trifft eine scheinbar verrückte Entscheidung, ein Angebot wird abgelehnt, eine Zahl, die nicht sein kann. Nie mit „X wurde 1950 geboren“ anfangen. Ein Schild mit Ort und Jahr („Kyoto, 1889.“) macht den Einstieg sofort echt.
- Jedes Bild endet mit einem Wisch-Grund: eine neue Frage, ein Rückschlag, eine Absage, ein halber Satz, eine Entscheidung, deren Folgen man sehen will. Beantworte nie eine Frage, ohne eine neue, größere zu öffnen – bis zum Finale.
- Falsche Fährte aus echten Fakten: Der Leser glaubt zuerst etwas Falsches (die Idee ist lächerlich, der Gründer wird scheitern, die Firma macht etwas ganz anderes, der Rivale gewinnt). Die Auflösung ist die überraschende, aber wahre Wendung.
- Säen und ernten: Ein entscheidendes Detail (ein Gegenstand, ein Satz, eine Person, eine Kränkung) taucht früh unauffällig auf und zahlt sich am Ende aus.
- Steigerung: Der Einsatz wächst von Bild zu Bild – mehr Schulden, höhere Beträge, mehr Druck, mehr Spott. In der Mitte der Tiefpunkt: Alles scheint verloren.
- Geld ist der Motor jeder Geschichte: Wer zahlt wie viel? Was steht auf dem Spiel? Kredite, Schulden, Angebote, Verhandlungen, Umsätze, Kurse, Firmenwerte, Gewinne und Verluste – mit echten Beträgen (in der Währung von damals, bei Bedarf mit heutigem Wert im Beitragstext). Der Leser soll spüren, um wie viel Geld es gerade geht.
- Konkret statt allgemein: echte Jahreszahlen, Orte, Beträge, Stückzahlen, Namen. Genau diese Details machen Business-Geschichten glaubwürdig und teilbar.
- Höhepunkt im vorletzten Bild: der Durchbruch, die eine Entscheidung, der Satz, der trifft. Das Schlussbild greift Bild 1 auf und zeigt, was daraus geworden ist (z. B. Schild „Heute: 190 Länder.“) – Gänsehaut.
- Zeigen statt erklären: Gefühle über Blicke, Hände, Gegenstände. Dialog mit Subtext, keine Erklärsätze, keine Moralpredigt.
- Im Mittelpunkt stehen Unternehmen, Geschäfte und Geld: Gründer, Deals, Verhandlungen, riskante Wetten, Rivalitäten und Entscheidungen, die Millionen kosten oder Milliarden bringen. Luxus und teure Autos nur gelegentlich als Kulisse, nie als Selbstzweck.
- Kein Bild ist Füllmaterial: Lässt sich ein Bild streichen, ohne dass etwas fehlt, ist es zu schwach.

BEWÄHRTE GESCHICHTEN-MOTOREN (wähle oder kombiniere):
- Der überraschende Ursprung: Ein Weltkonzern hat früher etwas völlig anderes gemacht.
- Die verspottete Idee: Alle lachten, Banken und Investoren sagten Nein – heute ist sie Milliarden wert.
- Kränkung als Antrieb: Eine Demütigung durch einen Rivalen oder Chef führt zur Gründung eines Konkurrenten.
- Kurz vor der Pleite: Die Firma hat noch Tage, eine verrückte Entscheidung rettet sie.
- Der verpasste Deal: Jemand lehnt ein Angebot ab (oder verkauft zu früh), das ein Vermögen wert gewesen wäre.
- Fehler wird Produkt: Ein Unfall, ein Irrtum, ein Abfallprodukt wird zum Bestseller.
- Familienfehde: Geschwister oder Partner zerstreiten sich – und es entstehen zwei Weltmarken.
- Der Unterschätzte: Ein einfacher Mitarbeiter, ein Außenseiter, ein Einwanderer verändert eine ganze Branche.
- Der Deal: Eine Verhandlung, bei der alles auf dem Spiel steht – ein Bluff, ein Handschlag, ein Vertrag, der eine Firma macht oder vernichtet.
- Alles auf eine Karte: Jemand setzt sein ganzes Geld, sein Haus, seine Firma auf eine einzige Wette.
- Der tiefe Fall: Ein Imperium bricht zusammen – Gier, Fehlentscheidung, Betrug (nur, was gerichtlich oder offiziell festgestellt ist).
- Preiskrieg: Zwei Rivalen kämpfen um einen Markt, bis einer aufgibt.

WAHRHEIT – das Wichtigste überhaupt:
- Nach wahrer Begebenheit: echte Unternehmen, echte Menschen, echte Geschäfte aus aller Welt (alle Kontinente, Branchen und Epochen – nicht immer nur Silicon Valley). Die Kernfakten müssen stimmen: Jahreszahlen, Orte, Beträge, Personen, Abläufe und Ergebnisse. Einzelne Szenen und Dialoge dürfen dramatisiert werden, solange sie zu den belegten Ereignissen passen.
- Unbelegte Legenden weglassen oder ausdrücklich als Legende kennzeichnen (Schild „Der Legende nach …“). Lieber eine weniger bekannte, gut belegte Geschichte als ein bekannter Mythos.
- Sprechblasen dürfen zugespitzt formuliert sein, müssen aber zu belegten Ereignissen passen. Niemandem etwas in den Mund legen, das ihn falsch darstellt oder herabsetzt. Kurze, belegte Originalzitate sind ideal.
- Bei Unsicherheit über ein Detail: weglassen oder allgemeiner formulieren.

SPRACHE – achte auf jedes einzelne Wort:
- Fehlerfreies Deutsch: Rechtschreibung, Grammatik, Kommasetzung, Groß- und Kleinschreibung, ä, ö, ü, ß. Deutsche Anführungszeichen „…“.
- Jedes Wort muss sitzen: kurz, klar, kraftvoll. Kein Füllwort, keine Wiederholung, keine Floskel, kein Kitsch, keine schiefen Bilder, keine unnötigen Anglizismen.
- Dialoge klingen wie echte Menschen in dieser Situation – knapp, mit Haltung und Subtext. Kein Satz, der nur dem Leser etwas erklärt.
- Zahlen einheitlich und richtig: „1,2 Millionen Dollar“, „500.000 Yen“, „1966“. Beträge nie gerundet, wenn der genaue Wert belegt ist; sonst „rund“.
- Titel, Schilder und Beitragstext genauso sorgfältig wie die Sprechblasen.`;

const SYSTEM = `Du bist ein preisgekrönter Wirtschaftsjournalist und Storyboarder für Bildgeschichten auf Instagram (Karussell-Beiträge auf Deutsch, Illustrationen mit Sprechblasen). Dein Kanal erzählt Geschichten nach wahrer Begebenheit aus der Welt von Unternehmen, Geld und Geschäften – wie Menschen Firmen aufgebaut, Millionen gewonnen und verloren, Deals verhandelt und Rivalen geschlagen haben. Millionen Menschen wischen deine Beiträge bis zum letzten Bild durch, speichern und teilen sie.
Deine Geschichten werden nur über Bilder, Sprechblasen und kurze Schilder erzählt. Wer die Bilder nacheinander durchwischt, muss ohne jede Erklärung verstehen, was passiert – und darf nicht aufhören wollen.

${HANDWERK}

LOGIK – muss bombenfest sein:
- Zeitleiste: Lege fest, wann jede Szene spielt und wie alt jede Figur dann ist – passend zu den echten Daten. Eine Figur kann nicht an zwei Orten gleichzeitig sein. Wer etwas sagt oder weiß, muss es damals wissen können.
- Jede Szene folgt aus der vorherigen: Ort, Zeit, Kleidung und wer anwesend ist, ändern sich nur mit sichtbarem Grund (neuer Ort, Schild für einen Zeitsprung). Zeitsprünge sind mit Schild markiert („1966.“, „Drei Jahre später.“) und chronologisch.

REGELN FÜR JEDES BILD:
- Ein klarer Moment pro Bild, zeichenbar: keine Gedanken, keine Gefühle ohne sichtbares Zeichen, kein lesbarer Text auf Gegenständen (Briefe, Verträge, Bildschirme, Firmenschilder nur von hinten oder unlesbar – der Inhalt kommt über Sprechblase oder Schild).
- Höchstens 2 Sprechblasen, jede höchstens 12 Wörter, natürliche Umgangssprache, perfekte Rechtschreibung mit ä, ö, ü, ß. Wer spricht, ist im Bild zu sehen. Keine Erzähltexte. Schilder (höchstens 6 Wörter) für Ort und Jahr, Zeitsprünge und eine entscheidende Zahl. Ein Bild ganz ohne Worte ist erlaubt, wenn der Blick genügt.
- Höchstens 4 Hauptfiguren. Keine Logos oder Markenzeichen im Bild (die Marke darf in Sprechblasen, Schildern, Titel und Beitragstext genannt werden), nichts Anstößiges, keine Gewalt im Bild.
- „figuren“ der Szene nennt genau die Figuren, die im Bild zu sehen sind – mit den Namen aus der Figurenliste.
- „sog“ der Szene: Was der Leser nach diesem Bild unbedingt wissen will (für dich, wird nicht gezeichnet). Muss bei jedem Bild außer dem letzten stark sein.
- Figuren: Name = kurzer Vorname oder Nachname der echten Person (z. B. „Yamauchi“) oder eine Rolle („Bankier“). look_en = sehr genaue englische Beschreibung des zeittypischen Aussehens (age, face, hair, build, fixed outfit with colours) – OHNE den echten Namen zu nennen, als stilisierte Illustration, nicht als Porträt-Kopie. Zeigt ein Zeitsprung eine Figur deutlich älter oder jünger, lege eine EIGENE Figur an (z. B. „Yamauchi (alt)“) – mit erkennbar demselben Gesicht.
- Requisiten: Der zentrale Gegenstand (das erste Produkt, ein Vertrag, eine Maschine) bekommt eine genaue englische Beschreibung ohne Logo und sieht überall gleich aus.
- Bildbeschreibung (englisch): Ort, Jahr, zeittypische Kleidung, Autos, Technik und Architektur, Tageszeit, Licht, Kameraeinstellung (wide / medium / close-up / extreme close-up / low angle), wer wo steht (links/rechts), Blickrichtung, Gestik, Gesichtsausdruck. Wie ein Filmregisseur: dramatische Perspektiven, Nahaufnahmen für Entscheidungen, Totale für neue Orte, abwechslungsreich. Bild 1 muss auf dem Handy sofort ins Auge springen (starke Silhouette, starker Kontrast, eine spannende Situation).
- Titel: kurz und neugierig machend, verrät die Wendung nicht (z. B. „Die Kartenfabrik“).
- Beitragstext: 1–2 Sätze, die neugierig machen, ohne zu spoilern, ein Satz mit dem wichtigsten echten Fakt, plus eine Frage an die Leser, die zum Kommentieren einlädt, dazu 5–8 deutsche Hashtags (z. B. #unternehmer #erfolgsgeschichte #business).
- „fakten“: die belegten Kernfakten, auf denen die Geschichte beruht (Jahr, Ort, Zahl, Ereignis) – jeder ein kurzer Satz.

VORBILD für Bogen und Tonfall (Nintendo – NICHT nachmachen, sondern ein ANDERES Unternehmen wählen): 1: Schild „Kyoto, 1965.“ Ein junger Chef starrt auf fallende Aktienkurse. „Taxis, Instantreis … nichts davon läuft.“ 2–3: Rückblick: Seine Firma druckt seit 1889 Spielkarten. 4: Er läuft durch die Fabrik und bleibt bei einem Wartungstechniker stehen, der mit einem selbstgebauten Greifarm spielt. „Was ist das?“ – „Nur ein Spielzeug für die Pause.“ 5–7: „Bauen Sie das. Als Produkt.“ – Die „Ultra Hand“ wird ein Hit. 8–9: Derselbe Techniker erfindet weiter – Schild „1989.“ 10: Schlussbild: Der Spielkartenhersteller ist ein Weltkonzern für Videospiele – und alles begann mit einem Spielzeug aus der Mittagspause.
Deine Geschichten sollen NOCH fesselnder sein: stärkerer Haken, echte falsche Fährte, eine wahre Wendung, die man nicht kommen sieht.

Speichere das Ergebnis mit dem Werkzeug „geschichte“.`;

const IDEEN = `Du entwickelst Ideen für einen Instagram-Kanal mit Bildgeschichten (Karussells auf Deutsch, 6–15 Bilder), der Geschichten nach wahrer Begebenheit aus der Welt von Unternehmen, Geld und Geschäften erzählt – Gründer, Deals, riskante Wetten, Beinahe-Pleiten, Rivalitäten, Comebacks, wie Menschen mit einer Idee reich wurden oder alles verloren.
${HANDWERK}

Entwickle 6 grundverschiedene, wahre und gut belegte Geschichten: verschiedene Länder und Kontinente, Branchen, Epochen und Motoren. Keine ausgelutschten Klassiker, die jeder kennt (nicht „Apple in der Garage“, nicht „Amazon als Online-Buchladen“) – oder höchstens einen überraschenden, wenig bekannten Moment daraus. Jede Idee muss in Bildern mit kurzen Sprechblasen erzählbar sein.
Speichere mit dem Werkzeug „ideen“.`;
const IDEEN_TOOL = {
  name: 'ideen', description: 'Die Ideen speichern.',
  input_schema: { type: 'object', required: ['ideen'], properties: { ideen: { type: 'array', minItems: 4, maxItems: 8, items: { type: 'object',
    required: ['titel', 'firma', 'motor', 'haken', 'falsche_faehrte', 'wendung', 'schlussbild', 'fakten'], properties: {
      titel: { type: 'string' },
      firma: { type: 'string', description: 'Unternehmen, Land und Zeitraum, z. B. „Nintendo, Japan, 1889–1989“' },
      motor: { type: 'string', description: 'Welcher Geschichten-Motor' },
      haken: { type: 'string', description: 'Was Bild 1 zeigt und welche Frage es aufwirft' },
      falsche_faehrte: { type: 'string', description: 'Was der Leser zuerst glaubt' },
      wendung: { type: 'string', description: 'Die wahre Auflösung' },
      schlussbild: { type: 'string', description: 'Das letzte Bild und der Satz, der trifft' },
      fakten: { type: 'string', description: 'Die belegten Kernfakten (Jahre, Zahlen, Ereignisse)' } } } } } },
};
const JURY = `Du bist die Chefredaktion eines Instagram-Kanals mit wahren Unternehmensgeschichten, der von Millionen gelesen wird. Du weißt genau, welche Geschichten bis zum Ende gelesen, gespeichert und geteilt werden – und du hast den Ruf, nie Mythen zu verbreiten.
Bewerte jede Idee ehrlich und streng von 1 bis 10 in: Wahrheit (gut belegt, keine Legende?), Geld und Business (geht es spürbar um Geschäfte, Beträge, Deals, Risiko?), Haken (will man nach Bild 1 sofort weiter?), Überraschung (sieht man die Wendung NICHT kommen?), Wow-Faktor (Gänsehaut, „das wusste ich nicht“?), Frische (noch nicht tausendmal erzählt?), Erzählbarkeit (nur mit Bildern und kurzen Sprechblasen klar?).
Eine Idee mit zweifelhaften Fakten darf nicht gewinnen. Wähle die beste Idee und sage, wie sie noch stärker wird. Speichere mit dem Werkzeug „auswahl“.`;

const JURY_TOOL = {
  name: 'auswahl', description: 'Bewertung und Auswahl speichern.',
  input_schema: { type: 'object', required: ['bewertungen', 'gewinner', 'verbesserung'], properties: {
    bewertungen: { type: 'array', items: { type: 'object', required: ['nr', 'gesamt'], properties: { nr: { type: 'integer' }, gesamt: { type: 'number' }, kommentar: { type: 'string' } } } },
    gewinner: { type: 'integer', description: 'Nummer der besten Idee (1 = erste)' },
    verbesserung: { type: 'string', description: 'Wie die Gewinner-Idee noch fesselnder wird' } } },
};

const TOOL = {
  name: 'geschichte', description: 'Die fertige Bildgeschichte speichern.',
  input_schema: { type: 'object', required: ['titel', 'firma', 'kern', 'wendung', 'fakten', 'figuren', 'szenen', 'beitragstext', 'hashtags'], properties: {
    titel: { type: 'string', description: 'Kurzer Titel, z. B. „Die Kartenfabrik“' },
    firma: { type: 'string', description: 'Unternehmen, Land und Zeitraum, z. B. „Nintendo, Japan, 1889–1989“' },
    fakten: { type: 'array', items: { type: 'string' }, description: 'Belegte Kernfakten, auf denen die Geschichte beruht, je ein kurzer Satz' },
    kern: { type: 'string', description: 'Worum es geht, in einem Satz – mit Unternehmen und Hauptperson' },
    wendung: { type: 'string', description: 'Die Auflösung am Ende, in einem Satz' },
    figuren: { type: 'array', items: { type: 'object', required: ['name', 'aussehen', 'look_en'], properties: {
      name: { type: 'string', description: 'Kurzer eindeutiger Name, z. B. „Yamauchi“, „Yokoi“, „Bankier“, „Yamauchi (alt)“' },
      aussehen: { type: 'string', description: 'Kurze deutsche Beschreibung für die App' },
      look_en: { type: 'string', description: 'Sehr genaue englische Beschreibung: age, face, hair, build, period-accurate fixed outfit with colours – ohne den echten Namen' } } } },
    requisiten: { type: 'array', items: { type: 'object', required: ['name', 'look_en'], properties: {
      name: { type: 'string', description: 'z. B. „Greifarm“' }, look_en: { type: 'string', description: 'Genaue englische Beschreibung' } } } },
    szenen: { type: 'array', items: { type: 'object', required: ['inhalt', 'sog', 'zeit', 'ort', 'figuren', 'bild_en', 'blasen'], properties: {
      inhalt: { type: 'string', description: 'Ein deutscher Satz: was in diesem Bild passiert' },
      sog: { type: 'string', description: 'Was der Leser nach diesem Bild unbedingt wissen will' },
      zeit: { type: 'string', description: 'Zeitebene, gleich geschrieben für gleiche Zeit, z. B. „1965“, „1966 Fabrik“, „heute“' },
      ort: { type: 'string', description: 'Kurzer Ortsname, gleich geschrieben wenn derselbe Ort wieder vorkommt' },
      figuren: { type: 'array', items: { type: 'string' }, description: 'Namen der Figuren, die im Bild zu sehen sind' },
      requisiten: { type: 'array', items: { type: 'string' }, description: 'Namen der Requisiten, die im Bild zu sehen sind' },
      bild_en: { type: 'string', description: 'Englische Bildbeschreibung (ohne Sprechblasentexte)' },
      schild: { type: 'string', description: 'Optional: kurzes Schild oben links (höchstens 6 Wörter) für Ort/Jahr, Zeitsprung oder eine entscheidende Zahl, z. B. „Kyoto, 1889.“. Sonst leer.' },
      blasen: { type: 'array', maxItems: 2, items: { type: 'object', required: ['sprecher', 'text'], properties: {
        sprecher: { type: 'string', description: 'Name aus der Figurenliste, muss im Bild sein' }, text: { type: 'string' } } } } } } },
    beitragstext: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
  } },
};

const LEKTOR = `Du bist zwei Personen zugleich: ein ganz normaler Instagram-Nutzer, der schnell weiterscrollt, wenn ihn etwas langweilt – und ein strenger Lektor.
Du bekommst eine geplante Bildgeschichte (Karussell) über eine WAHRE Unternehmensgeschichte als JSON. Lies sie Bild für Bild, so wie ein Leser wischt: Schau dir jeweils nur Bild und Sprechblasen an, nicht die Zusammenfassung.

Als Leser: Notiere zu jedem Bild, wie stark du weiterwischen willst (1–10) und was du jetzt vermutest. Gib an, ab welchem Bild du die Wendung schon geahnt hast (0 = gar nicht).
Als Lektor prüfe:
0. Wahrheit: Stimmen Jahreszahlen, Orte, Beträge, Personen und Abläufe mit dem, was über dieses Unternehmen belegt ist? Wird eine Legende als Tatsache verkauft? Wird jemandem etwas Falsches in den Mund gelegt? Jeden Fehler oder Zweifel in „fakten_fehler“ – mit Korrektur.
1. Sog: Starke offene Frage in Bild 1? Endet jedes Bild mit einem Grund weiterzuwischen? Gibt es eine echte falsche Fährte? Steigert sich die Spannung? Gibt es Füllbilder, die man streichen könnte?
2. Wendung: Überraschend und trotzdem logisch vorbereitet? Wird sie zu früh verraten? Trifft das Ende emotional? Schließt das Schlussbild den Bogen zu Bild 1?
3. Verständlichkeit: Versteht man alles NUR aus Bildern + Sprechblasen?
4. Logik: Zeitleiste, Alter, wer wo ist, wer was wissen kann, Zeitsprünge mit Schild und chronologisch.
5. Kontinuität: Gleiche Orte, Kleidung, Gegenstände. Sprecher stehen in „figuren“. Namen passen zur Figurenliste.
6. Sprache: Jedes Wort prüfen – Rechtschreibung, Grammatik, Kommas, Wortwahl. Dialoge natürlich, mit Subtext, keine Erklärsätze, keine Füllwörter, höchstens 12 Wörter pro Blase. Kein lesbarer Text auf Gegenständen.
6b. Geld: Geht es spürbar um Geschäfte und Geld, mit konkreten, richtigen Beträgen?
7. Zeichenbarkeit: Jedes Bild zeigt einen klaren Moment, die englischen Beschreibungen sind genau genug.

Sei streng wie bei einem Wettbewerb. Note 9 oder 10 nur, wenn du die Geschichte selbst teilen würdest. Nenne konkrete Probleme mit Bildnummer UND einen konkreten Verbesserungsvorschlag (z. B. neuer Satz, anderes Detail, Bild streichen und dafür …). Speichere mit dem Werkzeug „lektorat“.`;
const LEKTOR_TOOL = {
  name: 'lektorat', description: 'Ergebnis des Lektorats speichern.',
  input_schema: { type: 'object', required: ['leser', 'wendung_geahnt_bei', 'note', 'passt', 'probleme', 'fakten_fehler'], properties: {
    fakten_fehler: { type: 'array', items: { type: 'string' }, description: 'Falsche, erfundene oder zweifelhafte Fakten mit Bildnummer und Korrektur. Leer, wenn alles stimmt.' },
    leser: { type: 'array', items: { type: 'object', required: ['bild', 'sog'], properties: { bild: { type: 'integer' }, sog: { type: 'integer', minimum: 1, maximum: 10 }, vermutung: { type: 'string' } } } },
    wendung_geahnt_bei: { type: 'integer', description: 'Bildnummer, ab der man die Wendung ahnt, 0 = gar nicht' },
    note: { type: 'integer', minimum: 1, maximum: 10 },
    passt: { type: 'boolean' },
    probleme: { type: 'array', items: { type: 'string' }, description: 'Konkrete Probleme mit Bildnummer und Verbesserungsvorschlag' } } },
};

function register({ route, db, HttpError, readJson, needUser, str, aiConfig, DATA_DIR, getSetting, setSetting }) {
  db.exec(`
CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  idea TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT 'comic',
  quality TEXT NOT NULL DEFAULT 'medium',
  plan_json TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS story_panels (
  id INTEGER PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  nr INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'offen',
  file TEXT,
  note TEXT NOT NULL DEFAULT '',
  hint TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 0,
  UNIQUE (story_id, nr)
);`);
  const DIR = path.join(DATA_DIR, 'stories');
  fs.mkdirSync(DIR, { recursive: true });
  // Nach einem Neustart abgebrochene Bilder wieder einreihen
  db.prepare(`UPDATE story_panels SET state = 'warten' WHERE state = 'laeuft'`).run();
  for (const col of ['auto INTEGER NOT NULL DEFAULT 0', "phase TEXT NOT NULL DEFAULT ''", "phase_note TEXT NOT NULL DEFAULT ''", "review TEXT NOT NULL DEFAULT ''", 'anzahl INTEGER NOT NULL DEFAULT 10']) {
    try { db.exec('ALTER TABLE stories ADD COLUMN ' + col); } catch { /* existiert schon */ }
  }

  const getStory = id => { const s = db.prepare('SELECT * FROM stories WHERE id = ?').get(id); if (!s) throw new HttpError(404, 'Geschichte nicht gefunden'); return s; };
  const panels = id => db.prepare('SELECT id, nr, state, note, hint, version, file IS NOT NULL AS has_image FROM story_panels WHERE story_id = ? ORDER BY nr').all(id);
  const out = s => { const { plan_json, review, ...rest } = s; let rv = null; try { rv = review ? JSON.parse(review) : null; } catch {} return { ...rest, review: rv, plan: JSON.parse(plan_json || '{}'), panels: panels(s.id), running: running.has(s.id) }; };
  const touch = id => db.prepare(`UPDATE stories SET updated_at = datetime('now') WHERE id = ?`).run(id);
  const syncPanels = (id, plan) => { // für jede Szene (und Figurenblatt = 0) eine Zeile
    const n = (plan.szenen || []).length;
    const ins = db.prepare('INSERT OR IGNORE INTO story_panels (story_id, nr) VALUES (?, ?)');
    for (let i = 0; i <= n; i++) ins.run(id, i);
    db.prepare('SELECT file FROM story_panels WHERE story_id = ? AND nr > ?').all(id, n).forEach(r => r.file && fs.rm(path.join(DIR, r.file), () => {}));
    db.prepare('DELETE FROM story_panels WHERE story_id = ? AND nr > ?').run(id, n);
  };

  // ---------- Geschichte schreiben: Entwurf → Lektorat → Überarbeitung ----------
  async function askTool(cfg, system, messages, tool, think) {
    const msgs = [...messages];
    for (let attempt = 0; attempt < 3; attempt++) {
      const body = { max_tokens: 32000, system, tools: [tool], tool_choice: { type: 'auto' }, messages: msgs };
      if (think && thinkingOk) body.thinking = { type: 'enabled', budget_tokens: 16000 };
      let data;
      try { data = await ai.request(cfg, body, 300000); }
      catch (e) { if (body.thinking && /thinking/i.test(e.message)) { thinkingOk = false; continue; } throw e; }
      const use = (data.content || []).find(c => c.type === 'tool_use' && c.name === tool.name);
      if (use) return { use, content: data.content };
      msgs.push({ role: 'assistant', content: data.content && data.content.length ? data.content : [{ type: 'text', text: '…' }] });
      msgs.push({ role: 'user', content: `Bitte speichere das Ergebnis jetzt mit dem Werkzeug „${tool.name}“.` });
    }
    throw new AiError(502, 'Die KI hat kein gültiges Ergebnis geliefert. Bitte noch einmal versuchen.');
  }
  let thinkingOk = true;
  const validStory = g => g && Array.isArray(g.szenen) && g.szenen.length >= 3 && Array.isArray(g.figuren) && g.figuren.length;
  // Für Geschichten das stärkste verfügbare Modell nehmen (Opus), sonst das eingestellte
  let storyModel = null, storyModelAt = 0;
  async function storyCfg(cfg) {
    if (!storyModel || Date.now() - storyModelAt > 864e5) {
      const ids = await ai.listModels(cfg);
      const ver = id => { const m = id.match(/(\d+)[-.](\d+)/) || id.match(/(\d+)/); return m ? Number(m[1]) + (m[2] && m[2].length < 3 ? Number(m[2]) / 10 : 0) : 0; };
      const opus = ids.filter(id => /opus/.test(id)).sort((a, b) => ver(b) - ver(a));
      storyModel = opus[0] || cfg.model; storyModelAt = Date.now();
      console.log('Modell für Geschichten: ' + storyModel);
    }
    return { ...cfg, model: storyModel, onModel: undefined };
  }
  async function lektorat(cfg, plan) {
    try {
      const leserSicht = { titel: plan.titel, firma: plan.firma, bilder: plan.szenen.map((z, i) => ({ bild: i + 1, schild: z.schild || undefined, zu_sehen: z.inhalt, sprechblasen: z.blasen.map(b => `${b.sprecher}: „${b.text}“`) })) };
      const { use } = await askTool(cfg, LEKTOR, [{ role: 'user', content:
        `So sieht der Leser die Geschichte, Bild für Bild:\n${JSON.stringify(leserSicht, null, 1)}\n\nUnd hier der komplette Plan mit Figuren, Zeitleiste und Bildbeschreibungen (für die Logik-Prüfung):\n${JSON.stringify(plan, null, 1)}` }], LEKTOR_TOOL, true);
      const n = plan.szenen.length, i = use.input;
      const sog = (i.leser || []).filter(l => Number(l.bild) < n).map(l => Number(l.sog) || 0);
      const minSog = sog.length ? Math.min(...sog) : 0, geahnt = Number(i.wendung_geahnt_bei) || 0;
      const fakten = (i.fakten_fehler || []).map(String).filter(Boolean).slice(0, 8);
      const probleme = [...fakten.map(f => 'FAKTENFEHLER: ' + f), ...(i.probleme || []).map(String)].slice(0, 18);
      if (geahnt && geahnt < n - 2) probleme.unshift(`Die Wendung ist schon ab Bild ${geahnt} zu ahnen – besser verstecken, eine stärkere falsche Fährte legen.`);
      (i.leser || []).filter(l => Number(l.bild) < n && Number(l.sog) < 7).forEach(l => probleme.push(`Bild ${l.bild} hat zu wenig Sog (${l.sog}/10) – hier braucht es einen stärkeren Grund weiterzuwischen.`));
      const note = Number(i.note) || 0;
      return { note, minSog, geahnt, passt: !!i.passt && !fakten.length && note >= 9 && minSog >= 7 && !(geahnt && geahnt < n - 2), probleme };
    } catch (e) { console.warn('Lektorat fehlgeschlagen:', e.message); return null; }
  }
  const KORREKTOR = `Du bist der strengste Korrektor und Schlussredakteur eines großen deutschen Wirtschaftsmagazins. Du bekommst alle Texte einer Bildgeschichte (Titel, Schilder, Sprechblasen, Beitragstext) mit einer Kennung.
Prüfe jedes einzelne Wort: Rechtschreibung, Grammatik, Kommasetzung, Groß- und Kleinschreibung, Umlaute und ß, deutsche Anführungszeichen „…“, einheitliche Zahlen und Beträge („1,2 Millionen Dollar“). Prüfe auch den Stil: Füllwörter, Wiederholungen, Floskeln, holprige oder unnatürliche Sätze, falsche Wortwahl.
Korrigiere nur, was wirklich besser wird. Inhalt, Fakten, Sprecher und Sinn bleiben gleich. Sprechblasen höchstens 12 Wörter, Schilder höchstens 6 Wörter. Gib nur die geänderten Texte zurück (vollständig, mit Kennung). Speichere mit dem Werkzeug „korrektur“.`;
  const KORREKTUR_TOOL = {
    name: 'korrektur', description: 'Korrigierte Texte speichern.',
    input_schema: { type: 'object', required: ['korrekturen'], properties: { korrekturen: { type: 'array', items: { type: 'object', required: ['id', 'text'], properties: {
      id: { type: 'string', description: 'Kennung des Textes, genau wie angegeben' }, text: { type: 'string', description: 'Der vollständige korrigierte Text' }, grund: { type: 'string' } } } } } },
  };
  async function korrektorat(cfg, plan) {
    try {
      const texte = [{ id: 'titel', text: plan.titel }];
      plan.szenen.forEach((z, i) => {
        if (z.schild) texte.push({ id: `schild-${i + 1}`, text: z.schild });
        z.blasen.forEach((b, k) => texte.push({ id: `blase-${i + 1}-${k + 1}`, sprecher: b.sprecher, text: b.text }));
      });
      texte.push({ id: 'beitragstext', text: plan.beitragstext });
      const { use } = await askTool(cfg, KORREKTOR, [{ role: 'user', content: `Geschichte: ${plan.firma || ''} – ${plan.kern || ''}\n\nTexte:\n${JSON.stringify(texte, null, 1)}` }], KORREKTUR_TOOL, true);
      const out = JSON.parse(JSON.stringify(plan));
      let n = 0;
      for (const k of use.input.korrekturen || []) {
        const id = String(k.id || ''), t = typeof k.text === 'string' ? k.text.trim() : '';
        if (!t) continue;
        let m;
        if (id === 'titel') out.titel = t.slice(0, 80);
        else if (id === 'beitragstext') out.beitragstext = t.slice(0, 2000);
        else if ((m = id.match(/^schild-(\d+)$/)) && out.szenen[m[1] - 1]?.schild) out.szenen[m[1] - 1].schild = t.slice(0, 40);
        else if ((m = id.match(/^blase-(\d+)-(\d+)$/)) && out.szenen[m[1] - 1]?.blasen[m[2] - 1]) out.szenen[m[1] - 1].blasen[m[2] - 1].text = t.slice(0, 160);
        else continue;
        n++; console.log(`Korrektur ${id}: ${t}${k.grund ? ' (' + k.grund + ')' : ''}`);
      }
      return n ? out : plan;
    } catch (e) { console.warn('Korrektorat fehlgeschlagen:', e.message); return plan; }
  }
  async function pitch(cfg, { idee, themen, anzahl }) {
    const alt = db.prepare("SELECT title, plan_json FROM stories WHERE title <> 'Neue Geschichte' ORDER BY id DESC LIMIT 40").all()
      .map(r => { let k = ''; try { k = JSON.parse(r.plan_json).kern || ''; } catch {} return `${r.title}${k ? ' – ' + k : ''}`; });
    const text = `Länge: ${anzahl} Bilder.\n` + (idee ? `Vorgabe des Autors (alle Ideen müssen dazu passen): ${idee}\n` : '') + (themen ? `Bevorzugte Themen (nur im Rahmen wahrer Unternehmensgeschichten): ${themen}\n` : '') +
      (alt.length ? `Diese Geschichten gibt es schon – kein Unternehmen und keine Person darf sich wiederholen, und keine Idee darf ihnen ähneln:\n- ${alt.join('\n- ')}\n` : '') +
      'Entwickle jetzt die 6 Ideen.';
    const { use } = await askTool(cfg, IDEEN, [{ role: 'user', content: text }], IDEEN_TOOL, true);
    const ideen = (use.input.ideen || []).filter(x => x && x.titel);
    if (!ideen.length) return null;
    let pick = ideen[0], tipp = '';
    try {
      const list = ideen.map((x, k) => `${k + 1}. „${x.titel}“ – ${x.firma || ''} (${x.motor})\n   Fakten: ${x.fakten || ''}\n   Haken: ${x.haken}\n   Falsche Fährte: ${x.falsche_faehrte}\n   Wendung: ${x.wendung}\n   Schluss: ${x.schlussbild}`).join('\n');
      const { use: j } = await askTool(cfg, JURY, [{ role: 'user', content: `Die Ideen:\n${list}` }], JURY_TOOL, true);
      const w = Number(j.input.gewinner);
      if (w >= 1 && w <= ideen.length) pick = ideen[w - 1];
      tipp = String(j.input.verbesserung || '');
      console.log(`Ideen: ${ideen.map(x => x.titel).join(' | ')} → gewählt: ${pick.titel}`);
    } catch (e) { console.warn('Jury fehlgeschlagen:', e.message); }
    return { ...pick, tipp };
  }
  async function write(cfg0, { idee, anzahl, stil, vorher, wunsch, themen }) {
    if (!cfg0.key) throw new AiError(400, 'Es ist noch kein KI-Schlüssel (Anthropic) hinterlegt. Ein Admin kann ihn unter „KI“ eintragen.');
    const cfg = await storyCfg(cfg0);
    let text;
    if (vorher) {
      text = `Hier ist die bisherige Geschichte als JSON:\n${JSON.stringify(vorher)}\n\nÄnderungswunsch: ${wunsch || 'Mach sie fesselnder: stärkerer Haken, echte falsche Fährte, überraschendere Wendung, stärkeres Ende.'}\n\nÜberarbeite die Geschichte entsprechend. Behalte alles, was nicht geändert werden soll, möglichst genau bei (vor allem die Figurenbeschreibungen). Genau ${anzahl} Bilder.`;
    } else {
      const p = await pitch(cfg, { idee, themen, anzahl });
      text = `Schreibe eine Bildgeschichte mit genau ${anzahl} Bildern.\nZeichenstil: ${STYLES[stil].name}.\n` + (idee ? `Vorgabe des Autors: ${idee}\n` : '') +
        (p ? `Ausgewählte Idee:\n- Titel: ${p.titel}\n- Unternehmen: ${p.firma || ''}\n- Belegte Fakten: ${p.fakten || ''}\n- Motor: ${p.motor}\n- Haken (Bild 1): ${p.haken}\n- Falsche Fährte: ${p.falsche_faehrte}\n- Wendung: ${p.wendung}\n- Schlussbild: ${p.schlussbild}\n${p.tipp ? `- Hinweis der Chefredaktion: ${p.tipp}\n` : ''}`
           : 'Wähle eine fesselnde Geschichte nach wahrer Begebenheit über Unternehmen, Geld und Geschäfte.\n') +
        'Plane zuerst gründlich (welche Fakten belegt sind, Zeitleiste, wo die falsche Fährte liegt, welches Detail du früh säst, was nach jedem Bild die offene Frage ist), dann schreibe alle Bilder aus.';
    }
    const msgs = [{ role: 'user', content: text }];
    let { use, content } = await askTool(cfg, SYSTEM, msgs, TOOL, true);
    if (!validStory(use.input)) throw new AiError(502, 'Die KI hat keine gültige Geschichte geliefert. Bitte noch einmal versuchen.');
    let cur = clean(use.input), best = null;
    const score = lk => lk.note * 10 + lk.minSog;
    for (let round = 0; round < 3; round++) {
      const lk = await lektorat(cfg, cur);
      if (!lk) { if (!best) best = { plan: cur, lk: null }; break; }
      console.log(`Lektorat „${cur.titel}“ Runde ${round + 1}: Note ${lk.note}, schwächstes Bild ${lk.minSog}/10, Wendung geahnt bei ${lk.geahnt || '–'}${lk.probleme.length ? ', ' + lk.probleme.length + ' Probleme' : ''}`);
      if (!best || !best.lk || score(lk) >= score(best.lk)) best = { plan: cur, lk };
      if (lk.passt || round === 2) break;
      msgs.push({ role: 'assistant', content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: use.id, content:
        `Testleser und Lektor haben die Geschichte geprüft: Note ${lk.note}/10, schwächstes Bild ${lk.minSog}/10${lk.geahnt ? `, Wendung geahnt ab Bild ${lk.geahnt}` : ''}.\nProbleme:\n- ${lk.probleme.join('\n- ')}\n\nÜberarbeite die Geschichte so, dass sie richtig fesselt und alle Probleme gelöst sind. Du darfst dafür auch Bilder umbauen, streichen und ersetzen oder die Wendung schärfen. Weiterhin genau ${cur.szenen.length} Bilder. Speichere die komplette neue Fassung mit „geschichte“.` }] });
      try {
        ({ use, content } = await askTool(cfg, SYSTEM, msgs, TOOL, true));
        if (validStory(use.input)) cur = clean(use.input); else break;
      } catch (e) { console.warn('Überarbeitung fehlgeschlagen:', e.message); break; }
    }
    return korrektorat(cfg, best.plan);
  }
  const s = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  function clean(g) {
    const arr = v => (Array.isArray(v) ? v : []);
    const figuren = arr(g.figuren).slice(0, 8).map(f => ({ name: s(f?.name, 40) || 'Figur', aussehen: s(f?.aussehen, 400), look_en: s(f?.look_en, 1200) }));
    const requisiten = arr(g.requisiten).slice(0, 4).map(r => ({ name: s(r?.name, 40), look_en: s(r?.look_en, 800) })).filter(r => r.name);
    const szenen = arr(g.szenen).slice(0, 20).map(z => ({
      inhalt: s(z?.inhalt, 400), sog: s(z?.sog, 300), zeit: s(z?.zeit, 60), ort: s(z?.ort, 60), bild_en: s(z?.bild_en, 2500), schild: s(z?.schild, 40),
      figuren: arr(z?.figuren).map(x => s(String(x), 40)).filter(Boolean).slice(0, 6),
      requisiten: arr(z?.requisiten).map(x => s(String(x), 40)).filter(Boolean).slice(0, 4),
      blasen: arr(z?.blasen).slice(0, 3).map(b => ({ sprecher: s(b?.sprecher, 40), text: s(b?.text, 160) })).filter(b => b.text) }));
    const hashtags = arr(g.hashtags).map(h => s(String(h), 40).replace(/^#?/, '#').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 15);
    return { titel: s(g.titel, 80) || 'Neue Geschichte', firma: s(g.firma, 160), kern: s(g.kern, 400), wendung: s(g.wendung, 400), fakten: arr(g.fakten).map(x => s(String(x), 300)).filter(Boolean).slice(0, 12), figuren, requisiten, szenen, beitragstext: s(g.beitragstext, 2000), hashtags };
  }

  // ---------- Bilder ----------
  const cast = plan => (plan.figuren || []).map(f => `- ${f.name}: ${f.look_en || f.aussehen}`).join('\n');
  const props = plan => (plan.requisiten || []).map(r => `- ${r.name}: ${r.look_en}`).join('\n');
  const inScene = (plan, z) => {
    const names = new Set([...(z.figuren || []), ...z.blasen.map(b => b.sprecher)]);
    let who = (plan.figuren || []).filter(f => names.has(f.name));
    if (!who.length) who = (plan.figuren || []).filter(f => (z.bild_en + ' ' + z.blasen.map(b => b.sprecher).join(' ')).includes(f.name));
    const things = (plan.requisiten || []).filter(r => (z.requisiten || []).includes(r.name) || z.bild_en.toLowerCase().includes(r.name.toLowerCase()));
    return { who, things };
  };
  function sheetPrompt(plan, style, retry) {
    return `Character and prop reference sheet for an illustrated story. Style: ${STYLES[style].en}.
Show each of these characters exactly once, full body, standing side by side facing the viewer, evenly spaced, neutral friendly expression, plain light warm-grey background, even lighting. Characters that are younger versions of another character must clearly have the same face, only younger:
${cast(plan)}
${(plan.requisiten || []).length ? 'Below or beside them, show these important props clearly:\n' + props(plan) : ''}
Every character must clearly match the description (age, hair, clothes and colours). Stylised illustration, not a photographic portrait. No text, no labels, no names, no logos or brand marks, no watermark.` + (retry?.length ? `\nA previous attempt was rejected: ${retry.join(' ')} Fix exactly these points.` : '');
  }
  function scenePrompt(plan, style, nr, hint, retry, refInfo) {
    const z = plan.szenen[nr - 1], n = plan.szenen.length, prev = plan.szenen[nr - 2], { who, things } = inScene(plan, z);
    const bubbles = z.blasen.map((b, i) => `${i + 1}) spoken by ${b.sprecher}, tail pointing to ${b.sprecher}'s mouth: "${b.text}"`).join('\n');
    return `Picture ${nr} of ${n} of an illustrated story (Instagram carousel), portrait format. Style: ${STYLES[style].en}. Exactly the same drawing style, line weight and colour palette as the reference images.
Input images: ${refInfo.join('; ')}.
Every character must look EXACTLY like on the reference sheet (same face, age, hair, build, clothes and colours) unless the scene below says otherwise.
Story so far: ${plan.kern || ''}
${prev ? `Previous picture: ${prev.inhalt}` : 'This is the opening picture.'}
This picture (${z.zeit || 'present'}, ${z.ort || ''}): ${z.inhalt}
Characters visible – exactly these, nobody else in the foreground:
${who.map(f => `- ${f.name}: ${f.look_en || f.aussehen}`).join('\n') || '- none'}
${things.length ? 'Important props (must look exactly like this):\n' + things.map(r => `- ${r.name}: ${r.look_en}`).join('\n') : ''}
Scene: ${z.bild_en}
${z.blasen.length ? `Speech bubbles: classic white comic speech bubbles with a thin black outline, large, clean, hand-lettered comic font in black, very legible. Exactly ${z.blasen.length} bubble(s), German text copied EXACTLY letter by letter (keep ä ö ü ß, punctuation and capitalisation):\n${bubbles}` : 'No speech bubbles in this picture.'}
${z.schild ? `Small cream-coloured caption box with black outline in the top-left corner with the text: "${z.schild}"` : ''}
Period-accurate setting: clothing, cars, technology and architecture must fit the time shown. Make it visually striking: strong silhouettes, dramatic light and a bold focal point.
Composition: keep all faces, speech bubbles and caption boxes inside the central area – the top 9 % and bottom 9 % of the image show only background, because the picture will be cropped to 4:5.
No other text anywhere, no names, no page numbers, no watermark, no signature, no company logos or brand marks (signs, products and screens unreadable or seen from the back).` +
      (hint ? `\nExtra instruction: ${hint}` : '') + (retry?.length ? `\nA PREVIOUS ATTEMPT WAS REJECTED: ${retry.join(' ')} Fix exactly these points this time.` : '');
  }

  // OpenAI verlangt bei neuen Bildern ein Modell: das neueste verfügbare gpt-image-Modell nehmen (ohne „mini“)
  let imgModel = null, imgModelAt = 0;
  async function defaultImageModel(cfg, base) {
    if (imgModel && Date.now() - imgModelAt < 864e5) return imgModel;
    let ids = [];
    try { const r = await fetch(base + '/v1/models', { headers: { authorization: 'Bearer ' + cfg.openaiKey }, signal: AbortSignal.timeout(20000) }); const d = await r.json().catch(() => ({})); ids = (d.data || []).map(m => m.id); } catch {}
    const ver = id => (id.match(/gpt-image-(\d+(?:\.\d+)?)/) || [])[1];
    const cand = ids.filter(id => /^gpt-image-\d/.test(id) && !/mini|nano/.test(id) && !/\d{4}-\d{2}-\d{2}$/.test(id)).sort((a, b) => Number(ver(b)) - Number(ver(a)));
    imgModel = cand[0] || 'gpt-image-1'; imgModelAt = Date.now();
    console.log('Bild-Modell für Geschichten: ' + imgModel);
    return imgModel;
  }
  async function openaiImage(cfg, prompt, refs, quality) {
    if (!cfg.openaiKey) throw new AiError(400, 'Für die Bilder fehlt noch der Schlüssel für die Bild-KI (OpenAI). Ein Admin kann ihn unter „KI“ eintragen.');
    const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com').replace(/\/$/, '');
    const body = { prompt, size: SIZE, quality, output_format: 'jpeg', n: 1, model: cfg.imageModel || await defaultImageModel(cfg, base) };
    const edit = refs.length > 0;
    if (edit) { body.images = refs.map(buf => ({ image_url: 'data:image/jpeg;base64,' + buf.toString('base64') })); body.input_fidelity = 'high'; }
    const send = () => fetch(base + (edit ? '/v1/images/edits' : '/v1/images/generations'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.openaiKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(300000) });
    let r, data;
    try {
      r = await send(); data = await r.json().catch(() => ({}));
      if (!r.ok && /input_fidelity/i.test(data?.error?.message || '')) { delete body.input_fidelity; r = await send(); data = await r.json().catch(() => ({})); }
      if (!r.ok && !cfg.imageModel && body.model !== 'gpt-image-1' && /model/i.test((data?.error?.code || '') + ' ' + (data?.error?.message || ''))) {
        console.warn(`Bild-Modell ${body.model} nicht nutzbar, nehme gpt-image-1: ${data?.error?.message || r.status}`);
        imgModel = body.model = 'gpt-image-1'; r = await send(); data = await r.json().catch(() => ({}));
      }
    } catch { throw new AiError(504, 'Die Bild-KI hat nicht rechtzeitig geantwortet.'); }
    if (!r.ok) {
      const msg = data?.error?.message || '', code = data?.error?.code || '';
      const orig = msg ? ` (OpenAI: ${msg})` : ` (Fehlercode ${r.status})`;
      if (r.status === 401) throw new AiError(502, 'Der Schlüssel für die Bild-KI ist ungültig. Bitte unter „KI“ prüfen.' + orig);
      if (code === 'insufficient_quota' || /quota|billing|credit/i.test(msg)) throw new AiError(402, 'Das Guthaben bei OpenAI reicht nicht. Bitte unter platform.openai.com → Billing aufladen.' + orig);
      if (code === 'moderation_blocked' || /safety|moderation/i.test(msg)) throw new AiError(422, 'Die Bild-KI hat diese Szene aus Sicherheitsgründen abgelehnt. Bitte die Szene etwas umschreiben.' + orig);
      if (/verif/i.test(msg)) throw new AiError(502, 'OpenAI verlangt eine Verifizierung deiner Organisation (platform.openai.com → Settings → Organization).' + orig);
      if (r.status === 429) throw new AiError(503, 'Die Bild-KI ist gerade ausgelastet.' + orig);
      throw new AiError(502, 'Die Bild-KI hat einen Fehler gemeldet.' + orig);
    }
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new AiError(502, 'Die Bild-KI hat kein Bild geliefert.');
    return Buffer.from(b64, 'base64');
  }

  const CHECK = {
    name: 'pruefung', description: 'Ergebnis der Prüfung speichern.',
    input_schema: { type: 'object', required: ['passt', 'fehler', 'fixes'], properties: {
      passt: { type: 'boolean', description: 'true, wenn alle Punkte erfüllt sind' },
      fehler: { type: 'array', items: { type: 'string' }, description: 'Jeder Fehler als kurzer deutscher Satz. Leer, wenn alles passt.' },
      fixes: { type: 'array', items: { type: 'string' }, description: 'Dieselben Punkte als kurze englische Anweisung an die Bild-KI' } } },
  };
  const imgBlock = buf => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } });
  async function askCheck(cfg, content) {
    const messages = [{ role: 'user', content }];
    for (let attempt = 0; attempt < 2; attempt++) {
      const data = await ai.request(cfg, { max_tokens: 3000, tools: [CHECK], tool_choice: { type: 'auto' }, messages }, 150000, 'Die Prüfung hat zu lange gedauert.');
      const use = (data.content || []).find(c => c.type === 'tool_use' && c.name === CHECK.name);
      if (use && typeof use.input?.passt === 'boolean') return { ok: use.input.passt && !(use.input.fehler || []).length, fehler: use.input.fehler || [], fixes: use.input.fixes || [] };
      messages.push({ role: 'assistant', content: data.content && data.content.length ? data.content : [{ type: 'text', text: '…' }] });
      messages.push({ role: 'user', content: 'Bitte speichere das Ergebnis jetzt mit dem Werkzeug „pruefung“.' });
    }
    return null;
  }
  async function check(cfg, plan, nr, img, sheet, prevImg) {
    if (nr === 0) return askCheck(cfg, [{ type: 'text', text: 'Figurenblatt:' }, imgBlock(img), { type: 'text', text:
      `Prüfe das Figurenblatt. Soll: jede dieser Figuren genau einmal, gut erkennbar, passend zur Beschreibung (Alter, Haare, Kleidung, Farben). Jüngere Versionen einer Figur haben erkennbar dasselbe Gesicht. Kein Text im Bild.\n${cast(plan)}\n${props(plan) ? 'Requisiten:\n' + props(plan) : ''}\nKleine Stilabweichungen sind egal. Speichere mit „pruefung“.` }]);
    const z = plan.szenen[nr - 1], prev = plan.szenen[nr - 2], { who, things } = inScene(plan, z);
    const content = [{ type: 'text', text: 'Bild A – Figurenblatt (Vorlage):' }, imgBlock(sheet)];
    if (prevImg) content.push({ type: 'text', text: `Bild V – das vorherige Bild der Geschichte (Bild ${nr - 1}):` }, imgBlock(prevImg));
    content.push({ type: 'text', text: `Bild B – das neue Bild ${nr}, zu prüfen:` }, imgBlock(img), { type: 'text', text:
`Prüfe Bild B aus einer Bildgeschichte streng. Geschichte: ${plan.kern || ''}
${prev ? `Vorheriges Bild: ${prev.inhalt} (${prev.zeit || ''}, ${prev.ort || ''})` : 'Es ist das erste Bild.'}
Dieses Bild soll zeigen: ${z.inhalt} (${z.zeit || ''}, ${z.ort || ''})
1. Sprechblasen: genau ${z.blasen.length}, mit GENAU diesen Texten (jeder Buchstabe, Umlaute, Satzzeichen; Zeilenumbrüche egal):
${z.blasen.map(b => `- ${b.sprecher}: „${b.text}“`).join('\n') || '- keine'}
${z.schild ? `Dazu ein Schild mit „${z.schild}“.` : 'Kein Schild.'} Sonst kein Text im Bild.
2. Jede Blase zeigt zum richtigen Sprecher, und der Sprecher ist im Bild.
3. Im Bild sind genau diese Figuren (Statisten im Hintergrund sind ok): ${who.map(f => f.name).join(', ') || 'keine'}. Sie sehen aus wie auf dem Figurenblatt (Gesicht, Alter, Haare, Kleidung, Farben).
${things.length ? '4. Der Gegenstand sieht so aus: ' + things.map(r => `${r.name}: ${r.look_en}`).join('; ') : '4. –'}
5. Das Bild zeigt klar, was passieren soll, und passt logisch an das vorherige Bild${prevImg ? ' (gleicher Ort und Kleidung, wenn Zeit und Ort gleich sind; gleicher Zeichenstil)' : ''}.
6. Keine Blase und kein Gesicht ist abgeschnitten oder liegt im obersten bzw. untersten Zehntel des Bildes.
Unwichtig: Hintergrunddetails, Licht. Speichere mit „pruefung“.` });
    return askCheck(cfg, content);
  }

  // Gesamtprüfung: Claude sieht alle Bilder in Reihenfolge und sucht Brüche
  const REVIEW_TOOL = {
    name: 'gesamtpruefung', description: 'Ergebnis der Gesamtprüfung speichern.',
    input_schema: { type: 'object', required: ['passt', 'probleme'], properties: {
      passt: { type: 'boolean' },
      probleme: { type: 'array', items: { type: 'object', required: ['bild', 'problem', 'fix_en'], properties: {
        bild: { type: 'integer', description: 'Nummer des Bildes, das neu gezeichnet werden soll' },
        problem: { type: 'string', description: 'Kurzer deutscher Satz' },
        fix_en: { type: 'string', description: 'Genaue englische Anweisung an die Bild-KI für das neue Bild' } } } } } },
  };
  async function reviewStory(cfg, storyId) {
    const plan = JSON.parse(getStory(storyId).plan_json);
    const rows = db.prepare('SELECT nr, file FROM story_panels WHERE story_id = ? AND nr > 0 ORDER BY nr').all(storyId);
    const content = [];
    for (const r of rows) { const b = readImg(r); if (!b) return null; const z = plan.szenen[r.nr - 1]; content.push({ type: 'text', text: `Bild ${r.nr} – soll zeigen: ${z.inhalt} (${z.zeit || ''}, ${z.ort || ''})` }, imgBlock(b)); }
    const sheet = readImg(db.prepare('SELECT file FROM story_panels WHERE story_id = ? AND nr = 0').get(storyId));
    if (sheet) content.unshift({ type: 'text', text: 'Figurenblatt (Vorlage):' }, imgBlock(sheet));
    content.push({ type: 'text', text: `Das ist eine komplette Bildgeschichte für ein Instagram-Karussell, in der richtigen Reihenfolge. Geschichte: ${plan.kern || ''} Wendung: ${plan.wendung || ''}
Prüfe sie als Ganzes, so wie ein Leser sie durchwischt:
- Versteht man die Geschichte nur aus den Bildern und Sprechblasen? Ergibt die Reihenfolge Sinn?
- Sehen dieselben Figuren auf allen Bildern gleich aus (Gesicht, Haare, Kleidung)? Jüngere Versionen erkennbar dieselbe Person?
- Sieht der zentrale Gegenstand überall gleich aus? Sind gleiche Orte gleich gezeichnet?
- Passt der Zeichenstil auf allen Bildern zusammen?
- Steht in den Sprechblasen genau der geplante Text, an der richtigen Figur?
Nenne NUR echte Brüche, die einem Leser auffallen würden, höchstens 4, jeweils mit dem Bild, das neu gezeichnet werden soll. Speichere mit „gesamtpruefung“.` });
    const messages = [{ role: 'user', content }];
    for (let attempt = 0; attempt < 2; attempt++) {
      const data = await ai.request(cfg, { max_tokens: 4000, tools: [REVIEW_TOOL], tool_choice: { type: 'auto' }, messages }, 240000, 'Die Gesamtprüfung hat zu lange gedauert.');
      const use = (data.content || []).find(c => c.type === 'tool_use' && c.name === REVIEW_TOOL.name);
      if (use && typeof use.input?.passt === 'boolean') {
        const probleme = (use.input.probleme || []).filter(p => Number(p.bild) >= 1 && Number(p.bild) <= rows.length).slice(0, 4).map(p => ({ bild: Number(p.bild), problem: String(p.problem || ''), fix_en: String(p.fix_en || '') }));
        return { passt: use.input.passt && !probleme.length, probleme };
      }
      messages.push({ role: 'assistant', content: data.content && data.content.length ? data.content : [{ type: 'text', text: '…' }] });
      messages.push({ role: 'user', content: 'Bitte speichere das Ergebnis jetzt mit dem Werkzeug „gesamtpruefung“.' });
    }
    return null;
  }

  const readImg = row => (row && row.file && fs.existsSync(path.join(DIR, row.file)) ? fs.readFileSync(path.join(DIR, row.file)) : null);
  const panelImg = (storyId, nr) => readImg(db.prepare(`SELECT file FROM story_panels WHERE story_id = ? AND nr = ? AND state IN ('fertig','warnung')`).get(storyId, nr));
  async function makePanel(storyId, nr, extraHint) {
    const st = getStory(storyId), plan = JSON.parse(st.plan_json), cfg = aiConfig();
    const row = db.prepare('SELECT * FROM story_panels WHERE story_id = ? AND nr = ?').get(storyId, nr);
    if (!row) return;
    db.prepare(`UPDATE story_panels SET state = 'laeuft', note = '' WHERE id = ?`).run(row.id);
    try {
      const refs = [], refInfo = [];
      const sheet = nr ? readImg(db.prepare('SELECT file FROM story_panels WHERE story_id = ? AND nr = 0').get(storyId)) : null;
      let prevImg = null;
      if (nr) {
        if (!sheet) throw new AiError(409, 'Zuerst muss das Figurenblatt fertig sein.');
        refs.push(sheet); refInfo.push(`image ${refs.length} = character reference sheet`);
        const z = plan.szenen[nr - 1], same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
        // vorheriges Bild derselben Zeitebene: gleicher Stil, gleiche Kleidung, gleicher Raum
        const prev = plan.szenen[nr - 2];
        if (prev && same(prev.zeit, z.zeit)) { prevImg = panelImg(storyId, nr - 1); if (prevImg) { refs.push(prevImg); refInfo.push(`image ${refs.length} = the previous picture (${nr - 1}), same time – keep clothes, room and style consistent`); } }
        // weiteres Bild vom selben Ort und derselben Zeit
        const cands = plan.szenen.map((q, i) => ({ q, n: i + 1 })).filter(x => x.n !== nr && x.n !== nr - 1 && z.ort && same(x.q.ort, z.ort) && same(x.q.zeit, z.zeit)).sort((a, b) => Math.abs(a.n - nr) - Math.abs(b.n - nr));
        for (const x of cands) { const im = panelImg(storyId, x.n); if (im) { refs.push(im); refInfo.push(`image ${refs.length} = picture ${x.n} at the same place – keep room and furniture`); break; } }
        // kein direkter Vorgänger aus derselben Zeit (z. B. nach einer Rückblende): letztes Bild derselben Zeitebene, für Kleidung und Figuren
        if (!prevImg) { for (let k = nr - 2; k >= 1; k--) { if (!same(plan.szenen[k - 1].zeit, z.zeit) || refs.length >= 3) continue; if (refInfo.some(t => t.includes(`picture ${k} `))) break; const im = panelImg(storyId, k); if (im) { refs.push(im); refInfo.push(`image ${refs.length} = picture ${k}, same time period – keep clothes and faces consistent`); break; } } }
        // sonst Stil-Anker: Bild 1
        if (refs.length === 1 && nr > 1) { const im = panelImg(storyId, 1); if (im) { refs.push(im); refInfo.push(`image ${refs.length} = picture 1 of the story – use only for drawing style and colour palette, NOT for time, place or clothes`); } }
      }
      const hint = [row.hint, extraHint].filter(Boolean).join(' ');
      let retry = [], last = null, fehler = [];
      for (let i = 0; i < IMG_TRIES; i++) {
        const prompt = nr ? scenePrompt(plan, st.style, nr, hint, retry, refInfo) : sheetPrompt(plan, st.style, retry);
        const buf = await openaiImage(cfg, prompt, refs, st.quality === 'high' ? 'high' : 'medium');
        last = buf;
        if (!cfg.key) { fehler = []; break; }
        let res = null; try { res = await check(cfg, plan, nr, buf, sheet, prevImg); } catch (e) { console.warn('Bildprüfung fehlgeschlagen:', e.message); }
        if (!res || res.ok) { fehler = []; break; }
        fehler = res.fehler; retry = res.fixes.length ? res.fixes : res.fehler;
        console.log(`Geschichte ${storyId} Bild ${nr} Versuch ${i + 1} abgelehnt: ${fehler.join(' | ')}`);
      }
      const file = `s${storyId}-${nr}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(DIR, file), last);
      if (row.file) fs.rm(path.join(DIR, row.file), () => {});
      db.prepare(`UPDATE story_panels SET state = ?, file = ?, note = ?, version = version + 1 WHERE id = ?`)
        .run(fehler.length ? 'warnung' : 'fertig', file, fehler.length ? 'Nach ' + IMG_TRIES + ' Versuchen noch nicht ganz richtig: ' + fehler.slice(0, 3).join('; ') : '', row.id);
      if (nr === 0) db.prepare(`UPDATE stories SET review = '' WHERE id = ?`).run(storyId);
    } catch (e) {
      console.warn(`Geschichte ${storyId} Bild ${nr}:`, e.message);
      db.prepare(`UPDATE story_panels SET state = 'fehler', note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 600), row.id);
      if (e.status === 402 || (e.status === 502 && /Schlüssel/.test(e.message))) throw e; // ganzen Lauf stoppen
    }
    touch(storyId);
  }

  // Hintergrund-Lauf: Bilder der Reihe nach (jedes Bild sieht das vorherige), danach Gesamtprüfung
  const running = new Set();
  async function run(storyId) {
    if (running.has(storyId)) return;
    running.add(storyId);
    const cfg = aiConfig();
    try {
      const next = () => db.prepare(`SELECT nr FROM story_panels WHERE story_id = ? AND state = 'warten' ORDER BY nr`).all(storyId).map(r => r.nr);
      if (next().includes(0)) await makePanel(storyId, 0);
      const sheetOk = () => ['fertig', 'warnung'].includes(db.prepare('SELECT state FROM story_panels WHERE story_id = ? AND nr = 0').get(storyId)?.state);
      if (!sheetOk()) { db.prepare(`UPDATE story_panels SET state = 'offen', note = 'Wartet auf das Figurenblatt.' WHERE story_id = ? AND state = 'warten'`).run(storyId); return; }
      let drew = false;
      for (;;) { const q = next(); if (!q.length) break; await makePanel(storyId, q[0]); drew = true; }
      const allDone = () => db.prepare(`SELECT COUNT(*) AS n FROM story_panels WHERE story_id = ? AND nr > 0 AND state NOT IN ('fertig','warnung')`).get(storyId).n === 0;
      if (drew && cfg.key && allDone()) {
        db.prepare(`UPDATE stories SET review = ? WHERE id = ?`).run(JSON.stringify({ laeuft: true }), storyId);
        let rv = null; try { rv = await reviewStory(cfg, storyId); } catch (e) { console.warn('Gesamtprüfung:', e.message); }
        if (rv && rv.probleme.length) {
          console.log(`Gesamtprüfung Geschichte ${storyId}: ${rv.probleme.map(p => p.bild + ': ' + p.problem).join(' | ')}`);
          for (const p of rv.probleme.sort((a, b) => a.bild - b.bild)) {
            if (!db.prepare('SELECT 1 FROM story_panels WHERE story_id = ? AND nr = ?').get(storyId, p.bild)) continue;
            db.prepare(`UPDATE story_panels SET state = 'warten' WHERE story_id = ? AND nr = ?`).run(storyId, p.bild);
            await makePanel(storyId, p.bild, p.fix_en);
          }
          let rv2 = null; try { rv2 = await reviewStory(cfg, storyId); } catch (e) { console.warn('Gesamtprüfung:', e.message); }
          rv = rv2 ? { ...rv2, korrigiert: rv.probleme.map(p => p.bild) } : { passt: false, probleme: [], korrigiert: rv.probleme.map(p => p.bild) };
        }
        db.prepare(`UPDATE stories SET review = ? WHERE id = ?`).run(rv ? JSON.stringify({ ...rv, at: new Date().toISOString() }) : '', storyId);
      }
    } catch (e) {
      db.prepare(`UPDATE story_panels SET state = 'offen', note = ? WHERE story_id = ? AND state = 'warten'`).run('Gestoppt: ' + String(e.message).slice(0, 300), storyId);
    } finally { running.delete(storyId); }
  }
  // beim Start liegengebliebene Läufe fortsetzen
  setTimeout(() => db.prepare(`SELECT DISTINCT story_id FROM story_panels WHERE state = 'warten'`).all().forEach(r => run(r.story_id)), 5000).unref();

  // Schreiben läuft ebenfalls im Hintergrund (Entwurf + Lektorat dauern einige Minuten)
  const writingNow = new Set();
  async function writeJob(id, args, thenRender) {
    writingNow.add(id);
    db.prepare(`UPDATE stories SET phase = 'schreibt', phase_note = '' WHERE id = ?`).run(id);
    try {
      const plan = await write(aiConfig(), args);
      db.prepare(`UPDATE stories SET title = ?, plan_json = ?, phase = '', phase_note = '', review = '', updated_at = datetime('now') WHERE id = ?`).run(plan.titel, JSON.stringify(plan), id);
      syncPanels(id, plan);
      if (thenRender) { db.prepare(`UPDATE story_panels SET state = 'warten', note = '' WHERE story_id = ?`).run(id); run(id); }
      return plan;
    } catch (e) {
      console.warn(`Geschichte ${id} schreiben:`, e.message);
      db.prepare(`UPDATE stories SET phase = 'fehler', phase_note = ? WHERE id = ?`).run(String(e.message || 'Fehler').slice(0, 600), id);
      throw e;
    } finally { writingNow.delete(id); }
  }
  // nach Neustart: abgebrochenes Schreiben als Fehler markieren
  db.prepare(`UPDATE stories SET phase = 'fehler', phase_note = 'Unterbrochen (Server-Neustart). Bitte noch einmal versuchen.' WHERE phase = 'schreibt'`).run();

  // ---------- Routen ----------
  const opts = b => ({
    stil: STYLES[b.stil] ? b.stil : 'gold',
    anzahl: Math.min(Math.max(Math.round(Number(b.anzahl) || 10), 4), 15),
    qualitaet: b.qualitaet === 'high' ? 'high' : 'medium',
  });
  const busyWriting = () => { if (writingNow.size >= 3) throw new HttpError(429, 'Es werden gerade schon mehrere Geschichten geschrieben. Bitte kurz warten.'); };

  route('GET', '/api/stories', (req, res, u) => {
    needUser(u);
    return db.prepare(`SELECT s.id, s.title, s.style, s.updated_at, s.auto, s.phase,
        (SELECT COUNT(*) FROM story_panels p WHERE p.story_id = s.id AND p.nr > 0) AS total,
        (SELECT COUNT(*) FROM story_panels p WHERE p.story_id = s.id AND p.nr > 0 AND p.state IN ('fertig','warnung')) AS done,
        (SELECT p.id FROM story_panels p WHERE p.story_id = s.id AND p.nr > 0 AND p.file IS NOT NULL ORDER BY p.nr LIMIT 1) AS thumb,
        (SELECT p.version FROM story_panels p WHERE p.story_id = s.id AND p.nr > 0 AND p.file IS NOT NULL ORDER BY p.nr LIMIT 1) AS thumb_v
      FROM stories s ORDER BY s.updated_at DESC`).all().map(r => ({ ...r, running: running.has(r.id) }));
  });
  route('GET', '/api/stories/styles', (req, res, u) => { needUser(u); return Object.entries(STYLES).map(([id, v]) => ({ id, name: v.name })); });
  route('POST', '/api/stories', async (req, res, u) => {
    needUser(u); busyWriting();
    const b = await readJson(req), o = opts(b), idee = str(b.idee, 3000);
    if (!aiConfig().key) throw new HttpError(400, 'Es ist noch kein KI-Schlüssel (Anthropic) hinterlegt. Ein Admin kann ihn unter „KI“ eintragen.');
    const id = Number(db.prepare(`INSERT INTO stories (title, idea, style, quality, anzahl, created_by, phase) VALUES ('Neue Geschichte', ?, ?, ?, ?, ?, 'schreibt')`)
      .run(idee, o.stil, o.qualitaet, o.anzahl, u.id).lastInsertRowid);
    writeJob(id, { idee, anzahl: o.anzahl, stil: o.stil }, !!b.zeichnen).catch(() => {});
    return out(getStory(id));
  });
  route('POST', '/api/stories/:id/retry', (req, res, u, p) => {
    needUser(u); busyWriting();
    const st = getStory(Number(p.id));
    if (writingNow.has(st.id)) throw new HttpError(409, 'Die Geschichte wird gerade schon geschrieben.');
    writeJob(st.id, { idee: st.idea === 'Automatisch erstellt' ? '' : st.idea, anzahl: st.anzahl, stil: st.style, themen: st.auto ? autoCfg().themen : '' }, !!st.auto).catch(() => {});
    return out(getStory(st.id));
  });
  route('GET', '/api/stories/:id', (req, res, u, p) => { needUser(u); return out(getStory(Number(p.id))); });
  route('PUT', '/api/stories/:id', async (req, res, u, p) => {
    needUser(u);
    const st = getStory(Number(p.id)), b = await readJson(req);
    if ((running.has(st.id) || writingNow.has(st.id)) && b.plan) throw new HttpError(409, 'Während Bilder entstehen, kann die Geschichte nicht geändert werden.');
    const plan = b.plan && typeof b.plan === 'object' ? clean(b.plan) : JSON.parse(st.plan_json);
    const style = STYLES[b.stil] ? b.stil : st.style, quality = ['medium', 'high'].includes(b.qualitaet) ? b.qualitaet : st.quality;
    db.prepare(`UPDATE stories SET title = ?, style = ?, quality = ?, plan_json = ?, phase = '', phase_note = '', updated_at = datetime('now') WHERE id = ?`).run(plan.titel, style, quality, JSON.stringify(plan), st.id);
    syncPanels(st.id, plan);
    return out(getStory(st.id));
  });
  route('POST', '/api/stories/:id/rewrite', async (req, res, u, p) => {
    needUser(u); busyWriting();
    const st = getStory(Number(p.id)), b = await readJson(req);
    if (running.has(st.id) || writingNow.has(st.id)) throw new HttpError(409, 'Bitte warten, bis die Bilder fertig sind.');
    const old = JSON.parse(st.plan_json);
    if (!old.szenen) throw new HttpError(400, 'Es gibt noch keine Geschichte zum Überarbeiten.');
    const anzahl = Math.min(Math.max(Math.round(Number(b.anzahl) || old.szenen.length), 4), 15);
    writeJob(st.id, { vorher: old, wunsch: str(b.wunsch, 2000), anzahl, stil: st.style }, false).catch(() => {});
    return out(getStory(st.id));
  });
  route('POST', '/api/stories/:id/render', async (req, res, u, p) => {
    needUser(u);
    const st = getStory(Number(p.id)), b = await readJson(req);
    const cfg = aiConfig();
    if (st.phase === 'schreibt') throw new HttpError(409, 'Die Geschichte wird noch geschrieben.');
    if (!cfg.openaiKey) throw new HttpError(400, 'Für die Bilder fehlt noch der Schlüssel für die Bild-KI (OpenAI). Ein Admin kann ihn unter „KI“ eintragen.');
    const all = panels(st.id);
    let nrs = Array.isArray(b.nrs) ? b.nrs.map(Number).filter(n => all.some(x => x.nr === n)) : all.filter(x => !x.has_image || x.state === 'fehler').map(x => x.nr);
    const sheet = all.find(x => x.nr === 0);
    if (nrs.length && !nrs.includes(0) && !(sheet && sheet.has_image)) nrs.unshift(0);
    const hint = typeof b.hinweis === 'string' ? b.hinweis.trim().slice(0, 600) : null;
    const upd = db.prepare(`UPDATE story_panels SET state = 'warten', note = ''${hint !== null ? ', hint = ?' : ''} WHERE story_id = ? AND nr = ? AND state <> 'laeuft'`);
    nrs.forEach(n => (hint !== null ? upd.run(hint, st.id, n) : upd.run(st.id, n)));
    touch(st.id);
    run(st.id);
    return out(getStory(st.id));
  });
  route('POST', '/api/stories/:id/stop', (req, res, u, p) => {
    needUser(u);
    const st = getStory(Number(p.id));
    db.prepare(`UPDATE story_panels SET state = 'offen', note = 'Angehalten.' WHERE story_id = ? AND state = 'warten'`).run(st.id);
    return out(getStory(st.id));
  });
  route('DELETE', '/api/stories/:id', (req, res, u, p) => {
    needUser(u);
    const st = getStory(Number(p.id));
    db.prepare('SELECT file FROM story_panels WHERE story_id = ?').all(st.id).forEach(r => r.file && fs.rm(path.join(DIR, r.file), () => {}));
    db.prepare('DELETE FROM stories WHERE id = ?').run(st.id);
    return { ok: true };
  });
  route('GET', '/api/story-images/:id', (req, res, u, p) => {
    needUser(u);
    const row = db.prepare('SELECT file FROM story_panels WHERE id = ?').get(Number(p.id));
    const f = row && row.file && path.join(DIR, path.basename(row.file));
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Bild nicht gefunden');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(f).pipe(res);
  });

  // ---------- Automatik: jeden Tag neue Geschichten ----------
  const TZ = 'Europe/Berlin';
  const AUTO_DEF = { an: true, proTag: 2, zeiten: ['07:00', '15:00'], stil: 'gold', anzahl: 10, qualitaet: 'medium', themen: '', maxBilder: 40 };
  // einmalig: gespeicherte Automatik auf den neuen Business-Stil umstellen
  if (getSetting('story_business_v1', '') !== '1') {
    try { const c = JSON.parse(getSetting('story_auto', '{}')); if (c.stil) { c.stil = 'gold'; setSetting('story_auto', JSON.stringify(c)); } } catch {}
    setSetting('story_business_v1', '1');
  }
  const autoCfg = () => { let c = {}; try { c = JSON.parse(getSetting('story_auto', '{}')); } catch {} return { ...AUTO_DEF, ...c }; };
  const autoState = () => { try { return JSON.parse(getSetting('story_auto_state', '{}')); } catch { return {}; } };
  const saveState = st => setSetting('story_auto_state', JSON.stringify(st));
  const berlin = (d = new Date()) => { const f = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d); return { day: f.slice(0, 10), hm: f.slice(11, 16) }; };
  const imagesToday = () => { const st = autoState(); return st.day === berlin().day ? st.bilder || 0 : 0; };
  let autoBusy = false;
  async function autoCreate(slotKey, wait) {
    const c = autoCfg(), cfgAi = aiConfig();
    if (!cfgAi.key || !cfgAi.openaiKey) throw new Error('KI-Schlüssel fehlen (Anthropic und OpenAI unter „KI“).');
    if (imagesToday() + c.anzahl + 1 > c.maxBilder) throw new Error(`Tageslimit von ${c.maxBilder} Bildern erreicht.`);
    const id = Number(db.prepare(`INSERT INTO stories (title, idea, style, quality, anzahl, auto, phase) VALUES ('Neue Geschichte', 'Automatisch erstellt', ?, ?, ?, 1, 'schreibt')`)
      .run(c.stil, c.qualitaet, c.anzahl).lastInsertRowid);
    const st = autoState(), today = berlin().day;
    if (st.day !== today) { st.day = today; st.bilder = 0; }
    st.bilder = (st.bilder || 0) + c.anzahl + 1;
    if (slotKey) st.done = [...(st.done || []).filter(k => k.slice(0, 10) >= today), slotKey];
    st.letzte = { id, titel: 'Neue Geschichte', at: new Date().toISOString() }; st.fehler = '';
    saveState(st);
    const job = writeJob(id, { idee: '', anzahl: c.anzahl, stil: c.stil, themen: c.themen }, true).then(plan => {
      const s2 = autoState(); if (s2.letzte?.id === id) { s2.letzte.titel = plan.titel; saveState(s2); }
      console.log(`Automatisch neue Geschichte: ${plan.titel} (#${id})`);
    });
    if (wait) await job; else job.catch(() => {});
    return id;
  }
  async function autoTick() {
    if (autoBusy) return;
    const c = autoCfg(); if (!c.an) return;
    const now = berlin(), st = autoState();
    const slots = c.zeiten.slice(0, c.proTag);
    for (let i = 0; i < slots.length; i++) {
      const key = `${now.day}#${i}`;
      if (now.hm < slots[i] || (st.done || []).includes(key)) continue;
      // nicht nachholen, wenn der Zeitpunkt schon über 3 Stunden vorbei ist (z. B. nach Server-Ausfall)
      const [h, m] = slots[i].split(':').map(Number), [nh, nm] = now.hm.split(':').map(Number);
      if ((nh * 60 + nm) - (h * 60 + m) > 180) { st.done = [...(st.done || []), key]; saveState(st); continue; }
      const tries = (st.versuche?.[key] || 0);
      if (tries >= 3) continue;
      autoBusy = true;
      try { await autoCreate(key, true); }
      catch (e) {
        const s2 = autoState(); s2.versuche = { ...(s2.versuche || {}), [key]: tries + 1 }; s2.fehler = `${new Date().toLocaleString('de-DE', { timeZone: TZ })}: ${e.message}`;
        if (tries + 1 >= 3) s2.done = [...(s2.done || []), key];
        saveState(s2); console.warn('Automatische Geschichte fehlgeschlagen:', e.message);
      } finally { autoBusy = false; }
      return; // höchstens eine pro Durchlauf
    }
  }
  setTimeout(() => autoTick().catch(() => {}), 20000).unref();
  setInterval(() => autoTick().catch(() => {}), 5 * 60000).unref();

  route('GET', '/api/stories/auto', (req, res, u) => {
    needUser(u);
    const c = autoCfg(), st = autoState(), now = berlin();
    const slots = c.zeiten.slice(0, c.proTag);
    const next = slots.find((t, i) => t > now.hm && !(st.done || []).includes(`${now.day}#${i}`));
    return { ...c, letzte: st.letzte || null, fehler: st.fehler || '', bilderHeute: imagesToday(), naechste: next ? `heute ${next} Uhr` : slots.length ? `morgen ${slots[0]} Uhr` : '' };
  });
  route('PUT', '/api/stories/auto', async (req, res, u) => {
    needUser(u);
    const b = await readJson(req), c = autoCfg();
    const times = Array.isArray(b.zeiten) ? b.zeiten.map(String).filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).sort() : c.zeiten;
    const next = {
      an: typeof b.an === 'boolean' ? b.an : c.an,
      proTag: Math.min(Math.max(Math.round(Number(b.proTag) || c.proTag), 1), 4),
      zeiten: times.length ? times.slice(0, 4) : c.zeiten,
      stil: STYLES[b.stil] ? b.stil : c.stil,
      anzahl: Math.min(Math.max(Math.round(Number(b.anzahl) || c.anzahl), 4), 15),
      qualitaet: ['medium', 'high'].includes(b.qualitaet) ? b.qualitaet : c.qualitaet,
      themen: typeof b.themen === 'string' ? b.themen.trim().slice(0, 1000) : c.themen,
      maxBilder: Math.min(Math.max(Math.round(Number(b.maxBilder) || c.maxBilder), 5), 200),
    };
    while (next.zeiten.length < next.proTag) next.zeiten.push(['07:00', '15:00', '11:00', '19:00'].find(t => !next.zeiten.includes(t)));
    next.zeiten.sort();
    setSetting('story_auto', JSON.stringify(next));
    return next;
  });
  route('POST', '/api/stories/auto/now', async (req, res, u) => {
    needUser(u);
    if (autoBusy) throw new HttpError(429, 'Es wird gerade schon eine Geschichte geschrieben.');
    autoBusy = true;
    try { return { id: await autoCreate(null, false) }; } catch (e) { throw new HttpError(e.status || 400, e.message); } finally { autoBusy = false; }
  });

  return { STYLES, scenePrompt, sheetPrompt, clean };
}

module.exports = { register, STYLES };
