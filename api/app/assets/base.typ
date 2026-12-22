#let data = json(bytes(sys.inputs.data))
#let petrol = rgb("#0a5156")
#let muted = rgb("#4b5f68")
#let line-color = rgb("#cfd9dc")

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
  set text(font: "Instrument Sans", size: 10pt, lang: "de", fill: rgb("#12262c"))
  set par(leading: 0.62em)
  show heading.where(level: 1): set text(20pt, fill: petrol)
  show heading.where(level: 2): it => block(above: 1.5em, below: 0.75em, text(12pt, weight: "semibold", it.body))
  text(12pt, weight: "bold", fill: petrol, data.company.name)
  v(7mm)
  body
}
#let facts(rows) = grid(columns: (38mm, 1fr), row-gutter: 0.65em, ..rows.map(r => (text(fill: muted, r.at(0)), r.at(1))).flatten())
