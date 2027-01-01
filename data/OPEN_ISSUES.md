# Offene Punkte

Unsichere oder fehlende Daten. Nichts davon ist geraten oder ergänzt worden. Stand: Phase 3, OSM vom 2026-12-26.

## Zuerst klären

- **Wirtschaftsweg am Kiwara-Dorf und bei den Löwen** (way/22376939, way/107684848, way/107684840, way/107684845): bis zu 67 m Umweg
- **Alle Sichtpunkte** in `animals.json` stehen auf `verified: false`

## Standort nur ungefähr

Nicht aus dem Zooplan ausgemessen (er ist verzerrt), sondern aus der Nachbarschaft abgeleitet und an OSM-Objekten verankert. Beim Zoobesuch zuerst prüfen:

- Wellensittich (Plan 5): Wegknick zwischen Arche und Koala-Haus
- Husarenaffe (50): Ostende der Kiwara-Kopje, zwischen Stachelschwein und Lama
- Meerschweinchen (55): Wegende zwischen Hacienda und Pantanal
- Streichelkral Pongoland (40): im Urwalddorf, genaue Stelle unbekannt
- Weitere Hirschart (41): nördlichstes Waldgehege, way/35680859
- Pudu (61): Südspitze Feuerland, way/1376676854. Laut Zoo seit Dezember 2026 geöffnet, dort leben auch zwei Truthahngeier (gleicher ungefährer Standort eingetragen); Chiletinamus sollen folgen ([Meldung](https://www.zoo-leipzig.de/artikel/pudu-gehege-komplettiert-faszinierendes-feuerland-1950/))

Alle 18 Einträge in Gondwanaland (Plan 11 bis 28) haben einen ungefähren Platz am Rundweg der Halle, abgeleitet aus der Reihenfolge der Stationen im Plan. Routen führen auf den Hallenwegen bis dorthin. Vor Ort prüfen: Plätze, Einbahnrichtung und ob der kurze Weg über die Dorfplätze zu Gavial, Komodowaran und Tapir erlaubt ist.

Korrigieren: `npm run dev`, dann „Orte bearbeiten“.

## Einrichtungen

- Nur ungefähr: alle Einträge in `facilities.json`, deren Hinweis „nur ungefähr“ enthält
- Notausgänge aus dem Plan sind bewusst nicht in der App: vor Ort gilt die Beschilderung
- Im Plan, aber nicht aufgenommen: Eventfläche Kiwara-Kopje
- In OSM, aber nicht im Plan, deshalb nicht aufgenommen: Toilette node/422729885 beim Himalaya, Teichcafé, Eiscafé im Kiwara-Dorf, Ranchito Bar, Imbisse im Urwalddorf, Café Hacienda am Rosental, Restaurant Gründergarten, Zoo-Shop Pongoland
- Kängurus: Anlage laut Zoo wegen des Baus der Asiatischen Inselwelten geschlossen ([Hinweis](https://www.zoo-leipzig.de/aktuelles/aktuelle-hinweise/), Stand 01.01.2027), deshalb nicht auf der Karte. Ob auch Wege gesperrt sind, ist nicht bekannt

## Kommentierungen und Fütterungen

Zeiten von der Website des Zoos, abgerufen am 2026-12-26. Die Uhrzeiten stimmen mit dem Plan vom Oktober 2026 überein.

- Dauer nicht angegeben. „Jetzt“ für 15 Minuten ab Beginn ist eine Annahme der App
- Ob die Zeiten an allen Wochentagen und in jeder Saison gelten, ist nicht angegeben
- Menschenaffen: laut Plan nur Fütterung, laut Website auch Kommentierung. Quallen umgekehrt. Es gilt die Website
- Menschenaffen: Außenanlage nicht genannt. Die Route führt vorläufig zu den Gorillas
- Afrikanische Raubtiere: Route führt zu den Löwen. Der Plan nennt auch die Nummern 46 und 47

## Rollstuhl und Kinderwagen

- Steigungen: in OSM nur auf etwa 1 % der Wege erfasst. Wegbreiten fehlen fast ganz
- Belag: etwa 650 m ohne Angabe
- Toilette Happiness Station: laut OSM (node/12318612564) rollstuhlgerecht, im Plan nicht so gekennzeichnet. Es gilt der Plan
- Aufzüge sind eigene Orte, nicht Teil des Wegenetzes

## Art unklar

- Plan 1: Krallenaffen, nur abgebildet
- Plan 3: Reptilien im Terrarium
- Plan 14: Affenart. OSM nennt „Totenkopfaffeninsel“
- Plan 31: Pfau nach Abbildung bestimmt, genaue Art unklar
- Plan 24: Hornvogel nach Abbildung bestimmt, genaue Art unklar
- Plan 41: kleiner Hirsch neben Leierhirsch und Kranich. OSM führt einen Schopfhirsch, aber beim Roten Panda

## Steckbriefe

- Häuser und Gruppen ohne eigenen Steckbrief, weil mehrere oder unklare Arten gemeint sind. Ohne Artangabe: Gondwanaland, Ohne Artangabe: Krallenaffen, Ohne Artangabe: Fische (Aquarium), Ohne Artangabe: Krokodile/Reptilien (Terrarium), Ohne Artangabe: Loris, Ohne Artangabe: Pfau, Ohne Artangabe: Tiere im Streichelkral Pongoland, Ohne Artangabe: Weitere Hirschart (Waldgehege), Ohne Artangabe: Ziegen (Streichelkral Kiwara-Dorf), Ohne Artangabe: Aras (Amazonien), Ohne Artangabe: Meerschweinchen, Ohne Artangabe: Seevögel/Pelikan (Feuerland), Ohne Artangabe: Ziegen (El Ranchito), Ohne Artangabe: Affen der Tropischen Affeninsel, Ohne Artangabe: Nachtaktive Tiere (Vulkanstollen)
- Gefährdung laut Wikidata, kann älter sein als die aktuelle Rote Liste
- Größe, Gewicht oder Nahrung fehlen, wo die Quelle nichts dazu sagt

## Vermutliche Fehler in OSM

- way/49423479 heißt „Schildkröten“, als Art ist aber der Schwarzschwanz-Präriehund eingetragen
- way/1376676854 heißt „Papagei“, als Art ist aber die Mähnenrobbe eingetragen
- way/35372916 und way/1512377221: Amurtiger mit der Unterart des Bengaltigers

## In OSM, aber nicht im Zooplan

Strauß, Nasenbär, Großer Mara, Waldrapp, Schopfhirsch, Skudde, Honigbienen. Noch vorhanden?

## Wege

- Baustelle way/1580079447 (Asiatische Inselwelten, laut OSM bis 2028) berührt way/36328225, way/36328226 und way/643105876
- Notausgänge Gondwanaland (way/760560303, way/760560294, way/760560302): in OSM ohne Sperrung. im Graphen gesperrt
- Zehn Zweifelsfälle, siehe REPORT.md: im Graphen gesperrt, bis sie geprüft sind. Ausnahme: die Brücke zur Arche (way/105928464, way/480367804) ist nach Auskunft des Projektinhabers freigegeben, siehe `corrections.geojson`. Zwei weitere (way/139726605, way/760560296) haben keine Verbindung zum Netz und fehlen ganz
- Sieben Tore ohne Angabe, ob sie offen sind, siehe REPORT.md
- way/760560308: Ende 1,4 m neben way/760560310 in Gondwanaland, vermutlich verschiedene Ebenen
- way/663451497 kreuzt way/663451498 ohne gemeinsamen Punkt, vermutlich Ober- und Untergeschoss
- `oneway=yes` auf Fußwegen gilt im Graphen als Pflicht. Stimmt das?
- Loriversum: Eingang laut OSM 20 m vom nächsten Weg entfernt, vermutlich fehlt ein Wegstück
- Querverbindungen über Plätze sind berechnet, nicht aufgenommen
- Ausgang durch den Zooshop am Hauptausgang (node/3097882938): Öffnungszeiten des Ladens unbekannt. Touren enden deshalb weiter am Drehkreuz

## Gebäudehöhen in 3D

- Das amtliche Modell misst bei Hütten unter Bäumen die Baumkrone. Diese Höhen sind durch Annahmen ersetzt (3 m oder Höhe des Nachbarhauses), nicht vor Ort gemessen.
- Terrarium: Glashalle und Rundbau mit 6 m angenommen, amtlich 3 m und 29 m
- Bewachsener Bau südöstlich vom Pongoland (51.35213, 12.36579): 5,4 m angenommen, amtlich bis 13 m
- Acht amtliche Umrisse entfernt, weil das Luftbild dort nichts zeigt (Baustelle Feuerland, Wiese in Asien und Südamerika)

## Saison

Die Einschränkungen im Abgleich stammen aus dem Winterplan vom Oktober 2026. „umbau“ bedeutet laut Plan nur, dass die Anlage noch umgestaltet wird, nicht dass sie geschlossen ist.
