# Tierpfad

Fußgänger-Navigation für den Zoo Leipzig. Inoffizielles Projekt, nicht mit der Zoo Leipzig GmbH verbunden.

Stand: Phase 1 (Datencheck). Die App gibt es noch nicht.

| Befehl | Wirkung |
| --- | --- |
| `npm run bericht` | Wertet die Rohdaten ohne Netz aus: `data/REPORT.md`, `data/osm/zoo.geojson`, `vorschau/index.html` |
| `npm run osm:holen` | Holt neue OSM-Daten. Nur von Hand ausführen, nie im Build |
| `npm test` | Tests |

Vorschau: `vorschau/index.html` direkt im Browser öffnen. Offene Fragen: `data/OFFEN.md`.

## Lizenzen

- Code: MIT (`LICENSE`)
- Alles unter `data/` und die in `vorschau/index.html` eingebetteten Daten: ODbL 1.0 (`data/LICENSE`), © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
