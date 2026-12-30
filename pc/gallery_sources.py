"""Associer un tranchage au plateau original, hors ligne et en lecture seule.

Le cache de Studio date la préparation à l'envoi. Le relais doit encore
confirmer le démarrage et le succès de la tâche dans le journal. En cas de
doute sur le projet ou l'échelle, conserver les trajectoires du tranchage.
"""
from collections import Counter
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile
import io
import json
import os
import re
import unicodedata
import zlib


_MIB = 1024 * 1024
_BAD = (OSError, ValueError, KeyError, TypeError, ET.ParseError, BadZipFile,
        RuntimeError, OverflowError, RecursionError, EOFError, zlib.error)


def _check(ok):
    if not ok:
        raise ValueError("Correspondance de plateau non établie.")


def _local(path):
    # Un chemin issu d'un fichier de configuration ne peut entraîner une
    # consultation réseau. Refuser les liens et jonctions avant de les suivre.
    home = Path.home()
    _check(path.is_absolute() and path.is_relative_to(home))
    for part in path.relative_to(home).parts:
        _check(part not in ('.', '..') and ':' not in part)
        home /= part
        _check(not home.is_symlink() and not getattr(home, 'is_junction', lambda: False)())
    return path


def _text(path, limit):
    with _local(path).open('rb') as f:
        data = f.read(limit + 1)
    _check(len(data) <= limit)
    return data.decode('utf-8-sig').strip()


def _recent():
    root = os.environ.get('APPDATA')
    if not root:
        return
    try:
        data = _text(Path(root) / 'BambuStudio' / 'BambuStudio.conf', 2 * _MIB)
        # Studio ajoute une somme de contrôle à la suite du document JSON.
        match = re.search(r'"recent_projects"\s*:\s*', data)
        if match:
            recent, _ = json.JSONDecoder().raw_decode(data, match.end())
            if isinstance(recent, dict):
                for value in list(recent.values())[:40]:
                    if isinstance(value, str) and len(value) < 1024:
                        yield Path(value)
    except _BAD:
        return


def _archives():
    base = os.environ.get('LOCALAPPDATA')
    if not base:
        return
    try:
        root = _local(Path(base) / 'Temp' / 'bamboo_model')
        # Pas de parcours récursif des téléchargements ou du profil.
        for day in root.iterdir():
            try:
                if not re.fullmatch(r'[\w-]{3,30}', day.name) or not _local(day).is_dir():
                    continue
                sessions = list(day.iterdir())
            except _BAD:
                continue
            for session in sessions:
                if not re.fullmatch(r'[\d_]+#\d+#\d+', session.name):
                    continue
                try:
                    meta = _local(session / 'Metadata')
                    for path in meta.iterdir():
                        if re.fullmatch(r'\.\d+\.\d+\.3mf', path.name):
                            yield _local(path)
                except _BAD:
                    continue
    except _BAD:
        return


def _read(z, filename, limit=2 * _MIB):
    entry = z.getinfo(filename)
    _check(0 < entry.file_size <= limit)
    return z.read(entry)


def _xml(z, filename):
    data = _read(z, filename)
    _check(b'<!DOCTYPE' not in data and b'\x00' not in data)
    return ET.fromstring(data)


def _identity(z):
    # Les métadonnées précèdent les maillages qui peuvent être très volumineux.
    with z.open('3D/3dmodel.model') as stream:
        data = stream.read(128 * 1024)
    _check(b'<!DOCTYPE' not in data and b'\x00' not in data)
    parser = ET.XMLPullParser(events=('end',))
    parser.feed(data if len(data) < 128 * 1024 else data.split(b'<resources', 1)[0])
    return {el.get('name'): el.text for _, el in parser.read_events()
            if el.tag.rsplit('}', 1)[-1] == 'metadata' and el.text and
            el.get('name') in ('DesignModelId', 'MakerLabFileId', 'Title')}


def _meta(element, key):
    return next((e.get('value') for e in element.findall('metadata') if e.get('key') == key), '')


def _plate(z, number):
    config = _xml(z, 'Metadata/model_settings.config')
    plates = config.findall('plate')
    selected, = (p for p in plates if _meta(p, 'plater_id') == str(number))
    return config, selected, _meta(selected, 'plater_name').strip(), len(plates)


