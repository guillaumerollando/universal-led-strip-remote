#!/usr/bin/env python3
"""Fausse lampe Tuya (3.3, 3.4 ou 3.5) bâtie sur les trames de tinytuya, pour essayer l'appli sans matériel.

  pip install tinytuya==1.20.0 cryptography
  python3 tools/fake_tuya.py 3.5 [port] [--announce]     # --announce : s'annonce sur le réseau (UDP 6667 / 7000)

Clé locale : 0123456789abcdef. Identifiant : bf0000000000fake01. Elle refuse ce qu'une vraie lampe refuse : JSON avec
espaces, mauvaise clé (elle coupe), ordre sans l'en-tête de version.
"""
import hmac, json, os, socket, sys, threading, time
from hashlib import sha256
from tinytuya.core import message_helper as M, header as H
from tinytuya.core.crypto_helper import AESCipher
from tinytuya.core.udp_helper import udpkey

KEY = b'0123456789abcdef'
ID = 'bf0000000000fake01'
VER = sys.argv[1] if len(sys.argv) > 1 else '3.3'
PORT = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else 6668
state = {'20': False, '21': 'white', '22': 500, '23': 500, '24': '000003e803e8'}
HEAD = VER.encode() + b'\0' * 12
PREFIX = H.PREFIX_6699_VALUE if VER == '3.5' else H.PREFIX_55AA_VALUE


def ecb(key, data, pad=True):
    return AESCipher(key).encrypt(data, use_base64=False, pad=pad)


class Conn:
    def __init__(self, s):
        self.s, self.key, self.seq = s, KEY, 0

    def send(self, cmd, body=b'', ret=0, header=False):
        self.seq += 1
        if VER == '3.5':
            msg = M.TuyaMessage(self.seq, cmd, ret if not header else 0, (HEAD if header else b'') + body, 0, True, PREFIX, None)
            return self.s.sendall(M.pack_message(msg, hmac_key=self.key))
        if VER == '3.4':
            body = ecb(self.key, (HEAD if header else b'') + body)
        elif body:
            body = (HEAD if header else b'') + ecb(self.key, body)
        msg = M.TuyaMessage(self.seq, cmd, None, ret.to_bytes(4, 'big') + body, 0, True, PREFIX, None)
        self.s.sendall(M.pack_message(msg, hmac_key=self.key if VER == '3.4' else None))

    def clear(self, m):
        p = m.payload
        if VER == '3.3':
            if m.cmd == 7:
                assert p[:15] == HEAD, 'en-tête 3.3 absent'
                p = p[15:]
            return AESCipher(self.key).decrypt(p, use_base64=False, decode_text=False, verify_padding=True)
        if VER == '3.4':
            p = AESCipher(self.key).decrypt(p, use_base64=False, decode_text=False, verify_padding=True)
        if m.cmd == 13:
            assert p[:15] == HEAD, 'en-tête absent'
            p = p[15:]
        return p

    def run(self):
        buf = b''
        while True:
            while len(buf) < 24 or len(buf) < M.parse_header(buf).total_length:
                more = self.s.recv(4096)
                if not more:
                    return
                buf += more
            n = M.parse_header(buf).total_length
            raw, buf = buf[:n], buf[n:]
            m = M.unpack_message(raw, hmac_key=None if VER == '3.3' else self.key, no_retcode=True)
            assert m.crc_good, 'signature fausse (mauvaise clé)'
            self.handle(m.cmd, self.clear(m))

    def handle(self, cmd, p):
        if cmd == 3:
            self.theirs, self.mine = p, os.urandom(16)
            assert len(p) == 16
            return self.send(4, self.mine + hmac.new(KEY, p, sha256).digest())
        if cmd == 5:
            assert p == hmac.new(KEY, self.mine, sha256).digest(), 'négociation fausse'
            x = bytes(a ^ b for a, b in zip(self.theirs, self.mine))
            self.key = ecb(KEY, x, pad=False) if VER == '3.4' else AESCipher(KEY).encrypt(x, use_base64=False, pad=False, iv=self.theirs[:12])[12:28]
            return
        assert VER == '3.3' or self.key != KEY, 'ordre avant la négociation'
        assert b' ' not in p, 'JSON avec espaces'
        j = json.loads(p)
        if cmd in (10, 16):
            return self.send(cmd, json.dumps({'dps': state}, separators=(',', ':')).encode())
        assert cmd == (7 if VER == '3.3' else 13), f'commande {cmd}'
        dps = j['dps'] if VER == '3.3' else j['data']['dps']
        unknown = [k for k in dps if k not in state]
        if unknown:
            return self.send(cmd, b'', 1)
        state.update(dps)
        print('ordre', json.dumps(dps), flush=True)
        self.send(cmd)
        body = {'dps': dps, 't': int(time.time())} if VER == '3.3' else {'protocol': 4, 't': int(time.time()), 'data': {'dps': dps}}
        self.send(8, json.dumps(body, separators=(',', ':')).encode(), header=True)


def serve(s):
    try:
        Conn(s).run()
    except (AssertionError, ValueError, OSError) as e:
        print('coupe :', e, flush=True)
    finally:
        s.close()


def my_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.connect(('192.0.2.1', 9))
    return s.getsockname()[0]


def announce():
    ip = my_ip()
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    info = json.dumps({'ip': ip, 'gwId': ID, 'active': 2, 'encrypt': True, 'productKey': 'fake', 'version': VER}, separators=(',', ':')).encode()
    while True:
        if VER == '3.5':
            data, port = M.pack_message(M.TuyaMessage(0, 0x13, 0, info, 0, True, PREFIX, None), hmac_key=udpkey), 7000
        else:
            data, port = M.pack_message(M.TuyaMessage(0, 0x13, None, b'\0' * 4 + ecb(udpkey, info), 0, True, PREFIX, None)), 6667
        s.sendto(data, ('255.255.255.255', port))
        time.sleep(5)


if __name__ == '__main__':
    if '--announce' in sys.argv:
        threading.Thread(target=announce, daemon=True).start()
    srv = socket.create_server(('0.0.0.0' if '--announce' in sys.argv else '127.0.0.1', PORT))
    print(f'lampe {VER} sur {PORT}', flush=True)
    while True:
        threading.Thread(target=serve, args=(srv.accept()[0],), daemon=True).start()
