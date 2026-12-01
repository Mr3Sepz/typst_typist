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
