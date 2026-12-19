"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Auth Service (OAuth / SSO)";
export const summary = "Design an authentication and authorization service supporting OAuth 2.0 flows, SSO with SAML/OIDC, JWT token issuance with rotation, and RBAC/ABAC policy enforcement.";
export const category = "Security";
export const difficulty = 4;
export const keyFocus = "Token Rotation, RBAC/ABAC";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import java.util.concurrent.ConcurrentHashMap;

class User {
    private final String userId;
    private final String username;
    private final String passwordHash;
    private final Set<String> roles;
    private final Map<String, String> attributes;

    public User(String userId, String username, String passwordHash, Set<String> roles, Map<String, String> attributes) {
        this.userId = userId;
        this.username = username;
        this.passwordHash = passwordHash;
        this.roles = Collections.unmodifiableSet(new HashSet<>(roles));
        this.attributes = Collections.unmodifiableMap(new HashMap<>(attributes));
    }

    public String getUserId() { return userId; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public Set<String> getRoles() { return roles; }
    public Map<String, String> getAttributes() { return attributes; }
}

class OAuthClient {
    private final String clientId;
    private final String clientSecretHash;
    private final Set<String> allowedScopes;
    private final Set<String> redirectUris;

    public OAuthClient(String clientId, String clientSecretHash, Set<String> allowedScopes, Set<String> redirectUris) {
        this.clientId = clientId;
        this.clientSecretHash = clientSecretHash;
        this.allowedScopes = Collections.unmodifiableSet(new HashSet<>(allowedScopes));
        this.redirectUris = Collections.unmodifiableSet(new HashSet<>(redirectUris));
    }

    public String getClientId() { return clientId; }
    public String getClientSecretHash() { return clientSecretHash; }
    public Set<String> getAllowedScopes() { return allowedScopes; }
    public Set<String> getRedirectUris() { return redirectUris; }
}

class AuthorizationCode {
    private final String code;
    private final String clientId;
    private final String userId;
    private final String redirectUri;
    private final Set<String> scopes;
    private final long expiresAt;
    private final String codeChallenge;
    private final String codeChallengeMethod;

    public AuthorizationCode(String code, String clientId, String userId, String redirectUri, Set<String> scopes, long ttlMs, String codeChallenge, String codeChallengeMethod) {
        this.code = code;
        this.clientId = clientId;
        this.userId = userId;
        this.redirectUri = redirectUri;
        this.scopes = Collections.unmodifiableSet(new HashSet<>(scopes));
        this.expiresAt = System.currentTimeMillis() + ttlMs;
        this.codeChallenge = codeChallenge;
        this.codeChallengeMethod = codeChallengeMethod;
    }

    public boolean isExpired() { return System.currentTimeMillis() > expiresAt; }
    public String getCode() { return code; }
    public String getClientId() { return clientId; }
    public String getUserId() { return userId; }
    public String getRedirectUri() { return redirectUri; }
    public Set<String> getScopes() { return scopes; }
    public String getCodeChallenge() { return codeChallenge; }
    public String getCodeChallengeMethod() { return codeChallengeMethod; }
}

class TokenPair {
    private final String accessToken;
    private final String refreshToken;
    private final long expiresAt;

    public TokenPair(String accessToken, String refreshToken, long ttlMs) {
        this.accessToken = accessToken;
        this.refreshToken = refreshToken;
        this.expiresAt = System.currentTimeMillis() + ttlMs;
    }

    public String getAccessToken() { return accessToken; }
    public String getRefreshToken() { return refreshToken; }
    public long getExpiresAt() { return expiresAt; }
}

class RefreshTokenMetadata {
    final String token;
    final String parentToken;
    final String userId;
    final String clientId;
    final Set<String> scopes;
    volatile boolean isUsed;
    volatile boolean isRevoked;

    public RefreshTokenMetadata(String token, String parentToken, String userId, String clientId, Set<String> scopes) {
        this.token = token;
        this.parentToken = parentToken;
        this.userId = userId;
        this.clientId = clientId;
        this.scopes = Collections.unmodifiableSet(new HashSet<>(scopes));
        this.isUsed = false;
        this.isRevoked = false;
    }
}

class AuthService {
    private final Map<String, User> userDb = new ConcurrentHashMap<>();
    private final Map<String, OAuthClient> clientDb = new ConcurrentHashMap<>();
    private final Map<String, AuthorizationCode> codeDb = new ConcurrentHashMap<>();
    private final Map<String, RefreshTokenMetadata> refreshTokenDb = new ConcurrentHashMap<>();
    private final Map<String, Set<String>> rbacPolicy = new ConcurrentHashMap<>();
    private final String jwtSigningSecret = "oauth-secret-key-signature-hmac-sha-256";

    public synchronized void registerUser(User user) { userDb.put(user.getUserId(), user); }
    public synchronized void registerClient(OAuthClient client) { clientDb.put(client.getClientId(), client); }
    public synchronized void addRolePermission(String role, String permission) {
        rbacPolicy.computeIfAbsent(role, k -> ConcurrentHashMap.newKeySet()).add(permission);
    }

    public synchronized String issueAuthorizationCode(String clientId, String userId, String redirectUri, Set<String> scopes, String challenge, String method) {
        OAuthClient client = clientDb.get(clientId);
        if (client == null) throw new IllegalArgumentException("Client not found");
        if (!client.getRedirectUris().contains(redirectUri)) throw new IllegalArgumentException("Invalid redirect URI");

        String code = UUID.randomUUID().toString();
        AuthorizationCode authCode = new AuthorizationCode(code, clientId, userId, redirectUri, scopes, 60000, challenge, method);
        codeDb.put(code, authCode);
        return code;
    }

    public synchronized TokenPair exchangeCode(String code, String clientId, String clientSecret, String redirectUri, String verifier) throws Exception {
        AuthorizationCode authCode = codeDb.remove(code);
        if (authCode == null) throw new SecurityException("Invalid/Used auth code");
        if (authCode.isExpired()) throw new SecurityException("Auth code expired");

        OAuthClient client = clientDb.get(clientId);
        if (client == null) throw new IllegalArgumentException("Client not found");
        
        if (!client.getClientSecretHash().equals(hashSecret(clientSecret))) {
            throw new SecurityException("Client credentials check failed");
        }
        if (!authCode.getRedirectUri().equals(redirectUri)) {
            throw new SecurityException("Redirect URI mismatch");
        }

        if (authCode.getCodeChallenge() != null) {
            if (verifier == null) throw new SecurityException("PKCE verifier required");
            if (!verifyPKCE(authCode.getCodeChallenge(), authCode.getCodeChallengeMethod(), verifier)) {
                throw new SecurityException("PKCE verification failed");
            }
        }

        return generateTokenPair(authCode.getUserId(), clientId, authCode.getScopes(), null);
    }

