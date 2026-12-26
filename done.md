# Erledigt

## Fotos komplett anzeigen

~~Klickt man auf ein Ergebnis in der Liste der erkannten Vögel, wird eine Detailseite geöffnet. Die Bilder der Vögel darin werden immer in einer festen Größe und Seitenverhältnis angezeigt, auch wenn das Foto andere Abmessungen hat und ggfs. oben und unten Teile so nicht angezeigt werden.~~
~~Tippt man das Foto auf der Detailseite an, so soll es komplett dargestellt werden.~~

Gelöst (2026-12-25): Ein Tipp auf das Foto öffnet es unbeschnitten im Vollbild, ein weiterer Tipp oder die Zurück-Taste schließt es. Umgesetzt in `src/components/ZoomablePhoto.tsx`, eingebaut in `app/record/[id].tsx`, `app/species/[id].tsx` und `app/wn-species/[name].tsx`. Bei BirdWeather lädt die Vollansicht das 400-px-Bild (`largeImageUrl`) statt des 100-px-Thumbnails, das dort zu unscharf wäre. BirdWeather liefert die Bilder bereits quadratisch zugeschnitten; was dort fehlt, kann die App nicht zeigen. Der Test auf einem Gerät steht noch aus.

## Detailinformationen zu Vogelarten

~~Auf der Detailseite sollen Links zu Detailinformationen aus NABU Vogelporträts (https://www.nabu.de/natur-und-artenwissen/voegel/vogelportraets) und Wikipedia angezeigt werden, sofern die Informationen dort vorhanden sind.~~

Gelöst (2026-12-25): Die Detailseiten zeigen einen Kasten „Mehr erfahren“ mit Links zum NABU-Porträt und zu Wikipedia. Jeder Link erscheint nur, wenn es die Seite gibt. Umgesetzt in `src/components/SpeciesLinks.tsx` und `src/lib/speciesLinks.ts`. Die Liste der NABU-Porträts (`src/lib/nabuPortraits.ts`) erzeugt `pnpm nabu` bei jeder neuen App-Version neu. Der Test auf einem Gerät steht noch aus.
