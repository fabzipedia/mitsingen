# Mitsingen

Karaoke-Spiel für Android TV mit YouTube. Der Fernseher zeigt Video, Liedtext, Noten und Punkte. Das Handy oder iPad ist Mikrofon und Fernbedienung.

## Einrichten

1. **Online stellen:** Auf GitHub **Settings → Pages → Deploy from a branch → `main` / `(root)`** wählen. Nach wenigen Minuten läuft das Spiel unter `https://DEIN-NAME.github.io/REPO-NAME/`. Im kostenlosen GitHub-Tarif muss das Repo dafür öffentlich sein. Das Mikrofon funktioniert nur über https.
2. **Am Fernseher:** Einen Browser installieren, zum Beispiel „TV Bro“ aus dem Play Store. Die Adresse öffnen und mit OK starten.
3. **Am Handy:** QR-Code scannen und das Mikrofon erlauben.
4. **Testen:** Unter **Noten** „Alle meine Entchen“ starten. Das geht ohne YouTube.
5. **Verzögerung messen:** **Einstellungen → Automatisch messen**. Ohne diesen Schritt zählen richtige Töne womöglich zu spät.

## YouTube-Suche einschalten

Die Suche braucht einen kostenlosen API-Schlüssel von Google. YouTube-Links kannst du auch ohne Schlüssel einfügen.

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt anlegen.
2. Unter **APIs & Dienste → Bibliothek** die **YouTube Data API v3** aktivieren.
3. Unter **Anmeldedaten** einen **API-Schlüssel** erstellen.
4. Den Schlüssel einschränken: **Websites** → `https://DEIN-NAME.github.io/*`, **API** → nur YouTube Data API v3.
5. Den Schlüssel am Handy unter **Einstellungen** eintragen. Er bleibt in diesem Browser und gehört nicht ins Repo.

Das kostenlose Kontingent ist pro Tag begrenzt (üblich sind etwa 100 Suchen).

## So entstehen die Punkte

| Modus | Voraussetzung | Bewertung |
|---|---|---|
| **Noten** | UltraStar-Datei (`.txt`) | Jeder Ton wird verglichen, ein Halbton Abweichung ist erlaubt, die Oktave ist egal |
| **Freies Singen** | keine | Schätzung: Singst du während der Textzeilen, und hältst du die Töne sauber? Ob es die richtigen Töne sind, weiß das Spiel nicht |

YouTube gibt den Ton eines Videos nicht zur Auswertung frei. Deshalb braucht die echte Bewertung eine Notendatei. Notendateien gelten für eine bestimmte Aufnahme. Bei einer anderen Version verschiebst du sie während des Lieds mit **Früher** und **Später**; das Spiel merkt sich den Wert.

## Grenzen des Prototyps

- Ein Handy gleichzeitig, bei Duetten zählt nur die erste Stimme
- Manche Videos dürfen nicht außerhalb von YouTube laufen
- Das Mikrofon hört auch den Fernseher. Halte das Handy nah am Mund und stelle die Mindestlautstärke ein
- Deine Stimme kommt nicht aus dem Fernseher

## Datenschutz

Die Tonhöhe wird auf dem Handy berechnet, nur Zahlen gehen an den Fernseher. Die Verbindung vermittelt der öffentliche Dienst PeerJS. Suchbegriffe gehen an YouTube und beim Liedtext an LRCLIB. Lieder, Schlüssel und Einstellungen bleiben im Browser.

## Entwickeln

```
npm install
npm start            # http://localhost:8080
npm test             # Berechnungen
npm run test:e2e     # TV und Handy im Browser, mit nachgebildetem YouTube
```

Mitgeliefert: [PeerJS](https://peerjs.com) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), Schrift Barlow (OFL).
