"""Strate 3D · lecteur passif de télémétrie locale X2D, Python 3.10+."""

import getpass
import ipaddress
import json
import os
import re
import secrets
import socket
import ssl
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = 'strate.live.v1'
ACTIVE = {'RUNNING', 'PAUSE', 'PREPARE', 'SLICING', 'INIT'}
DONE = {'FINISH', 'FAILED', 'CANCELLED'}
NETWORKS = [ipaddress.ip_network(n) for n in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')]
MAX_FRAME = 2 * 1024 * 1024


def mqtt_string(value):
    encoded = value.encode('utf-8')
    return len(encoded).to_bytes(2, 'big') + encoded


def packet(kind, content):
    length = len(content)
    out = bytearray([kind])
    while True:
        length, digit = divmod(length, 128)
        out.append(digit + (128 if length else 0))
        if length == 0:
            return bytes(out) + content


def read_exact(sock, count):
    buf = bytearray()
    while len(buf) < count:
        block = sock.recv(count - len(buf))
        if not block:
            raise ConnectionError('Flux fermé.')
        buf.extend(block)
    return bytes(buf)


def frame(sock, header):
    size = 0
    for shift in range(0, 28, 7):
        byte = read_exact(sock, 1)[0]
        size |= (byte & 127) << shift
        if size > MAX_FRAME:
            raise ConnectionError('Paquet trop long.')
        if byte < 128:
            return header[0], read_exact(sock, size)
    raise ConnectionError('Paquet incorrect.')


def subscribe(sock, serial, code):
    # MQTT 3.1.1. Session propre, QoS 0 et un seul sujet de télémétrie.
    hello = mqtt_string('MQTT') + bytes([4, 194, 0, 45])
    client = mqtt_string('strate-' + secrets.token_hex(7))
    sock.sendall(packet(0x10, hello + client + mqtt_string('bblp') + mqtt_string(code)))
    kind, response = frame(sock, read_exact(sock, 1))
    if kind != 0x20 or response != b'\x00\x00':
        raise PermissionError("Accès MQTT refusé. Vérifiez le code d’accès LAN.")
    topic = mqtt_string(f'device/{serial}/report')
    sock.sendall(packet(0x82, b'\x00\x01' + topic + b'\x00'))
    return topic


def reports(sock, topic, keep_running=lambda: True):
    last_ping = last_frame = time.monotonic()
    while keep_running():
        now = time.monotonic()
        if now - last_frame > 50:
            raise TimeoutError('Flux interrompu.')
        if now - last_ping >= 20:
            sock.sendall(b'\xc0\x00')
            last_ping = now
        try:
            header = read_exact(sock, 1)
        except socket.timeout:
            continue
        kind, data = frame(sock, header)
        last_frame = time.monotonic()
        if kind == 0x90 and data != b'\x00\x01\x00':
            raise PermissionError("Abonnement refusé par l’imprimante.")
        # Ignore retained, duplicate and unexpected topics. No command publications.
        if kind != 0x30 or not data.startswith(topic):
            continue
        try:
            message = json.loads(data[len(topic):])
        except (ValueError, RecursionError):
            continue
        report = message.get('print') if isinstance(message, dict) else None
        if isinstance(report, dict) and report.get('command') == 'push_status':
            yield report


def bounded(value, high=100):
    try:
        n = int(value)
        return n if 0 <= n <= high else None
    except (ValueError, TypeError, OverflowError):
        return None


def as_list(item):
    return [t for t in (item if isinstance(item, list) else [item]) if isinstance(t, dict)]


def tray(slot, raw):
    color = str(raw.get('tray_color', '')).lstrip('#')
    material = str(raw.get('tray_type') or raw.get('tray_sub_brands') or '')[:50]
    known = material and color != '00000000' and re.fullmatch(r'[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?', color)
    return {'slot': slot, 'material': material, 'color': '#' + color[:6] if known else None,
            'remainingPct': bounded(raw.get('remain')) if material and not slot.startswith('Externe') else None}


def trays(report):
    result = []
    ams = report.get('ams')
    for n, unit in enumerate(as_list(ams.get('ams') if isinstance(ams, dict) else None)):
        unit_id = bounded(unit.get('id', n), 255)
        if unit_id is None:
            continue
        for i, t in enumerate(as_list(unit.get('tray'))):
            slot_id = bounded(t.get('id', i), 255)
            if slot_id is not None:
                result.append(tray(f'AMS {unit_id + 1} · {slot_id + 1}', t))
    direct = as_list(report.get('vir_slot')) or as_list(report.get('vt_tray'))
    for i, t in enumerate(direct):
        result.append(tray('Externe' if len(direct) == 1 else f'Externe {i + 1}', t))
    return result[:64]


def code_hex(value):
    value = str(value).strip().upper()
    try:
        # Bambu emits decimal integers and sometimes hex strings.
        number = int(value, 16 if re.search('[A-FX]', value) else 10)
        return f'{number & 0xFFFFFFFF:08X}' if number else ''
    except ValueError:
        return ''


def safe_title(report):
    raw = report.get('subtask_name') or report.get('gcode_file') or ''
    title = re.split(r'[\\/]', str(raw).split('?', 1)[0])[-1]
    return ''.join(c for c in title if c.isprintable())[:150].strip()


def local_status(raw, at):
    state = str(raw.get('gcode_state', 'UNKNOWN')).upper()
    if not re.fullmatch('[A-Z_]{1,32}', state):
        state = 'UNKNOWN'
    error = code_hex(raw.get('print_error')) or code_hex(raw.get('mc_print_error_code'))
    if state == 'CANCELED' or (state == 'FAILED' and error == '0300400C'):
        state = 'CANCELLED'
    if state == 'PAUSED':
        state = 'PAUSE'
    alarms = [error] if error else []
    for item in as_list(raw.get('hms'))[:12]:
        attr = code_hex(item.get('attr'))
        code = code_hex(item.get('code'))
        if attr and code:
            alarms.append(f'HMS {attr}-{code}')
    return {
        'schema': SCHEMA, 'at': at, 'state': state,
        'name': '' if state == 'IDLE' else safe_title(raw),
        'percent': bounded(raw.get('mc_percent')) if state != 'IDLE' else None,
        'remainingMin': bounded(raw.get('mc_remaining_time'), 525600) if state in ACTIVE else None,
        'error': ' · '.join(alarms) or None, 'trays': trays(raw),
    }


def seconds(iso):
    return datetime.fromisoformat(iso).timestamp()


def journal(current, history, previous_state):
    """Only log work seen in progress. Never infer a successful print from a file."""
    at, name, state = current['at'], current['name'], current['state']
    running = history and history[0]['state'] in ACTIVE
    if running:
        job = history[0]
        gap = seconds(at) - seconds(job['lastSeen'])
        other = name and job['name'] and name != job['name'] and state in ACTIVE
        if other or state == 'IDLE' or gap > 300 or gap < 0:
            job.update(state='UNKNOWN', partial=True)
            running = False
        elif state in ACTIVE | DONE:
            job.update(state=state, name=name or job['name'], lastSeen=at,
                       observedMin=round((seconds(at) - seconds(job['firstSeen'])) / 60, 2),
                       partial=job['partial'] or gap > 60)
    if state in ACTIVE and not running:
        history.insert(0, {'id': secrets.token_hex(16), 'name': name, 'firstSeen': at,
                           'lastSeen': at, 'state': state, 'observedMin': 0,
                           'partial': previous_state not in DONE | {'IDLE'} or current['percent'] not in (0, None)})
        del history[500:]
    current['jobs'] = history


def save(path, data):
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as tmp:
        json.dump(data, tmp, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    try:
        for attempt in range(6):
            try:
                os.replace(tmp.name, path)
                return
            except PermissionError:
                if attempt == 5:
                    raise
                time.sleep(0.1)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def history_from(path):
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        if data['schema'] != SCHEMA or not isinstance(data['jobs'], list):
            raise ValueError
        for job in data['jobs']:
            seconds(job['firstSeen'])
            seconds(job['lastSeen'])
            if not isinstance(job['state'], str) or not isinstance(job['name'], str):
                raise ValueError
        return data['jobs'][:500]
    except (ValueError, KeyError, TypeError, RecursionError):
        raise SystemExit('Relevé existant illisible. Conservez-le ailleurs avant de relancer.') from None


def main():
    if not sys.stdin.isatty():
        raise SystemExit('Lancez cet agent dans un terminal interactif.')
    print('STRATE 3D  /  X2D    Lecture locale uniquement. Ctrl+C pour arrêter.')
    home = Path(os.environ.get('LOCALAPPDATA') or Path.home()) / 'Strate3D'
    home.mkdir(exist_ok=True, mode=0o700)
    path = home / 'strate-live.json'
    print('Relevé privé :', path)
    history = history_from(path)
    cert = Path(os.environ.get('ProgramFiles', r'C:\Program Files')) / 'Bambu Studio/resources/cert/printer.cer'
    if not cert.is_file():
        cert = Path(input('Chemin du fichier printer.cer de Bambu Studio : ').strip(' "'))
    if not cert.is_file():
        raise SystemExit('Certificat introuvable. Vérifiez votre installation de Bambu Studio.')
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_verify_locations(cafile=str(cert))
    ip = ipaddress.IPv4Address(input('IPv4 locale de la X2D : ').strip())
    if not any(ip in network for network in NETWORKS):
        raise SystemExit('Utilisez une adresse IPv4 de votre réseau local privé.')
    serial = input('Numéro de série : ').strip().upper()
    if not re.fullmatch('[A-Z0-9]{8,32}', serial):
        raise SystemExit('Numéro de série invalide.')
    code = getpass.getpass('Code LAN affiché sur la X2D (saisie masquée) : ').strip()
    if not re.fullmatch('[a-zA-Z0-9]{6,16}', code):
        raise SystemExit('Vérifiez le code LAN sur la machine.')
    delay = 3
    while True:
        try:
            with socket.create_connection((str(ip), 8883), timeout=12) as tcp:
                # The printer certificate identifies the serial number, not the LAN IP.
                with context.wrap_socket(tcp, server_hostname=serial) as sock:
                    topic = subscribe(sock, serial, code)
                    print('Abonnement demandé. En attente de données de la X2D…')
                    sock.settimeout(4)
                    previous_state, cache, written = None, {}, 0
                    for delta in reports(sock, topic):
                        ams = cache.get('ams')
                        if isinstance(ams, dict) and isinstance(delta.get('ams'), dict):
                            delta['ams'] = {**ams, **delta['ams']}
                        cache.update(delta)
                        if 'gcode_state' not in cache:
                            continue
                        event = local_status(cache, datetime.now(timezone.utc).isoformat(timespec='seconds'))
                        changed = event['state'] != previous_state
                        if not changed and time.monotonic() - written < 4:
                            continue
                        journal(event, history, previous_state)
                        try:
                            save(path, event)
                        except OSError:
                            raise SystemExit('Écriture impossible. Vérifiez le dossier du relevé.') from None
                        if changed:
                            print(datetime.now().strftime('%H:%M:%S'), '·', event['state'])
                        previous_state = event['state']
                        delay, written = 3, time.monotonic()
        except ssl.SSLError:
            raise SystemExit('Échec TLS. Vérifiez le numéro de série, la date et le certificat de Bambu Studio.') from None
        except PermissionError:
            raise SystemExit('Connexion refusée. Vérifiez le code LAN et les droits de lecture MQTT.') from None
        except OSError:
            print(f'Connexion indisponible. Nouvelle tentative dans {delay} s.')
            time.sleep(delay)
            delay = min(delay * 2, 60)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('\nLecture arrêtée.')
    except (OSError, EOFError, ValueError):
        raise SystemExit('Configuration invalide. Consultez Lire-moi.md.') from None
