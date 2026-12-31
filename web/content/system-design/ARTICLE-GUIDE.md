# Writing a system design article

One Markdown file per problem: `content/system-design/articles/<slug>.md`. It replaces the old TSX article on the page.

**Read `articles/19-ride-hailing-uber.md` first.** The owner approved it as the depth bar. Match its voice, shape and depth. The `##` headings are the same on every page, and everything under them is specific to the problem.

## Who reads it

Mostly engineers with one to two years of experience, often on a phone, preparing for a 45-minute interview. Senior readers get the collapsible blocks.

## Voice

- Opinionated. Recommend one design, say why, and say when you would pick the other.
- Plain words, short sentences, active verbs. Second person.
- No filler, no textbook definitions, no generic advice that fits every problem.
- Explain a shared mechanism in one line and link to its guide. Spend words on what is specific to this problem.

## Shape

Readers scan for the standard interview steps, so these `##` headings are **fixed, in this order, with this exact wording**. The validator checks them. Keep each section tight.

Opening (no heading): two or three sentences on why this problem is interesting, which becomes the search description, then `> **The answer in 30 seconds.** ...`.

1. `## Functional requirements`: three to five numbered items, then an **Out of scope:** line.
2. `## Non-functional requirements`: a table `Requirement | Target | What it forces`, four to six rows with measurable targets.
3. `## Capacity estimates`: only numbers that change a decision. A short table `Estimate | Working | So what`, then the one sentence worth saying aloud.
4. `## Core entities`: a table `Entity | Holds | Found by`, three to six rows. This is the data model: name the keys, indexes and which store is the truth.
5. `## API design`: a code block with only the calls that matter, plus any retry or error rule that is specific here.
6. `## High-level design`: with `###` subsections. First the fork in the road (the one choice that shapes the design, a small comparison table, **My advice:**), then `### Draw this` with the architecture diagram and the order to build it up.
7. `## Deep dives`: three to five `###` subsections on the hard parts of *this* problem, headed as the questions an interviewer would ask. Each has a mechanism, a failure or trap, and a link.
8. `## Trade-offs`: a table `Choice | You gain | You give up`, three to five rows.
9. `## What costs candidates the offer`: a table of "They say" and "Say this instead", then one line on how deep to go by experience level.
10. `## 60-second recall`: five to seven bullets.

Then four to six depth blocks. Core (everything before them) is **2,200 to 3,500 words**. Say each thing once: a requirement, number or trade-off is not repeated in another section.

## Depth is the point

Thin pages were rejected. Depth comes from mechanisms, not from more adjectives or repetition.

- **Deep dives:** four to six `###` questions, 1,100 to 1,800 words together. Each one walks through: the obvious approach, **why it breaks** (with a number), the design that works (keys, query, script, schema or algorithm), and **what fails next** and how you recover.
- **Show it:** code, SQL, pseudo-code or a comparison table wherever it is clearer than prose. At least one figure inside the deep dives (a small `board` for a flow or state machine, or a `diagram`).
- **Data model:** under Core entities, follow the table with the keys, indexes and constraints that make the design correct.
- **End to end:** under High-level design, after "Draw this", add `### One request, end to end` (name it for the problem) as numbered steps.
- **Failures:** the last deep dive is a table of what breaks, what the user sees and how you recover.
- **Before designing:** after Out of scope, one **Ask before designing:** line with the two or three questions that change the design.
- **Depth blocks:** four to six, 150 to 300 words each, with a worked example or numbers.

## Depth blocks

```
:::depth Senior | Title | One-line takeaway that makes someone want to open it.
Markdown. 150 to 300 words.
:::
```

Level is `Senior` or `Staff`. No headings and no nested blocks inside. Include the second-best design here if the fork deserves it.

## Links

Link at least three guides at the point of decision, usually in a `>` callout. Use only files that exist:

