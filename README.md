# Zoopfad LE

Fußgänger-Navigation für den Zoo Leipzig. Inoffizielles Projekt, nicht mit der Zoo Leipzig GmbH verbunden.

```sh
npm install
npm run dev      # Entwicklung, mit „Orte bearbeiten“ auf der Karte
npm run build    # fertige Seite in dist/
npm run preview  # dist/ lokal ansehen, auch offline
npm test         # Routing, Graph und Daten
npm run test:app # App in Chrome: Bedienung, GPS, offline (vorher bauen)
```

Die App kommt ohne Server aus und lädt nichts von Dritten. Alle Pfade sind relativ, deshalb läuft sie unter jedem Unterpfad von GitHub Pages. Gehtempo und GPS-Grenzen stehen in `src/konfig.ts`.

Voraussetzung ist Node ab Version 22.18, für `test:app` zusätzlich Chrome (anderer Pfad über `CHROME=…`).

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `src/lib/` | Routing, Geometrie, Suche und Standortprüfung, ohne Bezug zur Oberfläche |
| `src/` | Oberfläche, Karte (MapLibre GL) und Service Worker |
| `scripts/` | Erzeugt die Daten, läuft ohne Netz. Ausnahme: `fetch-osm.mjs` |
| `data/osm/` | OSM-Rohdaten und Zuschnitt auf das Zoogelände, nie von Hand ändern |
| `data/tiere.json`, `data/einrichtungen.json`, `data/termine.json`, `data/oeffnungszeiten.json`, `data/korrekturen.geojson`, `data/zooplan-abgleich.json` | Von Hand gepflegt |
| `data/graph.json`, `data/karte.json`, `data/REPORT.md` | Erzeugt, aber eingecheckt |
| `test/`, `e2e/` | Tests ohne und mit Browser |

## Daten-Befehle

| Befehl | Wirkung |
| --- | --- |
| `npm run daten` | Alles aus den Rohdaten neu erzeugen: Graph, fehlende Sichtpunkte, Karte, Bericht |
| `npm run karte` | Baut die Kartenebenen `data/karte.json` |
| `npm run bericht` | Wertet die Rohdaten ohne Netz aus: `data/REPORT.md`, `data/osm/zoo.geojson`, `vorschau/index.html` |
| `npm run osm:holen` | Holt neue OSM-Daten. Nur von Hand ausführen, nie im Build |
| `npm run graph` | Baut `data/graph.json` aus Rohdaten und Korrekturen, ohne Netz |
| `npm run sichtpunkte` | Ergänzt fehlende Tiere in `data/tiere.json`, lässt vorhandene unverändert |
| `npm run korrektur` | Legt eine Korrektur für einen OSM-Weg an |

Vorschau: `vorschau/index.html` direkt im Browser öffnen. Offene Fragen: `data/OFFEN.md`.

## Daten pflegen

**Reihenfolge nach einem OSM-Import:** `npm run osm:holen`, `npm run daten`, `npm test`. `npm run build` baut Graph und Karte immer frisch.

**Orte per Ziehen korrigieren:** `npm run dev` starten und auf der Karte „Orte bearbeiten“ antippen. Jede Änderung landet sofort in `data/tiere.json` und `data/karte.json`. Das geht nur im Entwicklungsserver, die fertige App enthält davon nichts.

- Rundes Abzeichen: Platz des Tiers auf der Karte (`orte`). Fehlt `orte`, gilt das Gehege aus OSM.
- Nummern: Sichtpunkte (`sichtpunkte`), an denen Routen enden. Sie rasten auf dem nächsten offenen Weg ein.
- Wird ein Tier um mehr als 25 m verschoben, ersetzt ein neuer Vorschlag die ungeprüften Sichtpunkte dieses Geheges.
- Haken „vor Ort geprüft“ setzt `geprueft`. „Rückgängig“ gilt bis zum Neuladen, danach hilft Git.

Verschobene Punkte tragen `hand: true`. `npm run sichtpunkte -- --neu` rechnet nur Tiere neu, bei denen nichts geprüft oder von Hand verschoben ist. `status` ist `aktiv`, `winter` (eventuell eingeschränkt), `umbau` (soll umgestaltet werden) oder `ohne_standort`.

**Orte wie Gastronomie, Toiletten, Spielplätze, Erlebnisse und Service** stehen in `data/einrichtungen.json`, mit denselben Feldern wie Tiere und `art` (siehe `ARTEN` in `src/welten.ts`). Grundlage ist `einrichtungen` in `data/zooplan-abgleich.json`; `npm run sichtpunkte` ergänzt fehlende. Im Bearbeitungsmodus blendet die Symbolleiste links die Gruppen ein, verschoben wird wie bei Tieren.

**Kommentierungen und Fütterungen** stehen in `data/termine.json`: `zeit`, `name`, `art` (`F` Fütterung, `K` Kommentierung), `ziel` (Kennung aus `tiere.json` oder `einrichtungen.json`) und `wo`. Bei neuen Zeiten auch `stand` ändern. Ist er älter als 90 Tage, weist die App darauf hin. Die Uhr läuft immer in Leipziger Zeit. „Jetzt“ gilt 15 Minuten ab Beginn (`LAUFEND_MIN` in `src/lib/termine.ts`), weil der Zoo keine Dauer angibt.

