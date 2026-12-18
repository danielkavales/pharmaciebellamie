# -*- coding: utf-8 -*-
import os
import re
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm, mm
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Image, Table, TableStyle,
    PageBreak, KeepTogether, ListFlowable, ListItem,
)
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_JUSTIFY

BASE = os.path.dirname(os.path.abspath(__file__))

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
FONT_DIR = "C:/Windows/Fonts"
pdfmetrics.registerFont(TTFont("Arial", os.path.join(FONT_DIR, "arial.ttf")))
pdfmetrics.registerFont(TTFont("Arial-Bold", os.path.join(FONT_DIR, "arialbd.ttf")))
pdfmetrics.registerFont(TTFont("Arial-Italic", os.path.join(FONT_DIR, "ariali.ttf")))
pdfmetrics.registerFont(TTFont("Arial-BoldItalic", os.path.join(FONT_DIR, "arialbi.ttf")))
from reportlab.lib.fonts import addMapping
addMapping("Arial", 0, 0, "Arial")
addMapping("Arial", 1, 0, "Arial-Bold")
addMapping("Arial", 0, 1, "Arial-Italic")
addMapping("Arial", 1, 1, "Arial-BoldItalic")
SHOTS = os.path.join(BASE, "screenshots")
OUT = os.path.join(BASE, "MANUEL_UTILISATION.pdf")

# Screenshot to insert after a given section number (## N. Title)
SHOTS_BY_SECTION = {
    1: [],
    2: [],
    3: ["01-dashboard.png"],
    4: ["02-pos.png"],
    5: ["03-sales.png", "04-invoices.png"],
    6: ["05-products.png"],
    7: ["06-stock.png"],
    8: ["07-purchases.png", "08-suppliers.png"],
    9: ["09-cash.png"],
    10: ["10-reports.png"],
    11: ["11-users.png", "12-settings.png"],
    12: [],
    13: [],
    14: [],
}

doc = SimpleDocTemplate(
    OUT, pagesize=A4,
    leftMargin=2*cm, rightMargin=2*cm,
    topMargin=2*cm, bottomMargin=2*cm,
    title="Manuel d'utilisation - PHARMACIE BELLAMIE",
    author="Daniel Kavale",
)

styles = getSampleStyleSheet()
title_style = ParagraphStyle("Title", parent=styles["Title"], fontName="Arial", fontSize=22, leading=26,
                            spaceAfter=6, textColor=colors.HexColor("#0f766e"), alignment=TA_CENTER)
subtitle_style = ParagraphStyle("Subtitle", parent=styles["Normal"], fontName="Arial", fontSize=12, leading=15,
                               spaceAfter=4, textColor=colors.HexColor("#555555"), alignment=TA_CENTER)
h1_style = ParagraphStyle("H1", parent=styles["Heading1"], fontName="Arial", fontSize=16, leading=20,
                          spaceBefore=14, spaceAfter=6, textColor=colors.HexColor("#0f766e"))
h2_style = ParagraphStyle("H2", parent=styles["Heading2"], fontName="Arial", fontSize=13, leading=16,
                          spaceBefore=10, spaceAfter=4, textColor=colors.HexColor("#1f2937"))
body_style = ParagraphStyle("Body", parent=styles["Normal"], fontName="Arial", fontSize=10.5, leading=14,
                            spaceAfter=6, alignment=TA_JUSTIFY)
bullet_style = ParagraphStyle("Bullet", parent=body_style, fontName="Arial", leftIndent=14, bulletIndent=4,
                              spaceAfter=3)
small_style = ParagraphStyle("Small", parent=styles["Normal"], fontName="Arial", fontSize=9, leading=11,
                             textColor=colors.HexColor("#6b7280"), alignment=TA_CENTER, spaceAfter=10)
caption_style = ParagraphStyle("Caption", parent=styles["Normal"], fontName="Arial-Italic", fontSize=9, leading=11,
                              textColor=colors.HexColor("#6b7280"), alignment=TA_CENTER,
                              spaceAfter=12, spaceBefore=2)

story = []

# Title page
story.append(Spacer(1, 3*cm))
story.append(Paragraph("PHARMACIE BELLAMIE", title_style))
story.append(Paragraph("Manuel d'utilisation", ParagraphStyle("t2", parent=title_style, fontSize=16, textColor=colors.HexColor("#374151"))))
story.append(Spacer(1, 0.5*cm))
story.append(Paragraph("Gestion pharmaceutique — ventes, stocks, achats, caisse, rapports", subtitle_style))
story.append(Spacer(1, 1*cm))
story.append(Paragraph("Version 1.0.0", small_style))
story.append(Paragraph("Développé par Daniel Kavale", small_style))
story.append(Paragraph("Téléphone : +243 972 050 606 — E-mail : danielkavales@gmail.com", small_style))
story.append(PageBreak())

