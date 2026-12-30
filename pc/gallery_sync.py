"""Copie automatique des plateaux réussis vers la galerie privée.

Un seul processus de conversion à la fois, sans pilotage de la machine.
La file locale survit à la fermeture de Brave et aux interruptions réseau.
"""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
from urllib import request, error
import zipfile

import gallery_sources
import x2d_media

MIB = 1024 * 1024
MAX_CACHE = 384 * MIB
TERMINAL = {'CANCELLED', 'FAILED', 'FAIL', 'CANCELED'}
RUNNING = {'RUNNING', 'PAUSE', 'PREPARE', 'SLICING', 'INIT'}
DONE = {'done', 'saved', 'manual', 'skip'}


def _stamp(value):
    return int(datetime.fromisoformat(value).timestamp())


def _name(value):
    return ' '.join(unicodedata.normalize('NFKC', str(value)).casefold().split())


def _plate(value):
    value = str(value or '')
    return str(int(value)) if re.fullmatch(r'0*[1-9]\d{0,2}', value) else ''


def recent_jobs(home):
    path = home / 'journal.sqlite3'
    if not path.is_file():
        return []
    db = sqlite3.connect(path.as_uri()+'?mode=ro', uri=True, timeout=2)
    try:
        return [json.loads(row[0]) for row in db.execute('SELECT job FROM jobs ORDER BY seq DESC LIMIT 256')]
    finally:
        db.close()


def identify(model, jobs, local=False):
    """Refuse a plate conflict or two potential starts, including cancelled jobs."""
    stamp = model['time']
    name = re.sub(r'\.gcode\.3mf$', '', model['name'], flags=re.I)
    plate = _plate(model.get('plate'))
    if not plate:
        suffix = re.search(r'[_ ]plate[_ ]([1-9]\d{0,2})$',name,re.I)
        plate = suffix[1] if suffix else ''
    near = [j for j in jobs if abs(_stamp(j['firstSeen'])-stamp) <= (75 if local else 35)]
    match = [j for j in near if _name(j['name'])==_name(name)]
    if (near and len(match)!=1) or (local and not match):
        return None
    job = match[0] if match else {}
    n = _plate(job.get('plate'))
    if (n and plate and n != plate) or job.get('state') in TERMINAL:
        return None
    clean = re.sub(r'[\x00-\x1f/\\]', ' ', name).strip()[:180]
    if not clean:
        return None
    return dict(converter=2,job=job.get('id',''),time=_stamp(job['firstSeen']) if job else stamp,
                name=clean,plate=n or plate,ref='',
                end=_stamp(job['lastSeen']) if job.get('state')=='FINISH' else 0)


def plate_number(path, expected):
    with zipfile.ZipFile(path) as z:
        nums = [m[1] for n in z.namelist()
                if (m:=re.fullmatch(r'Metadata/plate_([1-9]\d{0,2})\.gcode',n,re.I))]
    if expected and nums.count(expected)==1:
        return int(expected)
    if not expected and len(nums)==1:
        return int(nums[0])
    raise ValueError('Plateau absent ou ambigu')


class Client:
    def __init__(self,relay):
        self.relay = relay
        self.opener = request.build_opener(relay.NoRedirect)

    def send(self,value,archive=None):
        headers = dict(self.relay.api_request({}).header_items())
        if archive is not None:
            headers.update({'Content-type':'application/zip',
                            'X-Strate-SHA256':hashlib.sha256(archive).hexdigest(),
                            'X-Strate-Model':json.dumps(value,separators=(',',':'))})
        req = request.Request(self.relay.SITE+'/api/atelier/modeles',
            data=archive if archive is not None else json.dumps(value).encode(),
            headers=headers,method='PUT' if archive is not None else 'POST')
        with self.opener.open(req,timeout=100 if archive is not None else 25) as reply:
            if reply.status!=200 or reply.headers.get_content_type()!='application/json':
                raise ValueError('Réponse galerie incorrecte')
            return json.loads(reply.read(32768))