**Öffnungszeiten** stehen in `data/oeffnungszeiten.json`, Tage als `MM-TT`; `ausnahmen` gehen vor. Daran misst die Tourvorschau, ob Gehzeit und Weg zum Ausgang noch passen (`src/lib/oeffnung.ts`). Einmal im Jahr mit der Website des Zoos abgleichen und `stand` ändern.

**Tour mit Terminen** (`src/lib/ablauf.ts`): 15 Minuten je Fütterung oder Kommentierung, 10 Minuten für jeden anderen Halt (Annahme), 3 Minuten Puffer vor jedem Termin.

**Plätze** (`scripts/lib/graph.mjs`, `src/lib/platz.ts`): Über Flächen, die in OSM als Platz eingetragen sind, führen unsichtbare Querkanten zwischen allen Zugängen und einspringenden Ecken, die sich sehen. Vorspringende Ecken braucht kein kürzester Weg. Standort und Sichtpunkte auf einem Platz sind zur Laufzeit direkt mit jeder sichtbaren Ecke verbunden. Keine Linie verlässt den Platz oder schneidet Gebäude, Wasser oder Gehege.

**Blickpunkte einer Tour** (`src/lib/tour.ts`): Hat ein Gehege mehrere Sichtpunkte, zählt der, mit dem die ganze restliche Strecke am kürzesten ist, nicht der nächste. Unterwegs wird das vom jeweiligen Standort aus neu gerechnet. Ein einzelnes Ziel ohne Tour führt weiter zum nächsten Sichtpunkt.

**Besuchtes:** „Gesehen, weiter“ nimmt das Häkchen weg (`gesehen` in `src/lib/speicher.ts`). Wer unterwegs neu plant, bekommt nur, was noch fehlt. Übersprungene Halte bleiben angekreuzt.

**Zustand:** Start, Ziel, Tour, eingeblendete Orte und Kartenausschnitt gelten für einen Tag (`src/lib/speicher.ts`, `src/lib/tag.ts`), nach Zooschluss Geplantes für den nächsten. Der Standort selbst wird nie gespeichert.

**Ich-Perspektive** (`src/ich.ts`, `src/lib/blick.ts`): Richtung und Neigung kommen aus DeviceOrientation, ohne Kompass aus der Route. Die Gebäudehöhe ist einheitlich, echte Höhen fehlen in den Daten.

**Englisch:** Neue Namen, Hinweise und Texte brauchen einen Eintrag in `src/englisch.ts`. `npm test` nennt fehlende.

**Rollstuhl & Kinderwagen:** `belag` im Graphen kommt aus OSM (`fest`, `kies`, `rau`, `ungeeignet`, `unbekannt`). Treppen und ungeeignete Wege sind ausgeschlossen, rauer Belag zählt vierfach, Kies und unbekannter Belag 1,3-fach (`src/lib/route.ts`).

**Luftbild:** Den Knopf gibt es nur im Entwicklungsserver. Er lädt Bilder vom Landesamt für Geobasisinformation Sachsen, Quelle: GeoSN, dl-de/by-2-0. Die Nennung steht auch in der Info-Box der App, weil Orte danach gesetzt sein können.

**Wege** nie in den OSM-Dateien ändern, sondern in `data/korrekturen.geojson`. Jede Korrektur ist ein LineString mit:

- `aktion`: `aendern` (alle Wegstücke unter der Linie) oder `neu` (neuer Weg; Enden bis 5 m vom Netz werden angeschlossen)
- `belag`: einer der Werte oben
- `treppe`, `innen`, `gesperrt`, `saisonal`: `true`/`false`; `einbahn`: `1` in Zeichenrichtung, `-1` dagegen, `0` beide
- `hinweis`: Pflicht

Zugeordnet wird über die Lage, nicht über Way-IDs, weil OSM-Wege geteilt und umnummeriert werden. Trifft eine Korrektur nichts mehr, bricht `npm run graph` mit einer Meldung ab.

Für einen ganzen Weg genügt: `npm run korrektur -- 36328225 gesperrt=true "Baustelle"`

## Veröffentlichen

`.github/workflows/pages.yml` testet jeden Pull Request und veröffentlicht `main` auf GitHub Pages. Einmalig nötig:

Im Repository unter Settings → Pages als Quelle „GitHub Actions“ wählen.

Impressum und Datenschutzerklärung stehen in `public/impressum.html` und `public/datenschutz.html`. Wer einen eigenen Ableger betreibt, muss dort die eigenen Angaben eintragen. Ändert sich etwas an Speicherung, Standort oder eingebundenen Diensten, muss die Datenschutzerklärung mit.

## Lizenzen

- Code: MIT (`LICENSE`)
- Alles unter `data/` sowie die daraus eingebetteten Daten in `vorschau/index.html` und in der gebauten App: ODbL 1.0 (`data/LICENSE`), © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
- MapLibre GL JS: BSD-3-Clause, der Lizenztext liegt der gebauten App bei
- Tierbilder in `src/tierbilder/`: eigene Zeichnungen, MIT. Die Körperform von `schuppentier.svg` orientiert sich an einer Silhouette von Steven Traver, [PhyloPic](https://www.phylopic.org/images/f628f6fe-6e2d-4173-a20f-265dc7d2d04f), CC0
- Schrift Chelsea Market: SIL Open Font License, liegt ebenfalls bei

Die Farben je Themenwelt und die Bildzeichen (Emojis des Geräts) stehen in `src/welten.ts`. Die Gestaltung lehnt sich an die Stimmung des Zooplans an, übernimmt aber keine seiner Grafiken, Icons oder Logos.
