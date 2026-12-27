"""Suivi incrémental d'une X2D. Aucun accès au réseau ni au disque."""

import hashlib
import re
import secrets
from datetime import datetime, timedelta

if __package__:
    from .agent import ACTIVE, DONE, local_status
else:
    from agent import ACTIVE, DONE, local_status


MAX_INTERVAL = timedelta(seconds=60)
SECOND = timedelta(seconds=1)
MICROSECOND = timedelta(microseconds=1)


def _utc(value):
    # Python 3.10 ne reconnaît pas encore Z avec fromisoformat.
    if not isinstance(value, str) or not re.fullmatch(
            r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)', value):
        raise ValueError('Horodatage UTC requis')
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def _digest(value):
    if type(value) not in (int, str):
        return ''
    text = str(value).strip()
    if text.lower() in ('', '0', '-1', 'null', 'none', 'unknown') or len(text) > 256:
        return ''
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _metadata(delta, raw, event, pending):
    """Liste fermée de métadonnées. Un titre explicite prime sur un nom de fichier."""
    data = dict(pending)
    for key, field in (('task', 'task_id'), ('subtask', 'subtask_id')):
        digest = _digest(delta.get(field))
        if digest:
            data[key] = digest
    title = event['name']
    if title:
        rank = 2 if raw.get('subtask_name') else 1
        if rank >= data.get('rank', 0):
            data.update(name=title, rank=rank)
    # Éviter les déductions à partir du titre ou d'un index potentiellement à base zéro.
    path = raw.get('gcode_file', '')
    match = re.search(r'(?:^|[\\/])plate_([1-9]\d{0,3})\.gcode$', path, re.I)
    if match:
        data['plate'] = match[1]
    return data


def _different(old, new):
    for key in ('subtask', 'task', 'plate'):
        if old.get(key) and new.get(key) and old[key] != new[key]:
            return True
    # Un nom de fichier provisoire peut être remplacé par le nom du travail.
    return bool(old.get('name') and new.get('name') and old['rank'] == new['rank']
                and old['name'] != new['name']
                and not (old.get('subtask') and old['subtask'] == new.get('subtask')))


def advance(previous: dict | None, delta: dict, at: str,
            reconnect: bool = False) -> tuple[dict, list[dict]]:
    """Traite un delta print.push_status et renvoie (état local, lignes à mettre à jour).

    Persister l'état JSON même si la liste est vide. Passer reconnect=True au
    premier message de chaque nouvelle connexion, y compris après un redémarrage.
    Seules les lignes de la liste sont destinées au journal, indexées par id.
    """
    now = _utc(at)
    prev = previous or {}
    old = prev.get('job')
    phase = prev.get('phase', 'UNKNOWN')
    gap = now - _utc(prev['at']) if prev else timedelta()
    if gap < timedelta():
        # L'horloge a reculé. Attendre une nouvelle observation datée et explicite.
        return {**prev, 'phase': 'UNKNOWN', 'pending': {}, 'cancel': False}, []
    lost = reconnect or gap > MAX_INTERVAL
    if lost:
        phase = 'UNKNOWN'

    # Ne jamais reprendre le rapport brut dans l'état local ni convertir un objet
    # arbitraire en texte pour s'en servir comme titre.
    raw = {k: delta[k] for k in ('gcode_state', 'mc_percent', 'print_error', 'mc_print_error_code')
           if k in delta}
    for key in ('gcode_file', 'subtask_name'):
        text = delta.get(key)
        if isinstance(text, str) and text.strip():
            raw[key] = re.split(r'[?#]', text.strip(), maxsplit=1)[0]
    raw.setdefault('gcode_state', phase if phase in ACTIVE or phase == 'FAILED' else 'UNKNOWN')
    event = local_status(raw, at)
    state = event['state']
    meta = _metadata(delta, raw, event, {} if lost else prev.get('pending', {}))
    cancel = event['error'] == '0300400C'
    if old and not lost and not {'print_error', 'mc_print_error_code'}.intersection(raw):
        cancel = prev.get('cancel', False)
    result = {'at': at, 'phase': state}
    changes = []
    if state == 'IDLE':
        if old:
            changes.append({**old, 'state': 'UNKNOWN', 'partial': True})
        return result, changes
    if state not in ACTIVE | DONE:
        if not old and 'gcode_state' not in delta and phase in DONE | {'IDLE'}:
            return {'at': at, 'phase': phase}, changes
        # Après une coupure, un delta sans état ne prouve pas la reprise.
        return {**prev, 'at': at, 'phase': 'UNKNOWN', 'pending': meta, 'cancel': cancel}, changes

    fields = prev.get('fields', {})
    if old and _different(fields, meta):
        changes.append({**old, 'state': 'UNKNOWN', 'partial': True})
        old = None
        cancel = event['error'] == '0300400C'
        if 'gcode_state' not in delta:
            # Ne pas attribuer l'activité du précédent à un nouveau fichier.
            return {'at': at, 'phase': 'UNKNOWN', 'pending': meta}, changes
    if not old and state in DONE:
        # Le motif d'un arrêt peut suivre le statut FAILED dans un autre delta.
        # Corriger la même ligne sans allonger l'intervalle de travail.
        failed = prev.get('failed')
        if (phase == 'FAILED' and failed and not _different(fields, meta)
                and now - _utc(failed['lastSeen']) <= MAX_INTERVAL):
            if state == 'CANCELLED':
                changes.append({**failed, 'state': state})
            elif state == 'FAILED':
                result.update(failed=failed, fields=fields)
        # Aucun travail observé en activité. Ne rien créer rétroactivement.
        return result, changes
    if not old:
        fields = {}
        partial = phase not in DONE | {'IDLE'} or event['percent'] not in (None, 0)
        job = {'id': secrets.token_hex(16), 'firstSeen': at, 'observedS': 0, 'partial': partial}
        remainder = 0
    else:
        job = old.copy()
        remainder = prev.get('remainder', 0)
        if phase in ACTIVE:
            # Conserver les fractions de seconde entre deux enregistrements.
            seconds, fraction = divmod(gap + remainder * MICROSECOND, SECOND)
            job['observedS'] += seconds
            remainder = fraction // MICROSECOND
        else:
            job['partial'] = True
        if state == 'FAILED' and cancel:
            state = result['phase'] = 'CANCELLED'

    if fields.get('rank', 0) > meta.get('rank', 0):
        meta.update(name=fields['name'], rank=fields['rank'])
    fields = {**fields, **meta}
    job.update(state=state, lastSeen=at, name=fields.get('name', ''), plate=fields.get('plate', ''))
    if job != old:
        changes.append(job.copy())
    if state in ACTIVE:
        result.update(job=job, fields=fields, remainder=remainder, cancel=cancel)
    elif state == 'FAILED':
        result.update(failed=job, fields=fields)
    return result, changes
