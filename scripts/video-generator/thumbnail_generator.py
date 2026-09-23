"""
YouTube Thumbnail Generator for System Design Videos.
Creates vibrant, high-contrast, clickable 1280x720 thumbnails.
"""
import os
from typing import Optional
from PIL import Image, ImageDraw, ImageFont

from models import ProblemData
from slide_renderer import get_font, wrap_text

BG_TOP = (10, 14, 26)
BG_BOTTOM = (15, 23, 42)
COLOR_CYAN = (56, 189, 248)
COLOR_PURPLE = (129, 140, 248)
COLOR_AMBER = (251, 191, 36)
COLOR_WHITE = (248, 250, 252)
COLOR_GREEN = (52, 211, 153)


def generate_thumbnail(problem: ProblemData, output_path: str):
    """Generates a 1280x720 YouTube Thumbnail."""
    width, height = 1280, 720
    img = Image.new("RGB", (width, height), BG_TOP)
    draw = ImageDraw.Draw(img)

    # Vertical gradient
    for y in range(height):
        ratio = y / height
        r = int(BG_TOP[0] * (1 - ratio) + BG_BOTTOM[0] * ratio)
        g = int(BG_TOP[1] * (1 - ratio) + BG_BOTTOM[1] * ratio)
        b = int(BG_TOP[2] * (1 - ratio) + BG_BOTTOM[2] * ratio)
        draw.line([(0, y), (width, y)], fill=(r, g, b))

    # Outer Glowing Border
    draw.rounded_rectangle([20, 20, width - 20, height - 20], radius=24, outline=COLOR_CYAN, width=3)

    # Top Pill: SYSTEM DESIGN DEEP DIVE
    font_top = get_font("sans-bold", 18)
    draw.rounded_rectangle([60, 50, 360, 92], radius=20, fill=(30, 41, 59), outline=COLOR_PURPLE, width=2)
    draw.text((80, 60), "SYSTEM DESIGN DEEP DIVE", fill=COLOR_PURPLE, font=font_top)

    # Top Right Pill: Target Level / Difficulty
    diff_text = f"{problem.difficulty.upper()} LEVEL"
    font_diff = get_font("sans-bold", 18)
    dw = int(draw.textlength(diff_text, font=font_diff)) + 40
    draw.rounded_rectangle([width - 60 - dw, 50, width - 60, 92], radius=20, fill=(30, 41, 59), outline=COLOR_AMBER, width=2)
    draw.text((width - 40 - dw, 60), diff_text, fill=COLOR_AMBER, font=font_diff)

    # Main Hero Title
    font_hero = get_font("sans-bold", 54)
    clean_title = problem.title
    if "(" in clean_title:
        clean_title = clean_title.split("(")[0].strip()

    wrapped = wrap_text(clean_title, 26)
    ty = 135
    for line in wrapped[:3]:
        draw.text((60, ty), line, fill=COLOR_WHITE, font=font_hero)
        ty += 68

    # Subtitle / Teaser Card
    card_y1 = ty + 20
    card_y2 = card_y1 + 175
    draw.rounded_rectangle([60, card_y1, width - 60, card_y2], radius=16, fill=(22, 31, 48), outline=(42, 55, 77), width=2)
    draw.line([(80, card_y1 + 2), (width - 80, card_y1 + 2)], fill=COLOR_GREEN, width=3)

    # Key highlight bullet points inside card
    font_bullet = get_font("sans-bold", 24)
    draw.text((90, card_y1 + 25), "⚡ Architecture & Caching Strategy", fill=COLOR_CYAN, font=font_bullet)
    draw.text((90, card_y1 + 68), "⚡ Scalable Data Models & Schemas", fill=COLOR_GREEN, font=font_bullet)
    draw.text((90, card_y1 + 112), "⚡ Senior Interview Trade-Offs & Probes", fill=COLOR_AMBER, font=font_bullet)

    # Bottom Companies Tag Row
    if problem.companies:
        font_comp = get_font("sans-bold", 18)
        px = 60
        py = height - 85
        draw.text((px, py + 8), "Companies:", fill=(148, 163, 184), font=font_comp)
        px += 130
        for comp in problem.companies[:5]:
            tw = int(draw.textlength(comp, font=font_comp)) + 26
            draw.rounded_rectangle([px, py, px + tw, py + 38], radius=19, fill=(30, 41, 59), outline=COLOR_CYAN, width=1)
            draw.text((px + 13, py + 8), comp, fill=COLOR_WHITE, font=font_comp)
            px += tw + 14

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    img.save(output_path, "PNG", quality=95)
    print(f"Generated thumbnail: {output_path}")
