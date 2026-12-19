#!/usr/bin/env python3
"""Run a local editor for Projects & Awards, Upcoming Events, or the Sponsors Bar."""

import argparse
from datetime import date
import hashlib
import json
import re
import secrets
import subprocess
import tempfile
import webbrowser
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import parse_qsl, urlsplit


PROJECT = Path(__file__).resolve().parents[1]
SHOWCASE = PROJECT / "public/data/showcase.json"
GROUPS = {"awards": "Award", "projects": "Project"}
FIELDS = ("title", "type", "season", "description")
EVENT_FIELDS = ("title", "type", "date", "location", "time", "stream", "description")
SPONSOR_FIELDS = ("title", "type", "link", "logo", "description")
NOTICES = {"saved": "Saved.", "deleted": "Deleted."}
MAX_FORM_BYTES = 128 * 1024
SAVE_LOCK = Lock()


def read_showcase():
    raw = SHOWCASE.read_bytes()
    return json.loads(raw), hashlib.sha256(raw).hexdigest()


def write_showcase(data):
    # Write a complete copy first so a site refresh cannot read a partial save.
    with tempfile.TemporaryDirectory(dir=SHOWCASE.parent, prefix=".showcase-") as directory:
        path = Path(directory) / SHOWCASE.name
        with path.open("w", encoding="utf-8", newline="\n") as temporary:
            json.dump(data, temporary, ensure_ascii=False, indent=2)
            temporary.write("\n")
        path.chmod(SHOWCASE.stat().st_mode & 0o777)
        path.replace(SHOWCASE)


def selection(params, data):
    group = params.get("group", next(iter(GROUPS)))
    if group not in GROUPS:
        raise ValueError("Choose a valid section.")
    item = params.get("item", "new")
    if item == "new":
        return group, None
    if not item.isascii() or not item.isdecimal() or int(item) >= len(data[group]):
        raise ValueError("This entry could not be found. Reopen the editor.")
    return group, int(item)


def editor_url(group, index=None):
    return f"/?group={group}&item={index if index is not None else 'new'}"


def current_page(active):
    return ' aria-current="page"' if active else ""