def _slice(z):
    names = z.namelist()
    _check(len(names) <= 8192 and len(names) == len(set(names)))
    toolpath, = (n for n in names if n.lower().endswith('.gcode'))
    m = re.fullmatch(r'Metadata/plate_([1-9]\d{0,2})\.gcode', toolpath)
    _check(m and z.getinfo(toolpath).file_size > 0)
    plate = int(m[1])
    info, = _xml(z, 'Metadata/slice_info.config').findall('plate')
    _check(_meta(info, 'index') == str(plate))
    objects = info.findall('object')
    _check(objects and all(o.get('name') and o.get('skipped', 'false') == 'false' for o in objects))
    _, _, label, count = _plate(z, plate)
    return plate, label, count, objects, z.getinfo(toolpath)


def _origin(path):
    return _local(Path(_text(path.parent.parent / 'origin.txt', 4096)))


def _task_name(path, plate, label, count):
    suffix = label or ('plate_' + str(plate) if count > 1 else '')
    return path.stem + ('_' + suffix if suffix else '')


def discover():
    """Tranchages temporaires prêts à l'envoi, jamais une preuve d'impression."""
    jobs = []
    for path in _archives():
        try:
            origin = _origin(path)
            _check(origin.suffix.lower() in ('.3mf', '.stl', '.obj', '.step', '.stp'))
            with ZipFile(path) as z:
                plate, label, count, _, gcode = _slice(z)
                stamp = int(path.stat().st_mtime)
                # Une copie ancienne déposée aujourd'hui ne date pas d'aujourd'hui.
                _check(abs(stamp - datetime(*gcode.date_time).timestamp()) < 90)
                name = _task_name(origin, plate, label, count)
                _check(len(name) <= 200 and not re.search(r'[\\/:\x00-\x1f]', name))
                jobs.append(dict(path=path, plate=plate, time=stamp, name=name))
        except _BAD:
            continue
    return sorted(jobs, key=lambda x: x['time'], reverse=True)


def _alpha(data):
    from PIL import Image
    with Image.open(io.BytesIO(data), formats=['PNG']) as im:
        _check(im.mode == 'RGBA' and im.size == (512, 512))
        alpha = im.getchannel('A')
        _check(alpha.getbbox())
        return alpha


def _signature(z, plate, objects=None):
    """Les sauvegardes actives renumérotent les pièces et recentrent l'origine."""
    config, target, _, _ = _plate(z, plate)
    instances = target.findall('model_instance')
    if objects is not None:
        ids = [_meta(i, 'identify_id') for i in instances]
        _check(all(ids) and Counter(ids) == Counter(o.get('identify_id') for o in objects))
    model = _xml(z, '3D/3dmodel.model')
    items = model.findall('{*}build/{*}item')
    found = []
    for inst in instances:
        key = _meta(inst, 'object_id')
        obj, = (o for o in config.findall('object') if o.get('id') == key)
        i = int(_meta(inst, 'instance_id'))
        choices = [x for x in items if x.get('objectid') == key]
        _check(0 <= i < len(choices))
        matrix = choices[i].get('transform', '').split()
        parts = tuple((_meta(p, 'name'), _meta(p, 'matrix')) for p in obj.findall('part'))
        faces = next((e.get('face_count') for e in obj.findall('metadata') if e.get('face_count')), '')
        _check(len(matrix) == 12 and parts and faces and all(m for _, m in parts))
        # Conserver les neuf coefficients d'échelle et d'orientation.
        found.append((_meta(obj, 'name'), faces, tuple(map(float, matrix[:9])), parts))
    return Counter(found)


def _attested(session, candidate, original, plate, objects, toolpath):
    try:
        _check(_origin(session) == candidate)
        with ZipFile(session) as saved:
            local = saved.getinfo(toolpath.filename)
            _check((local.CRC, local.file_size) == (toolpath.CRC, toolpath.file_size))
        with ZipFile(_local(session.parent.parent / '.3mf')) as snapshot:
            return _signature(snapshot, plate, objects) == _signature(original, plate)
    except _BAD:
        return False


