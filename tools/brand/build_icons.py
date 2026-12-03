"""Derive MathPrime's app icons from the official logo (branding/official/mathprime-logo.png).

The logo is never redrawn: every export is the source image, resized. Where a platform
needs room around it (Android adaptive icon safe zone, splash screen), the logo is
placed on its own background colour and grid, continued outward at the same pitch,
with the logo's edge feathered into it.

Run from the repository root:  python3 tools/brand/build_icons.py   (needs Pillow and numpy)
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SOURCE = os.path.join(ROOT, "branding/official/mathprime-logo.png")
WEB = os.path.join(ROOT, "apps/web/public")
MOBILE = os.path.join(ROOT, "apps/mobile/assets")
RES = os.path.join(ROOT, "apps/mobile/android/app/src/main/res")

BACKGROUND = (244, 248, 253)        # sampled from the logo's paper
LINE = (207, 224, 252)              # sampled grid line colour
GRID = [108, 292, 463, 626, 789, 960, 1144]  # grid line centres measured in the 1254 px source
PITCH = 171
LINE_WIDTH = 5
CONTENT_RADIUS = 668                # farthest logo mark (the ×) from the centre, in source pixels
SAFE = 33 / 108                     # Android adaptive icon: safe circle radius / canvas side
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def source():
    return Image.open(SOURCE).convert("RGB")


def resized(img, px):
    return img.resize((px, px), Image.LANCZOS)


def on_grid(logo, canvas, logo_px, feather=0.07):
    """The logo centred on a canvas of its own paper, grid extended at the same pitch."""
    scale = logo_px / logo.width
    offset = (canvas - logo_px) / 2
    out = Image.new("RGB", (canvas, canvas), BACKGROUND)
    draw = ImageDraw.Draw(out)
    lines = set(GRID)
    for k in range(1, 40):
        lines.add(GRID[0] - k * PITCH)
        lines.add(GRID[-1] + k * PITCH)
    width = max(1, round(LINE_WIDTH * scale))
    for x in lines:
        p = offset + x * scale
        if -width <= p <= canvas + width:
            draw.rectangle([p - width / 2, 0, p + width / 2, canvas], fill=LINE)
            draw.rectangle([0, p - width / 2, canvas, p + width / 2], fill=LINE)
    edge = max(1, int(logo_px * feather))
    ramp = np.minimum(np.arange(logo_px), np.arange(logo_px)[::-1]) / edge
    alpha = np.clip(np.minimum.outer(ramp, ramp), 0, 1)
    mask = Image.fromarray((alpha * 255).astype(np.uint8))
    out.paste(resized(logo, logo_px), (round(offset), round(offset)), mask)
    return out


def safe_logo_px(canvas, margin=0.97):
    """Largest logo size whose marks all stay inside the adaptive icon safe circle."""
    return int(SAFE * canvas * margin * 1254 / CONTENT_RADIUS)


def circle(img):
    px = img.width
    big = Image.new("L", (px * 4, px * 4), 0)
    ImageDraw.Draw(big).ellipse([0, 0, px * 4 - 1, px * 4 - 1], fill=255)
    out = img.convert("RGBA")
    out.putalpha(big.resize((px, px), Image.LANCZOS))
    return out


def rounded(img, radius=0.18):
    px = img.width
    big = Image.new("L", (px * 4, px * 4), 0)
    ImageDraw.Draw(big).rounded_rectangle([0, 0, px * 4 - 1, px * 4 - 1], radius=int(px * 4 * radius), fill=255)
    out = img.convert("RGBA")
    out.putalpha(big.resize((px, px), Image.LANCZOS))
    return out


def main():
    logo = source()
    # Web: favicon, touch icon, home logo.
    resized(logo, 48).save(os.path.join(WEB, "favicon.png"), optimize=True)
    resized(logo, 180).save(os.path.join(WEB, "apple-touch-icon.png"), optimize=True)
    for px in (192, 512):
        resized(logo, px).save(os.path.join(WEB, f"icon-{px}.png"), optimize=True)
    # Expo config: full icon, adaptive foreground with the logo inside the safe zone, in-app logo.
    resized(logo, 1024).save(os.path.join(MOBILE, "icon.png"), optimize=True)
    on_grid(logo, 1024, safe_logo_px(1024)).save(os.path.join(MOBILE, "adaptive-icon.png"), optimize=True)
    resized(logo, 256).save(os.path.join(MOBILE, "logo.png"), optimize=True)
    # Android native resources (the android/ folder is committed: no prebuild).
    for name, d in DENSITIES.items():
        folder = os.path.join(RES, f"mipmap-{name}")
        launcher, foreground = round(48 * d), round(108 * d)
        rounded(resized(logo, launcher)).save(os.path.join(folder, "ic_launcher.webp"), lossless=True)
        round_icon = on_grid(logo, foreground, safe_logo_px(foreground))
        # Legacy round icon: the same safe-zone composition, cropped to the 72dp visible circle.
        crop = round(18 * d)
        circle(round_icon.crop((crop, crop, foreground - crop, foreground - crop)).resize((launcher, launcher), Image.LANCZOS)).save(
            os.path.join(folder, "ic_launcher_round.webp"), lossless=True)
        on_grid(logo, foreground, safe_logo_px(foreground)).save(os.path.join(folder, "ic_launcher_foreground.webp"), lossless=True)
    # Splash: 160dp logo (xxhdpi pixels) on the paper colour.
    splash = os.path.join(RES, "drawable-xxhdpi")
    os.makedirs(splash, exist_ok=True)
    px = 160 * 3
    fade = Image.new("L", (px, px), 0)
    ImageDraw.Draw(fade).rounded_rectangle([px * 0.06, px * 0.06, px * 0.94, px * 0.94], radius=px * 0.1, fill=255)
    fade = fade.filter(ImageFilter.GaussianBlur(px * 0.03))
    tile = Image.new("RGB", (px, px), BACKGROUND)
    tile.paste(resized(logo, px), (0, 0), fade)
    tile.save(os.path.join(splash, "splashscreen_logo.png"), optimize=True)
    print("icons written")


if __name__ == "__main__":
    main()
