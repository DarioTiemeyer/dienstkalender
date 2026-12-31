"""Reicht /dienstkalender/ an die App „Dienstkalender“ weiter.

Die Seite hat eine eigene Anmeldung. Weitergegeben werden nur die Teile einer Anfrage,
die der Kalender braucht; Anmeldedaten von Home Assistant erreichen ihn nicht.
"""
from __future__ import annotations

import asyncio
import hashlib
import re

from aiohttp import ClientError, ClientTimeout, web
import voluptuous as vol

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.service import async_register_admin_service

from .plan import Plans

DOMAIN = "dienstkalender"
PREFIX = "/dienstkalender"
TARGET = "http://89d6721a-dienstkalender:8080"
MAX_BODY = 2_000_000
MAX_PLAN = 14_000_000
PASS_IN = ("Content-Type", "Origin", "Host", "X-Kalender")
PASS_OUT = ("Content-Type", "Cache-Control", "Content-Security-Policy", "Content-Disposition",
            "Referrer-Policy", "X-Content-Type-Options", "X-Kalender", "Location", "Set-Cookie")
PATH_OK = re.compile(r"[A-Za-z0-9._/-]*")
COOKIE = re.compile(r"(?:^|;\s*)(dk=[A-Za-z0-9_-]+)")


async def async_setup_entry(hass, entry):
    data = hass.data.setdefault(DOMAIN, {"view": False, "plans": Plans(hass)})
    data["on"] = True
    if not data["view"]:
        hass.http.register_view(KalenderView(hass))
        data["view"] = True
    _actions(hass)
    return True


def _actions(hass):
    """dienstkalender.lesen und dienstkalender.eintragen, nur für Administratoren."""

    async def intern(method, data=None):
        try:
            async with async_get_clientsession(hass).request(
                method, f"{TARGET}/intern", json=data, headers={"X-Intern": "1"}, timeout=ClientTimeout(total=20),
            ) as r:
                out = await r.json()
                if r.status == 400:
                    raise ServiceValidationError(out.get("fehler"))
                r.raise_for_status()
                return out
        except (ClientError, asyncio.TimeoutError, OSError) as e:
            raise HomeAssistantError("Der Dienstkalender ist gerade nicht erreichbar.") from e

    async def read(call):
        a, b, d = call.data["von"].isoformat(), call.data["bis"].isoformat(), await intern("GET")
        days = {}
        for key, month in d["months"].items():
            for day, duties in (month.get("d") or {}).items():
                date = f"{key[:7]}-{day}"
                if a <= date <= b:
                    days.setdefault(date, {})[key[8:]] = duties
        # Wiederholungen beginnen oft vor dem Zeitraum und gehören dazu
        events = [{"id": k, **v} for k, v in d["events"].items() if v.get("s", "") <= b and (v.get("r") or (v.get("e") or v.get("s", "")) >= a)]
        return {"personen": d["personen"], "tage": dict(sorted(days.items())), "termine": sorted(events, key=lambda v: (v["s"], v.get("f") or ""))}

    async def write(call):
        return await intern("POST", dict(call.data))

    async_register_admin_service(hass, DOMAIN, "lesen", read, vol.Schema({vol.Required("von"): cv.date, vol.Required("bis"): cv.date}), SupportsResponse.ONLY)
    async_register_admin_service(hass, DOMAIN, "eintragen", write, vol.Schema({
        vol.Optional("tage"): [dict], vol.Optional("termine"): [dict], vol.Optional("termine_loeschen"): [str]}), SupportsResponse.OPTIONAL)


async def async_unload_entry(hass, entry):
    hass.data[DOMAIN]["on"] = False
    for name in ("lesen", "eintragen"):
        hass.services.async_remove(DOMAIN, name)
    return True


class KalenderView(HomeAssistantView):
    url = PREFIX + "/{path:.*}"
    extra_urls = [PREFIX]
    name = "dienstkalender"
    requires_auth = False

    def __init__(self, hass):
        self.hass = hass

    async def get(self, request, path=None):
        if path is None:
            return web.Response(status=302, headers={"Location": PREFIX + "/"})
        return await self._forward(request, path)

    async def post(self, request, path=None):
        return await self._forward(request, path or "")

    async def _plan(self, request, key):
        """Dienstplan lesen lassen. Nur für Geräte, die im Kalender angemeldet sind."""
        cookie = COOKIE.search(request.headers.get("Cookie", ""))
        if not cookie or request.headers.get("X-Kalender") != "1":
            return web.json_response({"fehler": "nicht angemeldet"}, status=401)
        try:
            async with async_get_clientsession(self.hass).get(
                f"{TARGET}/me.js", headers={"Cookie": cookie[1]}, timeout=ClientTimeout(total=15),
            ) as r:
                if r.status != 200:
                    return web.json_response({"fehler": "nicht angemeldet"}, status=401)
        except (ClientError, asyncio.TimeoutError, OSError):
            return web.Response(status=502)
        plans, owner = self.hass.data[DOMAIN]["plans"], hashlib.sha256(cookie[1].encode()).hexdigest()
        if request.method == "GET":
            job = plans.get(owner, key)
            return web.json_response(job or {"fehler": "unbekannt"}, status=200 if job else 404, headers={"Cache-Control": "no-store"})
        if key or (request.content_length or MAX_PLAN + 1) > MAX_PLAN:
            return web.json_response({"fehler": "zu groß"}, status=413)
        if not self.hass.services.has_service("ai_task", "generate_data"):
            return web.json_response({"fehler": "keine KI"}, status=501)
        try:
            job = plans.start(owner, await request.read())
        except ValueError:
            return web.json_response({"fehler": "ungültig"}, status=400)
        if not job:
            return web.json_response({"fehler": "zu viele"}, status=429)
        return web.json_response({"id": job})

    async def _forward(self, request, path):
        if not self.hass.data[DOMAIN]["on"] or not PATH_OK.fullmatch(path) or ".." in path or path.strip("/").startswith("intern"):
            return web.Response(status=404)
        if path == "api/plan" or path.startswith("api/plan/"):
            return await self._plan(request, path[9:])
        if (request.content_length or 0) > MAX_BODY:
            return web.Response(status=413)
        headers = {k: request.headers[k] for k in PASS_IN if k in request.headers}
        headers["X-Forwarded-For"] = request.remote or ""
        headers["X-Forwarded-Prefix"] = PREFIX
        if cookie := COOKIE.search(request.headers.get("Cookie", "")):
            headers["Cookie"] = cookie[1]
        body = await request.read() if request.method == "POST" else None
        if body and len(body) > MAX_BODY:
            return web.Response(status=413)
        try:
            async with async_get_clientsession(self.hass).request(
                request.method, f"{TARGET}/{path}", params=request.query, headers=headers, data=body,
                allow_redirects=False, timeout=ClientTimeout(total=20),
            ) as r:
                out = web.Response(status=r.status, body=await r.read())
                for k in PASS_OUT:
                    if k in r.headers:
                        out.headers[k] = r.headers[k]
                return out
        except (ClientError, asyncio.TimeoutError, OSError):
            return web.Response(status=502, text="Der Dienstkalender ist gerade nicht erreichbar.")
