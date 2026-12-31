"""Reicht /dienstkalender/ an die App „Dienstkalender“ weiter.

Die Seite hat eine eigene Anmeldung. Weitergegeben werden nur die Teile einer Anfrage,
die der Kalender braucht; Anmeldedaten von Home Assistant erreichen ihn nicht.
"""
from __future__ import annotations

import asyncio
import re

from aiohttp import ClientError, ClientTimeout, web

from homeassistant.components.http import HomeAssistantView
from homeassistant.helpers.aiohttp_client import async_get_clientsession

DOMAIN = "dienstkalender"
PREFIX = "/dienstkalender"
TARGET = "http://89d6721a-dienstkalender:8080"
MAX_BODY = 2_000_000
PASS_IN = ("Content-Type", "Origin", "Host", "X-Kalender")
PASS_OUT = ("Content-Type", "Cache-Control", "Content-Security-Policy", "Content-Disposition",
            "Referrer-Policy", "X-Content-Type-Options", "X-Kalender", "Location", "Set-Cookie")
PATH_OK = re.compile(r"[A-Za-z0-9._/-]*")
COOKIE = re.compile(r"(?:^|;\s*)(dk=[A-Za-z0-9_-]+)")


async def async_setup_entry(hass, entry):
    data = hass.data.setdefault(DOMAIN, {"view": False})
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

    async def _forward(self, request, path):
        if not self.hass.data[DOMAIN]["on"] or not PATH_OK.fullmatch(path) or ".." in path:
            return web.Response(status=404)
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
