#!/usr/bin/env python3
"""
System Design YouTube Educational Video Generator CLI.
Generates full HD 1080p educational videos with AI voiceover, presentation slides,
subtitles, YouTube metadata, and thumbnails from any system design article.
"""
import os
import sys
import json
import argparse
import subprocess
from pathlib import Path
from typing import Optional

from rich.console import Console
from rich.table import Table
from rich.panel import Panel
from rich.progress import Progress, SpinnerColumn, TextColumn, BarColumn, TaskProgressColumn

# Local module imports
from models import ProblemData, Storyboard
from storyboard import parse_problem_json, build_storyboard
from slide_renderer import render_all_slides
from tts import generate_storyboard_audio, export_subtitles_srt, DEFAULT_VOICE
from thumbnail_generator import generate_thumbnail
from video_composer import compose_video

console = Console()

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parent.parent
WEB_DIR = ROOT_DIR / "web"


def extract_problem_data(slug: str) -> Optional[dict]:
    """Runs TypeScript content extractor to retrieve structured problem JSON."""
    extract_script = WEB_DIR / "scripts" / "extract-problem.ts"
    
    cmd = ["bun", "run", str(extract_script), "--slug", slug]
    try:
        res = subprocess.run(cmd, cwd=str(WEB_DIR), capture_output=True, text=True, check=True)
        return json.loads(res.stdout)
    except Exception:
        # Fallback to npx tsx
        cmd = ["npx", "tsx", str(extract_script), "--slug", slug]
        try:
            res = subprocess.run(cmd, cwd=str(WEB_DIR), capture_output=True, text=True, check=True)
            return json.loads(res.stdout)
        except Exception as e:
            console.print(f"[bold red]Failed to extract problem data for '{slug}':[/bold red] {e}")
            return None


def fetch_all_problems_list() -> list:
    """Fetches list of all 119 system design problems."""
    extract_script = WEB_DIR / "scripts" / "extract-problem.ts"
    cmd = ["bun", "run", str(extract_script), "--list"]
    try:
        res = subprocess.run(cmd, cwd=str(WEB_DIR), capture_output=True, text=True, check=True)
        return json.loads(res.stdout)
    except Exception:
        cmd = ["npx", "tsx", str(extract_script), "--list"]
        try:
            res = subprocess.run(cmd, cwd=str(WEB_DIR), capture_output=True, text=True, check=True)
            return json.loads(res.stdout)
        except Exception as e:
            console.print(f"[bold red]Failed to fetch problems list:[/bold red] {e}")
            return []


def display_problems_table(problems: list):
    """Displays a rich terminal table of available problems."""
    table = Table(title="Available System Design Problems (119 total)", show_lines=True)
    table.add_column("#", style="dim", width=4)
    table.add_column("Slug", style="cyan bold", width=32)
    table.add_column("Title", style="white", width=42)
    table.add_column("Category", style="green", width=18)
    table.add_column("Difficulty", style="yellow", width=12)
    table.add_column("Companies", style="magenta", width=24)

    for idx, p in enumerate(problems):
        table.add_row(
            str(idx + 1),
            p.get("slug", ""),
            p.get("title", ""),
            p.get("category", ""),
            (p.get("difficulty", "") or "medium").upper(),
            ", ".join(p.get("companies", [])[:3]),
        )

    console.print(table)


