"""Agent utilisateur Strate 3D. Aucune commande à la machine, aucun compte cloud."""
import json
import hashlib
import hmac
import secrets
import os
import re
import socket
import sqlite3
import ssl
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import agent, pairing, tracking, slicer, owner
else:
    from . import agent, pairing, tracking, slicer, owner

SITE = 'https://strate.example.invalid'
HOST, PORT = '127.0.0.1', 49273
SCHEMA = 'strate.queue.v1'
LIMIT = 32
INVENTORY_TTL = 300  # secondes, sur l'horloge monotone du processus
WRITE_TTL = 30
AMS_MASKS = ('ams_exist_bits', 'tray_exist_bits', 'tray_read_done_bits',
             'tray_reading_bits', 'tray_hall_out_bits', 'tray_is_bbl_bits')


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def _index(value):
    if type(value) not in (str, int) or not re.fullmatch(r'[0-9]{1,3}', str(value)):
        return None
    return agent.bounded(value, 255)


def _spool(slot, raw, at):
    # Liste fermée. Ni rapport brut ni identifiant de puce ou d'appareil.
    material = raw.get('tray_type') or raw.get('tray_sub_brands')
    if not isinstance(material, str) or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9 .()+/_-]{0,49}', material.strip()):
        return None
    color = raw.get('tray_color')
    pct = _index(raw.get('remain'))
    item = agent.tray(slot, dict(tray_type=material.strip(),
                                 tray_color=color if isinstance(color, str) else '',
                                 remain=pct))
    profile = raw.get('tray_info_idx')
    item['profileId'] = profile if isinstance(profile, str) and re.fullmatch(r'G[A-Z0-9]{4}', profile) else None
    item['at'] = at
    return item


def _mask(value):
    if type(value) is int and 0 <= value < 2**64:
        return value
    if isinstance(value, str) and re.fullmatch(r'[0-9a-fA-F]{1,16}', value):
        return int(value, 16)
    return None


def _tag_ref(key, raw):
    # Privilégier l'UUID de bobine, sinon l'UID de la puce. Ne conserver ni l'un ni l'autre.
    for field, size in (('tray_uuid', 32), ('tag_uid', 16)):
        value = raw.get(field)
        if (isinstance(value, str) and len(value) == size and re.fullmatch(r'[0-9a-fA-F]+', value)
                and value.lower() not in ('0' * size, 'f' * size)):
            data = (field + ':' + value.lower()).encode('ascii')
            return hmac.digest(key, data, 'sha256')[:16].hex()
    return None


def _live_fields(key, raw, item, editable, slot=None):
    profile = raw.get('tray_info_idx')
    if not isinstance(profile, str) or not re.fullmatch(r'G[A-Z0-9]{4}|P[0-9a-fA-F]{7}', profile):
        profile = None
    # Un profil déclaré Bambu ne prouve pas qu'une puce est présente. Inversement,
    # l'absence de ces champs dans un delta ne vaut jamais deux identifiants nuls.
    writable = (editable and profile is not None and item['color'] is not None
                and raw.get('tray_type') == item['material']
                and raw.get('tag_uid') == '0' * 16 and raw.get('tray_uuid') == '0' * 32)
    return dict(slot=slot or item['slot'], profileId=profile,
                tagRef=_tag_ref(key, raw), writable=writable)


