export const architectureAscii = `
Client A              Lock Store (Redis)              Client B
   │                           │                           │
   │── SET lock:X A NX EX 30 ─►│  Key: lock:X              │
   │◄── OK (token=42) ─────────│  Val: A:uuid  TTL=30s     │
   │                           │                           │
   │   (A holds lock)          │── SET lock:X B NX EX 30 ─►│
   │                           │◄── nil (lock busy) ───────│
   │                           │                           │
   │── write to DB ───────────────────────────────────────►│ Protected
   │   (fencing_token=42)      │                           │ Resource
   │                           │                           │ rejects stale
   │── DEL lock:X (Lua) ──────►│                           │ token < max
   │                           │                           │
`;
