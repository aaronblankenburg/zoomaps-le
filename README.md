# ZooMaps LE

Fußgänger-Navigation für den Zoo Leipzig. Inoffizielles Projekt, nicht mit der Zoo Leipzig GmbH verbunden.

Code, Steckbriefe und Tierbilder sind mit Unterstützung von KI (Claude von Anthropic) entstanden.

```sh
npm install
npm run dev      # Entwicklung, mit „Orte bearbeiten“ auf der Karte
npm run build    # fertige Seite in dist/
npm run preview  # dist/ lokal ansehen, auch offline
npm test         # Unit-Tests: Routing, Daten und Oberfläche im simulierten Browser
npm run test:coverage # dasselbe mit Testabdeckung, unter 90 % ein Fehler
npm run test:app # App in Chrome: Bedienung, GPS, offline (vorher bauen)
```

Die App kommt ohne Server aus und lädt nichts von Dritten. Alle Pfade sind relativ, deshalb läuft sie unter jedem Unterpfad von GitHub Pages. Gehtempo und GPS-Grenzen stehen in `src/config.ts`. Wer mehr als 100 m vom Zoo entfernt ist, plant wohl zu Hause: Dann beginnt die Route am Eingang, bis ein Standort im Zoo oder ein anderer Start vorliegt.

Voraussetzung ist Node ab Version 22.18, für `test:app` zusätzlich Chrome (anderer Pfad über `CHROME=…`).

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `src/lib/` | Routing, Geometrie, Suche und Standortprüfung, ohne Bezug zur Oberfläche |
| `src/` | Oberfläche, Karte (MapLibre GL) und Service Worker |
| `scripts/` | Erzeugt die Daten, läuft ohne Netz. Ausnahme: `fetch-osm.mjs` |
| `data/osm/` | OSM-Rohdaten und Zuschnitt auf das Zoogelände, nie von Hand ändern |
| `data/animals.json`, `data/facilities.json`, `data/sessions.json`, `data/opening-hours.json`, `data/corrections.geojson`, `data/zoo-map-comparison.json` | Von Hand gepflegt |
| `data/graph.json`, `data/map.json`, `data/REPORT.md` | Erzeugt, aber eingecheckt |
| `test/`, `e2e/` | Unit-Tests (`test/ui/` mit simuliertem Browser und nachgebauter Karte) und Tests in Chrome |

## Daten-Befehle

| Befehl | Wirkung |
| --- | --- |
| `npm run data` | Alles aus den Rohdaten neu erzeugen: Graph, fehlende Sichtpunkte, Karte, Bericht |
| `npm run map` | Baut die Kartenebenen `data/map.json` |
| `npm run report` | Wertet die Rohdaten ohne Netz aus: `data/REPORT.md`, `data/osm/zoo.geojson`, `preview/index.html` |
| `npm run osm:fetch` | Holt neue OSM-Daten. Nur von Hand ausführen, nie im Build |
| `npm run graph` | Baut `data/graph.json` aus Rohdaten und Korrekturen, ohne Netz |
| `npm run viewpoints` | Ergänzt fehlende Tiere in `data/animals.json`, lässt vorhandene unverändert |
| `npm run correction` | Legt eine Korrektur für einen OSM-Weg an |

Vorschau: `preview/index.html` direkt im Browser öffnen. Offene Fragen: `data/OPEN_ISSUES.md`.

## Daten pflegen

**Reihenfolge nach einem OSM-Import:** `npm run osm:fetch`, `npm run data`, `npm test`. `npm run build` baut Graph und Karte immer frisch.

**Orte per Ziehen korrigieren:** `npm run dev` starten und auf der Karte „Orte bearbeiten“ antippen. Jede Änderung landet sofort in `data/animals.json` und `data/map.json`. Das geht nur im Entwicklungsserver, die fertige App enthält davon nichts.

- Rundes Abzeichen: Platz des Tiers auf der Karte (`places`). Fehlt `places`, gilt das Gehege aus OSM.
- Nummern: Sichtpunkte (`viewpoints`), an denen Routen enden. Sie rasten auf dem nächsten offenen Weg ein.
- Wird ein Tier um mehr als 25 m verschoben, ersetzt ein neuer Vorschlag die ungeprüften Sichtpunkte dieses Geheges.
- Haken „vor Ort geprüft“ setzt `verified`. „Rückgängig“ gilt bis zum Neuladen, danach hilft Git.

Verschobene Punkte tragen `hand: true`. `npm run viewpoints -- --recompute` rechnet nur Tiere neu, bei denen nichts geprüft oder von Hand verschoben ist. `status` ist `active`, `winter` (eventuell eingeschränkt), `rebuilding` (soll umgestaltet werden) oder `no_position`.

