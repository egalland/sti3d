"""Vérification en lecture seule du pont Windows enregistré pour la copie active de Strate."""
import argparse, hashlib, json, os, struct, subprocess, winreg
from pathlib import Path
src=Path(__file__).resolve().parents[1]/"local"
def sha(f): return hashlib.sha256(f.read_bytes()).digest()
def check(path):
    ident=hashlib.sha256(str(path).encode('utf-16le')).hexdigest()[:32].translate(str.maketrans('0123456789abcdef','abcdefghijklmnop'))
    host='fr.strate3d.maj_'+ident
    key=r'Software\BraveSoftware\Brave-Browser\NativeMessagingHosts'+'\\'+host
    root=Path(os.environ['LOCALAPPDATA'])/'Strate3D'/'MisesAJour'/ident
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key,0,winreg.KEY_READ) as reg:
        manifest=Path(winreg.QueryValue(reg,''))
    assert manifest==root/'hote.json'
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r'Software\Google\Chrome\NativeMessagingHosts'+'\\'+host,0,winreg.KEY_READ) as reg:
        assert Path(winreg.QueryValue(reg,''))==manifest
    data=json.loads(manifest.read_text(encoding='utf-8'))
    origin='chrome-extension://'+ident+'/'
    assert data['allowed_origins']==[origin] and data['name']==host and data['type']=='stdio'
    exe=Path(data['path'])
    assert exe==root/'StrateMaj.exe'
    assert sha(exe)==sha(src/'windows'/'StrateMaj.exe')
    assert (root/'dossier.txt').read_text(encoding='utf-8')==str(path)
    assert Path((root/'publication.txt').read_text(encoding='utf-8'))==src/'release'/'strate-makerworld.zip'
    files=[f for f in (src/'extension').iterdir() if f.is_file()]
    assert len(files)==17 and all(sha(f)==sha(path/f.name) for f in files)
    def request(who):
        payload=json.dumps({'action':'check'}).encode()
        out=subprocess.run([str(exe),who,'--parent-window=0'],input=struct.pack('<I',len(payload))+payload,
            capture_output=True,timeout=18,check=True,creationflags=subprocess.CREATE_NO_WINDOW).stdout
        assert struct.unpack_from('<I',out)[0]==len(out)-4
        return json.loads(out[4:])
    assert request('chrome-extension://invalid/')['ok']==False
    res=request(origin)
    print(path.name,res,flush=True)
    version=json.loads((path/'manifest.json').read_text(encoding='utf-8'))['version']
    assert res['ok'] and res['version']==version
if __name__=='__main__':
    options=argparse.ArgumentParser()
    options.add_argument('dossier',type=Path)
    check(options.parse_args().dossier.resolve(strict=True))