class RecentInventory:
    """Relevés en mémoire par source. Un delta ne confirme jamais l'autre source."""

    def __init__(self, tag_key):
        self.tag_key = tag_key
        self.parts = {}
        self.uncertain = set()
        self.ams_ready = False

    def observe(self, delta, at):
        tick = time.monotonic()
        ams = delta.get('ams')
        units = ams.get('ams') if isinstance(ams, dict) else None
        # Une transition des capteurs sans nouveau descriptif invalide le direct.
        if 'ams' in delta and (not isinstance(ams, dict) or any(k in ams for k in AMS_MASKS)
                               or ('ams' in ams and not isinstance(units, (list, dict)))):
            self.uncertain.add('ams')
        if isinstance(units, (list, dict)):
            rows, seen = [], set()
            complete = isinstance(units, list) and 0 < len(units) <= 16
            occupied = _mask(ams.get('tray_exist_bits'))
            done = _mask(ams.get('tray_read_done_bits'))
            stable = (isinstance(units, list) and len(units) == 1 and isinstance(units[0], dict)
                      and _index(units[0].get('id')) == 0 and _mask(ams.get('ams_exist_bits')) == 1
                      and _mask(ams.get('tray_reading_bits')) == 0 and _mask(ams.get('tray_hall_out_bits')) == 0
                      and occupied is not None and occupied <= 15 and done is not None and done <= 15)
            reported = units == []
            for unit in (units if isinstance(units, list) else [units])[:16]:
                if not isinstance(unit, dict) or not isinstance(unit.get('tray'), (list, dict)):
                    if not isinstance(unit, dict) or 'tray' in unit:
                        self.uncertain.add('ams')
                    complete = False
                    continue
                reported = True
                uid = _index(unit.get('id'))
                trays = unit['tray']
                if not isinstance(trays, list) or len(trays) != 4:
                    complete = False
                for raw in (trays if isinstance(trays, list) else [trays])[:4]:
                    tid = _index(raw.get('id')) if isinstance(raw, dict) else None
                    if uid is None or tid is None or tid > 3 or (uid, tid) in seen:
                        complete = False
                        continue
                    seen.add((uid, tid))
                    item = _spool(f'AMS {uid + 1} · {tid + 1}', raw, at)
                    if item:
                        editable = stable and uid == 0 and bool(occupied & done & (1 << tid))
                        item['_live'] = _live_fields(self.tag_key, raw, item, editable)
                        rows.append(item)
                    if not item or not item['color']:
                        complete = False
            if reported:
                self.ams_ready = stable and complete
                self.uncertain.discard('ams')
                # Une liste partielle remplace l'ancienne, sans attribuer une couleur
                # antérieure à une nouvelle bobine ou déduire une sortie du stock.
                self.parts['ams'] = (tick, at, complete, rows)

        direct = delta.get('vir_slot')
        virtual = isinstance(direct, (dict, list)) and bool(direct)
        if not direct and delta.get('vt_tray') is not None:
            direct = delta['vt_tray']
        if 'vir_slot' in delta or 'vt_tray' in delta:
            self.uncertain.add('external')
        if isinstance(direct, (dict, list)):
            trays = direct if isinstance(direct, list) else [direct]
            rows = []
            complete = 0 < len(trays) <= 2
            ids = [_index(t.get('id')) if isinstance(t, dict) else None for t in trays[:2]]
            dual = virtual and len(trays) == 2 and set(ids) == {254, 255}
            for i, raw in enumerate(trays[:2]):
                label = 'Externe' if len(trays) == 1 else f'Externe {i + 1}'
                item = _spool(label, raw, at) if isinstance(raw, dict) else None
                if item:
                    # Les deltas peuvent inverser les deux entrées ou n'en fournir qu'une.
                    # Le nom historique reste inchangé pour le journal des impressions.
                    live_slot = None
                    if virtual and ids[i] in (254, 255) and (dual or len(trays) == 1):
                        live_slot = f'Externe {ids[i] - 253}'
                    item['_live'] = _live_fields(self.tag_key, raw, item, dual and ids[i] == 255, live_slot)
                    rows.append(item)
                if not item or not item['color']:
                    complete = False
            if dual or len(trays) == 1:
                self.uncertain.discard('external')
            self.parts['external'] = (tick, at, complete, rows)

    def snapshot(self, *, live=False, idle=False):
        tick = time.monotonic()
        parts = [self.parts[k] for k in ('ams', 'external')
                 if k in self.parts and tick - self.parts[k][0] <= INVENTORY_TTL
                 and not (live and k in self.uncertain)]
        rows = []
        for _, _, _, items in parts:
            for item in items:
                row = item.copy()
                fields = row.pop('_live')
                if live:
                    row.update(fields)
                rows.append(row)
        if not rows:
            return None
        partial = (len(parts) < 2 or not all(p[2] for p in parts)
                   or parts[0][0] != parts[1][0] or len(rows) > 64)
        if live:
            rows.sort(key=lambda row: row['slot'])
            partial = partial or not {'Externe 1', 'Externe 2'}.issubset(row['slot'] for row in rows)
            if partial or not idle or not self.ams_ready or tick - parts[0][0] > WRITE_TTL:
                for row in rows:
                    row['writable'] = False
        return dict(at=max(row['at'] for row in rows), partial=partial, trays=rows[:64])


