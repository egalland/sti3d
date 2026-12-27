"""Optional, local-only slicer metadata. A file never creates a print job."""

import os
import re
import stat
import unicodedata
import zipfile
from datetime import datetime
from decimal import Decimal
from pathlib import Path


_HEADER = 128 * 1024
_BUDGET = 1024 * 1024
_WINDOW = 15 * 60
_NUMBER = r'[0-9]{1,6}(?:\.[0-9]{1,6})?'
_EXT = re.compile(r'\.gcode(?:\.3mf)?$', re.I)
_PLATE = re.compile(r'\b(?:plate|plateau)\s+(\d{1,3})$')
_GENERIC = {'', 'plate', 'plateau', 'untitled', 'sans titre', 'print', 'model', 'project', 'default'}


def _title(text):
    text = unicodedata.normalize('NFKC', _EXT.sub('', text.strip())).casefold()
    text = re.sub(r'[\s_-]+', ' ', text).strip()
    plate = _PLATE.search(text)
    if plate:
        return text[:plate.start()].strip(), int(plate[1])
    return text, None


def _timestamp(value):
    dt = datetime.fromisoformat(value.removesuffix('Z') + ('+00:00' if value.endswith('Z') else ''))
    if dt.tzinfo is None:
        raise ValueError
    return dt.timestamp()


def _regular(st):
    # Also skip Windows junctions, offline placeholders and symlinks.
    return not (getattr(st, 'st_file_attributes', 0) &
                (stat.FILE_ATTRIBUTE_REPARSE_POINT | stat.FILE_ATTRIBUTE_OFFLINE))


class _LimitedZip:
    """Limit all compressed reads including the ZIP central directory."""
    def __init__(self, stream, size):
        self.stream, self.size, self.left = stream, size, _BUDGET

    def read(self, n=-1):
        if n < 0:
            n = self.size - self.stream.tell()
        if n < 0 or n > self.left:
            raise ValueError
        data = self.stream.read(n)
        self.left -= len(data)
        return data

    def tell(self):
        return self.stream.tell()

    def seek(self, offset, whence=0):
        return self.stream.seek(offset, whence)

    def seekable(self):
        return True


def _header(stream, size, archive, plate):
    if not archive:
        return stream.read(_HEADER + 1), plate
    with zipfile.ZipFile(_LimitedZip(stream, size)) as z:
        members = z.infolist()
        if len(members) > 512:
            raise ValueError
        choices = []
        for item in members:
            if not item.filename.lower().endswith('.gcode'):
                continue
            match = re.fullmatch(r'Metadata/plate_(\d{1,3})\.gcode', item.filename, re.I)
            if not match or int(match[1]) < 1:
                raise ValueError
            if plate is None or int(match[1]) == plate:
                choices.append((item, int(match[1])))
        if len(choices) != 1:
            raise ValueError
        item, number = choices[0]
        if item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or item.flag_bits & 1:
            raise ValueError
        with z.open(item) as part:
            return part.read(_HEADER + 1), number


