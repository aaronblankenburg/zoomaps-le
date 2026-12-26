# Offene Punkte

Unsichere oder fehlende Daten. Nichts davon ist geraten oder ergänzt worden. Stand: Phase 2, OSM vom 2026-12-26.

## Zuerst klären

- **Brücke zwischen Arche und zentralem Platz** (way/105928464, way/480367804): in OSM ein Wirtschaftsweg ohne Angabe zum Zugang, deshalb gesperrt. Ein Besucherweg endet genau dort, und der Zooplan zeigt in dieser Gegend eine Abkürzung. Gesperrt sind bis zu 101 m Umweg nötig, rund ein Fünftel aller Tier-zu-Tier-Strecken ist betroffen. Freigeben:
  `npm run korrektur -- 105928464 gesperrt=false "vor Ort geprüft"` und dasselbe für 480367804
- **Wirtschaftsweg am Kiwara-Dorf und bei den Löwen** (way/22376939, way/107684848, way/107684840, way/107684845): bis zu 67 m Umweg
- **Alle Sichtpunkte** in `tiere.json` stehen auf `geprueft: false`

## Standort fehlt in OSM

- Wellensittich-Oase (Plan 5)
- Streichelkral Pongoland (40)
- Husarenaffe (50)
- Meerschweinchen (55)
- Pudu (61)
- Alle Tierstandorte in Gondwanaland (10 bis 29)

## Art unklar

- Plan 1: Krallenaffen, nur abgebildet
- Plan 3: Reptilien im Terrarium
- Plan 14: Affenart. OSM nennt „Totenkopfaffeninsel“
- Plan 31: Vögel der zweiten Freiflugvoliere
- Plan 41: kleiner Hirsch neben Leierhirsch und Kranich. OSM führt einen Schopfhirsch, aber beim Roten Panda
- Gondwanaland: weitere Tiere sind nur abgebildet und noch nicht aufgenommen

## Vermutliche Fehler in OSM

- way/49423479 heißt „Schildkröten“, als Art ist aber der Schwarzschwanz-Präriehund eingetragen
- way/1376676854 heißt „Papagei“, als Art ist aber die Mähnenrobbe eingetragen
- way/35372916 und way/1512377221: Amurtiger mit der Unterart des Bengaltigers

## In OSM, aber nicht im Zooplan

Strauß, Nasenbär, Großer Mara, Waldrapp, Schopfhirsch, Skudde, Honigbienen. Noch vorhanden?

## Wege

- Baustelle way/1580079447 (Asiatische Inselwelten, laut OSM bis 2028) berührt way/36328225, way/36328226 und way/643105876
- Notausgänge Gondwanaland (way/760560303, way/760560294, way/760560302): in OSM ohne Sperrung. im Graphen gesperrt
- Zehn Zweifelsfälle, siehe REPORT.md: im Graphen gesperrt, bis sie geprüft sind. Zwei davon (way/139726605, way/760560296) haben keine Verbindung zum Netz und fehlen ganz
- Sieben Tore ohne Angabe, ob sie offen sind, siehe REPORT.md
- way/760560308: Ende 1,4 m neben way/760560310 in Gondwanaland, vermutlich verschiedene Ebenen
- way/663451497 kreuzt way/663451498 ohne gemeinsamen Punkt, vermutlich Ober- und Untergeschoss
- `oneway=yes` auf Fußwegen gilt im Graphen als Pflicht. Stimmt das?
- Loriversum: Eingang laut OSM 20 m vom nächsten Weg entfernt, vermutlich fehlt ein Wegstück
- Querverbindungen über Plätze sind berechnet, nicht aufgenommen

## Saison

Die Einschränkungen im Abgleich stammen aus dem Winterplan vom Oktober 2026. „umbau“ bedeutet laut Plan nur, dass die Anlage noch umgestaltet wird, nicht dass sie geschlossen ist.