- `/system-design/core-concepts/<folder>` from `content/system-design/core-concepts/`
- `/system-design/playbooks/<slug>` and `/system-design/technologies/<slug>` from those folders (file name without `.tsx`)
- `/system-design/problems/<slug>` for a closely related problem (one or two at most)

## The whiteboard under "Draw this"

Every article has the same kind of whiteboard as the key-value page: a ```` ```board ```` block. You list boxes and arrows, and the layout, arrow routing and the full board (requirements, numbers, entities and API panels, taken from your own sections) are produced for you.

````
```board
group green Serving path: client router leader followers
group blue Large values: chunker store

client [0,0] white: Client SDK | caches partition map | retries with same id
router [1,0] white: Router | finds the leader
leader [2,0] green: Leader | log + fsync | serves reads
followers [3,0] white: Followers | two other zones
chunker [0,1] white: Chunker | 4 MB pieces
store [1,1] yellow: Chunk store | append-only files

client -> router: put
router -> leader
leader -> followers: replicate
client -> chunker: large value
chunker -> store
```
````

- **Box:** `id [column,row] colour: Title | detail | detail`. Columns 0 to 3 (halves such as 1.5 allowed), rows 0 to 5. Title up to 23 characters, up to three detail lines of up to 31 characters each.
- **Shapes and icons** follow from the box title (database, cache, queue, object storage, client, phone, gateway, service, worker, external), so name boxes for what they are. Override with `yellow as queue` when the name misleads.
- **Colours:** `white` clients, routers and stateless steps, `blue` services, `green` the owner or commit point, `yellow` databases and storage, `purple` queues and streams, `red` cleanup or failure handling.
- **Arrows:** `a -> b: label` request, `a ..> b: label` asynchronous or background, `a !> b: label` cleanup or failure. Labels up to 22 characters, and only where they add something.
- **Groups:** one or two dashed areas naming the paths, such as "Write path" and "Read path": `group green|blue|purple|grey Label: id id id`. A group is the rectangle around its members, so keep members together and non-members outside it.
- **Size:** 7 to 12 boxes. Show the real mechanism: what each box does goes in its detail lines.
- **Layout:** put the main flow left to right in one row, stores directly below the service that writes them, asynchronous work in lower rows. Neighbouring boxes make clean arrows.

After the block, keep the short numbered list of the order to build it up on a real whiteboard.

Look at your board before finishing: `bun scripts/render-board.ts <slug> /tmp/boards-<slug>` prints any layout problems and writes a PNG. Open the PNG with the Read tool. Fix arrows that loop around or cross boxes by moving boxes.

Where a problem has imported whiteboards under `public/diagrams/hld/<slug>/`, use those instead of a board block: `![description](/diagrams/hld/<slug>/architecture-….svg "/diagrams/hld/<slug>/board-….svg")`, and figures as `![description](/diagrams/hld/<slug>/name.….svg)`.

## Other diagrams

For a sequence, state machine or pipeline inside the deep dives, use a second small `board` block or a ```` ```diagram ```` text drawing (at most 80 columns, lines must connect, no emoji). Include at least one such figure where a flow is hard to follow in words.

## Accuracy

- Sources: the reviewed brief in `curriculum/briefs/` (its **Resolve** list records errors in the old article that must not be repeated), then the existing `content.tsx` and `ascii.ts`.
- Check every calculation. State assumptions as assumptions in a natural way, such as "Take 100 million new links a month".
- Never claim exactly-once delivery, zero downtime or strong consistency without the mechanism that provides it.
- A timeout means unknown. A queue acknowledgement is not a database commit. A lease needs a fencing token. A cache is not the source of truth.

## Never publish

- Text copied or closely paraphrased from any third-party course, article or book. Write it yourself.
- Mentions of Hello Interview, source notes, report counts, candidate feedback, or "(assume)".
- Em dashes or semicolons in prose.

## Check

```
bun scripts/validate-articles.ts <slug> [<slug>...]
```
