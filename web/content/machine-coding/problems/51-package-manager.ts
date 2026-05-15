export const title = "Package Manager";
export const summary = "Design a package manager supporting package installation with dependency resolution, version constraint satisfaction, conflict detection, and lock file generation.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Dependency Graph Resolution";
export const content = `# Package Manager

## Problem statement

Design a package manager supporting package installation with dependency resolution, version constraint satisfaction, conflict detection, and lock file generation.

## Core entities

- \`Package\` with name, version (semantic), and \`List<Dependency>\`
- \`Dependency\` with package name and version range constraint (^, ~, >=)
- \`Registry\` as a \`Map<name, List<Package>>\` of available versions
- \`DependencyResolver\` building a resolved \`Map<name, version>\` via topological traversal
- \`LockFile\` pinning exact resolved versions for reproducible installs
- \`ConflictDetector\` finding packages requiring incompatible versions of the same dependency

## Key design decisions

- Depth-first resolution: resolve each dependency's dependencies recursively; backtrack on conflict
- Version constraint evaluation: \`^1.2.3\` → \`>=1.2.3 <2.0.0\`; \`~1.2.3\` → \`>=1.2.3 <1.3.0\`
- Lock file: records exact version for every transitive dependency — install from lock file skips resolution

## Critical interview points

- Diamond dependency: A→B@1, A→C, C→B@2 — resolve to a single compatible version or error
- Circular dependency: A→B→A — detect via DFS back-edge and report error
- SAT solver: general constraint satisfaction for complex version graphs — most real package managers use SAT

## Interview checklist

1. Parse dependency constraints into version range objects
2. DFS dependency resolution with visited map
3. Detect and report version conflicts
4. Detect circular dependencies with DFS back-edge check
5. Generate lock file from resolved graph; implement install-from-lock-file fast path`;
