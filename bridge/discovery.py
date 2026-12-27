"""Découverte passive d’une X2D, limitée à l’annonce Bambu. Pas d’envoi UDP."""
import ipaddress
import re
import socket
import time
from collections import Counter

def advertised(data, host):
    try:
        if not (data.startswith(b'NOTIFY * HTTP/1.') and len(data)<=8192):
            return
        fields={}
        for line in data.splitlines()[1:]:
            k, _, v = line.partition(b':')
            k=k.strip().lower()
            if k in {b'nt', b'usn', b'location', b'devmodel.bambu.com', b'nts'}:
                if k in fields:
                    return
                fields[k]=v.strip().decode('ascii')
        if not fields[b'nt'].lower().startswith('urn:bambulab-com:device:'):
            return
        if fields.get(b'nts','ssdp:alive').lower()!='ssdp:alive':
            return
        if fields[b'devmodel.bambu.com'].upper() not in ('N6','X2D'):
            return
        serial=fields[b'usn'].upper()
        if not re.fullmatch('[A-Z0-9]{12,20}',serial):
            return
        ip=ipaddress.IPv4Address(host)
        if not any(ip in ipaddress.IPv4Network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')):
            return
        if fields[b'location']!=host:
            return
        return host,serial
    except (ValueError, KeyError):
        return


def discover(seconds=22, port=2021):
    candidates=Counter()
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            # Aucun partage forcé du port avec un autre programme sous Windows.
            sock.bind(('',port))
            group=socket.inet_aton('239.255.255.250')+socket.inet_aton('0.0.0.0')
            sock.setsockopt(socket.IPPROTO_IP,socket.IP_ADD_MEMBERSHIP,group)
            sock.settimeout(1)
            end=time.monotonic()+seconds
            while time.monotonic()<end:
                try:
                    data, addr=sock.recvfrom(8193)
                except socket.timeout:
                    continue
                match=advertised(data,addr[0])
                if match:
                    candidates[match]+=1
                    if len(candidates)>1:
                        return 'ambiguous',None
            if len(candidates)==1:
                result=next(iter(candidates))
                if candidates[result]>=2:
                    return 'unique',result
                return 'once',None
            return 'absent',None
    except OSError as err:
        return 'unavailable-'+str(err.errno),None

def identity(peer, cert):
    """Une seule destination Bambu établie, jamais d'authentification MQTT ici."""
    import ssl
    address=ipaddress.IPv4Address(peer)
    if not any(address in ipaddress.IPv4Network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')):
        return None
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    ctx.load_verify_locations(cafile=str(cert))
    # Ici l'identifiant est précisément la valeur cherchée. Exiger la chaîne
    # constructeur et un CN de X2D. Le collecteur vérifiera aussi le nom d'hôte.
    ctx.check_hostname=False
    ctx.verify_mode=ssl.CERT_REQUIRED
    with socket.create_connection((peer,8883),timeout=7) as tcp:
        with ctx.wrap_socket(tcp) as tls:
            subject=tls.getpeercert().get('subject',())
            serials=[val for part in subject for key,val in part if key=='commonName']
            if len(serials)==1 and re.fullmatch('20P[A-Z0-9]{9,17}',serials[0]):
                return peer,serials[0]
    return None


if __name__=='__main__':
    import os, sys, json, ssl, tempfile
    from pathlib import Path
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import pairing
    if sys.argv[1:]==['--identity']:
        home=Path(os.environ['LOCALAPPDATA'])/'Strate3D'
        cert=Path(os.environ['ProgramFiles'])/'Bambu Studio/resources/cert/printer.cer'
        try:
            if (home/pairing.PAIRING_FILE).exists():
                print('already-paired')
            else:
                details=identity(sys.stdin.readline(30).strip(),cert)
                if details:
                    protected=pairing._dpapi(json.dumps([time.time(),*details]).encode())
                    with tempfile.NamedTemporaryFile(dir=home,delete=False) as tmp:
                        tmp.write(protected)
                    os.replace(tmp.name,home/'prefill.dpapi')
                    print('X2D-verified')
                else:
                    print('model-unverified')
        except ssl.SSLCertVerificationError:
            print('certificate-unverified')
        except (OSError,ValueError):
            print('not-available')
    else:
        print(discover(36)[0])
