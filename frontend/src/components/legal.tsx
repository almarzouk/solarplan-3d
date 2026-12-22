'use client';

import type { ReactNode } from 'react';
import { Deviation } from './landing/accuracy';
import { Prose } from './prose';

const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);
const REPO = 'https://github.com/almarzouk/solarplan-3d';

export function Imprint() {
  return (
    <Prose
      de={{
        title: 'Impressum',
        intro: 'Demonstrations- und Portfolio-Projekt. Firma, Personen, Produkte und Preise sind frei erfunden. Es werden keine echten Anlagen verkauft.',
        blocks: [
          ['Angaben gemäß § 5 DDG', <address key="a" className="not-italic">Mertenhof Solar GmbH (fiktiv)<br />Musterstraße 1<br />53111 Bonn</address>, 'Vertreten durch die Geschäftsführung: Maria Muster (fiktiv). Registergericht: Amtsgericht Bonn, HRB 000000 (fiktiv).'],
          ['Kontakt', 'E-Mail: kontakt@mertenhof-solar.example'],
          ['Verantwortlich für das Portfolio-Projekt', <>Der Quellcode ist öffentlich auf <A href={REPO}>GitHub</A> einsehbar; Kontaktangaben stehen im dortigen Profil.</>],
          ['Keine Beratung', 'Alle Ergebnisse sind Schätzungen. Angaben zu Steuern, Einspeisevergütung und Bauvorschriften ersetzen keine Steuer-, Rechts- oder Fachberatung.'],
        ],
      }}
      en={{
        title: 'Legal notice',
        intro: 'Demonstration and portfolio project. Company, people, products and prices are fictional. No real systems are sold.',
        blocks: [
          ['Information under section 5 DDG', <address key="a" className="not-italic">Mertenhof Solar GmbH (fictional)<br />Musterstraße 1<br />53111 Bonn, Germany</address>, 'Represented by the management: Maria Muster (fictional). Register court: Amtsgericht Bonn, HRB 000000 (fictional).'],
          ['Contact', 'E-mail: kontakt@mertenhof-solar.example'],
          ['Responsible for the portfolio project', <>The source code is public on <A href={REPO}>GitHub</A>; contact details are in the profile there.</>],
          ['No advice', 'All results are estimates. Information on taxes, feed-in payments and building rules does not replace tax, legal or technical advice.'],
        ],
      }}
    />
  );
}

