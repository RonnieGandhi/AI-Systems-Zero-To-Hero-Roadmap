# Chunking and document structure: units of retrieval and units of citation

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A policy says refunds are allowed within the notice period, and the next paragraph says this does not apply to annual plans. The splitter puts them in different chunks, search returns only the first and the answer is confidently wrong although every word of it is in the source. Chunking decides which statements can be found together and which can be proved.

## Mental model

There are three units, and they do not have to be the same size.

- The **retrieval unit** is what you embed and index. Small and focused units match precisely.
- The **context unit** is what the model reads. It needs enough surrounding text to be interpreted correctly.
- The **citation unit** is what a person checks. It has to be a real span of a specific source version.

A chunker chooses all three and keeps the mapping between them. "What chunk size?" is only one part of that decision.

## How it works

### What a good chunk satisfies

It is about one thing. It can be understood with the little context you attach to it. It fits the embedding model's input limit, since some models and libraries truncate extra text without an error. It maps to an exact range in the source. These pull against each other: a whole chapter is interpretable and unfocused, a single sentence is focused and often meaningless.

### Choosing boundaries

| Method | How it splits | Where it breaks |
|---|---|---|
| Fixed window | Every N tokens, with overlap | Cuts sentences, tables and code arbitrarily |
| Recursive separators | Paragraph, then line, then sentence until it fits | Knows punctuation, not meaning or hierarchy |
| Structure-aware | Headings, lists, tables and code blocks from the parsed document | Depends on parse quality, uneven sizes |
| Semantic | Where similarity between neighbouring sentences drops | Extra compute, sensitive to thresholds |
| Model-proposed | A model marks the boundaries | Cost, variation between runs |

Structure-aware splitting is a sensible default when the [parsed document](../03-01-document-ingestion/README.md) has reliable headings, because authors already grouped related statements. Fall back to sentence-level splitting inside a section that is too large, and merge tiny neighbours that share a parent (the sketch below leaves that merge out).

```python
def chunk(section, path=()):
    path = path + (section.heading,)
    pieces, buffer = [], []
    for block in section.blocks:                  # paragraph, list, table, code
        if buffer and tokens(buffer + [block]) > MAX_TOKENS:
            pieces.append(make_chunk(path, buffer))
            buffer = []
        if tokens([block]) > MAX_TOKENS:
            pieces += [make_chunk(path, part) for part in split_block(block, MAX_TOKENS)]
        else:
            buffer.append(block)
    if buffer:
        pieces.append(make_chunk(path, buffer))
    for child in section.children:
        pieces += chunk(child, path)
    return pieces
```

`split_block` is where type matters, and it is your own function:

- **Tables** split between rows, repeating the column headers, caption and units in each part.
- **Lists** keep the lead-in sentence with every part. "You must not:" changes the meaning of each item.
- **Code** splits at function or class boundaries, keeping the signature.
- **Procedures** keep preconditions and warnings with the steps they govern.

### Overlap

Overlap repeats the end of one chunk at the start of the next, so a statement that is cut at a boundary and is shorter than the overlap appears whole in the next chunk. It does not connect a rule to an exception three paragraphs away or resolve "see section 4". It adds vectors, and near-identical neighbours can fill the result list. Use it to repair arbitrary cuts, deduplicate overlapping spans before building context and expect to need much less when boundaries follow structure.

### Hierarchy and parent-child retrieval

Index small children, then return their parent section, or a window of neighbouring chunks, to the model.

```mermaid
flowchart TB
    D["Parsed document tree"] --> P[("Parents:<br/>sections with offsets")]
    D --> C["Children:<br/>paragraphs or row groups"]
    C --> X["Add heading path,<br/>embed and index"]
    Q["Query"] --> S["Search children<br/>with access filter"]
    X --> S
    S --> G["Group hits by parent"]
    G --> F{"Parent fits<br/>the budget?"}
    P --> F
    F -->|"yes"| W["Pass whole parent<br/>if readable"]
    F -->|"no"| N["Pass hit plus readable<br/>neighbouring spans"]
    W --> A["Answer cites<br/>child spans"]
    N --> A
```

Several hits in one parent should add it once. The budget check matters, because one very long section can crowd out every other source. The access rule must cover what you return, not only what matched: if a parent or neighbour has different [permissions](../03-08-permission-aware-retrieval/README.md), expansion can leak text that the filter kept out of search.

A further step indexes summaries of sections, or of clusters of chunks as RAPTOR does, to serve broad questions. A summary is derived text that can be wrong or stale, so use it to find material and cite the underlying spans.

### Added context per chunk

"The limit was raised to 500" says nothing about which limit. Options include:

- Prefix the document title, heading path, product and effective date.
- Resolve the chunk's references with a sentence written by a model that reads the whole document.
- Run a long-context embedding model over the whole text, then pool the token vectors of each chunk separately, usually called late chunking. It needs a model and serving path that expose token vectors, and it sees only as much text as the model's input limit allows.

Keep **indexed text** (with additions) separate from **source text** (without). Only source text may be quoted or cited. A model-written sentence can be wrong, costs a call per chunk on every rebuild and must be regenerated when the document changes. Treat it as part of the pipeline version.

### Citation anchors