def _same_views(a, b, plate, attested):
    # La couleur et les identifiants attribués aux objets peuvent changer en
    # rouvrant un projet. Exiger le masque de sélection exact, sauf si la
    # sauvegarde active confirme aussi les objets, leur échelle et le tranchage.
    key = f'Metadata/pick_{plate}.png'
    view = f'Metadata/plate_{plate}.png'
    top_a, top_b = _read(a, key), _read(b, key)
    side_a, side_b = _read(a, view), _read(b, view)
    # Contrôler le format RGBA 512 × 512 de Studio avant le décodage.
    header = b'\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x02\x00\x00\x00\x02\x00\x08\x06'
    _check(all(im.startswith(header) and im.endswith(b'IEND\xaeB\x60\x82')
               for im in (top_a, top_b, side_a, side_b)))
    try:
        top = _alpha(top_a), _alpha(top_b)
        side = _alpha(side_a), _alpha(side_b)
        if top_a == top_b and side_a == side_b:
            return True
        if top[0].tobytes() != top[1].tobytes() or side[0].getbbox() != side[1].getbbox():
            if not attested():
                return False
        # L'anticrénelage de Studio varie sur les arêtes. Seuls les pixels
        # proches d'un bord peuvent varier, sans déplacer les contours.
        from PIL import ImageChops, ImageFilter
        for pair in (top, side):
            x, y = (im.point(lambda c: 255 if c else 0) for im in pair)
            for src, dst in ((x, y), (y, x)):
                if ImageChops.subtract(src, dst.filter(ImageFilter.MaxFilter(3))).getbbox():
                    return False
        return True
    except ImportError:
        return top_a == top_b and side_a == side_b


def _matches(sliced, original, plate, label, objects, attested):
    names = original.namelist()
    _check(len(names) <= 8192 and len(names) == len(set(names)))
    config, target, original_label, _ = _plate(original, plate)
    _check(label == original_label)
    titles = {o.get('id'): _meta(o, 'name') for o in config.findall('object')}
    instances = target.findall('model_instance')
    _check(Counter(titles[_meta(i, 'object_id')] for i in instances) == Counter(o.get('name') for o in objects))
    s, p = _identity(sliced), _identity(original)
    ids = {'DesignModelId', 'MakerLabFileId'} & (s.keys() | p.keys())
    if ids:
        _check(all(s.get(k) == p.get(k) for k in ids))
    else:
        _check(s.get('Title') and s.get('Title') == p.get('Title'))
    return _same_views(sliced, original, plate, attested)


def resolve(sliced_path, plate, stamp, name):
    """Renvoie (projet éditable local, plateau) uniquement si la source est unique."""
    try:
        path = _local(Path(sliced_path).absolute())
        _check(type(plate) is int and type(stamp) is int and isinstance(name, str) and name)
        norm = lambda s: unicodedata.normalize('NFC', s).casefold()
        job = re.sub(r'\.gcode\.3mf$', '', name, flags=re.I)
        candidates = set(_recent())
        sessions = []
        for cached in _archives():
            try:
                if cached == path or abs(cached.stat().st_mtime - stamp) < 90:
                    candidates.add(_origin(cached))
                    sessions.append(cached)
            except _BAD:
                continue
        proven = []
        with ZipFile(path) as sliced:
            actual, label, count, objects, toolpath = _slice(sliced)
            _check(actual == plate)
            for candidate in candidates:
                try:
                    if candidate.suffix.lower() != '.3mf' or candidate.name.lower().endswith('.gcode.3mf'):
                        continue
                    if norm(job) != norm(_task_name(candidate, plate, label, count)):
                        continue
                    original = _local(candidate)
                    stat = original.stat()
                    _check(0 < stat.st_size <= 90 * _MIB and stat.st_mtime <= stamp + 2)
                    with ZipFile(original) as project:
                        def attested():
                            return any(_attested(s, original, project, plate, objects, toolpath) for s in sessions)
                        if _matches(sliced, project, plate, label, objects, attested):
                            proven.append((original, plate))
                except _BAD:
                    continue
        return proven[0] if len(proven) == 1 else None
    except _BAD:
        return None
