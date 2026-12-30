# Pack It 3D's icon: an open cardboard box seen from above at an angle, with chunky coloured
# cubes inside and one dropping in, on warm orange.
import cairosvg, math

BG = "#F26B3A"
C30, S30 = math.cos(math.pi / 6), math.sin(math.pi / 6)

def art(scale=1.0, mono=False, fg=True):
    s = 150 * scale
    ox, oy = 512, 640 + (1 - scale) * 40
    def P(x, y, z):
        return (ox + (x - y) * C30 * s, oy + (x + y) * S30 * s - z * s)
    def poly(pts, fill, stroke=None):
        d = " ".join(f"{a:.1f},{b:.1f}" for a, b in pts)
        st = f' stroke="{stroke}" stroke-width="{6*scale:.1f}" stroke-linejoin="round"' if stroke else ""
        return f'<polygon points="{d}" fill="{fill}"{st}/>'
    out = []
    if not fg:
        return ""
    W = D = 2.0
    H = 1.15
    ink = "#ffffff" if mono else None
    card = ("#E9C08A", "#D4A46A", "#BF8C52") if not mono else ("#ffffff", "#ffffff", "#ffffff")
    def cube(x, y, z, col, sz=0.94):
        top, left, right = col
        o = (1 - sz) / 2
        a = lambda dx, dy, dz: P(x + o + dx * sz - 1, y + o + dy * sz - 1, z + o + dz * sz)
        return [
            poly([a(0, 0, 1), a(1, 0, 1), a(1, 1, 1), a(0, 1, 1)], top),
            poly([a(0, 1, 0), a(1, 1, 0), a(1, 1, 1), a(0, 1, 1)], left),
            poly([a(1, 0, 0), a(1, 1, 0), a(1, 1, 1), a(1, 0, 1)], right),
        ]
    # back walls (inside faces)
    if not mono:
        out.append(poly([P(-1, -1, 0), P(1, -1, 0), P(1, -1, H), P(-1, -1, H)], "#B88850"))
        out.append(poly([P(-1, -1, 0), P(-1, 1, 0), P(-1, 1, H), P(-1, -1, H)], "#A87A44"))
        # back flaps, folded open
        out.append(poly([P(-1, -1, H), P(1, -1, H), P(1.15, -1.7, H + 0.55), P(-0.85, -1.7, H + 0.55)], card[0]))
        out.append(poly([P(-1, -1, H), P(-1, 1, H), P(-1.7, 1.15, H + 0.55), P(-1.7, -0.85, H + 0.55)], card[1]))
    blue = ("#7FB3FF", "#4E86E0", "#3A6CC0")
    yel = ("#FFE07A", "#F3B92E", "#D99A14")
    grn = ("#9BE08A", "#56B848", "#3F9A35")
    pink = ("#FF9FB8", "#E9668A", "#C94A70")
    if mono:
        blue = yel = grn = pink = ("#ffffff", "#ffffff", "#ffffff")
    # cubes inside (back to front)
    for c in [(0, 0, 0, blue), (1, 0, 0, blue), (0, 1, 0, yel), (1, 1, 0, grn), (0, 0, 1, blue)]:
        out += cube(*c)
    # front walls (outside faces)
    out.append(poly([P(-1, 1, 0), P(1, 1, 0), P(1, 1, H), P(-1, 1, H)], card[1], ink and "#F26B3A"))
    out.append(poly([P(1, -1, 0), P(1, 1, 0), P(1, 1, H), P(1, -1, H)], card[2], ink and "#F26B3A"))
    if not mono:
        # tape stripe
        out.append(poly([P(-0.12, 1, 0), P(0.12, 1, 0), P(0.12, 1, H), P(-0.12, 1, H)], "#F6E3C4"))
        # front flaps open outward
        out.append(poly([P(-1, 1, H), P(1, 1, H), P(1.1, 1.75, H + 0.25), P(-0.9, 1.75, H + 0.25)], card[0]))
        out.append(poly([P(1, -1, H), P(1, 1, H), P(1.75, 1.1, H + 0.25), P(1.75, -0.9, H + 0.25)], card[0]))
    # a piece dropping in
    for c in [(1, 1, 2.05, pink), (1, 0, 2.05, pink)]:
        out += cube(*c)
    return "".join(out)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(art(0.66)), "icon-bg.svg": svg("", BG), "icon-mono.svg": svg(art(0.66, mono=True))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
