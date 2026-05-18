export const diagram1 = `Producer → [Queue/Broker] → Consumer
                ↓
           Dead Letter Queue (DLQ)`;

export const diagram2 = `Producer → Broker → Consumer (no ack required; message deleted on send)`;

export const diagram3 = `Producer → Broker → Consumer → ACK → Broker deletes message
                     ↓ (no ack)
                   Broker redelivers to consumer (or another consumer)`;

export const diagram4 = `Producer → Broker → Consumer → deduplicate by idempotency_key → process → ACK`;

export const diagram5 = `Consumer receives message → Visibility timeout starts (e.g., 30 seconds)
  If processed + acknowledged within timeout → message deleted
  If not acknowledged within timeout → message becomes visible again → redelivered to another consumer`;

export const diagram6 = `Message delivery retry fails N times → Move to DLQ`;

