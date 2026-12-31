"""Dienstkalender: kleiner Server mit Anmeldung, Speicher und eigener Tailscale-Freigabe.

Zwei getrennte Anschlüsse:
  127.0.0.1:8080  Kalender. Nur der Tailscale-Funnel dieser App reicht Anfragen dorthin weiter.
  0.0.0.0:8099    Statusseite für Home Assistant (Ingress). Nimmt nur Anfragen von Home Assistant an.
"""
import hashlib, hmac, html, json, os, re, secrets, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

DATA = os.environ.get('DK_DATA', '/data')
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'web')
PORT = int(os.environ.get('DK_PORT', 8080))
STATUS_PORT = int(os.environ.get('DK_STATUS_PORT', 8099))
INGRESS = os.environ.get('DK_INGRESS', '172.30.32.2')
MIN_PW = 12
SESSION_DAYS = 180
MAX_BODY = 2_000_000
SOCK = '/tmp/tailscaled.sock'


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
}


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
        return len(FAILS.get(ip, [])) >= 5 or len(ALL_FAILS) >= 60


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


# ---------- Tailscale ----------
TS = {'state': 'startet', 'login': '', 'host': '', 'funnel': False, 'hint': ''}


def ts(*args, timeout=30):
    return subprocess.run(['tailscale', '--socket=' + SOCK, *args], capture_output=True, text=True, timeout=timeout)


