"""Stellt dem KI-Dienst die Bilder eines laufenden Auftrags bereit."""
from pathlib import Path

from homeassistant.components.media_player import MediaClass
from homeassistant.components.media_source import BrowseMediaSource, MediaSource, PlayMedia, Unresolvable

from . import DOMAIN


async def async_get_media_source(hass):
    return PlanSource(hass)


class PlanSource(MediaSource):
    name = "Dienstkalender"

    def __init__(self, hass):
        super().__init__(DOMAIN)
        self.hass = hass

    async def async_resolve_media(self, item):
        plans = self.hass.data.get(DOMAIN, {}).get("plans")
        f = plans and plans.files.get(item.identifier)
        if not f:
            raise Unresolvable("Datei nicht mehr vorhanden")
        return PlayMedia("", f[1], path=Path(f[0]))

    async def async_browse_media(self, item):
        return BrowseMediaSource(domain=DOMAIN, identifier=None, media_class=MediaClass.DIRECTORY, media_content_type="",
                                 title=self.name, can_play=False, can_expand=True, children=[])
