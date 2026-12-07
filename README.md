# FlottenDeck V1

Eigenständige Version für Unterrichtsräume mit einem gemeinsamen Node.js-Backend. Die bestehende öffentliche Wörterflotte ist eine separate Anwendung.

## Lokal starten

In diesem Ordner mit Node.js 22 oder neuer ausführen:

```sh
npm test
npm start
```

[FlottenDeck öffnen](http://localhost:8787/). Erstelle einen Unterrichtsraum. Bei einem Test mit iPads öffne das Spiel auf dem Mac zuerst über seine im Schulnetz erreichbare Adresse und Port 8787. Der QR-Code übernimmt diese Adresse. Für den Test auf demselben Mac reichen getrennte Browserprofile, damit die Schüler eine eigene Sitzung erhalten.

- [WörterFlotte](http://localhost:8787/?app=woerter) hat Fremdwörter und „das oder dass?“.
- [StilFlotte](http://localhost:8787/?app=stil) übt sprachliche Mittel.
- [MatheFlotte](http://localhost:8787/?app=mathe) hat Kopfrechnen und Bruchaufgaben.

## Spielmodi

| Modus | Wertung |
| --- | --- |
| Schiffeversenken | Richtige Antworten laden persönliche Angriffspunkte auf, höchstens zwei gleichzeitig. Ein Treffer bringt dem Team einen zusätzlichen Punkt, ein versenktes Schiff drei. Versenkte Teams können weiter üben. |
| Team-Quiz | Jede richtige Antwort gibt dem Team einen Punkt. |
| Wissensduell | Bei jeder Aufgabennummer holt die erste richtige Antwort im Raum einen Punkt für ihr Team. |
| Zeitrennen | Richtige Antworten zählen. Beim Erreichen der halben Aufgabenanzahl als richtige Antworten gibt es einen Zeitbonus, für die erste Person ihres Teams fällt er größer aus. |
| Punktewettkampf | Richtige Antworten bringen pro Person im Verlauf der Runde bis zu vier Punkte je Aufgabe. |

Bei einer manuellen Teamänderung während der Runde verbleiben bisherige Teampunkte und Flotten beim ursprünglichen Team. Persönliche Angriffspunkte werden beim Teamwechsel zurückgesetzt.

## GitHub Pages und Backend

Die Oberfläche ist statisch und liegt in `public/`. Für einen öffentlichen Pilotversuch gemäß Vorgabe:

1. Deploye `version1/` als eigenen Node-Webdienst mit `npm start` oder dem Dockerfile. Verwende genau eine Backend-Instanz für alle Fächer. Stelle HTTPS und Streaming ohne gepufferte Proxyantworten sicher.
2. Setze auf dem Backend `HOST_SETUP_KEY` auf einen privaten, ausreichend langen Schlüssel und halte ihn außerhalb des Repositorys. Setze `ALLOWED_ORIGINS` auf die GitHub-Pages-Origin, zum Beispiel `https://layermatrix3.github.io`. Mehrere Origins werden durch Kommas getrennt. `PORT` wird vom Hoster vorgegeben oder ist lokal 8787.
3. Trage die HTTPS-Adresse des Backend-Dienstes in `public/config.js` ein. Die Adresse ist öffentlich, der Lehrkraft-Schlüssel bleibt privat.
4. Veröffentliche den Inhalt von `public/` in einem separaten GitHub-Pages-Projekt oder in einem eigenen Versionspfad. Die einzelnen Fachlinks verwenden dieselbe API. Der zentrale Einstieg verknüpft die drei Anwendungen. Alternativ kann jede Fachseite eine eigene Pages-Kopie mit demselben Backend und entsprechendem `?app=`-Link nutzen. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
5. Prüfe Beitritt, Neustart und Verbindungsabbruch über den öffentlichen Link auf Schul-iPads, bevor die Version in einer Klasse eingesetzt wird.

Für einen kostenlosen Pilotversuch kommt ein einzelner Render-Webdienst infrage. Der kostenlose Dienst fährt nach 15 Minuten ohne eingehenden Verkehr herunter. Der Wiederanlauf kann etwa eine Minute dauern. Render stellt 750 kostenlose Instanzstunden pro Monat und Workspace bereit, außerdem gelten Bandbreiten- und Buildlimits. Die lokale Entwicklung und ein Test im Schulnetz brauchen kein Hosting-Konto. [Render-Gratisplan](https://render.com/docs/free)

## Daten und Betriebsgrenzen

Räume bestehen bis zu sechs Stunden und werden danach automatisch aus dem Serverspeicher entfernt. Ein Serverneustart löscht laufende Räume. Ein vorübergehender Client-Abbruch ist mit dem gespeicherten Sitzungsschlüssel wiederherstellbar. Lehrkraft und Schüler brauchen keine Konten. Der private Raum-Schlüssel gibt der Lehrkraft Zugriff, öffentliche Smartboard-Ansichten enthalten keine Schülernamen oder Einzelantworten. Es gibt keine Werbung oder Tracking-Skripte. Die Teamlobby zeigt Anzeigenamen den verbundenen Schülern desselben Raums. Ablaufzeiten und Grenzen gelten für die V1 auf einer Instanz.

## Prüfung

`npm test` startet das echte Backend und verbindet 35 gleichzeitige HTTP-Streams. Der Test prüft Teilnehmergrenze, Zugriffstrennung, private Aufgaben, doppelte Antworten, einen synchronisierten Treffer, Pause und Fortsetzung, Wiederbeitritt, getrennte Räume und Ablauf. Der Browser-Kurztest prüft Lehrerraum, QR-Anzeige und den Schülerbeitritt mit Live-Teamzuordnung. Ein Test mit 35 physischen Geräten oder über einen externen Hoster gehört zum Pilotbetrieb.

Der eingebundene QR-Generator steht unter der MIT-Lizenz in `public/vendor/`.
