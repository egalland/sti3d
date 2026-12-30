"""Reconstitue les volumes déposés à partir des trajectoires des plateaux Bambu.

Les coordonnées du plateau sont en mm, Z vers le haut. Ce lecteur hors ligne
n'exécute aucune instruction. Les détails plus fins que la grille peuvent
disparaître. Les trajectoires sans extrusion et les structures auxiliaires
sont ignorées.
"""
import math
from pathlib import Path
import re
import time
import zipfile

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage.measure import marching_cubes


FEATURES = {
    'Inner wall', 'Outer wall', 'Overhang wall', 'Gap infill', 'Sparse infill',
    'Internal solid infill', 'Top surface', 'Bottom surface', 'Bridge',
    'Internal bridge', 'Floating vertical shell', 'Solid infill', 'External perimeter',
    'Perimeter', 'Infill', 'Top solid infill', 'Bridge infill',
}
FIELD = re.compile(r'([XYZIJE])([-+]?(?:\d+(?:\.\d*)?|\.\d+))')
HEX = re.compile(r'#[A-Fa-f0-9]{6}')
MOVE = re.compile(r'^(G0?[0123]|G9[012]|M8[23]|T\d+)\b')
MAX_GCODE = 128 * 1024**2
MAX_POINTS = 2_000_000
MAX_STROKES = 350_000
MAX_VOXELS = 18_000_000
MAX_TOTAL_VOXELS = 72_000_000
MAX_FACES = 8_000_000
MAX_SECONDS = 90


class _Budget:
    def __init__(self):
        self.deadline = time.monotonic() + MAX_SECONDS
        self.voxels = self.faces = self.points = self.strokes = 0

    def check(self):
        if time.monotonic() > self.deadline:
            raise TimeoutError('Temps de conversion dépassé')


def _lines(stream):
    # La limite vaut aussi pour les fichiers compressés et les lignes sans retour.
    size = 0
    while raw := stream.readline(65537):
        size += len(raw)
        if size > MAX_GCODE or len(raw) > 65536:
            raise ValueError('G-code trop volumineux')
        yield raw.decode('utf-8', 'replace').strip()


def _source(path, plate):
    path = Path(path)
    if path.suffix.lower() == '.gcode':
        if plate != 1 or path.stat().st_size > MAX_GCODE:
            raise ValueError('Plateau absent ou trop volumineux')
        with path.open('rb') as stream:
            yield from _lines(stream)
        return
    if path.stat().st_size > 90 * 1024**2:
        raise ValueError('Projet trop volumineux')
    with zipfile.ZipFile(path) as archive:
        member = f'Metadata/plate_{plate}.gcode'
        if (len(archive.filelist) > 4096 or archive.namelist().count(member) != 1
                or archive.getinfo(member).file_size > MAX_GCODE):
            raise ValueError('Plateau absent ou trop volumineux')
        with archive.open(member) as stream:
            yield from _lines(stream)


def _arc(x, y, nx, ny, fields, cw):
    # G17: centre relatif, sens de rotation explicite, flèche < 0,025 mm.
    cx, cy = x+fields.get('I', 0), y+fields.get('J', 0)
    radius = math.hypot(x-cx, y-cy)
    if radius < 0.02 or abs(radius-math.hypot(nx-cx, ny-cy)) > .2:
        return [(nx, ny)]
    first = math.atan2(y-cy, x-cx)
    last = math.atan2(ny-cy, nx-cx)
    span = -((first-last) % math.tau) if cw else (last-first) % math.tau
    if math.hypot(x-nx, y-ny) < 1e-5:
        span = -math.tau if cw else math.tau
    if abs(span)*radius > 1200:
        return [(nx, ny)]
    segments = min(2048, max(1, math.ceil(abs(span)*math.sqrt(radius/.2))))
    points = []
    for i in range(1, segments):
        a = first+span*i/segments
        points.append((cx+radius*math.cos(a), cy+radius*math.sin(a)))
    return points+[(nx, ny)]