def optimize(sliced,plate,item,folder):
    """Convert only locally identified files, never a path supplied by a server."""
    original = gallery_sources.resolve(sliced,plate,item['time'],item['name'])
    trials = [(*original,'project')] if original else []
    trials.append((sliced,plate,'paths'))
    script = Path(__file__).with_name('gallery_convert.py')
    for path, number, mode in trials:
        with tempfile.TemporaryDirectory(dir=folder,prefix='conversion-') as tmp:
            out = Path(tmp)/'model.zip'
            try:
                result = subprocess.run([sys.executable,'-I','-B','-X','utf8',str(script),
                    str(path),str(number),mode,str(out),str(sliced)],cwd=tmp,stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=False,timeout=210,
                    creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)|getattr(subprocess,'BELOW_NORMAL_PRIORITY_CLASS',0))
                if result.returncode==0 and 22<out.stat().st_size<=32*MIB:
                    return out.read_bytes()
            except (OSError,subprocess.TimeoutExpired):
                continue
    raise ValueError('Conversion du plateau indisponible')


def inventory(home,online):
    jobs=recent_jobs(home)
    choices={}
    if online:
        try:
            with x2d_media.connect(home) as camera:
                candidates=camera.models()[:32]
            for model in candidates:
                item=identify(model,jobs)
                if item:
                    choices.setdefault(item['time'],[]).append((item,model))
        except (OSError,EOFError,ValueError):
            pass
    for model in gallery_sources.discover():
        item=identify(model,jobs,True)
        if item:
            choices.setdefault(item['time'],[]).append((item,model))
    unique=[]
    for group in choices.values():
        device=[pair for pair in group if 'path' in pair[1] and not isinstance(pair[1]['path'],Path)]
        eligible=device or group
        if len(eligible)==1:
            item,model=eligible[0]
            alternatives=[m for candidate,m in group if isinstance(m.get('path'),Path) and
                          candidate['job'] and candidate['job']==item['job'] and
                          (not item['plate'] or candidate['plate']==item['plate'])]
            if device and len(alternatives)==1:
                model=dict(model,studio=alternatives[0])
            unique.append((item,model))
    return jobs,sorted(unique,key=lambda pair:-pair[0]['time'])


def active(relay):
    return not relay.STOP.exists() and not (relay.BASE.parent/'disabled').exists()


def cache_source(relay,folder,model,item,used):
    if not 0 < (size:=model['path'].stat().st_size if isinstance(model['path'],Path) else model['size']) <= x2d_media.MAX_PROJECT:
        raise ValueError('Taille de plateau incorrecte')
    if used+size>MAX_CACHE or shutil.disk_usage(folder).free < size+256*MIB:
        raise OSError('Cache galerie indisponible')
    if isinstance(model['path'],Path):
        if int(model['path'].stat().st_mtime)!=model['time']:
            raise ValueError('Cache modifié')
        with model['path'].open('rb') as f:
            data=f.read(size+1)
    else:
        with x2d_media.connect(relay.BASE.parent) as camera:
            data=camera.project(model,active=lambda:active(relay))
    if len(data)!=size:
        raise ValueError('Plateau incomplet')
    target=folder/(str(item['time'])+'.3mf')
    relay.atomic(target,data)
    try:
        item['plate']=str(plate_number(target,item['plate']))
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return target


