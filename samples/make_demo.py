"""Génère samples/demo.mid : mélodie, basse, accords et batterie (4 canaux)."""
import struct, sys

def vlq(n):
    out = [n & 0x7F]
    n >>= 7
    while n:
        out.insert(0, (n & 0x7F) | 0x80)
        n >>= 7
    return bytes(out)

PPQ = 96
def track(events, name):
    # events: (tick, bytes)
    events = sorted(events, key=lambda e: (e[0], e[1][0] & 0xF0 == 0x90))
    data = b'\x00\xFF\x03' + vlq(len(name)) + name.encode()
    t = 0
    for tick, ev in events:
        data += vlq(tick - t) + ev
        t = tick
    data += b'\x00\xFF\x2F\x00'
    return b'MTrk' + struct.pack('>I', len(data)) + data

def notes(ch, lst):
    ev = []
    for start, length, pitch in lst:
        ev.append((start, bytes([0x90 | ch, pitch, 100])))
        ev.append((start + length, bytes([0x80 | ch, pitch, 0])))
    return ev

q = PPQ
melody = [72, 74, 76, 79, 77, 76, 74, 72, 74, 76, 77, 79, 81, 79, 77, 76]
mel = [(i * q // 2 * 2, q - 4, p) for i, p in enumerate(melody)]
bass_seq = [36, 36, 43, 43, 41, 41, 43, 43]
bass = [(i * q * 2, q * 2 - 8, p) for i, p in enumerate(bass_seq)]
chords = []
for i, root in enumerate([60, 60, 67, 67, 65, 65, 67, 67]):
    for off in (0, 4, 7):
        chords.append((i * q * 2, q * 2 - 4, root + off - 12 if off else root - 12))
drums = []
for b in range(32):
    t = b * q // 2
    drums.append((t, q // 4, 42))
    if b % 4 == 0: drums.append((t, q // 4, 36))
    if b % 4 == 2: drums.append((t, q // 4, 38))

tempo = (0, b'\xFF\x51\x03' + struct.pack('>I', 500000)[1:])
ts = (0, b'\xFF\x58\x04\x04\x02\x18\x08')
tracks = [
    track([tempo, ts], 'Demo'),
    track(notes(0, mel) + [(0, b'\xC0\x50')], 'Melodie'),
    track(notes(1, bass) + [(0, b'\xC1\x26')], 'Basse'),
    track(notes(2, chords) + [(0, b'\xC2\x00')], 'Accords'),
    track(notes(9, drums), 'Batterie'),
]
hdr = b'MThd' + struct.pack('>IHHH', 6, 1, len(tracks), PPQ)
open(sys.argv[1] if len(sys.argv) > 1 else 'demo.mid', 'wb').write(hdr + b''.join(tracks))
