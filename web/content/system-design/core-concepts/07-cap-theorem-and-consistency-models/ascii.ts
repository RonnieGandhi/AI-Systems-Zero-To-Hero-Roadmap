export const diagram1 = `N = total replicas
W = write quorum (must acknowledge write)
R = read quorum (must respond to read)

If R + W > N → strong consistency (overlapping quorums guarantee latest value)
If R + W ≤ N → eventual consistency (quorums may not overlap)`;

