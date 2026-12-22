#let data = json(bytes(sys.inputs.data))
#let ink = rgb("#13201a")
#let muted = rgb("#55635b")
#let line-color = rgb("#d5dbd2")
#let mark = ```<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 36"><rect width="44" height="36" rx="9" fill="#13201a"/><path transform="translate(8 8.7) scale(.78)" fill="#ffd11a" d="M10.6 1h7.1l-3.1 10H7.2zM19.7 1h7.1l-2.7 10h-7.5zM28.8 1H35l-2.4 10h-6.5zM6.6 13H14l-3.1 10H2.9zM16 13h7.5l-2.7 10h-7.9zM25.5 13h6.6l-2.4 10h-6.9z"/></svg>```.text

#let doc(title, number, body) = {
  set document(title: title + " " + number, author: data.company.name)
  set page(
    paper: "a4",
    margin: (x: 22mm, top: 20mm, bottom: 24mm),
    footer: [
      #set text(8pt, fill: muted)
      #line(length: 100%, stroke: 0.5pt + line-color)
      #data.company.name (fiktiv), #data.company.street, #data.company.town #h(1fr) #number, Seite #context counter(page).display("1 / 1", both: true) \
      Portfolio-Projekt: Firma, Produkte und Preise sind erfunden. Dieses Dokument begründet keine echten Verpflichtungen.
    ],
  )
  set text(font: "Instrument Sans", size: 10pt, lang: "de", fill: ink)
  set par(leading: 0.62em)
  show heading.where(level: 1): set text(20pt)
  show heading.where(level: 2): it => block(above: 1.5em, below: 0.75em, text(12pt, weight: "semibold", it.body))
  grid(columns: (auto, 1fr), column-gutter: 3mm, align: horizon, image(bytes(mark), format: "svg", height: 8mm, alt: ""), text(12pt, weight: "bold", data.company.name))
  v(7mm)
  body
}
#let facts(rows) = grid(columns: (38mm, 1fr), row-gutter: 0.65em, ..rows.map(r => (text(fill: muted, r.at(0)), r.at(1))).flatten())