def _slot(value):
    tray = _index(value)
    if tray in (0, 1, 2, 3):
        return f'A{tray + 1}'
    if tray == 254:
        return 'Ext'
    return None


class SpoolEvidence:
    """Indices éphémères d'une seule tâche. Aucune correspondance par couleur seule."""
    def __init__(self, job_id):
        self.job_id = job_id
        self.mapping = None
        self.active = set()
        self.slots = {}
        self.changed = set()
        self.invalid = False
        self.running = False
        self.mono = True
        self.first_active = self.last_active = None

    def observe(self, delta, at, phase, inventory):
        # N'attribuer que les descriptions effectivement reçues pendant le travail.
        ams = delta.get('ams')
        ams = ams if isinstance(ams, dict) else {}
        labels = {f'AMS 1 · {i}': f'A{i}' for i in range(1, 5)}
        labels['Externe'] = 'Ext'
        for unit in agent.as_list(ams.get('ams')):
            if _index(unit.get('id')) != 0:
                continue
            seen = set()
            for raw in agent.as_list(unit.get('tray')):
                slot = _slot(raw.get('id'))
                if slot in seen or (slot in self.slots and not raw.get('tray_type')):
                    self.changed.add(slot)
                seen.add(slot)
        if 'vir_slot' in delta or 'vt_tray' in delta:
            direct = agent.as_list(delta.get('vir_slot')) or agent.as_list(delta.get('vt_tray'))
            if (len(direct) != 1 or _index(direct[0].get('id', 254)) != 254 or
                    not direct[0].get('tray_type')):
                self.changed.add('Ext')
        for row in (inventory.snapshot() or {}).get('trays', []):
            slot = labels.get(row['slot'])
            if not slot or row['at'] != at:
                continue
            if not row['color']:
                if slot in self.slots:
                    self.changed.add(slot)
                continue
            signature = (row['material'].upper(), row['color'].upper(), row['profileId'])
            if self.slots.setdefault(slot, signature) != signature:
                self.changed.add(slot)

        # Seule une correspondance des filaments du travail vers les tiroirs
        # réels est exploitable. Les indices d'extrudeur ne sont pas des tiroirs.
        if delta.get('ams_mapping2'):
            self.invalid = True  # variante non vérifiée sur cette machine
        if 'ams_mapping' in delta:
            raw = delta['ams_mapping']
            if (not isinstance(raw, list) or not 1 <= len(raw) <= 64 or
                    (phase == 'FINISH' and self.mapping is None)):
                self.invalid = True
            else:
                mapping = tuple(_slot(code) for code in raw)
                if self.mapping is not None and mapping != self.mapping:
                    self.invalid = True
                self.mapping = mapping
        if self.last_active and agent.seconds(at) - agent.seconds(self.last_active) > 60:
            self.mono = False
        if phase != 'RUNNING':
            return
        if not self.running and 'tray_now' not in ams:
            self.mono = False
        self.running = True
        if 'tray_now' in ams:
            slot = _slot(ams['tray_now'])
            if slot:
                self.active.add(slot)
                self.first_active = self.first_active or at
                self.last_active = at
            else:
                self.mono = False
                if _index(ams['tray_now']) != 255:
                    self.invalid = True

    def split(self, weights, kinds, options):
        colors = options.get('filament_colour', ())
        profiles = options.get('filament_ids')
        if (self.invalid or not self.running or len(weights) > 64 or
                len(kinds) != len(weights) or len(colors) != len(weights) or
                (profiles is not None and len(profiles) != len(weights))):
            return None
        used = [i for i, g in enumerate(weights) if g > 0]
        mapping = self.mapping
        if mapping is None:
            # Un état de buse isolé ne prouve pas l'usage mono. Sur une machine
            # à deux buses, exiger toujours une correspondance explicite.
            if (not self.mono or len(used) != 1 or len(self.active) != 1 or
                    self.first_active == self.last_active or
                    len(options.get('nozzle_diameter', ())) > 1 or
                    any(len(set(options.get(name, ()))) > 1
                        for name in ('filament_map', 'filament_nozzle_map'))):
                return None
            mapping = (next(iter(self.active)),) * len(weights)
        if len(mapping) != len(weights):
            return None
        grouped = {}
        for i in used:
            slot = mapping[i]
            if slot not in self.slots or slot in self.changed:
                return None
            material, color, profile = self.slots[slot]
            if (kinds[i].upper() != material or colors[i].upper() != color or
                    (profile and profiles is not None and profiles[i] != profile)):
                return None
            grouped[slot] = grouped.get(slot, 0) + weights[i]
        if not self.active.issubset(grouped):
            return None
        return [dict(slot=slot, g=float(g), material=self.slots[slot][0],
                     color=self.slots[slot][1]) for slot, g in grouped.items()]


