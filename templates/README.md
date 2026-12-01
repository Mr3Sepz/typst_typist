# Typst-Bausteine für Unterrichtsmaterial

Lege [unterricht.typ](unterricht.typ) neben dein Dokument und importiere die gewünschten Funktionen. Die Typst-Funktionen benötigen keine zusätzlichen Pakete.

```typst
#import "unterricht.typ": aufgabe, antwortlinien, karofeld, merkkasten, loesung
#set page(paper: "a4", margin: 20mm)
#set text(lang: "de")

= Wasser im Alltag

#aufgabe(punkte: 2)[Aufgabe 1][
  Nenne zwei Beispiele dafür, wie du zu Hause Wasser sparen kannst.
]
#antwortlinien(anzahl: 3)

#merkkasten[Merke][Ein Liter entspricht 1 000 Millilitern.]
#karofeld(spalten: 20, zeilen: 5)
#loesung(anzeigen: false)[Zum Beispiel kürzer duschen und Regenwasser sammeln.]
```

| Funktion | Parameter | Ergebnis |
| --- | --- | --- |
| `aufgabe` | Titel, Inhalt, optional `punkte` (Zahl oder `none`) | Aufgabenbox mit Überschrift und optionaler Punktzahl |
| `antwortlinien` | `anzahl: 3`, `abstand: 8mm` | Linien für handschriftliche Antworten |
| `karofeld` | `spalten: 20`, `zeilen: 5`, `groesse: 5mm` | Raster mit quadratischen Kästchen |
| `merkkasten` | Titel, Inhalt | Hervorgehobener Hinweis oder Merksatz |
| `loesung` | Inhalt, `anzeigen: false` | Lösung, die bei `true` im PDF erscheint |

Titel und Inhalte sind Typst-Markup. Verwende `[Inhalt]` für Text mit Formatierungen, Aufzählungen oder Formeln. Stelle `spalten` und `groesse` so ein, dass das Raster in die Satzbreite passt. Das [vollständige Beispiel](beispiel.typ) zeigt die Bausteine im Kontext.

Der Editor verwendet für neu eingefügte Bausteine dieselben Definitionen mit dem Namenspräfix `typist-` im Dokument. Eine so erstellte `.typ`-Datei enthält ihre Unterrichtsbausteine bereits.
