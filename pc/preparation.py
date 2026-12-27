"""Préparation locale sur une copie. Pas de connexion ni de commande à une imprimante."""
import hashlib
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tempfile
import time
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

STUDIO = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Bambu Studio'
MACHINE = 'Bambu Lab X2D 0.4 nozzle'
MAX = 90 * 1024 * 1024
MB = 1024 * 1024
DEST = Path.home() / 'Documents' / 'Strate 3D'
BLOCK = 'Tranchage suspendu'
class Review(ValueError):
    """Détail court et publiable dans la fiche."""

def require(ok, msg='Projet 3MF à vérifier dans Bambu Studio.'):
    if not ok:
        raise Review(msg)

def text(value):
    return ' '.join(re.findall('[a-z0-9]+',unicodedata.normalize('NFKD',str(value)).encode('ascii','ignore').decode().lower()))

def plate_for(plan):
    m = re.match(r'^\s*P(?:lateau|late)?\s*0*(\d{1,2})(?!\d)',plan['part'],re.I)
    return int(m[1]) if m else None

def plain_xml(data):
    require(b'\x00' not in data and not re.search(br'<!DOCTYPE|<!ENTITY',data,re.I))
    return ET.fromstring(data)

def title_of(file):
    # Read only the header, never extract the archive to Downloads.
    with zipfile.ZipFile(file) as z, z.open('3D/3dmodel.model') as stream:
        head=stream.read(160*1024).split(b'<resources',1)[0]
        if b'<!' in head or b'\x00' in head:
            return ''
        title=re.search(br'<metadata\s+name=["\']Title["\']\s*>[^<]{1,400}</metadata>',head)
        return text(plain_xml(title[0]).text) if title else ''

def local_source(plan, roots=None):
    roots = roots if roots is not None else (DEST/'Sources',Path.home()/'Downloads')
    filename=str(plan.get('file') or '')
    title=text(plan['name'])
    words={w for w in title.split() if len(w)>3}
    if filename:
        require(re.fullmatch(r'[^:<>"/\\|?*\x00-\x1f]{1,140}\.3mf',filename,re.I) and not filename.lower().endswith('.gcode.3mf'),
                'La fiche requiert un projet 3MF modifiable. Joins le projet source pour le retrancher.')
    matches=[]
    for root in roots:
        if not root.is_dir() or root.is_symlink() or getattr(root,'is_junction',lambda:False)():
            continue
        for f in root.iterdir():
            if f.suffix.lower()!='.3mf' or f.name.lower().endswith('.gcode.3mf') or f.is_symlink():
                continue
            if filename and f.name.casefold()!=filename.casefold():
                continue
            if not filename and text(f.stem)!=title and not (words & set(text(f.stem).split())):
                continue
            try:
                if not f.is_file() or not 0<f.stat().st_size<=MAX:
                    continue
                if filename or text(f.stem)==title or len(title)>=6 and title_of(f)==title:
                    matches.append(f)
            except (OSError,ValueError,KeyError,zipfile.BadZipFile,RuntimeError,ET.ParseError):
                continue
    require(matches,'3MF introuvable sur le PC. Joins le projet 3MF à la préparation ou place-le dans Documents / Strate 3D / Sources.')
    if len(matches)>1:
        ambiguous='Plusieurs projets différents correspondent. Joins le bon 3MF à la préparation.'
        # Two browsers can save identical downloads under different filenames.
        # Bound the amount of data read before comparing their contents.
        size=matches[0].stat().st_size
        require(size*len(matches)<=320*MB and all(f.stat().st_size==size for f in matches),ambiguous)
        def digest(f):
            with f.open('rb') as stream:
                return hashlib.file_digest(stream,'sha256').digest()
        expected=digest(matches[0])
        require(all(digest(f)==expected for f in matches[1:]),ambiguous)
    return matches[0]

