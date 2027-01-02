"""Résolution locale de profils Bambu Studio pour la X2D, buse de 0,4 mm."""

import json
import os
from pathlib import Path
import re


_PRINTER = 'Bambu Lab X2D 0.4 nozzle'
_MATERIALS = {'pla', 'pla basic', 'pla matte', 'petg', 'petg basic', 'petg hf'}


def _label(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 160:
        raise ValueError('Libellé de filament invalide.')
    return ' '.join(value.casefold().split())


def _brand(value):
    name = _label(value)
    return 'bambu lab' if name == 'bambu' else name


def _scalar(value):
    if isinstance(value, list) and value and all(v == value[0] for v in value):
        value = value[0]
    if type(value) not in (str, int):
        raise ValueError('Valeur de profil absente ou ambiguë.')
    return str(value).strip()


def _catalogue(root):
    if root is None:
        if not os.environ.get('APPDATA'):
            raise ValueError('Dossier Bambu Studio introuvable.')
        root = Path(os.environ['APPDATA']) / 'BambuStudio'
        system = root / 'system' / 'BBL' / 'filament'
        if not system.is_dir() and os.environ.get('ProgramFiles'):
            system = Path(os.environ['ProgramFiles']) / 'Bambu Studio/resources/profiles/BBL/filament'
    else:
        root = Path(root)
        system = root / 'system' / 'BBL' / 'filament'
    yield system, True
    for folder in (root / 'user').glob('*/filament'):
        yield folder, False


def _read(path):
    if path.stat().st_size > 1_000_000:
        raise ValueError('Fichier de profil trop volumineux.')
    return path.read_text(encoding='utf-8-sig')


def _load(path, parents, seen=()):
    if path in seen or len(seen) >= 12:
        raise ValueError('Héritage de profil invalide.')
    data = json.loads(_read(path))
    if not isinstance(data, dict) or data.get('name') != path.stem:
        raise ValueError('Nom de profil incohérent.')
    parent = data.get('inherits')
    if parent:
        # Le nom d'un parent ne devient jamais un chemin de fichier.
        options = [p for p in parents if p.stem == parent]
        if len(options) != 1:
            raise ValueError('Profil parent absent ou ambigu.')
        base, _ = _load(options[0], parents, seen + (path,))
        return {**base, **data}, data
    return data, data


def _setting_id(path, leaf, system):
    ids = {leaf['setting_id']} if leaf.get('setting_id') else set()
    sidecar = path.with_suffix('.info')
    if not system and sidecar.is_file():
        ids.update(re.findall(r'(?m)^[ \t]*setting_id[ \t]*=[ \t]*(\S+)[ \t]*$', _read(sidecar)))
    if len(ids) != 1:
        raise ValueError('Identifiant de réglage absent ou ambigu.')
    key = ids.pop()
    if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', key):
        raise ValueError('Identifiant de réglage invalide.')
    return key


def _resolve(brand, material, color, root):
    vendor, grade = _brand(brand), _label(material)
    if grade not in _MATERIALS or not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
        raise ValueError('Matière ou couleur invalide.')
    names = {'bambu lab', 'bambu'} if vendor == 'bambu lab' else {vendor}
    labels = {f'{name} {grade}{suffix}' for name in names
              for suffix in ('', ' @bbl x2d 0.4 nozzle', ' @bambu lab x2d 0.4 nozzle')}
    matches, defaults = [], []
    for folder, system in _catalogue(root):
        paths = list(folder.rglob('*.json'))
        if system:
            defaults = paths
        for path in paths:
            if ' '.join(path.stem.casefold().split()) not in labels:
                continue
            data, leaf = _load(path, defaults if system else defaults + paths)
            printers = data.get('compatible_printers')
            if not isinstance(printers, list) or _PRINTER not in printers:
                continue
            if str(leaf.get('instantiation', 'true')).lower() != 'true':
                continue
            matches.append((path, system, data, leaf))
    if len(matches) != 1:
        raise ValueError('Profil X2D 0,4 mm absent ou ambigu.')
    path, system, data, leaf = matches[0]
    family = grade.split()[0].upper()
    if _brand(_scalar(data.get('filament_vendor'))) != vendor or _scalar(data.get('filament_type')) != family:
        raise ValueError('Le profil ne correspond pas à la marque ou à la matière.')
    profile = data.get('filament_id')
    if not isinstance(profile, str) or not re.fullmatch(r'G[A-Z0-9]{4}' if system else r'P[0-9a-fA-F]{7}', profile):
        raise ValueError('Identifiant de filament invalide.')
    low, high = (int(_scalar(data.get('nozzle_temperature_range_' + k))) for k in ('low', 'high'))
    if not 100 <= low < high <= 300:
        raise ValueError('Plage de température du profil invalide.')
    name = leaf['name'].partition('@')[0].strip()
    if not name or '@' in brand:
        raise ValueError('Nom du profil ambigu.')
    return name, dict(tray_info_idx=profile, setting_id=_setting_id(path, leaf, system),
                      tray_color=color[1:].upper() + 'FF', nozzle_temp_min=low, nozzle_temp_max=high,
                      tray_type=family)


def resolve_named_preset(brand, material, color, root=None):
    """Lit le nom affiché par Studio et les propriétés du même profil installé."""
    try:
        return _resolve(brand, material, color, root)
    except (OSError, TypeError, RecursionError, UnicodeError, json.JSONDecodeError):
        raise ValueError('Profil Bambu Studio illisible.') from None


def resolve_preset(brand, material, color, root=None):
    """Lit les profils installés. root permet de préciser un dossier BambuStudio isolé."""
    return resolve_named_preset(brand, material, color, root)[1]
