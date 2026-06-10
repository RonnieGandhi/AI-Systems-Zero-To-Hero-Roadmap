---
name: update-seo-readme
description: Regenerates the PUBLIC_SEO_README.md file whenever content or sitemap paths are modified.
---

# Update SEO Readme

## Trigger
Use this skill whenever:
- A new problem, core concept, or design pattern is added.
- The `web/app/sitemap.ts` is modified.
- An interview sheet or roadmap is updated.

## Context
The repository maintains a `PUBLIC_SEO_README.md` file designed specifically for GitHub indexing. This file acts as an SEO magnet, listing every single URL from `sitemap.ts` in a perfectly structured markdown format. To prevent broken links or missing new content, this README must be regenerated whenever the underlying content changes.

## Execution Steps

1. **Run the Generator Script**
   Execute the following command from the `web` directory to automatically rebuild the SEO Readme based on the latest codebase state:
   ```bash
   cd web
   bun run generate:readme
   ```

2. **Verify Output**
   - The script will output `✅ Generated massive SEO README at .../PUBLIC_SEO_README.md`.
   - Ensure the script succeeds without TS or import errors.

3. **Commit the Result**
   Add and commit the modified `PUBLIC_SEO_README.md` file along with the other content changes you were making so that the master branch stays in sync.