def profile(kind, name, stack=()):
    # All profile names come from this program or the installed vendor presets.
    require(name not in stack and len(stack)<14 and Path(name).name==name)
    root=STUDIO/'resources'/'profiles'/'BBL'/kind
    path=root/(name+'.json')
    if not path.is_file():
        path=next(root.rglob(name+'.json'),None)
    require(path is not None,'Profil X2D absent de Bambu Studio.')
    raw=json.loads(path.read_text('utf-8-sig'))
    result=profile(kind,raw['inherits'],stack+(name,)) if raw.get('inherits') else {}
    for part in raw.get('include',[]):
        result.update(profile(kind,part,stack+(name,)))
    result.update(raw)
    for k in ('inherits','include','instantiation','from','description','version'):
        result.pop(k,None)
    return result

def profiles(cfg, material, color, external):
    height=str(cfg.get('layer_height','0.2'))
    heights={'0.08':'0.08mm High Quality','0.12':'0.12mm High Quality','0.16':'0.16mm High Quality',
             '0.20':'0.20mm Standard','0.2':'0.20mm Standard','0.24':'0.24mm Standard'}
    quality=heights.get(height,'0.20mm Standard')+' @BBL X2D'
    machine=profile('machine',MACHINE)
    proc=profile('process',quality)
    fname='Generic '+material+' @BBL X2D 0.4 nozzle'
    filament=profile('filament',fname)
    machine.update(printer_settings_id=MACHINE)
    proc.update(print_settings_id=quality)
    filament.update(filament_settings_id=[fname],filament_colour=[color],default_filament_colour=[color])
    for key,pattern in {
            'sparse_infill_density':r'(?:100|[0-9]{1,2})(?:\.\d{1,2})?%',
            'sparse_infill_pattern':'gyroid|grid|cubic|crosshatch|rectilinear|honeycomb|adaptivecubic|lines',
            'wall_loops':'[1-9]|1[0-2]','top_shell_layers':'[0-9]|1[0-9]','bottom_shell_layers':'[0-9]|1[0-9]',
            'enable_support':'[01]','support_type':r'(?:normal|tree)\((?:auto|manual)\)',
            'support_on_build_plate_only':'[01]','support_threshold_angle':'[0-9]|[1-8][0-9]|90',
            'brim_type':'auto_brim|no_brim|outer_only|inner_only|outer_and_inner',
            'brim_width':r'\d{1,2}(?:\.\d{1,2})?', 'wall_generator':'classic|arachne',
            'ironing_type':'no ironing|top|topmost|solid','seam_position':'aligned|back|random|nearest',
            'spiral_mode':'[01]'}.items():
        if isinstance(cfg.get(key),str) and re.fullmatch(pattern,cfg[key]):
            proc[key]=cfg[key]
    proc['enable_prime_tower']='0'
    require(all(machine.get(k) for k in ('machine_start_gcode','machine_end_gcode','machine_pause_gcode')))
    merged={k:v for d in (machine,proc,filament) for k,v in d.items()
            if k not in ('type','name','setting_id','compatible_printers','compatible_printers_condition','compatible_prints')}
    merged.update(curr_bed_type='Textured PEI Plate',filament_map_mode='Manual',
                  filament_map=['2' if external else '1'],filament_map_2=['1'],filament_settings_id=[fname],
                  filament_colour=[color],filament_type=[material],printer_settings_id=MACHINE,print_settings_id=quality)
    # Bambu's project format expands the system presets into per-nozzle and
    # per-filament arrays, even when a plate uses a single colour.
    for k in ('filament_long_retractions_when_ec','adaptive_layer_height','filament_emission_safe',
              'layer_time_smoothing_threshold','wall_infill_order','extruder_height_gap','filament_ingredients_safe',
              'deretract_speed_extruder_change','extruder_clearance_radius','filament_contact_safe',
              'filament_retraction_distances_when_ec','layer_time_smoothing','only_one_wall_top'):
        merged.pop(k,None)
    for k in list(merged):
        if k.startswith('filament_dev_'):
            merged[k]=merged[k][:1]
    merged.update(name='project_settings',version='02.09.02.65',filament_ids=[merged.pop('filament_id')],
        filament_self_index=['1']*6,extruder_nozzle_slot=['0','1'],different_settings_to_system=['']*3,
        inherits_group=['']*3,filament_idle_travel_cooling_enabled=['1'],filament_flush_temp_fast=['0']*6,
        ams_nozzle_idx=['0'],bed_heat_soak_area=[],close_optional_fan_first_x_layers=['1'],
        enable_filament_dynamic_map='0',enable_overhang_bridge_fan=['1'],enable_pressure_advance=['0'],
        extruder_ams_count=[],extruder_nozzle_count=['1','1'],extruder_nozzle_diameter=['0.4','0.4'],
        extruder_nozzle_stats=['Standard#1']*2,extruder_nozzle_stats_new=['Standard#1']*2,
        extruder_nozzle_volume_type=['Standard']*2,filament_colour_type=['0'],filament_diameter_map=['0.4'],
        filament_is_mixed=['0'],filament_mixed_components=[''],filament_mixed_gradient=['0'],
        filament_mixed_gradient_curve=[''],filament_mixed_gradient_per_part=['0'],
        filament_mixed_gradient_range=[''],filament_mixed_sublayer_ratios=[''],
        filament_nozzle_map=['1'],filament_retract_length_toolchange=['nil'],
        filament_retract_restart_extra_toolchange=['nil'],filament_volume_map=['0'],
        first_layer_print_sequence=['0'],first_x_layer_optional_fan_speed=['40'],first_x_layer_part_fan_speed=['0'],
        flush_multiplier=['1','1'],flush_multiplier_fast=['1.2','1.2'],flush_volumes_matrix=['0','0'],
        flush_volumes_vector=['140','140'],ironing_fan_speed=['-1'],min_temperature_when_ec=['-1'],
        nozzle_volume_type=['Standard','Standard'],optional_cooling_fan_speed=['70'],optional_fan_full_speed_layer=['0'],
        other_layers_print_sequence=['0'],overhang_threshold_participating_cooling=['95%'],post_process=[],
        pressure_advance=['0.02'],print_compatible_printers=[MACHINE],start_end_points=['30x-3','54x245'],
        thumbnail_size=['50x50'],wipe_tower_x=['15'],wipe_tower_y=['220'])
    return merged

