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
| `auswahl` | Frage, beliebig viele `wahlantwort`-Aufrufe, `anzeigen: false` | Ankreuzaufgabe mit optional markierten Lösungen |
| `lueckentext` | Textteile und `luecke`-Aufrufe, `anzeigen: false` | Lückentext mit optional sichtbaren Antworten |
| `unterrichtstabelle` | `spalten`, Zellen in Lesereihenfolge | Tabelle mit Kopfzeile für Wörter, Messwerte und weitere Daten |
| `koordinatengitter` | `spalten: 12`, `zeilen: 8`, `groesse: 6mm` | Karofeld mit x- und y-Achse und Ursprung |
| `notenlinien` | `systeme`, `linienabstand`, `systemabstand`, `takte` | Fünflinige Notensysteme mit optionalen Taktstrichen |

Titel und Inhalte sind Typst-Markup. Verwende `[Inhalt]` für Text mit Formatierungen, Aufzählungen oder Formeln. Stelle `spalten` und `groesse` so ein, dass das Raster in die Satzbreite passt. Das [vollständige Beispiel](beispiel.typ) zeigt die Bausteine im Kontext.

Der Editor verwendet für neu eingefügte Bausteine dieselben Definitionen mit dem Namenspräfix `typist-` im Dokument. Eine so erstellte `.typ`-Datei enthält ihre Unterrichtsbausteine bereits.

## Weitere Unterrichtsbausteine

```typst
#import "unterricht.typ": auswahl, wahlantwort, lueckentext, luecke, unterrichtstabelle, koordinatengitter, notenlinien

#auswahl(anzeigen: false,
  [Welches Material leitet Strom?],
  wahlantwort(richtig: true)[Kupfer],
  wahlantwort[Holz],
)

#lueckentext([Wir üben ], luecke(breite: 24mm)[heute], [ gemeinsam.])
#unterrichtstabelle(spalten: 3, [Versuch], [Messwert], [Einheit], [1], [], [])
#koordinatengitter(spalten: 10, zeilen: 8, groesse: 5mm)
#notenlinien(systeme: 2, takte: 4)
```

Die Auswahl orientiert sich an Ankreuz- und Lückenaufgaben in H5P und tutory, Tabellen in LibreOffice Writer, Koordinatenübungen in GeoGebra sowie der Notenlineatur in MuseScore. Die Typst-Bausteine sind für Arbeitsblätter und den PDF-Export ausgelegt. [H5P Multiple Choice](https://h5p.org/multichoice) · [tutory Lückentexte](https://faq.tutory.de/de/Editor/DigitalesAB) · [LibreOffice Writer Tabellen](https://help.libreoffice.org/latest/en-GB/text/swriter/01/TableInsertMenu.html) · [GeoGebra Koordinaten](https://www.geogebra.org/m/kg5yezha) · [MuseScore Notensysteme](https://handbook.musescore.org/notation/instruments-staves-and-systems/staff-part-properties)
