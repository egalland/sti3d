"""Import des médias d'impression par le relais Windows existant."""
import hashlib
import json
import re
import threading
import time
from urllib import request, error

import studio_previews
import x2d_media


def clip_info(item, serial):
    # Même pseudonyme stable que l'extension. Aucune série ni référence brute sur le site.
    task = str(item.get('subtask_id') or '')
    ref = ''
    if re.fullmatch(r'[1-9]\d{0,30}', task):
        ref = hashlib.sha256(f'strate.bambu.1|{serial.upper()}|{task}'.encode()).hexdigest()[:32]
    name = re.sub(r'[\x00-\x1f/\\]', ' ', str(item.get('model_name') or ''))[:160]
    return dict(kind='clip', time=item['time'], name=name, ref=ref, durationMs=item['duration_ms'])


class Client:
    def __init__(self, relay):
        self.relay = relay
        self.opener = request.build_opener(relay.NoRedirect)

    def send(self, payload, data=None, mime=None):
        auth = self.relay.api_request({})
        headers = dict(auth.header_items())
        if data is not None:
            headers.update({'X-Strate-SHA256': hashlib.sha256(data).hexdigest(),
                            'X-Strate-Media': json.dumps(payload, separators=(',', ':')),
                            'Content-type': mime})
        req = request.Request(self.relay.SITE + '/api/atelier/media',
                              data=data if data is not None else json.dumps(payload).encode(),
                              headers=headers, method='PUT' if data is not None else 'POST')
        with self.opener.open(req, timeout=100 if data is not None else 25) as res:
            if res.status != 200 or res.headers.get_content_type() != 'application/json':
                raise ValueError('Réponse médias incorrecte')
            return json.loads(res.read(256000))

    def put(self, item, data, mime):
        if not self.send(item, data, mime).get('ok'):
            raise ValueError('Transfert non confirmé')
        return hashlib.sha256(data).hexdigest()

    def commit(self, items, uploads):
        for attempt in range(3):
            try:
                return self.send(dict(items=items, uploads=uploads))
            except error.HTTPError as e:
                if e.code != 409 or attempt == 2:
                    raise
                time.sleep(1)


def inventory(clips, serial, plates):
    items, sources = [], []
    for item in clips[:600]:
        if not 0 < item.get('duration_ms', 0) <= 86400000:
            continue
        items.append(clip_info(item, serial))
        sources.append(item)
    for stamp, plate, png in sorted(plates, key=lambda x: -x[0])[:600]:
        if not 1577836800 <= stamp <= time.time()+60 or not re.fullmatch('[1-9][0-9]{0,2}', plate):
            continue
        items.append(dict(kind='plate', time=stamp, plate=plate))
        sources.append(png)
    return items, sources


def transfer(client, items, sources, get_data, active, limit=8):
    result = client.send(dict(items=items))
    plan = result['plan']
    if len(plan) != len(items):
        raise ValueError('Réponse de rapprochement incomplète')
    batch, errors = [], 0
    # Le site ne peut choisir ni chemin ni fichier, seulement indiquer les manques.
    for i, need in enumerate(plan):
        if len(batch) >= limit:
            break
        if not need or not (need.get('preview') or need.get('video')):
            continue
        if not active():
            break
        item, source = items[i], sources[i]
        plate = item['kind'] == 'plate'
        upload = dict(i=i)
        for key in ('preview', 'video'):
            if not need.get(key) or not active():
                continue
            if key == 'video' and (plate or source['size'] > x2d_media.MAX_VIDEO):
                continue
            try:
                data = source if plate else get_data(source, key)
                mime = 'image/png' if plate else 'video/mp4' if key == 'video' else 'image/jpeg'
                upload[key] = client.put(item, data, mime)
            except (OSError, EOFError, ValueError):
                errors += 1
        if len(upload) > 1:
            batch.append(upload)
    saved = client.commit(items, batch) if batch else dict(images=0, videos=0)
    return dict(**saved, errors=errors, more=len(batch) >= limit)


def add_plates(camera, plates, live):
    # Un fichier de l'historique machine peut être plus récent que le cache Studio.
    # Ne pas substituer le plateau 1 à un autre numéro absent du projet.
    for model in camera.models()[:12]:
        stamp = model['time']
        label = model['name'].removesuffix('.gcode.3mf')
        number = re.search(r'[_ ]plate[_ ]([1-9]\d{0,2})$', label, re.I)
        if label == live.get('name') and str(live.get('plate', '')).isdigit():
            plate = str(live['plate'])
        else:
            plate = number[1] if number else '1'
        if any(n == plate and abs(t-stamp) <= 30 for t, n, _ in plates):
            continue
        try:
            png = camera.plate(model, int(plate))
            plates.append((stamp, plate, png))
        except (ValueError, OSError):
            continue


def sync(relay):
    home = relay.BASE.parent
    def active():
        state, live = relay.collect_live()
        return not relay.STOP.exists() and state == 'listening' and not (live or {}).get('error')
    if not active():
        return
    plates = list(studio_previews.candidates())
    clips, serial = [], ''
    try:
        with x2d_media.connect(home) as camera:
            clips = camera.timelapses()
            try:
                add_plates(camera, plates, relay.collect_live()[1] or {})
            except (OSError, EOFError, ValueError):
                pass
        serial = x2d_media._pairing(home)['serial']
    except (OSError, ValueError, EOFError):
        clips = []
    items, sources = inventory(clips, serial, plates)
    if not items:
        return
    def data(source, key):
        with x2d_media.connect(home) as camera:
            if key == 'video':
                return camera.download(source, active=active)
            return camera.thumbnail(source)
    return transfer(Client(relay), items, sources, data, active)


def start(relay):
    # Un seul lecteur en parallèle du suivi, sans attente dans le fil du direct.
    def worker():
        due = time.monotonic() + 30
        printing = None
        retry = False
        while not relay.STOP.exists():
            time.sleep(5)
            state, live = relay.collect_live()
            if state != 'listening' or not live:
                continue
            current = live.get('phase') in ('RUNNING', 'PAUSE', 'PREPARE', 'SLICING', 'INIT')
            now = time.monotonic()
            if printing and not current:
                due = now + 90
                retry = True
            elif printing is False and current:
                due = now + 45
            printing = current
            if now < due:
                continue
            try:
                result = sync(relay) or {}
                delay = 90 if result.get('more') else 210 if retry or result.get('errors') else 1200
                retry = False
                status = dict(at=int(time.time()), **result)
            except Exception as e:
                delay = 300
                status = dict(at=int(time.time()), error=type(e).__name__)
            due = time.monotonic() + delay
            try:
                relay.atomic(relay.BASE/'medias.json', json.dumps(status).encode())
            except OSError:
                pass
    threading.Thread(target=worker, name='StrateMedia', daemon=True).start()
