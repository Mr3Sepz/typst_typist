// Named positions for pictures moved across pages by Typst Typist.
#let typist-image-origin(id, body) = [#std.metadata(body)#std.label(id)#std.hide(body)]

#let typist-image-placement(id, number, x, y, factor, preview: none) = context {
  if std.here().page() == number {
    let source = std.query(std.label(id)).first(default: none)
    if source != none {
      let body = source.value
      if preview != none { body = std.link(preview, body) }
      let picture = std.scale(x: factor, y: factor, origin: std.top + std.left, reflow: false, body)
      std.place(std.top + std.left, dx: x, dy: y, picture)
    }
  }
}