def meta(el,key):
    node=el.find('metadata[@key="'+key+'"]')
    return node.get('value','') if node is not None else ''

def safe_project(z,plan):
    entries=z.infolist()
    require(len(entries)<=600 and sum(f.file_size for f in entries)<=320*MB,'Archive 3MF trop volumineuse.')
    require(len({i.filename.casefold() for i in entries})==len(entries))
    for f in entries:
        name=f.filename
        require(not f.flag_bits&1 and not re.search(r'[:\\\x00-\x1f]',name) and not name.startswith('/')
                and '..' not in PurePosixPath(name).parts and f.file_size<=200*MB)
        require(not name.lower().endswith(('.gcode','.gco','custom_gcode_per_layer.xml','layer_heights_profile.txt','layer_config_ranges.xml')),
                'Projet avec tranchage, pauses ou couches personnalisées. Conserve les instructions d’origine et ouvre le 3MF dans Studio.')
    for f in ('Metadata/project_settings.config','Metadata/model_settings.config','3D/3dmodel.model'):
        require(f in z.namelist(),'Ce 3MF ne contient pas les réglages et plateaux Bambu. Enregistre le projet dans Bambu Studio.')
    require(z.getinfo('Metadata/project_settings.config').file_size<=3*MB and z.getinfo('Metadata/model_settings.config').file_size<=6*MB)
    cfg=json.loads(z.read('Metadata/project_settings.config'))
    require(isinstance(cfg,dict) and not any(cfg.get(k) for k in ['post_process','print_host','printhost_apikey','printhost_password']),
            'Le projet contient des commandes externes ou une destination réseau. Vérification manuelle indispensable.')
    doc=plain_xml(z.read('Metadata/model_settings.config'))
    plates=doc.findall('plate')
    which=plate_for(plan)
    if which is None:
        named=[i for i,p in enumerate(plates,1) if text(meta(p,'plater_name'))==text(plan['part'])]
        which=1 if len(plates)==1 else named[0] if len(named)==1 else None
    require(which and 1<=which<=len(plates)<=60,'Le plateau est ambigu ou absent. Indique son numéro dans la fiche, par exemple « P2 ».')
    require(meta(plates[which-1],'plater_id') in ('',str(which)))
    require(plates[which-1].find('model_instance') is not None,'Plateau vide.')
    require(len(cfg.get('filament_type',[]))==1 and len(cfg.get('filament_settings_id',[]))<=1 and all(e.get('value') in ('0','1') for e in doc.iter('metadata') if e.get('key')=='extruder'),
            'Projet multicolore. Les correspondances de buses et les changements doivent être conservés dans le fichier original.')
    require(all(e.tag in ('config','object','mesh_stat','part','metadata','plate','model_instance','assemble','assemble_item') for e in doc.iter()),
            'Le modèle contient des réglages par pièce à contrôler dans Studio.')
    for e in doc.iter('metadata'):
        key=e.get('key')
        require(key is None or re.fullmatch('name|extruder|matrix|source_(?:file|object_id|volume_id|offset_[xyz])|plater_id|plater_name|locked|filament_maps|filament_map_mode|filament_volume_maps|thumbnail_file|thumbnail_no_light_file|top_file|pick_file|object_id|instance_id|identify_id|plate_name|bottom_file|printer_model_id|nozzle_diameters|nozzle_volume_types|bed_type|print_sequence|timelapse_type|is_support|support_filament|support_interface_filament',key),
                'Paramètres particuliers sur une pièce. Aucun tranchage simplifié sans vérification.')
        if key and (key.endswith('_file') or key=='source_file'):
            e.set('value','')
    return cfg,doc,which

