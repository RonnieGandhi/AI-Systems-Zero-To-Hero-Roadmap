---
name: update-seo-assets
description: Automatically updates SEO roadmaps and regenerates the PUBLIC_SEO_README.md file when new content is added or sitemaps are modified.
---

# Update SEO Assets

## Trigger
Use this skill whenever:
- A new interview sheet, problem set, core concept, or machine coding round is added to the repository.
- The `web/app/sitemap.ts` is modified (e.g., adding or removing paths).

## Context
The repository heavily relies on strong SEO pipelines. It contains highly-optimized AI SEO roadmaps that funnel users to core content, as well as a massive `PUBLIC_SEO_README.md` file designed specifically for GitHub indexing. To prevent broken links or missing new content, both the roadmaps and the auto-generated README must be updated simultaneously.

## Execution Steps

### Step 1: Update the AI Roadmaps (If New Content Added)
1. **Identify the New Content**
   Note the path, slug, and category of the new sheet/round (e.g., `/system-design/sheets/arch100`).
2. **Check the 5 Core Roadmaps**
   Review the following 5 roadmap files located in `web/app/`:
   - `software-engineering-interview-roadmap/page.tsx`
   - `low-level-design-roadmap/page.tsx`
   - `staff-engineer-roadmap/page.tsx`
   - `database-design-roadmap/page.tsx`
   - `microservices-architecture-roadmap/page.tsx`
3. **Update Relevant Links**
   - For each roadmap, determine if the new content is highly relevant to one of its "Steps".
   - If relevant, add a new link object to the `links` array for that specific step.
   - Example format: `{ label: "Solve the New Arch100 Problems", href: "/system-design/sheets/arch100" }`

### Step 2: Verify Sitemap
- Ensure the new sheet, round, or roadmap itself is properly accounted for in `web/app/sitemap.ts`.
- Update the `staticRoutes` or dynamic generators in `sitemap.ts` if necessary so it gets indexed.

### Step 3: Regenerate the GitHub SEO Readme
Execute the following command from the `web` directory to automatically rebuild the `PUBLIC_SEO_README.md` file based on the latest codebase state (which you just updated in Steps 1 & 2):
```bash
cd web
bun run generate:readme
```
- Verify that the script outputs `✅ Generated massive SEO README`.

### Step 4: Commit
Add and commit the modified roadmaps, the `sitemap.ts`, and the regenerated `PUBLIC_SEO_README.md` file together.
