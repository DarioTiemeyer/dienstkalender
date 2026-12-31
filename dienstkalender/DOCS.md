# Dienstkalender

1. Unter „Konfiguration“ zwei Namen und zwei verschiedene Passwörter mit mindestens 12 Zeichen eintragen, speichern und die App starten.
2. In HACS dieses Repository als Integration hinzufügen und herunterladen, Home Assistant neu starten.
3. Unter Einstellungen, Geräte & Dienste die Integration „Dienstkalender“ hinzufügen.
4. Die Adresse von Home Assistant (bei Nabu Casa die Fernzugriff-Adresse) mit `/dienstkalender/` am Ende in Safari öffnen, dann Teilen und „Zum Home-Bildschirm“.

Der Kalender hat eine eigene Anmeldung. Sie gibt keinen Zugriff auf Home Assistant. Nach zehn falschen Passwörtern sind neue Anmeldungen 15 Minuten gesperrt, angemeldete Geräte bleiben angemeldet. Ein geändertes Passwort meldet alle Geräte dieser Person ab. Die Einträge sind in den Backups von Home Assistant enthalten.

## Einlesen

Dienstpläne und andere Dateien (Foto, PDF, Excel, Word) liest die KI, die in Home Assistant als AI Task eingerichtet ist (bevorzugt Anthropic). Dazu lässt sich eine eigene Anweisung schreiben. Die Dateien werden nur für die Dauer des Auftrags zwischengespeichert. Je nach Anbieter entstehen geringe Kosten.

## Dienstzeiten

Unter „Dienstzeiten“ steht je Person der Monat mit geplanter und tatsächlicher Zeit, DuZ je Dienst und der Monatssumme (voraussichtlich und tatsächlich). Grundlage ist die Erschwerniszulagenverordnung NRW, verbindlich ist die Abrechnung des LBV.

## Aktionen

`dienstkalender.lesen` gibt Dienste und Termine eines Zeitraums zurück, `dienstkalender.eintragen` ändert sie. Beide sind Administratoren vorbehalten.

Für Dienste am Nürburgring lassen sich in den Einstellungen für Person 1 Stundenlohn, Zulage für Sonn- und Feiertage, Nachtzulage und der Gültigkeitszeitraum hinterlegen (ring_...). Ohne diese Angaben zählen nur die Stunden.

Unter „Dateien“ liegen Dienstpläne und andere Dateien für beide, bis 25 MB je Datei und 600 MB insgesamt. Sie sind in den Backups von Home Assistant enthalten. PDF-Anzeige: PDF.js (Apache-Lizenz 2.0).
