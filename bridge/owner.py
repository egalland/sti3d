"""Filtre local par session Windows. À combiner avec l'appairage et le contrôle d'origine.

Un autre compte peut lancer une application dans la même session interactive.
Ce filtre n'authentifie donc pas le compte, et ne lit aucun jeton d'accès.
"""

import ctypes as c
import os
from socket import AF_INET, htons


_DWORD = c.c_uint32
_LOOPBACK = int.from_bytes(b'\x7f\x00\x00\x01', 'little')
_ESTABLISHED = 5
_TCP_TABLE_OWNER_PID_CONNECTIONS = 4
_ERROR_INSUFFICIENT_BUFFER = 122
_MAX_TABLE = 16 * 1024 * 1024


class _Row(c.Structure):
    # MIB_TCPROW_OWNER_PID (tcpmib.h)
    _fields_ = [(name, _DWORD) for name in
                ('state', 'local_ip', 'local_port', 'remote_ip', 'remote_port', 'pid')]


class _Table(c.Structure):
    _fields_ = [('count', _DWORD), ('rows', _Row * 1)]


def _apis():
    # Résoudre uniquement les DLL système. Pas de chargement lors de l'import.
    system32 = 0x800  # LOAD_LIBRARY_SEARCH_SYSTEM32
    table = c.WinDLL('iphlpapi.dll', winmode=system32).GetExtendedTcpTable
    table.argtypes = [c.c_void_p, c.POINTER(_DWORD), c.c_int, _DWORD, c.c_int, _DWORD]
    table.restype = _DWORD
    session = c.WinDLL('kernel32.dll', winmode=system32).ProcessIdToSessionId
    session.argtypes = [_DWORD, c.POINTER(_DWORD)]
    session.restype = c.c_int
    return table, session


def _rows(table):
    size = _DWORD()
    buf = None
    for _ in range(4):  # La table peut grandir entre deux appels.
        code = table(buf, c.byref(size), 0, AF_INET, _TCP_TABLE_OWNER_PID_CONNECTIONS, 0)
        if not _Table.rows.offset <= size.value <= _MAX_TABLE:
            break
        if code == _ERROR_INSUFFICIENT_BUFFER:
            buf = c.create_string_buffer(size.value)
            continue
        if code != 0 or buf is None or size.value > len(buf):
            break
        count = _DWORD.from_buffer(buf).value
        if count > (size.value - _Table.rows.offset) // c.sizeof(_Row):
            break
        return (_Row * count).from_buffer(buf, _Table.rows.offset)
    raise OSError()


def _client_pid(table, client_port, server_port, our_pid):
    # Exiger les deux extrémités de la connexion reçue. Le PID du côté
    # serveur seul correspondrait systématiquement à celui du collecteur.
    forward = (htons(client_port), htons(server_port))
    backward = forward[::-1]
    owners = {}
    for row in _rows(table):
        if row.local_ip != _LOOPBACK or row.remote_ip != _LOOPBACK:
            continue
        ports = (row.local_port & 0xffff, row.remote_port & 0xffff)
        if ports not in (forward, backward):
            continue
        if ports in owners or row.state != _ESTABLISHED or not row.pid:
            return None
        owners[ports] = row.pid
    if owners.get(backward) == our_pid and owners.get(forward) != our_pid:
        return owners.get(forward)
    return None


def _endpoint(address):
    return (type(address) is tuple and len(address) == 2 and type(address[0]) is str
            and address[0] == '127.0.0.1' and type(address[1]) is int and 0 < address[1] < 65536)


def same_user(client_address, server_address) -> bool:
    """Vérifier la session des adresses issues du socket accepté, jamais d'en-têtes HTTP."""
    if (not _endpoint(client_address) or not _endpoint(server_address)
            or client_address == server_address):
        return False
    try:
        table, session = _apis()
        pid = os.getpid()
        args = table, client_address[1], server_address[1], pid
        peer = _client_pid(*args)
        if not peer:
            return False
        ours, theirs = _DWORD(), _DWORD()
        if not (session(pid, c.byref(ours)) and session(peer, c.byref(theirs))):
            return False
        # Refuser les services, les sessions inconnues et les changements de connexion.
        return (0 < ours.value < 0xffffffff and ours.value == theirs.value
                and _client_pid(*args) == peer)
    except (AttributeError, OSError, ValueError, OverflowError, MemoryError, c.ArgumentError):
        return False