    public synchronized TokenPair refreshTokens(String refreshToken) throws Exception {
        RefreshTokenMetadata meta = refreshTokenDb.get(refreshToken);
        if (meta == null) throw new SecurityException("Refresh token does not exist");

        if (meta.isUsed || meta.isRevoked) {
            revokeFamilyTree(meta.token);
            throw new SecurityException("Token reuse alert! Full token family has been revoked.");
        }

        meta.isUsed = true;
        return generateTokenPair(meta.userId, meta.clientId, meta.scopes, meta.token);
    }

    private synchronized TokenPair generateTokenPair(String userId, String clientId, Set<String> scopes, String parentToken) throws Exception {
        User user = userDb.get(userId);
        if (user == null) throw new IllegalArgumentException("User not found");

        String accessToken = generateMockJWT(user, clientId, scopes);
        String refreshToken = UUID.randomUUID().toString();
        
        RefreshTokenMetadata meta = new RefreshTokenMetadata(refreshToken, parentToken, userId, clientId, scopes);
        refreshTokenDb.put(refreshToken, meta);

        return new TokenPair(accessToken, refreshToken, 900000);
    }

    private synchronized void revokeFamilyTree(String rootToken) {
        RefreshTokenMetadata meta = refreshTokenDb.get(rootToken);
        if (meta != null) {
            meta.isRevoked = true;
            for (RefreshTokenMetadata m : refreshTokenDb.values()) {
                if (rootToken.equals(m.parentToken)) {
                    revokeFamilyTree(m.token);
                }
            }
        }
    }

    private String generateMockJWT(User user, String clientId, Set<String> scopes) throws Exception {
        long exp = System.currentTimeMillis() + 900000;
        String header = Base64.getUrlEncoder().withoutPadding().encodeToString("{\\"alg\\":\\"HS256\\",\\"typ\\":\\"JWT\\"}".getBytes(StandardCharsets.UTF_8));
        String rolesStr = "[" + String.join(",", user.getRoles().stream().map(r -> "\\"" + r + "\\"").toArray(String[]::new)) + "]";
        String scopesStr = "[" + String.join(",", scopes.stream().map(sc -> "\\"" + sc + "\\"").toArray(String[]::new)) + "]";
        String payloadJson = String.format("{\\"sub\\":\\"%s\\",\\"aud\\":\\"%s\\",\\"roles\\":%s,\\"scopes\\":%s,\\"exp\\":%d}", user.getUserId(), clientId, rolesStr, scopesStr, exp);
        String payload = Base64.getUrlEncoder().withoutPadding().encodeToString(payloadJson.getBytes(StandardCharsets.UTF_8));

        return header + "." + payload + "." + sign(header + "." + payload);
    }

    private String sign(String signingInput) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(jwtSigningSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] sigBytes = mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(sigBytes);
    }

    private boolean verifyPKCE(String challenge, String method, String verifier) throws Exception {
        if (method == null || "plain".equalsIgnoreCase(method)) {
            return challenge.equals(verifier);
        } else if ("S256".equalsIgnoreCase(method)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(verifier.getBytes(StandardCharsets.UTF_8));
            String calculated = Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
            return challenge.equals(calculated);
        }
        return false;
    }

    private String hashSecret(String secret) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(secret.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(hash);
    }

