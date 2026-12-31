"""Dienstkalender: kleiner Server mit Anmeldung und Speicher.

Zwei getrennte Anschlüsse, beide nur im internen Netz von Home Assistant:
  8080  Kalender. Nimmt nur Anfragen von Home Assistant selbst an; die Erweiterung
        custom_components/dienstkalender reicht sie von /dienstkalender/ weiter.
  8099  Statusseite für Home Assistant (Ingress).
"""
import datetime, hashlib, hmac, html, json, os, re, secrets, shutil, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

DATA = os.environ.get('DK_DATA', '/data')
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'web')
PORT = int(os.environ.get('DK_PORT', 8080))
STATUS_PORT = int(os.environ.get('DK_STATUS_PORT', 8099))
INGRESS = os.environ.get('DK_INGRESS', '172.30.32.2')
PROXY = os.environ.get('DK_PROXY', '172.30.32.1')
SEEN = {'t': 0}
MIN_PW = 12
SESSION_DAYS = 180
MAX_BODY = 2_000_000


def load(name, default):
    try:
        with open(os.path.join(DATA, name), encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def save(name, value):
    """Erst vollständig schreiben, dann austauschen: ein Stromausfall lässt die alte Datei heil."""
    path = os.path.join(DATA, name)
    tmp = path + '.tmp'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(value, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


OPT = load('options.json', {})


def clean(name, default):
    return re.sub(r'[<>&"\'\\]', '', name or '').strip()[:30] or default


PEOPLE = {
    'd': {'name': clean(OPT.get('name_1'), 'Person 1'), 'pw': OPT.get('passwort_1') or ''},
    'j': {'name': clean(OPT.get('name_2'), 'Person 2'), 'pw': OPT.get('passwort_2') or ''},
}


# Stundenlohn am Nürburgring: steht nur in den Einstellungen, nie im öffentlichen Code
RING = {'d': {'von': OPT.get('ring_von_1') or '', 'bis': OPT.get('ring_bis_1') or '9999', **{k: float(OPT.get(f'ring_{o}_1') or 0) for k, o in (('base', 'stunde'), ('sun', 'sonntag'), ('night', 'nacht'))}}} if OPT.get('ring_stunde_1') else {}


def setup_problem():
    a, b = PEOPLE['d']['pw'], PEOPLE['j']['pw']
    if len(a) < MIN_PW or len(b) < MIN_PW:
        return f'Beide Passwörter brauchen mindestens {MIN_PW} Zeichen.'
    if a == b:
        return 'Die beiden Passwörter müssen verschieden sein.'
    return ''


# ---------- Daten ----------
LOCK = threading.RLock()
STORE = load('kalender.json', {'rev': 1, 'months': {}, 'events': {}, 'conf': {}})
BOOT = secrets.token_hex(4)
ID_OK = {
    'months': re.compile(r'\d{4}-\d\d-[dj]'),
    'events': re.compile(r'[A-Za-z0-9_-]{1,64}'),
    'conf': re.compile(r'main'),
    'ist': re.compile(r'\d{4}-\d\d-[dj]'),  # tatsächliche Dienstzeiten
}
for _c in ID_OK:
    STORE.setdefault(_c, {})


def valid(col, id_, value):
    return col in ID_OK and bool(ID_OK[col].fullmatch(id_)) and (value is None or isinstance(value, dict))


def put(changes):
    with LOCK:
        for col, id_, value in changes:
            if value is None:
                STORE[col].pop(id_, None)
            else:
                STORE[col][id_] = value
        STORE['rev'] += 1
        save('kalender.json', STORE)
        return f"{BOOT}-{STORE['rev']}"


DAY = re.compile(r'\d{4}-\d\d-\d\d')
CLOCK = re.compile(r'([01]\d|2[0-3]):[0-5]\d')


def is_day(v):
    try:
        return isinstance(v, str) and bool(DAY.fullmatch(v)) and bool(time.strptime(v, '%Y-%m-%d'))
    except ValueError:
        return False


def text(v, n):
    if not isinstance(v or '', str):
        raise ValueError('Text erwartet')
    return (v or '').strip()[:n]


def clock(v):
    if v and not (isinstance(v, str) and CLOCK.fullmatch(v)):
        raise ValueError(f'Uhrzeit {v!r}')
    return v or ''


def internal(d):
    """Einträge, die Home Assistant selbst schickt: ganze Tage je Person, Termine, Löschungen. Alles oder nichts."""
    ids = []
    with LOCK:
        kinds = {t.get('id') for t in STORE['conf'].get('main', {}).get('types', [])} | {'f', 's', 'n', 'fl', 'sl', 'am', 'ar', 'so', 'nr', 'fr', 'ur'}
        months, changes = {}, []
        for x in d.get('tage') or []:
            if x['person'] not in PEOPLE or not is_day(x['datum']):
                raise ValueError(f"Tag {x.get('datum')!r}")
            duties = []
            for y in x['dienste']:
                if y['t'] not in kinds:
                    raise ValueError(f"Dienstart {y['t']!r}")
                o = {'t': y['t'], 's': clock(y.get('s')), 'e': clock(y.get('e'))}
                o.update({k: v for k, v in (('f', text(y.get('f'), 16)), ('n', text(y.get('n'), 60))) if v})
                duties.append(o)
            key = f"{x['datum'][:7]}-{x['person']}"
            days = months.setdefault(key, dict(STORE['months'].get(key, {}).get('d') or {}))
            if duties:
                days[x['datum'][8:]] = duties
            else:
                days.pop(x['datum'][8:], None)
        changes += [('months', k, {'d': v}) for k, v in months.items()]
        for x in d.get('termine') or []:
            id_ = x.get('id') or secrets.token_hex(6)
            old = STORE['events'].get(id_)
            if not ID_OK['events'].fullmatch(id_) or (x.get('id') and not old):
                raise ValueError(f'Termin {id_!r} gibt es nicht')
            v = {**(old or {}), **{k: x[k] for k in x if k != 'id'}}
            v = {'t': text(v.get('t'), 100), 's': v.get('s'), 'e': v.get('e') or v.get('s'), 'f': clock(v.get('f')), 'b': clock(v.get('b')),
                 'p': v.get('p', 'b'), 'r': v.get('r') or '', 'l': text(v.get('l'), 100), 'n': text(v.get('n'), 1000), 'x': v.get('x') or []}
            if not v['t'] or not is_day(v['s']) or not is_day(v['e']) or v['e'] < v['s'] or v['p'] not in ('d', 'j', 'b') or v['r'] not in ('', 'w', '2w', 'm', 'y') \
                    or not isinstance(v['x'], list) or not all(is_day(i) for i in v['x']):
                raise ValueError(f"Termin {v['t']!r}")
            ids.append(id_)
            changes.append(('events', id_, v))
        for id_ in d.get('termine_loeschen') or []:
            if id_ not in STORE['events']:
                raise ValueError(f'Termin {id_!r} gibt es nicht')
            changes.append(('events', id_, None))
        if not changes:
            raise ValueError('nichts einzutragen')
        put(changes)
    return {'ok': True, 'termine': ids}


# ---------- Dateien ----------
FILE_DIR = os.path.join(DATA, 'dateien')
FILES = load('dateien.json', {})
UPLOADS = {}
MAX_FILE, MAX_ALL = 25 * 1048576, 600 * 1048576
EXTS = {'jpg', 'jpeg', 'png', 'webp', 'pdf', 'xlsx', 'xls', 'csv', 'ods', 'docx', 'txt'}


def fpath(id_, tmp=False):
    return os.path.join(FILE_DIR, id_ + ('.tmp' if tmp else ''))


def fhash(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for part in iter(lambda: f.read(1 << 20), b''):
            h.update(part)
    return h.hexdigest()


def clean_files():
    """Beim Start: abgebrochene Uploads und Dateien ohne Eintrag entfernen."""
    os.makedirs(FILE_DIR, exist_ok=True)
    for n in os.listdir(FILE_DIR):
        if n not in FILES:
            os.unlink(os.path.join(FILE_DIR, n))
    # Prüfsummen für Dateien aus Versionen vor 2.6.3
    old = [k for k, v in FILES.items() if 'h' not in v and os.path.exists(fpath(k))]
    for k in old:
        FILES[k]['h'] = fhash(fpath(k))
    if old:
        save('dateien.json', FILES)
    # Namen aus Version 2.6.0 auf „KW 1, ab 04.01.-10.01.2027“ umstellen
    for v in FILES.values():
        m = re.fullmatch(r'Dienstplan (\d+)\.(\d+)\. bis (\d+)\.(\d+)\.(\d{4})(, Teil \d+)?', v['name'])
        if m:
            d1, m1, d2, m2, y = map(int, m.groups()[:5])
            a, z = datetime.date(y - (m1 > m2), m1, d1), datetime.date(y, m2, d2)
            k, l = a.isocalendar()[1], z.isocalendar()[1]
            v['name'] = f"KW {k if k == l else f'{k}-{l}'}, ab {a:%d.%m.}-{z:%d.%m.%Y}{m[6] or ''}"
            save('dateien.json', FILES)


def files_post(p, op, query, raw):
    """Hochladen in drei Schritten (start, part, done), umbenennen, löschen. ValueError bei allem Unerwarteten."""
    with LOCK:
        if op == 'part':
            id_, off = query['id'][0], int(query['off'][0])
            u = UPLOADS[id_]
            if u['p'] != p or not raw or not 0 <= off <= u['got'] or off + len(raw) > u['size']:
                raise ValueError('Stück')
            with open(fpath(id_, True), 'r+b') as f:
                f.seek(off)
                f.truncate()
                f.write(raw)
            u['got'], u['t'] = off + len(raw), time.time()
            return {'n': u['got']}
        d = json.loads(raw)
        if op == 'start':
            for k in [k for k, v in UPLOADS.items() if time.time() - v['t'] > 3600]:
                del UPLOADS[k]
                os.unlink(fpath(k, True))
            size = d['size']
            if not isinstance(size, int) or not 0 < size <= MAX_FILE or len(UPLOADS) >= 20:
                raise ValueError('Größe')
            used = sum(v['size'] for v in FILES.values()) + sum(v['size'] for v in UPLOADS.values())
            if used + size > MAX_ALL or shutil.disk_usage(DATA).free < size + 500 * 1048576:
                raise OSError('voll')
            id_ = secrets.token_hex(12)
            open(fpath(id_, True), 'wb').close()
            UPLOADS[id_] = {'p': p, 'size': size, 'got': 0, 't': time.time()}
            return {'id': id_}
        id_ = d['id']
        name = re.sub(r'[\x00-\x1f]', ' ', text(d.get('name'), 80)) or 'Datei'
        if op == 'done':
            u = UPLOADS[id_]
            if u['p'] != p or u['got'] != u['size'] or d['ext'] not in EXTS or d['kind'] not in ('plan', 'sonst'):
                raise ValueError('unvollständig')
            del UPLOADS[id_]
            h = fhash(fpath(id_, True))
            same = next((k for k, v in FILES.items() if v.get('h') == h), None)
            if same:  # exakt dieselbe Datei liegt schon in der Ablage
                os.unlink(fpath(id_, True))
                return {'id': same, 'dup': FILES[same]['name']}
            os.replace(fpath(id_, True), fpath(id_))
            FILES[id_] = {'name': name, 'ext': d['ext'], 'kind': d['kind'], 'size': u['size'], 'p': p, 't': int(time.time()), 'h': h}
        elif op == 'set':
            FILES[id_]['name'] = name
        elif op == 'del':
            del FILES[id_]
        else:
            raise KeyError(op)
        save('dateien.json', FILES)
        if op == 'del':
            os.unlink(fpath(id_))
        return {'id': id_}


# ---------- Anmeldung ----------
SESSIONS = load('sessions.json', {})
FAILS = {}
ALL_FAILS = []


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def pw_mark(p):
    return digest('pw:' + PEOPLE[p]['pw'])[:24]


def new_session(p):
    token = secrets.token_urlsafe(32)
    with LOCK:
        now = time.time()
        for k in [k for k, v in SESSIONS.items() if v['until'] < now]:
            del SESSIONS[k]
        SESSIONS[digest(token)] = {'p': p, 'until': now + SESSION_DAYS * 86400, 'pw': pw_mark(p)}
        save('sessions.json', SESSIONS)
    return token


def who(token):
    s = SESSIONS.get(digest(token)) if token else None
    # Ein geändertes Passwort meldet alle Geräte dieser Person ab
    if s and s['until'] > time.time() and s['p'] in PEOPLE and s['pw'] == pw_mark(s['p']):
        return s['p']
    return None


def blocked(ip):
    now = time.time()
    with LOCK:
        ALL_FAILS[:] = [t for t in ALL_FAILS if now - t < 3600]
        for k in [k for k, v in FAILS.items() if now - v[-1] > 900]:
            del FAILS[k]
        return len(FAILS.get(ip, [])) >= 10 or len(ALL_FAILS) >= 60


def check_pw(ip, pw):
    hit = None
    for p, v in PEOPLE.items():
        if hmac.compare_digest(digest(pw), digest(v['pw'])):
            hit = p
    with LOCK:
        if hit:
            FAILS.pop(ip, None)
        else:
            FAILS.setdefault(ip, []).append(time.time())
            ALL_FAILS.append(time.time())
    return hit


# ---------- Seiten ----------
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
TYPES = {'html': 'text/html; charset=utf-8', 'js': 'text/javascript; charset=utf-8', 'css': 'text/css; charset=utf-8',
         'png': 'image/png', 'woff2': 'font/woff2', 'webmanifest': 'application/manifest+json'}
PUBLIC = {'icon-180.png', 'icon-512.png', 'figtree.woff2', 'login.css', 'manifest.webmanifest', 'pdfjs.js', 'pdfjs-worker.js'}
PRIVATE = {'index.html', 'app.js', 'cal.js', 'plan.js', 'zeit.js', 'host.js', 'style.css', 'sw.js', 'xlsx.js', 'dateien.js'}

LOGIN = '''<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Dienstkalender</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#111214">
<meta name="apple-mobile-web-app-title" content="Dienstkalender"><link rel="apple-touch-icon" href="icon-180.png"><link rel="manifest" href="manifest.webmanifest"><link rel="stylesheet" href="login.css"></head>
<body><main><img src="icon-180.png" alt="" width="96" height="96"><h1>Dienstkalender</h1><form method="post" action="login"><label for="pw">Dein Passwort</label>
<input id="pw" name="pw" type="password" autocomplete="current-password" required %s><button>Anmelden</button>%s</form><p>Du bleibst auf diesem Gerät angemeldet.</p></main></body></html>'''


class Base(BaseHTTPRequestHandler):
    server_version = 'Kalender'
    sys_version = ''
    timeout = 30

    def log_message(self, *a):
        pass

    def reply(self, code, body=b'', ctype='application/json; charset=utf-8', extra=()):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False)
        if isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        heads = dict(extra)
        heads.setdefault('Cache-Control', 'no-store')
        for k, v in heads.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)


class App(Base):
    def ip(self):
        return (self.headers.get('X-Forwarded-For') or self.client_address[0]).split(',')[-1].strip()

    def allowed(self):
        if self.client_address[0] == PROXY:
            SEEN['t'] = time.time()
            return True
        self.reply(403, {'fehler': 'nur über Home Assistant'})
        self.close_connection = True
        return False

    def prefix(self):
        p = self.headers.get('X-Forwarded-Prefix') or ''
        return p if re.fullmatch(r'(/[A-Za-z0-9_-]+)*', p) else ''

    def token(self):
        m = re.search(r'(?:^|;\s*)dk=([A-Za-z0-9_-]+)', self.headers.get('Cookie') or '')
        return m.group(1) if m else ''

    def body(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = -1
        if not 0 <= n <= MAX_BODY:
            self.close_connection = True
            return None
        return self.rfile.read(n)

    def cookie(self, token, age):
        return ('Set-Cookie', f'dk={token}; Path={self.prefix()}/; Max-Age={age}; HttpOnly; Secure; SameSite=Lax')

    def login_page(self, code=200, err=''):
        note = f'<p class="err" role="alert">{html.escape(err)}</p>' if err else ''
        self.reply(code, LOGIN % ('' if err else 'autofocus', note), TYPES['html'], [('Content-Security-Policy', CSP)])

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.allowed():
            return
        path = urlsplit(self.path).path
        if path == '/health':
            return self.reply(200, {'ok': True})
        if path == '/intern':
            if self.headers.get('X-Intern') != '1':
                return self.reply(403, {'fehler': 'nicht erlaubt'})
            with LOCK:
                return self.reply(200, {'personen': {k: v['name'] for k, v in PEOPLE.items()}, **{k: STORE[k] for k in ID_OK}})
        name = 'index.html' if path == '/' else path[1:]
        p = who(self.token())
        if name in PUBLIC or (name in PRIVATE and p):
            with open(os.path.join(WEB, name), 'rb') as f:
                data = f.read()
            extra = [('Content-Security-Policy', CSP)]
            if name in PRIVATE:
                extra += [('X-Kalender', '1'), ('Cache-Control', 'no-cache')]
            else:
                extra.append(('Cache-Control', 'public, max-age=86400'))
            return self.reply(200, data, TYPES[name.rsplit('.', 1)[1]], extra)
        if path == '/':
            return self.login_page()
        if not p:
            return self.reply(401, {'fehler': 'nicht angemeldet'})
        if path == '/me.js':
            js = 'window.DK=' + json.dumps({'me': p, 'names': {k: v['name'] for k, v in PEOPLE.items()}, 'ring': RING}).replace('<', '\\u003c') + ';'
            return self.reply(200, js, TYPES['js'], [('X-Kalender', '1')])
        if path == '/api/state':
            with LOCK:
                rev = f"{BOOT}-{STORE['rev']}"
                if parse_qs(urlsplit(self.path).query).get('rev') == [rev]:
                    return self.reply(200, {'rev': rev})
                return self.reply(200, {'rev': rev, **{k: STORE[k] for k in ID_OK}})
        if path == '/api/files':
            with LOCK:
                return self.reply(200, {'files': sorted(({'id': k, **v} for k, v in FILES.items()), key=lambda v: -v['t'])})
        if path.startswith('/api/files/') and path[11:] in FILES:
            # Immer als Download: hochgeladene Inhalte laufen nie als Seite des Kalenders
            try:
                with open(fpath(path[11:]), 'rb') as f:
                    data = f.read()
            except OSError:
                return self.reply(404, {'fehler': 'nicht gefunden'})
            return self.reply(200, data, 'application/octet-stream', [('Content-Disposition', 'attachment')])
        if path == '/api/export':
            with LOCK:
                out = json.dumps({'app': 'dienstkalender', **{k: STORE[k] for k in ID_OK}}, ensure_ascii=False, indent=1)
            return self.reply(200, out, extra=[('Content-Disposition', 'attachment; filename="dienstkalender-daten.json"')])
        self.reply(404, {'fehler': 'nicht gefunden'})

    def do_POST(self):
        if not self.allowed():
            return
        path = urlsplit(self.path).path
        raw = self.body()
        if raw is None:
            return self.reply(413, {'fehler': 'zu groß'})
        if path == '/intern':
            # Diesen Kopf setzt nur die Aktion in Home Assistant; von außen kommt er nicht durch
            if self.headers.get('X-Intern') != '1':
                return self.reply(403, {'fehler': 'nicht erlaubt'})
            try:
                return self.reply(200, internal(json.loads(raw)))
            except (ValueError, KeyError, TypeError, AttributeError) as e:
                return self.reply(400, {'fehler': f'{type(e).__name__}: {e}'})
        if path == '/login':
            origin = self.headers.get('Origin')
            if origin and origin != 'null' and urlsplit(origin).netloc != self.headers.get('Host'):
                return self.login_page(403, 'Bitte öffne den Kalender direkt über seine Adresse.')
            if setup_problem():
                return self.login_page(503, 'Der Kalender ist noch nicht fertig eingerichtet.')
            ip = self.ip()
            if blocked(ip):
                return self.login_page(429, 'Zu viele falsche Versuche. Warte 15 Minuten.')
            pw = parse_qs(raw.decode('utf-8', 'replace'), keep_blank_values=True).get('pw', [''])[0]
            p = check_pw(ip, pw)
            if not p:
                time.sleep(0.6)
                return self.login_page(401, 'Das Passwort stimmt nicht.')
            return self.reply(303, b'', extra=[('Location', './'), self.cookie(new_session(p), SESSION_DAYS * 86400)])
        # Der eigene Kopf verhindert, dass fremde Seiten im Namen eines Angemeldeten schreiben
        if self.headers.get('X-Kalender') != '1':
            return self.reply(403, {'fehler': 'nicht erlaubt'})
        if not who(self.token()):
            return self.reply(401, {'fehler': 'nicht angemeldet'})
        if path == '/api/logout':
            with LOCK:
                SESSIONS.pop(digest(self.token()), None)
                save('sessions.json', SESSIONS)
            return self.reply(200, {}, extra=[self.cookie('', 0)])
        if path.startswith('/api/files/'):
            try:
                return self.reply(200, files_post(who(self.token()), path[11:], parse_qs(urlsplit(self.path).query), raw))
            except (ValueError, KeyError, TypeError, AttributeError):
                return self.reply(400, {'fehler': 'ungültig'})
            except OSError:
                return self.reply(507, {'fehler': 'Speicher voll'})
        try:
            d = json.loads(raw)
            if path == '/api/put':
                ch = [(d['col'], d['id'], d['value'])]
            elif path == '/api/import' and d.get('app') == 'dienstkalender':
                ch = [(c, i, v) for c in ID_OK for i, v in (d.get(c) or {}).items() if v is not None]
            else:
                raise KeyError(path)
            if not ch or not all(isinstance(i, str) and valid(c, i, v) for c, i, v in ch):
                raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.reply(400, {'fehler': 'ungültig'})
        try:
            self.reply(200, {'rev': put(ch), 'n': len(ch)})
        except OSError:
            self.reply(507, {'fehler': 'Speicher voll'})


class Status(Base):
    """Einrichtungsseite in Home Assistant."""

    def do_GET(self):
        if urlsplit(self.path).path == '/health':
            return self.reply(200, {'ok': True})
        if self.client_address[0] != INGRESS:
            return self.reply(403, {'fehler': 'nur über Home Assistant'})
        prob = setup_problem()
        run = time.time() - SEEN['t'] < 120
        rows = [('Passwörter', not prob, prob or 'Beide sind festgelegt.'),
                ('Verbindung zu Home Assistant', run, 'Aktiv.' if run else 'Installiere die Erweiterung „Dienstkalender“ und füge sie unter Einstellungen, Geräte &amp; Dienste hinzu.'),
                ('Adresse', run and not prob, 'Eure Nabu-Casa-Adresse mit <b>/dienstkalender/</b> am Ende.')]
        li = ''.join(f'<li class="{"ok" if ok else ""}"><h2>{n}</h2><p>{x}</p></li>' for n, ok, x in rows)
        self.reply(200, f'''<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Dienstkalender</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="8">
<style>body{{margin:0;padding:28px 18px;background:#111214;color:#f4f5f6;font:17px/1.5 system-ui,sans-serif}}main{{max-width:560px;margin:auto}}h1{{font-size:28px;margin:0 0 18px}}ol{{list-style:none;padding:0;margin:0;display:grid;gap:12px}}li{{background:#1b1d20;border-radius:16px;padding:16px 18px}}h2{{font-size:18px;margin:0}}h2::after{{content:" offen";color:#ffd84d;font-weight:500}}.ok h2::after{{content:" erledigt";color:#5fcf7c}}p{{margin:6px 0 0;color:#c9cdd4;overflow-wrap:anywhere}}a{{color:#6cc0ff}}.b{{display:inline-block;background:#ffd84d;color:#1b1700;font-weight:700;padding:11px 18px;border-radius:12px;text-decoration:none}}</style></head>
<body><main><h1>Dienstkalender einrichten</h1><ol>{li}</ol></main></body></html>''', TYPES['html'])


if __name__ == '__main__':
    os.makedirs(DATA, exist_ok=True)
    clean_files()
    if setup_problem():
        print('Einrichtung:', setup_problem(), flush=True)
    shutil.rmtree(os.path.join(DATA, 'tailscale'), ignore_errors=True)  # Reste aus Version 1.0 und 1.1
    threading.Thread(target=ThreadingHTTPServer(('0.0.0.0', STATUS_PORT), Status).serve_forever, daemon=True).start()
    print('Dienstkalender läuft.', flush=True)
    ThreadingHTTPServer(('0.0.0.0', PORT), App).serve_forever()
