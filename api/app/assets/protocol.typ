#import "base.typ": *
#show: doc.with("Inbetriebnahmeprotokoll", data.number)
= Inbetriebnahmeprotokoll
#v(2mm)
#facts((
  ("Vorgang", data.number), ("Betreiber", data.customer), ("Anlage", data.site.street + ", " + data.site.postcode + " " + data.site.town),
  ("Inbetriebnahme", data.commissioned_on), ("Leistung", data.kwp + " kWp, " + str(data.module_count) + " × " + data.module),
  ("Wechselrichter", data.inverter + ", Nr. " + data.inverter_serial),
  ..if data.battery != "" { (("Speicher", data.battery + " kWh"),) },
  ("Zähler", data.meter_number + ", Stand " + data.meter_reading + " kWh"),
))

== Messung der Strings
#table(columns: (1fr, auto, auto, auto, auto, auto), stroke: none, inset: (x: 4pt, y: 5pt), align: (left, right, right, right, right, left),
  table.header([*String*], [*Module*], [*Leerlauf V*], [*Kurzschluss A*], [*Isolation MOhm*], [*Polung*]),
  table.hline(stroke: 0.7pt + petrol),
  ..data.strings.flatten(),
)

== Geprüft und in Ordnung
#list(spacing: 0.7em,
  [Steckverbinder und Leitungen auf der Gleichstromseite],
  [Erdung und Potenzialausgleich],
  [Fehlerstrom-Schutzeinrichtung und Leitungsschutz],
  [Kennzeichnung an Hausanschluss, Verteiler und Wechselrichter],
  [Netz- und Anlagenschutz nach VDE-AR-N 4105 eingestellt],
  [Betreiber in Bedienung, Abschaltung und Wartung eingewiesen],
)
#if data.remarks != "" [
  == Bemerkungen
  #data.remarks
]
== Bestätigung
#facts((("Montage", data.installer), ("Abgenommen von", data.signed_by), ("Abgeschlossen am", data.finished_at)))
#v(4mm)
#block(fill: rgb("#fff4d6"), inset: 10pt, radius: 4pt, width: 100%)[
  *Marktstammdatenregister:* Anlage und Speicher müssen bis zum *#data.registration_due* unter marktstammdatenregister.de eingetragen sein (§ 5 MaStRV, ein Monat nach Inbetriebnahme).
]