```json
{
  "chunk_id": "doc81:billing/refunds:9f2c",
  "doc_id": "doc81", "doc_version": 7,
  "heading_path": ["Billing", "Refunds"],
  "char_start": 10432, "char_end": 11190,
  "pages": [{"page": 6, "bbox": [72, 210, 523, 388]}],
  "parent_id": "doc81:billing",
  "text_hash": "9f2c", "chunker": "structure@3"
}
```

Avoid running chunk numbers as identity, since one inserted paragraph renumbers everything after it. An id built from heading path and content hash stays stable for unchanged text, which lets embeddings be reused and feedback stay attached. Repeated identical blocks under one heading still need a tie-breaker. The index record for one version adds `doc_version` to this key, so that old and new versions can coexist during an update.

Offsets refer to one canonical extracted text of one version. Have the answer name the chunk and quote the supporting words, then check in code that the quote occurs in that span. This catches invented quotes and wrong ids. It does not show that the quote supports the sentence citing it, which needs [groundedness evaluation](../03-10-retrieval-vs-generation-failures/README.md).

### Evaluating a chunking change

Label evidence as **source spans**, not chunk ids, or every change invalidates the labels. Compare configurations at an equal **context token budget**, because recall at a fixed number of results rewards larger chunks for returning more text.

```python
def span_recall(retrieved, gold_spans, budget):
    used, got = 0, set()
    for piece in retrieved:                       # ranked, after parent expansion
        if used + piece.tokens > budget:
            break
        used += piece.tokens
        got |= {(piece.doc_id, i) for i in range(piece.start, piece.end)}
    want = {(s.doc_id, i) for s in gold_spans for i in range(s.start, s.end)}
    return len(got & want) / len(want)
```

Report it with evidence density (evidence tokens over tokens sent), end-to-end answers, index size and ingestion cost. Break results down by document type and by question type, especially questions that need two distant passages. Compare on the same questions, pair by pair.

## Worked example

[SIMULATED] Chunks for one document of 10,000 tokens, size 500.

```text
chunks = ceil((length - overlap) / (size - overlap))

overlap   0:  ceil(10,000 / 500) = 20
overlap 100:  ceil( 9,900 / 400) = 25     25% more vectors, 24% more tokens to embed
```

[SIMULATED] Context size for the top 5 results.

```text
200-token chunks                      5 x 200   =  1,000 tokens
800-token chunks                      5 x 800   =  4,000 tokens
200-token children, 1,500 parents     up to
  (five different parents)            5 x 1,500 =  7,500 tokens
```

Comparing the first two at "top 5" compares a system allowed four times more text.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Small chunks | Precise matching and citation | Lost context, more vectors |
| Large chunks | Self-contained statements | Blurred embeddings, budget spent on filler |
| Parent-child | Precise match with fuller reading | Mapping to maintain, variable context size |
| Context prefix | Fragments become findable | Longer inputs, possible repetition across results |
| Model-written context | Resolves hard references | Build cost, can introduce errors |

Start with structure-aware chunks and a heading prefix, then add machinery for a failure your evaluation shows.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Answer omits an exception | Rule and exception split | Gold span across chunk boundaries | Keep the section, expand to parent |
| Right topic, unclear which product | Chunk lost its heading | Indexed text of the hit | Add heading path |
| Table values unattributable | Rows split from headers | Chunk text for the table | Repeat headers |
| Results are near copies | Heavy overlap or boilerplate | Span overlap among top results | Deduplicate, reduce overlap |
| Citations point at wrong text after an edit | Offsets applied to another version | Version on the citation | Pin version with offsets |
| Text near the end of long chunks never matches | Chunk exceeds embedding input limit | Token counts against the limit | Split before embedding |

## Build it yourself

Write synthetic policies with headings, exceptions, lists and one long table, and label forty questions with evidence spans.

1. Index fixed windows, then structure-aware chunks, then parent-child, and compare span recall at one budget.
2. Inject failures: split every rule from its exception, strip table headers and shift all offsets by one paragraph. Check which metric or validator catches each.
3. Edit one sentence near the top of a document and count how many chunk ids and embeddings change under each scheme.

## Check your understanding

1. **Why separate retrieval units from context units?** The text that matches best is often too small to interpret safely.
2. **What does overlap not fix?** Dependencies between distant passages and unresolved references.
3. **Why label spans instead of chunk ids?** Labels then survive any change of chunker.
4. **Why compare at a token budget?** Otherwise larger chunks win recall simply by returning more.
5. **Why keep added context out of citations?** The source never said it.
6. **What can parent expansion leak?** Text in the parent that the searcher is not allowed to read.

## Related topics

- [Ingestion of layouts, tables, scans and other multimodal documents](../03-01-document-ingestion/README.md)
- [Embedding models, similarity geometry and re-embedding migrations](../03-03-embeddings-and-similarity/README.md)
- [Two-stage ranking with bi-encoders and cross-encoders](../03-07-reranking/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)

## Further reading

- Sarthi et al., "RAPTOR: Recursive Abstractive Processing for Tree-Organized Retrieval", ICLR 2024.
- Chen et al., "Dense X Retrieval: What Retrieval Granularity Should We Use?", 2023.
- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", Transactions of the Association for Computational Linguistics, 2024.
