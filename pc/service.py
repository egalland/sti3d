"""Accès privé Sites. Un identifiant Windows distinct par origine HTTPS."""
import ctypes as c
from ctypes import wintypes as w
import hashlib
import msvcrt
import re
import sys

class Credential(c.Structure):
    _fields_ = [
        ('Flags',w.DWORD), ('Type',w.DWORD), ('TargetName',w.LPWSTR),
        ('Comment',w.LPWSTR), ('LastWritten',w.FILETIME), ('CredentialBlobSize',w.DWORD),
        ('CredentialBlob',c.c_void_p), ('Persist',w.DWORD), ('AttributeCount',w.DWORD),
        ('Attributes',c.c_void_p), ('TargetAlias',w.LPWSTR), ('UserName',w.LPWSTR),
    ]

api = c.WinDLL('Advapi32', use_last_error=True)
pointer = c.POINTER(Credential)
api.CredReadW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, c.POINTER(pointer)]
api.CredWriteW.argtypes = [pointer, w.DWORD]
api.CredFree.argtypes = [c.c_void_p]
api.CredFree.restype = None

def target(origin):
    if not re.fullmatch(r'https://[a-z0-9.-]+',origin) or origin.endswith('.invalid'):
        raise ValueError('Origine non configurée.')
    return 'Strate3D/Sites/' + hashlib.sha256(origin.encode()).hexdigest()[:32]

def token(origin):
    data = pointer()
    if not api.CredReadW(target(origin),1,0,c.byref(data)):
        if c.get_last_error() == 1168:  # no service credential on a public instance
            return None
        raise c.WinError(c.get_last_error())
    try:
        cred = data.contents
        value = c.string_at(cred.CredentialBlob,cred.CredentialBlobSize).decode('ascii')
        if not re.fullmatch(r'[!-~]{12,2560}',value):
            raise ValueError('Identifiant Windows invalide.')
        return value
    finally:
        api.CredFree(data)

def configure(origin):
    name = target(origin)
    if not sys.stdin.isatty():
        raise ValueError('Une console locale est requise.')
    print('Service Sites - saisie masquee',flush=True)
    chars = []
    while True:
        ch = msvcrt.getwch()
        if ch in '\r\n':
            break
        if ch == '\x03':
            raise KeyboardInterrupt
        if ch == '\b':
            if chars:
                chars.pop()
        else:
            chars.append(ch)
    value = ''.join(chars)
    if not re.fullmatch(r'[!-~]{12,2560}',value):
        raise ValueError('Format invalide.')
    secret = c.create_string_buffer(value.encode('ascii'))
    cred = Credential(Type=1,TargetName=name,UserName='Strate3D',Persist=2,
                      CredentialBlob=c.addressof(secret),CredentialBlobSize=len(value))
    if not api.CredWriteW(c.byref(cred),0):
        raise c.WinError(c.get_last_error())
    if token(origin) != value:
        raise ValueError('Échec de vérification.')
    print('Identifiant Windows enregistré et vérifié.')