def build(source,folder,plan,material,color,external):
    with zipfile.ZipFile(source) as z:
        cfg,doc,plate=safe_project(z,plan)
        settings=profiles(cfg,material,color,external)
        for elem in doc.iter('metadata'):
            k=elem.get('key')
            if k=='filament_maps':
                elem.set('value',settings['filament_map'][0])
            if k=='filament_map_mode':
                elem.set('value','Manual')
        job=folder/'projet.3mf'
        with zipfile.ZipFile(job,'w',zipfile.ZIP_DEFLATED) as out:
            for n in z.namelist():
                if n not in ('[Content_Types].xml','_rels/.rels','3D/3dmodel.model','3D/_rels/3dmodel.model.rels') and not re.fullmatch(r'3D/Objects/[\w. -]+\.model',n):
                    continue
                data=z.read(n)
                require(not re.search(br'<!DOCTYPE|<!ENTITY|\x00',data,re.I))
                if n.endswith('.rels'):
                    rels=plain_xml(data)
                    for rel in list(rels):
                        link=rel.get('Target','')
                        require(not rel.get('TargetMode') and '..' not in link)
                        if link.startswith(('/Auxiliaries/','/Metadata/')):
                            rels.remove(rel)
                        else:
                            require(re.fullmatch(r'/?3D/[\w./ -]+\.model',link))
                    ET.register_namespace('','http://schemas.openxmlformats.org/package/2006/relationships')
                    data=ET.tostring(rels,encoding='utf-8',xml_declaration=True)
                if n.endswith('.model'):
                    require(not re.search(br'(?:paint_color|mmu_segmentation|custom_gcode)\s*=',data,re.I),'Modèle peint ou personnalisé, à préserver dans le projet original.')
                    for path in re.findall(br'[\s:]path\s*=\s*["\x27]([^"\x27]*)',data):
                        require(re.fullmatch(br'/?3D/Objects/[\w .-]+\.model',path) and b'..' not in path)
                out.writestr(n,data)
            out.writestr('Metadata/model_settings.config',ET.tostring(doc,encoding='utf-8',xml_declaration=True))
            out.writestr('Metadata/project_settings.config',json.dumps(settings,ensure_ascii=False))
    count=len(doc.findall('plate')[plate-1].findall('model_instance'))
    return job,cfg,plate,settings,count