**Orte wie Gastronomie, Toiletten, Spielplätze, Erlebnisse und Service** stehen in `data/facilities.json`, mit denselben Feldern wie Tiere und `kind` (siehe `KINDS` in `src/zones.ts`). Grundlage ist `facilities` in `data/zoo-map-comparison.json`; `npm run viewpoints` ergänzt fehlende. Im Bearbeitungsmodus blendet die Symbolleiste links die Gruppen ein, verschoben wird wie bei Tieren.

**Kommentierungen und Fütterungen** stehen in `data/sessions.json`: `time`, `name`, `kind` (`F` Fütterung, `K` Kommentierung), `target` (Kennung aus `animals.json` oder `facilities.json`) und `where`. Bei neuen Zeiten auch `asOf` ändern. Ist er älter als 90 Tage, weist die App darauf hin. Die Uhr läuft immer in Leipziger Zeit. „Jetzt“ gilt 15 Minuten ab Beginn (`ONGOING_MIN` in `src/lib/sessions.ts`), weil der Zoo keine Dauer angibt.

**Öffnungszeiten** stehen in `data/opening-hours.json`, Tage als `MM-TT`; `exceptions` gehen vor. Daran misst die Tourvorschau, ob Gehzeit und Weg zum Ausgang noch passen (`src/lib/opening-hours.ts`). Einmal im Jahr mit der Website des Zoos abgleichen und `asOf` ändern.

**Tour mit Terminen** (`src/lib/schedule.ts`): 15 Minuten je Fütterung oder Kommentierung, 10 Minuten für jeden anderen Halt (Annahme), 3 Minuten Puffer vor jedem Termin.

**Plätze** (`scripts/lib/graph.mjs`, `src/lib/plaza.ts`): Über Flächen, die in OSM als Platz eingetragen sind, führen unsichtbare Querkanten zwischen allen Zugängen und einspringenden Ecken, die sich sehen. Vorspringende Ecken braucht kein kürzester Weg. Standort und Sichtpunkte auf einem Platz sind zur Laufzeit direkt mit jeder sichtbaren Ecke verbunden. Keine Linie verlässt den Platz oder schneidet Gebäude, Wasser oder Gehege.

**Blickpunkte einer Tour** (`src/lib/tour.ts`): Hat ein Gehege mehrere Sichtpunkte, zählt der, mit dem die ganze restliche Strecke am kürzesten ist, nicht der nächste. Unterwegs wird das vom jeweiligen Standort aus neu gerechnet. Ein einzelnes Ziel ohne Tour führt weiter zum nächsten Sichtpunkt.

**Besuchtes:** „Gesehen, weiter“ nimmt das Häkchen weg (`seen` in `src/lib/storage.ts`). Wer unterwegs neu plant, bekommt nur, was noch fehlt. Übersprungene Halte bleiben angekreuzt.

**Steckbriefe** (`src/encyclopedia.ts`, `data/species.json`): Tiere mit eigenem Platz auf der Karte. Texte selbst geschrieben, Quellen stehen je Art dabei.

**Hinweise des Zoos** (`data/notices.json`): befristete Meldungen wie Wartungen, von Hand eingetragen. Sie stehen beim Ort, bei der Route und in der Tourvorschau, bis zum Tag in `until`.

**Zustand:** Start, Ziel, Tour, eingeblendete Orte und Kartenausschnitt gelten für einen Tag (`src/lib/storage.ts`, `src/lib/day.ts`), nach Zooschluss Geplantes für den nächsten. Der Standort selbst wird nie gespeichert.

**Bedienung** wie bei gängigen Karten-Apps: Ein Tipp auf ein Tier oder einen Ort öffnet unten dessen Karte, erst „Route“ macht es zum Ziel. Die untere Leiste lässt sich in drei Stufen ziehen (`src/sheet.ts`). Zwei Finger drehen und kippen die Karte, der Kompass-Knopf richtet sie wieder nach Norden. Langes Drücken (Maus: rechte Taste) setzt einen Punkt als Ziel oder Start. Die Filterreihe oben blendet sich beim Verschieben aus. Der Standort-Knopf folgt beim ersten Tipp dem Standort, beim zweiten öffnet er die Ich-Perspektive.

**Ich-Perspektive** (`src/attitude.ts`, `src/lib/heading.ts`): Richtung und Neigung kommen aus DeviceOrientation, ohne Kompass aus der Route. Wer die Karte mit dem Finger schiebt, sieht sich frei um, der Standort-Knopf führt zurück.

