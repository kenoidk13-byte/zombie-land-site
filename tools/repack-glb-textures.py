#!/usr/bin/env python3
"""Shrink the JPEG textures inside a GLB and repair every byte offset.

Works with meshopt-compressed geometry: images live uncompressed in buffer 0 in
front of the compressed block, so rewriting them means shifting the tail and all
EXT_meshopt_compression.byteOffset values by the delta.

usage: repack.py in.glb out.glb BC_SIZE NM_SIZE MR_SIZE [--q BCQ NMQ MRQ]
"""
import io
import json
import struct
import sys

from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
sizes = [int(x) for x in sys.argv[3:6]]
q = (92, 90, 90)
if '--q' in sys.argv:
    i = sys.argv.index('--q')
    q = tuple(int(x) for x in sys.argv[i + 1:i + 4])

data = open(src, 'rb').read()
magic, ver, total = struct.unpack('<III', data[:12])
assert magic == 0x46546C67, 'not a GLB'
off = 12
chunks = []
while off < total:
    clen, ctype = struct.unpack('<II', data[off:off + 8])
    off += 8
    chunks.append([ctype, data[off:off + clen]])
    off += clen
j = json.loads(chunks[0][1].decode('utf-8'))
bin_ = chunks[1][1]
bvs = j['bufferViews']

# which bufferViews hold images (uncompressed) and which hold compressed mesh data
img_bvs = []
for img in j.get('images', []):
    img_bvs.append(img['bufferView'])
img_bvs = sorted(img_bvs)

# order imposed by the material: base colour, metallic-roughness, normal
mat = j['materials'][0]['pbrMetallicRoughness']
tex_of = {'bc': mat['baseColorTexture']['index'], 'mr': mat['metallicRoughnessTexture']['index'],
          'nm': j['materials'][0]['normalTexture']['index']}
textures = j['textures']
which = {}
for key, ti in tex_of.items():
    which[key] = j['images'][textures[ti]['source']]['bufferView']

target = {'bc': sizes[0], 'nm': sizes[1], 'mr': sizes[2]}
quality = {'bc': q[0], 'nm': q[1], 'mr': q[2]}

new_img = {}
for key, bv_index in which.items():
    bv = bvs[bv_index]
    raw = bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
    im = Image.open(io.BytesIO(raw))
    before = im.size
    im = im.convert('RGB')
    if max(im.size) > target[key]:
        im.thumbnail((target[key], target[key]), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=quality[key], optimize=True, progressive=False)
    payload = buf.getvalue()
    new_img[bv_index] = payload
    print(f'{key:3s} bv{bv_index}: {before[0]}x{before[1]} {len(raw)/1e6:.2f}MB -> {im.size[0]}x{im.size[1]} q{quality[key]} {len(payload)/1e6:.2f}MB')

# everything after the last image is the compressed block; keep it verbatim
tail_start = min(bvs[b]['byteOffset'] for b in img_bvs) + bvs[img_bvs[-1]]['byteLength']
# recompute properly: images are stored in order, find the max end
tail_start = max(bvs[b].get('byteOffset', 0) + bvs[b]['byteLength'] for b in img_bvs)
tail = bin_[tail_start:]
print('tail starts at', tail_start, 'bytes', len(tail))

out = bytearray()
for b in img_bvs:
    payload = new_img[b]
    bvs[b]['byteOffset'] = len(out)
    bvs[b]['byteLength'] = len(payload)
    out += payload
    while len(out) % 4:
        out.append(0)
shift = len(out) - tail_start
out += tail
while len(out) % 4:
    out.append(0)

# shift every reference that lived in the tail
for bv in bvs:
    ext = bv.get('extensions', {}).get('EXT_meshopt_compression')
    if ext and ext['byteOffset'] >= tail_start:
        ext['byteOffset'] += shift
    if not ext and bv.get('byteOffset', 0) >= tail_start and bv not in [bvs[b] for b in img_bvs]:
        bv['byteOffset'] += shift
j['buffers'][0]['byteLength'] = len(out)
# drop stale byteLength hints of the second (fallback) buffer if present
for buf in j['buffers'][1:]:
    print('extra buffer', buf)

js = json.dumps(j, separators=(',', ':')).encode('utf-8')
while len(js) % 4:
    js += b' '
outb = bytes(out)
while len(outb) % 4:
    outb += b'\x00'
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(outb))
glb += struct.pack('<II', len(js), 0x4E4F534A) + js
glb += struct.pack('<II', len(outb), 0x004E4942) + outb
open(dst, 'wb').write(glb)
print(f'{dst}: {len(glb)/1e6:.2f}MB (was {len(data)/1e6:.2f}MB, shift {shift})')