class LiveView:
    """Relevé courant uniquement. Les champs MQTT bruts ne sortent pas du collecteur."""
    numbers = {'mc_percent': ('percent',100), 'mc_remaining_time': ('remainingMin',525600),
               'layer_num': ('layer',1000000), 'total_layer_num': ('layers',1000000)}
    sensors = {'nozzle_temper':('nozzle',500), 'bed_temper':('bed',200),
               'chamber_temper':('chamber',180)}

    def __init__(self):
        self.data = {}
        self.task = None

    def update(self, delta, state):
        job = state.get('job') or {}
        phase = state.get('phase','UNKNOWN')
        if self.task != job.get('id') or phase not in agent.ACTIVE:
            for name,_ in self.numbers.values():
                self.data.pop(name,None)
        self.task = job.get('id')
        self.data.update(phase=phase,at=state['at'],name=job.get('name','') if phase in agent.ACTIVE else '',
                         plate=job.get('plate','') if phase in agent.ACTIVE else '')
        if phase in agent.ACTIVE:
            for field,(key,limit) in self.numbers.items():
                if field in delta:
                    self.data[key] = agent.bounded(delta[field],limit)
        for field,(key,limit) in self.sensors.items():
            if field in delta:
                try:
                    n = float(delta[field])
                    self.data[key] = round(n,1) if 0 <= n <= limit else None
                except (TypeError, ValueError, OverflowError):
                    self.data[key] = None
        if 'print_error' in delta or 'mc_print_error_code' in delta:
            self.data['error'] = agent.code_hex(delta.get('print_error')) or agent.code_hex(delta.get('mc_print_error_code')) or None


