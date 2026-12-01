// Bausteine für Arbeitsblätter. Mit #import "unterricht.typ": * laden.
#let aufgabe(titel, inhalt, punkte: none) = block(
  width: 100%,
  breakable: true,
  inset: 12pt,
  radius: 5pt,
  fill: rgb("#eef5ef"),
)[
  #strong(titel)#if punkte != none [ #h(1fr) #text(size: 9pt)[#punkte P]]
  #parbreak()
  #inhalt
]

#let antwortlinien(anzahl: 3, abstand: 8mm) = block(width: 100%)[
  #for i in range(anzahl) {
    block(width: 100%, height: abstand, above: 0pt, below: 0pt,
      stroke: (bottom: 0.45pt + rgb("#9baaa1")))
  }
]

#let karofeld(spalten: 20, zeilen: 5, groesse: 5mm) = block[
  #grid(
    columns: (groesse,) * spalten,
    rows: (groesse,) * zeilen,
    stroke: 0.4pt + rgb("#aebcb1"),
    ..(none,) * (spalten * zeilen),
  )
]

#let merkkasten(titel, inhalt) = block(
  width: 100%,
  inset: 11pt,
  stroke: (left: 2pt + rgb("#39705a")),
  fill: rgb("#f4f7f5"),
)[
  #strong(titel)
  #parbreak()
  #inhalt
]

#let loesung(inhalt, anzeigen: false) = if anzeigen {
  merkkasten[ Lösung ][#inhalt]
}

#let wahlantwort(inhalt, richtig: false) = (inhalt: inhalt, richtig: richtig)
#let auswahl(frage, ..antworten, anzeigen: false) = block(width: 100%)[
  #strong(frage)
  #parbreak()
  #for antwort in antworten.pos() {
    let markiert = anzeigen and antwort.richtig
    grid(columns: (auto, 1fr), gutter: 3mm, align: top,
      box(width: 3.2mm, height: 3.2mm, stroke: 0.6pt + black, fill: if markiert { rgb("#39705a") } else { none }),
      antwort.inhalt,
    )
    v(1.7mm)
  }
]

#let luecke(antwort, breite: 24mm) = (antwort: antwort, breite: breite)
#let lueckentext(..teile, anzeigen: false) = block[
  #for teil in teile.pos() {
    if type(teil) == dictionary {
      if anzeigen { underline(teil.antwort) }
      else { box(width: teil.breite, height: 0.8em, stroke: (bottom: 0.6pt + black)) }
    } else { teil }
  }
]

#let unterrichtstabelle(spalten: 2, ..zellen) = {
  let daten = zellen.pos()
  table(
    columns: (1fr,) * spalten,
    inset: 5pt,
    stroke: 0.5pt + rgb("#acb8b0"),
    fill: (_, y) => if y == 0 { rgb("#edf3ee") },
    table.header(..daten.slice(0, spalten).map(strong)),
    ..daten.slice(spalten),
  )
}

#let koordinatengitter(spalten: 12, zeilen: 8, groesse: 6mm) = {
  let breite = spalten * groesse
  let hoehe = zeilen * groesse
  let ursprung-x = calc.floor(spalten / 2) * groesse
  let ursprung-y = calc.floor(zeilen / 2) * groesse
  block(width: breite + 5mm, height: hoehe + 5mm)[
    #place(top + left, grid(
      columns: (groesse,) * spalten, rows: (groesse,) * zeilen,
      stroke: 0.35pt + rgb("#b9c9bf"), ..(none,) * (spalten * zeilen),
    ))
    #place(top + left, dy: ursprung-y, line(length: breite, stroke: 0.8pt))
    #place(top + left, dx: ursprung-x, line(angle: 90deg, length: hoehe, stroke: 0.8pt))
    #place(top + left, dx: breite - 2mm, dy: ursprung-y - 3.8mm, text(size: 8pt)[→])
    #place(top + left, dx: ursprung-x - 1.4mm, text(size: 8pt)[↑])
    #place(top + left, dx: breite + 1mm, dy: ursprung-y - 2mm, text(size: 8pt)[#emph[x]])
    #place(top + left, dx: ursprung-x + 2.2mm, dy: 1mm, text(size: 8pt)[#emph[y]])
    #place(top + left, dx: ursprung-x + 0.8mm, dy: ursprung-y + 0.5mm, text(size: 7pt)[0])
  ]
}

#let notenlinien(systeme: 3, linienabstand: 1.75mm, systemabstand: 8mm, takte: 4) = {
  for i in range(systeme) {
    block(width: 100%, height: linienabstand * 4, below: systemabstand)[
      #for n in range(5) {
        place(top + left, dy: n * linienabstand, line(length: 100%, stroke: 0.5pt))
      }
      #if takte > 0 {
        for n in range(1, takte + 1) {
          place(top + left, dx: n / takte * 100%, line(angle: 90deg, length: 4 * linienabstand, stroke: 0.5pt))
        }
      }
    ]
  }
}
