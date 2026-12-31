"use client";

import { useMemo, useState } from "react";

// Stateful OAuth/SSO Simulator
interface SimUser {
  id: string;
  name: string;
  roles: string[];
  department: string;
  clearanceLevel: number;
}

interface TokenRecord {
  accessToken: string;
  refreshToken: string;
  parentToken?: string;
  isUsed: boolean;
  isRevoked: boolean;
  issuedAt: string;
}

interface ConsoleLog {
  time: string;
  message: string;
  type: "info" | "success" | "warning" | "error";
}

export default function Simulator() {
  const [users] = useState([
    { id: "usr-admin", name: "Alice Admin", roles: ["Administrator"], department: "Finance", clearanceLevel: 3 },
    { id: "usr-dev", name: "Bob Developer", roles: ["Developer"], department: "Engineering", clearanceLevel: 2 },
    { id: "usr-guest", name: "Charlie Guest", roles: ["Guest"], department: "Marketing", clearanceLevel: 1 },
  ]);

  const [activeUser, setActiveUser] = useState(users[1]); // Default developer
  const [pkceEnabled, setPkceEnabled] = useState(true);
  const [codeVerifier, setCodeVerifier] = useState("my-super-secret-pkce-verifier-string-12345");
  const [currentStep, setCurrentStep] = useState(0);

  // Flow State Variables
  const [authCode, setAuthCode] = useState("");
  const [codeChallenge, setCodeChallenge] = useState("");
  const [tokenPairs, setTokenPairs] = useState([] as TokenRecord[]);
  const [activeTokenIndex, setActiveTokenIndex] = useState(-1);
  const [simulatedTime, setSimulatedTime] = useState("Active Session");

  // ABAC Resource Check Config
  const [resourceDept, setResourceDept] = useState("Engineering");
  const [requiredClearance, setRequiredClearance] = useState(2);
  const [resourceAccessResult, setResourceAccessResult] = useState(null as { success: boolean; message: string } | null);

  // Logging
  const [logs, setLogs] = useState([
    { time: "14:00:00", message: "Auth service online. PKCE (S256) support initialised.", type: "info" },
    { time: "14:00:01", message: "SSO endpoint registered with OIDC schema mappings.", type: "info" },
  ]);

  const addLog = (message: string, type: "info" | "success" | "warning" | "error" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Helper to compute simulated SHA256 base64url challenge
  const computeChallenge = (verifier: string) => {
    // Simulated simple hash for visual representation
    let hash = 0;
    for (let i = 0; i < verifier.length; i++) {
      hash = (hash << 5) - hash + verifier.charCodeAt(i);
      hash |= 0;
    }
    return `E9Melhoa2OwvFrGMTJguCHTIeK1tS_${Math.abs(hash)}`;
  };

  // Step 1: Initiate Auth Flow & Issue short-lived Code
  const handleInitiateAuth = () => {
    setCurrentStep(1);
    const code = `auth_code_${Math.random().toString(36).substring(2, 9)}`;
    const challenge = pkceEnabled ? computeChallenge(codeVerifier) : "";
    setAuthCode(code);
    setCodeChallenge(challenge);
    setResourceAccessResult(null);

    addLog(`Initiated Authorization Code Flow. User: ${activeUser.name}`, "info");
    if (pkceEnabled) {
      addLog(`PKCE enabled. Generated Code Challenge: ${challenge} from Verifier.`, "info");
    }
    addLog(`Success: Auth Code issued: [${code}] (Valid 60s). Ready for exchange.`, "success");
  };

  // Step 2: Exchange Auth Code for Token Pair
  const handleExchangeTokens = (customVerifier?: string) => {
    if (!authCode) {
      addLog("Error: No active authorization code found.", "error");
      return;
    }

    const inputVerifier = customVerifier !== undefined ? customVerifier : codeVerifier;

    if (pkceEnabled) {
      const calculated = computeChallenge(inputVerifier);
      if (calculated !== codeChallenge) {
        addLog(`Security Alert: PKCE mismatch! Expected challenge: ${codeChallenge}, calculated: ${calculated}`, "error");
        setAuthCode("");
        setCurrentStep(0);
        return;
      }
      addLog("PKCE verification passed. Code Verifier match confirmed.", "success");
    }

    // Generate JWT access token + Opaque refresh token
    const tokenHeader = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })).replace(/=/g, "");
    const tokenPayload = btoa(JSON.stringify({
      iss: "auth-server",
      sub: activeUser.id,
      name: activeUser.name,
      roles: activeUser.roles,
      department: activeUser.department,
      clearance: activeUser.clearanceLevel,
      exp: Date.now() + 900000
    })).replace(/=/g, "");
    const mockSignature = "sig_" + Math.random().toString(36).substring(2, 10);
    const jwt = `${tokenHeader}.${tokenPayload}.${mockSignature}`;

    const opaqueRefresh = `ref_opaque_${Math.random().toString(36).substring(2, 12)}`;

    const newPair: TokenRecord = {
      accessToken: jwt,
      refreshToken: opaqueRefresh,
      isUsed: false,
      isRevoked: false,
      issuedAt: new Date().toTimeString().split(" ")[0]
    };

    setTokenPairs(prev => [...prev, newPair]);
    setActiveTokenIndex(tokenPairs.length);
    setAuthCode(""); // Invalidate code instantly
    setCurrentStep(2);
    addLog(`Exchanged Code. Authorization Code consumed. Token pair successfully generated!`, "success");
    addLog(`JWT Access Token: ${jwt.substring(0, 30)}...`, "info");
    addLog(`Refresh Token: ${opaqueRefresh}`, "info");
  };

  // Step 3: Access Protected API Resource (Enforce RBAC + ABAC)
  const handleAccessResource = () => {
    if (activeTokenIndex === -1 || tokenPairs.length === 0) {
      setResourceAccessResult({ success: false, message: "Missing Authentication Token!" });
      addLog("API Request rejected. HTTP 401 Unauthorized: No token present.", "error");
      return;
    }

    const activeToken = tokenPairs[activeTokenIndex];
    if (activeToken.isRevoked) {
      setResourceAccessResult({ success: false, message: "Token Revoked or Expired!" });
      addLog("API Request blocked. HTTP 403 Forbidden: Session has been completely revoked due to security triggers.", "error");
      return;
    }

    // Decode simulated JWT variables
    const roles = activeUser.roles;
    const userDept = activeUser.department;
    const userClearance = activeUser.clearanceLevel;

    addLog(`Verifying resource permissions for path: /api/secured-dataset`, "info");
    addLog(`RBAC Verification: Required permission requires matching user roles...`, "info");

    // 1. RBAC Check: Admins or Devs allowed
    const hasRole = roles.includes("Administrator") || roles.includes("Developer");
    if (!hasRole) {
      setResourceAccessResult({ success: false, message: "RBAC Violation: Missing Developer or Administrator role!" });
      addLog(`RBAC Blocked: User roles [${roles.join(", ")}] do not grant sufficient security privilege.`, "error");
      return;
    }
    addLog("RBAC Passed: Valid role validated.", "success");

    // 2. ABAC Check: Department match AND Clearance Check
    addLog(`ABAC Dynamic Evaluation: Enforcing [User.Department == Resource.Department] and [User.Clearance >= ${requiredClearance}]`, "info");
    const deptMatch = userDept.toLowerCase() === resourceDept.toLowerCase();
    const clearanceMatch = userClearance >= requiredClearance;

    if (!deptMatch) {
      setResourceAccessResult({
        success: false,
        message: `ABAC Violation: User department (${userDept}) does not match resource domain (${resourceDept})!`
      });
      addLog(`ABAC Blocked: Department context mismatch. Requestor dept: ${userDept}, Target resource dept: ${resourceDept}`, "error");
      return;
    }

    if (!clearanceMatch) {
      setResourceAccessResult({
        success: false,
        message: `ABAC Violation: Clearance level (${userClearance}) is lower than required clearance (${requiredClearance})!`
      });
      addLog(`ABAC Blocked: Clearances insufficient. Requestor has ${userClearance}, resource demands ${requiredClearance}`, "error");
      return;
    }

    // Access granted!
    setResourceAccessResult({ success: true, message: "Access Granted! Secure resource payload downloaded successfully." });
    addLog("ABAC Evaluator returned TRUE. Resource signature match valid. HTTP 200 OK.", "success");
  };

  // Step 4: Refresh Token Flow (Trigger Token Rotation)
  const handleRotateToken = () => {
    if (activeTokenIndex === -1 || tokenPairs.length === 0) {
      addLog("Error: No active session token found.", "error");
      return;
    }

    const currentToken = tokenPairs[activeTokenIndex];
    if (currentToken.isUsed || currentToken.isRevoked) {
      addLog("Refresh Token was previously invalidated.", "warning");
      return;
    }

    addLog(`Session refresh triggered. Submitting refresh token: ${currentToken.refreshToken}`, "info");

    // Flag current refresh token as used
    const updated = [...tokenPairs];
    updated[activeTokenIndex].isUsed = true;

    // Issue brand new token pair
    const tokenHeader = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })).replace(/=/g, "");
    const tokenPayload = btoa(JSON.stringify({
      iss: "auth-server",
      sub: activeUser.id,
      name: activeUser.name,
      roles: activeUser.roles,
      department: activeUser.department,
      clearance: activeUser.clearanceLevel,
      exp: Date.now() + 900000
    })).replace(/=/g, "");
    const mockSignature = "sig_rotated_" + Math.random().toString(36).substring(2, 10);
    const newJwt = `${tokenHeader}.${tokenPayload}.${mockSignature}`;

    const opaqueRefresh = `ref_opaque_rotated_${Math.random().toString(36).substring(2, 12)}`;

    const newPair: TokenRecord = {
      accessToken: newJwt,
      refreshToken: opaqueRefresh,
      parentToken: currentToken.refreshToken,
      isUsed: false,
      isRevoked: false,
      issuedAt: new Date().toTimeString().split(" ")[0]
    };

    updated.push(newPair);
    setTokenPairs(updated);
    setActiveTokenIndex(updated.length - 1);
    setCurrentStep(4);

    addLog(`Refresh Token Rotation (RTR) Completed successfully. Old token invalidated, new pair generated.`, "success");
  };

  // Step 5: Simulate Attack (Replay Used Refresh Token)
  const handleReplayAttack = () => {
    // Find the first token record that is marked as used
    const usedTokenIdx = tokenPairs.findIndex(t => t.isUsed && !t.isRevoked);
    if (usedTokenIdx === -1) {
      addLog("No expired/used refresh token present. Please refresh the token first to simulate rotation.", "warning");
      return;
    }

    const replayedToken = tokenPairs[usedTokenIdx];
    addLog(`CRITICAL ALERT: Attacker attempts to replay used Refresh Token: [${replayedToken.refreshToken}]`, "warning");

    // Trigger immediate cascade revocation
    const updated = tokenPairs.map(token => {
      // Revoke any token that has this replayed token as ancestor or parent
      return {
        ...token,
        isRevoked: true
      };
    });

    setTokenPairs(updated);
    setResourceAccessResult(null);
    addLog(`RTR DETECTED BREACH! Cascade Revocation algorithm triggered instantly!`, "error");
    addLog(`All tokens in session lineage family tree have been revoked immediately to prevent unauthorized hijack!`, "error");
  };

  const handleReset = () => {
    setAuthCode("");
    setCodeChallenge("");
    setTokenPairs([]);
    setActiveTokenIndex(-1);
    setCurrentStep(0);
    setResourceAccessResult(null);
    addLog("Simulator reset. Initialized blank authorization session.", "info");
  };

  // Decoded token values for viewer
  const decodedJwt = useMemo(() => {
    if (activeTokenIndex === -1 || tokenPairs.length === 0) return null;
    const jwt = tokenPairs[activeTokenIndex].accessToken;
    const parts = jwt.split(".");
    if (parts.length < 3) return null;

    try {
      const header = JSON.parse(atob(parts[0]));
      const payload = JSON.parse(atob(parts[1]));
      return { header, payload, rawSig: parts[2] };
    } catch {
      return null;
    }
  }, [tokenPairs, activeTokenIndex]);

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Header Panel */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a5b4fc" }}>🛡️</span> Interactive OAuth &amp; SSO Policy Sandbox
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Live execution of PKCE flows, dynamic RBAC/ABAC authorization checks, and Refresh Token Rotation (RTR) replay countermeasures.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", color: "#f87171", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
        }}>Reset Session</button>
      </div>

      {/* Grid Layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: "24px" }}>

        {/* Left Side: Controller Configs & Step walkthroughs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Step 1: User & Client Settings */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: 0, fontWeight: 650 }}>⚙️ Step 1: Identity &amp; Client Setup</h3>

            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>SSO User:</span>
                <select
                  value={activeUser.id}
                  onChange={(e) => {
                    const found = users.find(u => u.id === e.target.value);
                    if (found) {
                      setActiveUser(found);
                      handleReset();
                      addLog(`SSO session context changed to: ${found.name}`, "info");
                    }
                  }}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                >
                  {users.map(u => (
                    <option key={u.id} value={u.id}>{u.name} ({u.roles[0]})</option>
                  ))}
                </select>
              </div>

              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>PKCE Protection:</span>
                <button
                  onClick={() => {
                    setPkceEnabled(!pkceEnabled);
                    addLog(`PKCE protection mode toggled to: ${!pkceEnabled ? "ENABLED" : "DISABLED"}`, "warning");
                  }}
                  style={{
                    background: pkceEnabled ? "rgba(52, 211, 153, 0.15)" : "rgba(239, 68, 68, 0.15)",
                    border: pkceEnabled ? "1px solid #34d399" : "1px solid #f87171",
                    color: pkceEnabled ? "#34d399" : "#f87171",
                    padding: "6px",
                    borderRadius: "6px",
                    fontSize: "0.8rem",
                    cursor: "pointer"
                  }}
                >
                  {pkceEnabled ? "S256 Active" : "Plain / Disabled"}
                </button>
              </div>
            </div>

            <div style={{ fontSize: "0.75rem", color: "#94a3b8", display: "flex", flexDirection: "column", gap: "3px" }}>
              <div><strong>User Roles:</strong> {activeUser.roles.join(", ")}</div>
              <div><strong>Department:</strong> {activeUser.department} | <strong>Clearance Score:</strong> {activeUser.clearanceLevel}</div>
            </div>
          </div>

          {/* Handshake Flow Stepper */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: 0, fontWeight: 650 }}>🛠️ Step 2: Protocol Handshake</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>

              <button
                onClick={handleInitiateAuth}
                style={{
                  background: currentStep === 0 ? "#6366f1" : "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "#fff",
                  padding: "10px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  textAlign: "left",
                  fontSize: "0.8rem",
                  transition: "background 0.2s"
                }}
              >
                <strong>1. Request Auth Code</strong>
                <div style={{ fontSize: "0.7rem", color: "#94a3b8", marginTop: "2px" }}>
                  Issues short-lived code representing authorized claims list
                </div>
              </button>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  onClick={() => handleExchangeTokens()}
                  disabled={!authCode}
                  style={{
                    flex: 2,
                    background: currentStep === 1 ? "#34d399" : "rgba(255,255,255,0.03)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    color: authCode ? "#fff" : "#475569",
                    padding: "10px",
                    borderRadius: "8px",
                    cursor: authCode ? "pointer" : "not-allowed",
                    textAlign: "left",
                    fontSize: "0.8rem"
                  }}
                >
                  <strong>2. Exchange Tokens</strong>
                  <div style={{ fontSize: "0.7rem", color: authCode ? "#cbd5e1" : "#64748b", marginTop: "2px" }}>
                    Submits verifier &amp; exchanges code for JWT/Opaque pair
                  </div>
                </button>

                <button
                  onClick={() => handleExchangeTokens("invalid-verifier-hijack")}
                  disabled={!authCode || !pkceEnabled}
                  style={{
                    flex: 1,
                    background: "rgba(239, 68, 68, 0.1)",
                    border: "1px solid rgba(239, 68, 68, 0.3)",
                    color: (authCode && pkceEnabled) ? "#f87171" : "#475569",
                    padding: "10px",
                    borderRadius: "8px",
                    cursor: (authCode && pkceEnabled) ? "pointer" : "not-allowed",
                    fontSize: "0.75rem"
                  }}
                >
                  Simulate PKCE Intercept
                </button>
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  onClick={handleRotateToken}
                  disabled={activeTokenIndex === -1 || tokenPairs[activeTokenIndex]?.isRevoked}
                  style={{
                    flex: 1,
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    color: activeTokenIndex !== -1 ? "#fff" : "#475569",
                    padding: "10px",
                    borderRadius: "8px",
                    cursor: activeTokenIndex !== -1 ? "pointer" : "not-allowed",
                    textAlign: "left",
                    fontSize: "0.8rem"
                  }}
                >
                  <strong>3. Refresh Session (RTR)</strong>
                  <div style={{ fontSize: "0.7rem", color: "#94a3b8", marginTop: "2px" }}>
                    Performs rotation: returns fresh pair, invalidating current token
                  </div>
                </button>

                <button
                  onClick={handleReplayAttack}
                  disabled={!tokenPairs.some(t => t.isUsed && !t.isRevoked)}
                  style={{
                    flex: 1,
                    background: "rgba(239, 68, 68, 0.15)",
                    border: "1px solid rgba(239, 68, 68, 0.3)",
                    color: tokenPairs.some(t => t.isUsed && !t.isRevoked) ? "#f87171" : "#475569",
                    padding: "10px",
                    borderRadius: "8px",
                    cursor: tokenPairs.some(t => t.isUsed && !t.isRevoked) ? "pointer" : "not-allowed",
                    textAlign: "left",
                    fontSize: "0.8rem"
                  }}
                >
                  <strong>4. Simulate RTR Attack</strong>
                  <div style={{ fontSize: "0.7rem", color: "#fca5a5", marginTop: "2px" }}>
                    Replays used refresh token to trigger security cascade revocation
                  </div>
                </button>
              </div>

            </div>
          </div>

          {/* ABAC / RBAC API Policy check card */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: 0, fontWeight: 650 }}>🔑 Step 3: Resource Enforcement (RBAC + ABAC)</h3>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Resource Dept:</span>
                <select
                  value={resourceDept}
                  onChange={(e) => setResourceDept(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                  }}
                >
                  <option value="Engineering">Engineering</option>
                  <option value="Finance">Finance</option>
                  <option value="Marketing">Marketing</option>
                </select>
              </div>

              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Required Clearance:</span>
                <select
                  value={requiredClearance}
                  onChange={(e) => setRequiredClearance(parseInt(e.target.value))}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                  }}
                >
                  <option value={1}>Level 1 (Marketing / Guests)</option>
                  <option value={2}>Level 2 (Engineering / Devs)</option>
                  <option value={3}>Level 3 (Super Admin)</option>
                </select>
              </div>
            </div>

            <button
              onClick={handleAccessResource}
              style={{
                background: "rgba(99, 102, 241, 0.15)",
                border: "1px solid rgba(99, 102, 241, 0.4)",
                color: "#a5b4fc",
                padding: "8px",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: "bold",
                fontSize: "0.8rem"
              }}
            >
              Verify Endpoint Authorization
            </button>

            {resourceAccessResult && (
              <div style={{
                background: resourceAccessResult.success ? "rgba(52, 211, 153, 0.08)" : "rgba(239, 68, 68, 0.08)",
                border: resourceAccessResult.success ? "1px solid rgba(52, 211, 153, 0.2)" : "1px solid rgba(239, 68, 68, 0.2)",
                color: resourceAccessResult.success ? "#34d399" : "#f87171",
                padding: "10px",
                borderRadius: "8px",
                fontSize: "0.75rem",
                textAlign: "center",
                fontWeight: "bold"
              }}>
                {resourceAccessResult.success ? "✅ Success: " : "❌ Access Denied: "}
                {resourceAccessResult.message}
              </div>
            )}
          </div>

        </div>

        {/* Right Side: Active Token decoders, lineages, and console auditing logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* JWT Decoder Panel */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: 0, fontWeight: 650, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>🔍 Decoded JWT Token Viewer</span>
              {tokenPairs.length > 0 && activeTokenIndex !== -1 && (
                <span style={{
                  background: tokenPairs[activeTokenIndex].isRevoked
                    ? "rgba(239, 68, 68, 0.2)"
                    : tokenPairs[activeTokenIndex].isUsed
                      ? "rgba(245, 158, 11, 0.2)"
                      : "rgba(52, 211, 153, 0.2)",
                  color: tokenPairs[activeTokenIndex].isRevoked
                    ? "#f87171"
                    : tokenPairs[activeTokenIndex].isUsed
                      ? "#fbbf24"
                      : "#34d399",
                  fontSize: "0.65rem",
                  padding: "2px 6px",
                  borderRadius: "4px",
                  fontWeight: "bold"
                }}>
                  {tokenPairs[activeTokenIndex].isRevoked ? "Revoked" : tokenPairs[activeTokenIndex].isUsed ? "Rotated (Expired)" : "Active"}
                </span>
              )}
            </h3>

            {decodedJwt ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.75rem", fontFamily: "monospace" }}>

                {/* Header block */}
                <div style={{ background: "rgba(239, 68, 68, 0.08)", border: "1px solid rgba(239, 68, 68, 0.15)", borderRadius: "8px", padding: "8px" }}>
                  <div style={{ color: "#f87171", fontWeight: "bold", fontSize: "0.7rem", marginBottom: "4px" }}>HEADER (Algorithm &amp; Token Type)</div>
                  <pre style={{ margin: 0, overflowX: "auto" }}>{JSON.stringify(decodedJwt.header, null, 2)}</pre>
                </div>

                {/* Payload block */}
                <div style={{ background: "rgba(99, 102, 241, 0.08)", border: "1px solid rgba(99, 102, 241, 0.15)", borderRadius: "8px", padding: "8px" }}>
                  <div style={{ color: "#a5b4fc", fontWeight: "bold", fontSize: "0.7rem", marginBottom: "4px" }}>PAYLOAD (Claims &amp; SSO Scope Signatures)</div>
                  <pre style={{ margin: 0, overflowX: "auto" }}>{JSON.stringify(decodedJwt.payload, null, 2)}</pre>
                </div>

                {/* Signature verification block */}
                <div style={{ background: "rgba(52, 211, 153, 0.08)", border: "1px solid rgba(52, 211, 153, 0.15)", borderRadius: "8px", padding: "8px" }}>
                  <div style={{ color: "#34d399", fontWeight: "bold", fontSize: "0.7rem", marginBottom: "4px" }}>VERIFICATION SIGNATURE (Base64Url HMAC-SHA256)</div>
                  <div style={{ color: "#cbd5e1" }}>Verified Key Signature: {decodedJwt.rawSig}</div>
                </div>

              </div>
            ) : (
              <div style={{
                flex: 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#64748b",
                fontSize: "0.8rem",
                textAlign: "center",
                padding: "20px",
                border: "2px dashed rgba(255,255,255,0.05)",
                borderRadius: "8px"
              }}>
                No active token pair. Initiate and exchange authentication credentials above to decode JWT properties here.
              </div>
            )}
          </div>

          {/* Session Lineage / Token Chain List */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "12px",
            maxHeight: "150px",
            overflowY: "auto"
          }}>
            <h4 style={{ margin: "0 0 8px 0", fontSize: "0.8rem", color: "#a5b4fc" }}>🔑 Token Registry Lineage</h4>
            {tokenPairs.length === 0 ? (
              <div style={{ fontSize: "0.7rem", color: "#64748b" }}>Registry is currently empty.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {tokenPairs.map((pair, idx) => (
                  <div key={idx} style={{
                    fontSize: "0.7rem",
                    background: "rgba(0,0,0,0.3)",
                    padding: "6px 8px",
                    borderRadius: "6px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    borderLeft: pair.isRevoked ? "3px solid #ef4444" : pair.isUsed ? "3px solid #f59e0b" : "3px solid #10b981"
                  }}>
                    <div>
                      <div style={{ color: "#cbd5e1", fontWeight: "bold" }}>
                        Refresh: {pair.refreshToken.substring(0, 15)}...
                      </div>
                      <div style={{ color: "#64748b", fontSize: "0.6rem" }}>
                        Issued at {pair.issuedAt} {pair.parentToken ? `(Parent: ${pair.parentToken.substring(0, 8)}...)` : "(Root Token)"}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "4px" }}>
                      <span style={{
                        padding: "1px 4px",
                        background: pair.isRevoked ? "rgba(239, 68, 68, 0.2)" : pair.isUsed ? "rgba(245, 158, 11, 0.2)" : "rgba(52, 211, 153, 0.2)",
                        color: pair.isRevoked ? "#f87171" : pair.isUsed ? "#fbbf24" : "#34d399",
                        borderRadius: "4px",
                        fontSize: "0.6rem"
                      }}>
                        {pair.isRevoked ? "Revoked" : pair.isUsed ? "Rotated" : "Valid"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cryptographical Auditing Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "120px",
            display: "flex",
            flexDirection: "column",
            gap: "6px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>SSO Security Auditing Console</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#6366f1" }}></span>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
              fontFamily: "monospace",
              fontSize: "0.7rem"
            }}>
              {logs.map((log, i) => (
                <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "error" ? "#f87171" : log.type === "warning" ? "#fbbf24" : "#94a3b8" }}>
                  [{log.time}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
