# Tierpfad

Fußgänger-Navigation für den Zoo Leipzig. Inoffizielles Projekt, nicht mit der Zoo Leipzig GmbH verbunden.

Stand: Phase 3 (App). Noch nicht veröffentlicht.

```sh
npm install
npm run dev      # Entwicklung
npm run build    # fertige Seite in dist/
npm run preview  # dist/ lokal ansehen, auch offline
```

Die App kommt ohne Server aus und lädt nichts von Dritten. Alle Pfade sind relativ, deshalb läuft sie unter jedem Unterpfad von GitHub Pages. Gehtempo und GPS-Grenzen stehen in `src/konfig.ts`.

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
| `npm test` | Tests |

Vorschau: `vorschau/index.html` direkt im Browser öffnen. Offene Fragen: `data/OFFEN.md`.

## Daten pflegen

**Reihenfolge nach einem OSM-Import:** `npm run osm:holen`, `npm run daten`, `npm test`. `npm run build` baut Graph und Karte immer frisch.

**Sichtpunkte** stehen in `data/tiere.json`. Nach der Prüfung vor Ort Koordinaten anpassen und `geprueft` auf `true` setzen. `npm run sichtpunkte -- --neu` rechnet nur Tiere neu, bei denen noch kein Punkt geprüft ist. Tiere mit `ziel` führen zum genannten Eintrag, etwa alle aus Gondwanaland. `status` ist `aktiv`, `winter` (eventuell eingeschränkt), `umbau` (soll umgestaltet werden) oder `ohne_standort`.

**Wege** nie in den OSM-Dateien ändern, sondern in `data/korrekturen.geojson`. Jede Korrektur ist ein LineString mit:

- `aktion`: `aendern` (alle Wegstücke unter der Linie) oder `neu` (neuer Weg; Enden bis 5 m vom Netz werden angeschlossen)
- `treppe`, `innen`, `gesperrt`, `saisonal`: `true`/`false`; `einbahn`: `1` in Zeichenrichtung, `-1` dagegen, `0` beide
- `hinweis`: Pflicht

Zugeordnet wird über die Lage, nicht über Way-IDs, weil OSM-Wege geteilt und umnummeriert werden. Trifft eine Korrektur nichts mehr, bricht `npm run graph` mit einer Meldung ab.

Für einen ganzen Weg genügt: `npm run korrektur -- 36328225 gesperrt=true "Baustelle"`

## Lizenzen

- Code: MIT (`LICENSE`)
- Alles unter `data/` und die in `vorschau/index.html` eingebetteten Daten: ODbL 1.0 (`data/LICENSE`), © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