def _paths(source, budget):
    colors = {}
    objects = {}
    boundaries = []
    tool, oid, width, e = 0, 0, .42, 0.
    x = y = None
    absolute, relative_e = True, True
    wipe = tower = skip = enabled = False
    layer = -1
    for lineno,line in enumerate(source):
        if lineno % 4096 == 0:
            budget.check()
            if lineno > 5_000_000:
                raise ValueError('Trop de lignes')
        if not line:
            continue
        if line.startswith(';'):
            if line.startswith('; FEATURE:') or line.startswith('; TYPE:'):
                enabled = line.split(':', 1)[1].strip() in FEATURES
            elif line.startswith('; LINE_WIDTH:'):
                width = float(line.split(':', 1)[1].replace(',', '.'))
                if not .08 <= width <= 1.6:
                    width = .42
            elif line.startswith('; Z_HEIGHT:'):
                top = float(line.split(':', 1)[1].replace(',', '.'))
                if (not 0 < top <= 512 or (boundaries and top <= boundaries[-1])
                        or len(boundaries) >= 3000):
                    raise ValueError('Hauteurs de couches incohérentes')
                boundaries.append(top)
                layer += 1
                enabled = False
            elif line.startswith('; OBJECT_ID:'):
                oid = int(line.split(':', 1)[1])
                if not 0 <= oid <= 2**63 - 1:
                    raise ValueError("Identifiant d'objet incorrect")
            elif line.startswith('; filament_colour ='):
                for idx, token in enumerate(line.split('=', 1)[1].split(';')[:64]):
                    match = HEX.search(token)
                    if match:
                        colors[idx] = match[0].upper()
            elif line == '; WIPE_START':
                wipe = True
            elif line == '; WIPE_END':
                wipe = False
            elif line == '; WIPE_TOWER_START':
                tower = True
            elif line == '; WIPE_TOWER_END':
                tower = False
            elif line == '; SKIPPABLE_START':
                skip = True
            elif line == '; SKIPPABLE_END':
                skip = False
            elif line.startswith('; stop printing object') or line.startswith('; CHANGE_LAYER'):
                enabled = False
            continue
        if line[0] not in 'GMT':
            continue
        match = MOVE.match(line)
        if not match:
            continue
        op = match[1]
        if op[0] == 'T':
            t = int(op[1:])
            if t < 64:
                tool = t
            continue
        if op in ('G90','G91'):
            absolute = op == 'G90'
            continue
        if op in ('M82','M83'):
            relative_e = op == 'M83'
            continue
        args = {k:float(v) for k,v in FIELD.findall(line.split(';', 1)[0])}
        if any(not math.isfinite(v) for v in args.values()):
            raise ValueError('Coordonnée incorrecte')
        if op == 'G92':
            x, y, e = args.get('X', x), args.get('Y', y), args.get('E', e)
            continue
        old_x, old_y = x,y
        if absolute:
            x, y = args.get('X', x), args.get('Y', y)
        else:
            x = x+args.get('X', 0) if x is not None else None
            y = y+args.get('Y', 0) if y is not None else None
        if 'E' not in args:
            continue
        delta = args['E'] if relative_e else args['E']-e
        e = e+delta if relative_e else args['E']
        if (layer < 0 or not enabled or wipe or skip or tower or delta <= 0
                or old_x is None or old_y is None or x is None or y is None):
            continue
        arc = op[-1] in '23' and ('I' in args or 'J' in args)
        if old_x == x and old_y == y and not arc:
            continue
        points = _arc(old_x, old_y, x, y, args, op[-1] == '2') if arc else [(x, y)]
        paths = objects.setdefault(oid, {}).setdefault(layer, [])
        budget.points += len(points)
        if budget.points > MAX_POINTS or len(objects)>128:
            raise ValueError('Trajectoires trop complexes')
        if paths and paths[-1][0] == tool and paths[-1][1] == width and paths[-1][2][-1] == (old_x, old_y):
            paths[-1][2].extend(points)
        else:
            budget.strokes += 1
            if budget.strokes > MAX_STROKES:
                raise ValueError('Trop de trajectoires')
            paths.append((tool, width, [(old_x, old_y), *points]))
    if not objects or not boundaries:
        raise ValueError('Aucun trajet de pièce exploitable')
    return colors, np.asarray([0.] + boundaries), objects


def _bounds(layers):
    xmin = ymin = float('inf')
    xmax = ymax = -float('inf')
    for paths in layers.values():
        for _, width, points in paths:
            # Éviter les millions d'itérateurs temporaires de zip(*points).
            xs = [p[0] for p in points]
            ys = [p[1] for p in points]
            r = width*.5
            xmin, ymin = min(xmin,min(xs)-r), min(ymin,min(ys)-r)
            xmax, ymax = max(xmax,max(xs)+r), max(ymax,max(ys)+r)
    return xmin,ymin,xmax,ymax


