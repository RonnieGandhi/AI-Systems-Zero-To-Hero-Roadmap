# ArchPrep Web

Next.js app for the HLD prep website with sheet-based navigation (`arch30`, `arch70`, `arch100`, `archAll`).

## Run Locally (Bun)

From [web](web):

```bash
export PATH="/opt/homebrew/bin:$PATH"
bun install
bun run dev
```

Open http://localhost:3000.

## Build and Checks

```bash
bun run lint
bun run build
```

`build` runs sheet validation first, then Next.js production build.

## Bun TLS Error Fix

If `bun install` fails with `SELF_SIGNED_CERT_IN_CHAIN`, your network is using a custom/corporate CA.

Preferred fix:

```bash
export NODE_EXTRA_CA_CERTS="/absolute/path/to/corporate-root-ca.pem"
bun install
```

If your org requires a proxy, set:

```bash
export HTTPS_PROXY="http://proxy-host:proxy-port"
export HTTP_PROXY="http://proxy-host:proxy-port"
bun install
```

Temporary unblock only (unsafe, do not keep):

```bash
export NODE_TLS_REJECT_UNAUTHORIZED=0
bun install
```

## Notes

- The project is configured for Bun in [web/package.json](web/package.json).
- Problem content is loaded from `../system-design/Problems` at build/runtime.
