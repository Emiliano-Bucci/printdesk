"""Esporta il set finale della variante consigliata in design/logo/export/.

PNG per src-tauri/icons (32, 128, 128@2x, 256, 512, 1024), icon.icns, icon.ico,
icon.svg e favicon (SVG e ICO). Fino a 32 px usa le versioni disegnate a mano (32 e 16), da 48 px
in su l'icona 1024. Poi copia il set con «HP» in src-tauri/icons/ e public/, e
ridisegna dall'icona 1024 le icone di Windows (Square*Logo.png, StoreLogo.png).

Uso (dopo genera.py; serve resvg-py + pillow, e iconutil di macOS):
    /tmp/ft/bin/pip install resvg-py pillow
    /tmp/ft/bin/python design/logo/sorgente/esporta.py
"""
from __future__ import annotations

import io
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import resvg_py
from PIL import Image

LOGO = Path(__file__).resolve().parent.parent
STEM = sys.argv[1] if len(sys.argv) > 1 else "01a-pronta-frontale"
OUT = LOGO / "export"


def png(svg_file: str, size: int) -> bytes:
    svg = (LOGO / svg_file).read_text(encoding="utf-8")
    return bytes(resvg_py.svg_to_bytes(svg_string=svg, width=size, height=size))


def source(size: int, hp: bool) -> str:
    """Il disegno giusto per la dimensione: a mano fino a 32 px."""
    suffix = "" if hp else "-senza-hp"
    if size <= 16:
        return f"{STEM}-16{suffix}.svg"
    if size <= 32:
        return f"{STEM}-32{suffix}.svg"
    return f"{STEM}-icona{suffix}.svg"


def export(dest: Path, hp: bool) -> list[str]:
    dest.mkdir(parents=True, exist_ok=True)
    written = []

    def put(name: str, data: bytes) -> None:
        (dest / name).write_bytes(data)
        written.append(str((dest / name).relative_to(LOGO)))

    shutil.copyfile(LOGO / source(1024, hp), dest / "icon.svg")
    written.append(str((dest / "icon.svg").relative_to(LOGO)))
    # I nomi di src-tauri/icons
    for name, size in (("32x32.png", 32), ("128x128.png", 128), ("128x128@2x.png", 256),
                       ("256x256.png", 256), ("512x512.png", 512), ("icon.png", 1024)):
        put(name, png(source(size, hp), size))

    # icns con iconutil
    with tempfile.TemporaryDirectory() as tmp:
        iconset = Path(tmp) / "icon.iconset"
        iconset.mkdir()
        for base in (16, 32, 128, 256, 512):
            (iconset / f"icon_{base}x{base}.png").write_bytes(png(source(base, hp), base))
            (iconset / f"icon_{base}x{base}@2x.png").write_bytes(png(source(base * 2, hp), base * 2))
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(dest / "icon.icns")], check=True)
        written.append(str((dest / "icon.icns").relative_to(LOGO)))

    def ico(name: str, sizes: list[int]) -> None:
        imgs = [Image.open(io.BytesIO(png(source(s, hp), s))).convert("RGBA") for s in sizes]
        imgs[-1].save(dest / name, format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])
        written.append(str((dest / name).relative_to(LOGO)))

    ico("icon.ico", [16, 24, 32, 48, 64, 256])

    # favicon: SVG disegnato sulla griglia 32, ICO 16+32+48
    shutil.copyfile(LOGO / source(32, hp), dest / "favicon.svg")
    written.append(str((dest / "favicon.svg").relative_to(LOGO)))
    ico("favicon.ico", [16, 32, 48])
    return written


# Le icone di Windows di Tauri: misure dai nomi, disegnate dall'icona 1024
WINDOWS_ICONS = {f"Square{s}x{s}Logo.png": s for s in (30, 44, 71, 89, 107, 142, 150, 284, 310)} | {"StoreLogo.png": 50}


def install(src: Path) -> list[str]:
    """Copia il set con «HP» nell'app: src-tauri/icons/ e public/."""
    repo = LOGO.parent.parent
    icons, public = repo / "src-tauri" / "icons", repo / "public"
    written = []
    for name in ("32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.icns", "icon.ico"):
        shutil.copyfile(src / name, icons / name)
        written.append(str((icons / name).relative_to(repo)))
    for name, size in WINDOWS_ICONS.items():
        (icons / name).write_bytes(png(source(size, True), size))
        written.append(str((icons / name).relative_to(repo)))
    for name in ("favicon.svg", "favicon.ico"):
        shutil.copyfile(src / name, public / name)
        written.append(str((public / name).relative_to(repo)))
    return written


if __name__ == "__main__":
    out = export(OUT, hp=True) + export(OUT / "senza-hp", hp=False) + install(OUT)
    print("\n".join(out))