class Ledger:
    """Suivi et file dans une même transaction. Une version par tâche en attente."""
    def __init__(self, path):
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False, timeout=5)
        self.db.executescript("""
            PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, seq INTEGER NOT NULL,
                job TEXT NOT NULL, ack INTEGER DEFAULT 0, queued TEXT NOT NULL);
        """)
        self.state = 'unpaired'
        self.last_poll = 0
        self.history = None
        self._paired = None
        self.history_seen = 0
        self.history_opened = False
        self.view = LiveView()
        # Seule la clé aléatoire du PC est persistée. Aucune table de puces.
        with self.db:
            self.db.execute('INSERT OR IGNORE INTO meta(k,value) VALUES (?,?)',
                            ('tag_key', json.dumps(secrets.token_hex(32))))
        self._tag_key = bytes.fromhex(self.get('tag_key'))
        self.inventory = RecentInventory(self._tag_key)
        self.usage = None

    def get(self, k):
        row = self.db.execute('SELECT value FROM meta WHERE k=?', (k,)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, k, v):
        self.db.execute('INSERT OR REPLACE INTO meta VALUES (?,?)', (k, json.dumps(v)))

    def bind_history(self, serial):
        # Éphémère, limité à la session locale, absent du flux direct et des exports.
        with self.lock:
            self._paired = serial
            nonce = self.history['nonce'] if self.history else secrets.token_hex(16)
            self.history = None if not serial else dict(nonce=nonce, proof=hashlib.sha256(
                (nonce + '|' + serial.upper()).encode()).hexdigest())

    def history_option(self, enabled):
        if type(enabled) is not bool:
            raise ValueError()
        with self.lock, self.db:
            self.history_seen = time.monotonic()
            if self.get('bambu_history') != enabled:
                self.put('bambu_history', enabled)

    def open_history(self, elapsed):
        with self.lock:
            if (self.history_opened or self.history_seen or elapsed < 35 or not self.history
                    or not self.get('bambu_history')):
                return False
            self.history_opened = True
            return True

    def record(self, delta, at, restart=False, folder=''):
        with self.lock, self.db:
            previous = self.get('state')
            state, changes = tracking.advance(previous, delta, at, restart)
            if restart:
                self.view = LiveView()
                self.inventory = RecentInventory(self._tag_key)
                self.usage = None
            self.view.update(delta, state)
            self.inventory.observe(delta, at)
            current = state.get('job') or next((j for j in changes if j['state'] == 'FINISH'), None)
            if not current or current['partial'] or not folder:
                self.usage = None
            elif self.usage is None or self.usage.job_id != current['id']:
                self.usage = SpoolEvidence(current['id'])
                if not state.get('job') or (previous or {}).get('job', {}).get('id') == current['id']:
                    self.usage.invalid = True  # suivi des filaments commencé trop tard
            if self.usage and not self.usage.invalid:
                try:
                    self.usage.observe(delta, at, current['state'], self.inventory)
                except Exception:
                    self.usage.invalid = True  # le journal reste utilisable
            if not self.get('seq') and state.get('job') and state['job']['partial']:
                self.put('initial', state['job']['id'])
            self.put('state', state)
            for job in changes:
                key = job['id']
                if self.get('initial') == key:
                    job['initial'] = True
                old = self.db.execute('SELECT job,queued FROM jobs WHERE id=?', (key,)).fetchone()
                if old and job['state'] in agent.ACTIVE:
                    prior = json.loads(old[0])
                    # Les deltas intermédiaires sont durables dans meta.state.
                    # N'expédier que les transitions et une actualisation toutes les 5 min.
                    if all(prior.get(k) == job.get(k) for k in ('name','plate','state','partial')) and (
                        agent.seconds(at) - agent.seconds(old[1]) < 300):
                        continue
                if folder and job['state'] == 'FINISH' and not job['partial']:
                    try:
                        job.update(slicer.match_slice(Path(folder), job, self.usage))
                    except Exception:
                        pass  # Une archive illisible ne doit jamais bloquer le journal.
                seq = (self.get('seq') or 0) + 1
                self.put('seq', seq)
                self.db.execute('INSERT OR REPLACE INTO jobs(id,seq,job,ack,queued) VALUES(?,?,?,0,?)',
                                (key, seq, json.dumps(job), at))
            if not state.get('job'):
                self.usage = None

    def status(self):
        with self.lock:
            return dict(state=self.state, updated=now(), lastSync=self.get('sync'),
                        lastReport=(self.get('state') or {}).get('at'),
                        pending=self.db.execute('SELECT count(*) FROM jobs WHERE ack=0').fetchone()[0])

    def direct(self):
        with self.lock:
            if self.state != 'listening' or not self.view.data.get('at'):
                return {}
            live = dict(self.view.data)
            # Une seule indication reste dans direct.json, jamais de numéro de série.
            live['studioMatched'] = False
            if self._paired and os.environ.get('APPDATA'):
                try:
                    path = Path(os.environ['APPDATA']) / 'BambuStudio' / 'BambuStudio.conf'
                    if path.stat().st_size <= 4 * 1024 * 1024:
                        prefs, _ = json.JSONDecoder().raw_decode(path.read_text(encoding='utf-8-sig'))
                        live['studioMatched'] = prefs.get('app', {}).get('user_last_selected_machine') == self._paired
                except (OSError, ValueError, AttributeError, RecursionError):
                    pass
            idle = live['phase'] in ('IDLE', 'FINISH') and not live.get('error')
            inventory = self.inventory.snapshot(live=True, idle=idle)
            if inventory:
                live['trays'] = inventory['trays']
                live['partial'] = inventory['partial']
            return live

    def batch(self):
        with self.lock:
            self.last_poll = time.monotonic()
            rows = self.db.execute('SELECT seq,job FROM jobs WHERE ack=0 ORDER BY seq LIMIT ?', (LIMIT,))
            result = dict(schema=SCHEMA, **self.status(), jobs=[dict(json.loads(j), seq=n) for n,j in rows])
            if self.history:
                result['history'] = self.history.copy()
            if result['state'] == 'listening':
                inventory = self.inventory.snapshot()
                if inventory:
                    result['inventory'] = inventory
            return result

    def confirm(self, pairs):
        if not isinstance(pairs, list) or not 1 <= len(pairs) <= LIMIT:
            raise ValueError()
        with self.lock, self.db:
            for item in pairs:
                if (not isinstance(item, list) or len(item) != 2 or not isinstance(item[0],str)
                        or len(item[0]) != 32 or type(item[1]) is not int or not 0 < item[1] < 2**53):
                    raise ValueError()
                if self.db.execute('UPDATE jobs SET ack=1 WHERE id=? AND seq=? AND ack=0', item).rowcount:
                    self.put('sync', now())


