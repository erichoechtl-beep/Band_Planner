# Band Planner als Produkt – Vorschlag

Stand: 29. November 2026

## Kurzfassung

**Empfehlung:** Den Band Planner als **Web-App mit eingebauter Band-Cloud** anbieten (eine Adresse für alle Bands, Abo pro Band). Er bleibt dabei offline-first: Alles liegt weiterhin auf dem Gerät und funktioniert ohne Netz.

Der Weg dorthin hat drei Stufen. Stufe 1 ist mit diesem Umbau erledigt. **Vor Stufe 2 mit 3–5 echten Bands testen**, ob sie die App nutzen und dafür zahlen würden.

| Stufe | Was | Status |
|---|---|---|
| 1 | Generische App: startet leer, Ersteinrichtung, schnelles Anlegen, Teilen per Datei | **fertig** |
| 2 | Band-Cloud: Konto für den Admin, Einladungslink für Mitglieder, automatischer Sync, PDFs online | Vorschlag, ca. 4–6 Wochen |
| 3 | Bezahlung, Landingpage, Rechtliches, Vertrieb | Vorschlag, ca. 2–3 Wochen |

## Was mit diesem Umbau schon steht (Stufe 1)

- **Kein Band-Code mehr:** Bandname, Sänger:innen, Spotify-Playlist und Sync-Adressen stehen im **Band-Steckbrief** in den Daten, nicht im Quelltext. Er reist in der `band-data.json` mit.
- **Leerer Start mit Ersteinrichtung:** neue Band einrichten, eine erhaltene Band-Datei öffnen oder die Beispiel-Band ausprobieren.
- **Erste Schritte** auf der Startseite: fünf Schritte bis zur startklaren Band (Songs, Leadsheets, Setlist, Termin, Teilen).
- **Schnell anlegen:**
  - Songliste einfügen (eine Zeile pro Song).
  - Viele Sheets auf einmal hochladen; die App ordnet sie über den Dateinamen den Songs zu oder legt neue Songs an.
  - Setlist mit allen Songs anlegen.
- **Instanzen:** Dieselbe App kann für eine einzelne Band mit deren Daten ausgeliefert werden. So läuft BROTHR jetzt (`instances/brothr`).

Damit ist die App heute schon als **kostenlose Version** einsetzbar. Geteilt wird per Datei, zum Beispiel per WhatsApp. Das kostet keinen Server und braucht kein Konto.

## Das eigentliche Problem fürs Produkt: der Abgleich

Heute verteilt der Admin den Stand als Datei oder lädt ihn auf GitHub hoch. Das genügt einer technikaffinen Band, aber nicht als Produkt:

- GitHub ist für Musiker:innen zu technisch.
- Die Datei wird mit jedem PDF größer (BROTHR: 11 MB). Bei jeder Änderung geht alles neu über die Leitung.
- Wer in mehreren Bands spielt, braucht mehrere Bands in einer App.

**Lösung: eine eingebaute Band-Cloud.** Das bewährte Modell bleibt: Ein Admin pflegt die Daten und drückt **Veröffentlichen**, alle anderen bekommen den Stand automatisch. Neu ist nur, wo die Datei liegt.

### Empfohlene Technik für Stufe 2

| Baustein | Vorschlag | Warum |
|---|---|---|
| Backend | **Supabase** (Rechenzentrum in der EU) | Anmeldung, Datenbank mit Rechten pro Band und Dateispeicher aus einer Hand; Open Source, notfalls selbst betreibbar |
| Anmeldung | Magic Link per E-Mail (kein Passwort) | Musiker:innen vergessen Passwörter; Mitglieder brauchen nur den Einladungslink |
| Daten | Der heutige Band-Stand als **Manifest** (JSON ohne Dateien) + **PDFs einzeln** im Speicher, adressiert über ihren Hash | Nur geänderte PDFs werden übertragen; das Dateiformat bleibt fast gleich |
| Rechte | Rollen **Admin** und **Mitglied** pro Band (Row Level Security) | Entspricht dem heutigen Admin/Bühne-Modus, jetzt echt abgesichert |
| Offline | Unverändert: IndexedDB auf dem Gerät, der Service Worker cacht die App | Der Vorteil gegenüber reinen Web-Tools bleibt erhalten |

Alternativen: **PocketBase** (ein einzelnes Programm auf einem günstigen Server; sehr billig, aber Betrieb und Backups liegen bei dir) oder **Firebase** (ausgereift, aber US-Anbieter, was beim Datenschutz mehr Aufwand bedeutet).

**Bewusst nicht in Stufe 2:**
- Gleichzeitiges Bearbeiten durch mehrere Admins mit Konfliktlösung (das „Veröffentlichen“-Modell vermeidet Konflikte).
- Eigene Apps im App Store.

### Neue Funktionen in Stufe 2

1. Konto anlegen (Admin) und Band erstellen. Der vorhandene Stand wird beim ersten Mal hochgeladen.
2. **Mitglieder einladen** per Link oder QR-Code. Wer ihn öffnet, ist in der Band, ohne Datei und ohne GitHub.
3. **Veröffentlichen**-Knopf statt Export. Alle Geräte holen sich neue Stände wie heute automatisch.
4. **Band-Wechsler** für Leute, die in mehreren Bands spielen.
5. **Versionsverlauf:** die letzten Stände wiederherstellen („gestern ging noch alles“).

