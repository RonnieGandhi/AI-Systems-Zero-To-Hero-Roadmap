export const architectureAscii = `
Client A                    Redis                     Client B
   │                           │                           │
   │── SET lock:X A NX EX 30 ─►│                           │
   │◄── OK ────────────────────│                           │
   │                           │                           │
   │   (Client A holds lock)   │── SET lock:X B NX EX 30 ─►│
   │                           │◄── nil (lock busy) ───────│
   │                           │                           │
   │── DEL lock:X ────────────►│                           │
   │                           │                           │
`;
