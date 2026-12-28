# KI-Studio

Interne Web-App mit Login für das eigene Team:

- **KI-Influencerin** (`influencer.js`, Seite `influencer.html`, Startseite): Baukasten zum Zusammenstellen einer erfundenen Frau (Herkunft, Gesicht, Augen, Nase, Lippen, Haare, Statur, Merkmale, Stil). Claude erstellt daraus das Profil, die Bild-KI ein Referenzbild. Jeder Post wird mit Referenzbild und bis zu 2 Gesichtsvorlagen erstellt; Claude vergleicht das Gesicht Merkmal für Merkmal (Ähnlichkeit 1–10, unter 9 neu). Beim Teilen wird „KI-generiert“ sichtbar ins Bild gesetzt (EU AI Act, Instagram). Automatik: 1–3 Posts pro Tag.
- **Stimme und sprechende Reels** (über fal.ai): eigene erfundene Stimme (MiniMax Voice Design), Text von Claude, Sprachausgabe (MiniMax Speech), Lippensync-Video (Kling AI Avatar v2 Pro), KI-Label per ffmpeg ins Video.
- **FLUX über fal.ai** (`fal.js`): alternative Bild-KI mit einstellbarem Filter, bis zu 10 Vorlagenbilder; Schlüssel unter „KI“, Auswahl je Influencerin, optional Dessous-Posts im Katalog-Stil (ohne Nacktheit).
- **Figuren** (`figuren.js`, Seite `figuren.html`): eigene Figuren von Kopf bis Fuß gestalten, verrückte Ideen, Figuren-Blatt, Anpassen mit Verlauf.
- **Singen** (Bereich in `influencer.html`): Gesangs-Videos mit eigener Gesangsstimme – eigene Hits oder gemeinfreie Klassiker neu interpretiert. (Die früheren Bildgeschichten sind abgeschaltet; `story.js` liefert nur noch die OpenAI-Bildfunktion.)
- **Team, KI-Schlüssel, Konto** (`index.html`).

Keine zusätzlichen Pakete nötig – nur **Node.js 22.13 oder neuer**. Der frühere Badplaner (Projekte, 3D-Planer) wurde entfernt; alte Daten bleiben in der Datenbank unberührt.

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

Dann `http://localhost:8080` öffnen und anmelden. Weitere Personen legst du unter **Team** an.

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

