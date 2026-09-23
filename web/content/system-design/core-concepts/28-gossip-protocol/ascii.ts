export const diagram1 = `
  Gossip epidemic spread (membership / state versions)

  Round 0:  Node A learns {Node E joined}
            ┌──────────┐
            │  Node A  │──gossip──►┌──────────┐
            └──────────┘           │  Node B  │
                                   └────┬─────┘
  Round 1:                            gossip
            ┌──────────┐                  ▼
            │  Node C  │◄──gossip──┌──────────┐
            └──────────┘           │  Node D  │
                                   └──────────┘
  Round 2:  All nodes converge — O(log N) rounds for cluster of N peers

  Phi accrual failure detector (heartbeat delay → suspicion score):
  Normal:    ─[pulse]──[pulse]──[pulse]──►  phi ≈ 0  (healthy)
  Delayed:   ─[pulse]──────────[late]────►  phi rises → SUSPECT → DEAD at threshold`;