export function Privacy() {
  return (
    <Prose
      de={{
        title: 'Datenschutzerklärung',
        intro: 'Planen und Rechnen geht ohne Konto und ohne Angabe Ihres Namens.',
        blocks: [
          ['1. Verantwortlich', 'Verantwortlich ist die im Impressum genannte (fiktive) Mertenhof Solar GmbH. Dies ist eine Demo: Bitte geben Sie keine echten personenbezogenen Daten ein. Alle Konten und Entwürfe werden jede Nacht um 05:30 Uhr zurückgesetzt.'],
          [
            '2. Welche Daten wir verarbeiten',
            <ul key="l">
              <li>Berechnungen ohne Konto: Standort, Gebäude, Module und Verbrauch. Sie werden nach 24 Stunden automatisch gelöscht.</li>
              <li>Hochgeladene Lastgänge: nur die Messwerte, nicht die Datei. Löschung nach 24 Stunden, mit Konto nach 30 Tagen. Gespeicherte Ergebnisse enthalten danach nur noch Summen und typische Tage.</li>
              <li>Adresssuche: die Antwort wird 30 Tage zwischengespeichert, Ihre Eingabe nur als Prüfwert, ohne Bezug zu Ihnen.</li>
              <li>Konto: Name, E-Mail-Adresse, Telefonnummer (freiwillig) und ein Prüfwert des Passworts, nicht das Passwort selbst.</li>
              <li>Gespeicherte Entwürfe: bis Sie sie oder Ihr Konto löschen.</li>
              <li>Angebotsanfragen: Adresse der Anlage, Telefonnummer, Nachricht, Angebote und Termine. Ohne Vertrag löschen wir sie 180 Tage nach dem Ende des Vorgangs. Einen zugehörigen Lastgang behalten wir bis zu 90 Tage, damit die Planung nachrechnen kann.</li>
              <li>Verträge: angenommene Angebote und Inbetriebnahmeprotokolle bewahren wir nach § 147 AO und § 257 HGB auf. Solange lässt sich das Konto nicht vollständig löschen.</li>
              <li>Protokoll von Änderungen: wer, was, wann.</li>
              <li>Ihre IP-Adresse zum Schutz vor zu vielen Anfragen; sie steht nur kurz im Arbeitsspeicher und wird nicht gespeichert.</li>
            </ul>,
          ],
          ['3. Rechtsgrundlage', 'Art. 6 Abs. 1 lit. b DSGVO für Planung, Konto, Angebot und Vertrag, Art. 6 Abs. 1 lit. c DSGVO für die Aufbewahrung von Verträgen, Art. 6 Abs. 1 lit. f DSGVO für Protokoll und Schutz vor Missbrauch.'],
          ['4. Wer die Daten sieht', 'Sie sehen nur Ihre eigenen Entwürfe. Planung und Verwaltung der Firma sehen alle gespeicherten Entwürfe. Monteure sehen nur die eigenen Termine mit Name, Adresse, Telefonnummer und Dachplan, aber keine Preise und keine Verbrauchsdaten.'],
          ['5. Abruf bei anderen Diensten', 'Alle Abrufe macht unser Server; Ihre IP-Adresse wird dabei nicht weitergegeben. Suchen Sie eine Adresse oder öffnen Sie einen Link, der eine Adresse enthält, geht dieser Text an den Suchdienst Nominatim der OpenStreetMap Foundation (Großbritannien, Angemessenheitsbeschluss der EU). Gebäudemodelle und Luftbilder kommen von den Vermessungsverwaltungen der Länder Nordrhein-Westfalen, Niedersachsen und Baden-Württemberg; übertragen wird nur der Kartenausschnitt.', 'Für einen neuen Ort ruft unser Server einmal Wetterdaten beim PVGIS-Dienst der Europäischen Kommission ab. Übertragen werden nur gerundete Koordinaten, keine Angaben zu Ihnen und nicht Ihre IP-Adresse.'],
          ['6. Cookies und Speicher im Browser', 'Ein Cookie für die Anmeldung (für Skripte nicht lesbar, sieben Tage) und eines für die Sprache. Der aktuelle Entwurf liegt im Speicher dieses Browser-Tabs und verschwindet, wenn Sie ihn schließen. Kein Tracking, keine Analyse, keine fremden Schriftarten; deshalb gibt es kein Einwilligungsbanner.'],
          ['7. Hosting', 'Anwendung und Datenbank laufen auf einem Server in Deutschland. Die Verbindung ist mit TLS verschlüsselt.'],
          ['8. Ihre Rechte', 'Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO) sowie auf Beschwerde bei einer Aufsichtsbehörde, in Nordrhein-Westfalen bei der Landesbeauftragten für Datenschutz und Informationsfreiheit. Ihr Konto löschen Sie selbst unter „Mein Konto“; alle Entwürfe werden dabei mitgelöscht, solange kein Vertrag aufbewahrt werden muss.'],
        ],
      }}
      en={{
        title: 'Privacy policy',
        intro: 'You can plan and calculate without an account and without giving your name.',
        blocks: [
          ['1. Controller', 'The controller is the (fictional) Mertenhof Solar GmbH named in the legal notice. This is a demo: please do not enter real personal data. All accounts and designs are reset every night at 05:30 Berlin time.'],
          [
            '2. Which data we process',
            <ul key="l">
              <li>Calculations without an account: location, building, modules and usage. They are deleted automatically after 24 hours.</li>
              <li>Uploaded meter files: only the readings, not the file. Deleted after 24 hours, with an account after 30 days. Saved results then only hold totals and typical days.</li>
              <li>Address search: the answer is cached for 30 days, your input only as a hash, without any link to you.</li>
              <li>Account: name, e-mail address, phone number (optional) and a password hash, not the password itself.</li>
              <li>Saved designs: until you delete them or your account.</li>
              <li>Quote requests: address of the site, phone number, message, quotes and dates. Without a contract we delete them 180 days after the order was closed. We keep a related meter file for up to 90 days so that the planner can repeat the calculation.</li>
              <li>Contracts: we keep accepted quotes and commissioning protocols as required by section 147 AO and section 257 HGB. Until then the account cannot be deleted completely.</li>
              <li>A log of changes: who, what, when.</li>
              <li>Your IP address, to protect against too many requests; it is held briefly in memory and not stored.</li>
            </ul>,
          ],
          ['3. Legal basis', 'Art. 6(1)(b) GDPR for planning, the account, quotes and contracts, Art. 6(1)(c) GDPR for keeping contracts, Art. 6(1)(f) GDPR for the log and abuse protection.'],
          ['4. Who sees the data', 'You see only your own designs. The company’s planners and administrators see all saved designs. Installers see only their own appointments with name, address, phone number and roof plan, but no prices and no usage data.'],
          ['5. Requests to other services', 'All requests are made by our server; your IP address is not passed on. When you search for an address or open a link that contains one, this text goes to the Nominatim search service of the OpenStreetMap Foundation (United Kingdom, EU adequacy decision). Building models and aerial images come from the survey authorities of North Rhine-Westphalia, Lower Saxony and Baden-Württemberg; only the map section is sent.', 'For a new location our server fetches weather data once from the European Commission’s PVGIS service. Only rounded coordinates are sent, nothing about you and not your IP address.'],
          ['6. Cookies and browser storage', 'One cookie for sign-in (not readable by scripts, seven days) and one for the language. The current draft is kept in this browser tab and disappears when you close it. No tracking, no analytics, no third-party fonts, so there is no consent banner.'],
          ['7. Hosting', 'Application and database run on a server in Germany. The connection is encrypted with TLS.'],
          ['8. Your rights', 'You have the right of access, rectification, erasure, restriction, portability and objection (Art. 15 to 21 GDPR) and to complain to a supervisory authority. You can delete your account yourself under “My account”; all designs are deleted with it unless a contract has to be kept.'],
        ],
      }}
    />
  );
}

