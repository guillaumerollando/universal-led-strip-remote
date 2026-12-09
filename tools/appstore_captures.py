#!/usr/bin/env python3
"""Captures de la fiche App Store (iPhone 6,9", 1320 × 2868), dans le style des captures du Play Store.

    python3 tools/appstore_captures.py   → store/screenshots-ios/<locale App Store>/0N.png

Reprend l'accroche, les captures brutes et les phrases de `store_captures.py`, mises en page pour l'écran plus haut
de l'iPhone. Seulement ce que l'appli fait sur iPhone : pas d'infrarouge (aucun iPhone n'a d'émetteur), pas de
configuration du Wi-Fi d'une lumière neuve (Android seulement).
"""
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

import store_captures as sc

# On dessine en 1080 de large (la largeur des captures brutes), puis on agrandit au format exigé par Apple.
W, H = 1080, 2346
OUT_SIZE = (1320, 2868)
OUT = sc.ROOT / "store" / "screenshots-ios"
LOCALES = {"fr-FR": "fr-FR", "en-US": "en-US", "es-ES": "es-ES", "de-DE": "de-DE", "it-IT": "it", "nl-NL": "nl-NL", "pt-BR": "pt-BR"}
IOS_SHOTS = ["01-accueil", "05-recherche", "02-ambiances", "03-creer", "04-blancs"]


def compose(raw, glow: tuple, headline: str) -> Image.Image:
    img = Image.new("RGB", (W, H), sc.NIGHT)
    halo = Image.new("RGB", (W, H), sc.NIGHT)
    ImageDraw.Draw(halo).ellipse((90, 800, W - 90, H - 200), fill=tuple(round(c * 0.55) for c in glow))
    img = Image.blend(img, halo.filter(ImageFilter.GaussianBlur(160)), 0.9)

    draw = ImageDraw.Draw(img)
    first, second = headline.split("|")
    for text, y, color in ((first, 130, (245, 245, 247)), (second, 238, sc.AMBER)):
        font = sc.fit_font(draw, text, 96, W - 120)
        draw.text(((W - draw.textlength(text, font=font)) / 2, y), text, font=font, fill=color)

    strip = sc.rainbow(360)
    glow_layer = Image.new("RGB", (W, H), (0, 0, 0))
    glow_layer.paste(strip, ((W - 360) // 2, 380))
    img = ImageChops.add(img, glow_layer.filter(ImageFilter.GaussianBlur(18)).point(lambda v: round(v * 0.8)))
    img.paste(strip, ((W - 360) // 2, 380))

    shot = Image.open(raw).convert("RGB")
    sw = min(960, round((H - 560) * shot.width / shot.height))
    sh = round(shot.height * sw / shot.width)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), radius=64, fill=255)
    x, y = (W - sw) // 2, 470
    shadow = Image.new("L", (W, H), 0)
    ImageDraw.Draw(shadow).rounded_rectangle((x, y + 20, x + sw, y + sh + 20), radius=64, fill=200)
    img.paste(Image.new("RGB", (W, H), (0, 0, 0)), (0, 0), shadow.filter(ImageFilter.GaussianBlur(30)))
    img.paste(shot, (x, y), mask)
    ImageDraw.Draw(img).rounded_rectangle((x, y, x + sw - 1, y + sh - 1), radius=64, outline=(60, 62, 72), width=3)
    return img


def hero(lang: str) -> Image.Image:
    copy = sc.HERO[lang]
    img = Image.new("RGB", (W, H), sc.NIGHT)
    draw = ImageDraw.Draw(img)
    first, second = copy["title"].split("|")
    for text, y, color in ((first, 230, (245, 245, 247)), (second + "*", 350, sc.AMBER)):
        draw.text((W / 2, y), text, font=sc.fit_font(draw, text, 104, W - 110), fill=color, anchor="mt")

    light = sc.neon()
    light = light.resize((W + 120, round(light.height * (W + 120) / light.width)), Image.LANCZOS)
    layer = Image.new("RGB", (W, H), (0, 0, 0))
    layer.paste(light, (-60, 640))
    img = ImageChops.add(img, layer)
    draw = ImageDraw.Draw(img)

    # Bluetooth · Wi-Fi (pas d'infrarouge sur iPhone)
    kinds = copy["kinds"][:2]
    widths = [draw.textlength(k, font=ImageFont.truetype(sc.FONT, 44)) + 44 * 1.9 for k in kinds]
    gap = 28
    x = (W - sum(widths) - gap * (len(widths) - 1)) / 2
    for k, w, c in zip(kinds, widths, sc.KIND_COLORS):
        sc.pill(img, round(x + w / 2), 1640, k, c, size=44)
        x += w + gap
    draw = ImageDraw.Draw(img)
    draw.text((W / 2, 1790), sc.BRANDS, font=sc.fit_font(draw, sc.BRANDS, 36, W - 120), fill=(150, 152, 165), anchor="mt")

    strip = sc.rainbow(360)
    glow_layer = Image.new("RGB", (W, H), (0, 0, 0))
    glow_layer.paste(strip, ((W - 360) // 2, 1990))
    img = ImageChops.add(img, glow_layer.filter(ImageFilter.GaussianBlur(18)).point(lambda v: round(v * 0.8)))
    img.paste(strip, ((W - 360) // 2, 1990))
    draw = ImageDraw.Draw(img)
    draw.text((W / 2, 2070), copy["free"], font=sc.fit_font(draw, copy["free"], 48, W - 120), fill=(245, 245, 247), anchor="mt")
    note = sc.EXCEPT[lang]
    draw.text((W / 2, 2200), note, font=sc.fit_font(draw, note, 34, W - 140), fill=(150, 152, 165), anchor="mt")
    return img


def main() -> None:
    shots = {name: (glow, lines) for name, glow, lines in sc.SHOTS}
    for lang, loc in LOCALES.items():
        out = OUT / loc
        out.mkdir(parents=True, exist_ok=True)
        for old in out.glob("0*.png"):
            old.unlink()
        hero(lang).resize(OUT_SIZE, Image.LANCZOS).save(out / "01.png", optimize=True)
        for n, name in enumerate(IOS_SHOTS, start=2):
            raw = sc.SRC / lang / f"{name}.png"
            if not raw.exists():
                raw = sc.SRC / "en-US" / f"{name}.png"
            glow, lines = shots[name]
            compose(raw, glow, lines[lang]).resize(OUT_SIZE, Image.LANCZOS).save(out / f"0{n}.png", optimize=True)
    print(f"Captures écrites dans {OUT.relative_to(sc.ROOT)}/")


if __name__ == "__main__":
    main()