def execute(folder,project,plate,pulse=lambda:None):
    exe=STUDIO/'bambu-studio.exe'
    require(exe.is_file(),'Bambu Studio est absent du dossier des programmes du PC.')
    env={k:v for k,v in os.environ.items() if k.upper() in {'SYSTEMROOT','WINDIR','SYSTEMDRIVE','COMSPEC','PROGRAMFILES','PROGRAMFILES(X86)','COMMONPROGRAMFILES','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'}}
    env['PATH']=str(exe.parent)+';'+str(Path(env['SYSTEMROOT'])/'System32')
    for key in ('APPDATA','LOCALAPPDATA','TEMP','TMP','USERPROFILE'):
        (folder/key).mkdir(exist_ok=True)
        env[key]=str(folder/key)
    cmd=[str(exe),'--debug','2','--arrange','0','--slice',str(plate),'--outputdir','.',
         '--export-3mf','controle.3mf',str(project)]
    start=time.monotonic()
    with (folder/'bambu.log').open('wb') as log, subprocess.Popen(cmd,cwd=folder,env=env,
            stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW) as p:
        try:
            while p.poll() is None:
                try:
                    p.wait(timeout=12)
                except subprocess.TimeoutExpired:
                    require(time.monotonic()-start<180,'Bambu Studio a dépassé le délai de tranchage.')
                    pulse()
        finally:
            if p.poll() is None:
                p.kill()
                p.wait()
    require(not p.returncode and (folder/'result.json').is_file(),'Bambu Studio a refusé le tranchage. Vérifie le placement et les paramètres du projet.')
    return json.loads((folder/'result.json').read_text('utf-8-sig'))

def hexcolor(v):
    return v.upper() if isinstance(v,str) and re.fullmatch(r'#[\da-fA-F]{6}',v) else ''

def family(s):
    m=re.search(r'\b(PLA|PETG)\b',str(s).upper())
    return m[1] if m else ''

def proposal(plan,cfg,stock):
    material=family(cfg['filament_type'][0])
    require(material,'Matière sans profil de simulation PLA ou PETG. Le projet original reste intact.')
    original=' '.join(cfg.get('filament_settings_id',[]))
    technical=r'\b(?:CF|GF|PPA|TPU|ABS|ASA|PVA|HIPS|PA6|PA12|PC|PET)\b'
    require(not re.search(technical,' '.join([original,cfg['filament_type'][0],plan.get('filament') or '']),re.I),
            'Matière technique à contrôler avec son profil dédié.')
    wood=bool(re.search('wood|bois',original,re.I))
    hint=family(plan.get('filament'))
    require(not hint or material==hint,'La matière de la fiche diffère de celle du modèle. Enregistre le profil adapté avant tranchage.')
    color=hexcolor((cfg.get('filament_colour') or [''])[0]) or '#808080'
    slot=plan.get('slot','')
    target=hexcolor(plan.get('color')) if plan.get('spool') else color
    candidates=[]
    for s in stock:
        pos=s.get('slot','')
        if not re.fullmatch(r'[AB][1-4]|Ext',pos) or slot and pos!=slot:
            continue
        if plan.get('spool') and not s.get('selected'):
            continue
        if family(s.get('material'))!=material or s.get('remaining') is not None and s['remaining']<(plan.get('grams') or 1):
            continue
        if re.search(technical+r'|\b(?:WOOD|BOIS)\b',s.get('material',''),re.I):
            continue
        shade=text(s.get('shade',''))
        score=10 if target and target==s.get('hex') else 0
        if wood and re.search(r'brun|bois|beige|chene|sable|marron|desert',shade):
            score+=20
        if s.get('remaining') is not None:
            score+=1
        candidates.append((score,s))
    choice=max(candidates,key=lambda row:row[0])[1] if candidates else {}
    pos=choice.get('slot',slot if slot in ('Ext','A1','A2','A3','A4','B1','B2','B3','B4') else '')
    color=hexcolor(choice.get('hex')) or color
    comment='Simulation en '+material+' générique'
    if wood:
        comment+=' à la place du PLA bois du modèle'
    elif re.search('silk|matte|high speed|\\bhf\\b',original,re.I):
        comment+=' avec un profil différent de celui du modèle'
    if choice:
        comment+=' · '+('entrée demandée ' if slot else 'suggestion ')+pos+' '+str(choice.get('shade') or color)[:60]
    else:
        comment+=' · bobine à vérifier avant impression'
    return material,color,pos=='Ext',choice,comment+'.'

