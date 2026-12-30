# Ingestion of layouts, tables, scans and other multimodal documents

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A fee schedule has two columns, the parser reads straight across both and the assistant quotes the business fee to a personal customer. A scanned appendix yields an empty string, the job reports success and nobody learns that the appendix is unsearchable. Ingestion failures rarely raise errors, and nothing downstream can recover text that was lost or scrambled here.

## Mental model

Parsing is a lossy translation from a page made for human eyes into a structured document made for programs. A PDF mostly records which glyphs and shapes to draw at which positions. Paragraphs, columns, reading order and table cells often have to be inferred, and every inference can be wrong.

Three invariants keep the errors manageable:

1. **Every extracted element points back to its source**, meaning document version, page and region, so a person can check it.
2. **Success is recorded per page and per element**, not per file. A file where one page in fifty failed is not a successful file.
3. **Output is derived and versioned.** Keep the original bytes, so a better parser can replace the result later.

## How it works

### Route by what each page contains

Decide per page, because one file can mix exported text, scanned signatures and pasted screenshots.

| Input | What you have | Main risk |
|---|---|---|
| Born-digital PDF page | Positioned glyphs, sometimes structure tags | Wrong reading order, fonts that map to garbage characters |
| Scanned page or photo | Pixels only | Recognition errors, skew, faint text |
| Scan with a hidden text layer | Pixels plus earlier OCR output | Trusting poor OCR because a text layer exists |
| HTML and office formats | Explicit headings, lists and tables | Navigation noise, hidden content, comments and tracked changes |
| Figures, diagrams, charts | Meaning carried by layout and graphics | Silently dropped |

Where a format already carries structure, read it directly. Rendering a word processor file to PDF and then guessing the headings again throws information away. Decide deliberately whether hidden sheets, speaker notes, comments and deleted revisions are content, because they often hold things the author did not mean to publish.

### The pipeline

```mermaid
flowchart TB
    U["Uploaded file<br/>(untrusted)"] --> O[("Original bytes,<br/>immutable")]
    O --> C{"Page has usable<br/>text layer?"}
    subgraph sandbox["Isolated parser workers"]
        C -->|"yes"| T["Extract glyphs<br/>and positions"]
        C -->|"no"| R["Render and OCR"]
        T --> L["Layout: regions,<br/>order, tables, figures"]
        R --> L
    end
    L --> Q{"Page checks<br/>pass?"}
    Q -->|"yes"| M[("Document model<br/>with provenance")]
    Q -->|"no"| E["Escalate to a<br/>stronger extractor"]
    E --> G{"Checks pass?"}
    G -->|"yes"| M
    G -->|"no, or timeout"| H["Quarantine page,<br/>mark document partial"]
    M --> K["Chunking"]
```

File parsers are large, complex code fed with attacker-supplied bytes. Run them without credentials or network access, with limits on memory, time, page count and decompressed size. See [sandboxed execution](../08-03-sandboxed-execution/README.md).

### Layout and reading order

Layout analysis splits a page into typed regions: title, heading, paragraph, list, table, figure, caption, footnote, header and footer. Reading order then sequences them.

Simple geometry works for simple pages. A recursive split on wide horizontal and vertical gaps (often called XY-cut) separates columns. It fails when no clean gap crosses a region, for example when a heading or figure spanning both columns sits tight against the text or blocks interlock, and when a table has wide gaps that look like a column break. Learned layout models handle more variety and still fail on layouts unlike their training data.

Then repair what page boundaries broke. Join paragraphs and lists that continue overleaf, undo end-of-line hyphenation without destroying real hyphens in identifiers and remove running headers and page numbers. Keep a footnote attached to its marker, because "except as noted below" is often the part that matters.

### Tables

A table needs three separate results: where it is, its grid of rows, columns and spanning cells, and the text in each cell. Store the grid, not a flattened string. The meaning of a cell is its value plus its row and column headers:

