#!/usr/bin/env python3
"""Shrinks a character GLB by downscaling its textures: shrink_glb.py in.glb out.glb [max_px=1024]."""
import io, json, struct, sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
MAX = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
data = open(src, 'rb').read()
jlen = struct.unpack_from('<I', data, 12)[0]
j = json.loads(data[20:20 + jlen])
bin_off = 20 + jlen + 8
binary = data[bin_off:]
img_views = {im['bufferView']: im for im in j.get('images', [])}

chunks, new_views, pos = [], [], 0
for i, bv in enumerate(j['bufferViews']):
    raw = binary[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
    if i in img_views:
        im = Image.open(io.BytesIO(raw))
        im.thumbnail((MAX if im.width > 300 else im.width, MAX), Image.LANCZOS)
        out = io.BytesIO()
        has_alpha = im.mode in ('RGBA', 'LA') and im.getchannel('A').getextrema()[0] < 255
        if has_alpha:
            im.save(out, 'PNG', optimize=True); img_views[i]['mimeType'] = 'image/png'
        else:
            im.convert('RGB').save(out, 'JPEG', quality=85, optimize=True); img_views[i]['mimeType'] = 'image/jpeg'
        raw = out.getvalue()
    pad = (-pos) % 4
    chunks.append(b'\x00' * pad); pos += pad
    nv = dict(bv); nv['byteOffset'] = pos; nv['byteLength'] = len(raw)
    new_views.append(nv); chunks.append(raw); pos += len(raw)
pos += (-pos) % 4
newbin = b''.join(chunks) + b'\x00' * ((-len(b''.join(chunks))) % 4)
j['bufferViews'] = new_views
j['buffers'] = [{'byteLength': len(newbin)}]
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((-len(js)) % 4)
total = 12 + 8 + len(js) + 8 + len(newbin)
with open(dst, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, total))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(newbin), 0x004E4942)); f.write(newbin)
print(dst, total // 1024, 'KB')
