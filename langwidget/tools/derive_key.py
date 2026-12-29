"""서명 키 만들기: 같은 비밀 문구(SIGN_SEED)로는 언제나 똑같은 서명 인증서가 나온다.
그래서 GitHub 비밀값에 문구 하나만 넣어 두면, 새로 만든 APK가 이전 앱 위에 덮어 설치된다.
사용: python3 derive_key.py <출력.p12>  (문구는 환경변수 SIGN_SEED, 저장소 비밀번호는 표준출력)
"""
import datetime, hashlib, os, sys
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

seed = os.environ.get('SIGN_SEED', '').strip()
if len(seed) < 12:
    sys.exit('SIGN_SEED가 비어 있거나 너무 짧아요 (12자 이상)')
base = hashlib.pbkdf2_hmac('sha256', seed.encode('utf-8'), b'todo-lang-sign-v1', 300000)

class Drbg:
    def __init__(self, k): self.k, self.n = k, 0
    def bytes(self, m):
        out = b''
        while len(out) < m:
            out += hashlib.sha256(self.k + self.n.to_bytes(8, 'big')).digest(); self.n += 1
        return out[:m]
    def below(self, n):
        while True:
            x = int.from_bytes(self.bytes((n.bit_length() + 7) // 8 + 8), 'big') % n
            if x > 1: return x

def is_prime(n, g):
    if n < 4: return n in (2, 3)
    for p in (3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37):
        if n % p == 0: return n == p
    d, r = n - 1, 0
    while d % 2 == 0: d //= 2; r += 1
    for _ in range(48):
        x = pow(g.below(n - 2), d, n)
        if x in (1, n - 1): continue
        for _ in range(r - 1):
            x = pow(x, 2, n)
            if x == n - 1: break
        else: return False
    return True

def prime(g, bits, e):
    while True:
        c = int.from_bytes(g.bytes(bits // 8), 'big') | (3 << (bits - 2)) | 1
        if (c - 1) % e and is_prime(c, g): return c

g = Drbg(hashlib.sha256(base + b'key').digest())
e = 65537
p = prime(g, 1024, e); q = prime(g, 1024, e)
while q == p: q = prime(g, 1024, e)
if p < q: p, q = q, p
n = p * q; phi = (p - 1) * (q - 1); d = pow(e, -1, phi)
key = rsa.RSAPrivateNumbers(p, q, d, d % (p - 1), d % (q - 1), pow(q, -1, p), rsa.RSAPublicNumbers(e, n)).private_key()
name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Todo Lang'), x509.NameAttribute(NameOID.ORGANIZATION_NAME, 'jeju-cj')])
cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(int.from_bytes(hashlib.sha256(base + b'serial').digest()[:8], 'big') >> 1)
        .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
        .not_valid_after(datetime.datetime(2076, 1, 1, tzinfo=datetime.timezone.utc))
        .sign(key, hashes.SHA256()))
pw = hashlib.sha256(base + b'storepass').hexdigest()[:32]
open(sys.argv[1], 'wb').write(pkcs12.serialize_key_and_certificates(b'todolang', key, cert, None, serialization.BestAvailableEncryption(pw.encode())))
sys.stderr.write('인증서 지문 SHA-256: ' + cert.fingerprint(hashes.SHA256()).hex() + '\n')
print(pw)
