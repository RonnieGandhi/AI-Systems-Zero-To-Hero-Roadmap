"""
Data models for the System Design Video Generator.
"""
from dataclasses import dataclass, field
from typing import List, Dict, Optional, Any


@dataclass
class CapacityRow:
    metric: str
    calculation: str
    value: str


@dataclass
class CodeBlockData:
    language: str
    code: str


@dataclass
class TableData:
    headers: List[str]
    rows: List[Dict[str, Any]]


@dataclass
class SubsectionData:
    title: str
    paragraphs: List[str] = field(default_factory=list)
    bullet_points: List[str] = field(default_factory=list)
    numbered_points: List[str] = field(default_factory=list)
    code_blocks: List[CodeBlockData] = field(default_factory=list)
    tables: List[TableData] = field(default_factory=list)


@dataclass
class SectionData:
    type: str
    title: str
    icon: Optional[str] = None
    paragraphs: List[str] = field(default_factory=list)
    bullet_points: List[str] = field(default_factory=list)
    numbered_points: List[str] = field(default_factory=list)
    subsections: List[SubsectionData] = field(default_factory=list)
    code_blocks: List[CodeBlockData] = field(default_factory=list)
    capacity_rows: List[CapacityRow] = field(default_factory=list)
    tables: List[TableData] = field(default_factory=list)
    ascii_diagram: Optional[str] = None


@dataclass
class SeniorProbeData:
    question: str
    answer: str
    level: str


@dataclass
class EvolutionPhaseData:
    phase: str
    description: str
    components: List[str]
    trigger: str


@dataclass
class SloData:
    metric: str
    target: str
    rationale: str


@dataclass
class IncidentData:
    scenario: str
    detection: str
    mitigation: str


@dataclass
class SeniorDepthData:
    target_level: Optional[str] = None
    prompt: Optional[str] = None
    clarifying_questions: List[Dict[str, str]] = field(default_factory=list)
    in_scope: List[str] = field(default_factory=list)
    out_of_scope: List[str] = field(default_factory=list)
    assumptions: List[str] = field(default_factory=list)
    probes: List[SeniorProbeData] = field(default_factory=list)
    evolution: List[EvolutionPhaseData] = field(default_factory=list)
    slos: List[SloData] = field(default_factory=list)
    incidents: List[IncidentData] = field(default_factory=list)
    cost_drivers: List[str] = field(default_factory=list)
    multi_region: Optional[str] = None


@dataclass
class ProblemData:
    slug: str = ""
    title: str = ""
    order: int = 0
    category: str = "general"
    difficulty: str = "medium"
    stars: int = 3
    companies: List[str] = field(default_factory=list)
    trips_people_up: Optional[str] = None
    ascii_diagram: Optional[str] = None
    senior_depth: Optional[SeniorDepthData] = None
    sections: List[SectionData] = field(default_factory=list)


@dataclass
class SlideVisualConfig:
    slide_type: str  # "title", "requirements", "capacity", "architecture", "component_cards", "code_schema", "tradeoffs", "probes", "summary"
    header_tag: str
    title: str
    subtitle: Optional[str] = None
    badge: Optional[str] = None
    companies: List[str] = field(default_factory=list)
    bullet_groups: List[Dict[str, Any]] = field(default_factory=list)
    cards: List[Dict[str, Any]] = field(default_factory=list)
    capacity_rows: List[Dict[str, str]] = field(default_factory=list)
    table_headers: List[str] = field(default_factory=list)
    table_rows: List[Dict[str, Any]] = field(default_factory=list)
    code: Optional[str] = None
    code_lang: Optional[str] = None
    ascii_diagram: Optional[str] = None
    highlight_text: Optional[str] = None


@dataclass
class Scene:
    id: str
    chapter_title: str
    narration_text: str
    visual_config: SlideVisualConfig
    audio_path: Optional[str] = None
    slide_image_path: Optional[str] = None
    duration_seconds: float = 0.0
    start_time_seconds: float = 0.0


@dataclass
class Storyboard:
    problem: ProblemData
    scenes: List[Scene] = field(default_factory=list)
    total_duration_seconds: float = 0.0


@dataclass
class YouTubeMetadata:
    title: str
    description: str
    tags: List[str]
    chapters: List[Dict[str, Any]]