class Relay(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def verify_request(self, request, client_address):
        request.settimeout(4)
        return owner.same_user(client_address, self.server_address)

    def handle_error(self, request, client_address):
        pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def allowed(self):
        method = {'/v1/queue': 'GET', '/v1/ack': 'POST', '/v1/history': 'POST'}.get(self.path)
        if not method or self.headers.get_all('Host') != [f'{HOST}:{PORT}'] or self.headers.get_all('Origin') != [SITE]:
            return False
        if self.command == 'OPTIONS':
            return self.headers.get('Access-Control-Request-Method') == method
        return self.command == method and self.headers.get_all('X-Strate-Local') == ['1']

    def respond(self, obj=None):
        data = json.dumps(obj).encode() if obj is not None else b''
        self.send_response(200 if data else 204)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Type', 'application/json')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Access-Control-Allow-Origin', SITE)
        self.send_header('Access-Control-Allow-Headers', 'X-Strate-Local, Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Access-Control-Max-Age', '300')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if data:
            self.wfile.write(data)

    def handle_relay(self):
        if not self.allowed():
            return self.send_error(403)
        if self.command == 'GET':
            return self.respond(self.server.ledger.batch())
        if self.command == 'POST':
            try:
                length = int(self.headers.get('Content-Length','0'))
                if (not 0 < length < 4096 or self.headers.get('Content-Type') != 'application/json'
                        or self.headers.get('Transfer-Encoding')):
                    raise ValueError()
                body = json.loads(self.rfile.read(length))
                if self.path == '/v1/history':
                    if not isinstance(body, dict) or set(body) != {'enabled'}:
                        raise ValueError()
                    self.server.ledger.history_option(body['enabled'])
                else:
                    self.server.ledger.confirm(body)
            except (ValueError, RecursionError):
                return self.send_error(400)
        self.respond()

    do_OPTIONS = do_GET = do_POST = handle_relay