export function Accessibility() {
  return (
    <Prose
      de={{
        title: 'Barrierefreiheit',
        intro: 'Ziel ist die Stufe AA der WCAG 2.1.',
        blocks: [
          ['So erreichen Sie den 3D-Planer ohne Maus', 'Die Ansicht „Liste“ zeigt den Entwurf als Text. Dort lassen sich Module hinzufügen, verschieben, drehen und entfernen. Dachflächen, Hindernisse und Maße sind auch über die Felder im Seitenbereich bedienbar.', 'Zu jedem Diagramm gibt es eine Tabelle.'],
          ['Tastatur im 3D-Planer', 'Pfeiltasten verschieben ausgewählte Module um 10 cm, mit Umschalt um 1 cm. R dreht, D verdoppelt, Entf löscht, Strg + Z macht rückgängig, Esc hebt die Auswahl auf.'],
          ['Bekannte Grenzen', 'Das 3D-Bild selbst ist für Screenreader nur als Zusammenfassung beschrieben. Das Zeichnen einer freien Teilfläche braucht eine Maus oder einen Touchscreen; dasselbe Ergebnis erreichen Sie über die Anzahl der Module und die Liste.', 'Die Seite wird automatisch mit axe geprüft. Eine Prüfung durch Menschen mit Behinderungen hat noch nicht stattgefunden.'],
          ['Rückmeldung', <>Hinweise auf Barrieren nehmen wir als <A href={`${REPO}/issues`}>Meldung auf GitHub</A> entgegen.</>],
        ],
      }}
      en={{
        title: 'Accessibility',
        intro: 'We aim for WCAG 2.1 level AA.',
        blocks: [
          ['Using the 3D planner without a mouse', 'The “List” view shows the design as text. You can add, move, rotate and remove modules there. Roof areas, obstacles and dimensions can also be controlled through the fields in the side panel.', 'Every chart comes with a table.'],
          ['Keyboard in the 3D planner', 'Arrow keys move selected modules by 10 cm, with Shift by 1 cm. R rotates, D duplicates, Del deletes, Ctrl + Z undoes, Esc clears the selection.'],
          ['Known limits', 'The 3D picture itself is described to screen readers only as a summary. Drawing a free area needs a mouse or touch screen; the module count and the list achieve the same result.', 'The site is checked automatically with axe. It has not yet been tested by people with disabilities.'],
          ['Feedback', <>Please report barriers as an <A href={`${REPO}/issues`}>issue on GitHub</A>.</>],
        ],
      }}
    />
  );
}

const PVGIS = <A href="https://re.jrc.ec.europa.eu/pvg_tools/en/">PVGIS 5.3</A>;
const OPSD = <A href="https://data.open-power-system-data.org/household_data/2020-04-15/">Open Power System Data, Household Data (2020-04-15)</A>;
const EEG = <A href="https://dserver.bundestag.de/brd/2026/0735-26.pdf">Bundesrats-Drucksache 735/26</A>;