def inspect_result(folder,stats,plate,settings,count):
    warning='Tranchage incomplet ou avertissement de Bambu Studio. Vérification manuelle indispensable.'
    results=stats.get('sliced_plates') or []
    require(stats.get('return_code')==0 and len(results)==1 and results[0].get('id')==plate,warning)
    result=results[0]
    require(not result.get('warning_message'),warning)
    with zipfile.ZipFile(folder/'controle.3mf') as check:
        config=json.loads(check.read('Metadata/project_settings.config'))
        require(config.get('printer_settings_id')==MACHINE and config.get('filament_map')==settings['filament_map']
                and config.get('filament_settings_id')==settings['filament_settings_id'] and not config.get('post_process'),warning)
        root=plain_xml(check.read('Metadata/slice_info.config'))
        selected=[p for p in root.findall('plate') if meta(p,'index')==str(plate)]
        require(len(selected)==1 and not root.findall('.//warning'),warning)
        p=selected[0]
        require(meta(p,'outside')=='false' and meta(p,'pause_count')=='0' and
                len(p.findall('object'))==count and all(x.get('skipped')=='false' for x in p.findall('object')),warning)
        grams=float(meta(p,'weight'))
        seconds=float(meta(p,'prediction'))
        require(math.isfinite(grams) and math.isfinite(seconds) and grams>0 and seconds>0,warning)
        return grams,seconds,meta(p,'support_used')=='true'

def work(job,fetch,pulse,destination=DEST,roots=None,retain=None):
    data=job['payload']
    plan=data['plan']
    require(job.get('kind')=='prepare' and plan.get('stage') in ('todo','ready'),'Cette étape est indisponible pour le plateau.')
    with tempfile.TemporaryDirectory(prefix='strate-slice-',ignore_cleanup_errors=True) as tmp:
        folder=Path(tmp)
        spec=data.get('source')
        origin='3MF joint'
        if spec:
            raw=fetch(job)
            require(0<len(raw)<=MAX and hashlib.sha256(raw).hexdigest()==spec['hash'],'Le 3MF reçu ne correspond pas à la demande.')
        else:
            local=local_source(plan,roots)
            origin='3MF local · '+('nom exact' if plan.get('file') else 'titre correspondant, profil à vérifier')
            with local.open('rb') as f:
                raw=f.read(MAX+1)
            require(0<len(raw)<=MAX)
        source=folder/'source.3mf'
        source.write_bytes(raw)
        del raw
        with zipfile.ZipFile(source) as z:
            cfg,_,plate=safe_project(z,plan)
        material,color,external,choice,comment=proposal(plan,cfg,data.get('stock',[]))
        project,_,plate,settings,count=build(source,folder,plan,material,color,external)
        stats=execute(folder,project,plate,pulse)
        grams,seconds,supports=inspect_result(folder,stats,plate,settings,count)
        key=hashlib.sha256(job['id'].encode()).hexdigest()[:10]
        name='X2D-P'+str(plate)+'-'+key+'.3mf'
        out=destination/'Preparations'
        out.mkdir(parents=True,exist_ok=True)
        require(not out.is_symlink() and not getattr(out,'is_junction',lambda:False)())
        with (out/name).open('xb') as f:
            f.write(project.read_bytes())
        cached=''
        if retain:
            try:
                retain(folder/'controle.3mf',plate,job['id'])
            except Exception:
                cached='\nCopie tranchée indisponible. Ouvre le projet modifiable dans Bambu Studio.'
        minutes=round(seconds/60)
        detail=(f'Tranchage vérifié · P{plate} · {count} objet(s) · {grams:.2f} g · {minutes//60} h {minutes%60:02d}\n'
                f'{origin}. X2D 0,4 mm · PEI texturé · couche {settings["layer_height"]} mm · remplissage {settings["sparse_infill_density"]} · supports {"oui" if supports else "non"}.\n'
                f'{comment}\nProjet modifiable sur le PC · Documents / Strate 3D / Preparations / {name}\n'
                'Aucun envoi. Vérifie le profil, la plaque et la bobine avant impression.')
        if choice and choice.get('remaining') is not None and choice['remaining']<grams:
            detail+='\nStock insuffisant après tranchage. Prévoir une autre bobine.'
        return detail+cached

def prepare(job,fetch,pulse,retain=None):
    try:
        return True,work(job,fetch,pulse,retain=retain)
    except Review as e:
        return False,BLOCK+' · '+str(e)
    except Exception:
        return False,BLOCK+' · Le 3MF, le profil X2D ou le tranchage n’a pas pu être vérifié. Le fichier d’origine est inchangé.'
