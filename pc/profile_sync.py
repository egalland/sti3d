"""Une demande récente de changement de profil dans Bambu Studio, au plus une fois."""

from contextlib import closing
from datetime import datetime
import json
from pathlib import Path
import queue
import re
import sqlite3
import subprocess
import threading
import time
import uuid

from filament_presets import resolve_named_preset


_TTL = 24 * 3600
_DATABASE = 'profile_sync.sqlite3'
_STATES = {'sent', 'studio', 'changed', 'preset', 'blocked', 'expired'}
_CODES = {0: 'sent', 2: 'studio', 3: 'changed', 4: 'preset'}
_SOURCES = {'Externe 2', 'A1', 'A2', 'A3', 'A4'}
_TIMEOUT = 35
_HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)


def _id(value):
    try:
        return isinstance(value, str) and len(value) == 36 and str(uuid.UUID(value)) == value
    except ValueError:
        return False


def _recent(stamp, limit, now):
    if not isinstance(stamp, str) or len(stamp) > 40 or 'T' not in stamp:
        return False
    try:
        moment = datetime.fromisoformat(stamp.removesuffix('Z') + ('+00:00' if stamp.endswith('Z') else ''))
        return moment.tzinfo is not None and -5 <= now - moment.timestamp() < limit
    except (ValueError, OverflowError, OSError):
        return False


def _valid(job):
    keys = ('source', 'before', 'beforeProfileId', 'brand', 'material', 'color', 'after')
    if any(not isinstance(job.get(k), str) or len(job[k]) > 100 for k in keys):
        return False
    return (job['source'] in _SOURCES
            and re.fullmatch(r'[A-Z0-9][A-Z0-9 .()+/_-]{0,49} #[0-9A-F]{6}', job['before'])
            and re.fullmatch(r'(?:G[A-Z0-9]{4}|P[0-9a-fA-F]{7})?', job['beforeProfileId'])
            and re.fullmatch(r'#[0-9a-fA-F]{6}', job['color'])
            and re.fullmatch(r'[\w][\w .+()-]{0,60}', job['brand'])
            and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 .+_-]{0,49}', job['material'])
            and job['after'] == ' '.join(job['material'].upper().split()) + ' ' + job['color'].upper()
            and job['after'] != job['before'])


def _check_machine(job, base, now):
    path = base.parent / 'direct.json'
    if path.stat().st_size > 65536:
        return 'blocked'
    live = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(live, dict) or not _recent(live.get('at'), 18, now):
        return 'expired'
    if (live.get('phase') not in ('IDLE', 'FINISH') or live.get('error') not in (None, '', '00000000')
            or live.get('partial') is not False or not isinstance(live.get('trays'), list)):
        return 'blocked'
    source = job['source']
    slot = 'AMS 1 · ' + source[1] if source.startswith('A') else source
    matches = [r for r in live['trays'] if isinstance(r, dict) and r.get('slot') in (slot, source)]
    if len(matches) != 1:
        return 'changed'
    row = matches[0]
    if not _recent(row.get('at'), 18, now):
        return 'expired'
    if row.get('writable') is not True or row.get('tagRef') not in (None, ''):
        return 'blocked'
    if not all(isinstance(row.get(k), str) for k in ('material', 'color')):
        return 'changed'
    before = ' '.join(row['material'].upper().split()) + ' ' + row['color'].upper()
    profile = row.get('profileId')
    if before != job['before'] or ('' if profile is None else profile) != job['beforeProfileId']:
        return 'changed'
    return None


def _recheck(job, base):
    now = time.time()
    if not _recent(job['at'], 90, now):
        return 'expired'
    return _check_machine(job, base, now)


