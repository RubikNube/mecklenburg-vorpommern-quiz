# Mecklenburg-Vorpommern Quiz

Ein deutschsprachiges Kartenquiz für Mecklenburg-Vorpommern. Spiele zu Landkreisen und kreisfreien Städten, Städten, Inseln, Seen, Flüssen, Schutzgebieten und Sehenswürdigkeiten. Dazu kommen ein Quiz zu den Verwaltungssitzen, ein Bilderquiz und der MV-Mix mit allen sieben Kartenthemen.

Im Lernmodus lassen sich die Kartenebenen einzeln einblenden. Markierte Orte öffnen eine Infokarte mit Foto oder Stadtwappen, Kurzbeschreibung und Wikipedia-Link. Mit dem Mausrad oder zwei Fingern lässt sich die Karte vergrößern. Mit der Tastatur wählst du Kartenpunkte und Flächen mit Tab und Enter oder Leertaste. Plus, Minus, Pfeiltasten und Pos1 steuern den Kartenausschnitt.

Fehler einer Runde kannst du direkt wiederholen. **Fehler korrigieren** sammelt offene Fragen aus allen Themen. Zwei richtige Antworten in aufeinanderfolgenden Runden korrigieren einen gespeicherten Fehler. Rekorde werden nach Thema und Fragenanzahl gespeichert. Rekorde, offene Fragen und die Auswahl der Lernebenen liegen im Browser.

## Lokal starten

Du brauchst Node.js ab Version 22 und Python 3. Es gibt keine npm-Abhängigkeiten.

```sh
npm run build
npm run serve:dist
```

Öffne [localhost:8000](http://localhost:8000/). Der Inhalt von `dist/` kann auch auf einem statischen Webserver unter einem Unterpfad gehostet werden. Über HTTPS oder localhost lädt die App ihren Offline-Cache beim ersten Besuch. Sobald **Offline verfügbar** erscheint, funktioniert sie auch ohne Verbindung. In unterstützten Browsern kannst du sie über **App installieren** hinzufügen.

```sh
npm test
npm run test:browser
```

Der Browser-Test braucht einen aktuellen Build und Chromium im Suchpfad. Mit `CHROMIUM` kannst du den Programmpfad angeben. Der Test startet einen temporären lokalen Server und verwendet ein eigenes Browserprofil.

## Daten aktualisieren

Katalog, Geometrie und 113 Fotos und Wappen stammen aus dem MV-Paket von [Revistide](https://github.com/RubikNube/Revistide), Stand `cffc093`. Das SVG verwendet ETRS89 / UTM Zone 33N. Die bestehenden Paket-IDs verbinden Karte, Fragen und Medien.

```sh
python3 scripts/import-mv.py ../Revistide/server/data/packages/mv.zip
npm test
npm run build
```

Das Skript prüft die Zuordnung von Katalog, Kartenformen und Dateien, bevor es die App-Daten aktualisiert. Der reguläre App-Build verwendet die mitgelieferten Daten.

## Quellen und Lizenz

Die Spielsteuerung, Zoomfunktionen und PWA-Basis sind aus [BayernQuiz](https://github.com/RubikNube/BayernQuiz) (`944fc5d`) abgeleitet. Der Anwendungscode steht unter [GPL-3.0-or-later](LICENSE).

Verwaltungsgrenzen und Inseln stammen aus den Digitalen Verwaltungsgrenzen MV, ©GeoBasis-DE/MV/CC BY 4.0 (Quelle verändert). Die vereinfachten Gewässer stammen von © OpenStreetMap-Mitwirkenden und stehen unter ODbL 1.0. Die vollständigen Quellen, Urheber und jeweiligen Bildlizenzen stehen in [Quellen und Bildnachweise](assets/QUELLEN.txt).