def main():
    parser = argparse.ArgumentParser(
        description="System Design YouTube Educational Video Generator",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python scripts/video-generator/generate_video.py --list
  python scripts/video-generator/generate_video.py --problem 01-url-shortener
  python scripts/video-generator/generate_video.py --problem 08-twitter-timeline --voice en-US-GuyNeural
  python scripts/video-generator/generate_video.py --problem 19-ride-hailing-uber --preview-slides
  python scripts/video-generator/generate_video.py --problem 01-url-shortener --dry-run
        """,
    )

    parser.add_argument("--problem", "-p", type=str, default="01-url-shortener", help="Slug of the problem to generate (e.g. 01-url-shortener, 08-twitter-timeline)")
    parser.add_argument("--list", "-l", action="store_true", help="List all 119 available system design problems")
    parser.add_argument("--voice", "-v", type=str, default=DEFAULT_VOICE, help=f"TTS Voice name (default: {DEFAULT_VOICE})")
    parser.add_argument("--speed", "-s", type=str, default="+0%", help="Speech rate adjustment (e.g. +0%, +5%, -5%)")
    parser.add_argument("--output-dir", "-o", type=str, default=None, help="Custom output directory")
    parser.add_argument("--dry-run", action="store_true", help="Generate storyboard and script JSON only, without audio/video")
    parser.add_argument("--preview-slides", action="store_true", help="Generate 1080p slide images only")
    parser.add_argument("--thumbnail-only", action="store_true", help="Generate YouTube thumbnail only")
    parser.add_argument("--skip-video", action="store_true", help="Generate slides and audio, but skip final video encoding")

    args = parser.parse_args()

    if args.list:
        with console.status("[bold cyan]Fetching all 119 system design problems..."):
            problems = fetch_all_problems_list()
        display_problems_table(problems)
        return

    slug = args.problem.strip()
    console.print(Panel.fit(f"[bold cyan]SYSTEM DESIGN VIDEO GENERATOR[/bold cyan]\nProcessing Problem: [bold yellow]{slug}[/bold yellow]", border_style="cyan"))

    # Step 1: Extract Problem Data
    with console.status(f"[bold cyan]Extracting content for '{slug}'..."):
        raw_data = extract_problem_data(slug)
        if not raw_data:
            sys.exit(1)
        problem_data = parse_problem_json(raw_data)

    console.print(f"✓ Loaded [bold white]{problem_data.title}[/bold white] ({len(problem_data.sections)} sections, {len(problem_data.companies)} companies)")

    # Define output directory
    output_dir = Path(args.output_dir) if args.output_dir else (ROOT_DIR / "output" / "videos" / slug)
    output_dir.mkdir(parents=True, exist_ok=True)

    # Step 2: Build Storyboard & Narration Script
    storyboard = build_storyboard(problem_data)
    storyboard_json_path = output_dir / "storyboard.json"
    with open(storyboard_json_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "problem": slug,
                "title": problem_data.title,
                "scenes_count": len(storyboard.scenes),
                "scenes": [
                    {
                        "id": sc.id,
                        "chapter_title": sc.chapter_title,
                        "slide_type": sc.visual_config.slide_type,
                        "narration": sc.narration_text,
                    }
                    for sc in storyboard.scenes
                ],
            },
            f,
            indent=2,
        )

    console.print(f"✓ Storyboard created with [bold green]{len(storyboard.scenes)} scenes[/bold green] -> [dim]{storyboard_json_path}[/dim]")

    # Thumbnail Generation
    thumbnail_path = output_dir / "thumbnail.png"
    generate_thumbnail(problem_data, str(thumbnail_path))
    console.print(f"✓ YouTube Thumbnail generated -> [dim]{thumbnail_path}[/dim]")

    if args.thumbnail_only:
        console.print("[bold green]Thumbnail generation complete![/bold green]")
        return

    # Step 3: Render 1080p Presentation Slides
    with console.status("[bold cyan]Rendering 1080p Presentation Slides..."):
        render_all_slides(storyboard, str(output_dir))
    console.print(f"✓ Rendered [bold green]{len(storyboard.scenes)} HD slides[/bold green] -> [dim]{output_dir}/slides/[/dim]")

    if args.preview_slides or args.dry_run:
        console.print("[bold green]Slide preview generation complete![/bold green]")
        return

    # Step 4: Generate Voiceover Audio via Neural TTS
    with Progress(
        SpinnerColumn(),
        TextColumn("[progress.description]{task.description}"),
        BarColumn(),
        TaskProgressColumn(),
        console=console,
    ) as progress:
        tts_task = progress.add_task("[cyan]Generating Neural Audio...", total=len(storyboard.scenes))

        def on_audio_progress(current, total, scene):
            progress.update(tts_task, advance=1, description=f"[cyan]Narrating Scene {current}/{total}: {scene.chapter_title[:25]}...")

        generate_storyboard_audio(
            storyboard=storyboard,
            output_dir=str(output_dir),
            voice=args.voice,
            rate=args.speed,
            progress_callback=on_audio_progress,
        )

    console.print(f"✓ Generated audio for all scenes (Total video duration: [bold yellow]{storyboard.total_duration_seconds:.1f}s[/bold yellow])")

    # Step 5: Export Subtitles (SRT)
    srt_path = output_dir / "captions.srt"
    export_subtitles_srt(storyboard, str(srt_path))
    console.print(f"✓ Subtitles exported -> [dim]{srt_path}[/dim]")

    if args.skip_video:
        console.print("[bold green]Audio and slide generation complete![/bold green]")
        return

    # Step 6: Compose Video
    with Progress(
        SpinnerColumn(),
        TextColumn("[progress.description]{task.description}"),
        BarColumn(),
        TaskProgressColumn(),
        console=console,
    ) as progress:
        comp_task = progress.add_task("[purple]Composing 1080p Video Clips...", total=len(storyboard.scenes))

        def on_video_progress(current, total, scene):
            progress.update(comp_task, advance=1, description=f"[purple]Encoding Clip {current}/{total}: {scene.chapter_title[:25]}...")

        video_path = compose_video(storyboard, str(output_dir), progress_callback=on_video_progress)

    # Summary Panel
    console.print()
    console.print(
        Panel.fit(
            f"[bold green]✨ VIDEO GENERATION COMPLETE! ✨[/bold green]\n\n"
            f"[bold white]Problem:[/bold white] {problem_data.title}\n"
            f"[bold white]Output Video:[/bold white] [cyan]{video_path}[/cyan]\n"
            f"[bold white]Duration:[/bold white] [yellow]{storyboard.total_duration_seconds:.1f}s[/yellow]\n"
            f"[bold white]Resolution:[/bold white] 1920x1080 (16:9 Full HD, 30fps)\n"
            f"[bold white]Subtitles:[/bold white] [dim]{output_dir}/captions.srt[/dim]\n"
            f"[bold white]Thumbnail:[/bold white] [dim]{output_dir}/thumbnail.png[/dim]\n"
            f"[bold white]YouTube Description:[/bold white] [dim]{output_dir}/description.md[/dim]\n"
            f"[bold white]YouTube Metadata:[/bold white] [dim]{output_dir}/youtube_metadata.json[/dim]",
            border_style="green",
        )
    )


if __name__ == "__main__":
    main()
