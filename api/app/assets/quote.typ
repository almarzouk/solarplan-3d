#import "base.typ": *
#show: doc.with("Angebot", data.number)

#grid(columns: (1fr, 62mm),
  [#data.customer.name \ #data.site.street \ #data.site.postcode #data.site.town],
  facts((("Angebot", data.number), ("Datum", data.date), ("Gültig bis", data.valid_until), ("Planung", data.planner))),
)
#v(8mm)
= Photovoltaikanlage mit #data.kwp kWp
#if data.note != "" [#v(1mm) #data.note]

== Ihre Anlage
#grid(columns: (1fr, 78mm), column-gutter: 8mm,
  grid(columns: (12mm, 1fr), row-gutter: 0.65em, ..data.parts.flatten()),
  align(right, image(bytes(sys.inputs.plan), format: "svg", height: 52mm, fit: "contain", alt: "Dachplan von oben mit allen Modulen, Norden ist oben")),
)

== Preis
#table(columns: (1fr, auto), stroke: none, inset: (x: 0pt, y: 5pt), align: (left, right),
  table.header([*Leistung*], [*Betrag in €*]),
  table.hline(stroke: 0.7pt + petrol),
  ..data.lines.flatten(),
  table.hline(stroke: 0.5pt + line-color),
  [Summe netto], data.net,
  [Umsatzsteuer #data.vat_rate %], data.vat,
  table.hline(stroke: 0.7pt + petrol),
  text(12pt, weight: "bold")[Gesamtpreis], text(12pt, weight: "bold", data.total + " €"),
)
#text(9pt, fill: muted, data.vat_note)

== Was die Anlage voraussichtlich leistet
#table(columns: (1fr, auto, auto), stroke: none, inset: (x: 0pt, y: 4pt), column-gutter: 8mm, align: (left, right, right),
  table.header([], [*Durchschnitt*], [*Spanne*]),
  table.hline(stroke: 0.7pt + petrol),
  ..data.figures.flatten(),
)

#pagebreak()
== Grundlagen
#set text(9pt)
#list(spacing: 0.7em, ..data.basis)
#if data.consumer [
  == Ihr Widerrufsrecht
  Schließen Sie den Vertrag online, können Sie ihn als Verbraucherin oder Verbraucher binnen 14 Tagen ohne Angabe von Gründen widerrufen. Es genügt eine E-Mail an #data.company.email.
]
