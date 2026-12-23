"""Einrichtung, Aenderung und erneute Anmeldung ueber die Oberflaeche.

Erst wird die Adresse abgefragt, dann genau die Felder, die der Switch zur Anmeldung zeigt.
"""

from collections.abc import Mapping
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigEntryState,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.const import CONF_HOST, CONF_MAC, CONF_NAME, CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    ObjectSelector,
    ObjectSelectorConfig,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import (
    Abfrage,
    CudyAnmeldung,
    CudyClient,
    CudyFehler,
    Geraet,
    mac_kurz,
    mac_lesbar,
)
from .const import (
    CONF_COMMUNITY,
    CONF_FRITZBOX,
    CONF_INTERVAL,
    CONF_NAMES,
    DEFAULT_INTERVAL,
    DOMAIN,
)
from .snmp import snmp_lesen

# "new-password" haelt Browser davon ab, ein gespeichertes fremdes Passwort einzusetzen
PASSWORT = TextSelector(
    TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="new-password")
)
MINUTEN = NumberSelector(
    NumberSelectorConfig(
        min=5, max=1440, step=1, mode=NumberSelectorMode.BOX, unit_of_measurement="min"
    )
)


def _adresse(vorgabe: Mapping[str, Any]) -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_HOST, default=vorgabe.get(CONF_HOST, vol.UNDEFINED)): str,
            vol.Optional(
                CONF_FRITZBOX,
                description={"suggested_value": vorgabe.get(CONF_FRITZBOX, "")},
            ): str,
            vol.Required(
                CONF_INTERVAL, default=vorgabe.get(CONF_INTERVAL, DEFAULT_INTERVAL)
            ): MINUTEN,
        }
    )


def _anmeldung(geraet: Geraet, vorgabe: Mapping[str, Any], neu: bool) -> vol.Schema:
    felder: dict[Any, Any] = {}
    if geraet.braucht_benutzer:
        felder[vol.Required(CONF_USERNAME, default=vorgabe.get(CONF_USERNAME, "admin"))] = str
    # Das gespeicherte Passwort wird nie ins Formular zurueckgegeben
    felder[vol.Required(CONF_PASSWORD) if neu else vol.Optional(CONF_PASSWORD)] = PASSWORT
    return vol.Schema(felder)


def _mit_snmp(schema: vol.Schema, vorgabe: Mapping[str, Any]) -> vol.Schema:
    feld = vol.Optional(
        CONF_COMMUNITY, description={"suggested_value": vorgabe.get(CONF_COMMUNITY, "")}
    )
    return schema.extend({feld: str})


def _namensliste(bekannt: Mapping[str, str]) -> ObjectSelector:
    """Liste aus MAC und Name; bekannt sind die Geraete am Switch (MAC -> bisheriger Name)."""
    auswahl = [
        SelectOptionDict(value=lang, label=name if name == lang else f"{name} ({lang})")
        for lang, name in sorted(
            ((mac_lesbar(m), n) for m, n in bekannt.items()), key=lambda b: b[1].lower()
        )
    ]
    return ObjectSelector(
        ObjectSelectorConfig(
            multiple=True,
            label_field=CONF_NAME,
            description_field=CONF_MAC,
            translation_key=CONF_NAMES,
            fields={
                CONF_MAC: {
                    "required": True,
                    "selector": SelectSelector(
                        SelectSelectorConfig(
                            options=auswahl, custom_value=True, mode=SelectSelectorMode.DROPDOWN
                        )
                    ),
                },
                CONF_NAME: {"required": True, "selector": TextSelector()},
            },
        )
    )


class CudyOptionsFlow(OptionsFlowWithReload):
    """Eigene Namen; sie haben Vorrang vor allen anderen Quellen."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Zeigt und speichert die Namensliste."""
        eintrag = self.config_entry
        errors: dict[str, str] = {}
        if user_input is not None:
            liste = user_input.get(CONF_NAMES, [])
            namen = {mac_kurz(n[CONF_MAC]): n[CONF_NAME].strip() for n in liste}
            if None in namen:
                errors[CONF_NAMES] = "invalid_mac"
            elif len(namen) < len(liste):
                errors[CONF_NAMES] = "duplicate_mac"
            elif not all(namen.values()):
                errors[CONF_NAMES] = "empty_name"
            else:
                return self.async_create_entry(
                    data={CONF_NAMES: [{CONF_MAC: m, CONF_NAME: n} for m, n in namen.items()]}
                )
        else:
            liste = [
                {CONF_MAC: mac_lesbar(n[CONF_MAC]), CONF_NAME: n[CONF_NAME]}
                for n in eintrag.options.get(CONF_NAMES, [])
            ]
        bekannt = {}
        if eintrag.state is ConfigEntryState.LOADED:
            bekannt = {m: n for m, (n, _) in eintrag.runtime_data.geraete.benennen().items()}
        feld = vol.Optional(CONF_NAMES, description={"suggested_value": liste})
        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema({feld: _namensliste(bekannt)}),
            errors=errors,
        )


