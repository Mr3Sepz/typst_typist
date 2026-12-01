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

- **Öffnen** lädt eine vorhandene `.typ`-Datei. Klick in einen Absatz oder eine Überschrift, um direkt zu schreiben. Textformatierung, Absatzstile und Listen stehen unter **Start**.
- Klick auf eine Aufgabe oder einen anderen Typst-Block, um Textfelder und einfache Parameter unter **Eigenschaften** zu bearbeiten. Mit dem Kopierknopf am Block kannst du eine bestehende Aufgabe im selben Layout duplizieren.
- Zieh Blöcke am Griff an eine andere Position oder verwende die Pfeile. Bei unterstützten `grid`-, `table`- und `stack`-Aufrufen lassen sich auch direkt übergebene Zellen verschieben.
- Zieh Bilder auf das Blatt oder wähle sie über **Bild**. Beim Speichern legt Typst Typist die eingefügten Bilder im Ordner `typist-assets` neben der Datei ab. Gib diesen Ordner mit dem Dokument weiter.
- Unter **Einfügen** findest du Aufgaben mit Punkten, Antwortlinien, ein Karofeld, Merkkästen, ausblendbare Lösungen und Seitenumbrüche. Unter **Layout** kannst du einfache Seiteneinstellungen ändern.
- Unter **Quellcode** kannst du jederzeit die vollständige Typst-Datei bearbeiten. **PDF exportieren** verwendet denselben Typst-Compiler wie die Vorschau.

Texte und unterstützte Parameter in vorhandenen Funktionsaufrufen werden im Quellcode an ihrer jeweiligen Stelle geändert. Typst-Regeln, Importe und benutzerdefinierte Funktionen bleiben Teil des Dokuments. Für Funktionslogik, berechnete Inhalte und komplexe Layoutwerte steht der Quellcode zur Verfügung.

Lokale Importe und Grafiken werden relativ zur Typst-Datei geladen. Bei einem Projekt mit einem größeren Wurzelordner wähle **Layout → Projektordner**. Beim Speichern in einen anderen Ordner musst du externe Projektdateien wie Vorlagen, Schriften und eigene Grafiken mitnehmen. Der Typst-Compiler lädt referenzierte Typst-Pakete bei Bedarf aus dem Paketregister.

## Typst-Bausteine für Menschen und KI

Die öffentlich nutzbaren Bausteine für Arbeitsblätter stehen in [templates/unterricht.typ](templates/unterricht.typ). Die [Funktionsdokumentation](templates/README.md) beschreibt die Parameter. [templates/beispiel.typ](templates/beispiel.typ) ist ein vollständiges Arbeitsblatt zum Ausprobieren. Zum Generieren neuer Materialien mit einer KI kannst du diese drei Dateien als Referenzen angeben.
