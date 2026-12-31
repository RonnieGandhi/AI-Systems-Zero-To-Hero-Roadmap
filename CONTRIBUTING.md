# Contributing to Engineering the AI Stack

Thank you for helping make this roadmap clearer, more accurate, and more useful. Contributions of all sizes are welcome—from fixing a typo or broken link to replacing a `[SIMULATED]` calculation with a reproducible measurement.

## What we especially welcome

- **Measured numbers replacing `[SIMULATED]` figures** — If you benchmark a calculation from a module on real hardware or a real workload, please include your hardware, software versions, command/script, methodology, and raw numbers so readers can reproduce it.
- **Technical corrections and clarifications** — Outdated framework details, subtle inaccuracies in formulas, missing edge cases, or clearer explanations.
- **Failure modes and operational lessons** — Real-world incidents, debugging steps, or trade-offs observed in production systems.
- **Diagrams and visual improvements** — Clean Mermaid or ASCII diagrams that clarify mechanics better than prose.
- **Broken links, references, and formatting fixes** — Including updated links to papers, official documentation, and cross-references between modules.

## Module structure & style conventions

Every study module lives at `tracks/<track>/<CC>-<MM>-<slug>/README.md` and follows a consistent structure:

1. **Title & metadata blockquote** (`> Study notes · <Track> · Chapter <N>: <Chapter>. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.`)
2. **Opening hook** — Concrete failure mode or question motivating the topic.
3. **`## Mental model`** — Core abstraction and invariants.
4. **`## How it works`** — Internal mechanics, formulas, and architecture.
5. **`## Worked example`** — Concrete calculation or walkthrough (mark calculated figures `[SIMULATED]` when not measured).
6. **`## Trade-offs`** — When to use, when not to, and what you pay.
7. **`## Failure modes and debugging`** — What breaks in production and how to diagnose it.
8. **`## Build it yourself`** — Practical exercise or prototype idea.
9. **`## Check your understanding`** — Short self-check questions with concise answers.
10. **`## Related topics`** — Relative links to neighboring modules.
11. **`## Further reading`** — Primary papers, specs, and authoritative docs.

Writing guidelines:

- **Be honest about evidence.** Never present an estimate or back-of-the-envelope figure as a measured benchmark. Mark calculated figures `[SIMULATED]` and state the assumptions explicitly.
- **Prefer primary sources** (papers, vendor architecture guides, RFCs, official docs) over secondary blog posts.
- **Keep prose crisp and concrete.** Write for practicing engineers; explain *why* a mechanism works and *how* it fails, not just definitions.
- **Match existing spelling and tone** within the file you are editing (note that many modules use British English, e.g. *optimisation*, *quantisation*, *modelling*).

## Before opening a pull request

Run the repository link validator to confirm no relative links or heading anchors are broken:

```bash
python3 .github/scripts/check_links.py
```

If you add, rename, or remove a module directory, also update:

- The parent track's `README.md` (`tracks/<track>/README.md`)
- The parent track's checklist (`tracks/<track>.md`)
- Any cross-references in `README.md` or neighboring modules' `## Related topics` sections

## License

By contributing to this repository, you agree that your contributions will be licensed under the [Creative Commons Attribution 4.0 International License (CC BY 4.0)](LICENSE).
