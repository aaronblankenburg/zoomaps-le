# Datencheck Zoo Leipzig (Phase 1)

Erzeugt von `npm run report`, nicht von Hand ändern. Der Abschnitt Bewertung kommt aus `data/ASSESSMENT.md`.
OSM-Stand: 2026-12-26T20:17:21Z. Zooplan-Stand: 2026-10.
Daten: © OpenStreetMap-Mitwirkende, ODbL.

## Bewertung

**Die OSM-Daten reichen für ein MVP.** Das Besuchernetz hängt zu 99,4 % zusammen. Die zwei Inseln (41 m) liegen am Rand und führen zu keinem Tier. Jedes Tier, das in OSM verortet ist, hat einen Besucherweg in der Nähe, der vom Haupteingang aus erreichbar ist.

Schwach sind nicht die Wege, sondern drei andere Dinge:

1. **Blickpunkte.** OSM kennt zehn Aussichtspunkte und mehrere Gebäudeeingänge, für die meisten Gehege aber nicht, wo man das Tier sieht. Vorschläge aus Gehegerand und Weg bleiben Schätzungen, bis sie vor Ort geprüft sind. Zebra, Säbelantilope und Thomsongazelle sind nur Punkte mitten in der Savanne, 35 bis 61 m vom Weg.
2. **Aktueller Zustand.** Ob Tore offen sind und wo die Baustelle gerade sperrt, steht nicht verlässlich in OSM. Drei Besucherwege berühren die Baustelle. Fallen sie weg, bleiben trotzdem alle verorteten Tiere erreichbar.
3. **Plätze.** Sechs Flächen haben nur einen Umriss. Der Graph (Phase 2) ergänzt berechnete Querverbindungen. Bänke, Beete und Absperrungen, die nicht in OSM stehen, kennt er nicht.

Gondwanaland ist innen überraschend gut erfasst (rund 1 km Wege), aber ohne Tierstandorte. Ein einzelnes Ziel am Eingang war deshalb der erste Schritt. Inzwischen haben die Tiere dort ungefähre Plätze, und die Navigation führt bis zu ihnen.

Nicht geprüft: ob die OSM-Lage mit der Wirklichkeit übereinstimmt. Das geht nur vor Ort.

### Vor Ort aufnehmen

Wichtig für das MVP:

- [ ] Nur ungefähr bekannte Standorte prüfen: Wellensittich, Husarenaffe, Meerschweinchen, Pudu, Streichelkral Pongoland, zweite Hirschart an den Waldgehegen
- [x] Brücke zwischen Arche und zentralem Platz (way/105928464, way/480367804): freigegeben nach Auskunft des Projektinhabers
- [ ] Besuchereingänge von Aquarium/Terrarium, Koala-Haus, Elefantentempel und Giraffenhaus: Stimmen die Eingänge aus OSM?
- [ ] Baustelle: Welche der Wege 36328225, 36328226 und 643105876 sind offen?
- [ ] Tore im Besuchernetz: offen, saisonal oder zu? Besonders die drei zwischen Okapi, Waldgehegen und Urwalddorf
- [ ] Blickpunkte für Savannentiere und für große Gehege mit mehreren Einblicken (Menschenaffen, Elefant, Löwe, Tiger)

Danach:

- [ ] Einbahnwege in Feuerland: Pflicht oder nur Empfehlung?
- [ ] Die Zweifelsfälle aus der Tabelle unten: Dürfen Besucher dort gehen?
- [ ] Treppen: Gibt es daneben eine Rampe oder einen Aufzug? Laut Plan hat Feuerland Aufzüge, als Weg sind sie in den Daten nicht erfasst.
- [ ] GPS-Genauigkeit unter Bäumen und an der Halle

## 1. Wege im Zoogelände

