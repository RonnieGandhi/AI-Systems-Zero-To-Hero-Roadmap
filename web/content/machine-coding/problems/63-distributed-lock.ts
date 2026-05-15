export const title = "Distributed Lock Manager";
export const summary = "Design an LLD model of a distributed lock manager supporting lease-based locking, lock renewal, fencing tokens to prevent stale-lock actions, and deadlock detection.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Lease Management, Fencing";
export const content = `# Distributed Lock Manager

## Problem statement

Design an LLD model of a distributed lock manager supporting lease-based locking, lock renewal, fencing tokens to prevent stale-lock actions, and deadlock detection.

## Core entities

- \`DistributedLock\` with lockId, holder clientId, lease expiry, and \`fencingToken\` (monotonic counter)
- \`LockStore\` (in-memory or simulated) with CAS operations on lock entries
- \`LeaseRenewer\` background thread in client renewing locks before expiry
- \`FencingTokenValidator\` on resource side rejecting writes with older tokens
- \`DeadlockDetector\` using a wait-for graph to identify lock cycles

## Key design decisions

- Fencing token: each lock grant increments a global counter; resource rejects any request with token ≤ last-accepted token — prevents stale client from damaging state after lease expiry
- Lease-based (vs indefinite): locks auto-expire; reduces risk of client crash leaving lock held forever
- CAS on lock store: \`SET lockId = {clientId, expiry, token} WHERE current=null OR current.expiry < now\`

## Critical interview points

- Clock skew: client thinks lease valid; server has expired it — fencing token resolves this without clock sync
- Reentrant locks: same client acquiring same lock — compare clientId, increment reentrant count
- Wait-for graph cycle: A waits for B, B waits for A → deadlock; detect and abort one waiter

## Interview checklist

1. Implement \`acquire(lockId, clientId, ttl)\` with CAS and fencing token increment
2. Implement \`release(lockId, clientId)\` — only holder can release
3. Background lease renewal before expiry
4. Resource-side fencing token check on each operation
5. Build wait-for graph; run cycle detection on each blocked acquire`;
