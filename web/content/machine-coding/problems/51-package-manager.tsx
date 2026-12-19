"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo, useEffect } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Package Manager";
export const summary = "Design a package manager supporting package installation with dependency resolution, version constraint satisfaction, conflict detection, and lock file generation.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Dependency Graph Resolution";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;

class PackageVersion implements Comparable<PackageVersion> {
    private final int major;
    private final int minor;
    private final int patch;
    private final String prerelease;

    public PackageVersion(String versionStr) {
        String core = versionStr;
        int plus = core.indexOf('+');
        if (plus >= 0) core = core.substring(0, plus);   // build metadata never affects ordering
        int dash = core.indexOf('-');
        this.prerelease = dash >= 0 ? core.substring(dash + 1) : "";
        if (dash >= 0) core = core.substring(0, dash);

        String[] parts = core.split("\\\\.");
        try {
            this.major = Integer.parseInt(parts[0]);
            this.minor = parts.length > 1 ? Integer.parseInt(parts[1]) : 0;
            this.patch = parts.length > 2 ? Integer.parseInt(parts[2]) : 0;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Invalid version: " + versionStr);
        }
    }

    public int getMajor() { return major; }
    public int getMinor() { return minor; }
    public int getPatch() { return patch; }

    @Override
    public int compareTo(PackageVersion o) {
        if (this.major != o.major) return Integer.compare(this.major, o.major);
        if (this.minor != o.minor) return Integer.compare(this.minor, o.minor);
        if (this.patch != o.patch) return Integer.compare(this.patch, o.patch);
        // A prerelease sorts before the release with the same numbers
        if (this.prerelease.equals(o.prerelease)) return 0;
        if (this.prerelease.isEmpty()) return 1;
        if (o.prerelease.isEmpty()) return -1;
        return this.prerelease.compareTo(o.prerelease);
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof PackageVersion)) return false;
        PackageVersion that = (PackageVersion) o;
        return major == that.major && minor == that.minor && patch == that.patch
            && prerelease.equals(that.prerelease);
    }

    @Override
    public int hashCode() {
        return Objects.hash(major, minor, patch, prerelease);
    }

    @Override
    public String toString() {
        return major + "." + minor + "." + patch + (prerelease.isEmpty() ? "" : "-" + prerelease);
    }
}

class DependencyConstraint {
    private final String packageName;
    private final String constraint;

    public DependencyConstraint(String packageName, String constraint) {
        this.packageName = packageName;
        this.constraint = constraint;
    }

    public String getPackageName() { return packageName; }
    public String getConstraint() { return constraint; }

    public boolean isSatisfiedBy(PackageVersion version) {
        if (constraint.startsWith("^")) {
            PackageVersion base = new PackageVersion(constraint.substring(1));
            return version.compareTo(base) >= 0 && version.getMajor() == base.getMajor();
        } else if (constraint.startsWith("~")) {
            PackageVersion base = new PackageVersion(constraint.substring(1));
            return version.compareTo(base) >= 0 && version.getMajor() == base.getMajor() && version.getMinor() == base.getMinor();
        } else {
            PackageVersion base = new PackageVersion(constraint);
            return version.equals(base);
        }
    }
}

class PackageMetadata {
    private final String name;
    private final PackageVersion version;
    private final List<DependencyConstraint> dependencies;

    public PackageMetadata(String name, String version, List<DependencyConstraint> dependencies) {
        this.name = name;
        this.version = new PackageVersion(version);
        this.dependencies = dependencies;
    }

    public String getName() { return name; }
    public PackageVersion getVersion() { return version; }
    public List<DependencyConstraint> getDependencies() { return dependencies; }
}

class Registry {
    private final Map<String, List<PackageMetadata>> packages = new java.util.concurrent.ConcurrentHashMap<>();

    public synchronized void register(PackageMetadata pkg) {
        packages.computeIfAbsent(pkg.getName(), k -> new ArrayList<>()).add(pkg);
        packages.get(pkg.getName()).sort((a, b) -> b.getVersion().compareTo(a.getVersion()));
    }

    public synchronized List<PackageMetadata> getVersions(String packageName) {
        List<PackageMetadata> list = packages.get(packageName);
        if (list == null) return Collections.emptyList();
        return new ArrayList<>(list);
    }
}

class DependencyResolver {
    private final Registry registry;

    public DependencyResolver(Registry registry) {
        this.registry = registry;
    }

    public Map<String, String> resolve(String rootPackage, String rootVersionConstraint) throws Exception {
        Map<String, String> resolved = new LinkedHashMap<>();
        Set<String> visiting = new HashSet<>();
        resolveHelper(rootPackage, new DependencyConstraint(rootPackage, rootVersionConstraint), resolved, visiting);
        return resolved;
    }

