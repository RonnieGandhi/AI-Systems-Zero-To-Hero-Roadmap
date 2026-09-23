"""
Storyboard & Narration Generator for System Design Video Generation.
Transforms raw extracted problem content into structured scenes,
visual slide configs, and spoken-word narration scripts.
"""
import re
from typing import Dict, Any, List, Optional
from models import (
    ProblemData,
    SectionData,
    SubsectionData,
    CapacityRow,
    TableData,
    CodeBlockData,
    SeniorDepthData,
    SeniorProbeData,
    EvolutionPhaseData,
    SloData,
    IncidentData,
    SlideVisualConfig,
    Scene,
    Storyboard,
)


def clean_text(text: Optional[str]) -> str:
    """Clean markdown artifacts, excessive whitespace, and special characters."""
    if not text:
        return ""
    s = str(text).strip()
    s = re.sub(r"\[(.*?)\]\(.*?\)", r"\1", s)  # Remove markdown links
    s = re.sub(r"[*_`~]", "", s)  # Remove markdown styling
    s = re.sub(r"\s+", " ", s)  # Normalize whitespace
    return s.strip()


def parse_problem_json(data: Dict[str, Any]) -> ProblemData:
    """Parse dictionary into ProblemData model."""
    senior_depth = None
    if "seniorDepth" in data and data["seniorDepth"]:
        sd = data["seniorDepth"]
        preamble = sd.get("preamble", {})
        operational = sd.get("operational", {})
        
        probes = [
            SeniorProbeData(
                question=clean_text(p.get("question", "")),
                answer=clean_text(p.get("answer", "")),
                level=p.get("level", "senior")
            )
            for p in sd.get("probes", [])
        ]
        
        evolution = [
            EvolutionPhaseData(
                phase=clean_text(e.get("phase", "")),
                description=clean_text(e.get("description", "")),
                components=e.get("components", []),
                trigger=clean_text(e.get("trigger", ""))
            )
            for e in sd.get("evolution", [])
        ]
        
        slos = [
            SloData(
                metric=clean_text(s.get("metric", "")),
                target=clean_text(s.get("target", "")),
                rationale=clean_text(s.get("rationale", ""))
            )
            for s in operational.get("slos", [])
        ]
        
        incidents = [
            IncidentData(
                scenario=clean_text(i.get("scenario", "")),
                detection=clean_text(i.get("detection", "")),
                mitigation=clean_text(i.get("mitigation", ""))
            )
            for i in operational.get("incidents", [])
        ]
        
        senior_depth = SeniorDepthData(
            target_level=sd.get("targetLevel", "senior"),
            prompt=clean_text(preamble.get("prompt", "")),
            clarifying_questions=[
                {"question": clean_text(q.get("question", "")), "why": clean_text(q.get("why", ""))}
                for q in preamble.get("clarifyingQuestions", [])
            ],
            in_scope=[clean_text(x) for x in preamble.get("inScope", [])],
            out_of_scope=[clean_text(x) for x in preamble.get("outOfScope", [])],
            assumptions=[clean_text(x) for x in preamble.get("assumptions", [])],
            probes=probes,
            evolution=evolution,
            slos=slos,
            incidents=incidents,
            cost_drivers=[clean_text(x) for x in operational.get("costDrivers", [])],
            multi_region=clean_text(operational.get("multiRegion", ""))
        )

    sections: List[SectionData] = []
    for s in data.get("sections", []):
        subsections = []
        for sub in s.get("subsections", []):
            code_blocks = [
                CodeBlockData(language=cb.get("language", "text"), code=cb.get("code", ""))
                for cb in sub.get("codeBlocks", [])
            ]
            tables = [
                TableData(headers=t.get("headers", []), rows=t.get("rows", []))
                for t in sub.get("tables", [])
            ]
            subsections.append(
                SubsectionData(
                    title=clean_text(sub.get("title", "")),
                    paragraphs=[clean_text(p) for p in sub.get("paragraphs", [])],
                    bullet_points=[clean_text(bp) for bp in sub.get("bulletPoints", [])],
                    numbered_points=[clean_text(np) for np in sub.get("numberedPoints", [])],
                    code_blocks=code_blocks,
                    tables=tables,
                )
            )

        cap_rows = [
            CapacityRow(
                metric=clean_text(cr.get("metric", "")),
                calculation=clean_text(cr.get("calculation", "")),
                value=clean_text(cr.get("value", ""))
            )
            for cr in s.get("capacityRows", [])
        ]

        sec_code_blocks = [
            CodeBlockData(language=cb.get("language", "text"), code=cb.get("code", ""))
            for cb in s.get("codeBlocks", [])
        ]

        sec_tables = [
            TableData(headers=t.get("headers", []), rows=t.get("rows", []))
            for t in s.get("tables", [])
        ]

        sections.append(
            SectionData(
                type=s.get("type", "custom"),
                title=clean_text(s.get("title", "")),
                icon=s.get("icon"),
                paragraphs=[clean_text(p) for p in s.get("paragraphs", [])],
                bullet_points=[clean_text(bp) for bp in s.get("bulletPoints", [])],
                numbered_points=[clean_text(np) for np in s.get("numberedPoints", [])],
                subsections=subsections,
                code_blocks=sec_code_blocks,
                capacity_rows=cap_rows,
                tables=sec_tables,
                ascii_diagram=s.get("asciiDiagram"),
            )
        )

    return ProblemData(
        slug=data.get("slug", ""),
        title=clean_text(data.get("title", "")),
        order=data.get("order", 0),
        category=data.get("category", "web-services"),
        difficulty=data.get("difficulty", "medium"),
        stars=data.get("stars", 3),
        companies=data.get("companies", []),
        trips_people_up=clean_text(data.get("tripsPeopleUp")),
        ascii_diagram=data.get("asciiDiagram"),
        senior_depth=senior_depth,
        sections=sections,
    )


