# Cudy Switch for Home Assistant

Shows what is connected to each port of a Cudy switch with a web interface, with link speed, throughput and data volume. Everything runs locally and read-only: the integration never changes switch settings.

*Deutsche Anleitung [weiter unten](#deutsch).*

> This is an unofficial community project. It is not affiliated with or endorsed by Cudy.

![Dashboard card of a 16-port switch, with example values](images/card-en.png)

## Features

- Detects the model, the number of ports and whether the login needs a username. There are no per-model settings.
- Device names per port, see [Device names](#device-names).
- Dashboard card included: add the card, pick the switch, done.
- Second card with an overview of the whole network, see [Topology card](#topology-card).
- Third card with the history of each port, see [Statistics card](#statistics-card).
- Shows which ports connect your switches and which ports have several devices, see [Uplinks](#uplinks-and-ports-with-several-devices).
- Error counters and uptime via SNMP (optional).
- English and German.

## Tested models

| Model | Hardware | Firmware |
|---|---|---|
| GS1016E | V1.0 | 1.1.5 |
| GS108E | V1.0 | 1.0.3 |

Reports about other models are welcome.

## Installation

Requires Home Assistant 2026.12 or later.

**Marketplace (HACS):** add `https://github.com/peter9091/ha-cudy-switch` as a custom repository of type *Integration*, download it and restart Home Assistant.

**Manually:** copy `custom_components/cudy_switch` to `/config/custom_components/` and restart Home Assistant.

## Setup

1. *Settings → Devices & services → Add integration → Cudy Switch*. Enter the IP address of the switch; the login page follows.
2. In a dashboard choose *Add card → Cudy Switch* and select the switch. In YAML:

   ```yaml
   type: custom:cudy-switch-card
   device_id: <device ID of the switch>
   # optional, colors as red/green/blue from 0 to 255:
   heatmap: true                  # false turns off the shading
   heatmap_color: [42, 120, 214]
   frame_color: [3, 169, 244]     # uplinks and ports with several devices
   ```

   The values shown are the defaults. All options are also in the card editor. The heatmap shades throughput and data volume; without it the numbers stay visible.

## Uplinks and ports with several devices

Ports with more than one device have a colored frame, blue by default:

- **"Uplink → Port 5":** another configured Cudy switch is on this port, connected through its port 5. The integration compares the MAC tables of all switches you have added.
- **"6 devices":** everything else, for example an access point, an unmanaged switch or a computer with virtual machines.

Hover over or tap a name to see all devices on the port. Hover over or tap a socket to highlight its tile, and the other way round.

Unmanaged switches between two Cudy switches are invisible. After replugging, the display is correct once both switches have been read again.

## Topology card

![Topology card with router, three switches and access points, with example values](images/topology-en.png)

Choose *Add card → Cudy Topology*, there is nothing to set up. In YAML:

```yaml
type: custom:cudy-topology-card
# optional:
title: Network
router: "02:00:00:00:00:01"   # MAC address, only if the router is not detected
animation: dashes             # dashes, comets, stream, pulses or off
```

- **Lines** show the ports at both ends and the current throughput, ↓ towards the devices. If there is not enough room for the diagram, the boxes are stacked.
- **Data flow:** blue runs towards the devices, orange back, faster with more throughput (logarithmic). Inside the switch boxes a short line shows it for each port. It follows the values read every minute. Choose the animation in the card editor; none is shown if your device is set to reduce motion:
  - **Dashes** (default): short dashes beside the lines.
  - **Comets:** glowing dots with a tail, more and larger ones with more throughput.
  - **Light stream:** the line itself glows and flows, wider and brighter with more throughput.
  - **Pulses:** single bursts, denser with more throughput; the box they reach lights up.
  - **Off:** no animation.
- **Router:** the default gateway of Home Assistant. If it is not detected, for example in Docker without host networking, select it in the card editor.
- **Access points and repeaters:** with `device_tracker` entities that have a `connected_to` attribute, as provided by FRITZ!Box Tools, devices are assigned to their access point, and repeaters connected by Wi-Fi get a dashed line. Without them, the card shows the devices behind a port as one group.
- **MAC addresses of the switches themselves:** Cudy switches also send from the addresses directly after their own one, main address + port number. For all switches you have added, the integration does not count these as devices, unless they have a name. This is an observation, not documented by Cudy.
- Devices that have been silent for a while disappear from the MAC table of the switch and therefore from the card. Unmanaged switches are invisible.

## Statistics card

![Statistics card with throughput and data volume of one port, with example values](images/statistics-en.png)

Choose *Add card → Cudy Statistics*. The card finds all configured switches; pick a switch and a port at the top. In YAML:

```yaml
type: custom:cudy-statistics-card
# optional:
title: Port statistics
```

- **Turn on recording:** the history needs two sensors per port, received and sent data volume, and these are disabled by default. An administrator turns them on for all ports with one click in the card: 32 sensors for a switch with 16 ports. Home Assistant reloads the integration about 30 seconds later. The history starts at that moment.
- **Directions** are from the point of view of the device: "Device sends" is what the port receives.
- **Throughput** is shown minute by minute, as often as the switch is read, and updates by itself. It comes from the recorder history: if you shorten its retention to less than a day, the chart starts later. Times when Home Assistant or the switch was down stay empty; after a start, the counters are unknown for one minute. Hours and days are added once each hour is complete.
- Behind an access point or another switch, the card shows the total of all devices on the port.
- To stop recording, disable the sensors again under *Settings → Devices & services → Entities*.

## Device names

For each device the first available name is used:

1. **Custom name:** *Settings → Devices & services → Cudy Switch → Configure*. Pick a device or enter a MAC address. The name follows the device to any port and applies to all Cudy switches.
2. **FRITZ!Box**, if its IP address is set.
3. **Home Assistant:** the device list, then `device_tracker` entities with a `mac` attribute, which many router integrations provide. Names that only repeat the MAC address are skipped.
4. **MAC address.**

## Good to know

- The switch allows only one session. Reading the devices (every 30 minutes by default and shortly after a port gets a link) ends an open session in its web interface. Link, speed and throughput are read every minute without logging in.
- The integration uses unencrypted HTTP, so the password travels unencrypted through your local network. Some switches also offer HTTPS; the integration does not use it yet.
- Names of switches, routers and repeaters are shown first when several devices are behind one port. "+5" means five more devices.
- Sensors for single port values (speed, throughput, data volume, errors) exist but are disabled. Enable the ones you need, for example for automations. The statistics card enables the data volume for all ports on request.

## How this was made

This integration was developed with the help of Claude (an AI by Anthropic) and tested on real devices, see the table of tested models.

Disclaimer: Use at your own risk, without warranty. Licensed under the MIT License, see LICENSE.

---

# Deutsch

Zeigt für einen Cudy-Switch mit Weboberfläche, was an jedem Port hängt, mit Speed, Durchsatz und Datenmenge. Alles läuft lokal und nur lesend: Die Integration ändert nie Einstellungen am Switch.

> Inoffizielles Community-Projekt, nicht mit Cudy verbunden und nicht von Cudy unterstützt.

![Dashboard-Karte eines Switches mit 16 Ports, mit Beispielwerten](images/card-de.png)

## Funktionen

- Erkennt Modell, Portanzahl und ob zur Anmeldung ein Benutzername nötig ist. Es gibt keine Einstellungen je Modell.
- Gerätenamen je Port, siehe [Gerätenamen](#gerätenamen).
- Dashboard-Karte inklusive: Karte hinzufügen, Switch auswählen, fertig.
- Zweite Karte mit einer Übersicht des ganzen Netzwerks, siehe [Topologie-Karte](#topologie-karte).
- Dritte Karte mit dem Verlauf je Port, siehe [Statistik-Karte](#statistik-karte).
- Zeigt, über welche Ports deine Switche verbunden sind und wo mehrere Geräte hängen, siehe [Uplinks](#uplinks-und-ports-mit-mehreren-geräten).
- Fehlerzähler und Laufzeit per SNMP (freiwillig).

## Getestete Modelle

| Modell | Hardware | Firmware |
|---|---|---|
| GS1016E | V1.0 | 1.1.5 |
| GS108E | V1.0 | 1.0.3 |

Rückmeldungen zu anderen Modellen sind willkommen.

## Installation

Benötigt Home Assistant 2026.12 oder neuer.

**Marketplace (HACS):** `https://github.com/peter9091/ha-cudy-switch` als benutzerdefiniertes Repository vom Typ *Integration* hinzufügen, herunterladen und Home Assistant neu starten.

**Von Hand:** `custom_components/cudy_switch` nach `/config/custom_components/` kopieren und Home Assistant neu starten.

## Einrichtung

1. *Einstellungen → Geräte & Dienste → Integration hinzufügen → Cudy Switch*. IP-Adresse des Switches eintragen, danach folgt die Anmeldung.
2. Im Dashboard *Karte hinzufügen → Cudy Switch* und den Switch auswählen. In YAML:

   ```yaml
   type: custom:cudy-switch-card
   device_id: <Geräte-ID des Switches>
   # freiwillig, Farben als Rot/Grün/Blau von 0 bis 255:
   heatmap: true                  # false schaltet die Färbung ab
   heatmap_color: [42, 120, 214]
   frame_color: [3, 169, 244]     # Uplinks und Ports mit mehreren Geräten
   ```

   Die gezeigten Werte sind die Vorgaben. Alle Optionen gibt es auch im Karteneditor. Die Heatmap färbt Durchsatz und Datenmenge ein, ohne sie bleiben die Zahlen sichtbar.

## Uplinks und Ports mit mehreren Geräten

Ports mit mehr als einem Gerät haben einen farbigen Rahmen, ab Werk blau:

- **„Uplink → Port 5“:** Hier hängt ein anderer eingerichteter Cudy-Switch, verbunden über seinen Port 5. Dafür vergleicht die Integration die MAC-Tabellen aller hinzugefügten Switche.
- **„6 Geräte“:** alles andere, etwa ein Access Point, ein unverwalteter Switch oder ein Rechner mit virtuellen Maschinen.

Name überfahren oder antippen zeigt alle Geräte am Port. Buchse überfahren oder antippen hebt das passende Feld hervor und umgekehrt.

Unverwaltete Switche zwischen zwei Cudy-Switchen sind nicht zu sehen. Nach dem Umstecken stimmt die Anzeige, sobald beide Switche neu ausgelesen sind.

## Topologie-Karte

![Topologie-Karte mit Router, drei Switchen und Access Points, mit Beispielwerten](images/topology-de.png)

*Karte hinzufügen → Cudy Topology* auswählen, einzustellen ist nichts. In YAML:

```yaml
type: custom:cudy-topology-card
# freiwillig:
title: Netzwerk
router: "02:00:00:00:00:01"   # MAC-Adresse, nur falls der Router nicht erkannt wird
animation: dashes             # dashes, comets, stream, pulses oder off
```

- **Linien** zeigen die Ports an beiden Enden und den aktuellen Durchsatz, ↓ zu den Geräten hin. Reicht der Platz für das Diagramm nicht, stehen die Kästen untereinander.
- **Datenfluss:** Blau läuft zu den Geräten hin, Orange zurück, bei mehr Durchsatz schneller (logarithmisch). In den Switch-Kästen zeigt ihn eine kurze Leitung je Port. Grundlage sind die Werte, die jede Minute gelesen werden. Die Animation wählst du im Karteneditor; soll dein Gerät Bewegung reduzieren, erscheint keine:
  - **Striche** (Vorgabe): kurze Striche neben den Linien.
  - **Kometen:** Leuchtpunkte mit Schweif, bei mehr Durchsatz mehr und größere.
  - **Lichtstrom:** Die Leitung selbst leuchtet und strömt, bei mehr Durchsatz dicker und heller.
  - **Pulse:** einzelne Stöße, bei mehr Durchsatz dichter; der Kasten am Ziel leuchtet auf.
  - **Aus:** keine Animation.
- **Router:** das Standard-Gateway von Home Assistant. Wird er nicht erkannt, etwa in Docker ohne Host-Netzwerk, wählst du ihn im Karteneditor aus.
- **Access Points und Repeater:** Mit `device_tracker`, die ein Attribut `connected_to` haben, wie bei FRITZ!Box Tools, stehen die Geräte bei ihrem Access Point, und per WLAN verbundene Repeater bekommen eine gestrichelte Linie. Ohne sie zeigt die Karte die Geräte hinter einem Port als eine Gruppe.
- **MAC-Adressen der Switche selbst:** Cudy-Switche senden auch mit den Adressen direkt nach ihrer eigenen, Hauptadresse + Portnummer. Bei allen hinzugefügten Switchen zählt die Integration sie nicht als Geräte, außer sie haben einen Namen. Das ist eine Beobachtung, von Cudy nicht dokumentiert.
- Geräte, die länger still sind, verschwinden aus der MAC-Tabelle des Switches und damit aus der Karte. Unverwaltete Switche sind nicht zu sehen.

## Statistik-Karte

![Statistik-Karte mit Durchsatz und Datenmenge eines Ports, mit Beispielwerten](images/statistics-de.png)

*Karte hinzufügen → Cudy Statistics* auswählen. Die Karte findet alle eingerichteten Switche, oben wählst du Switch und Port. In YAML:

```yaml
type: custom:cudy-statistics-card
# freiwillig:
title: Port-Statistik
```

- **Aufzeichnung einschalten:** Der Verlauf braucht zwei Sensoren je Port, empfangene und gesendete Datenmenge, und die sind ab Werk aus. Ein Administrator schaltet sie in der Karte mit einem Klick für alle Ports ein, bei 16 Ports sind das 32 Sensoren. Home Assistant lädt die Integration etwa 30 Sekunden später neu. Der Verlauf beginnt in diesem Moment.
- **Richtung** aus Sicht des Geräts: „Gerät sendet“ ist das, was der Port empfängt.
- **Durchsatz** erscheint in Minutenwerten, so oft wird der Switch gelesen, und aktualisiert sich von selbst. Er kommt aus dem Verlauf des Recorders: Hebt der weniger als einen Tag auf, beginnt das Diagramm später. Zeiten, in denen Home Assistant oder der Switch aus war, bleiben leer; nach einem Start sind die Zähler eine Minute lang unbekannt. Stunden und Tage wachsen immer dann, wenn eine Stunde voll ist.
- Hinter einem Access Point oder einem anderen Switch zeigt die Karte die Summe aller Geräte am Port.
- Zum Abschalten deaktivierst du die Sensoren wieder unter *Einstellungen → Geräte & Dienste → Entitäten*.

## Gerätenamen

Für jedes Gerät gilt der erste vorhandene Name:

1. **Eigener Name:** *Einstellungen → Geräte & Dienste → Cudy Switch → Konfigurieren*. Gerät auswählen oder MAC-Adresse eingeben. Der Name wandert mit dem Gerät an jeden Port und gilt für alle Cudy-Switche.
2. **FRITZ!Box**, falls ihre IP-Adresse eingetragen ist.
3. **Home Assistant:** die Geräteliste, danach `device_tracker` mit dem Attribut `mac`, das viele Router-Integrationen liefern. Namen, die nur die MAC-Adresse wiederholen, werden übersprungen.
4. **MAC-Adresse.**

## Gut zu wissen

- Der Switch erlaubt nur eine Sitzung. Das Auslesen der Geräte (Vorgabe alle 30 Minuten, dazu kurz nachdem ein Port Link bekommt) beendet eine offene Sitzung in seiner Weboberfläche. Link, Speed und Durchsatz werden jede Minute ohne Anmeldung gelesen.
- Die Integration nutzt unverschlüsseltes HTTP. Das Passwort geht also unverschlüsselt durch dein Heimnetz. Manche Switche bieten auch HTTPS an, das nutzt die Integration noch nicht.
- Hängen mehrere Geräte hinter einem Port, stehen Switche, Router und Repeater vorn. „+5“ heißt: fünf weitere Geräte.
- Sensoren für einzelne Portwerte (Speed, Durchsatz, Datenmenge, Fehler) sind angelegt, aber ausgeschaltet. Schalte die ein, die du brauchst, zum Beispiel für Automationen. Die Datenmenge schaltet die Statistik-Karte auf Wunsch für alle Ports ein.

## Entstehung

Diese Integration wurde mit Unterstützung von Claude (KI von Anthropic) entwickelt und an echten Geräten getestet, siehe Tabelle der getesteten Modelle.

Haftung: Nutzung auf eigene Gefahr, ohne Gewährleistung. Es gilt die MIT-Lizenz, siehe LICENSE.