def editor_page(data, group, index, revision, token, notice, confirm_delete):
    label = GROUPS[group]
    entry = data[group][index] if index is not None else {}
    is_event = group == "events"
    is_sponsor = group == "sponsors"
    page_title = editor_title()
    def value(field):
        return escape(entry.get(field, ""))

    title, kind, year, description = (value(field) for field in FIELDS)
    if is_event:
        title = " ".join(title.split())
    tabs = "".join(
        f'<a href="{escape(editor_url(key))}"{current_page(key == group)}>{name}s</a>'
        for key, name in GROUPS.items()
    )
    rows = "".join(
        f'<li><a href="{escape(editor_url(group, i))}"{current_page(i == index)}>'
        f'{escape(row["title"])}<small>{escape(row["type"])}</small></a></li>'
        for i, row in enumerate(data[group])
    )
    status = f'<p role="status">{notice} Refresh the website preview to see the change.</p>' if notice else ""
    entry_url = editor_url(group, index)
    form_fields = f"""
      <input type="hidden" name="group" value="{group}">
      <input type="hidden" name="item" value="{index if index is not None else 'new'}">
      <input type="hidden" name="revision" value="{revision}">
      <input type="hidden" name="token" value="{token}">
"""
    if confirm_delete:
        heading = f"Delete {label.lower()}?"
        form = f"""
    <p>Remove <strong>{title}</strong> ({kind}) from the website?</p>
    <form method="post" action="/">
      {form_fields}
      <button type="submit" name="action" value="delete">Delete {label.lower()}</button>
      <a class="form-link" href="{escape(entry_url)}">Cancel</a>
    </form>
"""
    else:
        heading = f'{"Edit" if index is not None else "New"} {label.lower()}'
        delete_link = ""
        if index is not None:
            delete_url = escape(f"{entry_url}&confirm=delete&revision={revision}")
            delete_link = f'<a class="form-link" href="{delete_url}">Delete {label.lower()}…</a>'
        entry_fields = f"""
      <label for="type">Prize type</label>
      <input id="type" name="type" type="text" value="{kind}" required>
      <label for="season">Year</label>
      <input id="season" name="season" type="text" value="{year}" placeholder="e.g. 2026 or 2025–26">
"""
        title_input = f'<input id="title" name="title" type="text" value="{title}" required>'
        if is_sponsor:
            title_input = f'<textarea id="title" name="title" rows="2" required>{title}</textarea><small>Press Enter where you want the name to break onto a second line.</small>'
            checked = " checked" if entry.get("open") else ""
            position = index + 1 if index is not None else len(data[group]) + 1
            maximum = len(data[group]) + (index is None)
            entry_fields = f"""
      <label for="type">Tier label</label>
      <input id="type" name="type" value="{kind}" required>
      <label for="link">Website link or page anchor</label>
      <input id="link" name="link" value="{value('link') or '#sponsors'}" required>
      <label for="logo">Logo path inside public/ (optional)</label>
      <input id="logo" name="logo" value="{value('logo')}" placeholder="photos/sponsor.png">
      <label for="width">Clickable card width (pixels)</label>
      <input id="width" name="width" type="number" min="140" max="560" value="{entry.get('width') or ''}" placeholder="Automatic">
      <label for="position">Position in the bar</label>
      <input id="position" name="position" type="number" min="1" max="{maximum}" value="{position}" required>
      <label class="checkbox"><input type="checkbox" name="open" value="1"{checked}> Show as an open slot</label>
"""
        elif is_event:
            checked = " checked" if entry.get("flames") is True else ""
            entry_fields = f"""
      <label for="type">Category</label>
      <input id="type" name="type" type="text" value="{kind}" required>
      <label for="date">Date</label>
      <input id="date" name="date" type="date" value="{value('date')}" required>
      <label for="location">Venue</label>
      <input id="location" name="location" value="{value('location')}">
      <label for="time">Time</label>
      <input id="time" name="time" value="{value('time')}" placeholder="e.g. 09:00–17:00 or All day">
      <label for="stream">Livestream URL (optional)</label>
      <input id="stream" name="stream" type="url" value="{value('stream')}" placeholder="https://…">
      <label class="checkbox"><input type="checkbox" name="flames" value="1"{checked}> Special effect — flames along the bottom of this card</label>
"""
        form = f"""
    <form method="post" action="/">
      {form_fields}
      <label for="title">{'Sponsor name' if is_sponsor else 'Event title' if is_event else 'Prize title'}</label>
      {title_input}
      {entry_fields}
      <label for="description">{'Short description shown in the preview card' if is_sponsor else 'Description'}</label>
      <textarea id="description" name="description" rows="6"{' required' if is_sponsor else ''}>{description}</textarea>
      <button type="submit">Save {label.lower()}</button>
      {delete_link}
    </form>
"""
    return f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{page_title}</title>
<style>
  :root {{ color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }}
  body {{ max-width: 850px; margin: 2rem auto; padding: 0 1rem; }}
  h1, h2 {{ line-height: 1.2; }}
  h1 {{ margin-bottom: 1rem; }}
  h2 {{ font-size: 1.15rem; margin: 0 0 1rem; }}
  nav {{ display: flex; gap: .4rem; margin-bottom: 1rem; }}
  main {{ display: grid; grid-template-columns: minmax(12rem, 1fr) minmax(0, 2fr); gap: 1rem; }}
  section, aside {{ border: 1px solid GrayText; border-radius: .6rem; padding: 1rem; min-width: 0; }}
  aside {{ grid-column: 1; grid-row: 1; }}
  ul {{ list-style: none; padding: 0; margin: .5rem 0 0; }}
  a {{ color: inherit; }}
  nav a, li a {{ display: block; padding: .35rem .55rem; border-radius: .3rem; overflow-wrap: anywhere; }}
  a[aria-current="page"] {{ background: Highlight; color: HighlightText; }}
  small {{ display: block; }}
  label {{ display: block; margin: .75rem 0 .25rem; font-weight: 600; }}
  input, select, textarea, button {{ font: inherit; padding: .45rem .6rem; }}
  input, select, textarea {{ width: 100%; box-sizing: border-box; }}
  .checkbox input {{ width: auto; }}
  textarea {{ resize: vertical; }}
  button {{ margin-top: .8rem; cursor: pointer; }}
  .form-link {{ display: inline-block; margin-left: .6rem; }}
  @media (max-width: 620px) {{
    main {{ grid-template-columns: minmax(0, 1fr); }}
    aside {{ grid-row: auto; }}
  }}