```json
{
  "element_id": "el_0193", "type": "table_cell",
  "page": 4, "bbox": [312.0, 188.5, 377.0, 201.0],
  "row_headers": ["International transfer"],
  "column_headers": ["Business", "Monthly fee"],
  "text": "12.00", "extractor": "layout-pipeline@7", "confidence": 0.91
}
```

For retrieval, serialise rows with their headers repeated, so that a row found alone still says which plan and which unit it belongs to. Units and qualifiers often sit in the caption or a footnote, so carry those too. Tables that continue across pages need their headers propagated, and borderless tables are a common source of shifted columns. Keep an image crop of the table so that a doubtful value can be verified.

### OCR, layout models and vision-language models

Classic OCR recognises characters and returns boxes and confidence scores. A layout pipeline adds region and table models on top. A vision-language model can take a page image and return markdown in one step, including handwriting or irregular forms that rule-based stages handle badly.

The failure shapes differ. OCR mistakes are mostly local, such as one character read as another. A letter inside a number is easy to spot, while a digit read as a different digit is not. A generative model can produce fluent text that is not on the page: it may skip a line, repeat a block, complete a truncated sentence or "correct" an unusual figure. Treat its output as a claim about the page. Cross-check numbers and identifiers against the text layer or a second extractor, and flag disagreements instead of letting either side win silently. Agreement lowers the risk and does not prove correctness, since both can misread the same smudge.

A page can also contain instructions aimed at a model, in visible or invisible text. A parsing model that follows them can corrupt its own output, and extracted text carries them into later prompts. Isolation of the parser does not stop that. See [prompt injection](../08-02-prompt-injection/README.md).

### Figures and charts

Keep the image crop, the caption and the sentences that refer to the figure. A generated description helps search find the figure. Label it as generated and do not cite it as if the source said it. Values read off a chart are estimates unless the data labels are printed, so mark them as such or show the figure itself.

### Provenance

Each element records document id and version, page number, bounding box, element type, parent heading, reading order position, extractor and version. Write down the coordinate convention. PDF coordinates and image pixels usually put the origin in different corners, and page rotation and crop boxes change the mapping, so normalise once and test by drawing boxes back onto rendered pages.

### Parse quality checks

No single score says a parse is right, so combine cheap signals and route suspicious pages onward.

```python
def page_problems(page):
    problems = []
    if page.ink_ratio > MIN_INK and len(page.text) < MIN_CHARS:
        problems.append("visible content but little text")
    if page.text and unreadable_share(page.text) > MAX_UNREADABLE:
        problems.append("garbled characters")
    for table in page.tables:
        if not table.grid_is_consistent():
            problems.append("overlapping or missing cells")
    if page.text_layer and page.ocr_text:
        if numbers(page.text_layer) != numbers(page.ocr_text):
            problems.append("extractors disagree on numbers")
    return problems
```

These are your own helpers, and the thresholds come from labelled pages. Recogniser confidence is useful for ranking pages for review, and should not be read as a calibrated probability. Where documents contain totals, check that extracted rows add up to them.

Keep a golden set of hard pages with hand-checked text, order and cells. Measure character error rate, reading order errors and cell accuracy by document type, because an average hides the one template that always fails.

### Re-ingestion

A new parser version changes text, element boundaries and therefore chunks and embeddings. Run it beside the old one on a sample, diff the results, review the pages that changed most and run retrieval evaluation before switching. Publish a document's new parse as one unit, as described in [freshness and deletion](../03-09-freshness-and-partitioning/README.md). An old citation should resolve against the version it cited, so keep that version's rendering for as long as retention rules allow, and no longer once the source is deleted.

## Worked example

[SIMULATED] Assume 1,000,000 pages, 30% of them scanned, 0.2 worker-seconds for a text-layer page and 3 worker-seconds for an OCR and layout page.

```text
text layer     700,000 x 0.2 s  =   140,000 worker-seconds
scanned        300,000 x 3 s    =   900,000 worker-seconds
total                           = 1,040,000 worker-seconds
20 workers, fully busy          = 52,000 s, about 14.4 hours
```

