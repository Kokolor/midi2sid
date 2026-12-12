import struct, sys
sys.path.insert(0, 'samples')
from make_demo import track, notes, PPQ
q = PPQ
bass = [(i*q*2, q*2-8, p) for i, p in enumerate([36,36,43,43,41,41,43,43])]
arp = [(i*q//4, q//4-4, [60,64,67,72][i%4]) for i in range(64)]
tempo = (0, b'\xFF\x51\x03' + struct.pack('>I', 500000)[1:])
tracks = [track([tempo], 'Test'), track(notes(0, bass), 'Bass'), track(notes(0, arp), 'Arp')]
open('samples/samechan.mid','wb').write(b'MThd'+struct.pack('>IHHH',6,1,len(tracks),PPQ)+b''.join(tracks))
