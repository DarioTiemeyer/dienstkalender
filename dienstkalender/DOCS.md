# Dienstkalender

1. Unter „Konfiguration“ zwei Namen und zwei verschiedene Passwörter mit mindestens 12 Zeichen eintragen, speichern und die App starten.
2. In HACS dieses Repository als Integration hinzufügen und herunterladen, Home Assistant neu starten.
3. Unter Einstellungen, Geräte & Dienste die Integration „Dienstkalender“ hinzufügen.
4. Die Adresse von Home Assistant (bei Nabu Casa die Fernzugriff-Adresse) mit `/dienstkalender/` am Ende in Safari öffnen, dann Teilen und „Zum Home-Bildschirm“.

Der Kalender hat eine eigene Anmeldung. Sie gibt keinen Zugriff auf Home Assistant. Nach zehn falschen Passwörtern sind neue Anmeldungen 15 Minuten gesperrt, angemeldete Geräte bleiben angemeldet. Ein geändertes Passwort meldet alle Geräte dieser Person ab. Die Einträge sind in den Backups von Home Assistant enthalten.

## Dienstplan lesen

Fotos, PDF und Excel liest die KI, die in Home Assistant als AI Task eingerichtet ist (bevorzugt Anthropic). Die Dateien werden nur für die Dauer des Auftrags zwischengespeichert. Je nach Anbieter entstehen geringe Kosten.