class CudyConfigFlow(ConfigFlow, domain=DOMAIN):
    """Dialoge der Integration."""

    VERSION = 1

    _daten: dict[str, Any]
    _geraet: Geraet

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> CudyOptionsFlow:
        """Eigene Namen stehen unter "Konfigurieren"."""
        return CudyOptionsFlow()

    async def _erkennen(self, host: str) -> dict[str, str]:
        try:
            self._geraet = await self.hass.async_add_executor_job(CudyClient(host).erkennen)
        except CudyFehler:
            return {"base": "cannot_connect"}
        return {}

    async def _pruefen(self, daten: Mapping[str, Any]) -> tuple[Abfrage | None, dict[str, str]]:
        client = CudyClient(daten[CONF_HOST], daten[CONF_PASSWORD], daten.get(CONF_USERNAME, ""))
        try:
            info = await self.hass.async_add_executor_job(client.lesen, False)
        except CudyAnmeldung:
            return None, {"base": "invalid_auth"}
        except CudyFehler:
            return None, {"base": "cannot_connect"}
        if community := daten.get(CONF_COMMUNITY):
            try:
                await self.hass.async_add_executor_job(
                    snmp_lesen, daten[CONF_HOST], community, 1
                )
            except CudyFehler:
                return None, {CONF_COMMUNITY: "snmp"}
        return info, {}

    def _platzhalter(self) -> dict[str, str]:
        return {"modell": self._geraet.modell}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Neuer Switch: Adresse."""
        errors: dict[str, str] = {}
        if user_input is not None:
            errors = await self._erkennen(user_input[CONF_HOST])
            if not errors:
                self._daten = {CONF_FRITZBOX: "", **user_input}
                return await self.async_step_login()
        return self.async_show_form(
            step_id="user", data_schema=_adresse(user_input or {}), errors=errors
        )

    async def async_step_login(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Neuer Switch: Anmeldung."""
        errors: dict[str, str] = {}
        if user_input is not None:
            daten = {**self._daten, **user_input}
            info, errors = await self._pruefen(daten)
            if info:
                await self.async_set_unique_id(info.mac)
                self._abort_if_unique_id_configured()
                return self.async_create_entry(title=info.name, data=daten)
        vorgabe = user_input or {}
        return self.async_show_form(
            step_id="login",
            data_schema=_mit_snmp(_anmeldung(self._geraet, vorgabe, True), vorgabe),
            errors=errors,
            description_placeholders=self._platzhalter(),
        )

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Bestehenden Switch aendern: Adresse."""
        errors: dict[str, str] = {}
        if user_input is not None:
            errors = await self._erkennen(user_input[CONF_HOST])
            if not errors:
                self._daten = {CONF_FRITZBOX: "", **user_input}
                return await self.async_step_reconfigure_login()
        return self.async_show_form(
            step_id="reconfigure",
            data_schema=_adresse(user_input or self._get_reconfigure_entry().data),
            errors=errors,
        )

    async def async_step_reconfigure_login(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Bestehenden Switch aendern: Anmeldung; leeres Passwort behaelt das alte."""
        entry = self._get_reconfigure_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            daten = {**self._daten, **user_input}
            daten[CONF_PASSWORD] = user_input.get(CONF_PASSWORD) or entry.data[CONF_PASSWORD]
            info, errors = await self._pruefen(daten)
            if info:
                await self.async_set_unique_id(info.mac)
                self._abort_if_unique_id_mismatch(reason="wrong_device")
                return self.async_update_reload_and_abort(entry, data=daten)
        vorgabe = user_input or entry.data
        return self.async_show_form(
            step_id="reconfigure_login",
            data_schema=_mit_snmp(_anmeldung(self._geraet, vorgabe, False), vorgabe),
            errors=errors,
            description_placeholders=self._platzhalter(),
        )

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        """Der Switch hat die Anmeldung abgelehnt."""
        if await self._erkennen(entry_data[CONF_HOST]):
            self._geraet = Geraet("Switch", CONF_USERNAME in entry_data)
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Fragt die Anmeldung neu ab."""
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            info, errors = await self._pruefen({**entry.data, **user_input})
            if info:
                await self.async_set_unique_id(info.mac)
                self._abort_if_unique_id_mismatch(reason="wrong_device")
                return self.async_update_reload_and_abort(entry, data_updates=user_input)
        vorgabe = user_input or entry.data
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=_anmeldung(self._geraet, vorgabe, True),
            errors=errors,
        )
