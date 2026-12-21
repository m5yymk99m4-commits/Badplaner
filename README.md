# Badplaner VR – Grundgerüst (Schritt 1)

Interne Web-App für die Badberatung beim Endkunden: Login nur für das eigene Team,
Kundenprojekte mit mehreren Planungsvarianten und der 3D/VR-Planer, der seine Daten
auf dem Server speichert.

## Was drin ist

| Datei | Zweck |
|---|---|
| `server.js` | Server: Login, Team, Kundenprojekte, Varianten, Datenbank (SQLite) |
| `public/index.html` | App: Anmeldung, Projektliste, Projektseite, Team, Konto |
| `public/planner.html` | Planer: Zeichnen, Maße, Einrichten, Material, Angebot, 3D/VR |
| `Dockerfile` | Zum Betrieb auf einem Server mit Docker |

Keine zusätzlichen Pakete nötig – nur **Node.js 22.13 oder neuer**.

## Einstellungen (Umgebungsvariablen)

| Variable | Bedeutung |
|---|---|
| `ADMIN_EMAIL` | E-Mail des ersten Admin-Kontos (nur beim allerersten Start) |
| `ADMIN_PASSWORD` | Passwort dafür, mindestens 10 Zeichen |
| `ADMIN_NAME` | Anzeigename, optional |
| `PORT` | Port, Standard 8080 |
| `DATA_DIR` | Ordner für die Datenbank, Standard `./data` |
| `COOKIE_SECURE` | Auf `1` setzen, sobald die Seite über HTTPS läuft |

## Lokal starten

```bash
ADMIN_EMAIL=du@firma.de ADMIN_PASSWORD=EinLangesPasswort1 node server.js
```

Dann `http://localhost:8080` öffnen und anmelden. Weitere Mitarbeiter legst du unter **Team** an.

## Auf einem Server betreiben (Docker)

```bash
docker build -t badplaner .
docker run -d --name badplaner -p 8080:8080 \
  -v badplaner-daten:/app/data \
  -e ADMIN_EMAIL=du@firma.de -e ADMIN_PASSWORD=EinLangesPasswort1 \
  -e COOKIE_SECURE=1 badplaner
```

Wichtig für den Echtbetrieb:
- **HTTPS ist Pflicht** (für den Login und für den VR-Modus der Brille). Am einfachsten mit einem
  vorgeschalteten Proxy wie Caddy, der Zertifikate automatisch holt.
- **Server in der EU** wählen – es werden Kundendaten gespeichert (DSGVO).
- **Backups:** Der Ordner `data` enthält alle Kundendaten. Regelmäßig sichern.

## Betrieb auf dem Hetzner-Server

Der Server wird beim Anlegen per Startskript (Cloud config) eingerichtet: Docker, Firewall,
App und Caddy für HTTPS. Danach:

- **Adresse:** `https://<IP-mit-Bindestrichen>.sslip.io` – steht auf dem Server in `/root/ADRESSE.txt`
- **Updates:** kommen automatisch – ein systemd-Timer prüft alle 2 Minuten GitHub (`autoupdate.sh`). Status und Protokoll stehen in der App unter **Konto** (Datei `/opt/badplaner-status/`). Sofort: `badplaner-update`
- **Server-Einrichtung:** `install-host.sh` (wird beim ersten Start und bei jedem Update ausgeführt)
- **Passwort vergessen:** in der Hetzner-Konsole `badplaner-passwort` eingeben
- **Daten:** liegen im Docker-Volume `badplaner_daten`; Hetzner-Backups sichern den ganzen Server

## Planer-Funktionen (Auszug)

- Raum startet leer; Teile über Kategorien hinzufügen, automatische Platzierung
- Freistehende Wände (T-Lösung) mit einrastenden Enden; Montage an Trennwänden (beide Seiten), Wanne frei im Raum
- Dusche bodengleich/Duschwanne, Abläufe (Rinne Edelstahl/befliesbar/schwarz, Wandablauf, Punkt), Abtrennungen (Glas, Rahmen, Milchglas, gemauert)
- Technik: Fußbodenheizung, Lüfter; Licht: LED-Leiste, Wandleuchte

## Fahrplan

1. ✅ Grundgerüst: Login, Team, Kundenprojekte, Varianten, Planer speichert auf dem Server
2. ✅ Online stellen: Hetzner-Server mit HTTPS (eigene Domain folgt)
3. ✅ KI-Planung: Raum → Kundenwunsch (Freitext/Diktat) → 3–5 Ideen mit Vorschau (`ai.js`). Trends recherchiert die KI wöchentlich selbst im Internet; Hausregeln unter „KI“
4. ✅ KI-Fotos: 3D-Ansicht → fotorealistisches Foto per OpenAI-Bild-KI (`ai.photo`, Schlüssel unter „KI“). 360°-Rundgang: Standpunkte manuell oder automatisch über den ganzen Raum verteilt (auch hinter Trennwänden), Rundum-Fotos (2048×1024), Sprungpunkte nur mit freiem Weg, Vorwärts gehen, Bewegungssensor, VR. Jedes KI-Foto bekommt die genaue Lage aller Teile aus dem 3D-Modell mit und wird danach von Claude gegen den 3D-Render geprüft; passt es nicht, wird es bis zu 2-mal mit Fehlerhinweis neu erzeugt, sonst nicht gespeichert
5. ✅ Bildgeschichten (`story.js`, Seite `geschichten.html`): Claude schreibt eine erfundene, sexy, aber jugendfreie Geschichte (Figuren, Szenen, Sprechblasen, Beitragstext), die Bild-KI zeichnet erst ein Figurenblatt und dann jedes Bild mit diesem Blatt als Vorlage. Claude prüft Sprechblasentexte und Figuren und lässt bis zu 2-mal neu zeichnen. Läuft im Hintergrund auf dem Server. Automatik: jeden Tag 1–4 neue Geschichten zu festen Uhrzeiten (Standard 2: 7 und 15 Uhr), mit Tageslimit für Bilder; Download/Teilen im Instagram-Format 4:5
6. ✅ KI-Influencerin (`influencer.js`, Seite `influencer.html`): erfundene Frau mit festem Gesicht (Referenzbild), realistische Posts mit Bildunterschrift, Prüfung durch Claude, Automatik; beim Teilen wird „KI-generiert“ sichtbar ins Bild gesetzt (EU AI Act, Instagram)
7. Produktkatalog: echte Produkte, Bilder und 3D-Modelle von Großhandel und Herstellern