    public synchronized boolean checkAccess(String accessToken, String resourceDept, int requiredClearance) {
        try {
            String[] parts = accessToken.split("\\\\.");
            if (parts.length < 3) return false;

            String expectedSig = sign(parts[0] + "." + parts[1]);
            if (!MessageDigest.isEqual(expectedSig.getBytes(StandardCharsets.UTF_8), parts[2].getBytes(StandardCharsets.UTF_8))) {
                System.out.println("    [Access Control] Invalid token signature");
                return false;
            }

            String payload = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
            int startExp = payload.indexOf("\\"exp\\":");
            long exp = Long.parseLong(payload.substring(startExp + 6, payload.indexOf("}", startExp)));
            if (System.currentTimeMillis() > exp) {
                System.out.println("    [Access Control] Token expired");
                return false;
            }
            String userId = null;
            int startSub = payload.indexOf("\\"sub\\":\\"");
            if (startSub != -1) {
                int endSub = payload.indexOf("\\"", startSub + 7);
                userId = payload.substring(startSub + 7, endSub);
            }
            
            if (userId == null) return false;
            User user = userDb.get(userId);
            if (user == null) return false;
            
            // RBAC Check
            boolean hasRole = user.getRoles().contains("Administrator") || user.getRoles().contains("Developer");
            System.out.println("    [RBAC Check] User has roles " + user.getRoles() + " -> " + (hasRole ? "PASSED" : "FAILED"));
            if (!hasRole) return false;
            
            // ABAC Check
            String userDept = user.getAttributes().getOrDefault("department", "");
            int userClearance = Integer.parseInt(user.getAttributes().getOrDefault("clearanceLevel", "0"));
            
            boolean deptMatch = userDept.equalsIgnoreCase(resourceDept);
            boolean clearanceMatch = userClearance >= requiredClearance;
            
            System.out.println("    [ABAC Check] Dept matches (" + userDept + " vs " + resourceDept + ") -> " + (deptMatch ? "PASSED" : "FAILED"));
            System.out.println("    [ABAC Check] Clearance level " + userClearance + " >= " + requiredClearance + " -> " + (clearanceMatch ? "PASSED" : "FAILED"));
            
            return deptMatch && clearanceMatch;
        } catch (Exception e) {
            System.out.println("    [Access Control] Token validation error: " + e.getMessage());
            return false;
        }
    }
}

public class Main {
    public static void main(String[] args) {
        try {
            System.out.println("=== STARTING AUTH & SSO SERVICE SIMULATION ===");
            AuthService authService = new AuthService();

            // 1. Setup Identities & Clients
            Set<String> devRoles = new HashSet<>(Arrays.asList("Developer"));
            Map<String, String> devAttrs = new HashMap<>();
            devAttrs.put("department", "Engineering");
            devAttrs.put("clearanceLevel", "2");
            User bob = new User("usr-bob", "Bob Developer", "hashed_password_123", devRoles, devAttrs);
            authService.registerUser(bob);

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            String clientSecret = "client-secret-xyz-789";
            String secretHash = Base64.getEncoder().encodeToString(digest.digest(clientSecret.getBytes(StandardCharsets.UTF_8)));
            
            OAuthClient client = new OAuthClient("client-portal", secretHash, new HashSet<>(Arrays.asList("openid", "profile")), new HashSet<>(Arrays.asList("https://client.com/callback")));
            authService.registerClient(client);

            System.out.println("[Init] Registered User: Bob (Developer, Engineering, Clearance: 2)");
            System.out.println("[Init] Registered OAuth Client: client-portal");

            // 2. PKCE Authorization Flow S256
            String verifier = "my-super-secure-pkce-verifier-string-12345-bob-verifier";
            byte[] hash = digest.digest(verifier.getBytes(StandardCharsets.UTF_8));
            String challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(hash);

            System.out.println("\\n[Flow 1] Requesting short-lived authorization code with PKCE S256...");
            String code = authService.issueAuthorizationCode("client-portal", "usr-bob", "https://client.com/callback", new HashSet<>(Arrays.asList("openid")), challenge, "S256");
            System.out.println("  -> Authorization Code issued: " + code);

            System.out.println("\\n[Flow 2] Exchanging authorization code with verifier...");
            TokenPair pair1 = authService.exchangeCode(code, "client-portal", clientSecret, "https://client.com/callback", verifier);
            System.out.println("  -> Token exchange successful!");
            System.out.println("  -> Access Token (JWT snippet): " + pair1.getAccessToken().substring(0, 35) + "...");
            System.out.println("  -> Refresh Token (Opaque): " + pair1.getRefreshToken());

            // 3. RBAC + ABAC Authorization
            System.out.println("\\n[Flow 3] Verifying access to protected resource: /api/secured-dataset (Engineering dept, Clearance >= 2)");
            boolean allowed = authService.checkAccess(pair1.getAccessToken(), "Engineering", 2);
            System.out.println("  -> Authorization decision: ACCESS " + (allowed ? "GRANTED" : "DENIED"));

            System.out.println("\\n[Flow 3b] Verifying access to protected resource: /api/finance-records (Finance dept, Clearance >= 3)");
            boolean allowedFinance = authService.checkAccess(pair1.getAccessToken(), "Finance", 3);
            System.out.println("  -> Authorization decision: ACCESS " + (allowedFinance ? "GRANTED" : "DENIED"));

            // 4. Refresh Token Rotation (RTR)
            System.out.println("\\n[Flow 4] Refreshing session using token: " + pair1.getRefreshToken());
            TokenPair pair2 = authService.refreshTokens(pair1.getRefreshToken());
            System.out.println("  -> Session rotated successfully!");
            System.out.println("  -> New Access Token (JWT snippet): " + pair2.getAccessToken().substring(0, 35) + "...");
            System.out.println("  -> New Refresh Token (Opaque): " + pair2.getRefreshToken());

            // 5. Token Replay Attack Countermeasures
            System.out.println("\\n[Flow 5] Simulating Token Replay Attack using the rotated (invalidated) refresh token...");
            try {
                authService.refreshTokens(pair1.getRefreshToken());
            } catch (SecurityException e) {
                System.out.println("  -> SECURITY ALERT CAUGHT: " + e.getMessage());
            }

            System.out.println("\\n[Flow 5b] Verifying if cascade revocation successfully invalidated the new active session...");
            try {
                authService.refreshTokens(pair2.getRefreshToken());
            } catch (SecurityException e) {
                System.out.println("  -> SUCCESS: Current session also revoked successfully! Message: " + e.getMessage());
            }

            System.out.println("\\n=== SIMULATION COMPLETED SUCCESSFULLY ===");
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
import { createHmac, createHash, randomBytes, timingSafeEqual } from "crypto";

export interface User {
  userId: string;
  username: string;
  passwordHash: string;
  roles: Set<string>;
  attributes: Record<string, string>;
}

export interface OAuthClient {
  clientId: string;
  clientSecretHash: string;
  allowedScopes: Set<string>;
  redirectUris: Set<string>;
}

export interface AuthorizationCode {
  code: string;
  clientId: string;
  userId: string;
  redirectUri: string;
  scopes: Set<string>;
  expiresAt: number;
  codeChallenge?: string;
  codeChallengeMethod?: "plain" | "S256";
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface RefreshTokenMetadata {
  token: string;
  parentToken?: string;
  userId: string;
  clientId: string;
  scopes: Set<string>;
  isUsed: boolean;
  isRevoked: boolean;
}

export class AuthService {
  private userDb = new Map<string, User>();
  private clientDb = new Map<string, OAuthClient>();
  private codeDb = new Map<string, AuthorizationCode>();
  private refreshTokenDb = new Map<string, RefreshTokenMetadata>();
  private rbacPolicy = new Map<string, Set<string>>();
  private jwtSecret = "oauth-secret-key-signature-hmac-sha-256";

  public registerUser(user: User): void {
    this.userDb.set(user.userId, user);
  }

  public registerClient(client: OAuthClient): void {
    this.clientDb.set(client.clientId, client);
  }

  public addRolePermission(role: string, permission: string): void {
    if (!this.rbacPolicy.has(role)) {
      this.rbacPolicy.set(role, new Set());
    }
    this.rbacPolicy.get(role)!.add(permission);
  }

  public issueAuthorizationCode(
    clientId: string,
    userId: string,
    redirectUri: string,
    scopes: Set<string>,
    challenge?: string,
    method?: "plain" | "S256"
  ): string {
    const client = this.clientDb.get(clientId);
    if (!client) throw new Error("Client not found");
    if (!client.redirectUris.has(redirectUri)) throw new Error("Invalid redirect URI");

    const code = randomBytes(16).toString("hex");
    this.codeDb.set(code, {
      code,
      clientId,
      userId,
      redirectUri,
      scopes,
      expiresAt: Date.now() + 60000,
      codeChallenge: challenge,
      codeChallengeMethod: method,
    });
    return code;
  }

  public async exchangeCode(
    code: string,
    clientId: string,
    clientSecret: string,
    redirectUri: string,
    verifier?: string
  ): Promise<TokenPair> {
    const authCode = this.codeDb.get(code);
    if (!authCode) throw new Error("Authorization code not found or already consumed");
    this.codeDb.delete(code);

    if (Date.now() > authCode.expiresAt) throw new Error("Authorization code expired");

    const client = this.clientDb.get(clientId);
    if (!client) throw new Error("Client not found");

    const clientSecretHash = createHash("sha256").update(clientSecret).digest("hex");
    if (client.clientSecretHash !== clientSecretHash) throw new Error("Invalid client secret");
    if (authCode.redirectUri !== redirectUri) throw new Error("Redirect URI mismatch");

    if (authCode.codeChallenge) {
      if (!verifier) throw new Error("PKCE verifier required");
      const verified = this.verifyPKCE(authCode.codeChallenge, authCode.codeChallengeMethod || "plain", verifier);
      if (!verified) throw new Error("PKCE verification failed");
    }

    return this.generateTokenPair(authCode.userId, clientId, authCode.scopes);
  }

  public async refreshTokens(token: string): Promise<TokenPair> {
    const meta = this.refreshTokenDb.get(token);
    if (!meta) throw new Error("Invalid refresh token");

    if (meta.isUsed || meta.isRevoked) {
      this.revokeFamilyTree(meta.token);
      throw new Error("Token reuse detected! Complete family token tree revoked.");
    }

    meta.isUsed = true;
    return this.generateTokenPair(meta.userId, meta.clientId, meta.scopes, meta.token);
  }

  private async generateTokenPair(
    userId: string,
    clientId: string,
    scopes: Set<string>,
    parentToken?: string
  ): Promise<TokenPair> {
    const user = this.userDb.get(userId);
    if (!user) throw new Error("User not found");

    const accessToken = this.generateMockJWT(user, clientId, scopes);
    const refreshToken = randomBytes(24).toString("hex");

    this.refreshTokenDb.set(refreshToken, {
      token: refreshToken,
      parentToken,
      userId,
      clientId,
      scopes,
      isUsed: false,
      isRevoked: false,
    });

    return {
      accessToken,
      refreshToken,
      expiresAt: Date.now() + 900000,
    };
  }

  private revokeFamilyTree(rootToken: string): void {
    const meta = this.refreshTokenDb.get(rootToken);
    if (meta) {
      meta.isRevoked = true;
      for (const m of this.refreshTokenDb.values()) {
        if (m.parentToken === rootToken) {
          this.revokeFamilyTree(m.token);
        }
      }
    }
  }

  private generateMockJWT(user: User, clientId: string, scopes: Set<string>): string {
    const exp = Date.now() + 900000;
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({
      sub: user.userId,
      aud: clientId,
      roles: Array.from(user.roles),
      scopes: Array.from(scopes),
      exp,
    })).toString("base64url");

    const signature = createHmac("sha256", this.jwtSecret)
      .update(header + "." + payload)
      .digest("base64url");

    return header + "." + payload + "." + signature;
  }

  private verifyPKCE(challenge: string, method: string, verifier: string): boolean {
    if (method === "plain") {
      return challenge === verifier;
    }
    const hash = createHash("sha256").update(verifier).digest("base64url");
    return challenge === hash;
  }

  public checkAccess(accessToken: string, resourceDept: string, requiredClearance: number): boolean {
    try {
      const parts = accessToken.split(".");
      if (parts.length < 3) return false;
      const expectedSig = createHmac("sha256", this.jwtSecret).update(parts[0] + "." + parts[1]).digest("base64url");
      const given = Buffer.from(parts[2]);
      const expected = Buffer.from(expectedSig);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        console.log("    [Access Control] Invalid token signature");
        return false;
      }
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      if (Date.now() > payload.exp) {
        console.log("    [Access Control] Token expired");
        return false;
      }

      const userId = payload.sub;
      const user = this.userDb.get(userId);
      if (!user) return false;

      const hasRole = user.roles.has("Administrator") || user.roles.has("Developer");
      console.log("    [RBAC Check] User roles: " + Array.from(user.roles).join(", ") + " -> " + (hasRole ? "PASSED" : "FAILED"));
      if (!hasRole) return false;

      const userDept = user.attributes.department || "";
      const userClearance = parseInt(user.attributes.clearanceLevel || "0", 10);

      const deptMatch = userDept.toLowerCase() === resourceDept.toLowerCase();
      const clearanceMatch = userClearance >= requiredClearance;

      console.log("    [ABAC Check] Dept matches (" + userDept + " vs " + resourceDept + ") -> " + (deptMatch ? "PASSED" : "FAILED"));
      console.log("    [ABAC Check] Clearance level " + userClearance + " >= " + requiredClearance + " -> " + (clearanceMatch ? "PASSED" : "FAILED"));

      return deptMatch && clearanceMatch;
    } catch {
      return false;
    }
  }
}

export async function runDemo(): Promise<void> {
  console.log("=== STARTING AUTH & SSO SERVICE TS SIMULATION ===");
  const authService = new AuthService();

  const bob: User = {
    userId: "usr-bob",
    username: "Bob Developer",
    passwordHash: "hashed_password_123",
    roles: new Set(["Developer"]),
    attributes: { department: "Engineering", clearanceLevel: "2" }
  };
  authService.registerUser(bob);

  const clientSecret = "client-secret-xyz-789";
  const clientSecretHash = createHash("sha256").update(clientSecret).digest("hex");
  const client: OAuthClient = {
    clientId: "client-portal",
    clientSecretHash,
    allowedScopes: new Set(["openid", "profile"]),
    redirectUris: new Set(["https://client.com/callback"])
  };
  authService.registerClient(client);

  console.log("[Init] Registered User: Bob (Developer, Engineering, Clearance: 2)");
  console.log("[Init] Registered OAuth Client: client-portal");

  const verifier = "my-super-secure-pkce-verifier-string-12345-bob-verifier";
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  console.log("\\n[Flow 1] Requesting short-lived authorization code with PKCE S256...");
  const code = authService.issueAuthorizationCode(
    "client-portal",
    "usr-bob",
    "https://client.com/callback",
    new Set(["openid"]),
    challenge,
    "S256"
  );
  console.log("  -> Authorization Code issued: " + code);

  console.log("\\n[Flow 2] Exchanging authorization code with verifier...");
  const pair1 = await authService.exchangeCode(code, "client-portal", clientSecret, "https://client.com/callback", verifier);
  console.log("  -> Token exchange successful!");
  console.log("  -> Access Token (JWT snippet): " + pair1.accessToken.substring(0, 35) + "...");
  console.log("  -> Refresh Token (Opaque): " + pair1.refreshToken);

  console.log("\\n[Flow 3] Verifying access to protected resource: /api/secured-dataset (Engineering dept, Clearance >= 2)");
  const allowed = authService.checkAccess(pair1.accessToken, "Engineering", 2);
  console.log("  -> Authorization decision: ACCESS " + (allowed ? "GRANTED" : "DENIED"));

  console.log("\\n[Flow 3b] Verifying access to protected resource: /api/finance-records (Finance dept, Clearance >= 3)");
  const allowedFinance = authService.checkAccess(pair1.accessToken, "Finance", 3);
  console.log("  -> Authorization decision: ACCESS " + (allowedFinance ? "GRANTED" : "DENIED"));

  console.log("\\n[Flow 4] Refreshing session using token: " + pair1.refreshToken);
  const pair2 = await authService.refreshTokens(pair1.refreshToken);
  console.log("  -> Session rotated successfully!");
  console.log("  -> New Access Token (JWT snippet): " + pair2.accessToken.substring(0, 35) + "...");
  console.log("  -> New Refresh Token (Opaque): " + pair2.refreshToken);

  console.log("\\n[Flow 5] Simulating Token Replay Attack using the rotated (invalidated) refresh token...");
  try {
    await authService.refreshTokens(pair1.refreshToken);
  } catch (err: any) {
    console.log("  -> SECURITY ALERT CAUGHT: " + err.message);
  }

  console.log("\\n[Flow 5b] Verifying if cascade revocation successfully invalidated the new active session...");
  try {
    await authService.refreshTokens(pair2.refreshToken);
  } catch (err: any) {
    console.log("  -> SUCCESS: Current session also revoked successfully! Message: " + err.message);
  }

  console.log("\\n=== TS SIMULATION COMPLETED SUCCESSFULLY ===");
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import threading
import uuid
import hashlib
import hmac
import base64
import json
from typing import Set, Dict, Any, Optional

class User:
    def __init__(self, user_id: str, username: str, password_hash: str, roles: Set[str], attributes: Dict[str, str]):
        self.user_id = user_id
        self.username = username
        self.password_hash = password_hash
        self.roles = roles
        self.attributes = attributes

class OAuthClient:
    def __init__(self, client_id: str, client_secret_hash: str, allowed_scopes: Set[str], redirect_uris: Set[str]):
        self.client_id = client_id
        self.client_secret_hash = client_secret_hash
        self.allowed_scopes = allowed_scopes
        self.redirect_uris = redirect_uris

class AuthorizationCode:
    def __init__(self, code: str, client_id: str, user_id: str, redirect_uri: str, scopes: Set[str], ttl_sec: int, challenge: Optional[str], method: Optional[str]):
        self.code = code
        self.client_id = client_id
        self.user_id = user_id
        self.redirect_uri = redirect_uri
        self.scopes = scopes
        self.expires_at = time.time() + ttl_sec
        self.code_challenge = challenge
        self.code_challenge_method = method or "plain"

    def is_expired(self) -> bool:
        return time.time() > self.expires_at

class TokenPair:
    def __init__(self, access_token: str, refresh_token: str, ttl_sec: int):
        self.access_token = access_token
        self.refresh_token = refresh_token
        self.expires_at = time.time() + ttl_sec

class RefreshTokenMetadata:
    def __init__(self, token: str, parent_token: Optional[str], user_id: str, client_id: str, scopes: Set[str]):
        self.token = token
        self.parent_token = parent_token
        self.user_id = user_id
        self.client_id = client_id
        self.scopes = scopes
        self.is_used = False
        self.is_revoked = False

class AuthService:
    def __init__(self):
        self.user_db: Dict[str, User] = {}
        self.client_db: Dict[str, OAuthClient] = {}
        self.code_db: Dict[str, AuthorizationCode] = {}
        self.refresh_token_db: Dict[str, RefreshTokenMetadata] = {}
        self.rbac_policy: Dict[str, Set[str]] = {}
        self.jwt_secret = b"oauth-secret-key-signature-hmac-sha-256"
        self._lock = threading.Lock()

    def register_user(self, user: User) -> None:
        with self._lock:
            self.user_db[user.user_id] = user

    def register_client(self, client: OAuthClient) -> None:
        with self._lock:
            self.client_db[client.client_id] = client

    def add_role_permission(self, role: str, permission: str) -> None:
        with self._lock:
            if role not in self.rbac_policy:
                self.rbac_policy[role] = set()
            self.rbac_policy[role].add(permission)

    def issue_authorization_code(self, client_id: str, user_id: str, redirect_uri: str, scopes: Set[str], challenge: Optional[str] = None, method: Optional[str] = None) -> str:
        with self._lock:
            client = self.client_db.get(client_id)
            if not client:
                raise ValueError("Client not found")
            if redirect_uri not in client.redirect_uris:
                raise ValueError("Invalid redirect URI")

            code = str(uuid.uuid4())
            auth_code = AuthorizationCode(code, client_id, user_id, redirect_uri, scopes, 60, challenge, method)
            self.code_db[code] = auth_code
            return code

    def exchange_code(self, code: str, client_id: str, client_secret: str, redirect_uri: str, verifier: Optional[str] = None) -> TokenPair:
        with self._lock:
            auth_code = self.code_db.pop(code, None)
            if not auth_code:
                raise PermissionError("Authorization code invalid or consumed")
            
            if auth_code.is_expired():
                raise PermissionError("Authorization code expired")

            client = self.client_db.get(client_id)
            if not client:
                raise ValueError("Client not found")

            secret_hash = hashlib.sha256(client_secret.encode()).hexdigest()
            if client.client_secret_hash != secret_hash:
                raise PermissionError("Invalid client secret")
            if auth_code.redirect_uri != redirect_uri:
                raise PermissionError("Redirect URI mismatch")

            if auth_code.code_challenge:
                if not verifier:
                    raise PermissionError("PKCE code verifier required")
                if not self.verify_pkce(auth_code.code_challenge, auth_code.code_challenge_method, verifier):
                    raise PermissionError("PKCE verification failed")

            return self.generate_token_pair_unlocked(auth_code.user_id, client_id, auth_code.scopes)

    def refresh_tokens(self, token: str) -> TokenPair:
        with self._lock:
            meta = self.refresh_token_db.get(token)
            if not meta:
                raise PermissionError("Invalid refresh token")

            if meta.is_used or meta.is_revoked:
                self.revoke_family_tree_unlocked(meta.token)
                raise PermissionError("Token reuse detected! Revoking full session chain.")

            meta.is_used = True
            return self.generate_token_pair_unlocked(meta.user_id, meta.client_id, meta.scopes, meta.token)

    def generate_token_pair_unlocked(self, user_id: str, client_id: str, scopes: Set[str], parent_token: Optional[str] = None) -> TokenPair:
        user = self.user_db.get(user_id)
        if not user:
            raise ValueError("User not found")

        access_token = self.generate_mock_jwt_unlocked(user, client_id, scopes)
        refresh_token = str(uuid.uuid4())
        
        meta = RefreshTokenMetadata(refresh_token, parent_token, user_id, client_id, scopes)
        self.refresh_token_db[refresh_token] = meta

        return TokenPair(access_token, refresh_token, 900)

    def generate_token_pair(self, user_id: str, client_id: str, scopes: Set[str], parent_token: Optional[str] = None) -> TokenPair:
        with self._lock:
            return self.generate_token_pair_unlocked(user_id, client_id, scopes, parent_token)

    def revoke_family_tree_unlocked(self, root_token: str) -> None:
        meta = self.refresh_token_db.get(root_token)
        if meta:
            meta.is_revoked = True
            for m in self.refresh_token_db.values():
                if m.parent_token == root_token:
                    self.revoke_family_tree_unlocked(m.token)

    def revoke_family_tree(self, root_token: str) -> None:
        with self._lock:
            self.revoke_family_tree_unlocked(root_token)

    def generate_mock_jwt_unlocked(self, user: User, client_id: str, scopes: Set[str]) -> str:
        exp = int(time.time()) + 900
        header = base64.urlsafe_b64encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()).decode().rstrip("=")
        payload = base64.urlsafe_b64encode(json.dumps({
            "sub": user.user_id,
            "aud": client_id,
            "roles": list(user.roles),
            "scopes": list(scopes),
            "exp": exp
        }).encode()).decode().rstrip("=")

        sig_input = "{}.{}".format(header, payload).encode()
        sig = base64.urlsafe_b64encode(hmac.new(self.jwt_secret, sig_input, hashlib.sha256).digest()).decode().rstrip("=")
        return "{}.{}.{}".format(header, payload, sig)

    def generate_mock_jwt(self, user: User, client_id: str, scopes: Set[str]) -> str:
        with self._lock:
            return self.generate_mock_jwt_unlocked(user, client_id, scopes)

    def verify_pkce(self, challenge: str, method: str, verifier: str) -> bool:
        if method == "plain":
            return challenge == verifier
        
        hashed = hashlib.sha256(verifier.encode()).digest()
        calc = base64.urlsafe_b64encode(hashed).decode().rstrip("=")
        return challenge == calc

    def check_access(self, access_token: str, resource_dept: str, required_clearance: int) -> bool:
        with self._lock:
            try:
                parts = access_token.split(".")
                if len(parts) < 3:
                    return False
                
                expected_sig = base64.urlsafe_b64encode(
                    hmac.new(self.jwt_secret, "{}.{}".format(parts[0], parts[1]).encode(), hashlib.sha256).digest()
                ).decode().rstrip("=")
                if not hmac.compare_digest(expected_sig, parts[2]):
                    print("    [Access Control] Invalid token signature")
                    return False

                padding = "=" * (-len(parts[1]) % 4)
                payload_bytes = base64.urlsafe_b64decode(parts[1] + padding)
                payload = json.loads(payload_bytes.decode("utf-8"))
                if time.time() > payload["exp"]:
                    print("    [Access Control] Token expired")
                    return False

                user_id = payload.get("sub")
                user = self.user_db.get(user_id)
                if not user:
                    return False
                
                # RBAC Check
                has_role = "Administrator" in user.roles or "Developer" in user.roles
                print("    [RBAC Check] User roles: {} -> {}".format(user.roles, "PASSED" if has_role else "FAILED"))
                if not has_role:
                    return False
                
                # ABAC Check
                user_dept = user.attributes.get("department", "")
                user_clearance = int(user.attributes.get("clearanceLevel", 0))
                
                dept_match = user_dept.lower() == resource_dept.lower()
                clearance_match = user_clearance >= required_clearance
                
                print("    [ABAC Check] Dept matches ({} vs {}) -> {}".format(user_dept, resource_dept, "PASSED" if dept_match else "FAILED"))
                print("    [ABAC Check] Clearance level {} >= {} -> {}".format(user_clearance, required_clearance, "PASSED" if clearance_match else "FAILED"))
                
                return dept_match and clearance_match
            except Exception as e:
                print("    [Access Control] Token validation error: {}".format(str(e)))
                return False

if __name__ == '__main__':
    print("=== STARTING AUTH & SSO SERVICE PYTHON SIMULATION ===")
    auth_service = AuthService()

    bob = User("usr-bob", "Bob Developer", "hashed_password_123", {"Developer"}, {"department": "Engineering", "clearanceLevel": "2"})
    auth_service.register_user(bob)

    client_secret = "client-secret-xyz-789"
    client_secret_hash = hashlib.sha256(client_secret.encode()).hexdigest()
    client = OAuthClient("client-portal", client_secret_hash, {"openid", "profile"}, {"https://client.com/callback"})
    auth_service.register_client(client)

    print("[Init] Registered User: Bob (Developer, Engineering, Clearance: 2)")
    print("[Init] Registered OAuth Client: client-portal")

    verifier = "my-super-secure-pkce-verifier-string-12345-bob-verifier"
    hashed = hashlib.sha256(verifier.encode()).digest()
    challenge = base64.urlsafe_b64encode(hashed).decode().rstrip("=")

    print("\\n[Flow 1] Requesting short-lived authorization code with PKCE S256...")
    code = auth_service.issue_authorization_code(
        "client-portal",
        "usr-bob",
        "https://client.com/callback",
        {"openid"},
        challenge,
        "S256"
    )
    print("  -> Authorization Code issued: " + code)

    print("\\n[Flow 2] Exchanging authorization code with verifier...")
    pair1 = auth_service.exchange_code(code, "client-portal", client_secret, "https://client.com/callback", verifier)
    print("  -> Token exchange successful!")
    print("  -> Access Token (JWT snippet): " + pair1.access_token[:35] + "...")
    print("  -> Refresh Token (Opaque): " + pair1.refresh_token)

    print("\\n[Flow 3] Verifying access to protected resource: /api/secured-dataset (Engineering dept, Clearance >= 2)")
    allowed = auth_service.check_access(pair1.access_token, "Engineering", 2)
    print("  -> Authorization decision: ACCESS " + ("GRANTED" if allowed else "DENIED"))

    print("\\n[Flow 3b] Verifying access to protected resource: /api/finance-records (Finance dept, Clearance >= 3)")
    allowed_finance = auth_service.check_access(pair1.access_token, "Finance", 3)
    print("  -> Authorization decision: ACCESS " + ("GRANTED" if allowed_finance else "DENIED"))

    print("\\n[Flow 4] Refreshing session using token: " + pair1.refresh_token)
    pair2 = auth_service.refresh_tokens(pair1.refresh_token)
    print("  -> Session rotated successfully!")
    print("  -> New Access Token (JWT snippet): " + pair2.access_token[:35] + "...")
    print("  -> New Refresh Token (Opaque): " + pair2.refresh_token)

    print("\\n[Flow 5] Simulating Token Replay Attack using the rotated (invalidated) refresh token...")
    try:
        auth_service.refresh_tokens(pair1.refresh_token)
    except PermissionError as e:
        print("  -> SECURITY ALERT CAUGHT: " + str(e))

    print("\\n[Flow 5b] Verifying if cascade revocation successfully invalidated the new active session...")
    try:
        auth_service.refresh_tokens(pair2.refresh_token)
    except PermissionError as e:
        print("  -> SUCCESS: Current session also revoked successfully! Message: " + str(e))

    print("\\n=== PYTHON SIMULATION COMPLETED SUCCESSFULLY ===")
`;

export const content: ProblemContent = {
  slug: "102-auth-oauth-sso",
  quickCard: {
    kind: "lld",
    entities: [
      "AuthService",
      "AuthorizationCode",
      "OAuthClient",
      "TokenPair",
      "RefreshTokenMetadata",
      "User",
    ],
    patterns: [
      { pattern: "Single-use token", where: "`exchangeCode()` calls `codeDb.remove(code)` so an authorization code can be redeemed exactly once." },
      { pattern: "Cascade revocation chain", where: "`parentToken` links form a refresh family, and `revokeFamilyTree()` flags every descendant." },
      { pattern: "Signed token verification", where: "`checkAccess()` recomputes the HMAC-SHA256 signature and checks expiry before evaluating RBAC roles and ABAC attributes." },
    ],
    keyIdea: "The authorization code is useless to an interceptor without the PKCE verifier that never left the real client. Reuse of an already rotated refresh token is a theft signal that revokes its whole family.",
    hazard: "Parallel exchanges of one code. `exchangeCode()` calls `codeDb.remove(code)` inside a `synchronized` method so one caller wins. At scale use a CAS update `WHERE consumed = false` or a Redis mutex.",
    extensions: [
      "Add a 500ms to 2000ms grace window so benign duplicate refreshes get the cached new pair instead of revoking the family.",
      "Swap HMAC-SHA256 for RS256 so resource servers verify with a public key and never hold the signing secret.",
      "Rate limit the login and token endpoints per client to blunt credential stuffing and code guessing.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two requests redeem the same authorization code at the same instant. How does the design make sure only one gets tokens, and what breaks if you drop synchronized?",
        answer: "exchangeCode() is synchronized and starts with codeDb.remove(code). The first caller gets the AuthorizationCode and the second gets null, so it throws Invalid/Used auth code. Without the lock the map is still a ConcurrentHashMap, so remove alone stays atomic, but the later checks and generateTokenPair() would interleave with other calls. In many processes the in-memory map is not shared, so you need a conditional update such as WHERE consumed = false, or a Redis mutex.",
        level: "senior",
      },
      {
        question: "A legitimate client sends two refresh calls in parallel because of a network retry. Today the second call revokes the whole family. How would you soften that?",
        answer: "refreshTokens() sets meta.isUsed = true on the first call, so the second sees isUsed and calls revokeFamilyTree(). To be gentler, add a usedAt timestamp to RefreshTokenMetadata and a small cache of the child TokenPair. If the reuse lands inside a 500ms to 2000ms grace window, return the cached pair instead of revoking. The cost is a short window where a thief could also replay, so keep it tight and log every grace hit.",
        level: "senior",
      },
      {
        question: "How would you unit test the expiry of an authorization code and an access token without sleeping for 60 seconds?",
        answer: "Today AuthorizationCode.isExpired() and generateMockJWT() read System.currentTimeMillis() directly, so tests would have to sleep. Introduce a small Clock interface and pass it into AuthService and AuthorizationCode. A fake clock lets the test issue a code, advance 61 seconds, and assert exchangeCode() throws Auth code expired. The same fake advances past exp to prove checkAccess() returns false for an expired token.",
        level: "senior",
      },
      {
        question: "Compare the problem of revoking a user instantly. Access tokens are stateless JWTs, so what does checkAccess() miss today, and what would you change?",
        answer: "checkAccess() only verifies the HMAC signature, the exp claim and the user attributes. It never looks at refreshTokenDb, so a revoked family still has working access tokens until exp, up to 15 minutes. Fix it by adding a jti claim and a denylist or a per-user tokenVersion that checkAccess() compares. That adds a lookup on every call, so cache it with a short TTL and accept a small staleness window.",
        level: "staff",
      },
      {
        question: "Resource servers in other services need to validate tokens. What is wrong with the current signing setup, and how do you migrate without breaking live tokens?",
        answer: "sign() uses one shared HMAC secret held in AuthService, so every verifier would need the secret and could also forge tokens. Move to RS256 with a key pair and publish the public key by kid. Extract a TokenSigner interface so generateMockJWT() and checkAccess() depend on it. For migration, verify against both keys during an overlap that lasts at least the 15 minute access token lifetime, then retire the old secret.",
        level: "staff",
      },
      {
        question: "revokeFamilyTree() scans all of refreshTokenDb and every call is synchronized. What fails at 10x traffic or with many auth nodes?",
        answer: "The recursive loop over refreshTokenDb.values() is O(n) per revoke, and the single AuthService lock serializes all logins, refreshes and checkAccess() calls. Add a familyId field on RefreshTokenMetadata and index tokens by family, so revoke becomes a single update. Replace the global lock with per-code and per-family atomic operations in a shared store. The failure mode of the in-memory design is that each node holds its own maps, so reuse detection silently stops working across nodes.",
        level: "staff",
      },
      {
        question: "The RBAC check in checkAccess() looks at fixed role names. How does rbacPolicy fit in, and how would you add a new resource type?",
        answer: "addRolePermission() fills rbacPolicy, but checkAccess() hardcodes Administrator and Developer and never reads that map, so the policy table has no effect today. Pull the decision into a PolicyEvaluator with a RoleCheck and an AttributeCheck, and have checkAccess() call it with the requested permission. A new resource type then needs only new permissions and attribute rules, not edits to AuthService.",
        level: "senior",
      },
    ],
  },
  title: "Auth Service (OAuth / SSO)",
  order: 102,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Authorization Code Grant Flow</strong>: Issue secure short-lived codes (60s validity) exchanged atomically for access/refresh tokens.</li>
              <li><strong>PKCE Protection (S256)</strong>: Prevent code interception attacks on public clients using cryptographical SHA-256 verifiers.</li>
              <li><strong>Refresh Token Rotation (RTR)</strong>: Keep sessions safe by rotating credentials on each reuse. Detect token replays instantly and revoke full lineage trees.</li>
              <li><strong>Fine-Grained Policy Access (RBAC/ABAC)</strong>: Enforce unified controls by evaluating role-based structures side by side with dynamic contextual variables.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "OAuth & Security Layout",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The auth service issues a short-lived single-use authorization code, exchanges it for a JWT access token plus an opaque refresh token after verifying PKCE, and rotates refresh tokens within a family so that replay of an old token revokes the whole lineage. Field and method names mirror the code blueprint, and a User record holds the roles and attributes used for access checks.</p>
          <AsciiDiagram diagram={`
Auth Service (OAuth / SSO)  ·  UML Class Diagram
========================================================================================================================

                                          ┌───────────────────────────────────────────────────────────────────┐
                                          │                            AuthService                            │
                                          ├───────────────────────────────────────────────────────────────────┤
                                          │ - userDb: Map<String, User>  clientDb: Map<String, OAuthClient>   │
                                          │ - codeDb: Map<String, AuthorizationCode>                          │
                                          │ - refreshTokenDb: Map<String, RefreshTokenMetadata>               │
                                          │ - rbacPolicy: Map<String, Set<String>>  jwtSigningSecret: String  │
                                          ├───────────────────────────────────────────────────────────────────┤
                                          │ + issueAuthorizationCode(clientId, userId, ...)                   │
                                          │ + exchangeCode(code, clientId, secret, uri, verifier)  «AHA PKCE» │
                                          │ + refreshTokens(refreshToken)  «rotate + revokeFamily»            │
                                          │ + checkAccess(accessToken, dept, clearance)  «RBAC/ABAC»          │
                                          │ - revokeFamilyTree(rootToken)  - sign(signingInput)               │
                                          └─────────────────────────────────┬─────────────────────────────────┘
                                                                            │
                          ┌─────────────────────────────────────────────────┼────────────────────────────┬────────────────────┐
                          │ issues code                                     │ validates client           │ tracks family      │ issues tokens
                          ▼                                                 ▼                            │                    ▼
  ┌───────────────────────────────────────────────┐     ┌─────────────────────────────────────────────┐  │  ┌──────────────────────────────────┐
  │               AuthorizationCode               │     │                 OAuthClient                 │  │  │            TokenPair             │
  ├───────────────────────────────────────────────┤     ├─────────────────────────────────────────────┤  │  ├──────────────────────────────────┤
  │ - code, clientId, userId, redirectUri: String │     │ - clientId, clientSecretHash: String        │  │  │ - accessToken: String (JWT)      │
  │ - scopes: Set<String>  expiresAt: long        │     │ - allowedScopes, redirectUris: Set<String>  │  │  │ - refreshToken: String (opaque)  │
  │ - codeChallenge, codeChallengeMethod: String  │     └─────────────────────────────────────────────┘  │  │ - expiresAt: long                │
  ├───────────────────────────────────────────────┤                                                      │  └──────────────────────────────────┘
  │ + isExpired()                                 │                                                      │
  └───────────────────────────────────────────────┘                                                      ▼
                                                                                  ┌────────────────────────────────────────────┐
                                                                                  │            RefreshTokenMetadata            │
                                                                                  ├────────────────────────────────────────────┤
                                                                                  │ - token, parentToken: String               │
                                                                                  │ - userId, clientId: String                 │
                                                                                  │ - scopes: Set<String>                      │
                                                                                  │ - isUsed, isRevoked: boolean               │
                                                                                  └────────────────────────────────────────────┘

  AHA: the authorization code is useless to an interceptor. Exchange REQUIRES the PKCE verifier that never left the real client, and the code is deleted on first use.
  Access checks verify the JWT HMAC signature and expiry first, then RBAC roles and ABAC attributes are read from the user record for the token subject.
  Refresh rotation records parentToken. Reuse of an already rotated token is a theft signal, so revokeFamilyTree walks the lineage and kills ALL descendants.

  Legend:   ──▶ association    PKCE = proof-of-possession    JWT = signed access token    family = refresh-token lineage
`} />
          <ul>
            <li><strong>AuthService</strong>: Holds user, client, code, and refresh-token stores plus the signing secret, and drives the code, exchange, refresh, and access-check flows.</li>
            <li><strong>AuthorizationCode and OAuthClient</strong>: The single-use PKCE-bound code and the registered client whose scopes and redirect URIs gate the exchange.</li>
            <li><strong>TokenPair and RefreshTokenMetadata</strong>: The issued access and refresh tokens, with parent pointers that form the revocable rotation family.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: PKCE Code Exchange, Stateless JWT Checks & Refresh-Token Rotation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>OAuth security rests on three ideas working together: prove the exchanging client is the one that started the flow, reject forged or expired access tokens before any policy runs, and make stolen refresh tokens self-destruct.</p>
          <h3>PKCE Code Exchange</h3>
          <p>The flow starts by issuing a short-lived authorization code bound to a code challenge. To exchange it, the client must present the original verifier, which the server hashes and compares to the stored challenge. The aha moment is that the code alone is useless to an interceptor: without the verifier that never left the legitimate client, the exchange fails, and the code is deleted on first use so it can never be replayed.</p>
          <h3>Signed JWT Access Checks</h3>
          <p>The access token is a signed JWT carrying the subject, audience, roles, scopes, and expiry. A resource check recomputes the HMAC signature, compares it in constant time, and rejects expired tokens before doing anything else. It then loads the user named by the subject. RBAC requires an allowed role (Administrator or Developer in the blueprint), and ABAC layers the department and clearance conditions on top.</p>
          <h3>Refresh-Token Rotation and Family Revocation</h3>
          <p>Each refresh issues a new token and records its parent, forming a family tree. Presenting a token that was already rotated signals theft, so the service walks the family from that root and revokes every descendant. This turns a single detected reuse into a full-lineage logout, which is the standard defense against refresh-token replay.</p>
          <ol>
            <li>Issue a PKCE-bound, single-use authorization code.</li>
            <li>On exchange, verify the PKCE verifier and delete the code.</li>
            <li>Validate access by checking the JWT signature and expiry, then the RBAC role and ABAC attributes.</li>
            <li>Rotate refresh tokens, and on reuse revoke the entire token family.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & Mechanisms",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Signed Token Verification (HMAC-SHA256)</strong>: The blueprint recomputes the signature and checks expiry before evaluating policy. Switching to RS256 would let resource servers verify with a public key and no shared secret.</li>
            <li><strong>Single-Use Authorization Code Invariant</strong>: The code is removed from the store as soon as it is presented, so an intercepted code cannot be replayed.</li>
            <li><strong>Cascade Revocation Chain Pattern</strong>: Uses parent-child session hierarchies to invalidate complete token lineages upon security triggers.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Token Exchange &amp; Session Refresh Sequence</h3>
          <ol>
            <li><strong>Request Authorization Code</strong>: The caller supplies an already authenticated user id, since password login is out of scope. The auth server checks the client and redirect URI, then issues a code bound to the PKCE challenge.</li>
            <li><strong>Exchange Token Pair</strong>: Client submits Authorization Code + Client Secret + PKCE verifier. The auth server removes the code, checks the client secret, redirect URI and verifier, then issues an Access Token (JWT) and an opaque Refresh Token.</li>
            <li><strong>Dynamic Request Access</strong>: The resource server verifies the token signature and expiry, asserts the RBAC role, and evaluates the user attributes against the ABAC conditions.</li>
            <li><strong>Session Rotation</strong>: Upon token expiry, client refreshes session using the Refresh Token. A new pair is issued and the previous refresh token is flagged as used.</li>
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
            The blueprint serializes every public AuthService method with a single lock (synchronized in Java and a mutex in Python), while the TypeScript version relies on its single-threaded event loop. That is enough for one process. The points below describe what a distributed deployment needs.
          </p>
          <ul>
            <li>
              <strong>Authorization Code Atomic Consumption</strong>: Exchanges must be single-use invariants. Utilizing database Compare-And-Swap (CAS) updates (e.g., <code>UPDATE auth_codes SET consumed = true WHERE code = ? AND consumed = false</code>) or distributed lock keys (e.g., Redis mutex) guarantees that only a single client succeeds if parallel requests try to exchange the same code.
            </li>
            <li>
              <strong>Refresh Token Rotation (RTR) Grace Window</strong>: Dual concurrent client refreshes (e.g., from slow mobile network retries or parallel tabs) could easily false-trigger a replay attack cascade. To resolve this, a brief, configurable grace window (for example 500ms to 2000ms) allows valid duplicate requests to retrieve the already generated, cached new token pair instead of triggering revocation.
            </li>
            <li>
              <strong>Token Family Locking for Cascade Revocations</strong>: When replay is detected, the auth service must recursively flag all child sessions as revoked. Acquiring a pessimistic/distributed lock on the token family root during revocation ensures consistent updates and prevents split-brain session persistence.
            </li>
            <li>
              <strong>Stateless Resource Checking with JWTs</strong>: Verifying signatures and expiry locally on edge servers keeps token validation off the shared database, so it takes no locks. Only the user attribute lookup would need a cache or a read replica.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference classes featuring PKCE S256 verification, signed JWT creation and verification, and cascaded parent-child RTR family revocation in Java, TypeScript, and Python.</p>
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
          <p>An auth service is a token issuer with rate limits, policy checks, and idempotent exchanges, so it connects to rate limiting, access control, and idempotency.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares throttling of login and token endpoints.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/103-banking-ledger" className="content-internal-link">Banking Ledger</Link> shares strict single-use and idempotent write invariants.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/92-digital-wallet-advanced" className="content-internal-link">Digital Wallet</Link> shares secure, auditable, concurrency-safe operations.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link> explains single-use codes and rotation grace windows.</li>
          </ul>
        </div>
      ),
    },
  ],
};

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

function Simulator() {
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
