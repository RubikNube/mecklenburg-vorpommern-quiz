# Mecklenburg-Vorpommern Quiz

Das Mecklenburg-Vorpommern Quiz ist ein deutschsprachiges Kartenquiz. Auf der Karte suchst du Landkreise und kreisfreie Städte, Städte, Inseln, Seen, Flüsse, Schutzgebiete und Sehenswürdigkeiten. Der MV-Mix verbindet alle sieben Kartenthemen in einer Runde. In eigenen Quizrunden ordnest du Verwaltungssitze zu oder erkennst Sehenswürdigkeiten auf Fotos.

Im Lernmodus blendest du die Kartenebenen einzeln ein. Wähle einen markierten Ort, um seine Infokarte zu öffnen. Die Infokarte zeigt ein Foto oder Stadtwappen, eine Kurzbeschreibung und einen Wikipedia-Link.

Vergrößere die Karte mit dem Mausrad oder mit zwei Fingern. Mit Tab wechselst du zwischen Punkten und Flächen. Wähle einen Punkt oder eine Fläche mit Enter oder der Leertaste aus. Mit Plus und Minus änderst du die Vergrößerung. Mit den Pfeiltasten verschiebst du die Karte. Mit Pos1 setzt du den Ausschnitt zurück.

Nach einer Runde kannst du falsch beantwortete Fragen sofort wiederholen. Unter **Fehler korrigieren** findest du offene Fragen aus allen Themen. Beantworte eine offene Frage in zwei Runden hintereinander richtig, um sie abzuschließen.

Oben im Menü wählst du das Farbschema **System**, **Hell** oder **Dunkel**. Standardmäßig folgt die App deinem Gerät. Der Browser merkt sich deine Auswahl auch für das Offline-Spiel.

Das Quiz speichert Rekorde pro Thema und Fragenanzahl. Deine Rekorde, offenen Fragen und gewählten Kartenebenen liegen im Browser.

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

## Quellen und Lizenz

Die Spielsteuerung, der Kartenzoom und die Grundlage der PWA basieren auf [BayernQuiz](https://github.com/RubikNube/BayernQuiz) (`944fc5d`). Der Anwendungscode steht unter [GPL-3.0-or-later](LICENSE).

Verwaltungsgrenzen und Inseln stammen aus den Digitalen Verwaltungsgrenzen MV, ©GeoBasis-DE/MV/CC BY 4.0 (Quelle verändert). Die vereinfachten Gewässer stammen von © OpenStreetMap-Mitwirkenden und stehen unter ODbL 1.0. Die vollständigen Quellen, Urheber und jeweiligen Bildlizenzen stehen in [Quellen und Bildnachweise](assets/QUELLEN.txt).