# Parse markdown
md_path = os.path.join(BASE, "MANUEL_UTILISATION.md")
with open(md_path, encoding="utf-8") as f:
    lines = f.read().splitlines()

def inline(text):
    # bold **x**
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    # italic *x*
    text = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"<i>\1</i>", text)
    # code `x`
    text = re.sub(r"`([^`]+)`", r"<font name='Courier' size='9'>\1</font>", text)
    # links [text](url)
    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r"\1", text)
    return text

def flush_paragraph(buf):
    if not buf:
        return
    text = " ".join(b.strip() for b in buf).strip()
    if text:
        story.append(Paragraph(inline(text), body_style))
    buf.clear()

def render_table(rows):
    # rows: list of list of strings
    data = [[Paragraph(inline(c.strip()), body_style) for c in r] for r in rows]
    t = Table(data, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f766e")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, 0), (-1, -1), "Arial"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#d1d5db")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f3f4f6")]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    story.append(t)
    story.append(Spacer(1, 6))

i = 0
para_buf = []
table_buf = []
current_section = None

while i < len(lines):
    line = lines[i]
    stripped = line.strip()

    # Table row
    if stripped.startswith("|"):
        # collect
        table_buf.append(stripped)
        i += 1
        continue
    else:
        if table_buf:
            # parse table
            rows = []
            for r in table_buf:
                cells = [c for c in r.strip().strip("|").split("|")]
                if all(re.fullmatch(r"[-: ]+", c.strip()) for c in cells):
                    continue
                rows.append(cells)
            if rows:
                render_table(rows)
            table_buf = []

    if stripped == "":
        flush_paragraph(para_buf)
        i += 1
        continue

    # Heading
    m = re.match(r"^(#{1,2})\s+(.*)$", stripped)
    if m:
        flush_paragraph(para_buf)
        level = len(m.group(1))
        text = m.group(2).strip()
        # detect section number
        sm = re.match(r"^(\d+)\.\s", text)
        if level == 1:
            story.append(Paragraph(inline(text), h1_style))
        else:
            story.append(Paragraph(inline(text), h2_style))
            if sm:
                current_section = int(sm.group(1))
                # insert screenshots
                for shot in SHOTS_BY_SECTION.get(current_section, []):
                    path = os.path.join(SHOTS, shot)
                    if os.path.exists(path):
                        story.append(Spacer(1, 4))
                        # scale image
                        from PIL import Image as PILImage
                        with PILImage.open(path) as im:
                            w, h = im.size
                        usable_w = A4[0] - 4*cm
                        max_h = 13*cm
                        scale = min(usable_w / w, max_h / h)
                        iw = w * scale
                        ih = h * scale
                        story.append(Image(path, width=iw, height=ih))
                        story.append(Paragraph(f"Capture d'écran : {shot}", caption_style))
        i += 1
        continue

    # Bullet
    if stripped.startswith("- "):
        flush_paragraph(para_buf)
        text = stripped[2:]
        story.append(Paragraph("• " + inline(text), bullet_style))
        i += 1
        continue

    # Numbered list
    nm = re.match(r"^(\d+)\.\s+(.*)$", stripped)
    if nm:
        flush_paragraph(para_buf)
        text = nm.group(2)
        story.append(Paragraph(f"{nm.group(1)}. " + inline(text), bullet_style))
        i += 1
        continue

    para_buf.append(stripped)
    i += 1

# flush remaining
if table_buf:
    rows = []
    for r in table_buf:
        cells = [c for c in r.strip().strip("|").split("|")]
        if all(re.fullmatch(r"[-: ]+", c.strip()) for c in cells):
            continue
        rows.append(cells)
    if rows:
        render_table(rows)

flush_paragraph(para_buf)

# Footer page numbers
def add_page_number(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#6b7280"))
    canvas.drawCentredString(A4[0]/2, 1.2*cm, f"PHARMACIE BELLAMIE — Manuel d'utilisation v1.0.0 — Page {doc.page}")
    canvas.restoreState()

doc.build(story, onFirstPage=add_page_number, onLaterPages=add_page_number)
print("PDF written to", OUT)
print("Size:", os.path.getsize(OUT), "bytes")
