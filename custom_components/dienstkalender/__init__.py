"""Reicht /dienstkalender/ an die App „Dienstkalender“ weiter.

Die Seite hat eine eigene Anmeldung. Weitergegeben werden nur die Teile einer Anfrage,
die der Kalender braucht; Anmeldedaten von Home Assistant erreichen ihn nicht.
"""
from __future__ import annotations

import asyncio
import hashlib
import re

from aiohttp import ClientError, ClientTimeout, web

from homeassistant.components.http import HomeAssistantView
from homeassistant.helpers.aiohttp_client import async_get_clientsession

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
    return True


async def async_unload_entry(hass, entry):
    hass.data[DOMAIN]["on"] = False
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
        if not self.hass.data[DOMAIN]["on"] or not PATH_OK.fullmatch(path) or ".." in path:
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