def _metadata(data, plate, wanted, observed, usage=None):
    # Never inspect commands, paths, credentials, or trailing G-code.
    if len(data) > _HEADER:
        data = data[:_HEADER].rpartition(b'\n')[0]
    weights, totals, seconds, kinds = set(), set(), set(), set()
    options = {}
    for raw in data.removeprefix(b'\xef\xbb\xbf').splitlines():
        raw = raw.strip()
        if not raw:
            continue
        if not raw.startswith(b';'):
            break
        if len(raw) > 2048:
            continue
        line = raw[1:].decode('utf-8', 'replace').strip()
        m = re.fullmatch(r'(?:(total)\s+)?filament (?:weight|used)\s*\[g\]\s*[:=]\s*(.*)', line, re.I)
        if m:
            values = [s.strip() for s in re.split('[,;]', m[2])]
            if (m[1] and len(values) != 1) or not all(re.fullmatch(_NUMBER, s) for s in values):
                raise ValueError
            (totals if m[1] else weights).add(tuple(map(Decimal, values)))
        m = re.fullmatch(r'filament[ _]type\s*[:=]\s*(.+)', line, re.I)
        if m:
            kinds.add(tuple(s.strip().strip('"') for s in re.split('[,;]', m[1])))
        m = re.fullmatch(r'(filament_colour|filament_ids|filament_map|filament_nozzle_map|nozzle_diameter)'
                         r'\s*[:=]\s*(.*)', line, re.I)
        if m:
            values = tuple(s.strip().strip('"') for s in re.split('[,;]', m[2]))
            options.setdefault(m[1].lower(), set()).add(values)
        m = re.fullmatch(r'plate(?:[ _](?:index|number))?\s*[:=]\s*(\d{1,3})', line, re.I)
        if m:
            number = int(m[1])
            if not number or (plate is not None and plate != number):
                raise ValueError
            plate = number
        m = re.search(r'(?:^|;\s*)total estimated time\s*[:=]\s*'
                      r'(?:(\d{1,2})d\s*)?(?:(\d{1,3})h\s*)?(?:(\d{1,3})m\s*)?(?:(\d{1,5})s)?\s*;?$', line, re.I)
        if m and any(m.groups()):
            seconds.add(sum(int(n or 0) * factor for n, factor in zip(m.groups(), (86400, 3600, 60, 1))))
    if wanted is not None and wanted != plate:
        raise ValueError
    if max(map(len, (weights, totals, seconds, kinds))) > 1:
        raise ValueError
    per_slot = next(iter(weights), ())
    total = next(iter(totals), (None,))[0]
    if total is not None and per_slot and abs(total - sum(per_slot)) > Decimal('0.01') * len(per_slot):
        raise ValueError
    grams = total if total is not None else sum(per_slot)
    if not 0 < grams <= 10000:
        raise ValueError
    materials = next(iter(kinds), ())
    if len(materials) == len(per_slot):
        materials = [s for s, g in zip(materials, per_slot) if g > 0]
    elif len(set(materials)) > 1:
        materials = ()
    material = ' + '.join(dict.fromkeys(materials))
    if len(material) > 50 or not all(re.fullmatch(r'[A-Za-z][A-Za-z0-9 +._-]{0,28}', s) for s in materials):
        material = ''
    result = {'estimatedG': float(grams), 'material': material}
    if usage is not None and material and per_slot and sum(per_slot) == grams:
        # A rounded discrepancy must not be assigned to an arbitrary reel.
        if all(len(values) == 1 for values in options.values()):
            parts = usage.split(per_slot, next(iter(kinds), ()),
                                {key: next(iter(values)) for key, values in options.items()})
            if parts:
                result['spoolParts'] = parts
    if seconds:
        duration = seconds.pop()
        if duration <= 0 or abs(duration - observed) > max(120, observed * .25):
            raise ValueError
        result['estimatedS'] = duration
    return result


def match_slice(folder: Path, job: dict, usage=None) -> dict:
    """Return estimates only for one unambiguous, fully observed successful job."""
    if not folder or not isinstance(job, dict) or job.get('state') != 'FINISH' or job.get('partial') is not False:
        return {}
    try:
        if not job.get('id') or not isinstance(job.get('name'), str) or len(job['name']) >= 150:
            return {}
        title, named_plate = _title(job['name'])
        if title in _GENERIC or not any(c.isalpha() for c in title):
            return {}
        wanted = named_plate
        if job.get('plate') not in ('', None):
            m = re.fullmatch(r'(?:(?:plate|plateau)[ _-]*)?(\d{1,3})(?:\s+-\s+.+)?', str(job['plate']).strip(), re.I)
            if not m or (wanted is not None and wanted != int(m[1])):
                return {}
            wanted = int(m[1])
        first = _timestamp(job['firstSeen'])
        elapsed = _timestamp(job['lastSeen']) - first
        observed = job.get('observedS')
        if wanted == 0 or elapsed <= 0 or not isinstance(observed, (int, float)) or not (observed > 0 and abs(elapsed - observed) <= 1):
            return {}
        folder = Path(folder)
        if not folder.is_absolute() or folder.drive.startswith('\\\\') or '..' in folder.parts:
            return {}
        for parent in (*reversed(folder.parents), folder):
            st = parent.lstat()
            if not stat.S_ISDIR(st.st_mode) or not _regular(st):
                return {}
        selected = None
        with os.scandir(folder) as entries:
            for i, item in enumerate(entries):
                if i >= 2048:
                    return {}
                if not _EXT.search(item.name):
                    continue
                stem, number = _title(item.name)
                if stem != title or (wanted is not None and number is not None and number != wanted):
                    continue
                st = item.stat(follow_symlinks=False)
                if not stat.S_ISREG(st.st_mode) or not _regular(st) or not 0 <= first - st.st_mtime <= _WINDOW:
                    continue
                if selected is not None or number == 0:
                    return {}
                selected = (Path(item.path), st, number)
        if selected is None:
            return {}
        path, before, number = selected
        with path.open('rb') as stream:
            now = os.fstat(stream.fileno())
            if now.st_size != before.st_size or now.st_mtime_ns != before.st_mtime_ns or now.st_nlink > 1:
                return {}
            if before.st_ino and not os.path.samestat(before, now):
                return {}
            archive = path.name.lower().endswith('.3mf')
            data, plate = _header(stream, now.st_size, archive, number if number is not None else (wanted if archive else None))
            after = os.fstat(stream.fileno())
            if now.st_size != after.st_size or now.st_mtime_ns != after.st_mtime_ns:
                return {}
        return _metadata(data, plate, wanted, observed, usage)
    except Exception:
        # Optional data must never interrupt the passive telemetry collector.
        return {}
