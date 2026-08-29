"""
Video Composer for System Design Video Generator.
Combines slide images and audio segments into a Full HD 1080p MP4 video using imageio_ffmpeg.
Generates YouTube metadata, chapters, and description.
"""
import os
import subprocess
import json
from typing import List, Dict, Any, Optional
import imageio_ffmpeg

from models import Storyboard, Scene, YouTubeMetadata


def format_youtube_timestamp(seconds: float) -> str:
    """Format seconds into YouTube timestamp: MM:SS or HH:MM:SS."""
    total_secs = int(seconds)
    hrs = total_secs // 3600
    mins = (total_secs % 3600) // 60
    secs = total_secs % 60
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def render_scene_video_clip(
    slide_image_path: str,
    audio_path: str,
    output_clip_path: str,
    duration_seconds: float,
    ffmpeg_exe: str,
) -> bool:
    """Renders a single scene into an MP4 clip with looping image and audio track."""
    os.makedirs(os.path.dirname(output_clip_path), exist_ok=True)

    # Use ffmpeg to loop slide image and encode with audio
    cmd = [
        ffmpeg_exe,
        "-y",
        "-loop", "1",
        "-framerate", "30",
        "-i", slide_image_path,
        "-i", audio_path,
        "-c:v", "libx264",
        "-preset", "medium",
        "-tune", "stillimage",
        "-c:a", "aac",
        "-b:a", "192k",
        "-pix_fmt", "yuv420p",
        "-t", f"{duration_seconds:.2f}",
        output_clip_path,
    ]

    try:
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
        return True
    except subprocess.CalledProcessError as e:
        print(f"Error rendering clip {output_clip_path}: {e.stderr}")
        return False


def concatenate_video_clips(
    clip_paths: List[str],
    output_video_path: str,
    ffmpeg_exe: str,
) -> bool:
    """Concatenates multiple video clips using ffmpeg concat demuxer."""
    temp_dir = os.path.dirname(output_video_path)
    concat_list_file = os.path.join(temp_dir, "concat_list.txt")

    with open(concat_list_file, "w", encoding="utf-8") as f:
        for clip in clip_paths:
            # Escape path for ffmpeg concat file
            clean_path = os.path.abspath(clip).replace("'", "'\\''")
            f.write(f"file '{clean_path}'\n")

    cmd = [
        ffmpeg_exe,
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", concat_list_file,
        "-c", "copy",
        output_video_path,
    ]

    try:
        subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
        if os.path.exists(concat_list_file):
            os.remove(concat_list_file)
        return True
    except subprocess.CalledProcessError as e:
        print(f"Error concatenating clips: {e.stderr}")
        return False


def generate_youtube_metadata(storyboard: Storyboard) -> YouTubeMetadata:
    """Generates complete YouTube metadata, SEO title, tags, and timestamped description."""
    problem = storyboard.problem
    companies_str = ", ".join(problem.companies[:3]) if problem.companies else "Google, Meta & Amazon"
    
    title = f"{problem.title} — System Design Interview Full Walkthrough"
    if len(title) > 95:
        title = f"{problem.title} | System Design Interview"

    chapters_text = []
    chapters_data = []

    for scene in storyboard.scenes:
        ts = format_youtube_timestamp(scene.start_time_seconds)
        chapters_text.append(f"{ts} - {scene.chapter_title}")
        chapters_data.append({
            "timestamp": ts,
            "seconds": scene.start_time_seconds,
            "title": scene.chapter_title,
        })

    description_parts = [
        f"Master the system design of {problem.title} for your upcoming technical interviews at {companies_str}.",
        "",
        "In this end-to-end architecture deep dive, we break down functional and non-functional requirements, capacity calculations, high-level architecture diagrams, component deep dives, data schemas, fault tolerance, and senior interview trade-offs.",
        "",
        "📌 TIMESTAMPS / CHAPTERS:",
        "\n".join(chapters_text),
        "",
        "🔗 KEY ARCHITECTURAL TOPICS COVERED:",
        f"• Read vs Write Path Separation",
        f"• Multi-Layer Caching Strategy (CDN, L1 Cache, Redis Cluster)",
        f"• High Availability & Fault Tolerance Patterns",
        f"• Database Selection & Partitioning Rules",
        f"• Senior / Staff Engineering Trade-Offs",
        "",
        "💬 Leave a comment with questions or system design topics you want covered next!",
        "👍 Like & Subscribe for weekly system design and software architecture deep dives.",
    ]

    tags = [
        "System Design",
        "Software Engineering",
        "System Design Interview",
        problem.title,
        problem.slug,
        "Distributed Systems",
        "High Level Design",
        "HLD",
        "Software Architecture",
        "Coding Interview",
        "Big Tech",
        "FAANG Interview",
    ] + problem.companies[:5]

    return YouTubeMetadata(
        title=title,
        description="\n".join(description_parts),
        tags=tags,
        chapters=chapters_data,
    )


def compose_video(
    storyboard: Storyboard,
    output_dir: str,
    progress_callback: Optional[callable] = None,
) -> str:
    """Composes the final 1080p educational video, subtitles, and YouTube description."""
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    clips_dir = os.path.join(output_dir, "clips")
    os.makedirs(clips_dir, exist_ok=True)

    clip_paths = []
    total_scenes = len(storyboard.scenes)

    for idx, scene in enumerate(storyboard.scenes):
        clip_path = os.path.join(clips_dir, f"clip_{idx + 1:02d}_{scene.id}.mp4")
        
        success = render_scene_video_clip(
            slide_image_path=scene.slide_image_path,
            audio_path=scene.audio_path,
            output_clip_path=clip_path,
            duration_seconds=scene.duration_seconds,
            ffmpeg_exe=ffmpeg_exe,
        )
        if success:
            clip_paths.append(clip_path)

        if progress_callback:
            progress_callback(idx + 1, total_scenes, scene)

    # Concatenate clips into final video
    output_video_path = os.path.join(output_dir, f"{storyboard.problem.slug}_video.mp4")
    concat_success = concatenate_video_clips(clip_paths, output_video_path, ffmpeg_exe)

    # Generate YouTube metadata & description
    yt_meta = generate_youtube_metadata(storyboard)
    desc_path = os.path.join(output_dir, "description.md")
    with open(desc_path, "w", encoding="utf-8") as f:
        f.write(f"# YouTube Title\n{yt_meta.title}\n\n")
        f.write(f"# YouTube Description\n\n{yt_meta.description}\n\n")
        f.write(f"# YouTube Tags\n{', '.join(yt_meta.tags)}\n")

    meta_json_path = os.path.join(output_dir, "youtube_metadata.json")
    with open(meta_json_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "title": yt_meta.title,
                "description": yt_meta.description,
                "tags": yt_meta.tags,
                "chapters": yt_meta.chapters,
                "total_duration_seconds": storyboard.total_duration_seconds,
            },
            f,
            indent=2,
        )

    return output_video_path
