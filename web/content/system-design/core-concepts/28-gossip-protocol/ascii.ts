export const diagram1 = `Node A gossips to Node B → no response
  → Node A marks Node B as "suspect"
  → Node A gossips "B is suspect" to others
  → Other nodes confirm B is unreachable → B marked "down"

Phi Accrual: instead of binary alive/dead, calculate suspicion level:
  φ = -log₁₀(probability that heartbeat is late)
  φ=1 → 10% chance of false positive (alive but mistaking)
  φ=3 → 0.1% chance
  → Configurable threshold`;

