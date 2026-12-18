# Mecklenburg-Vorpommern Quiz

Das Mecklenburg-Vorpommern Quiz ist ein deutschsprachiges Kartenquiz. Auf der Karte suchst du Landkreise und kreisfreie Städte, Städte, Inseln, Seen, Flüsse, Schutzgebiete, Sehenswürdigkeiten und die Gebiete der 27 Wasser- und Bodenverbände. Der MV-Mix zieht Fragen aus acht Kartenthemen. Ab acht Fragen kommt jedes Thema vor. In eigenen Quizrunden ordnest du Verwaltungssitze zu oder erkennst Sehenswürdigkeiten auf Fotos.

Im Lernmodus blendest du die Kartenebenen einzeln ein. Wähle einen markierten Ort, um seine Infokarte zu öffnen. Die Infokarte zeigt ein Foto oder Stadtwappen, eine Kurzbeschreibung und einen Wikipedia-Link. Bei den Wasser- und Bodenverbänden siehst du eine Übersichtskarte, die Geschäftsstelle, die Fläche und einen Link zum Verband. Die Verbandsgebiete und die Landkreise lassen sich abwechselnd einblenden.

Vergrößere die Karte mit dem Mausrad oder mit zwei Fingern. Mit Tab wechselst du zwischen Punkten und Flächen. Wähle einen Punkt oder eine Fläche mit Enter oder der Leertaste aus. Mit Plus und Minus änderst du die Vergrößerung. Mit den Pfeiltasten verschiebst du die Karte. Mit Pos1 setzt du den Ausschnitt zurück.

Nach einer Runde kannst du falsch beantwortete Fragen sofort wiederholen. Unter **Fehler korrigieren** findest du offene Fragen aus allen Themen. Beantworte eine offene Frage in zwei Runden hintereinander richtig, um sie abzuschließen.

Oben im Menü wählst du das Farbschema **System**, **Hell** oder **Dunkel**. Standardmäßig folgt die App deinem Gerät. Der Browser merkt sich deine Auswahl auch für das Offline-Spiel.

Das Quiz speichert Rekorde pro Thema und Fragenanzahl. Deine Rekorde, offenen Fragen und gewählten Kartenebenen liegen im Browser.

## Quiz teilen

Wähle ein Quizthema und drücke **Link kopieren**. Du kannst auch die Adresse aus dem Browser teilen. Mit `#quiz=wbv` am Ende der Adresse öffnet sich zum Beispiel [Wasser- und Bodenverbände](http://localhost:8000/#quiz=wbv) mit sieben Fragen. Die Runde beginnt erst mit **Quiz starten**.

Der Link enthält nur das Thema. Deine Fragenanzahl, Rekorde und Fehler bleiben bei dir. Für **Lernen** und **Fehler korrigieren** gibt es keinen eigenen Quiz-Link.

## Lokal starten

Du brauchst Node.js ab Version 22 und Python 3. Das Quiz hat keine npm-Abhängigkeiten.

```sh
npm run build
npm run serve:dist
```

Öffne [localhost:8000](http://localhost:8000/). Du kannst `dist/` auch unter einem Unterpfad auf einem statischen Webserver bereitstellen.

Beim ersten Besuch über HTTPS oder localhost lädt die App ihren Offline-Cache. Sobald **Offline verfügbar** erscheint, kannst du ohne Verbindung spielen. Wenn dein Browser die Installation unterstützt, wähle **App installieren**.

```sh
npm test
npm run test:browser
```

Für den Browser-Test brauchst du einen aktuellen Build und Chromium im Suchpfad. Mit `CHROMIUM` kannst du den Pfad zu Chromium angeben. Der Test startet einen temporären lokalen Server. Er verwendet ein eigenes Browserprofil.

## Daten aktualisieren

Das MV-Paket von [Revistide](https://github.com/RubikNube/Revistide) liefert den Katalog, die Kartengeometrie und 113 Fotos und Wappen. Der Stand ist `cffc093`. Das SVG verwendet ETRS89 / UTM Zone 33N. Die Paket-IDs verbinden Karte, Fragen und Medien.

```sh
python3 scripts/import-mv.py ../Revistide/server/data/packages/mv.zip
npm test
npm run build
```

Das Skript prüft, ob die Einträge im Katalog zu den Kartenformen und Dateien passen. Dann aktualisiert es die Daten der App. Der reguläre Build verwendet die mitgelieferten Daten.

### Wasser- und Bodenverbände

Die Verbandsgebiete liegen separat vom Revistide-Paket in `src/data/wbv.js` und `src/data/wbv.svg`. Nur der Neuimport benötigt NumPy und Shapely ab 2.1 mit GEOS ab 3.12. Gleiche vor dem Import die Geschäftsstellen im Skript mit der PDF auf der [Verbandsübersicht](https://wbv-mv.de/uebersicht.html) ab.

```sh
curl -fLsS 'https://watergis-wms.cismet.de/services/wfs?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=app:WBV-Gebiete' -o /tmp/wbv.gml
curl -fLsS https://wbv-mv.de/uebersicht.html -o /tmp/wbv.html
python3 scripts/import-wbv.py /tmp/wbv.gml /tmp/wbv.html
```

Die [Verbandsgebiete](https://www.umweltkarten.mv-regierung.de/meta/fisg_ezg_wbv.pdf) stammen aus dem FIS Gewässer, © LUNG MV, Abruf 18.12.2026. Die Daten und die vereinfachte Verbandskarte stehen unter [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).

## Quellen und Lizenz

Die Spielsteuerung, der Kartenzoom und die Grundlage der PWA basieren auf [BayernQuiz](https://github.com/RubikNube/BayernQuiz) (`944fc5d`). Der Anwendungscode steht unter [GPL-3.0-or-later](LICENSE).

Verwaltungsgrenzen und Inseln stammen aus den Digitalen Verwaltungsgrenzen MV, ©GeoBasis-DE/MV/CC BY 4.0 (Quelle verändert). Die vereinfachten Gewässer stammen von © OpenStreetMap-Mitwirkenden und stehen unter ODbL 1.0. Die vollständigen Quellen, Urheber und jeweiligen Bildlizenzen stehen in [Quellen und Bildnachweise](assets/QUELLEN.txt).
