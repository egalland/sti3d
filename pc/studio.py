"""Ouvrir dans Bambu Studio une copie locale du plateau tranché. Aucun envoi réseau."""
import hashlib
import json
from pathlib import Path
import re
import secrets
import subprocess
import xml.etree.ElementTree as ET
import zipfile

from preparation import STUDIO, MACHINE, Review, require, plain_xml, meta

SESSION = secrets.token_hex(16)
EXE = STUDIO / 'bambu-studio.exe'
LIMIT = 24
MISSING = 'Tranchage absent ou modifié sur le PC. Relance la préparation.'
REPORT = re.compile(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}')


def regular(file):
    return file.is_file() and not file.is_symlink()


def directory(root):
    return root.is_dir() and not root.is_symlink() and not getattr(root, 'is_junction', lambda: False)()


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def filename(report, plate):
    require(isinstance(report, str) and REPORT.fullmatch(report), MISSING)
    require(type(plate) is int and 1 <= plate <= 60, MISSING)
    return 'X2D-P%d-%s.gcode.3mf' % (plate, hashlib.sha256(report.encode()).hexdigest()[:10])


def print_package(source, target, plate):
    """Produce Studio's sliced-only format. Keep the toolpath and slicer metadata verbatim."""
    toolpath = 'Metadata/plate_%d.gcode' % plate
    index = str(plate)
    with zipfile.ZipFile(source) as src:
        names = src.namelist()
        require([n for n in names if n.lower().endswith('.gcode')] == [toolpath])
        require(src.getinfo(toolpath).file_size > 0 and toolpath+'.md5' in names)
        config = json.loads(src.read('Metadata/project_settings.config'))
        require(config.get('printer_settings_id') == MACHINE and not config.get('post_process'))
        info = plain_xml(src.read('Metadata/slice_info.config'))
        require([meta(p, 'index') for p in info.findall('plate')] == [index])
        require(not info.findall('.//warning'))
        # A project with editable model objects opens in Prepare and can trigger a
        # new slice. A print-only 3MF contains empty resources and build sections.
        model = src.read('3D/3dmodel.model')
        for tag in (b'resources', b'build'):
            model, count = re.subn(b'<'+tag+br'\b[^>]*>.*?</'+tag+b'>', b'<'+tag+b'/>', model, flags=re.S)
            require(count == 1)
        require(not list(plain_xml(model).iterfind('.//{*}object')))
        doc = plain_xml(src.read('Metadata/model_settings.config'))
        chosen = [p for p in doc.findall('plate') if meta(p, 'plater_id') == index]
        require(len(chosen) == 1 and meta(chosen[0], 'gcode_file') == toolpath)
        selected = chosen[0]
        for child in list(selected):
            if child.tag != 'metadata':
                selected.remove(child)
        doc = ET.Element('config')
        doc.append(selected)
        relname = 'Metadata/_rels/model_settings.config.rels'
        rels = plain_xml(src.read(relname))
        require([n.get('Target', '').lstrip('/') for n in rels] == [toolpath])
        replaced = {'3D/3dmodel.model':model,
                    'Metadata/model_settings.config':ET.tostring(doc, encoding='utf-8', xml_declaration=True)}
        with zipfile.ZipFile(target,'x',zipfile.ZIP_DEFLATED,compresslevel=3) as out:
            for n in names:
                if n.startswith(('3D/Objects/', '3D/_rels/', 'Auxiliaries/')) or n == 'Metadata/cut_information.xml':
                    continue
                out.writestr(n, replaced[n] if n in replaced else src.read(n))
        with zipfile.ZipFile(target) as check:
            require(check.testzip() is None)
            for name in (toolpath,toolpath+'.md5','Metadata/slice_info.config','Metadata/project_settings.config'):
                with src.open(name) as a, check.open(name) as b:
                    require(hashlib.file_digest(a,'sha256').digest() == hashlib.file_digest(b,'sha256').digest())


def read_ticket(root, report, unlock):
    require(directory(root) and isinstance(report,str) and REPORT.fullmatch(report), MISSING)
    marker = root / (report+'.dpapi')
    require(regular(marker) and marker.stat().st_size < 4096, MISSING)
    data = json.loads(unlock(marker.read_bytes(),True))
    require(data['report'] == report, MISSING)
    file = root / filename(report,data['plate'])
    require(regular(file) and file.stat().st_size == data['size'], MISSING)
    return file, data


def retain(source, plate, report, root, protect):
    name = filename(report,plate)
    root.mkdir(exist_ok=True, parents=True)
    require(directory(root), MISSING)
    file = root / name
    temp = root / (secrets.token_hex(12)+'.tmp')
    try:
        print_package(source, temp, plate)
        data = dict(report=report,plate=plate,sha256=digest(temp),size=temp.stat().st_size)
        sealed = protect(json.dumps(data).encode())
        require(not file.exists() and not file.is_symlink(), MISSING)
        temp.rename(file)
        with (root/(report+'.dpapi')).open('xb') as f:
            f.write(sealed)
    finally:
        temp.unlink(missing_ok=True)
    return file


def available(root, protect):
    if not EXE.is_file():
        return None
    ids = []
    if directory(root):
        markers = (p for p in root.glob('*.dpapi') if REPORT.fullmatch(p.stem) and regular(p))
        for marker in sorted(markers,key=lambda p:p.stat().st_mtime_ns,reverse=True):
            try:
                file, data = read_ticket(root,marker.stem,protect)
                if len(ids) < LIMIT:
                    ids.append(marker.stem)
                elif digest(file) == data['sha256']:
                    # Only rotate owned, unchanged cache copies. Never touch editable projects.
                    file.unlink()
                    marker.unlink()
            except Exception:
                continue
    return {'session':SESSION,'reports':ids}


def open_plate(job,root,protect):
    """Only a report ID enters the worker. No URL, command or path from the site."""
    try:
        payload = job['payload']
        require(job.get('kind') == 'studio' and payload.get('session') == SESSION,
                'La session du PC a changé. Redemande l’ouverture dans Studio.')
        report = payload['report']
        file, data = read_ticket(root,report,protect)
        require(digest(file) == data['sha256'], MISSING)
        require(EXE.is_file(), 'Bambu Studio est introuvable sur ce PC.')
        subprocess.Popen([str(EXE), str(file)], cwd=EXE.parent, shell=False, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        return True, 'Ouverture demandée dans Bambu Studio · '+file.name+'. Vérifie le plateau et la bobine puis clique sur Envoyer dans Studio. Aucune impression envoyée par Strate.', None
    except Review as error:
        return False, str(error), None
    except Exception:
        return False, 'Ouverture impossible. Vérifie Bambu Studio et le tranchage sur le PC.', None
