# 🎬 System Design YouTube Educational Video Generator

A modular, plug-and-play video generation system that converts **any of the 119 system design problem articles** into full HD (1080p) educational YouTube videos complete with:
- **1080p Presentation Slides**: Dark-mode Obsidian-styled slides with clean typography, metric cards, and rendered ASCII architecture diagrams.
- **Natural Voiceover Narration**: High-quality spoken-word narration powered by Microsoft Edge Neural TTS (`edge-tts`).
- **YouTube Metadata & Description**: Auto-generated description with exact chapter timestamps (`00:00 Intro`, `01:15 Requirements`, etc.), tags, and SEO title.
- **Synchronized Subtitles**: `.srt` subtitle file ready for YouTube closed-caption upload.
- **1280x720 YouTube Thumbnail**: High-contrast, clickable thumbnail with company badges and key focus areas.

---

## 🚀 Quick Start

### 1. Install Dependencies
```bash
python3 -m pip install -r scripts/video-generator/requirements.txt
```

### 2. List All Available Problems (119 total)
```bash
python3 scripts/video-generator/generate_video.py --list
```

### 3. Generate a Video for Any Problem
Generate for URL Shortener:
```bash
python3 scripts/video-generator/generate_video.py --problem 01-url-shortener
```

Generate for Twitter Timeline:
```bash
python3 scripts/video-generator/generate_video.py --problem 08-twitter-timeline
```

Generate for Uber Ride Hailing:
```bash
python3 scripts/video-generator/generate_video.py --problem 19-ride-hailing-uber
```

Generate for ChatGPT LLM Chat App:
```bash
python3 scripts/video-generator/generate_video.py --problem 108-llm-chat-application-chatgpt
```

---

## 🛠️ CLI Options

| Flag | Description | Default |
|------|-------------|---------|
| `--problem, -p` | Problem slug (e.g. `01-url-shortener`, `08-twitter-timeline`) | `01-url-shortener` |
| `--list, -l` | Print a formatted table of all 119 available problems | `False` |
| `--voice, -v` | TTS Neural Voice identifier | `en-US-ChristopherNeural` |
| `--speed, -s` | Voice narration speed adjustment (`+0%`, `+5%`, `-5%`) | `+0%` |
| `--output-dir, -o` | Custom output directory | `output/videos/<slug>` |
| `--dry-run` | Generate storyboard and script JSON only | `False` |
| `--preview-slides` | Render 1080p slide images only (fast inspection) | `False` |
| `--thumbnail-only` | Render only the 1280x720 YouTube thumbnail | `False` |
| `--skip-video` | Generate audio, slides, and subtitles without MP4 encoding | `False` |

---

## 🎙️ Popular TTS Voices

| Voice Name | Tone / Accent | Best For |
|------------|---------------|----------|
| `en-US-ChristopherNeural` *(Default)* | Deep, clear, educational (Male, US) | Technical deep dives & architecture walkthroughs |
| `en-US-GuyNeural` | Conversational, energetic (Male, US) | Fast-paced tutorials |
| `en-US-JennyNeural` | Natural, professional (Female, US) | Clear conceptual explanations |
| `en-US-AriaNeural` | Expressive, articulate (Female, US) | Comprehensive walkthroughs |
| `en-GB-RyanNeural` | British, authoritative (Male, UK) | Formal lectures |

---

## 📁 Output Artifacts Structure

When you generate a video for `01-url-shortener`, the following files are produced in `output/videos/01-url-shortener/`:

```
output/videos/01-url-shortener/
├── 01-url-shortener_video.mp4     # Full 1080p 16:9 MP4 video with synced audio
├── thumbnail.png                 # 1280x720 High-contrast YouTube thumbnail
├── description.md                # Ready-to-paste YouTube description with chapters
├── youtube_metadata.json         # JSON manifest with titles, tags, and timestamps
├── captions.srt                  # Subtitle file aligned to narration
├── storyboard.json               # Structured scene definitions and narration text
├── slides/                       # 1080p slide PNGs
│   ├── slide_01_01_intro.png
│   ├── slide_02_02_requirements.png
│   ├── slide_03_03_capacity.png
│   ├── slide_04_04_architecture.png
│   ├── slide_05_05_components.png
│   ├── slide_06_06_data_model.png
│   ├── slide_07_07_fault_tolerance.png
│   ├── slide_08_08_tradeoffs.png
│   └── slide_09_09_summary.png
├── audio/                        # Generated MP3 narration files
└── clips/                        # Rendered MP4 scene clips
```

---

## 🏗️ Architecture & Extensibility

```
scripts/video-generator/
├── extract_problem.ts        # TypeScript extractor linking directly to web/content/registry
├── models.py                 # Pydantic & dataclass schemas
├── storyboard.py             # Scriptwriting and scene sequencing engine
├── tts.py                    # Edge Neural TTS audio and SRT subtitle generator
├── slide_renderer.py         # 1080p Pillow dark-mode slide layout engine
├── thumbnail_generator.py    # 1280x720 YouTube thumbnail designer
├── video_composer.py         # imageio-ffmpeg video composition and chapter generator
├── generate_video.py         # Main rich CLI entry point
└── requirements.txt          # Python dependencies
```

All 119 system design problems in `web/content/system-design/problems/` are supported with zero manual configuration.
