"use client";

import React, { useMemo, useState } from "react";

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

export default function Simulator() {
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
