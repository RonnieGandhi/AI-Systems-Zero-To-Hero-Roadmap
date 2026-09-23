"""
High-Resolution 1080p (1920x1080) Slide Rendering Engine.
Generates modern, sleek, dark-themed educational slides for system design videos.
"""
import os
import textwrap
from typing import Tuple, List, Dict, Any, Optional
from PIL import Image, ImageDraw, ImageFont

from models import SlideVisualConfig, Scene, Storyboard

# ─── Color Palette (Dark Theme / Glassmorphism) ─────────────────────────
BG_COLOR_TOP = (11, 15, 25)       # #0B0F19
BG_COLOR_BOTTOM = (14, 20, 36)    # #0E1424
PANEL_BG = (22, 31, 48)           # #161F30
PANEL_BORDER = (42, 55, 77)       # #2A374D
PANEL_BG_ALT = (17, 24, 39)       # #111827

COLOR_WHITE = (248, 250, 252)     # #F8FAFC
COLOR_SUBTITLE = (148, 163, 184)  # #94A3B8
COLOR_BODY = (226, 232, 240)      # #E2E8F0
COLOR_MUTED = (100, 116, 139)     # #64748B

COLOR_CYAN = (56, 189, 248)       # #38BDF8 (Primary Accent)
COLOR_PURPLE = (129, 140, 248)    # #818CF8 (Secondary Accent)
COLOR_GREEN = (52, 211, 153)      # #34D399 (Success / Metrics)
COLOR_AMBER = (251, 191, 36)      # #FBBF24 (Highlights / Staff)
COLOR_RED = (248, 113, 113)       # #F87171 (Alerts / Faults)


def get_font(name: str, size: int) -> ImageFont.FreeTypeFont:
    """Load font with system fallback."""
    font_paths = {
        "sans-bold": [
            "/System/Library/Fonts/Helvetica.ttc",
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
        ],
        "sans": [
            "/System/Library/Fonts/Helvetica.ttc",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
        ],
        "mono": [
            "/System/Library/Fonts/Menlo.ttc",
            "/System/Library/Fonts/SFNSMono.ttf",
            "/System/Library/Fonts/Supplemental/Courier New.ttf",
        ],
    }

    candidates = font_paths.get(name, font_paths["sans"])
    for path in candidates:
        if os.path.exists(path):
            try:
                # Handle font collection index for TTC
                index = 1 if "Helvetica.ttc" in path and name == "sans-bold" else 0
                return ImageFont.truetype(path, size, index=index)
            except Exception:
                try:
                    return ImageFont.truetype(path, size)
                except Exception:
                    continue

    return ImageFont.load_default()


def create_base_canvas(width: int = 1920, height: int = 1080) -> Tuple[Image.Image, ImageDraw.ImageDraw]:
    """Creates a base image with a subtle dark vertical gradient."""
    img = Image.new("RGB", (width, height), BG_COLOR_TOP)
    draw = ImageDraw.Draw(img)

    # Vertical subtle gradient
    for y in range(height):
        ratio = y / height
        r = int(BG_COLOR_TOP[0] * (1 - ratio) + BG_COLOR_BOTTOM[0] * ratio)
        g = int(BG_COLOR_TOP[1] * (1 - ratio) + BG_COLOR_BOTTOM[1] * ratio)
        b = int(BG_COLOR_TOP[2] * (1 - ratio) + BG_COLOR_BOTTOM[2] * ratio)
        draw.line([(0, y), (width, y)], fill=(r, g, b))

    return img, draw