def cycle(relay,client,now,online=True):
    home=relay.BASE.parent
    folder=relay.BASE/'Galerie'
    folder.mkdir(exist_ok=True)
    state_file=folder/'suivi.json'
    jobs,candidates=inventory(home,online)
    # First launch includes the latest observed print, then every subsequent start.
    state=json.loads(state_file.read_text('utf8')) if state_file.exists() else {
        'since':max(now-30*86400,_stamp(jobs[0]['firstSeen'])) if jobs else now-86400,'items':{}}
    rows=state['items']
    if state.get('converter')!=2:
        # Retry legacy captures once, if the original plate is still available.
        # The server only allows this migration for previous automatic imports.
        for key,record in list(rows.items()):
            if record.get('state') in ('saved','done'):
                del rows[key]
            elif record.get('state')=='pending' and re.fullmatch(r'[0-9]{10}',key):
                if (folder/(key+'.3mf')).is_file():
                    record['item']['converter']=2
                    (folder/(key+'.zip')).unlink(missing_ok=True)
        state['converter']=2
    def checkpoint():
        relay.atomic(state_file,json.dumps(state,separators=(',',':')).encode())
    def retire(key,reason):
        rows[key]={'state':reason}
        checkpoint()
        for ext in ('.3mf','.zip'):
            (folder/(key+ext)).unlink(missing_ok=True)
    errors=0
    used=sum(p.stat().st_size for p in folder.iterdir() if p.is_file())
    for item,source in candidates:
        key=str(item['time'])
        if item['time']<state['since']-10 or key in rows or not active(relay):
            continue
        try:
            try:
                path=cache_source(relay,folder,source,item,used)
            except (OSError,EOFError,ValueError,zipfile.BadZipFile):
                if not source.get('studio') or not active(relay):
                    raise
                path=cache_source(relay,folder,source['studio'],item,used)
            used+=path.stat().st_size
            rows[key]={'state':'pending','item':item}
            checkpoint()
        except (OSError,EOFError,ValueError,zipfile.BadZipFile):
            errors+=1
    by_id={j['id']:j for j in jobs}
    pending=[]
    for key,record in list(rows.items()):
        if not re.fullmatch(r'[0-9]{10}',key):
            raise ValueError('Date de capture invalide')
        if record['state']!='pending':
            # Finish local cleanup even after a power loss between receipt and deletion.
            for ext in ('.3mf','.zip'):
                (folder/(key+ext)).unlink(missing_ok=True)
            if now-int(key)>90*86400:
                del rows[key]
                state['since']=max(state['since'],int(key)+11)
            continue
        item=record['item']
        job=by_id.get(item['job'])
        if job and job['state'] in TERMINAL:
            retire(key,'skip')
            continue
        if job and job['state']=='FINISH':
            item['end']=_stamp(job['lastSeen'])
        if now-int(key)>30*86400:
            retire(key,'expired')
            continue
        if not job or job['state'] not in RUNNING or not online:
            if record.get('retry',0)<=now:
                pending.append(key)
    checkpoint()
    pending=sorted(pending,reverse=True)[:64]
    if pending and active(relay):
        items=[rows[key]['item'] for key in pending]
        plan=client.send({'items':items})['plan']
        if len(plan)!=len(items):
            raise ValueError('Rapprochement incomplet')
        for key,item,action in zip(pending,items,plan):
            if not active(relay):
                break
            if action in DONE:
                retire(key,action)
                continue
            if action!='need':
                continue
            try:
                archive=folder/(key+'.zip')
                sliced=folder/(key+'.3mf')
                if not archive.exists():
                    if not sliced.is_file():
                        del rows[key]
                        checkpoint()
                        continue
                    data=optimize(sliced,int(item['plate']),item,folder)
                    relay.atomic(archive,data)
                    sliced.unlink(missing_ok=True)
                if not active(relay):
                    break
                result=client.send(item,archive.read_bytes())
                if result['state'] in DONE:
                    retire(key,result['state'])
            except (ValueError,OSError,EOFError,zipfile.BadZipFile,KeyError):
                errors+=1
                attempts=rows[key].get('attempts',0)+1
                rows[key].update(attempts=attempts,retry=now+min(10800,60*2**min(8,attempts-1)))
                checkpoint()
    return dict(pending=sum(r['state']=='pending' for r in rows.values()),
                saved=sum(r['state'] in ('saved','done') for r in rows.values()),
                expired=sum(r['state']=='expired' for r in rows.values()),errors=errors)


def start(relay):
    def worker():
        due=time.monotonic()+15
        last=None
        while not relay.STOP.exists():
            time.sleep(5)
            if not active(relay):
                continue
            status,live=relay.collect_live()
            phase=(live or {}).get('phase')
            current=(phase,(live or {}).get('name'),(live or {}).get('plate'))
            tick=time.monotonic()
            if last is not None and current!=last:
                due=min(due,tick+(12 if phase in RUNNING else 25))
            last=current
            if tick<due:
                continue
            try:
                online=status=='listening' and not (live or {}).get('error')
                result=cycle(relay,Client(relay),int(time.time()),online)
                delay=120 if result['pending'] or result['errors'] else 600
            except Exception as exc:
                delay=120
                result={'error':type(exc).__name__}
                if isinstance(exc,error.HTTPError):
                    result['http']=exc.code
            due=time.monotonic()+delay
            try:
                relay.atomic(relay.BASE/'galerie.json',json.dumps(dict(at=int(time.time()),**result)).encode())
            except OSError:
                pass
    threading.Thread(target=worker,name='StrateGalerie',daemon=True).start()