## Geschäftsmodell

**Freemium, abgerechnet pro Band** (nicht pro Person), weil eine Person für die ganze Band zahlt.

| | Kostenlos | Band Pro (Vorschlag) |
|---|---|---|
| Bands | beliebig, nur lokal | 1 Band pro Abo |
| Teilen | per Datei (wie heute) | Band-Cloud mit Einladungslink und automatischem Sync |
| Mitglieder | – | unbegrenzt |
| Speicher | Gerät | z. B. 2–5 GB für PDFs |
| Extras | – | Versionsverlauf, mehrere Admins, Kalender-Abo (iCal) |
| Preis | 0 € | z. B. **4–6 € pro Monat** oder **39–49 € pro Jahr** |

Die Preise sind eine Annahme und müssen mit den Testbands geprüft werden. Eine Band teilt sie sich, pro Person sind das ein paar Euro im Jahr.

**Kosten:**
- Ein kleiner Supabase-Tarif trägt am Anfang viele Bands, weil PDFs klein sind und nur bei Änderungen übertragen werden.
- Der größte Posten ist deine Zeit für Support und Weiterentwicklung.

**Bezahlung:** Ein Zahlungsanbieter, der als *Merchant of Record* auftritt (z. B. Paddle). Er wickelt die EU-Umsatzsteuer und die Rechnungen ab; das spart sehr viel Bürokratie.

## Positionierung

- **Zielgruppe:** deutschsprachige Cover-, Party- und Hochzeitsbands, Schul- und Kirchenbands sowie Hobbybands mit wechselnden Sänger:innen.
- **Versprechen:** *„Songs, Leadsheets und Setlists für die ganze Band – in 10 Minuten eingerichtet, funktioniert auch ohne Netz auf der Bühne.“*
- **Abgrenzung:** Etablierte Apps sind meist englischsprachig, auf Einzelmusiker:innen ausgelegt (Noten-Reader) oder sehr umfangreich. Der Band Planner punktet mit:
  - Einfachheit.
  - Gleichem Stand für alle Mitglieder.
  - Probe- und Live-Ansicht.
  - Komplett deutscher Oberfläche.
  - Offline-Betrieb.
- **Wachstum von selbst:** Jedes Mitglied lernt die App kennen und spielt oft noch in einer zweiten Band, deren Admin es werden kann. Der Band-Wechsler (Stufe 2) unterstützt das.

## Rechtliches und Organisation (Österreich/Deutschland)

Diese Punkte bitte mit Steuerberatung bzw. Rechtsberatung klären. Sie sind hier nur als Checkliste gedacht:

- **Gewerbe** für den Verkauf von Software-Abos (in Österreich typischerweise ein freies Gewerbe, z. B. „Dienstleistungen in der automatischen Datenverarbeitung“).
- **Impressum**, **Datenschutzerklärung** (DSGVO) und **AGB** auf der Website.
- **Auftragsverarbeitungsvertrag** mit dem Hosting-Anbieter (Supabase bietet das an); Speicherort in der EU wählen.
- **Urheberrecht:** Die App liefert keine Liedtexte oder Noten aus. Leadsheets laden die Bands selbst hoch und teilen sie nur intern. Die AGB sollten festhalten, dass Nutzer:innen für ihre Inhalte verantwortlich sind.
- **Name und Marke:** „Band Planner“ ist sehr allgemein. Vor dem Start Markenrecherche und Domain prüfen, eventuell einen eigenständigeren Namen wählen.

## Vertrieb

1. **Pilotphase (jetzt, kostenlos):** BROTHR plus 3–5 befreundete Bands nutzen Stufe 1. Fragen dabei: Wo hakt es beim Einrichten? Würden sie für den automatischen Abgleich zahlen?
2. **Landingpage** mit kurzem Video der Live-Ansicht und dem Knopf **Erst mal ausprobieren** (die Demo ist schon eingebaut).
3. **Kanäle:** Musikschulen, Proberaumzentren, Musikhäuser, Facebook- und Reddit-Gruppen für Coverbands, Hochzeitsband-Agenturen.
4. **App Stores** erst später: Die App läuft schon heute installierbar als PWA. Eine Hülle für App Store und Play Store (z. B. mit Capacitor) lohnt sich erst, wenn Kund:innen danach fragen.

## Nächste Schritte

1. **Diese Woche:** Die Produktversion (leer) unter einer eigenen Adresse veröffentlichen, z. B. als zweites GitHub-Repository. Den Link an 3–5 Bands geben.
2. **Nach 3–4 Wochen Pilot:** Rückmeldungen auswerten. Wenn mindestens zwei Bands „ja, dafür würden wir zahlen“ sagen, Stufe 2 starten.
3. **Stufe 2 bauen:** Band-Cloud mit Einladungslink, Veröffentlichen und Band-Wechsler.
4. **Stufe 3:** Bezahlung, Landingpage, Impressum, Datenschutz und AGB, dann öffentlicher Start.

## Offene Entscheidungen

- **Name:** „Band Planner“ behalten oder eine eigene Marke?
- **Hosting der Produktversion:** eigenes GitHub-Repository bzw. eigene Domain oder dieselbe Seite wie BROTHR?
- **Zeitbudget:** nebenbei als kleines Zusatzeinkommen oder als ernsthaftes Produkt mit Marketing?