def build_storyboard(problem: ProblemData) -> Storyboard:
    """Builds a structured educational storyboard with 8 to 10 chapters."""
    scenes: List[Scene] = []
    
    # ─── 1. Scene 1: Title & Problem Setup ─────────────────────────────
    companies_str = ", ".join(problem.companies[:4]) if problem.companies else "top tech companies"
    trips_text = problem.trips_people_up or (
        problem.senior_depth.sheet_guidance.get("arch25") if problem.senior_depth and hasattr(problem.senior_depth, "sheet_guidance") else ""
    ) or "core trade-offs, scaling bottlenecks, and high availability"
    
    prompt_text = ""
    if problem.senior_depth and problem.senior_depth.prompt:
        prompt_text = problem.senior_depth.prompt

    scene_1_narration = (
        f"Welcome to this system design deep dive. Today, we're designing {problem.title}. "
        f"This is a classic question frequently asked in senior and staff level interviews at companies like {companies_str}. "
        f"{'The prompt is: ' + prompt_text + '. ' if prompt_text else ''}"
        f"What makes this problem deceptively tricky is {trips_text}. "
        f"In this video, we will walk through the complete end-to-end architecture, capacity calculations, "
        f"data models, fault tolerance strategies, and the critical engineering trade-offs you need to ace this interview."
    )

    scenes.append(
        Scene(
            id="01_intro",
            chapter_title="Introduction & Problem Scope",
            narration_text=scene_1_narration,
            visual_config=SlideVisualConfig(
                slide_type="title",
                header_tag="SYSTEM DESIGN MASTERCLASS",
                title=problem.title,
                subtitle=f"Target Level: {problem.difficulty.upper()} | Category: {problem.category.replace('-', ' ').title()}",
                badge=f"{problem.difficulty.upper()} DIFFICULTY",
                companies=problem.companies[:6],
                highlight_text=trips_text,
            ),
        )
    )

    # ─── 2. Scene 2: Requirements (Functional & Non-Functional) ────────
    func_sec = next((s for s in problem.sections if s.type == "functional-requirements"), None)
    non_func_sec = next((s for s in problem.sections if s.type == "non-functional-requirements"), None)

    func_items = (func_sec.bullet_points if func_sec else [])[:6]
    non_func_items = (non_func_sec.bullet_points if non_func_sec else [])[:6]

    if not func_items and problem.senior_depth:
        func_items = problem.senior_depth.in_scope[:5]
    if not non_func_items and problem.senior_depth:
        non_func_items = [f"{s.metric}: {s.target}" for s in problem.senior_depth.slos[:4]]

    func_str = ". ".join(func_items[:4])
    non_func_str = ". ".join(non_func_items[:4])

    scene_2_narration = (
        f"Before writing any code or drawing boxes, we must establish our functional and non-functional requirements. "
        f"For functional requirements: {func_str}. "
        f"For non-functional requirements, we must prioritize: {non_func_str}. "
        f"Clarifying these bounds early ensures our architecture is purpose-built to handle realistic traffic patterns and availability SLAs."
    )

    scenes.append(
        Scene(
            id="02_requirements",
            chapter_title="Requirements & Constraints",
            narration_text=scene_2_narration,
            visual_config=SlideVisualConfig(
                slide_type="requirements",
                header_tag="STEP 1: SCOPE & CONSTRAINTS",
                title="System Requirements",
                subtitle="Defining boundaries, functional goals, and operational constraints",
                bullet_groups=[
                    {"category": "Functional Requirements", "items": func_items or ["Core system operations", "User request workflows", "Data manipulation APIs"]},
                    {"category": "Non-Functional Requirements", "items": non_func_items or ["High Availability (99.99%)", "Low Latency (p99 < 10ms)", "High Read-to-Write Scalability"]},
                ],
            ),
        )
    )

    # ─── 3. Scene 3: Back-of-the-Envelope Capacity Estimations ─────────
    cap_sec = next((s for s in problem.sections if s.type == "capacity-estimations"), None)
    cap_rows = cap_sec.capacity_rows if cap_sec and cap_sec.capacity_rows else []
    
    cap_highlights = []
    for r in cap_rows[:5]:
        cap_highlights.append(f"{r.metric} is estimated at {r.value}")
    cap_summary_str = ", and ".join(cap_highlights) if cap_highlights else "storage, throughput, and memory are sized for multi-year scale"

    scene_3_narration = (
        f"Next, let's run the back-of-the-envelope capacity estimations. "
        f"Estimating scale drives our database choice, caching strategy, and partition sizing. "
        f"Based on standard traffic assumptions: {cap_summary_str}. "
        f"Notice how the read-to-write ratio dictates that we need an aggressive, multi-tiered caching strategy "
        f"to prevent the persistent storage layer from becoming the primary bottleneck."
    )

    scenes.append(
        Scene(
            id="03_capacity",
            chapter_title="Capacity Estimation",
            narration_text=scene_3_narration,
            visual_config=SlideVisualConfig(
                slide_type="capacity",
                header_tag="STEP 2: BACK-OF-THE-ENVELOPE MATH",
                title="Scale & Capacity Estimations",
                subtitle="Quantifying throughput, memory cache budgets, and 5-year storage growth",
                capacity_rows=[
                    {"metric": r.metric, "calc": r.calculation, "val": r.value}
                    for r in cap_rows
                ] or [
                    {"metric": "Monthly Volume", "calc": "Given", "val": "100M operations"},
                    {"metric": "Read:Write Ratio", "calc": "Traffic analysis", "val": "100:1"},
                    {"metric": "Peak Throughput", "calc": "5x average", "val": "~20K requests/s"},
                    {"metric": "5-Year Storage", "calc": "Cumulative", "val": "~3 TB"},
                    {"metric": "Cache Budget", "calc": "20% Pareto hot set", "val": "~33 GB RAM"},
                ],
            ),
        )
    )

    # ─── 4. Scene 4: High-Level Architecture Diagram ──────────────────
    hld_sec = next((s for s in problem.sections if s.type == "high-level-design"), None)
    ascii_diag = (hld_sec.ascii_diagram if hld_sec and hld_sec.ascii_diagram else problem.ascii_diagram) or ""
    
    hld_desc = " ".join(hld_sec.paragraphs[:2]) if hld_sec and hld_sec.paragraphs else (
        "Here is the high-level architecture diagram. Incoming traffic hits DNS and Geo-load balancers, "
        "routes through the API Gateway, and splits across dedicated write and read microservices."
    )

    scene_4_narration = (
        f"Now, let's walk through the end-to-end high-level architecture. "
        f"{hld_desc} "
        f"At the edge, requests pass through the CDN and API Gateway which enforce rate limiting and SSL termination. "
        f"On the write path, requests are persisted in our primary distributed datastore with low-latency key allocation. "
        f"On the performance-critical read path, lookups query our distributed cache first, only falling back to disk on misses. "
        f"Meanwhile, asynchronous events are streamed via message brokers for background processing and analytics."
    )

    scenes.append(
        Scene(
            id="04_architecture",
            chapter_title="High-Level Architecture",
            narration_text=scene_4_narration,
            visual_config=SlideVisualConfig(
                slide_type="architecture",
                header_tag="STEP 3: SYSTEM ARCHITECTURE",
                title="End-to-End High-Level Design",
                subtitle="Tracing the read path, write path, caching tiers, and event pipelines",
                ascii_diagram=ascii_diag,
                highlight_text="Multi-Tier Caching | Async Analytics Pipeline | Zero-Collision Key Allocation",
            ),
        )
    )

    # ─── 5. Scene 5: Component Deep Dives ──────────────────────────────
    cdd_sec = next((s for s in problem.sections if s.type == "component-deep-dive"), None)
    subsections = cdd_sec.subsections if cdd_sec else []
    
    component_cards = []
    comp_narrations = []
    
    for sub in subsections[:6]:
        desc = sub.paragraphs[0] if sub.paragraphs else (sub.bullet_points[0] if sub.bullet_points else "")
        points = sub.bullet_points[:3] or sub.paragraphs[:2]
        component_cards.append({
            "name": sub.title,
            "summary": desc,
            "details": points,
        })
        comp_narrations.append(f"For the {sub.title}: {desc}")

    scene_5_narration = (
        f"Let's dive deep into the core components. "
        f"{' '.join(comp_narrations[:4])} "
        f"By decoupling write ingestion from read fulfillment and offloading analytical computations to streaming workers, "
        f"each tier scales independently without contending for shared locks or database connections."
    )

    scenes.append(
        Scene(
            id="05_components",
            chapter_title="Component Deep Dives",
            narration_text=scene_5_narration,
            visual_config=SlideVisualConfig(
                slide_type="component_cards",
                header_tag="STEP 4: COMPONENT DEEP DIVES",
                title="Core Building Blocks & Services",
                subtitle="Detailed breakdown of responsibilities, scaling mechanics, and coordination",
                cards=component_cards or [
                    {"name": "API Gateway Tier", "summary": "Token bucket rate limiting, JWT authentication, and request routing."},
                    {"name": "Key Generation / Write Service", "summary": "Offline pre-generation of unique keys to eliminate runtime collision overhead."},
                    {"name": "Read & Caching Tier", "summary": "Multi-layer cache-aside with in-memory L1 and distributed Redis cluster."},
                    {"name": "Storage & Analytics Pipeline", "summary": "LSM-tree persistence paired with Kafka and stream aggregators."},
                ],
            ),
        )
    )

    # ─── 6. Scene 6: Data Models & Schema Design ───────────────────────
    dm_sec = next((s for s in problem.sections if s.type == "data-model"), None)
    code_blocks = []
    if dm_sec:
        for cb in dm_sec.code_blocks:
            code_blocks.append(cb)
        for sub in dm_sec.subsections:
            for cb in sub.code_blocks:
                code_blocks.append(cb)

    primary_code = code_blocks[0].code if code_blocks else "CREATE TABLE data_records (\n  id UUID PRIMARY KEY,\n  created_at TIMESTAMP,\n  payload TEXT\n);"
    code_lang = code_blocks[0].language if code_blocks else "sql"

    scene_6_narration = (
        f"Data model design is fundamental to system scalability. "
        f"Our primary access patterns require constant-time lookups. "
        f"Choosing the right partition key ensures even data distribution across storage nodes without hot partitions. "
        f"Additionally, setting row-level time-to-live attributes allows expired records to be cleaned up automatically "
        f"during background database compactions without requiring expensive scheduled cron jobs."
    )

    scenes.append(
        Scene(
            id="06_data_model",
            chapter_title="Data Model & Schema Design",
            narration_text=scene_6_narration,
            visual_config=SlideVisualConfig(
                slide_type="code_schema",
                header_tag="STEP 5: DATA MODEL & PERSISTENCE",
                title="Database Schemas & Partitioning",
                subtitle="Optimized partition keys, indexing strategy, and automated TTL compaction",
                code=primary_code[:500],
                code_lang=code_lang,
                cards=[
                    {"name": "Partition Key Strategy", "summary": "Even hash distribution across cluster nodes to eliminate write hotspots."},
                    {"name": "Clustering & Ordering", "summary": "Time-series clustering allows fast descending retrieval for user dashboards."},
                    {"name": "TTL Compaction", "summary": "Native database row-level expiration eliminates background garbage collection overhead."},
                ],
            ),
        )
    )

    # ─── 7. Scene 7: Fault Tolerance & Resilience ──────────────────────
    ft_sec = next((s for s in problem.sections if s.type == "fault-tolerance"), None)
    ft_table = ft_sec.tables[0] if ft_sec and ft_sec.tables else None
    
    ft_subsections = ft_sec.subsections if ft_sec else []
    ft_cards = []
    for sub in ft_subsections[:4]:
        ft_cards.append({
            "name": sub.title,
            "summary": sub.bullet_points[0] if sub.bullet_points else (sub.paragraphs[0] if sub.paragraphs else ""),
            "details": sub.bullet_points[:2],
        })

    scene_7_narration = (
        f"Now let's examine fault tolerance and operational resilience. "
        f"At high scale, node failures, cache stampedes, and viral traffic spikes are inevitable. "
        f"To prevent thundering herd problems when a hot cache key expires, we employ singleflight request coalescing "
        f"so only one request reaches the database while concurrent requests await the cached result. "
        f"Furthermore, multi-region replication and automated circuit breakers protect against datacenter outages."
    )

    scenes.append(
        Scene(
            id="07_fault_tolerance",
            chapter_title="Fault Tolerance & Edge Cases",
            narration_text=scene_7_narration,
            visual_config=SlideVisualConfig(
                slide_type="component_cards",
                header_tag="STEP 6: FAULT TOLERANCE & RESILIENCE",
                title="Mitigating Outages & Traffic Surges",
                subtitle="Handling cache stampedes, viral hot keys, node failovers, and split-brain scenarios",
                cards=ft_cards or [
                    {"name": "Cache Stampede Mitigation", "summary": "Request coalescing (singleflight) and TTL jitter prevent database thundering herds."},
                    {"name": "Viral Hot Key Absorption", "summary": "In-process L1 application cache absorbs extreme bursts before hitting Redis."},
                    {"name": "Quorum Replication & Failover", "summary": "Multi-region cluster with automated masterless node failover promotion."},
                    {"name": "Circuit Breakers & Retries", "summary": "Exponential backoff with jitter avoids cascading service degradation."},
                ],
            ),
        )
    )

    # ─── 8. Scene 8: Engineering Trade-offs & Senior Probes ───────────
    to_sec = next((s for s in problem.sections if s.type == "trade-offs"), None)
    tradeoff_tables = to_sec.tables if to_sec else []
    probes = problem.senior_depth.probes if problem.senior_depth else []

    probe_narrations = []
    probe_cards = []
    for p in probes[:3]:
        probe_narrations.append(f"When asked '{p.question}': the senior answer is {p.answer[:160]}...")
        probe_cards.append({
            "question": p.question,
            "answer": p.answer,
            "level": p.level.upper(),
        })

    scene_8_narration = (
        f"In senior and staff system design interviews, demonstrating deep trade-off reasoning is what sets top candidates apart. "
        f"{' '.join(probe_narrations[:2])} "
        f"Always justify your choices by referencing concrete latency budgets, availability requirements, and operational complexity."
    )

    scenes.append(
        Scene(
            id="08_tradeoffs",
            chapter_title="Engineering Trade-offs & Senior Probes",
            narration_text=scene_8_narration,
            visual_config=SlideVisualConfig(
                slide_type="probes",
                header_tag="STEP 7: SENIOR INTERVIEW TRADE-OFFS",
                title="Architectural Trade-Offs & Probes",
                subtitle="Staff-level deep dives on collisions, status codes, and consistency models",
                cards=probe_cards or [
                    {"question": "Why choose pre-generated keys over hashing?", "answer": "Pre-generation eliminates runtime collision checks and database retries in O(1) time.", "level": "SENIOR"},
                    {"question": "How do HTTP 301 vs 302 redirects compare?", "answer": "302 enables real-time click tracking on every visit, while 301 caches at the browser edge.", "level": "STAFF"},
                ],
            ),
        )
    )

    # ─── 9. Scene 9: Summary & Architecture Wrap-Up ────────────────────
    scene_9_narration = (
        f"To wrap up our design for {problem.title}: we designed a high-throughput, fault-tolerant architecture "
        f"capable of serving billions of requests with sub-10-millisecond latency. "
        f"We decoupled read and write paths, introduced multi-layer caching, streamlined key allocation, "
        f"and isolated analytics into an asynchronous streaming pipeline. "
        f"Thank you for watching! Check out the description below for timestamps, full schemas, and further reading."
    )

    scenes.append(
        Scene(
            id="09_summary",
            chapter_title="Summary & System Design Takeaways",
            narration_text=scene_9_narration,
            visual_config=SlideVisualConfig(
                slide_type="summary",
                header_tag="SYSTEM DESIGN CHEAT SHEET",
                title=f"{problem.title} — Summary",
                subtitle="Key architectural takeaways and interview checklist",
                bullet_groups=[
                    {
                        "category": "Core Architecture Highlights",
                        "items": [
                            "Decoupled write and read service tiers for independent horizontal scaling",
                            "Multi-layer caching (CDN Edge → L1 In-Memory → Distributed Redis Cluster)",
                            "Zero-collision batched key generation service with high write availability",
                            "Asynchronous analytics streaming via Kafka, Flink, and ClickHouse OLAP",
                        ]
                    },
                    {
                        "category": "Interview Success Tips",
                        "items": [
                            "Highlight the 100:1 read-to-write ratio early in the discussion",
                            "Explain HTTP 301 vs 302 redirect tracking trade-offs",
                            "Connect cache-hit assumptions directly to the p99 latency SLO target",
                        ]
                    }
                ],
            ),
        )
    )

    return Storyboard(problem=problem, scenes=scenes)