Zugeschnitten auf Relation [9721039](https://www.openstreetmap.org/relation/9721039). 9 Ways wurden an der Grenze gekürzt.

**254 Wege mit 9.221 m**, dazu 6 begehbare Flächen (`area=yes` oder Multipolygon). Flächen zählen nicht zur Länge, ihr Umriss verbindet aber Wege.

| Einstufung | Wege | Meter |
| --- | --- | --- |
| visitor | 215 | 6.922 |
| doubtful | 10 | 203 |
| blocked | 29 | 2.096 |

- **besucher**: Fußweg, Pfad oder Treppe ohne Sperrung
- **zweifel**: `service`/`track` ohne `access`, oder gesperrt mit Ausnahme für Fußgänger
- **gesperrt**: `access` oder `foot` = `private`/`no`

### highway

| highway | Wege | Meter |
| --- | --- | --- |
| `footway` | 194 | 6.820 |
| `service` | 37 | 2.243 |
| `steps` | 20 | 100 |
| `track` | 1 | 52 |
| `path` | 2 | 6 |

### access

| access | Wege | Meter |
| --- | --- | --- |
| `(ohne)` | 223 | 7.067 |
| `private` | 19 | 1.595 |
| `no` | 12 | 558 |

### Treppen und Einbahn (nur Besucherwege)

- Treppen: 20 (100 m), davon 15 mit Stufenzahl
- `oneway=yes`: 32 (1.142 m), davon 13 in Gondwanaland

### Zweifelsfälle

| Way | highway | access | foot | Meter |
| --- | --- | --- | --- | --- |
| [107684845](https://www.openstreetmap.org/way/107684845) | service | private | permissive | 52 |
| [760560296](https://www.openstreetmap.org/way/760560296) | service | – | – | 33 |
| [139726605](https://www.openstreetmap.org/way/139726605) | service | – | – | 29 |
| [107684848](https://www.openstreetmap.org/way/107684848) | service | – | – | 23 |
| [22376939](https://www.openstreetmap.org/way/22376939) | service | – | – | 21 |
| [107684827](https://www.openstreetmap.org/way/107684827) | service | – | – | 16 |
| [105928464](https://www.openstreetmap.org/way/105928464) | service | – | – | 14 |
| [107684840](https://www.openstreetmap.org/way/107684840) | service | – | – | 9 |
| [295732338](https://www.openstreetmap.org/way/295732338) | service | private | yes | 5 |
| [480367804](https://www.openstreetmap.org/way/480367804) | service | – | – | 2 |

## 2. Zusammenhang

| Netz | Komponenten | größte (m) | Anteil |
| --- | --- | --- | --- |
| visitor | 3 | 6.881 | 99,4 % |
| withDoubtful | 5 | 7.022 | 98,6 % |
| all | 5 | 9.069 | 98,4 % |

Der Haupteingang (Node [2419480991](https://www.openstreetmap.org/node/2419480991)) liegt in Komponente 1 des Besuchernetzes.

### Inseln im Besuchernetz

| Nr. | Wege | Meter | Abstand zum Hauptnetz | über Zweifelsfall verbunden | Ort |
| --- | --- | --- | --- | --- | --- |
| 2 | [125890568](https://www.openstreetmap.org/way/125890568) (–), [125890573](https://www.openstreetmap.org/way/125890573) (–) | 32 | 19,2 m | nein | 51.34984, 12.37215 |
| 3 | [89820590](https://www.openstreetmap.org/way/89820590) (–) | 9 | 19,8 m | nein | 51.34930, 12.36713 |

### Verdächtige Lücken

Wegende, das näher als 5 m an einem anderen Weg liegt, wobei die Strecke im Netz länger als 25 m ist oder fehlt. 39 Wegenden geprüft, 1 auffällig, davon 0 Ende an Ende.

| Node | Weg | nächster Weg | Ende an Ende | Abstand | Strecke im Netz | Ort |
| --- | --- | --- | --- | --- | --- | --- |
| [7105055190](https://www.openstreetmap.org/node/7105055190) | [760560308](https://www.openstreetmap.org/way/760560308) (–) | [760560310](https://www.openstreetmap.org/way/760560310) (–) | nein | 1,4 m | 32 m | 51.35080, 12.37204 |

### Kreuzungen ohne gemeinsamen Punkt

1 Schnitte, davon 1 auf derselben Ebene (verdächtig). Verschiedene Ebenen sind Brücken oder Tunnel und in Ordnung.

| Weg | Weg | Ort |
| --- | --- | --- |
| [663451497](https://www.openstreetmap.org/way/663451497) (–) | [663451498](https://www.openstreetmap.org/way/663451498) (name=Rundweg Gondwanaland, tunnel=building_passage, level=0) | 51.35013, 12.37105 |

### Einbahn: Erreichbarkeit vom Haupteingang

Knoten der Hauptkomponente: 919. Mit Einbahnregeln vom Eingang nicht erreichbar: 1. Ohne Rückweg zum Eingang: 4.

- nicht erreichbar, betroffene Wege: [663451497](https://www.openstreetmap.org/way/663451497)
- kein Rückweg, betroffene Wege: [395524765](https://www.openstreetmap.org/way/395524765)

### Nur über Treppen erreichbar

10 Wege (168 m), sofern die OSM-Einbahnregeln gelten: [1559165716](https://www.openstreetmap.org/way/1559165716) (–), [1556593869](https://www.openstreetmap.org/way/1556593869) (–), [137532227](https://www.openstreetmap.org/way/137532227) (–), [760720679](https://www.openstreetmap.org/way/760720679) (level=0.5), [367701718](https://www.openstreetmap.org/way/367701718) (name=Bärenburgrundgang), [1393821229](https://www.openstreetmap.org/way/1393821229) (name=Bärenburgrundgang), [367701716](https://www.openstreetmap.org/way/367701716) (name=Bärenburgrundgang), [252047647](https://www.openstreetmap.org/way/252047647) (bridge=yes, layer=1), [360931650](https://www.openstreetmap.org/way/360931650) (name=Baumwipfelweg, bridge=yes, layer=1), [760560286](https://www.openstreetmap.org/way/760560286) (bridge=yes, layer=1, indoor=yes)

### Tore und Drehkreuze im Besuchernetz

| Node | Art | access | Ort |
| --- | --- | --- | --- |
| [2777956047](https://www.openstreetmap.org/node/2777956047) | turnstile | – | 51.34858, 12.37054 |
| [2187568784](https://www.openstreetmap.org/node/2187568784) | gate | – | 51.35114, 12.36930 |
| [2187568791](https://www.openstreetmap.org/node/2187568791) | gate | – | 51.35115, 12.36935 |
| [1237113140](https://www.openstreetmap.org/node/1237113140) | gate | – | 51.35246, 12.36535 |
| [420291867](https://www.openstreetmap.org/node/420291867) | gate | – | 51.35302, 12.36325 |
| [1237113145](https://www.openstreetmap.org/node/1237113145) | gate | – | 51.35362, 12.36437 |
| [1237113128](https://www.openstreetmap.org/node/1237113128) | gate | – | 51.35387, 12.36474 |
| [296126593](https://www.openstreetmap.org/node/296126593) | gate | – | 51.35150, 12.36760 |
| [3983731742](https://www.openstreetmap.org/node/3983731742) | turnstile | – | 51.34815, 12.37067 |

### Baustellen

| Baustelle | Name | berührte Wege |
| --- | --- | --- |
| [1580079447](https://www.openstreetmap.org/way/1580079447) | Baustelle Baufeld 2 Asiatische Inselwelten | [36328225](https://www.openstreetmap.org/way/36328225) (visitor), [36328226](https://www.openstreetmap.org/way/36328226) (visitor), [643105876](https://www.openstreetmap.org/way/643105876) (visitor) |

### Notausgänge, die als Besucherweg zählen würden

| Node | Wege |
| --- | --- |
| [7105055113](https://www.openstreetmap.org/node/7105055113) | [760560303](https://www.openstreetmap.org/way/760560303) |
| [7105055437](https://www.openstreetmap.org/node/7105055437) | [760560294](https://www.openstreetmap.org/way/760560294) |
| [7105055438](https://www.openstreetmap.org/node/7105055438) | [760560302](https://www.openstreetmap.org/way/760560302) |

## 3. Tiere: Zooplan gegen OSM

Zuordnung von Hand in `data/zoo-map-comparison.json`. Ohne Gondwanaland 58 Einträge: **40 als Tier benannt, 14 nur als Anlage, 4 fehlen**. „Bild“ heißt: im Plan nur abgebildet, die Bestimmung ist unsicher. Abstand: Gehegerand oder Punkt bis zum nächsten Besucherweg.

| Tier | Bereich | Plan | Quelle | in OSM | Objekte | Abstand | Status | Hinweis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Krallenaffen | Gründer-Garten | 1 | image | animal | [13814312](https://www.openstreetmap.org/relation/13814312), [35680289](https://www.openstreetmap.org/way/35680289) | 4 m | winter | Art im Plan nicht benannt, nur Abbildung |
| Quallen | Gründer-Garten | 2 | text | structure | [22376948](https://www.openstreetmap.org/way/22376948) | 0 m | – | Nur das Aquariumsgebäude ist erfasst |
| Fische (Aquarium) | Gründer-Garten | 2 | image | structure | [22376948](https://www.openstreetmap.org/way/22376948), [49423490](https://www.openstreetmap.org/way/49423490), [1072927395](https://www.openstreetmap.org/way/1072927395) | 0 m | – | Gebäude, Ringbecken und Panoramabecken erfasst, keine Arten |
| Krokodile/Reptilien (Terrarium) | Gründer-Garten | 3 | image | structure | [22376948](https://www.openstreetmap.org/way/22376948) | 0 m | – | Art vor Ort bestimmen |
| Koala | Gründer-Garten | 4 | text | animal | [22471868](https://www.openstreetmap.org/way/22471868) | 2 m | – | – |
| Wellensittich | Gründer-Garten | 5 | text | missing | – | – | – | Im Plan zwischen Entdeckerhaus Arche und Koala-Haus am Nordende der Lippenbären-Schlucht. Verankert am Wegknick dort |
| Lippenbär | Asien | 7 | text | animal | [35376437](https://www.openstreetmap.org/way/35376437), [35376438](https://www.openstreetmap.org/way/35376438) | 3 m | winter | – |
| Rhesusaffe | Asien | 7 | image | animal | [35376438](https://www.openstreetmap.org/way/35376438) | 3 m | winter | – |
| Loris | Asien | 9 | text | structure | [1498577952](https://www.openstreetmap.org/way/1498577952) | 3 m | winter | OSM nennt die Anlage, keine Arten |
| Schneeleopard | Asien | 30 | text | animal | [361511168](https://www.openstreetmap.org/way/361511168) | 0 m | – | – |
| Roter Panda | Asien | 30 | text | animal | [558800980](https://www.openstreetmap.org/way/558800980) | 1 m | – | – |
| Gänsegeier | Asien | 31 | image | animal | [35769983](https://www.openstreetmap.org/way/35769983) | 1 m | – | Geier im Plan nur abgebildet, Artname aus OSM |
| Pfau | Asien | 31 | image | structure | [35769982](https://www.openstreetmap.org/way/35769982) | 0 m | – | Im Plan nur abgebildet, in der Voliere neben den Geiern. OSM kennt die Voliere ohne Arten |
| Asiatischer Elefant | Asien | 32 | text | animal | [22471874](https://www.openstreetmap.org/way/22471874) | 0 m | – | – |
| Schuppentier | Asien | 32 | text | structure | [22471872](https://www.openstreetmap.org/way/22471872) | 0 m | – | Lebt im Elefantentempel, nur das Gebäude ist erfasst |
| Anoa | Asien | 33 | text | animal | [35398299](https://www.openstreetmap.org/way/35398299) | 6 m | rebuilding | – |
| Pustelschwein | Asien | 33 | text | animal | [35398290](https://www.openstreetmap.org/way/35398290) | 7 m | rebuilding | – |
| Wildpferd | Asien | 34 | text | animal | [35398311](https://www.openstreetmap.org/way/35398311) | 3 m | rebuilding | – |
| Amurtiger | Asien | 36 | text | animal | [35372916](https://www.openstreetmap.org/way/35372916), [1512377221](https://www.openstreetmap.org/way/1512377221) | 0 m | – | – |
| Amurleopard | Asien | 37 | text | animal | [295570551](https://www.openstreetmap.org/way/295570551), [295570552](https://www.openstreetmap.org/way/295570552) | 1 m | – | – |
| Gorilla | Pongoland | 39 | text | animal | [22471859](https://www.openstreetmap.org/way/22471859) | 2 m | – | – |
| Schimpanse | Pongoland | 39 | text | animal | [22471852](https://www.openstreetmap.org/way/22471852), [22471862](https://www.openstreetmap.org/way/22471862) | 2 m | – | – |
| Bonobo | Pongoland | 39 | text | animal | [22471857](https://www.openstreetmap.org/way/22471857) | 5 m | – | – |
| Orang-Utan | Pongoland | 39 | text | animal | [22471855](https://www.openstreetmap.org/way/22471855) | 2 m | – | – |
| Tiere im Streichelkral Pongoland | Pongoland | 40 | text | missing | – | – | – | Im Plan Teil des Urwalddorfs. Verankert am Weg durch das Dorf |
| Leierhirsch | Afrika | 41 | image | animal | [35680864](https://www.openstreetmap.org/way/35680864) | 4 m | rebuilding | Hirsch im Plan nur abgebildet, Artname aus OSM |
| Weißnackenkranich | Afrika | 41 | image | animal | [35680865](https://www.openstreetmap.org/way/35680865) | 4 m | rebuilding | Kranich im Plan nur abgebildet, Artname aus OSM |
| Weitere Hirschart (Waldgehege) | Afrika | 41 | image | structure | [35680859](https://www.openstreetmap.org/way/35680859) | 3 m | rebuilding | Im Plan das nördlichste Waldgehege, passt zum namenlosen Gehege in OSM. Art unklar, der Abbildung nach vielleicht Schopfhirsch |
| Okapi | Afrika | 42 | text | animal | [35164022](https://www.openstreetmap.org/way/35164022) | 2 m | winter | – |
| Giraffe | Afrika | 43 | text | animal | [22471837](https://www.openstreetmap.org/way/22471837), [5974837585](https://www.openstreetmap.org/node/5974837585) | 0 m | – | – |
| Flamingo (Afrika) | Afrika | 43 | image | animal | [4988782425](https://www.openstreetmap.org/node/4988782425) | 12 m | – | In OSM als Zwergflamingo |
| Zebra | Afrika | 44 | image | animal | [5974769290](https://www.openstreetmap.org/node/5974769290) | 35 m | winter | In OSM als Grevy-Zebra |
| Säbelantilope | Afrika | 44 | image | animal | [13821063349](https://www.openstreetmap.org/node/13821063349) | 55 m | winter | Artname aus OSM |
| Löwe | Afrika | 45 | text | animal | [22471850](https://www.openstreetmap.org/way/22471850) | 2 m | – | – |
| Erdmännchen | Afrika | 46 | text | animal | [22471847](https://www.openstreetmap.org/way/22471847) | 4 m | – | – |
| Hyäne | Afrika | 47 | text | animal | [22471844](https://www.openstreetmap.org/way/22471844) | 3 m | – | – |
| Ziegen (Streichelkral Kiwara-Dorf) | Afrika | 48 | image | structure | [5974713289](https://www.openstreetmap.org/node/5974713289) | 6 m | – | OSM kennt nur ein "Streichelgehege" ohne Tierart |
| Thomsongazelle | Afrika | 50 | image | animal | [13823198951](https://www.openstreetmap.org/node/13823198951) | 61 m | winter | Gazelle im Plan nur abgebildet, Artname aus OSM |
| Spitzmaulnashorn | Afrika | 50 | text | animal | [503762056](https://www.openstreetmap.org/way/503762056), [1512377219](https://www.openstreetmap.org/way/1512377219) | 1 m | winter | – |
| Gepard | Afrika | 50 | text | animal | [503762056](https://www.openstreetmap.org/way/503762056) | 2 m | winter | OSM: gemeinsames Gehege mit dem Nashorn |
| Husarenaffe | Afrika | 50 | text | missing | – | – | winter | Im Plan am Ostende der Kiwara-Kopje zwischen Stachelschwein und Lama. Verankert am Weg dort |
| Stachelschwein | Afrika | 51 | text | animal | [503762057](https://www.openstreetmap.org/way/503762057) | 2 m | winter | – |
| Lama | Südamerika | 52 | text | animal | [558800979](https://www.openstreetmap.org/way/558800979) | 5 m | – | – |
| Aras (Amazonien) | Südamerika | 53 | image | structure | [1360589172](https://www.openstreetmap.org/way/1360589172) | 0 m | winter | OSM nennt die Voliere, keine Arten |
| Meerschweinchen | Südamerika | 55 | text | missing | – | – | winter | Im Plan zwischen Hacienda Las Casas und Pantanal. Verankert am Wegende bei der Hacienda |
| Capybara | Südamerika | 56 | text | animal | [1056923373](https://www.openstreetmap.org/way/1056923373) | 1 m | – | – |
| Chaco-Pekari | Südamerika | 56 | image | animal | [1056923374](https://www.openstreetmap.org/way/1056923374) | 2 m | – | Pekari im Plan nur abgebildet, Artname aus OSM |
| Mähnenwolf | Südamerika | 57 | text | animal | [1056923372](https://www.openstreetmap.org/way/1056923372) | 1 m | – | – |
| Großer Ameisenbär | Südamerika | 57 | image | animal | [1056923372](https://www.openstreetmap.org/way/1056923372) | 1 m | – | – |
| Guanako | Südamerika | 57 | image | animal | [1056923371](https://www.openstreetmap.org/way/1056923371) | 3 m | – | – |
| Nandu | Südamerika | 57 | image | animal | [1056923371](https://www.openstreetmap.org/way/1056923371) | 3 m | – | In OSM als Darwin-Nandu |
| Humboldtpinguin | Südamerika | 59 | text | animal | [1558483502](https://www.openstreetmap.org/way/1558483502) | 0 m | – | – |
| Seevögel/Pelikan (Feuerland) | Südamerika | 59 | text | structure | [1376676856](https://www.openstreetmap.org/way/1376676856) | 0 m | – | OSM kennt die Küstenvoliere ohne Arten |
| Pudu | Südamerika | 61 | text | structure | [1376676854](https://www.openstreetmap.org/way/1376676854) | 1 m | – | Im Plan an der Südspitze von Feuerland, passt zu einem Gehege, das in OSM widersprüchlich als Papagei/Mähnenrobbe erfasst ist. Laut Zoo-Meldung vom Dezember 2026 eröffnet |
| Truthahngeier | Südamerika | – | news | structure | [1376676854](https://www.openstreetmap.org/way/1376676854) | 1 m | – | Nicht im Plan. Laut Zoo-Meldung vom Dezember 2026 zwei Tiere in der neuen Pudu-Anlage |
| Kalifornischer Seelöwe | Südamerika | 62 | text | animal | [1376676855](https://www.openstreetmap.org/way/1376676855) | 0 m | – | – |
| Ziegen (El Ranchito) | Südamerika | 65 | image | structure | [35680286](https://www.openstreetmap.org/way/35680286) | 5 m | – | Streichelzoo ohne Tierart |
| Flamingo (Südamerika) | Südamerika | 66 | text | structure | [957082048](https://www.openstreetmap.org/way/957082048), [305198649](https://www.openstreetmap.org/way/305198649) | 0 m | – | Lagune erfasst, Art nicht |

### In OSM, aber nicht im Abgleich

| Objekt | Name | species | note |
| --- | --- | --- | --- |
| [13819963380](https://www.openstreetmap.org/node/13819963380) | Kiwara-Kopje | – | – |
| [9498350303](https://www.openstreetmap.org/node/9498350303) | Pongoland | – | – |
| [13823198950](https://www.openstreetmap.org/node/13823198950) | Südafrikanischer Blauhalsstrauß | – | – |
| [49423479](https://www.openstreetmap.org/way/49423479) | Schildkröten | Cynomys ludovicianus | – |
| [364385862](https://www.openstreetmap.org/way/364385862) | Honigbienen | – | – |
| [472619773](https://www.openstreetmap.org/way/472619773) | Themenwelt Südamerika | – | – |
| [834815529](https://www.openstreetmap.org/way/834815529) | Feuerland | – | – |
| [1022905668](https://www.openstreetmap.org/way/1022905668) | Tienda de Pizote | – | – |
| [1376676853](https://www.openstreetmap.org/way/1376676853) | (ohne Namen) | – | zZ nicht belegt |
| [1512377220](https://www.openstreetmap.org/way/1512377220) | (ohne Namen) | – | – |
| [35372920](https://www.openstreetmap.org/way/35372920) | (ohne Namen) | – | – |
| [342152377](https://www.openstreetmap.org/way/342152377) | Kiwara-Savanne | – | – |
| [35398301](https://www.openstreetmap.org/way/35398301) | (ohne Namen) | – | – |
| [35398303](https://www.openstreetmap.org/way/35398303) | (ohne Namen) | – | – |
| [35398307](https://www.openstreetmap.org/way/35398307) | (ohne Namen) | – | – |
| [472913765](https://www.openstreetmap.org/way/472913765) | Skudde | Ovis ammon f. aries | – |

## 4. Gondwanaland

Halle: [760560327](https://www.openstreetmap.org/way/760560327). Darin 35 Wege (1.050 m), davon 35 Besucherwege mit Anschluss an das Hauptnetz, und 32 weitere Objekte.

| Weg | Einstufung | Merkmale | Einbahn | Meter |
| --- | --- | --- | --- | --- |
| [360931737](https://www.openstreetmap.org/way/360931737) | visitor | footway, covered=yes | – | 19 |
| [360932225](https://www.openstreetmap.org/way/360932225) | visitor | footway, covered=yes | – | 13 |
| [360932431](https://www.openstreetmap.org/way/360932431) | visitor | steps, level=0;0.5, indoor=yes | – | 2 |
| [663451497](https://www.openstreetmap.org/way/663451497) | visitor | footway, – | yes | 72 |
| [663451498](https://www.openstreetmap.org/way/663451498) | visitor | footway, name=Rundweg Gondwanaland, tunnel=building_passage, level=0 | yes | 86 |
| [663451499](https://www.openstreetmap.org/way/663451499) | visitor | footway, – | – | 50 |
| [760560285](https://www.openstreetmap.org/way/760560285) | visitor | footway, bridge=yes, layer=2 | – | Fläche |
| [760560286](https://www.openstreetmap.org/way/760560286) | visitor | footway, bridge=yes, layer=1, indoor=yes | – | Fläche |
| [760560287](https://www.openstreetmap.org/way/760560287) | visitor | footway, name=Baumwipfelpfad mit Hängebrücken, bridge=yes, layer=1 | yes | 10 |
| [760560288](https://www.openstreetmap.org/way/760560288) | visitor | footway, name=Baumwipfelpfad mit Hängebrücken, bridge=yes, layer=1 | yes | 26 |
| [760560289](https://www.openstreetmap.org/way/760560289) | visitor | footway, name=Baumwipfelpfad mit Hängebrücken, bridge=yes, layer=1 | – | 12 |
| [760560290](https://www.openstreetmap.org/way/760560290) | visitor | footway, – | – | 17 |
| [760560291](https://www.openstreetmap.org/way/760560291) | visitor | footway, name=Rundweg Gondwanaland, covered=yes | yes | 86 |
| [760560292](https://www.openstreetmap.org/way/760560292) | visitor | footway, name=Rundweg Gondwanaland, bridge=yes, layer=1, covered=yes | yes | 10 |
| [760560307](https://www.openstreetmap.org/way/760560307) | visitor | footway, – | – | 22 |
| [760560309](https://www.openstreetmap.org/way/760560309) | visitor | footway, – | – | 15 |
| [760560311](https://www.openstreetmap.org/way/760560311) | visitor | footway, bridge=yes, layer=1, covered=yes | – | 5 |
| [760560312](https://www.openstreetmap.org/way/760560312) | visitor | footway, covered=yes | – | 1 |
| [760560313](https://www.openstreetmap.org/way/760560313) | visitor | footway, covered=yes | – | 44 |
| [760560325](https://www.openstreetmap.org/way/760560325) | visitor | footway, name=Rundweg Gondwanaland, covered=yes | yes | 32 |
| [760560326](https://www.openstreetmap.org/way/760560326) | visitor | steps, – | yes | 4 |
| [760720678](https://www.openstreetmap.org/way/760720678) | visitor | steps, level=0.5;1, indoor=yes | – | 3 |
| [760720679](https://www.openstreetmap.org/way/760720679) | visitor | footway, level=0.5 | – | 2 |
| [1346857284](https://www.openstreetmap.org/way/1346857284) | visitor | footway, – | – | 16 |
| [1393820842](https://www.openstreetmap.org/way/1393820842) | visitor | footway, name=Rundweg Gondwanaland, covered=yes | yes | 54 |
| [1393820846](https://www.openstreetmap.org/way/1393820846) | visitor | footway, name=Rundweg Gondwanaland, covered=yes | yes | 29 |
| [1393820847](https://www.openstreetmap.org/way/1393820847) | visitor | footway, name=Rundweg Gondwanaland, covered=yes | yes | 5 |
| [360931469](https://www.openstreetmap.org/way/360931469) | visitor | footway, name=Rundweg Gondwanaland, covered=yes | yes | 331 |
| [360931650](https://www.openstreetmap.org/way/360931650) | visitor | footway, name=Baumwipfelweg, bridge=yes, layer=1 | yes | 28 |
| [760560303](https://www.openstreetmap.org/way/760560303) | visitor | footway, – | – | 10 |
| [760560308](https://www.openstreetmap.org/way/760560308) | visitor | footway, – | – | 9 |
| [760560282](https://www.openstreetmap.org/way/760560282) | visitor | footway, – | – | 10 |
| [760560294](https://www.openstreetmap.org/way/760560294) | visitor | footway, level=-1, indoor=yes | – | 15 |
| [760560302](https://www.openstreetmap.org/way/760560302) | visitor | footway, – | – | 6 |
| [760560310](https://www.openstreetmap.org/way/760560310) | visitor | footway, – | – | 4 |

Benannte Objekte in der Halle: Marché Bambus-Bar ([1826305580](https://www.openstreetmap.org/node/1826305580)), Gondwanaland ([13821063348](https://www.openstreetmap.org/node/13821063348)), Totenkopfaffeninsel ([760560323](https://www.openstreetmap.org/way/760560323)), Vulkanstollen ([760720674](https://www.openstreetmap.org/way/760720674)), Afrikanische Rundhütten ([760560283](https://www.openstreetmap.org/way/760560283)), Gamanil ([10533595](https://www.openstreetmap.org/relation/10533595)).

Tiere laut Plan in der Halle: Nachtaktive Tiere (Vulkanstollen) (missing), Faultier (missing), Riesenotter (missing), Ozelot (missing), Kronenmaki (missing), Strahlenschildkröte (missing), Kirk-Dikdik (missing), Eulenkopfmeerkatze (missing), Zwergflusspferd (missing), Dianameerkatze (missing), Fischkatze (missing), Hornvogel (missing), Zwergotter (missing), Braune Landschildkröte (missing), Sunda-Gavial (missing), Komodowaran (missing), Schabrackentapir (missing), Affen der Tropischen Affeninsel (structure).
