# Erledigt

## Fotos komplett anzeigen

~~Klickt man auf ein Ergebnis in der Liste der erkannten Vögel, wird eine Detailseite geöffnet. Die Bilder der Vögel darin werden immer in einer festen Größe und Seitenverhältnis angezeigt, auch wenn das Foto andere Abmessungen hat und ggfs. oben und unten Teile so nicht angezeigt werden.~~
~~Tippt man das Foto auf der Detailseite an, so soll es komplett dargestellt werden.~~

Gelöst (2026-12-25): Ein Tipp auf das Foto öffnet es unbeschnitten im Vollbild, ein weiterer Tipp oder die Zurück-Taste schließt es. Umgesetzt in `src/components/ZoomablePhoto.tsx`, eingebaut in `app/record/[id].tsx`, `app/species/[id].tsx` und `app/wn-species/[name].tsx`. Bei BirdWeather lädt die Vollansicht das 400-px-Bild (`largeImageUrl`) statt des 100-px-Thumbnails, das dort zu unscharf wäre. BirdWeather liefert die Bilder bereits quadratisch zugeschnitten; was dort fehlt, kann die App nicht zeigen. Der Test auf einem Gerät steht noch aus.

## Detailinformationen zu Vogelarten

~~Auf der Detailseite sollen Links zu Detailinformationen aus NABU Vogelporträts (https://www.nabu.de/natur-und-artenwissen/voegel/vogelportraets) und Wikipedia angezeigt werden, sofern die Informationen dort vorhanden sind.~~

Gelöst (2026-12-25): Die Detailseiten zeigen einen Kasten „Mehr erfahren“ mit Links zum NABU-Porträt und zu Wikipedia. Jeder Link erscheint nur, wenn es die Seite gibt. Umgesetzt in `src/components/SpeciesLinks.tsx` und `src/lib/speciesLinks.ts`. Die Liste der NABU-Porträts (`src/lib/nabuPortraits.ts`) erzeugt `pnpm nabu` bei jeder neuen App-Version neu. Der Test auf einem Gerät steht noch aus.

## Anzeige vergangener Tage

~~Auf der Startseite, im Feed, soll man nicht nur die Erkennungen des aktuellen Tages sehen können, sondern auch in der Vergangenenheit liegende Tage auswählen können. Dazu soll es oben Pfeile für "Vor" und "Zurück" geben.~~

~~Im oberen Panel mit Datum (bzw. "Heute"), der Anzahl der Erkennungen und dem zuletzt erkannten Vogel, soll ein Zurück-Button (Pfeil nach links) und ein Vorwärt-Button (Pfeil nach rechts) zur Auswahl des vorherigen Tages und des nächsten Tages angezeigt werden. Wählt man nun darüber einen anderen Tag aus, so wird statt "Heute" das Tagesdatum angezeigt und alle anderen Daten mit den jeweiligen Tagesdaten ersetzt.~~

Gelöst (2026-12-27, Version 0.26.2): Das obere Panel im Feed hat Pfeile für den vorherigen und den nächsten Tag; bei „Heute“ ist der Vorwärts-Pfeil inaktiv. An einem anderen Tag zeigt es das Datum (z. B. „Donnerstag, 24.12.2026“), und Erkennungen, Arten, letzter Vogel und Liste gelten nur für diesen Tag. Umgesetzt in `app/(tabs)/index.tsx`, `src/components/TodayCard.tsx`, `src/lib/day.ts` und `fetchDay` der Adapter in `src/api/`. BirdNET-Pi liefert vergangene Tage nur über die gespeicherten Aufnahmen; gelöschte Aufnahmen fehlen in der Liste. Ist eine Base außer Reichweite, reichen die Tage von Wildlife Network etwa 14 Tage zurück. Im Emulator mit der Demo-Station getestet; der Test auf einem Handy mit echter Station steht noch aus.

## Tagesstatistik

~~Unter http://birdnet-pi-vu.local/views.php?view=Daily+Charts wird ein Diagramm angezeigt. Ein solches Diagramm soll unterhalb der Liste der Erkennung im Feed angezeigt werden.~~

Gelöst (2026-12-27, Version 0.26.3): Unter den Erkennungen des Tages zeigt der Feed das Diagramm „Erkennungen nach Stunde“: je Art ein Balken mit der Gesamtzahl und 24 Stundenfelder, zuerst die 10 häufigsten Arten, der Rest ausklappbar. Es gilt für den Tag, der im oberen Panel gewählt ist, und erscheint, sobald alle Erkennungen dieses Tages geladen sind. Umgesetzt in `src/components/DayChart.tsx` und `src/lib/dayChart.ts`, eingebaut in `app/(tabs)/index.tsx`. Im Emulator mit der echten BirdNET-Pi-Station geprüft; der Test auf einem Handy steht noch aus.