def draw_header(
    draw: ImageDraw.ImageDraw,
    header_tag: str,
    title: str,
    subtitle: Optional[str] = None,
    badge: Optional[str] = None,
    progress_ratio: float = 0.0,
    width: int = 1920,
):
    """Draws consistent top bar and header section."""
    # Top Tag
    font_tag = get_font("sans-bold", 18)
    draw.text((80, 50), header_tag.upper(), fill=COLOR_CYAN, font=font_tag)

    # Top Brand Right
    font_brand = get_font("sans-bold", 18)
    brand_text = "THE DESIGN ROUND | SYSTEM DESIGN"
    draw.text((width - 450, 50), brand_text, fill=COLOR_MUTED, font=font_brand)

    # Main Title
    font_title = get_font("sans-bold", 44)
    draw.text((80, 85), title, fill=COLOR_WHITE, font=font_title)

    # Subtitle
    if subtitle:
        font_sub = get_font("sans", 22)
        draw.text((80, 142), subtitle, fill=COLOR_SUBTITLE, font=font_sub)

    # Optional Badge on top right
    if badge:
        font_badge = get_font("sans-bold", 16)
        badge_w = int(draw.textlength(badge, font=font_badge)) + 24
        bx = width - 80 - badge_w
        by = 85
        draw.rounded_rectangle([bx, by, bx + badge_w, by + 36], radius=18, fill=(30, 41, 59), outline=COLOR_PURPLE, width=1)
        draw.text((bx + 12, by + 8), badge, fill=COLOR_PURPLE, font=font_badge)

    # Top divider line
    draw.line([(80, 185), (width - 80, 185)], fill=PANEL_BORDER, width=1)


def draw_footer_progress(
    draw: ImageDraw.ImageDraw,
    current_index: int,
    total_scenes: int,
    chapter_title: str,
    width: int = 1920,
    height: int = 1080,
):
    """Draws bottom chapter indicator and progress bar."""
    font_footer = get_font("sans", 16)
    footer_text = f"Chapter {current_index} of {total_scenes}  •  {chapter_title}"
    draw.text((80, height - 55), footer_text, fill=COLOR_MUTED, font=font_footer)

    # Progress bar background
    bar_y = height - 16
    draw.line([(0, bar_y), (width, bar_y)], fill=(20, 28, 44), width=6)

    # Active progress
    if total_scenes > 0:
        progress_w = int(width * (current_index / total_scenes))
        draw.line([(0, bar_y), (progress_w, bar_y)], fill=COLOR_CYAN, width=6)


def wrap_text(text: str, max_chars: int) -> List[str]:
    """Wraps text into lines."""
    return textwrap.wrap(text, width=max_chars)


# ─── Slide Renderers ───────────────────────────────────────────────────

def render_title_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders the main title card with company pills and highlight box."""
    # Big glowing box in center
    cx1, cy1, cx2, cy2 = 80, 220, 1840, 960
    draw.rounded_rectangle([cx1, cy1, cx2, cy2], radius=16, fill=PANEL_BG, outline=PANEL_BORDER, width=2)

    # Inner Glow Line
    draw.line([(cx1 + 20, cy1 + 2), (cx2 - 20, cy1 + 2)], fill=COLOR_CYAN, width=3)

    # Main Hero Title
    font_hero = get_font("sans-bold", 64)
    wrapped_title = wrap_text(config.title, 40)
    ty = cy1 + 80
    for line in wrapped_title:
        draw.text((cx1 + 80, ty), line, fill=COLOR_WHITE, font=font_hero)
        ty += 78

    # Subtitle / Target Level
    if config.subtitle:
        font_sub = get_font("sans", 28)
        draw.text((cx1 + 80, ty + 10), config.subtitle, fill=COLOR_CYAN, font=font_sub)
        ty += 60

    # Companies pill row
    if config.companies:
        font_pill = get_font("sans-bold", 18)
        px = cx1 + 80
        py = ty + 30
        draw.text((px, py + 6), "Asked by:", fill=COLOR_MUTED, font=font_pill)
        px += 110
        for comp in config.companies:
            tw = int(draw.textlength(comp, font=font_pill)) + 24
            draw.rounded_rectangle([px, py, px + tw, py + 36], radius=18, fill=(30, 41, 59), outline=COLOR_CYAN, width=1)
            draw.text((px + 12, py + 8), comp, fill=COLOR_WHITE, font=font_pill)
            px += tw + 16

    # Bottom Teaser Callout
    if config.highlight_text:
        hx1, hy1, hx2, hy2 = cx1 + 80, cy2 - 190, cx2 - 80, cy2 - 60
        draw.rounded_rectangle([hx1, hy1, hx2, hy2], radius=12, fill=(15, 23, 42), outline=COLOR_PURPLE, width=1)
        font_callout_title = get_font("sans-bold", 20)
        draw.text((hx1 + 30, hy1 + 20), "KEY INTERVIEW FOCUS & BOTTLENECK", fill=COLOR_AMBER, font=font_callout_title)
        font_callout_body = get_font("sans", 20)
        lines = wrap_text(config.highlight_text, 100)
        for idx, line in enumerate(lines[:2]):
            draw.text((hx1 + 30, hy1 + 55 + (idx * 28)), line, fill=COLOR_BODY, font=font_callout_body)


def render_requirements_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders dual-column requirements (Functional vs Non-Functional)."""
    col_w = 860
    col_h = 760
    y_start = 220

    groups = config.bullet_groups or []
    for idx, group in enumerate(groups[:2]):
        x1 = 80 + idx * (col_w + 40)
        y1 = y_start
        x2 = x1 + col_w
        y2 = y1 + col_h

        draw.rounded_rectangle([x1, y1, x2, y2], radius=16, fill=PANEL_BG, outline=PANEL_BORDER, width=2)
        
        # Column Top Accent Line
        accent = COLOR_CYAN if idx == 0 else COLOR_PURPLE
        draw.line([(x1 + 20, y1 + 2), (x2 - 20, y1 + 2)], fill=accent, width=3)

        # Column Header
        font_col_title = get_font("sans-bold", 30)
        draw.text((x1 + 40, y1 + 35), group.get("category", "Requirements"), fill=COLOR_WHITE, font=font_col_title)
        draw.line([(x1 + 40, y1 + 80), (x2 - 40, y1 + 80)], fill=PANEL_BORDER, width=1)

        # Bullets
        items = group.get("items", [])
        by = y1 + 110
        font_bullet = get_font("sans", 22)
        for item in items[:6]:
            draw.text((x1 + 40, by), "✦", fill=accent, font=font_bullet)
            wrapped = wrap_text(item, 52)
            for w_idx, line in enumerate(wrapped[:3]):
                draw.text((x1 + 75, by + (w_idx * 30)), line, fill=COLOR_BODY, font=font_bullet)
            by += max(len(wrapped[:3]) * 30 + 20, 55)