def _part(layers, heights, colors, budget):
    budget.check()
    x0,y0,x1,y1 = _bounds(layers)
    start, end = min(layers), max(layers)+1
    depth = end-start
    if min(x0,y0) < -2 or max(x1,y1) > 512:
        raise ValueError('Trajectoire hors plateau')
    # Privilégier la hauteur de couche d'origine. Si le volume est trop grand,
    # regrouper des couches voisines en conservant les limites Z en millimètres.
    for stride in (1, 2, 3, 4, 6, 8, 12, 16):
        nz = math.ceil(depth/stride)
        pitch = min(.4, max(.18, math.sqrt((x1-x0)*(y1-y0)*nz/(MAX_VOXELS*.90))))
        nx,ny = math.ceil((x1-x0)/pitch)+6, math.ceil((y1-y0)/pitch)+6
        volume = nx * ny * (nz+2)
        if volume <= MAX_VOXELS:
            break
    else:
        raise ValueError('Volume trop grand')
    budget.voxels += volume
    if budget.voxels > MAX_TOTAL_VOXELS:
        raise ValueError('Trop de volumes sur le plateau')
    ox,oy = x0-3*pitch, y0-3*pitch
    # Tracer plus finement pour limiter les discontinuités sur les diagonales.
    factor = 3
    scale = factor/pitch
    solid = np.zeros((nz+2,ny,nx), np.uint8)
    for index in range(start, end, stride):
        budget.check()
        image = Image.new('L',(nx*factor,ny*factor),0)
        draw = ImageDraw.Draw(image)
        for layer in range(index, min(end, index+stride)):
            for t,width,points in layers.get(layer, ()):
                w = max(1,round(width*scale))
                for offset in range(0,len(points)-1,4096):
                    p = [(round((x-ox)*scale-.5),round((y-oy)*scale-.5))
                         for x,y in points[offset:offset+4097]]
                    draw.line(p, fill=t+1, width=w)
        solid[1+(index-start)//stride] = np.asarray(image)[factor//2::factor,factor//2::factor]
    # Combler l'air inaccessible de l'extérieur. Fermer les fuites plus fines
    # qu'un cordon pour ne pas afficher le remplissage interne par transparence.
    labels,_ = ndi.label(ndi.maximum_filter(solid, size=(1,3,3))==0)
    cavities = (labels!=0) & (labels!=labels[0,0,0])
    del labels
    cavities = ndi.maximum_filter(cavities, size=(1,3,3)) & (solid == 0)
    counts = np.bincount(solid.ravel())
    if len(counts) <= 1:
        return []
    main = int(counts[1:].argmax())+1
    if np.any(cavities):
        for k in range(1,nz+1):
            if np.any(cavities[k]):
                c = np.bincount(solid[k].ravel())
                solid[k,cavities[k]] = int(c[1:].argmax())+1 if len(c)>1 else main
    del cavities
    levels = heights[[*range(start,end,stride),end]]
    result = []
    for tool in np.flatnonzero(counts[1:]):
        budget.check()
        if counts[tool+1] < 4:
            continue
        occupied = solid==tool+1
        box = ndi.find_objects(occupied.view(np.uint8), max_label=1)[0]
        lo = [a.start-1 for a in box]
        region = tuple(slice(a.start-1,a.stop+1) for a in box)
        field = ndi.gaussian_filter(occupied[region], (.46,.68,.68), output=np.float32,
                                    mode='constant',truncate=2.5)
        del occupied
        if field.max() < .48:
            continue
        # Le nombre d'arêtes traversées estime la taille du maillage avant
        # l'allocation des triangles. Réduire les cas denses à budget constant.
        original_shape = np.asarray(field.shape)
        for _ in range(4):
            mask = field >= .48
            crossings = sum(np.count_nonzero(np.diff(mask, axis=axis)) for axis in range(3))
            del mask
            if crossings <= 1_000_000:
                break
            field = ndi.zoom(field,tuple(.78 if n>8 else 1. for n in field.shape),order=1)
            budget.check()
        else:
            raise ValueError('Surface trop complexe')
        if field.max() < .48:
            continue
        verts, faces, _, _ = marching_cubes(field,level=.48,allow_degenerate=False)
        budget.faces += len(faces)
        if budget.faces > MAX_FACES:
            raise ValueError('Trop de triangles')
        verts *= (original_shape-1)/(np.asarray(field.shape)-1)
        del field
        verts += np.asarray(lo,np.float32)
        verts = np.ascontiguousarray(verts[:,::-1])
        verts[:,0] = ox+(verts[:,0]+.5)*pitch
        verts[:,1] = oy+(verts[:,1]+.5)*pitch
        verts[:,2] = np.interp(verts[:,2]-.5, np.arange(len(levels)),levels)
        result.append((verts, np.ascontiguousarray(faces, dtype=np.int32), colors.get(int(tool))))
    return result


def load_objects(path, plate=1):
    """Un groupe par OBJECT_ID du trancheur, ses couleurs et ses coordonnées XYZ."""
    plate = int(plate)
    if not 1 <= plate <= 999:
        raise ValueError('Numéro de plateau incorrect')
    budget = _Budget()
    colors, heights, objects = _paths(_source(path, plate), budget)
    result = []
    for oid, layers in objects.items():
        parts = _part(layers, heights, colors, budget)
        if parts:
            result.append((str(oid), 0, parts))
    budget.check()
    return result