</style>
<h1>{page_title}</h1>
<nav aria-label="Section">{tabs}</nav>
<main>
  <section aria-labelledby="form-title">
    <h2 id="form-title">{heading}</h2>
    {status}
    {form}
  </section>
  <aside aria-labelledby="entries-title">
    <h2 id="entries-title">{label}s</h2>
    <a href="{escape(editor_url(group))}">Add {label.lower()}</a>
    <ul>{rows}</ul>
  </aside>
</main>
</html>
"""


class EditorHandler(BaseHTTPRequestHandler):
    def send_page(self, status, content, content_type="text/html"):
        body = content.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", f"{content_type}; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
        )
        self.end_headers()
        self.wfile.write(body)

    def error(self, status, message):
        self.send_page(status, message, "text/plain")

    def local_request(self):
        if self.headers.get("Host") != self.server.authority:
            self.error(403, "Open the editor at the address printed in the terminal.")
            return False
        if urlsplit(self.path).path != "/":
            self.send_error(404)
            return False
        return True

    def do_GET(self):
        if not self.local_request():
            return
        try:
            params = dict(parse_qsl(urlsplit(self.path).query, max_num_fields=16))
            data, revision = read_showcase()
            group, index = selection(params, data)
        except (OSError, json.JSONDecodeError, UnicodeError):
            self.error(500, f"Could not read {SHOWCASE.name}.")
            return
        except ValueError as error:
            self.error(400, str(error))
            return
        confirm_delete = params.get("confirm") == "delete"
        if confirm_delete and (index is None or params.get("revision") != revision):
            self.error(409, "The entries changed while this form was open. Reopen the entry and try again.")
            return
        notice = NOTICES.get(params.get("notice"), "")
        page = editor_page(data, group, index, revision, self.server.token, notice, confirm_delete)
        self.send_page(200, page)

    def do_POST(self):
        if not self.local_request():
            return
        if self.headers.get("Origin", self.server.url) != self.server.url:
            self.error(403, "Open the editor directly to save an entry.")
            return
        if self.headers.get_content_type() != "application/x-www-form-urlencoded":
            self.error(415, "Submit the editor form to save an entry.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_FORM_BYTES:
                self.error(413, "This form is empty or too large.")
                return
            body = self.rfile.read(length).decode("utf-8")
            params = dict(parse_qsl(body, keep_blank_values=True, max_num_fields=16, errors="strict"))
            token = params.get("token", "")
            if not token.isascii() or not secrets.compare_digest(token, self.server.token):
                self.error(403, "Reopen the editor to start a fresh session.")
                return
            action = params.get("action", "save")
            if action not in ("save", "delete"):
                raise ValueError("Choose Save or Delete.")
            is_event = "events" in GROUPS
            is_sponsor = "sponsors" in GROUPS
            names = SPONSOR_FIELDS if is_sponsor else EVENT_FIELDS if is_event else FIELDS
            fields = {name: params.get(name, "").strip() for name in names}
            if action == "save" and (not fields["title"] or not fields["type"]):
                raise ValueError("Enter a sponsor name and tier label." if is_sponsor else "Enter a title and a category or type.")
            if action == "save" and is_sponsor:
                link = urlsplit(fields["link"])
                if not re.fullmatch(r"#[\w-]+", fields["link"], re.ASCII) and (
                    link.scheme not in ("http", "https") or not link.hostname or "\\" in fields["link"]
                ):
                    raise ValueError("Enter a link starting with https:// or http://, or a page anchor like #sponsors.")
                logo = fields["logo"]
                public = SHOWCASE.parent.parent
                if logo and (
                    not re.fullmatch(r"[\w./ -]+", logo, re.ASCII) or logo.startswith("/")
                    or ".." in logo.split("/") or not (public / logo).resolve().is_relative_to(public)
                    or not (public / logo).is_file()
                ):
                    raise ValueError("Enter the path to an existing logo inside public/.")
                if not fields["description"]:
                    raise ValueError("Enter a short description for the sponsor.")
                lines = [line.strip() for line in fields["title"].splitlines() if line.strip()]
                if len(lines) > 2:
                    raise ValueError("Use up to two lines for the sponsor name.")
                fields["title"] = "\n".join(lines)
                width = params.get("width", "").strip()
                if width and (not re.fullmatch(r"[0-9]{3}", width) or not 140 <= int(width) <= 560):
                    raise ValueError("Enter a card width between 140 and 560 pixels or leave it blank for automatic sizing.")
                if width:
                    fields["width"] = int(width)
                fields["open"] = params.get("open") == "1"
            if action == "save" and is_event:
                fields["flames"] = params.get("flames") == "1"
                try:
                    if date.fromisoformat(fields["date"]).isoformat() != fields["date"]:
                        raise ValueError
                except ValueError:
                    raise ValueError("Enter a valid event date.") from None
                if fields["stream"]:
                    stream = urlsplit(fields["stream"])
                    if stream.scheme not in ("http", "https") or not stream.hostname:
                        raise ValueError("Enter a full livestream URL starting with https:// or http://.")

            with SAVE_LOCK:
                data, revision = read_showcase()
                if revision != params.get("revision"):
                    self.error(409, "The entries changed while this form was open. Refresh the editor and try again.")
                    return
                group, index = selection(params, data)
                entries = data[group]
                if action == "delete":
                    if index is None:
                        raise ValueError("Select an existing entry to delete.")
                    del entries[index]
                    index = None
                elif is_sponsor:
                    try:
                        position = int(params.get("position", "")) - 1
                    except ValueError:
                        position = -1
                    if not 0 <= position < len(entries) + (index is None):
                        raise ValueError("Choose a valid position in the sponsors bar.")
                    if index is not None:
                        del entries[index]
                    entries.insert(position, fields)
                    index = position
                elif index is None:
                    index = 0 if group == "awards" else len(entries)
                    entries.insert(index, fields)
                else:
                    entry = entries[index]
                    if entry["title"] != fields["title"] or entry["type"] != fields["type"]:
                        entry.pop("chatTitle", None)
                    if is_event:
                        if " ".join(entry["title"].split()) == fields["title"]:
                            fields["title"] = entry["title"]
                        else:
                            entry.pop("subject", None)
                    entry.update(fields)
                write_showcase(data)
                if is_sponsor:
                    try:
                        subprocess.run(["node", str(PROJECT / "scripts/build.mjs")], cwd=PROJECT, check=True)
                    except (OSError, subprocess.CalledProcessError):
                        self.error(500, "Sponsor changes were saved, but the website could not rebuild. See the editor terminal.")
                        return
        except (OSError, json.JSONDecodeError):
            self.error(500, f"Could not save {SHOWCASE.name}.")
            return
        except ValueError as error:
            self.error(400, str(error))
            return
        self.send_response(303)
        notice = "deleted" if action == "delete" else "saved"
        self.send_header("Location", editor_url(group, index) + f"&notice={notice}")
        self.send_header("Content-Length", "0")
        self.end_headers()


def editor_title():
    if "sponsors" in GROUPS:
        return "Sponsors Bar Editor"
    if "events" in GROUPS:
        return "Upcoming Events Editor"
    return "Projects &amp; Awards Editor"


def main():
    global SHOWCASE, GROUPS
    parser = argparse.ArgumentParser(description=__doc__)
    section = parser.add_mutually_exclusive_group()
    section.add_argument("--events", action="store_true", help="edit upcoming events")
    section.add_argument("--sponsors", action="store_true", help="edit the sponsors bar")
    parser.add_argument("--port", type=int, help="local port (default: 4174, 4175 for events, or 4176 for sponsors)")
    parser.add_argument("--no-browser", action="store_true", help="print the address without opening a tab")
    args = parser.parse_args()
    if args.events:
        SHOWCASE = SHOWCASE.with_name("events.json")
        GROUPS = {"events": "Event"}
    elif args.sponsors:
        SHOWCASE = SHOWCASE.with_name("sponsors.json")
        GROUPS = {"sponsors": "Sponsor"}
    if args.port is None:
        args.port = 4176 if args.sponsors else 4175 if args.events else 4174
    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), EditorHandler)
    except OSError as error:
        parser.exit(1, f"Could not start the editor on port {args.port}: {error}\n")
    with server:
        server.authority = f"127.0.0.1:{server.server_port}"
        server.url = f"http://{server.authority}"
        server.token = secrets.token_urlsafe()
        print(f"{editor_title().replace('&amp;', '&')}: {server.url}", flush=True)
        print("Press Ctrl+C to stop.", flush=True)
        if not args.no_browser:
            Thread(target=webbrowser.open, args=(server.url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