def render_capacity_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders back-of-the-envelope capacity estimations table."""
    cx1, cy1, cx2, cy2 = 80, 220, 1840, 960
    draw.rounded_rectangle([cx1, cy1, cx2, cy2], radius=16, fill=PANEL_BG, outline=PANEL_BORDER, width=2)
    draw.line([(cx1 + 20, cy1 + 2), (cx2 - 20, cy1 + 2)], fill=COLOR_GREEN, width=3)

    # Table Header Row
    th_y = cy1 + 30
    draw.rounded_rectangle([cx1 + 30, th_y, cx2 - 30, th_y + 55], radius=8, fill=(30, 41, 59))
    font_th = get_font("sans-bold", 22)
    draw.text((cx1 + 60, th_y + 14), "METRIC", fill=COLOR_CYAN, font=font_th)
    draw.text((cx1 + 550, th_y + 14), "ASSUMPTION / FORMULA", fill=COLOR_SUBTITLE, font=font_th)
    draw.text((cx1 + 1300, th_y + 14), "ESTIMATED VALUE", fill=COLOR_GREEN, font=font_th)

    # Table Rows
    rows = config.capacity_rows or []
    font_td = get_font("sans", 20)
    font_val = get_font("sans-bold", 20)
    row_y = th_y + 70
    for idx, r in enumerate(rows[:8]):
        bg = (17, 24, 39) if idx % 2 == 0 else (22, 31, 48)
        draw.rounded_rectangle([cx1 + 30, row_y, cx2 - 30, row_y + 52], radius=6, fill=bg)
        
        draw.text((cx1 + 60, row_y + 14), r.get("metric", "")[:40], fill=COLOR_WHITE, font=font_td)
        draw.text((cx1 + 550, row_y + 14), r.get("calc", "")[:60], fill=COLOR_SUBTITLE, font=font_td)
        draw.text((cx1 + 1300, row_y + 14), r.get("val", "")[:35], fill=COLOR_GREEN, font=font_val)
        row_y += 62


def render_architecture_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders ASCII Architecture diagram with monospace typography and highlights."""
    cx1, cy1, cx2, cy2 = 80, 220, 1840, 960
    draw.rounded_rectangle([cx1, cy1, cx2, cy2], radius=16, fill=PANEL_BG_ALT, outline=PANEL_BORDER, width=2)
    draw.line([(cx1 + 20, cy1 + 2), (cx2 - 20, cy1 + 2)], fill=COLOR_CYAN, width=3)

    raw_ascii = (config.ascii_diagram or "").strip()
    if raw_ascii:
        lines = raw_ascii.split("\n")
        # Scale font according to diagram line length
        max_line_len = max(len(l) for l in lines) if lines else 60
        font_size = 18 if max_line_len < 70 and len(lines) < 32 else (15 if max_line_len < 90 else 13)
        font_mono = get_font("mono", font_size)

        dy = cy1 + 30
        line_height = font_size + 4
        
        # Center horizontally
        sample_w = int(draw.textlength("A" * max_line_len, font=font_mono))
        start_x = max(cx1 + 40, (1920 - sample_w) // 2)

        for line in lines[:34]:
            # Highlight component boxes vs connecting arrows
            color = COLOR_CYAN if any(c in line for c in ["┌", "┐", "└", "┘", "│", "─", "▼", "◄", "►", "▲"]) else COLOR_BODY
            if "←" in line or "→" in line or "Note" in line:
                color = COLOR_AMBER
            draw.text((start_x, dy), line, fill=color, font=font_mono)
            dy += line_height

    # Highlight footer badge
    if config.highlight_text:
        hx1, hy1, hx2, hy2 = cx1 + 30, cy2 - 70, cx2 - 30, cy2 - 20
        draw.rounded_rectangle([hx1, hy1, hx2, hy2], radius=8, fill=(15, 23, 42), outline=COLOR_PURPLE, width=1)
        font_foot = get_font("sans-bold", 18)
        draw.text((hx1 + 24, hy1 + 14), f"KEY PATTERNS: {config.highlight_text}", fill=COLOR_AMBER, font=font_foot)


def render_component_cards_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders 4 component cards in a 2x2 grid."""
    cards = config.cards or []
    card_w = 860
    card_h = 360

    positions = [
        (80, 220),
        (980, 220),
        (80, 605),
        (980, 605),
    ]

    colors = [COLOR_CYAN, COLOR_PURPLE, COLOR_GREEN, COLOR_AMBER]

    for idx, card in enumerate(cards[:4]):
        x1, y1 = positions[idx]
        x2 = x1 + card_w
        y2 = y1 + card_h
        accent = colors[idx % len(colors)]

        draw.rounded_rectangle([x1, y1, x2, y2], radius=14, fill=PANEL_BG, outline=PANEL_BORDER, width=2)
        draw.line([(x1 + 16, y1 + 2), (x2 - 16, y1 + 2)], fill=accent, width=3)

        # Card Title
        font_c_title = get_font("sans-bold", 26)
        draw.text((x1 + 30, y1 + 25), card.get("name", f"Component {idx+1}")[:42], fill=COLOR_WHITE, font=font_c_title)
        draw.line([(x1 + 30, y1 + 65), (x2 - 30, y1 + 65)], fill=PANEL_BORDER, width=1)

        # Summary
        font_summary = get_font("sans", 20)
        summary = card.get("summary", "")
        wrapped_sum = wrap_text(summary, 56)
        sy = y1 + 80
        for line in wrapped_sum[:2]:
            draw.text((x1 + 30, sy), line, fill=COLOR_BODY, font=font_summary)
            sy += 28

        # Bullet details
        details = card.get("details", [])
        dy = sy + 15
        font_det = get_font("sans", 18)
        for d in details[:3]:
            wrapped_d = wrap_text(d, 52)
            draw.text((x1 + 30, dy), "•", fill=accent, font=font_det)
            for w_line in wrapped_d[:2]:
                draw.text((x1 + 55, dy), w_line, fill=COLOR_SUBTITLE, font=font_det)
                dy += 24
            dy += 4


def render_code_schema_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders SQL/Code schema on left, architectural takeaways on right."""
    col_w = 860
    col_h = 740
    y1 = 220
    y2 = y1 + col_h

    # Left: Code Block
    lx1, lx2 = 80, 80 + col_w
    draw.rounded_rectangle([lx1, y1, lx2, y2], radius=16, fill=PANEL_BG_ALT, outline=PANEL_BORDER, width=2)
    draw.line([(lx1 + 20, y1 + 2), (lx2 - 20, y1 + 2)], fill=COLOR_CYAN, width=3)

    font_code_header = get_font("sans-bold", 22)
    draw.text((lx1 + 30, y1 + 25), f"SCHEMA / PAYLOAD ({config.code_lang or 'SQL'})", fill=COLOR_CYAN, font=font_code_header)
    draw.line([(lx1 + 30, y1 + 60), (lx2 - 30, y1 + 60)], fill=PANEL_BORDER, width=1)

    code_text = (config.code or "").strip()
    font_mono = get_font("mono", 17)
    cy = y1 + 80
    for line in code_text.split("\n")[:24]:
        draw.text((lx1 + 30, cy), line[:60], fill=COLOR_BODY, font=font_mono)
        cy += 24

    # Right: Cards
    rx1, rx2 = 980, 980 + col_w
    draw.rounded_rectangle([rx1, y1, rx2, y2], radius=16, fill=PANEL_BG, outline=PANEL_BORDER, width=2)
    draw.line([(rx1 + 20, y1 + 2), (rx2 - 20, y1 + 2)], fill=COLOR_PURPLE, width=3)

    font_r_header = get_font("sans-bold", 24)
    draw.text((rx1 + 30, y1 + 25), "Data Access & Partitioning Rationale", fill=COLOR_WHITE, font=font_r_header)
    draw.line([(rx1 + 30, y1 + 60), (rx2 - 30, y1 + 60)], fill=PANEL_BORDER, width=1)

    cards = config.cards or []
    ry = y1 + 85
    for c in cards[:3]:
        draw.rounded_rectangle([rx1 + 30, ry, rx2 - 30, ry + 180], radius=10, fill=(15, 23, 42), outline=PANEL_BORDER, width=1)
        font_c_name = get_font("sans-bold", 20)
        draw.text((rx1 + 50, ry + 18), c.get("name", ""), fill=COLOR_AMBER, font=font_c_name)
        font_c_sum = get_font("sans", 18)
        wrapped = wrap_text(c.get("summary", ""), 50)
        for idx, line in enumerate(wrapped[:4]):
            draw.text((rx1 + 50, ry + 55 + (idx * 26)), line, fill=COLOR_BODY, font=font_c_sum)
        ry += 205


def render_probes_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders Senior/Staff interview probes and trade-offs."""
    cx1, cy1, cx2, cy2 = 80, 220, 1840, 960
    draw.rounded_rectangle([cx1, cy1, cx2, cy2], radius=16, fill=PANEL_BG, outline=PANEL_BORDER, width=2)
    draw.line([(cx1 + 20, cy1 + 2), (cx2 - 20, cy1 + 2)], fill=COLOR_AMBER, width=3)

    cards = config.cards or []
    qy = cy1 + 35
    for idx, card in enumerate(cards[:2]):
        q_box_y2 = qy + 310
        draw.rounded_rectangle([cx1 + 40, qy, cx2 - 40, q_box_y2], radius=12, fill=(15, 23, 42), outline=PANEL_BORDER, width=1)
        
        # Level Badge
        level = card.get("level", "SENIOR")
        font_level = get_font("sans-bold", 15)
        draw.rounded_rectangle([cx1 + 65, qy + 20, cx1 + 180, qy + 52], radius=16, fill=(30, 41, 59), outline=COLOR_AMBER, width=1)
        draw.text((cx1 + 80, qy + 26), f"{level} PROBE", fill=COLOR_AMBER, font=font_level)

        # Question
        font_q = get_font("sans-bold", 24)
        q_text = card.get("question", "")
        wrapped_q = wrap_text(q_text, 70)
        for w_idx, line in enumerate(wrapped_q[:2]):
            draw.text((cx1 + 200, qy + 22 + (w_idx * 30)), line, fill=COLOR_WHITE, font=font_q)

        draw.line([(cx1 + 65, qy + 85), (cx2 - 65, qy + 85)], fill=PANEL_BORDER, width=1)

        # Answer
        font_ans = get_font("sans", 20)
        ans_text = card.get("answer", "")
        wrapped_ans = wrap_text(ans_text, 88)
        ay = qy + 105
        for line in wrapped_ans[:5]:
            draw.text((cx1 + 65, ay), line, fill=COLOR_BODY, font=font_ans)
            ay += 28

        qy += 340


def render_summary_slide(config: SlideVisualConfig, img: Image.Image, draw: ImageDraw.ImageDraw):
    """Renders the summary checklist slide."""
    cx1, cy1, cx2, cy2 = 80, 220, 1840, 960
    draw.rounded_rectangle([cx1, cy1, cx2, cy2], radius=16, fill=PANEL_BG, outline=PANEL_BORDER, width=2)
    draw.line([(cx1 + 20, cy1 + 2), (cx2 - 20, cy1 + 2)], fill=COLOR_CYAN, width=3)

    groups = config.bullet_groups or []
    col_w = 820
    for idx, group in enumerate(groups[:2]):
        gx1 = cx1 + 40 + (idx * (col_w + 40))
        gx2 = gx1 + col_w
        gy1 = cy1 + 35
        gy2 = cy2 - 40

        draw.rounded_rectangle([gx1, gy1, gx2, gy2], radius=12, fill=(15, 23, 42), outline=PANEL_BORDER, width=1)

        accent = COLOR_CYAN if idx == 0 else COLOR_AMBER
        font_g_title = get_font("sans-bold", 26)
        draw.text((gx1 + 30, gy1 + 25), group.get("category", ""), fill=accent, font=font_g_title)
        draw.line([(gx1 + 30, gy1 + 65), (gx2 - 30, gy1 + 65)], fill=PANEL_BORDER, width=1)

        items = group.get("items", [])
        by = gy1 + 95
        font_item = get_font("sans", 20)
        for item in items[:5]:
            draw.text((gx1 + 30, by), "✓", fill=COLOR_GREEN, font=font_item)
            wrapped = wrap_text(item, 50)
            for w_idx, line in enumerate(wrapped[:3]):
                draw.text((gx1 + 65, by + (w_idx * 28)), line, fill=COLOR_BODY, font=font_item)
            by += max(len(wrapped[:3]) * 28 + 24, 60)


def render_scene_slide(scene: Scene, scene_index: int, total_scenes: int, output_path: str):
    """Renders a complete 1080p slide image for a given scene."""
    img, draw = create_base_canvas(1920, 1080)
    config = scene.visual_config

    # Draw header and footer
    draw_header(
        draw=draw,
        header_tag=config.header_tag,
        title=config.title,
        subtitle=config.subtitle,
        badge=config.badge,
        progress_ratio=(scene_index / total_scenes) if total_scenes else 0.0,
    )
    draw_footer_progress(
        draw=draw,
        current_index=scene_index,
        total_scenes=total_scenes,
        chapter_title=scene.chapter_title,
    )

    # Dispatch to specific slide layout
    stype = config.slide_type
    if stype == "title":
        render_title_slide(config, img, draw)
    elif stype == "requirements":
        render_requirements_slide(config, img, draw)
    elif stype == "capacity":
        render_capacity_slide(config, img, draw)
    elif stype == "architecture":
        render_architecture_slide(config, img, draw)
    elif stype == "component_cards":
        render_component_cards_slide(config, img, draw)
    elif stype == "code_schema":
        render_code_schema_slide(config, img, draw)
    elif stype == "probes":
        render_probes_slide(config, img, draw)
    elif stype == "summary":
        render_summary_slide(config, img, draw)
    else:
        render_component_cards_slide(config, img, draw)

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    img.save(output_path, "PNG", quality=95)
    scene.slide_image_path = output_path


def render_all_slides(storyboard: Storyboard, output_dir: str):
    """Renders all slides for the storyboard."""
    slides_dir = os.path.join(output_dir, "slides")
    os.makedirs(slides_dir, exist_ok=True)

    total = len(storyboard.scenes)
    for idx, scene in enumerate(storyboard.scenes):
        slide_path = os.path.join(slides_dir, f"slide_{idx + 1:02d}_{scene.id}.png")
        render_scene_slide(scene, idx + 1, total, slide_path)
