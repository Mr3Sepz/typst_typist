# Typst Typist

Typst Typist ist ein lokaler Desktop-Editor für Typst-Dokumente, mit Werkzeugen für Arbeitsblätter und einer PDF-Vorschau. Das Dokument wird als gewöhnliche `.typ`-Datei gespeichert und lässt sich auch in anderen Typst-Editoren weiterverwenden.

## Starten

Voraussetzung ist Node.js ab 22.12. Typst wird mitgeliefert.

```sh
npm ci
npm start
```

`npm test` prüft unter anderem die Erhaltung des Quellcodes und die Typst-Kompilierung. `npm run package` baut ein Paket für das eigene Betriebssystem. Der [Build-Workflow](.github/workflows/build.yml) erzeugt unter [Actions](https://github.com/Mr3Sepz/typst_typist/actions/workflows/build.yml) AppImages für Linux, DMGs für macOS (Intel und Apple Silicon) und ein Windows-Installationsprogramm. Die Pakete sind unsigniert.

## Dokument bearbeiten

- **Öffnen** lädt eine vorhandene `.typ`-Datei. Klick auf Text in der gesetzten Dokumentseite, um ihn dort zu bearbeiten. Die Vorschau wird beim Tippen neu gesetzt. Unter **Start** findest du die Textformatierung.
- Zoome mit **Strg/Cmd + Mausrad**, der Trackpad-Geste oder **Strg/Cmd + Plus/Minus**. **Strg/Cmd + 0** stellt die passende Breite wieder her.
- Klick auf ein Bild, um es auszuwählen oder zu ersetzen. Der Griff unten rechts skaliert das Bild proportional. Zieh es auf die gewünschte Seite oder wähle **Auf Seite …**. Am Rand scrollt die Ansicht beim Ziehen weiter. Legst du ein Bild auf einem zweiten Bild desselben Rasters ab, tauschen beide die Plätze.
- Aktiviere **Layout → Zellen tauschen**. Zieh einen Griff auf eine andere Zelle desselben Rasters, um den Inhalt der beiden Zellen zu vertauschen. Ein erneuter Klick auf **Zellen tauschen** bringt dich zur Texteingabe zurück.
- Zieh Bilddateien auf die erste Seite eines normal gesetzten Dokuments, um sie an der Abwurfstelle zu platzieren. Auf weiteren Seiten oder bei expliziten `page`-Aufrufen werden Bilder als Blöcke eingefügt. Beim Speichern legt Typst Typist neue und ersetzte Bilder in `typist-assets` neben der Datei ab. Gib diesen Ordner mit dem Dokument weiter.
- **Seitenleiste** öffnet die Blöcke und ihre Eigenschaften. Hier kannst du unter anderem Blöcke duplizieren, Layoutwerte ändern und bestehende Aufgaben umordnen. Unter **Einfügen** findest du Unterrichtsbausteine wie Aufgaben, Antwortlinien und ausblendbare Lösungen.
- **Einfügen → Unterrichtswerkzeuge** bietet Ankreuzaufgaben, Lückentexte, Tabellen, Vokabel- und Messwerttabellen, Koordinatengitter und Notenlinien. Lösungen kannst du für die Druckfassung anzeigen. Tabellenzellen lassen sich über **Eigenschaften → Tabelle bearbeiten** auch dann ausfüllen, wenn sie noch leer sind.
- Unter **Quellcode** kannst du jederzeit die vollständige Typst-Datei bearbeiten. **PDF exportieren** verwendet denselben Typst-Compiler wie die Vorschau.

Die direkte Bearbeitung ist für Textstellen und Bildaufrufe verfügbar, die der Editor eindeutig der geöffneten Datei zuordnen kann. Für berechnete Inhalte, importierte Vorlagen und Funktionslogik stehen die Seitenleiste und der Quellcode zur Verfügung.

Lokale Importe und Grafiken werden relativ zur Typst-Datei geladen. Bei einem Projekt mit einem größeren Wurzelordner wähle **Layout → Projektordner**. Beim Speichern in einen anderen Ordner musst du externe Projektdateien wie Vorlagen, Schriften und eigene Grafiken mitnehmen. Der Typst-Compiler lädt referenzierte Typst-Pakete bei Bedarf aus dem Paketregister.

## Typst-Bausteine für Menschen und KI

Die öffentlich nutzbaren Bausteine für Arbeitsblätter stehen in [templates/unterricht.typ](templates/unterricht.typ). Die [Funktionsdokumentation](templates/README.md) beschreibt die Parameter. [templates/beispiel.typ](templates/beispiel.typ) ist ein vollständiges Arbeitsblatt zum Ausprobieren. Zum Generieren neuer Materialien mit einer KI kannst du diese drei Dateien als Referenzen angeben.