[SIMULATED] Now assume instead that every page goes to a vision-language model, at 1,500 input and 800 output tokens per page.

```text
input      1,000,000 x 1,500 = 1.5 billion tokens
output     1,000,000 x   800 = 0.8 billion tokens
```

Each parser upgrade may pay this again, which is why escalation usually beats sending everything to the most expensive extractor.

[SIMULATED] Why file-level success misleads. Assume pages fail independently with probability 0.01 and documents have 50 pages.

```text
P(document has at least one bad page) = 1 - 0.99 ^ 50 = about 40%
```

## Trade-offs

| Approach | You gain | You pay |
|---|---|---|
| Text layer extraction | Exact characters when fonts map correctly, cheap | Order and tables must be inferred |
| OCR plus layout models | Works on scans, gives boxes | Recognition errors, pipeline to operate |
| Vision-language model | Handles irregular pages | Cost, possible invented or omitted text, weaker coordinates |
| Escalation by checks | Spend goes to hard pages | Checks miss some bad pages |
| Human review of quarantine | Catches what tools cannot | Slow, needs prioritisation |

Start with the cheapest extractor that passes checks on your golden set, and escalate by page. Some vision-language systems return coordinates and some do not return reliable ones, so verify this before depending on region-level citations.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| A known fact is never retrieved | Page produced no text | Page status and character count | OCR fallback, alert on empty pages |
| Sentences mix two topics | Columns read across | Element order drawn on the page | Better layout stage for that template |
| Right table, wrong number | Shifted columns or lost header | Cell grid against the image crop | Table model, header propagation, review |
| Text is unreadable symbols | Font lacks a usable character mapping | Raw text layer | Treat as scanned and OCR it |
| Citation highlights the wrong place | Coordinate or rotation mismatch | Boxes overlaid on the render | Normalise coordinates, test rotated pages |
| Workers crash or hang on one file | Malformed or oversized input | Retry count per file | Limits, isolation, dead-letter after a few tries |
| Answers change after a parser upgrade | Re-parse altered text | Diff of old and new output | Shadow parse and evaluate before switching |

## Build it yourself

Generate twenty synthetic documents with known ground truth: two columns, a borderless table over two pages, a footnote, a rotated page and a scanned copy of some pages.

1. Extract with a text-layer library and record character, order and cell errors against the truth.
2. Add OCR for image pages and page checks that decide when to escalate.
3. Inject failures: make one page blank in the text layer only, swap two columns and feed a truncated file. Confirm each is flagged rather than indexed as success.
4. Draw every bounding box back onto the pages and count the ones that miss.

## Check your understanding

1. **Why decide the extraction route per page?** One file can mix pages with good text, poor hidden OCR and no text at all.
2. **Why store table cells with their headers?** A value without its row, column and unit cannot be interpreted or verified.
3. **How does a generative extractor fail differently from OCR?** It can produce fluent, plausible text that is not on the page.
4. **Why keep page and region for each element?** So citations and reviewers can check the claim against the original.
5. **What is wrong with a per-file success flag?** It hides failed pages inside documents that otherwise parsed.
6. **What does a parser upgrade affect downstream?** Text, chunks, embeddings, anchors and therefore retrieval results.

## Related topics

- [Chunking and document structure: units of retrieval and units of citation](../03-02-chunking-and-structure/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Permission-aware retrieval and tenant isolation](../03-08-permission-aware-retrieval/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)

## Further reading

- Smith, "An Overview of the Tesseract OCR Engine", ICDAR 2007.
- Xu et al., "LayoutLM: Pre-training of Layout and Text for Document Image Understanding", KDD 2020.
- Pfitzmann et al., "DocLayNet: A Large Human-Annotated Dataset for Document-Layout Segmentation", KDD 2022.
- Smock, Pesala and Abraham, "PubTables-1M: Towards Comprehensive Table Extraction from Unstructured Documents", CVPR 2022.