def _studio(command, job, base, authorize):
    """Seul le fil principal peut confirmer dans le délai global de 35 s."""
    deadline = time.monotonic() + _TIMEOUT
    process = subprocess.Popen(command, shell=False, creationflags=_HIDDEN,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, text=True, encoding='ascii')
    replies = queue.Queue(maxsize=1)

    def prepare():
        # La lecture et la demande au site peuvent chacune rester bloquées.
        ready, decision = False, 'blocked'
        try:
            ready = process.stdout.readline(64) in ('READY\n', 'READY\r\n')
            if ready:
                problem = _recheck(job, base)
                if problem:
                    decision = problem
                elif time.monotonic() < deadline:
                    allowed = authorize(dict(job))
                    if allowed is True:
                        decision = None
                    elif allowed is False:
                        decision = 'changed'
        except Exception:
            decision = 'blocked'
        replies.put((ready, decision))

    finished = False
    try:
        threading.Thread(target=prepare, daemon=True).start()
        ready, decision = replies.get(timeout=max(0, deadline - time.monotonic()))
        if ready and decision is None:
            # La X2D peut avoir changé pendant la requête au site.
            try:
                decision = _recheck(job, base)
            except (OSError, ValueError, RecursionError):
                decision = 'blocked'
        if time.monotonic() >= deadline:
            return 'expired'
        if ready:
            process.stdin.write('CONFIRM\n' if decision is None else 'CANCEL\n')
            process.stdin.flush()
        process.stdin.close()
        code = process.wait(timeout=max(0, deadline - time.monotonic()))
        finished = True
        if not ready:
            return _CODES.get(code, 'blocked') if code != 0 else 'blocked'
        return decision or _CODES.get(code, 'blocked')
    except (queue.Empty, subprocess.TimeoutExpired):
        return 'expired'
    finally:
        if not finished:
            process.kill()
            process.wait(timeout=2)
        process.stdout.close()
        if not process.stdin.closed:
            process.stdin.close()


def _dispatch(job, base, authorize=None):
    if not _valid(job):
        return 'blocked'
    if not _recent(job.get('at'), 90, time.time()):
        return 'expired'
    try:
        name, preset = resolve_named_preset(job['brand'], job['material'], job['color'])
    except ValueError:
        return 'preset'
    # Relire le relevé après la recherche du profil, au plus près du lancement.
    problem = _recheck(job, base)
    if problem:
        return problem
    command = [str(base / 'StudioProfile.exe'), job['source'], job['before'], job['beforeProfileId'],
               name, job['color'].upper(), preset['tray_info_idx']]
    if authorize is not None:
        return _studio(command, job, base, authorize)
    # Sans autorisation, le programme ne reçoit jamais la ligne CONFIRM.
    try:
        result = subprocess.run(command, shell=False, timeout=_TIMEOUT, check=False,
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                                creationflags=_HIDDEN)
    except subprocess.TimeoutExpired:
        return 'expired'
    # Seul le relevé ultérieur de la machine peut confirmer le changement.
    return _CODES.get(result.returncode, 'blocked')


def latest(base):
    """Dernière réponse locale, sans marque, couleur, profil ni identifiant de puce."""
    path = Path(base) / _DATABASE
    if not path.is_file():
        return None
    try:
        with closing(sqlite3.connect(path, timeout=2)) as db:
            row = db.execute('SELECT id,state FROM requests WHERE created>? ORDER BY rowid DESC LIMIT 1',
                             (time.time() - _TTL,)).fetchone()
            if row and _id(row[0]) and row[1] in _STATES:
                return {'id': row[0], 'state': row[1]}
    except sqlite3.Error:
        pass
    return None


def execute(job, base, authorize=None):
    """Enregistre la demande avant l'ouverture de Studio, même après redémarrage."""
    if not isinstance(job, dict) or not _id(job.get('id')):
        return {'id': '', 'state': 'blocked'}
    key, base = job['id'], Path(base).resolve()
    state = 'blocked'
    try:
        with closing(sqlite3.connect(base / _DATABASE, timeout=2, isolation_level='IMMEDIATE')) as db:
            db.execute('PRAGMA synchronous=FULL')
            db.execute('CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, created REAL, state TEXT)')
            with db:
                now = time.time()
                db.execute('DELETE FROM requests WHERE created<=?', (now - _TTL,))
                prior = db.execute('SELECT state FROM requests WHERE id=?', (key,)).fetchone()
                if prior:
                    return {'id': key, 'state': prior[0] if prior[0] in _STATES else 'blocked'}
                # Si le processus s'arrête pendant l'opération, ne jamais la rejouer.
                db.execute('INSERT INTO requests VALUES(?,?,?)', (key, now, 'blocked'))
            state = _dispatch(dict(job), base, authorize)
            with db:
                db.execute('UPDATE requests SET state=? WHERE id=?', (state, key))
    except (OSError, sqlite3.Error, subprocess.SubprocessError, ValueError, RecursionError):
        pass
    return {'id': key, 'state': state}
