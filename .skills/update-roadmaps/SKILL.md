---
name: update-roadmaps
description: Automatically updates SEO roadmaps when a new interview sheet, round, or core concept is added.
---

# Update Roadmaps

## Trigger
Use this skill whenever a new interview sheet, problem set, core concept, or machine coding round is added to the repository.

## Context
The repository contains several highly-optimized AI SEO roadmaps that funnel users to the core content. To maintain strong SEO and user experience, these roadmaps must always link to the latest and most relevant problem sheets and guides.

## Execution Steps

1. **Identify the New Content**
   - Note the path and slug of the new sheet/round (e.g., `/system-design/sheets/arch100` or `/machine-coding/sheets/maco100`).
   - Identify the category of the new content (System Design, Machine Coding, Databases, Microservices, etc.).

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
   - Do not remove existing links unless specifically requested by the user.

4. **Verify Sitemap**
   - Ensure the new sheet/round itself is present in `web/app/sitemap.ts`.
   - Update the `staticRoutes` or dynamic generators in `sitemap.ts` if necessary to ensure it gets indexed.
