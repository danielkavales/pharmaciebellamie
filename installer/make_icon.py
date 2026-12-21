"""Génère l'icône de l'application (installer/assets/pharmacie.ico)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent / "assets" / "pharmacie.ico"
OUT.parent.mkdir(parents=True, exist_ok=True)


def draw(size: int) -> Image.Image:
    s = size * 4  # suréchantillonnage pour un rendu net
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))

    # Fond dégradé vert (comme l'application)
    grad = Image.new("RGBA", (s, s))
    gd = ImageDraw.Draw(grad)
    c1, c2 = (14, 130, 118), (6, 46, 40)
    for y in range(s):
        t = y / (s - 1)
        col = tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3)) + (255,)
        gd.line([(0, y), (s, y)], fill=col)
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=255)
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img)
    # Croix blanche (symbole pharmacie)
    w = int(s * 0.20)
    length = int(s * 0.60)
    c = s // 2
    r = int(w * 0.28)
    d.rounded_rectangle([c - w // 2, c - length // 2, c + w // 2, c + length // 2], radius=r, fill=(255, 255, 255, 255))
    d.rounded_rectangle([c - length // 2, c - w // 2, c + length // 2, c + w // 2], radius=r, fill=(255, 255, 255, 255))
    # Pastille ambre (accent de la marque)
    d.ellipse([int(s * 0.69), int(s * 0.18), int(s * 0.81), int(s * 0.30)], fill=(251, 191, 36, 255))
    return img.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    sizes = [16, 24, 32, 48, 64, 128, 256]
    imgs = [draw(x) for x in sizes]
    imgs[-1].save(OUT, format="ICO", sizes=[(x, x) for x in sizes])
    print("Icône créée :", OUT)