export function Sources() {
  return (
    <Prose
      de={{
        title: 'Rechenweg und Quellen',
        intro: 'Jede Zahl im Ergebnis entsteht aus denselben Schritten. Hier steht, welche das sind und wo ihre Grenzen liegen.',
        blocks: [
          ['1. Wetter', <>Stündliche Einstrahlung, Temperatur und Wind für Ihren Standort aus zehn Jahren (2014 bis 2023) von {PVGIS} der Europäischen Kommission, umgerechnet auf Viertelstunden. Aus der Streuung dieser Jahre entsteht die Spanne im Ergebnis.</>],
          ['2. Verschattung', 'Für jedes Modul wird an vier Punkten der Horizont aus Dach, Schornstein, Bäumen und Nachbargebäuden bestimmt. Teilverschattung zählt doppelt, weil ein beschatteter Teil das ganze Modul bremst. Hügel und Berge sind nicht enthalten.'],
          ['3. Vom Licht zum Strom', 'Einstrahlung auf die Modulebene nach Perez, Reflexion nach Martin und Ruiz, Modultemperatur nach Faiman, Wirkungsgrad nach Huld. Davon gehen Schmutz, Leitungen, Schnee, Ausfallzeiten und der Wechselrichter ab.'],
          ['4. Verbrauch', <>Haushalte: Messwerte von vier Haushalten aus Konstanz ({OPSD}, <A href="https://creativecommons.org/licenses/by/4.0/deed.de">CC BY 4.0</A>, bearbeitet), auf Ihren Jahresverbrauch skaliert. Vier Haushalte zeigen eine Bandbreite, sind aber keine repräsentative Stichprobe.</>, 'Betriebe: ein Modell aus Ihren Betriebszeiten oder Ihr eigener Lastgang in Viertelstunden. Die Wärmepumpe folgt der Außentemperatur, das E-Auto den gefahrenen Kilometern.'],
          ['5. Speicher und Netz', 'Alle 15 Minuten wird entschieden: Solarstrom versorgt zuerst das Haus, dann den Speicher, der Rest geht ins Netz. Gesetzliche Einspeisegrenzen sind berücksichtigt. Der Speicher lädt nie aus dem Netz.'],
          ['6. Geld', 'Ersparnis, Vergütung, Wartung und Tausch des Wechselrichters über 20 Jahre, ohne Kredit und ohne Abzinsung. Module und Speicher altern. Ein Anstieg des Strompreises ist auf null gestellt, bis Sie ihn selbst eintragen.', <>Einspeisung ab 2027 nach dem beschlossenen EEG 2027 ({EEG}). Die Genehmigung der EU-Kommission steht aus. Für Anlagen ab 20 kW enthält die Rechnung eigene Annahmen zu Vermarktungskosten; sie sind im Ergebnis genannt.</>],
          ['Genauigkeit', <ul key="g"><li>Jahresertrag: höchstens 3 % Abweichung von PVGIS an zehn Orten von Rostock bis Freiburg, verschiedene Dächer, drei Wetterjahre. Größte gemessene Abweichung: 2,3 %.</li><li>Energiebilanz: unter 0,1 %.</li><li>Dachfläche 1 %, Neigung und Ausrichtung 1°.</li><li>Sonnenstand und Schattenlängen gegen Handrechnung.</li><li>Wirtschaftlichkeit: höchstens 1 € im Jahr neben einer unabhängigen Rechnung.</li></ul>, <>Alle Prüfungen sind im <A href={REPO}>Quellcode</A> nachzulesen. PVGIS ist selbst ein Modell: Eine gebaute Anlage kann durch Montage, Schmutz oder Wetter stärker abweichen.</>, <Deviation key="f" className="mt-3 p-5 sm:p-7" />],
          ['Gebäude, Luftbilder und Adressen', <ul key="d"><li>Nordrhein-Westfalen: Gebäudemodelle LoD2 und Luftbilder, Geobasis NRW, <A href="https://www.govdata.de/dl-de/zero-2-0">dl-de/zero-2-0</A>.</li><li>Niedersachsen: Gebäudemodelle LoD2 und Luftbilder, © <A href="https://www.lgln.niedersachsen.de">GeoBasis-DE/LGLN</A> 2026, Daten geändert, <A href="https://creativecommons.org/licenses/by/4.0/deed.de">CC BY 4.0</A>.</li><li>Baden-Württemberg: Gebäudemodelle LoD2 und Luftbilder, LGL-BW (2026) <A href="https://www.govdata.de/dl-de/by-2-0">Datenlizenz Deutschland - Namensnennung - Version 2.0</A>, <A href="https://www.lgl-bw.de">www.lgl-bw.de</A>, bearbeitet.</li><li>Adresssuche: Nominatim, © <A href="https://www.openstreetmap.org/copyright">OpenStreetMap-Mitwirkende</A> (ODbL).</li></ul>, 'Die Modelle rund um eine Adresse werden bei der ersten Anfrage aus den offenen Daten des Landes geholt und dann ein Jahr lang behalten. Das amtliche Modell zeigt die Hauptform des Dachs. Leicht verzogene Dachteile fassen wir zu einer Ebene zusammen. Gauben, Fenster und Schornsteine fehlen; Gebäude, deren Dach einen Innenhof umschließt, sind nicht enthalten.'],
          ['Nicht enthalten', 'Statik, Zustand der Dacheindeckung, Zählerschrank, Netzanschluss und Denkmalschutz. Das klärt ein Termin vor Ort.'],
        ],
      }}
      en={{
        title: 'Method and sources',
        intro: 'Every figure in the result comes from the same steps. Here is what they are and where their limits lie.',
        blocks: [
          ['1. Weather', <>Hourly irradiance, temperature and wind for your location over ten years (2014 to 2023) from the European Commission’s {PVGIS}, converted to quarter-hours. The spread of these years gives the range in the result.</>],
          ['2. Shading', 'For each module the horizon formed by roof, chimney, trees and neighbouring buildings is computed at four points. Partial shading counts double, because one shaded part slows down the whole module. Hills and mountains are not included.'],
          ['3. From light to power', 'Irradiance on the module plane after Perez, reflection after Martin and Ruiz, module temperature after Faiman, efficiency after Huld. Dirt, wiring, snow, downtime and the inverter are then deducted.'],
          ['4. Usage', <>Households: measurements from four homes in Konstanz ({OPSD}, <A href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</A>, adapted), scaled to your yearly usage. Four homes show a range but are not a representative sample.</>, 'Businesses: a model built from your opening hours, or your own quarter-hour meter file. The heat pump follows the outdoor temperature, the electric car the distance driven.'],
          ['5. Battery and grid', 'Every 15 minutes: solar power supplies the house first, then the battery, the rest goes to the grid. Legal feed-in limits are applied. The battery never charges from the grid.'],
          ['6. Money', 'Savings, feed-in payment, maintenance and inverter replacement over 20 years, without a loan and without discounting. Modules and battery age. The rise in electricity prices is set to zero until you enter one.', <>Feed-in from 2027 follows the adopted EEG 2027 ({EEG}). Approval by the EU Commission is pending. For systems from 20 kW the calculation uses our own assumptions on marketing costs, which are stated in the result.</>],
          ['Accuracy', <ul key="g"><li>Yearly yield: at most 3% from PVGIS at ten sites from Rostock to Freiburg, different roofs, three weather years. Largest measured deviation: 2.3%.</li><li>Energy balance: below 0.1%.</li><li>Roof area 1%, pitch and orientation 1°.</li><li>Sun position and shadow lengths against cases worked out by hand.</li><li>Finances: within €1 per year of an independent calculation.</li></ul>, <>All checks can be read in the <A href={REPO}>source code</A>. PVGIS is a model itself: a real system can deviate more because of mounting, dirt or weather.</>, <Deviation key="f" className="mt-3 p-5 sm:p-7" />],
          ['Buildings, aerial images and addresses', <ul key="d"><li>North Rhine-Westphalia: LoD2 building models and aerial images, Geobasis NRW, <A href="https://www.govdata.de/dl-de/zero-2-0">dl-de/zero-2-0</A>.</li><li>Lower Saxony: LoD2 building models and aerial images, © <A href="https://www.lgln.niedersachsen.de">GeoBasis-DE/LGLN</A> 2026, data changed, <A href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</A>.</li><li>Baden-Württemberg: LoD2 building models and aerial images, LGL-BW (2026) <A href="https://www.govdata.de/dl-de/by-2-0">Datenlizenz Deutschland - Namensnennung - Version 2.0</A>, <A href="https://www.lgl-bw.de">www.lgl-bw.de</A>, adapted.</li><li>Address search: Nominatim, © <A href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</A> (ODbL).</li></ul>, 'The models around an address are fetched from the open data of the state at the first request and then kept for a year. The official model shows the main shape of the roof. Slightly warped roof parts are joined into one plane. Dormers, windows and chimneys are missing; buildings whose roof encloses a courtyard are not included.'],
          ['Not included', 'Structural analysis, condition of the roof covering, meter cabinet, grid connection and heritage protection. A site visit settles these.'],
        ],
      }}
    />
  );
}
