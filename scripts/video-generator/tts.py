"""
Text-to-Speech (TTS) engine using Microsoft Edge Neural Voices (edge-tts).
Generates high-quality spoken audio, calculates audio duration, and outputs SRT subtitles.
"""
import os
import asyncio
import subprocess
import json
from typing import List, Dict, Any, Optional
import edge_tts
import imageio_ffmpeg

from models import Storyboard, Scene

DEFAULT_VOICE = "en-US-ChristopherNeural"
# Alternative popular neural voices:
# "en-US-GuyNeural", "en-US-JennyNeural", "en-US-AriaNeural", "en-US-EricNeural", "en-GB-RyanNeural"


def get_audio_duration(file_path: str) -> float:
    """Get the duration of an audio file in seconds using imageio_ffmpeg or ffprobe."""
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    
    # Run ffprobe / ffmpeg to get duration
    cmd = [
        ffmpeg_exe,
        "-i", file_path,
        "-f", "null",
        "-"
    ]
    try:
        result = subprocess.run(cmd, stderr=subprocess.PIPE, stdout=subprocess.PIPE, text=True, check=False)
        # Parse "Duration: 00:00:15.34" from stderr
        for line in result.stderr.split("\n"):
            if "Duration:" in line:
                time_str = line.split("Duration:")[1].split(",")[0].strip()
                parts = time_str.split(":")
                h, m, s = float(parts[0]), float(parts[1]), float(parts[2])
                return h * 3600 + m * 60 + s
    except Exception as e:
        print(f"Warning: Failed to get duration via ffmpeg: {e}")
    
    # Fallback estimate: 150 words per minute
    return 5.0


async def generate_scene_audio_async(
    narration_text: str,
    output_audio_path: str,
    voice: str = DEFAULT_VOICE,
    rate: str = "+0%",
) -> float:
    """Generate audio for a single scene using edge-tts asynchronously."""
    os.makedirs(os.path.dirname(output_audio_path), exist_ok=True)
    communicate = edge_tts.Communicate(narration_text, voice=voice, rate=rate)
    await communicate.save(output_audio_path)
    return get_audio_duration(output_audio_path)


def generate_storyboard_audio(
    storyboard: Storyboard,
    output_dir: str,
    voice: str = DEFAULT_VOICE,
    rate: str = "+0%",
    progress_callback: Optional[callable] = None,
) -> Storyboard:
    """Generates audio for all scenes in the storyboard and calculates timestamps."""
    audio_dir = os.path.join(output_dir, "audio")
    os.makedirs(audio_dir, exist_ok=True)

    async def _process_all():
        current_time = 0.0
        for idx, scene in enumerate(storyboard.scenes):
            audio_filename = f"scene_{idx + 1:02d}_{scene.id}.mp3"
            audio_path = os.path.join(audio_dir, audio_filename)
            
            duration = await generate_scene_audio_async(
                narration_text=scene.narration_text,
                output_audio_path=audio_path,
                voice=voice,
                rate=rate,
            )
            
            # Add a small 0.5s pause between scenes
            scene.audio_path = audio_path
            scene.duration_seconds = max(duration, 3.0) + 0.5
            scene.start_time_seconds = current_time
            current_time += scene.duration_seconds
            
            if progress_callback:
                progress_callback(idx + 1, len(storyboard.scenes), scene)

        storyboard.total_duration_seconds = current_time

    asyncio.run(_process_all())
    return storyboard


def format_srt_time(seconds: float) -> str:
    """Format seconds into SRT timestamp format: HH:MM:SS,mmm"""
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    millis = int(round((seconds - int(seconds)) * 1000))
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{millis:03d}"


def export_subtitles_srt(storyboard: Storyboard, output_srt_path: str):
    """Generates a standard .srt subtitle file from the storyboard scenes."""
    lines = []
    sub_index = 1
    
    for scene in storyboard.scenes:
        start_t = scene.start_time_seconds
        end_t = scene.start_time_seconds + max(scene.duration_seconds - 0.5, 1.0)
        
        # Split scene narration into sentence chunks for readable subtitle pacing
        sentences = [s.strip() for s in scene.narration_text.split(".") if s.strip()]
        if not sentences:
            sentences = [scene.narration_text]
            
        sentence_duration = (end_t - start_t) / len(sentences)
        
        for i, sentence in enumerate(sentences):
            s_start = start_t + (i * sentence_duration)
            s_end = s_start + sentence_duration
            
            lines.append(str(sub_index))
            lines.append(f"{format_srt_time(s_start)} --> {format_srt_time(s_end)}")
            lines.append(sentence + ".")
            lines.append("")
            sub_index += 1

    with open(output_srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print(f"Exported subtitles to {output_srt_path}")
