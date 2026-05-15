export const title = "Auth Service (OAuth / SSO)";
export const summary = "Design an authentication and authorization service supporting OAuth 2.0 flows, SSO with SAML/OIDC, JWT token issuance with rotation, and RBAC/ABAC policy enforcement.";
export const category = "Security";
export const difficulty = 4;
export const keyFocus = "Token Rotation, RBAC/ABAC";
export const content = `# Auth Service (OAuth / SSO)

## Problem statement

Design an authentication and authorization service supporting OAuth 2.0 flows, SSO with SAML/OIDC, JWT token issuance with rotation, and RBAC/ABAC policy enforcement.

## Core entities

- \`User\` with credentials, roles, and attribute map
- \`OAuthClient\` with clientId, secret, allowed scopes, redirect URIs
- \`AuthorizationCode\` short-lived single-use code for auth code flow
- \`TokenPair\` (accessToken JWT + refreshToken opaque)
- \`RBACPolicy\` with role → permission mapping
- \`ABACPolicy\` with attribute-based condition expressions

## Key design decisions

- Auth code flow: exchange code for token pair; code is single-use, expires in 60 seconds
- JWT access token: short-lived (15 min), stateless; contains roles and claims
- Refresh token rotation: each use of refresh token issues a new refresh token; old one invalidated
- ABAC: evaluated at resource access time using attribute expressions (e.g., \`user.department == resource.owner\`)

## Interview checklist

1. Implement auth code issuance and single-use exchange
2. Issue JWT access token with roles/claims signed with RS256
3. Refresh token rotation: issue new pair, invalidate old refresh token
4. RBAC enforcement: check user roles against required permission
5. ABAC enforcement: evaluate attribute policy expression at request time`;