    private void resolveHelper(String name, DependencyConstraint constraint, Map<String, String> resolved, Set<String> visiting) throws Exception {
        if (visiting.contains(name)) {
            throw new IllegalStateException("Circular dependency detected at package: " + name);
        }

        if (resolved.containsKey(name)) {
            PackageVersion resolvedVer = new PackageVersion(resolved.get(name));
            if (!constraint.isSatisfiedBy(resolvedVer)) {
                throw new IllegalStateException("Version conflict: " + name + " is already resolved to " + resolvedVer + " which does not satisfy constraint " + constraint.getConstraint());
            }
            return;
        }

        List<PackageMetadata> candidates = registry.getVersions(name);
        PackageMetadata selected = null;
        for (PackageMetadata candidate : candidates) {
            if (constraint.isSatisfiedBy(candidate.getVersion())) {
                selected = candidate;
                break;
            }
        }

        if (selected == null) {
            throw new IllegalArgumentException("No compatible version found for package " + name + " matching constraint " + constraint.getConstraint());
        }

        visiting.add(name);
        resolved.put(name, selected.getVersion().toString());

        for (DependencyConstraint dep : selected.getDependencies()) {
            resolveHelper(dep.getPackageName(), dep, resolved, visiting);
        }

        visiting.remove(name);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== INITIALIZING PACKAGE REGISTRY ===");
        Registry registry = new Registry();

        registry.register(new PackageMetadata("left-pad", "1.0.0", Collections.emptyList()));
        registry.register(new PackageMetadata("left-pad", "1.1.0", Collections.emptyList()));
        registry.register(new PackageMetadata("left-pad", "1.2.0", Collections.emptyList()));

        registry.register(new PackageMetadata("ui-utils", "2.0.0", Arrays.asList(
            new DependencyConstraint("left-pad", "^1.1.0")
        )));

        registry.register(new PackageMetadata("app", "1.0.0", Arrays.asList(
            new DependencyConstraint("left-pad", "^1.0.0"),
            new DependencyConstraint("ui-utils", "^2.0.0")
        )));

        DependencyResolver resolver = new DependencyResolver(registry);

        System.out.println("\\\\n=== 1. RESOLVING DIAMOND DEPENDENCY ===");
        try {
            Map<String, String> result = resolver.resolve("app", "^1.0.0");
            System.out.println("Successful Resolution: " + result);
        } catch (Exception e) {
            System.out.println("Resolution Failed: " + e.getMessage());
        }

        System.out.println("\\\\n=== 2. DETECTING STRICT VERSION CONFLICTS ===");
        registry.register(new PackageMetadata("logger", "1.5.0", Collections.emptyList()));
        registry.register(new PackageMetadata("logger", "2.0.0", Collections.emptyList()));
        registry.register(new PackageMetadata("auth-lib", "1.0.0", Arrays.asList(
            new DependencyConstraint("logger", "^1.0.0")
        )));
        registry.register(new PackageMetadata("conflict-app", "1.0.0", Arrays.asList(
            new DependencyConstraint("auth-lib", "^1.0.0"),
            new DependencyConstraint("logger", "~2.0.0")
        )));

        try {
            Map<String, String> result = resolver.resolve("conflict-app", "^1.0.0");
            System.out.println("Resolved conflict-app: " + result);
        } catch (Exception e) {
            System.out.println("Conflict Detected: " + e.getMessage() + " (Expected)");
        }

        System.out.println("\\\\n=== 3. DETECTING CIRCULAR DEPENDENCY ===");
        registry.register(new PackageMetadata("pkg-a", "1.0.0", Arrays.asList(new DependencyConstraint("pkg-b", "^1.0.0"))));
        registry.register(new PackageMetadata("pkg-b", "1.0.0", Arrays.asList(new DependencyConstraint("pkg-c", "^1.0.0"))));
        registry.register(new PackageMetadata("pkg-c", "1.0.0", Arrays.asList(new DependencyConstraint("pkg-a", "^1.0.0"))));

        try {
            Map<String, String> result = resolver.resolve("pkg-a", "^1.0.0");
            System.out.println("Resolved pkg-a: " + result);
        } catch (Exception e) {
            System.out.println("Circular Dependency: " + e.getMessage() + " (Expected)");
        }

        System.out.println("\\\\n=== 4. PRERELEASE VERSIONS ===");
        PackageVersion beta = new PackageVersion("1.0.0-beta");
        System.out.println("Parsed " + beta + ", sorts before 1.0.0: " + (beta.compareTo(new PackageVersion("1.0.0")) < 0));
        try {
            new PackageVersion("1.x.0");
        } catch (IllegalArgumentException e) {
            System.out.println("Rejected: " + e.getMessage());
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class PackageVersion {
  public readonly major: number;
  public readonly minor: number;
  public readonly patch: number;
  public readonly prerelease: string;

  constructor(versionStr: string) {
    let core = versionStr;
    const plus = core.indexOf("+");
    if (plus >= 0) core = core.substring(0, plus); // build metadata never affects ordering
    const dash = core.indexOf("-");
    this.prerelease = dash >= 0 ? core.substring(dash + 1) : "";
    if (dash >= 0) core = core.substring(0, dash);

    const parts = core.split(".").map(Number);
    if (parts.some((p) => !Number.isInteger(p) || p < 0)) {
      throw new Error("Invalid version: " + versionStr);
    }
    this.major = parts[0];
    this.minor = parts[1] ?? 0;
    this.patch = parts[2] ?? 0;
  }

  public compareTo(other: PackageVersion): number {
    if (this.major !== other.major) return this.major - other.major;
    if (this.minor !== other.minor) return this.minor - other.minor;
    if (this.patch !== other.patch) return this.patch - other.patch;
    // A prerelease sorts before the release with the same numbers
    if (this.prerelease === other.prerelease) return 0;
    if (this.prerelease === "") return 1;
    if (other.prerelease === "") return -1;
    return this.prerelease < other.prerelease ? -1 : 1;
  }

  public equals(other: PackageVersion): boolean {
    return this.compareTo(other) === 0;
  }

  public toString(): string {
    return this.major + "." + this.minor + "." + this.patch + (this.prerelease === "" ? "" : "-" + this.prerelease);
  }
}

export class DependencyConstraint {
  constructor(
    public readonly packageName: string,
    public readonly constraint: string
  ) {}

  public isSatisfiedBy(version: PackageVersion): boolean {
    if (this.constraint.startsWith("^")) {
      const base = new PackageVersion(this.constraint.substring(1));
      return version.compareTo(base) >= 0 && version.major === base.major;
    } else if (this.constraint.startsWith("~")) {
      const base = new PackageVersion(this.constraint.substring(1));
      return version.compareTo(base) >= 0 && version.major === base.major && version.minor === base.minor;
    } else {
      const base = new PackageVersion(this.constraint);
      return version.equals(base);
    }
  }
}

export class PackageMetadata {
  public readonly version: PackageVersion;
  constructor(
    public readonly name: string,
    versionStr: string,
    public readonly dependencies: DependencyConstraint[] = []
  ) {
    this.version = new PackageVersion(versionStr);
  }
}

export class Registry {
  private packages = new Map<string, PackageMetadata[]>();

  public register(pkg: PackageMetadata): void {
    if (!this.packages.has(pkg.name)) {
      this.packages.set(pkg.name, []);
    }
    const list = this.packages.get(pkg.name)!;
    list.push(pkg);
    list.sort((a, b) => b.version.compareTo(a.version));
  }

  public getVersions(packageName: string): PackageMetadata[] {
    return this.packages.get(packageName) || [];
  }
}

export class DependencyResolver {
  constructor(private readonly registry: Registry) {}

  public resolve(rootPackage: string, rootVersionConstraint: string): Record<string, string> {
    const resolved: Record<string, string> = {};
    const visiting = new Set<string>();

    const resolveHelper = (name: string, constraint: DependencyConstraint): void => {
      if (visiting.has(name)) {
        throw new Error("Circular dependency detected at package: " + name);
      }

      if (resolved[name] !== undefined) {
        const resolvedVer = new PackageVersion(resolved[name]);
        if (!constraint.isSatisfiedBy(resolvedVer)) {
          throw new Error("Version conflict: " + name + " is resolved to " + resolvedVer + " but constraint demands " + constraint.constraint);
        }
        return;
      }

      const candidates = this.registry.getVersions(name);
      let selected: PackageMetadata | null = null;
      for (const candidate of candidates) {
        if (constraint.isSatisfiedBy(candidate.version)) {
          selected = candidate;
          break;
        }
      }

      if (!selected) {
        throw new Error("No compatible version found for package " + name + " with constraint " + constraint.constraint);
      }

      visiting.add(name);
      resolved[name] = selected.version.toString();

      for (const dep of selected.dependencies) {
        resolveHelper(dep.packageName, dep);
      }

      visiting.delete(name);
    };

    resolveHelper(rootPackage, new DependencyConstraint(rootPackage, rootVersionConstraint));
    return resolved;
  }
}

export class Main {
  public static run(): void {
    console.log("=== TYPESCRIPT PACKAGE MANAGER SIMULATOR ===");
    const registry = new Registry();

    registry.register(new PackageMetadata("left-pad", "1.0.0"));
    registry.register(new PackageMetadata("left-pad", "1.1.0"));
    registry.register(new PackageMetadata("left-pad", "1.2.0"));
    registry.register(new PackageMetadata("ui-utils", "2.0.0", [
      new DependencyConstraint("left-pad", "^1.1.0")
    ]));
    registry.register(new PackageMetadata("app", "1.0.0", [
      new DependencyConstraint("left-pad", "^1.0.0"),
      new DependencyConstraint("ui-utils", "^2.0.0")
    ]));

    const resolver = new DependencyResolver(registry);
    console.log("\\\\n=== 1. DIAMOND RESOLUTION ===");
    try {
      const lockfile = resolver.resolve("app", "^1.0.0");
      console.log("Lockfile generated:", lockfile);
    } catch (e: any) {
      console.error("Resolution failed:", e.message);
    }

    console.log("\\\\n=== 4. PRERELEASE VERSIONS ===");
    const beta = new PackageVersion("1.0.0-beta");
    console.log("Parsed " + beta + ", sorts before 1.0.0: " + (beta.compareTo(new PackageVersion("1.0.0")) < 0));
    try {
      new PackageVersion("1.x.0");
    } catch (e: any) {
      console.log("Rejected: " + e.message);
    }
  }
}


// Run the demo (directly executable).
Main.run();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from typing import List, Dict, Set

class PackageVersion:
    def __init__(self, version_str: str):
        core = version_str.split("+")[0]  # build metadata never affects ordering
        core, _, self.prerelease = core.partition("-")
        try:
            parts = [int(p) for p in core.split(".")]
        except ValueError:
            raise ValueError(f"Invalid version: {version_str}")
        self.major = parts[0] if len(parts) > 0 else 0
        self.minor = parts[1] if len(parts) > 1 else 0
        self.patch = parts[2] if len(parts) > 2 else 0

    def __lt__(self, other: 'PackageVersion') -> bool:
        if self.major != other.major: return self.major < other.major
        if self.minor != other.minor: return self.minor < other.minor
        if self.patch != other.patch: return self.patch < other.patch
        # A prerelease sorts before the release with the same numbers
        if self.prerelease == other.prerelease: return False
        if self.prerelease == "": return False
        if other.prerelease == "": return True
        return self.prerelease < other.prerelease

    def __le__(self, other: 'PackageVersion') -> bool:
        return self < other or self == other

    def __gt__(self, other: 'PackageVersion') -> bool:
        return not (self <= other)

    def __ge__(self, other: 'PackageVersion') -> bool:
        return not (self < other)

    def __eq__(self, other: 'PackageVersion') -> bool:
        return (self.major == other.major and self.minor == other.minor
                and self.patch == other.patch and self.prerelease == other.prerelease)

    def __str__(self) -> str:
        suffix = f"-{self.prerelease}" if self.prerelease else ""
        return f"{self.major}.{self.minor}.{self.patch}{suffix}"

class DependencyConstraint:
    def __init__(self, package_name: str, constraint: str):
        self.package_name = package_name
        self.constraint = constraint

    def is_satisfied_by(self, version: PackageVersion) -> bool:
        if self.constraint.startswith("^"):
            base = PackageVersion(self.constraint[1:])
            return version >= base and version.major == base.major
        elif self.constraint.startswith("~"):
            base = PackageVersion(self.constraint[1:])
            return version >= base and version.major == base.major and version.minor == base.minor
        else:
            base = PackageVersion(self.constraint)
            return version == base

class PackageMetadata:
    def __init__(self, name: str, version_str: str, dependencies: List[DependencyConstraint] = None):
        self.name = name
        self.version = PackageVersion(version_str)
        self.dependencies = dependencies if dependencies is not None else []

class Registry:
    def __init__(self):
        self.packages: Dict[str, List[PackageMetadata]] = {}

    def register(self, pkg: PackageMetadata):
        if pkg.name not in self.packages:
            self.packages[pkg.name] = []
        self.packages[pkg.name].append(pkg)
        self.packages[pkg.name].sort(key=lambda x: x.version, reverse=True)

    def get_versions(self, package_name: str) -> List[PackageMetadata]:
        return self.packages.get(package_name, [])

class DependencyResolver:
    def __init__(self, registry: Registry):
        self.registry = registry

    def resolve(self, root_package: str, root_constraint: str) -> Dict[str, str]:
        resolved: Dict[str, str] = {}
        visiting: Set[str] = set()

        def resolve_helper(name: str, constraint: DependencyConstraint):
            if name in visiting:
                raise ValueError(f"Circular dependency detected at package: {name}")

            if name in resolved:
                resolved_ver = PackageVersion(resolved[name])
                if not constraint.is_satisfied_by(resolved_ver):
                    raise ValueError(f"Version conflict: {name} is already resolved to {resolved_ver} but constraint is {constraint.constraint}")
                return

            candidates = self.registry.get_versions(name)
            selected = None
            for candidate in candidates:
                if constraint.is_satisfied_by(candidate.version):
                    selected = candidate
                    break

            if selected is None:
                raise ValueError(f"No compatible version found for package {name} with constraint {constraint.constraint}")

            visiting.add(name)
            resolved[name] = str(selected.version)

            for dep in selected.dependencies:
                resolve_helper(dep.package_name, dep)

            visiting.remove(name)

        resolve_helper(root_package, DependencyConstraint(root_package, root_constraint))
        return resolved

if __name__ == '__main__':
    print("=== PYTHON PACKAGE MANAGER SIMULATION ===")
    reg = Registry()
    reg.register(PackageMetadata("left-pad", "1.0.0"))
    reg.register(PackageMetadata("left-pad", "1.1.0"))
    reg.register(PackageMetadata("left-pad", "1.2.0"))
    reg.register(PackageMetadata("ui-utils", "2.0.0", [DependencyConstraint("left-pad", "^1.1.0")]))
    reg.register(PackageMetadata("app", "1.0.0", [
        DependencyConstraint("left-pad", "^1.0.0"),
        DependencyConstraint("ui-utils", "^2.0.0")
    ]))
    
    resolver = DependencyResolver(reg)
    print("\\n=== 1. RESOLVING COHERENT DIAMOND ===")
    try:
        lockfile = resolver.resolve("app", "^1.0.0")
        print("Success:", lockfile)
    except Exception as e:
        print("Failed:", e)

    print("\\n=== 4. PRERELEASE VERSIONS ===")
    beta = PackageVersion("1.0.0-beta")
    print(f"Parsed {beta}, sorts before 1.0.0: {beta < PackageVersion('1.0.0')}")
    try:
        PackageVersion("1.x.0")
    except ValueError as e:
        print(f"Rejected: {e}")
`;

export const content: ProblemContent = {
  slug: "51-package-manager",
  quickCard: {
    kind: "lld",
    entities: [
      "DependencyResolver",
      "Registry",
      "PackageMetadata",
      "DependencyConstraint",
      "PackageVersion",
    ],
    patterns: [
      { pattern: "Repository", where: "`Registry` hides storage behind `register()` and `getVersions()`, which returns candidates newest first." },
      { pattern: "Immutable Value Object", where: "`PackageVersion` has only final fields and compares by major, minor, patch and then prerelease." },
    ],
    keyIdea: "Resolve by depth-first search, pinning the highest version that satisfies each constraint. A shared package is pinned once, and every revisit must still satisfy the new constraint or resolution fails. The output is a flat name-to-version map, the lock file.",
    hazard: "A cycle recursing forever, or being mistaken for a diamond revisit. `visiting` holds the live DFS path and is checked before the pinned map, so a back edge aborts. It is local to each `resolve()` call.",
    extensions: [
      "Backtrack to an older version when the greedy highest pick causes a conflict, instead of failing straight away.",
      "Add `>=` or `||` ranges as new `DependencyConstraint` forms without touching the resolver.",
      "Reuse a written lock file by verifying each pinned version still satisfies its constraints rather than searching again.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does resolve check visiting before the resolved map?",
        answer: "A back edge and a diamond both reach a name that is already pinned. In resolveHelper a package goes into resolved before its children run, so checking resolved first would treat pkg-a returning from pkg-c as a harmless revisit and skip the cycle. Because visiting holds only the live DFS path, it is checked first and throws. A finished package leaves visiting, so a true diamond falls to the resolved check and only compares the constraint.",
        level: "senior",
      },
      {
        question: "app needs left-pad ^1.0.0 first and another package needs ~1.1.0. Why does it fail and how do you fix it?",
        answer: "The resolver is greedy. The first constraint pins left-pad to 1.2.0, the highest match, then the tilde constraint rejects 1.2.0 and resolveHelper throws a version conflict even though 1.1.0 satisfies both. The result depends on declaration order. To backtrack I would loop over candidates from getVersions, pin one, recurse, and on failure remove the pins added since and try the next. The cost is exponential worst cases, so cache failed name and version pairs.",
        level: "staff",
      },
      {
        question: "Product asks for greater than or equal ranges and or ranges. What do you touch?",
        answer: "All matching lives in the if else chain inside DependencyConstraint.isSatisfiedBy, keyed on the caret and tilde prefixes, and it reparses the base version on every call. The resolver does not change. I would parse the string once into a small VersionRange interface with caret, tilde, exact, minimum and union implementations, and keep DependencyConstraint as a holder. That removes the growing branch. The cost is a parser, and bad strings must fail at registration instead of at resolve time.",
        level: "senior",
      },
      {
        question: "Registration happens while resolutions run. What can go wrong?",
        answer: "Each Registry method is synchronized and getVersions returns a copy, so no thread sees a half sorted list. But one resolve calls getVersions many times, so a register between two calls can give package A the old list and package B the new one, and the lock file mixes registry states. I would snapshot the registry at the start of resolve, either by copying the map or by stamping a version number. Per call state in resolved and visiting is already unshared.",
        level: "senior",
      },
      {
        question: "The registry grows to millions of versions and moves behind a network. What breaks first?",
        answer: "Registry.register sorts the whole list on every insert and getVersions copies it on each call, which is fine in memory but wasteful at scale. With a remote registry each getVersions becomes a call, and the same package can be fetched repeatedly in one resolve. I would memoize metadata per resolve call, fetch lazily, and keep versions in a sorted tree. Reusing a written lock file would skip the search, but must still verify each pin satisfies its constraints.",
        level: "staff",
      },
      {
        question: "How would you test the version rules and the resolve output deterministically?",
        answer: "Everything is pure in memory logic, so no clock or threads are needed. I build a Registry with fixed packages and assert the LinkedHashMap from resolve, whose order is the depth first order, so the test pins it. A table test covers isSatisfiedBy for caret, tilde and exact at the edges, such as 1.9.9 against ^1.0.0 and 2.0.0 against it. A prerelease string like 1.0.0-beta parses into a prerelease field and sorts before 1.0.0, while 1.x.0 throws IllegalArgumentException, and both belong in the table test.",
        level: "senior",
      },
      {
        question: "Why this greedy depth first walk and not a SAT or PubGrub style solver?",
        answer: "The DFS in resolveHelper is easy to read, keeps one flat name to version map, and is correct when constraints are compatible. It is not complete, because it never revisits a pick, so it can reject a satisfiable graph. A solver gives completeness and good conflict explanations but costs far more code and a clause database. I would keep the DFS for small graphs and add bounded backtracking first, moving to a solver only if real graphs hit conflicts often.",
        level: "staff",
      },
    ],
  },
  title: "Package Manager",
  order: 51,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Semantic Version Constraint Parsing</strong>: Parses constraints such as caret (<code>^</code>) and tilde (<code>~</code>) to establish semantic version boundaries.</li>
              <li><strong>Depth-First Dependency Resolution</strong>: Uses depth-first recursive searching to select the highest compatible package version.</li>
              <li><strong>Version Conflict Detection</strong>: Rechecks the pinned version against each new constraint and fails when they disagree. There is no backtracking.</li>
              <li><strong>Circular Dependency Interception</strong>: Identifies cyclic dependencies using graph back-edge detection during tree traversal.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Network-Bound Package Downloading</strong>: Ignores physical tarball downloading, HTTP streaming, and disk extract processes.</li>
              <li><strong>Concurrent Multi-User Locking</strong>: Excludes physical OS-level lock files and concurrent filesystem updates.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The resolver queries a registry of package versions and walks each package&rsquo;s dependency constraints via depth-first search, emitting a flat resolved map. Versions compare by major, minor, and patch, and constraints test candidate versions. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Package Manager  ·  UML Class Diagram
================================================================================================================

                                         ┌────────────────────────────────────────────────────────────────────────────────┐
                                         │                               DependencyResolver                               │
                                         ├────────────────────────────────────────────────────────────────────────────────┤
                                         │ - registry: Registry                                                           │
                                         ├────────────────────────────────────────────────────────────────────────────────┤
                                         │ + resolve(root, constraint): Map<String,String>  «AHA DFS + conflict + cycle»  │
                                         └────────────────────────────────────────┬───────────────────────────────────────┘
                                                                                  │
                           ┌──────────────────────────────────────────────────────┼────────────────────────────────────────────────────┐
                           │ queries                                              │ reads                                              │ checks
                           ▼                                                      ▼                                                    ▼
  ┌─────────────────────────────────────────────────┐      ┌─────────────────────────────────────────────┐      ┌─────────────────────────────────────────────┐
  │                    Registry                     │      │               PackageMetadata               │      │            DependencyConstraint             │
  ├─────────────────────────────────────────────────┤      ├─────────────────────────────────────────────┤      ├─────────────────────────────────────────────┤
  │ - packages: Map<String, List<PackageMetadata>>  │      │ - name: String                              │      │ - packageName: String                       │
  ├─────────────────────────────────────────────────┤      │ - version: PackageVersion                   │      │ - constraint: String                        │
  │ + register(pkg)                                 │      │ - dependencies: List<DependencyConstraint>  │      ├─────────────────────────────────────────────┤
  │ + getVersions(name): List                       │      └──────────────────────┬──────────────────────┘      │ + isSatisfiedBy(ver): boolean  «^ ~ exact»  │
  └─────────────────────────────────────────────────┘                             │                             └─────────────────────────────────────────────┘
                                                                                  │
                                                                                  │ versioned by
                                                                                  ▼
                                                                   ┌─────────────────────────────┐
                                                                   │       PackageVersion        │
                                                                   ├─────────────────────────────┤
                                                                   │ - major, minor, patch: int  │
                                                                   │ - prerelease: String        │
                                                                   ├─────────────────────────────┤
                                                                   │ + compareTo(o): int         │
                                                                   └─────────────────────────────┘

  AHA: DFS pins the highest version satisfying each constraint. A shared dep (diamond) is pinned ONCE;
  on re-visit it must still satisfy the new constraint or it's a CONFLICT. A 'visiting' set = live DFS path:
  reaching a package already in it = back edge = CIRCULAR dependency -> abort. Output = flat lockfile map.

  Legend:   ◆── owns    ──▶ queries/reads/checks    ▼── versioned by
`} />
          <ul>
            <li><strong>Semantic versions</strong>: <code>PackageVersion</code> compares major, minor, and patch in order, then puts a prerelease before its release, and it rejects malformed strings with a clear error, which is what lets caret and tilde ranges select the highest compatible build.</li>
            <li><strong>Constraint matching</strong>: <code>DependencyConstraint</code> encapsulates one range check, so new operators plug in without touching the resolver.</li>
            <li><strong>Flat lockfile</strong>: <code>DependencyResolver</code> flattens the whole graph into one name-to-version map, the deterministic lock file every install reuses.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Repository</strong>: <code>Registry</code> hides how packages are stored behind <code>register()</code> and <code>getVersions()</code>, so the resolver never touches the underlying map.</li>
            <li><strong>Immutable Value Object</strong>: <code>PackageVersion</code> has only final fields and compares by major, minor, patch and prerelease, so it is safe to share and to sort.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>DependencyConstraint</code> evaluates one range check while <code>DependencyResolver</code> only walks the graph and pins versions.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: DFS Resolution, Conflict & Cycle Detection",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Dependency resolution is a graph problem wearing a package-manager costume. The resolver must pick one version of each package that satisfies every constraint reaching it, detect impossible combinations, and refuse to loop forever on cycles.</p>
          <h3>Depth-First Resolution With A Highest-Compatible Pick</h3>
          <p>Starting from the root, the resolver visits each package depth-first. For a package it has not yet pinned, it scans available versions newest-first and takes the first one that satisfies the current constraint, then recurses into that version&rsquo;s own dependencies. Choosing the highest compatible version greedily is what keeps a lock file fresh without an exhaustive search.</p>
          <h3>The Diamond Problem And Conflict Detection</h3>
          <p>The aha moment is how shared dependencies are handled. When two packages both depend on a third, that third is reached twice. The resolver pins it once. The second time it arrives, it does not re-resolve and instead checks that the already-pinned version still satisfies the new constraint. If it does, the diamond collapses cleanly to one version. If it does not, that is a genuine version conflict and resolution fails loudly rather than silently installing two incompatible copies. Because the first pin is never revisited, a different earlier choice might have avoided the conflict, which is why backtracking is listed as an extension.</p>
          <h3>Cycle Detection Via The Recursion Stack</h3>
          <p>A separate visiting set tracks packages currently on the recursion stack. If resolution reaches a package already in that set, it has found a back edge, a circular dependency, and aborts. Packages are removed from the visiting set as their subtree completes, so the set is the live DFS path, not the set of everything ever seen.</p>
          <ol>
            <li>Depth-first visit each package, pinning the highest version that satisfies its constraint.</li>
            <li>On revisiting a pinned package, verify the pin still satisfies the new constraint or fail.</li>
            <li>Track the active path in a visiting set and abort on a back edge.</li>
            <li>Emit the flattened name-to-version map as the lock file.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Dependency Resolution Pipeline</h3>
          <ol>
            <li>Initialize the resolver with a target root package name and constraint.</li>
            <li>Recursively traverse dependencies via DFS:
              <ol type="a">
                <li>Assert if the current node is already in the recursion stack (a hit means a cyclic dependency error).</li>
                <li>Verify if package is already in the resolved registry (asserts constraint compliance to prevent diamond conflicts).</li>
              </ol>
            </li>
            <li>Match the highest available package version satisfying constraints.</li>
            <li>Append resolved package version to the resolved tree map.</li>
            <li>Output a fully flattened, pinned resolved dependency map (equivalent to a lock file).</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            One <code>resolve()</code> call is a single-threaded depth-first walk, so thread safety comes from where state lives.
          </p>
          <ul>
            <li><strong>Per-call state</strong>: <code>resolved</code> and <code>visiting</code> are local to each <code>resolve()</code> call in all three languages, so concurrent resolutions never share them.</li>
            <li><strong>Registry</strong>: In Java, <code>register()</code> and <code>getVersions()</code> are <code>synchronized</code> and <code>getVersions()</code> returns a copy. The TypeScript and Python registries have no lock and hand out their internal list, which is acceptable only while registration finishes before resolution starts.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating deterministic dependency graph resolution in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A package manager is a DFS over a dependency graph with conflict and cycle detection, so it connects to other graph-traversal and resolution designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/47-workflow-engine" className="content-internal-link">Workflow Engine</Link> shares DAG traversal and dependency ordering.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/28-linkedin-social-graph" className="content-internal-link">LinkedIn Social Graph</Link> shares graph traversal and cycle reasoning.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory Database with SQL</Link> shares constraint evaluation over structured records.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Package Manager Simulator
interface SimDependency {
  packageName: string;
  constraint: string;
}

interface SimPackage {
  name: string;
  version: string;
  dependencies: SimDependency[];
}

interface ResolutionStep {
  message: string;
  stack: string[];
  resolved: Record<string, string>;
  visiting: string[];
  status: "visiting" | "resolved" | "error" | "info";
  activePkg?: string;
}

class SimPackageVersion {
  public major: number;
  public minor: number;
  public patch: number;

  constructor(versionStr: string) {
    const parts = versionStr.split(".").map(Number);
    this.major = parts[0] || 0;
    this.minor = parts[1] || 0;
    this.patch = parts[2] || 0;
  }

  public compareTo(other: SimPackageVersion): number {
    if (this.major !== other.major) return this.major - other.major;
    if (this.minor !== other.minor) return this.minor - other.minor;
    return this.patch - other.patch;
  }

  public equals(other: SimPackageVersion): boolean {
    return this.major === other.major && this.minor === other.minor && this.patch === other.patch;
  }

  public toString(): string {
    return `${this.major}.${this.minor}.${this.patch}`;
  }
}

function satisfiesConstraint(versionStr: string, constraint: string): boolean {
  try {
    const version = new SimPackageVersion(versionStr);
    if (constraint.startsWith("^")) {
      const base = new SimPackageVersion(constraint.substring(1));
      return version.compareTo(base) >= 0 && version.major === base.major;
    } else if (constraint.startsWith("~")) {
      const base = new SimPackageVersion(constraint.substring(1));
      return version.compareTo(base) >= 0 && version.major === base.major && version.minor === base.minor;
    } else {
      const base = new SimPackageVersion(constraint);
      return version.equals(base);
    }
  } catch (e) {
    return false;
  }
}

function Simulator() {
  // Preset definitions
  const presets: Record<string, { label: string; rootPkg: string; constraint: string; registry: SimPackage[] }> = {
    happyPath: {
      label: "Consistent Diamond Dependency",
      rootPkg: "app",
      constraint: "^1.0.0",
      registry: [
        { name: "app", version: "1.0.0", dependencies: [{ packageName: "left-pad", constraint: "^1.0.0" }, { packageName: "ui-utils", constraint: "^2.0.0" }] },
        { name: "ui-utils", version: "2.0.0", dependencies: [{ packageName: "left-pad", constraint: "^1.1.0" }] },
        { name: "left-pad", version: "1.2.0", dependencies: [] },
        { name: "left-pad", version: "1.1.0", dependencies: [] },
        { name: "left-pad", version: "1.0.0", dependencies: [] }
      ]
    },
    conflict: {
      label: "Strict Version Conflict (Auth & Logger)",
      rootPkg: "app",
      constraint: "^2.0.0",
      registry: [
        { name: "app", version: "2.0.0", dependencies: [{ packageName: "auth-lib", constraint: "^1.0.0" }, { packageName: "logger", constraint: "^2.0.0" }] },
        { name: "auth-lib", version: "1.0.0", dependencies: [{ packageName: "logger", constraint: "^1.0.0" }] },
        { name: "logger", version: "2.0.0", dependencies: [] },
        { name: "logger", version: "1.5.0", dependencies: [] },
        { name: "logger", version: "1.0.0", dependencies: [] }
      ]
    },
    circular: {
      label: "Circular Dependency Resolution Fault",
      rootPkg: "pkg-a",
      constraint: "^1.0.0",
      registry: [
        { name: "pkg-a", version: "1.0.0", dependencies: [{ packageName: "pkg-b", constraint: "^1.0.0" }] },
        { name: "pkg-b", version: "1.0.0", dependencies: [{ packageName: "pkg-c", constraint: "^1.0.0" }] },
        { name: "pkg-c", version: "1.0.0", dependencies: [{ packageName: "pkg-a", constraint: "^1.0.0" }] }
      ]
    }
  };

  // State hooks
  const [registry, setRegistry] = useState(presets.happyPath.registry);
  const [rootPackageName, setRootPackageName] = useState("app");
  const [rootConstraint, setRootConstraint] = useState("^1.0.0");
  const [searchQuery, setSearchQuery] = useState("");

  // Resolution results
  const [result, setResult] = useState<{ success: boolean; resolved: Record<string, string>; error?: string; trace: ResolutionStep[] } | null>(null);
  const [traceIndex, setTraceIndex] = useState(0);

  // Custom package builder form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPkgName, setNewPkgName] = useState("");
  const [newPkgVersion, setNewPkgVersion] = useState("1.0.0");
  const [newPkgDeps, setNewPkgDeps] = useState<{ packageName: string; constraint: string }[]>([
    { packageName: "", constraint: "^1.0.0" }
  ]);

  // Load a preset
  const handleLoadPreset = (key: keyof typeof presets) => {
    const selected = presets[key];
    setRegistry(selected.registry);
    setRootPackageName(selected.rootPkg);
    setRootConstraint(selected.constraint);
    setResult(null);
    setTraceIndex(0);
  };

  // Run resolution algorithm and capture trace
  const handleResolve = () => {
    const trace: ResolutionStep[] = [];
    const resolved: Record<string, string> = {};
    const visiting = new Set<string>();
    const stack: string[] = [];

    const addTrace = (message: string, status: ResolutionStep["status"], activePkg?: string) => {
      trace.push({
        message,
        stack: [...stack],
        resolved: { ...resolved },
        visiting: Array.from(visiting),
        status,
        activePkg
      });
    };

    const getVersions = (name: string): SimPackage[] => {
      return registry
        .filter(p => p.name === name)
        .sort((a, b) => {
          const vA = new SimPackageVersion(a.version);
          const vB = new SimPackageVersion(b.version);
          return vB.compareTo(vA); // Highest version first
        });
    };

    const resolveGraph = () => {
      try {
        const resolveHelper = (name: string, constraint: string) => {
          stack.push(name);
          addTrace(`Enter resolution for package '${name}' with constraint '${constraint}'`, "visiting", name);

          if (visiting.has(name)) {
            const errorMsg = `Circular dependency detected: '${name}' is already in the visiting path! Stack: ${stack.join(" > ")}`;
            addTrace(errorMsg, "error", name);
            throw new Error(errorMsg);
          }

          if (resolved[name] !== undefined) {
            const resolvedVer = resolved[name];
            addTrace(`Checking already resolved version '${resolvedVer}' of '${name}' against constraint '${constraint}'`, "info", name);
            if (!satisfiesConstraint(resolvedVer, constraint)) {
              const errorMsg = `Version conflict: '${name}' is already resolved to '${resolvedVer}' which does not satisfy constraint '${constraint}'`;
              addTrace(errorMsg, "error", name);
              throw new Error(errorMsg);
            }
            addTrace(`Reusing resolved version '${resolvedVer}' for '${name}'`, "resolved", name);
            stack.pop();
            return;
          }

          visiting.add(name);
          addTrace(`Searching registry for candidate versions of '${name}' matching '${constraint}'`, "info", name);

          const candidates = getVersions(name);
          if (candidates.length === 0) {
            const errorMsg = `No package named '${name}' found in the registry!`;
            addTrace(errorMsg, "error", name);
            throw new Error(errorMsg);
          }

          let selected: SimPackage | null = null;
          for (const candidate of candidates) {
            if (satisfiesConstraint(candidate.version, constraint)) {
              selected = candidate;
              addTrace(`Selected version '${candidate.version}' of '${name}' as it satisfies constraint '${constraint}'`, "info", name);
              break;
            } else {
              addTrace(`Candidate version '${candidate.version}' of '${name}' does not satisfy constraint '${constraint}'`, "info", name);
            }
          }

          if (!selected) {
            const errorMsg = `No compatible version of package '${name}' satisfies constraint '${constraint}'. Available: [${candidates.map(c => c.version).join(", ")}]`;
            addTrace(errorMsg, "error", name);
            throw new Error(errorMsg);
          }

          resolved[name] = selected.version;
          addTrace(`Temporarily resolved '${name}' to '${selected.version}'`, "resolved", name);

          if (selected.dependencies.length > 0) {
            addTrace(`Resolving dependencies of '${name}@${selected.version}': [${selected.dependencies.map(d => `${d.packageName}@${d.constraint}`).join(", ")}]`, "info", name);
            for (const dep of selected.dependencies) {
              resolveHelper(dep.packageName, dep.constraint);
            }
          } else {
            addTrace(`Package '${name}@${selected.version}' has no dependencies`, "info", name);
          }

          visiting.delete(name);
          stack.pop();
          addTrace(`Completed resolution for package '${name}' and resolved to '${selected.version}'`, "resolved", name);
        };

        resolveHelper(rootPackageName.trim(), rootConstraint.trim());
        addTrace(`Successfully resolved all dependencies! Final Lockfile generated.`, "resolved");
        setResult({ success: true, resolved, trace });
        setTraceIndex(trace.length - 1);
      } catch (err: any) {
        setResult({ success: false, resolved, error: err.message, trace });
        setTraceIndex(trace.length - 1);
      }
    };

    resolveGraph();
  };

  // Add package version dynamically to local registry state
  const handleAddPackage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPkgName.trim()) return;

    const formattedDeps = newPkgDeps
      .filter(d => d.packageName.trim() !== "")
      .map(d => ({ packageName: d.packageName.trim(), constraint: d.constraint.trim() }));

    const newPackage: SimPackage = {
      name: newPkgName.trim(),
      version: newPkgVersion.trim(),
      dependencies: formattedDeps
    };

    // Prevent duplicates of exact version
    const exists = registry.some(p => p.name === newPackage.name && p.version === newPackage.version);
    if (exists) {
      alert(`Package version ${newPackage.name}@${newPackage.version} already exists in registry!`);
      return;
    }

    setRegistry(prev => [newPackage, ...prev]);
    setNewPkgName("");
    setNewPkgVersion("1.0.0");
    setNewPkgDeps([{ packageName: "", constraint: "^1.0.0" }]);
    setShowAddForm(false);
  };

