# Cudy Switch for Home Assistant

Shows what is connected to each port of a Cudy switch with a web interface, with link speed, throughput and data volume. Everything runs locally and read-only: the integration never changes switch settings.

*Deutsche Anleitung [weiter unten](#deutsch).*

> This is an unofficial community project. It is not affiliated with or endorsed by Cudy.

![Dashboard card of a 16-port switch, with example values](images/card-en.png)

## Features

- Detects the model, the number of ports and whether the login needs a username. There are no per-model settings.
- Device names per port, see [Device names](#device-names).
- Dashboard card included: add the card, pick the switch, done.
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
   ```

## Device names

For each device the first available name is used:

1. **Custom name:** *Settings → Devices & services → Cudy Switch → Configure*. Pick a device or enter a MAC address. The name follows the device to any port and applies to all Cudy switches.
2. **FRITZ!Box**, if its IP address is set.
3. **Home Assistant:** the device list, then `device_tracker` entities with a `mac` attribute, which many router integrations provide. Names that only repeat the MAC address are skipped.
4. **MAC address.**

## Good to know

- The switch allows only one session. Reading the devices (every 30 minutes by default) ends an open session in its web interface. Link, speed and throughput are read every minute without logging in.
- The switch only offers unencrypted HTTP, so the password travels unencrypted through your local network.
- Names of switches, routers and repeaters are shown first when several devices are behind one port. "+5" means five more devices.
- Sensors for single port values (speed, throughput, data volume, errors) exist but are disabled. Enable the ones you need, for example for automations.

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
2. Im Dashboard *Karte hinzufügen → Cudy Switch* und den Switch auswählen.

## Gerätenamen

Für jedes Gerät gilt der erste vorhandene Name:

1. **Eigener Name:** *Einstellungen → Geräte & Dienste → Cudy Switch → Konfigurieren*. Gerät auswählen oder MAC-Adresse eingeben. Der Name wandert mit dem Gerät an jeden Port und gilt für alle Cudy-Switche.
2. **FRITZ!Box**, falls ihre IP-Adresse eingetragen ist.
3. **Home Assistant:** die Geräteliste, danach `device_tracker` mit dem Attribut `mac`, das viele Router-Integrationen liefern. Namen, die nur die MAC-Adresse wiederholen, werden übersprungen.
4. **MAC-Adresse.**

## Gut zu wissen

- Der Switch erlaubt nur eine Sitzung. Das Auslesen der Geräte (Vorgabe alle 30 Minuten) beendet eine offene Sitzung in seiner Weboberfläche. Link, Speed und Durchsatz werden jede Minute ohne Anmeldung gelesen.
- Der Switch bietet nur unverschlüsseltes HTTP. Das Passwort geht also unverschlüsselt durch dein Heimnetz.
- Hängen mehrere Geräte hinter einem Port, stehen Switche, Router und Repeater vorn. „+5“ heißt: fünf weitere Geräte.
- Sensoren für einzelne Portwerte (Speed, Durchsatz, Datenmenge, Fehler) sind angelegt, aber ausgeschaltet. Schalte die ein, die du brauchst, zum Beispiel für Automationen.

## Entstehung

Diese Integration wurde mit Unterstützung von Claude (KI von Anthropic) entwickelt und an echten Geräten getestet, siehe Tabelle der getesteten Modelle.

Haftung: Nutzung auf eigene Gefahr, ohne Gewährleistung. Es gilt die MIT-Lizenz, siehe LICENSE.
