"""The concrete request handler: HTTP verbs wired to the API router and static files."""

import urllib.parse

from devserver.projects.proxy import projects_route
from devserver.web import companion_log
from devserver.web.api_router import handle_api
from devserver.web.clean_urls import resolve_clean_url
from devserver.web.handler_base import BaseHandler
from devserver.web.responses import send_json


class Handler(BaseHandler):
    def do_GET(self):  # noqa: N802 - stdlib naming
        if handle_api(self, urllib.parse.urlsplit(self.path)):
            return
        resolve_clean_url(self)
        super().do_GET()

    def do_HEAD(self):  # noqa: N802 - stdlib naming
        if handle_api(self, urllib.parse.urlsplit(self.path)):
            return
        resolve_clean_url(self)
        super().do_HEAD()

    def do_PUT(self):  # noqa: N802 - stdlib naming
        self._api_only()

    def do_DELETE(self):  # noqa: N802 - stdlib naming
        self._api_only()

    def _api_only(self):
        """PUT and DELETE exist only for the records API, never for static files."""
        parsed = urllib.parse.urlsplit(self.path)
        if projects_route(parsed.path.rstrip("/") or "/") and handle_api(self, parsed):
            return
        send_json(self, {"error": "method_not_allowed"}, 405)

    def do_POST(self):  # noqa: N802 - stdlib naming
        if companion_log.handle(self, urllib.parse.urlsplit(self.path).path):
            return
        if handle_api(self, urllib.parse.urlsplit(self.path)):
            return
        send_json(self, {"error": "method_not_allowed"}, 405)