  const handleAddDepRow = () => {
    setNewPkgDeps(prev => [...prev, { packageName: "", constraint: "^1.0.0" }]);
  };

  const handleRemoveDepRow = (idx: number) => {
    setNewPkgDeps(prev => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateDepRow = (idx: number, field: "packageName" | "constraint", value: string) => {
    setNewPkgDeps(prev => prev.map((d, i) => i === idx ? { ...d, [field]: value } : d));
  };

  // Filter registry
  const filteredRegistry = useMemo(() => {
    return registry.filter(p => p.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [registry, searchQuery]);

  // Current active step details
  const activeStep = result && result.trace[traceIndex];

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.96)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>
      {/* Visual Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "16px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a5b4fc" }}>❖</span> Package Dependency Resolver
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Investigate deep package constraint matching, topological traversal paths, version boundary conflicts, and cyclic dependency failures.
          </p>
        </div>
      </div>

      {/* Preset Selectors */}
      <div style={{
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        background: "rgba(255, 255, 255, 0.02)",
        border: "1px solid rgba(255,255,255,0.06)",
        padding: "16px",
        borderRadius: "12px"
      }}>
        <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#a5b4fc" }}>🧪 Select Graph Presets:</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
          {Object.keys(presets).map((key) => (
            <button
              key={key}
              onClick={() => handleLoadPreset(key as any)}
              style={{
                background: "rgba(165, 180, 252, 0.08)",
                border: "1px solid rgba(165, 180, 252, 0.25)",
                color: "#c7d2fe",
                padding: "8px 14px",
                borderRadius: "8px",
                fontSize: "0.8rem",
                cursor: "pointer",
                fontWeight: 600,
                transition: "all 0.2s"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "rgba(165, 180, 252, 0.15)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "rgba(165, 180, 252, 0.08)";
              }}
            >
              {presets[key].label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Resolution Workspace Layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1.3fr", gap: "24px" }}>

        {/* Left Column: Local Package Registry Database & Form Mutation */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Package registry container */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "18px",
            display: "flex",
            flexDirection: "column",
            gap: "14px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontSize: "0.95rem", color: "#a5b4fc", margin: 0, fontWeight: 650 }}>📁 Local Registry Database</h3>
              <button
                onClick={() => setShowAddForm(p => !p)}
                style={{
                  background: showAddForm ? "rgba(239, 68, 68, 0.15)" : "rgba(34, 197, 94, 0.15)",
                  border: showAddForm ? "1px solid rgba(239, 68, 68, 0.3)" : "1px solid rgba(34, 197, 94, 0.3)",
                  color: showAddForm ? "#f87171" : "#4ade80",
                  padding: "6px 12px",
                  borderRadius: "6px",
                  fontSize: "0.75rem",
                  cursor: "pointer",
                  fontWeight: "bold"
                }}
              >
                {showAddForm ? "✕ Cancel" : "+ Register New Package"}
              </button>
            </div>

            {/* Quick add package form */}
            {showAddForm && (
              <form onSubmit={handleAddPackage} style={{
                background: "rgba(0, 0, 0, 0.3)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: "8px",
                padding: "14px",
                display: "flex",
                flexDirection: "column",
                gap: "12px"
              }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Package Name:</span>
                    <input
                      type="text"
                      placeholder="e.g. left-pad"
                      value={newPkgName}
                      onChange={(e) => setNewPkgName(e.target.value)}
                      required
                      style={{
                        background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                      }}
                    />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Version:</span>
                    <input
                      type="text"
                      placeholder="e.g. 1.2.0"
                      value={newPkgVersion}
                      onChange={(e) => setNewPkgVersion(e.target.value)}
                      required
                      style={{
                        background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8", fontWeight: 600 }}>Dependencies:</span>
                  {newPkgDeps.map((dep, idx) => (
                    <div key={idx} style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr auto", gap: "8px", alignItems: "center" }}>
                      <input
                        type="text"
                        placeholder="pkg name"
                        value={dep.packageName}
                        onChange={(e) => handleUpdateDepRow(idx, "packageName", e.target.value)}
                        style={{
                          background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.08)", color: "#fff", padding: "4px 8px", borderRadius: "4px", fontSize: "0.75rem"
                        }}
                      />
                      <input
                        type="text"
                        placeholder="^1.0.0"
                        value={dep.constraint}
                        onChange={(e) => handleUpdateDepRow(idx, "constraint", e.target.value)}
                        style={{
                          background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.08)", color: "#fff", padding: "4px 8px", borderRadius: "4px", fontSize: "0.75rem"
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveDepRow(idx)}
                        style={{
                          background: "none", border: "none", color: "#f87171", cursor: "pointer", fontSize: "0.95rem"
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddDepRow}
                    style={{
                      background: "rgba(255,255,255,0.05)", border: "none", color: "#cbd5e1", padding: "4px 8px", borderRadius: "4px", fontSize: "0.7rem", cursor: "pointer", marginTop: "4px"
                    }}
                  >
                    + Add dependency constraint
                  </button>
                </div>

                <button
                  type="submit"
                  style={{
                    background: "#4f46e5", border: "none", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold", marginTop: "4px"
                  }}
                >
                  Save Package to Registry
                </button>
              </form>
            )}

            {/* Search filter input */}
            <input
              type="text"
              placeholder="🔍 Search registry packages..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: "100%",
                background: "rgba(0,0,0,0.4)",
                border: "1px solid rgba(255,255,255,0.1)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "8px",
                fontSize: "0.8rem"
              }}
            />

            {/* List registry packages */}
            <div style={{
              maxHeight: "320px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "8px"
            }}>
              {filteredRegistry.map((pkg, idx) => (
                <div key={idx} style={{
                  background: "rgba(255,255,255,0.01)",
                  border: "1px solid rgba(255,255,255,0.04)",
                  borderRadius: "8px",
                  padding: "10px 12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 650, color: "#fff", fontSize: "0.85rem" }}>{pkg.name}</span>
                    <span style={{
                      background: "rgba(165, 180, 252, 0.12)",
                      color: "#c7d2fe",
                      fontSize: "0.75rem",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      fontWeight: 600,
                      fontFamily: "monospace"
                    }}>{pkg.version}</span>
                  </div>
                  {pkg.dependencies.length > 0 ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "2px" }}>
                      {pkg.dependencies.map((d, i) => (
                        <span key={i} style={{
                          background: "rgba(255,255,255,0.03)",
                          border: "1px solid rgba(255,255,255,0.06)",
                          color: "#94a3b8",
                          fontSize: "0.7rem",
                          padding: "2px 6px",
                          borderRadius: "4px"
                        }}>
                          {d.packageName}@{d.constraint}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontSize: "0.7rem", color: "#64748b", fontStyle: "italic" }}>No dependencies</span>
                  )}
                </div>
              ))}
              {filteredRegistry.length === 0 && (
                <span style={{ color: "#64748b", fontSize: "0.8rem", textAlign: "center", padding: "16px 0" }}>
                  No matching registry entries found.
                </span>
              )}
            </div>

          </div>

          {/* Resolution Configuration Target Inputs */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "18px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#a5b4fc", margin: 0, fontWeight: 650 }}>🎯 Resolution Target</h3>

            <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Target Root Package:</span>
                <input
                  type="text"
                  placeholder="e.g. app"
                  value={rootPackageName}
                  onChange={(e) => setRootPackageName(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Constraint:</span>
                <input
                  type="text"
                  placeholder="e.g. ^1.0.0"
                  value={rootConstraint}
                  onChange={(e) => setRootConstraint(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
            </div>

            <button
              onClick={handleResolve}
              style={{
                width: "100%",
                background: "#4f46e5",
                border: "none",
                borderRadius: "8px",
                color: "#fff",
                padding: "12px",
                fontWeight: "bold",
                cursor: "pointer",
                fontSize: "0.85rem",
                marginTop: "6px"
              }}
            >
              🚀 Resolve Dependencies & Generate Lockfile
            </button>
          </div>

        </div>

        {/* Right Column: Visual Resolution Engine & Graph Audits */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Resolution Result Banner Status */}
          {result && (
            <div style={{
              background: result.success ? "rgba(34, 197, 94, 0.08)" : "rgba(239, 68, 68, 0.08)",
              border: result.success ? "1px solid rgba(34, 197, 94, 0.3)" : "1px solid rgba(239, 68, 68, 0.3)",
              borderRadius: "12px",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "6px"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "1.2rem" }}>{result.success ? "✓" : "✕"}</span>
                <h4 style={{ margin: 0, fontSize: "0.95rem", color: result.success ? "#4ade80" : "#f87171", fontWeight: "bold" }}>
                  Resolution {result.success ? "Succeeded" : "Failed"}
                </h4>
              </div>
              <p style={{ margin: 0, fontSize: "0.8rem", color: "#94a3b8" }}>
                {result.success
                  ? "Successfully built clean, non-conflicting dependency mapping."
                  : result.error
                }
              </p>
            </div>
          )}

          {/* Trace Progress Scrub Slider */}
          {result && (
            <div style={{
              background: "rgba(255, 255, 255, 0.02)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "10px"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#a5b4fc" }}>🔬 Resolution Step Debugger</span>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Step {traceIndex + 1} of {result.trace.length}</span>
              </div>

              <input
                type="range"
                min={0}
                max={result.trace.length - 1}
                value={traceIndex}
                onChange={(e) => setTraceIndex(parseInt(e.target.value))}
                style={{
                  width: "100%",
                  cursor: "pointer",
                  accentColor: "#818cf8"
                }}
              />

              {activeStep && (
                <div style={{
                  background: "rgba(0, 0, 0, 0.25)",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  borderRadius: "8px",
                  padding: "10px 12px",
                  fontSize: "0.8rem",
                  color: "#cbd5e1"
                }}>
                  <span style={{
                    color: activeStep.status === "error" ? "#f87171" : activeStep.status === "resolved" ? "#4ade80" : activeStep.status === "visiting" ? "#fbbf24" : "#94a3b8",
                    fontWeight: "bold",
                    marginRight: "6px"
                  }}>
                    [{activeStep.status.toUpperCase()}]
                  </span>
                  {activeStep.message}
                </div>
              )}
            </div>
          )}

          {/* Live Call Stack & Visited Graph Map */}
          {result && activeStep && (
            <div style={{
              background: "rgba(255, 255, 255, 0.02)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "18px",
              display: "flex",
              flexDirection: "column",
              gap: "14px"
            }}>

              {/* DFS stack visualizer */}
              <div>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block", marginBottom: "8px", fontWeight: 600 }}>
                  Recursion Call Stack (DFS Path):
                </span>
                {activeStep.stack.length > 0 ? (
                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                    {activeStep.stack.map((pkg, idx) => (
                      <React.Fragment key={idx}>
                        {idx > 0 && <span style={{ color: "#64748b", fontSize: "0.75rem" }}>{"→"}</span>}
                        <span style={{
                          background: activeStep.visiting.includes(pkg) && idx === activeStep.stack.length - 1 && activeStep.status === "error"
                            ? "rgba(239, 68, 68, 0.15)"
                            : idx === activeStep.stack.length - 1
                              ? "rgba(251, 191, 36, 0.15)"
                              : "rgba(255, 255, 255, 0.05)",
                          border: activeStep.visiting.includes(pkg) && idx === activeStep.stack.length - 1 && activeStep.status === "error"
                            ? "1px solid rgba(239, 68, 68, 0.3)"
                            : idx === activeStep.stack.length - 1
                              ? "1px solid rgba(251, 191, 36, 0.3)"
                              : "1px solid rgba(255, 255, 255, 0.1)",
                          color: activeStep.visiting.includes(pkg) && idx === activeStep.stack.length - 1 && activeStep.status === "error"
                            ? "#f87171"
                            : idx === activeStep.stack.length - 1
                              ? "#fbbf24"
                              : "#cbd5e1",
                          fontSize: "0.75rem",
                          padding: "4px 8px",
                          borderRadius: "6px",
                          fontWeight: 600
                        }}>
                          {pkg}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontStyle: "italic" }}>Stack is empty</span>
                )}
              </div>

              {/* Visiting path set visualizer */}
              <div>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block", marginBottom: "8px", fontWeight: 600 }}>
                  Active Visiting Set (Back-Edge Detector):
                </span>
                {activeStep.visiting.length > 0 ? (
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    {activeStep.visiting.map((v, i) => (
                      <span key={i} style={{
                        background: "rgba(251, 191, 36, 0.1)",
                        border: "1px solid rgba(251, 191, 36, 0.2)",
                        color: "#fbbf24",
                        fontSize: "0.75rem",
                        padding: "2px 8px",
                        borderRadius: "4px",
                        fontWeight: 500
                      }}>
                        {v}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontStyle: "italic" }}>Visiting set is empty</span>
                )}
              </div>

              {/* Resolved Map List (Presents generated lockfile map) */}
              <div>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block", marginBottom: "8px", fontWeight: 600 }}>
                  Resolved Dependency Map (Draft Lockfile):
                </span>
                {Object.keys(activeStep.resolved).length > 0 ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    {Object.entries(activeStep.resolved).map(([name, ver]) => (
                      <div key={name} style={{
                        background: "rgba(34, 197, 94, 0.05)",
                        border: "1px solid rgba(34, 197, 94, 0.15)",
                        borderRadius: "6px",
                        padding: "6px 10px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center"
                      }}>
                        <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#cbd5e1" }}>{name}</span>
                        <span style={{ fontSize: "0.75rem", color: "#4ade80", fontWeight: "bold", fontFamily: "monospace" }}>{ver}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontStyle: "italic" }}>No packages resolved yet</span>
                )}
              </div>

            </div>
          )}

          {/* Engine chronological log output console */}
          <div style={{
            background: "rgba(0, 0, 0, 0.45)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "220px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Dependency Traversal Log Daemon</span>
              <button
                onClick={() => setResult(null)}
                disabled={!result}
                style={{
                  background: "none", border: "none", color: result ? "#818cf8" : "#475569", fontSize: "0.7rem", cursor: result ? "pointer" : "default"
                }}
              >
                Clear log
              </button>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontFamily: "monospace",
              fontSize: "0.75rem"
            }}>
              {result ? (
                result.trace.slice(0, traceIndex + 1).map((log, idx) => (
                  <div key={idx} style={{
                    color: log.status === "resolved" ? "#4ade80" : log.status === "error" ? "#f87171" : log.status === "visiting" ? "#fbbf24" : "#94a3b8",
                    lineHeight: "1.4"
                  }}>
                    [{new Date().toTimeString().split(" ")[0]}] {log.message}
                  </div>
                ))
              ) : (
                <span style={{ color: "#64748b", fontStyle: "italic" }}>Waiting to run resolution engine...</span>
              )}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