**Gebäude in 3D** (`src/buildings.ts`, `data/buildings.json`): amtliches 3D-Stadtmodell LoD2 des GeoSN mit echten Höhen und Dachformen, ohne Fassaden. Dachfarben sind frei gewählt. Entferntes verblasst ab 45 m, nach 190 m ist es fast weg (`HAZE`). Begehbare Häuser (`open`: Wege, Tiere oder Sichtpunkte liegen darin, kleine Anbauten gehören dazu) verlieren beim Näherkommen Dach und Wände bis auf eine niedrige Kante. Dasselbe gilt für jedes Haus, das zwischen Kamera und Standort steht. Kleine Bauten, die nur OSM kennt, sind 3 m hoch angenommen. Das amtliche Modell stammt aus Laserdaten und misst bei Hütten unter Bäumen die Baumkrone, bei Glasdächern teils den Boden. Kleine, turmhohe Teile bekommen deshalb die Höhe des größeren Nachbarn oder 3 m, einzelne Bauten sind nach dem Luftbild korrigiert oder entfernt (`CHECKED` in `scripts/buildings.mjs`).
Neu erzeugen, nur von Hand: im [Batch-Download des GeoSN](https://www.geodaten.sachsen.de/batch-download-4719.html) „3D-Stadtmodell LoD2 CityGML“ die Kacheln `33316_5690` und `33316_5692` laden, entpacken, dann `node scripts/buildings.mjs <Kachel1.gml> <Kachel2.gml>`. Danach auch nach größeren Änderungen an Wegen oder Gebäuden in OSM.

**Sprache im Projekt:** Code, Kommentare, Datei- und Feldnamen sind englisch. Deutsch bleiben die Oberfläche, die Inhalte der Daten, diese Dokumente und die aus deutschen Namen gebildeten Kennungen wie `erdmaennchen`.

**Englisch:** Neue Namen, Hinweise und Texte brauchen einen Eintrag in `src/english.ts`. `npm test` nennt fehlende.

**Rollstuhl & Kinderwagen:** `surfaceGrade` im Graphen kommt aus OSM (`firm`, `gravel`, `rough`, `unsuitable`, `unknown`). Treppen und ungeeignete Wege sind ausgeschlossen, rauer Belag zählt vierfach, Kies und unbekannter Belag 1,3-fach (`src/lib/route.ts`).

**Luftbild:** Den Knopf gibt es nur im Entwicklungsserver. Er lädt Bilder vom Landesamt für Geobasisinformation Sachsen, Quelle: GeoSN, dl-de/by-2-0. Die Nennung steht auch in der Info-Box der App, weil Orte danach gesetzt sein können.

**Wege** nie in den OSM-Dateien ändern, sondern in `data/corrections.geojson`. Jede Korrektur ist ein LineString mit:

- `action`: `change` (alle Wegstücke unter der Linie) oder `new` (neuer Weg; Enden bis 5 m vom Netz werden angeschlossen)
- `surfaceGrade`: einer der Werte oben
- `stairs`, `indoor`, `blocked`, `seasonal`: `true`/`false`; `oneWay`: `1` in Zeichenrichtung, `-1` dagegen, `0` beide
- `hint`: Pflicht

Zugeordnet wird über die Lage, nicht über Way-IDs, weil OSM-Wege geteilt und umnummeriert werden. Trifft eine Korrektur nichts mehr, bricht `npm run graph` mit einer Meldung ab.

Für einen ganzen Weg genügt: `npm run correction -- 36328225 blocked=true "Baustelle"`

## Veröffentlichen

`.github/workflows/pages.yml` testet jeden Pull Request und veröffentlicht `main` auf GitHub Pages. Einmalig nötig:

Im Repository unter Settings → Pages als Quelle „GitHub Actions“ wählen.

Impressum und Datenschutzerklärung stehen in `public/imprint.html` und `public/privacy.html`. Wer einen eigenen Ableger betreibt, muss dort die eigenen Angaben eintragen. Ändert sich etwas an Speicherung, Standort oder eingebundenen Diensten, muss die Datenschutzerklärung mit.

## Lizenzen
- Ausnahme: Gebäudemodelle in `data/buildings.json`: Landesamt für Geobasisinformation Sachsen (GeoSN), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), Daten geändert (Ausschnitt, umgerechnet, vereinfacht)

- Code: MIT (`LICENSE`)
- Alles unter `data/` sowie die daraus eingebetteten Daten in `preview/index.html` und in der gebauten App: ODbL 1.0 (`data/LICENSE`), © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)
- MapLibre GL JS: BSD-3-Clause, der Lizenztext liegt der gebauten App bei
- Tierbilder in `src/animal-images/`: für dieses Projekt mit KI gezeichnet, MIT. Die Körperform von `pangolin.svg` orientiert sich an einer Silhouette von Steven Traver, [PhyloPic](https://www.phylopic.org/images/f628f6fe-6e2d-4173-a20f-265dc7d2d04f), CC0
- Schrift Chelsea Market: SIL Open Font License, liegt ebenfalls bei

Die Farben je Themenwelt und die Bildzeichen (Emojis des Geräts) stehen in `src/zones.ts`. Die Gestaltung lehnt sich an die Stimmung des Zooplans an, übernimmt aber keine seiner Grafiken, Icons oder Logos.