def version(home):
    try:
        return (home / pairing.PAIRING_FILE).stat().st_mtime_ns
    except OSError:
        return None


def listen(home, ledger, stop):
    cert = Path(os.environ.get('ProgramFiles', r'C:\Program Files')) / 'Bambu Studio/resources/cert/printer.cer'
    delay = 4
    while not stop.is_set():
        stamp = version(home)
        conf = pairing.load_pairing(home)
        ledger.bind_history(conf['serial'] if conf else None)
        def active():
            return not stop.is_set() and version(home) == stamp and not (home / 'disabled').exists()
        if not conf or not stamp or not cert.is_file():
            ledger.state = 'missing_cert' if conf else 'storage_error' if stamp else 'unpaired'
            stop.wait(3)
            continue
        try:
            ledger.state = 'connecting'
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            ctx.minimum_version = ssl.TLSVersion.TLSv1_2
            ctx.load_verify_locations(cafile=str(cert))
            with socket.create_connection((conf['ip'], 8883), timeout=10) as raw:
                with ctx.wrap_socket(raw, server_hostname=conf['serial']) as sock:
                    if not active():
                        continue
                    topic = agent.subscribe(sock, conf['serial'], conf['code'])
                    ledger.state = 'waiting'
                    sock.settimeout(4)
                    first = True
                    for delta in agent.reports(sock, topic, active):
                        if not active():
                            break
                        ledger.record(delta, now(), first, conf.get('folder',''))
                        first, delay = False, 4
                        ledger.state = 'listening'
            continue
        except ssl.SSLError:
            ledger.state = 'tls_error'
        except PermissionError:
            ledger.state = 'auth_error'
        except OSError:
            ledger.state = 'offline'
        except Exception:
            ledger.state = 'storage_error'
        # Après refus explicite, attendre une correction de l'association.
        deadline = time.monotonic() + delay
        while active() and (ledger.state in ('auth_error','tls_error') or time.monotonic() < deadline):
            stop.wait(2)
        delay = min(delay * 2, 120)


def main():
    home = Path(os.environ['LOCALAPPDATA']) / 'Strate3D'
    home.mkdir(exist_ok=True, mode=0o700)
    disabled = home / 'disabled'
    if disabled.exists():
        return
    try:
        server = Relay((HOST, PORT), Handler)
    except OSError:
        return  # Un autre agent ou programme occupe le port, ne jamais le remplacer.
    with server:
        server.ledger = ledger = Ledger(home / 'journal.sqlite3')
        stop = threading.Event()
        threading.Thread(target=listen, args=(home, ledger, stop), daemon=True).start()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        opened, last_open, started = set(), 0, time.monotonic()
        try:
            while not disabled.exists():
                try:
                    status = ledger.status()
                    agent.save(home / 'status.json', status)
                    agent.save(home / 'direct.json', ledger.direct())
                    t = time.monotonic()
                    if version(home) and ledger.open_history(t-started) and not last_open:
                        try:
                            os.startfile(SITE + '/#journal')
                            last_open = t
                        except OSError:
                            ledger.history_opened = False
                            started = t
                    if (status['pending'] and (not ledger.last_poll or t - ledger.last_poll > 150)
                            and (not last_open or t - last_open > 1800) and version(home)):
                        with ledger.lock:
                            due = {r[0] for r in ledger.db.execute('SELECT id FROM jobs WHERE ack=0')}
                        if due - opened:
                            last_open = t
                            os.startfile(SITE + '/#journal')
                            opened.update(due)
                except (OSError, sqlite3.Error):
                    pass
                time.sleep(3)
        finally:
            stop.set()
            server.shutdown()


if __name__ == '__main__':
    main()