def tailscale_loop():
    try:
        os.makedirs(os.path.join(DATA, 'tailscale'), mode=0o700, exist_ok=True)
        daemon = None
        up = None
        while True:
            if daemon is None or daemon.poll() is not None:
                daemon = subprocess.Popen(
                    ['tailscaled', '--tun=userspace-networking', '--statedir=' + os.path.join(DATA, 'tailscale'),
                     '--socket=' + SOCK, '--no-logs-no-support'],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                up = None
                time.sleep(3)
            if up is None:
                up = subprocess.Popen(['tailscale', '--socket=' + SOCK, 'up', '--hostname=dienstkalender', '--accept-dns=false'],
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                time.sleep(3)
            try:
                st = json.loads(ts('status', '--json').stdout or '{}')
                state = st.get('BackendState', '')
                login = st.get('AuthURL', '')
                if login and login != TS['login']:
                    print('Mit Tailscale verbinden:', login, flush=True)
                TS.update(state=state, login=login, host=((st.get('Self') or {}).get('DNSName') or '').rstrip('.'))
                if state == 'Running':
                    open_funnel()
                elif up.poll() is not None:
                    up = None
            except (subprocess.TimeoutExpired, ValueError, OSError) as e:
                TS['hint'] = str(e)[:300]
            time.sleep(30 if TS['funnel'] else 6)
    except FileNotFoundError:
        TS.update(state='fehlt', hint='Tailscale ist in dieser Umgebung nicht installiert.')


def open_funnel():
    if setup_problem():
        if TS['funnel']:
            ts('funnel', 'reset')
        TS.update(funnel=False, hint='')
        return
    cur = ts('funnel', 'status', '--json').stdout
    try:
        on = any((json.loads(cur or '{}').get('AllowFunnel') or {}).values())
    except ValueError:
        on = False
    if not on:
        try:
            r = ts('funnel', '--bg', '--yes', str(PORT), timeout=8)
            out, on = r.stdout + r.stderr, r.returncode == 0
        except subprocess.TimeoutExpired as e:
            # Ohne Freigabe wartet der Befehl und nennt vorher die Adresse zum Einschalten
            out = ''.join(x.decode() if isinstance(x, bytes) else (x or '') for x in (e.stdout, e.stderr))
        TS['hint'] = '' if on else out.strip()[:600]
        if on:
            print('Kalender erreichbar unter https://' + TS['host'], flush=True)
    else:
        TS['hint'] = ''
    TS['funnel'] = on


# ---------- Seiten ----------
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
TYPES = {'html': 'text/html; charset=utf-8', 'js': 'text/javascript; charset=utf-8', 'css': 'text/css; charset=utf-8',
         'png': 'image/png', 'woff2': 'font/woff2', 'webmanifest': 'application/manifest+json'}
PUBLIC = {'icon-180.png', 'icon-512.png', 'figtree.woff2', 'login.css', 'manifest.webmanifest'}
PRIVATE = {'index.html', 'app.js', 'cal.js', 'plan.js', 'host.js', 'style.css', 'sw.js'}

LOGIN = '''<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Dienstkalender</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#111214">
<meta name="apple-mobile-web-app-title" content="Dienstkalender"><link rel="apple-touch-icon" href="/icon-180.png"><link rel="manifest" href="/manifest.webmanifest"><link rel="stylesheet" href="/login.css"></head>
<body><main><img src="/icon-180.png" alt="" width="96" height="96"><h1>Dienstkalender</h1><form method="post" action="/login"><label for="pw">Dein Passwort</label>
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
        return ('Set-Cookie', f'dk={token}; Path=/; Max-Age={age}; HttpOnly; Secure; SameSite=Lax')

    def login_page(self, code=200, err=''):
        note = f'<p class="err" role="alert">{html.escape(err)}</p>' if err else ''
        self.reply(code, LOGIN % ('' if err else 'autofocus', note), TYPES['html'], [('Content-Security-Policy', CSP)])

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = urlsplit(self.path).path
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
            js = 'window.DK=' + json.dumps({'me': p, 'names': {k: v['name'] for k, v in PEOPLE.items()}}).replace('<', '\\u003c') + ';'
            return self.reply(200, js, TYPES['js'], [('X-Kalender', '1')])
        if path == '/api/state':
            with LOCK:
                rev = f"{BOOT}-{STORE['rev']}"
                if parse_qs(urlsplit(self.path).query).get('rev') == [rev]:
                    return self.reply(200, {'rev': rev})
                return self.reply(200, {'rev': rev, **{k: STORE[k] for k in ID_OK}})
        if path == '/api/export':
            with LOCK:
                out = json.dumps({'app': 'dienstkalender', **{k: STORE[k] for k in ID_OK}}, ensure_ascii=False, indent=1)
            return self.reply(200, out, extra=[('Content-Disposition', 'attachment; filename="dienstkalender-daten.json"')])
        self.reply(404, {'fehler': 'nicht gefunden'})

    def do_POST(self):
        path = urlsplit(self.path).path
        raw = self.body()
        if raw is None:
            return self.reply(413, {'fehler': 'zu groß'})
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
            return self.reply(303, b'', extra=[('Location', '/'), self.cookie(new_session(p), SESSION_DAYS * 86400)])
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
        e = html.escape
        prob = setup_problem()
        rows = [('Passwörter', not prob, prob or 'Beide sind festgelegt.')]
        run = TS['state'] == 'Running'
        if run:
            t = 'Verbunden.'
        elif TS['login'].startswith('https://'):
            t = f'<a class="b" href="{e(TS["login"])}" target="_blank" rel="noopener">Mit Tailscale verbinden</a>'
        else:
            t = 'Startet gerade. Die Seite aktualisiert sich von selbst.' if TS['state'] != 'fehlt' else e(TS['hint'])
        rows.append(('Tailscale', run, t))
        if TS['funnel']:
            f = f'Offen. Eure Adresse:<br><a href="https://{e(TS["host"])}" target="_blank" rel="noopener">https://{e(TS["host"])}</a>'
        else:
            u = re.search(r'https://\S+', TS['hint'])
            f = (f'<a class="b" href="{e(u.group())}" target="_blank" rel="noopener">Freigabe einschalten</a>' if u else
                 e(TS['hint']) or 'Folgt, sobald die Schritte darüber erledigt sind.')
        rows.append(('Internetadresse', TS['funnel'], f))
        li = ''.join(f'<li class="{"ok" if ok else ""}"><h2>{n}</h2><p>{x}</p></li>' for n, ok, x in rows)
        self.reply(200, f'''<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Dienstkalender</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="8">
<style>body{{margin:0;padding:28px 18px;background:#111214;color:#f4f5f6;font:17px/1.5 system-ui,sans-serif}}main{{max-width:560px;margin:auto}}h1{{font-size:28px;margin:0 0 18px}}ol{{list-style:none;padding:0;margin:0;display:grid;gap:12px}}li{{background:#1b1d20;border-radius:16px;padding:16px 18px}}h2{{font-size:18px;margin:0}}h2::after{{content:" offen";color:#ffd84d;font-weight:500}}.ok h2::after{{content:" erledigt";color:#5fcf7c}}p{{margin:6px 0 0;color:#c9cdd4;overflow-wrap:anywhere}}a{{color:#6cc0ff}}.b{{display:inline-block;background:#ffd84d;color:#1b1700;font-weight:700;padding:11px 18px;border-radius:12px;text-decoration:none}}</style></head>
<body><main><h1>Dienstkalender einrichten</h1><ol>{li}</ol></main></body></html>''', TYPES['html'])


if __name__ == '__main__':
    os.makedirs(DATA, exist_ok=True)
    if setup_problem():
        print('Einrichtung:', setup_problem(), flush=True)
    threading.Thread(target=tailscale_loop, daemon=True).start()
    threading.Thread(target=ThreadingHTTPServer(('0.0.0.0', STATUS_PORT), Status).serve_forever, daemon=True).start()
    print('Dienstkalender läuft.', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), App).serve_forever()
