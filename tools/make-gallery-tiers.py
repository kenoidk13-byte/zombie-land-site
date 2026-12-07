from PIL import Image
import glob, os, io, sys, time

os.makedirs('images/avif', exist_ok=True)
srcs = sorted(glob.glob('images/z[0-9][0-9].webp'))
t0 = time.time()
report = []
for n, f in enumerate(srcs, 1):
    base = os.path.basename(f)            # z01.webp
    stem = base[:-5]                      # z01
    im = Image.open(f).convert('RGB')

    # 768 — retina grid tier, light AVIF quality is fine because it is displayed
    # at ~444 CSS px; the lightbox still uses the sharp WebP.
    p768 = f'images/avif/{stem}-768.avif'
    buf = io.BytesIO(); im.save(buf, 'AVIF', quality=45, speed=4)
    open(p768, 'wb').write(buf.getvalue())

    for w, q, spd in ((480, 50, 5), (360, 55, 6)):
        h = round(im.size[1] * w / im.size[0])
        s = im.resize((w, h), Image.LANCZOS)
        buf = io.BytesIO(); s.save(buf, 'AVIF', quality=q, speed=spd)
        open(f'images/sm/{stem}-{w}.avif', 'wb').write(buf.getvalue())
        if w == 360:
            buf = io.BytesIO(); s.save(buf, 'WEBP', quality=70, method=6)
            open(f'images/sm/{stem}-{w}.webp', 'wb').write(buf.getvalue())

    if n % 6 == 0:
        print(f'{n}/{len(srcs)}  {time.time()-t0:.0f}s', flush=True)

def total(pat):
    fs = glob.glob(pat)
    return len(fs), round(sum(os.path.getsize(x) for x in fs) / 1024 / 1024, 2)

print('avif768', total('images/avif/*-768.avif'))
print('avif480', total('images/sm/*-480.avif'))
print('avif360', total('images/sm/*-360.avif'))
print('webp360', total('images/sm/*-360.webp'))
print('old webp480', total('images/sm/*-480.webp'))
print('old webp768', total('images/z[0-9][0-9].webp'))
print('done', round(time.time() - t0), 's')
