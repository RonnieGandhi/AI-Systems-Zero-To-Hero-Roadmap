export const diagram1 = `
  Two serving regions plus a witness: traffic, replication, and the failover vote

                               Users
                                 │
                                 ▼
        ┌────────────────────────────────────────────────┐
        │ GeoDNS or anycast edge, TTL about 60 s         │
        │ health probes from 3 vantage points            │
        └──────┬──────────────────────────────────┬──────┘
               │ weight 100                       │ weight 0 (50 if active-active)
               ▼                                  ▼
   ┌───────────────────────┐          ┌───────────────────────┐          ┌───────────────────────┐
   │ Region A: us-east     │          │ Region B: eu-west     │          │ Region C: witness     │
   │ app tier + cells      │          │ app tier, scaled down │          │ tiny footprint        │
   │ DB PRIMARY, epoch = 7 │─ async ─►│ (or full size)        │          │ no user traffic       │
   │ lease held from C     │WAL stream│ DB REPLICA            │          │ holds 1 vote and      │
   │ all writes land here  │          │ lag = RPO exposure    │          │ the epoch counter     │
   └───────────────────────┘          └───────────────────────┘          └───────────────────────┘
               │                                  │                                  │
               └──────────────────────────────────┴──────────────────────────────────┘
                        lease renewals and failover votes, majority = 2 of 3

  RPO = replication lag at the moment A is lost.
  RTO = detect + vote + fence + promote + DNS TTL.`;

export const diagram2 = `
  Failover when Region A is lost: fence BEFORE you promote

  t = 0 s     Region A stops answering (crash or partition, we cannot tell which yet)
  t = 10 s    First probe fails from all 3 vantage points
  t = 30 s    3 consecutive failures: the decision gate opens (automated or human)
  t = 32 s    B asks witness C for a vote, so B + C = 2 of 3 and a majority exists
  t = 35 s    FENCE A: revoke its storage credentials, block it at the network, epoch 7 to 8
  t = 40 s    Promote B's replica to primary with epoch 8 (writes in the lag window are lost)
  t = 45 s    Start scaling B toward full size (a warm standby already runs, and this overlaps what follows)
  t = 50 s    Flip DNS weights to B, and clients drain over the next TTL (60 s)
  t = 110 s   Nearly every client is on B: run smoke tests, then declare DR active

  If A was only partitioned and is still alive:
    A cannot renew its lease with C, so it steps down and stops accepting writes.
    Any stale write it still emits carries epoch 7, and storage rejects it (current epoch is 8).
  Failback later is a planned event: rebuild A as a replica of B first, never flip back blindly.`;

export const diagram3 = `
  Cell-based architecture: a thin router in front of independent full-stack cells

                              Request (tenant_id = 8421)
                                          │
                                          ▼
                     ┌────────────────────────────────────────┐
                     │ Cell router                            │  tenant to cell via a small
                     │ stateless, cached mapping              │  mapping table, not a live lookup
                     └─────┬──────────────┬──────────────┬────┘
                           ▼              ▼              ▼
                     ┌──────────┐   ┌──────────┐   ┌──────────┐
                     │ Cell 1   │   │ Cell 2   │   │ Cell N   │
                     │ app      │   │ app      │   │ app      │
                     │ cache    │   │ cache    │   │ cache    │
                     │ queue    │   │ queue    │   │ queue    │
                     │ database │   │ database │   │ database │
                     └──────────┘   └──────────┘   └──────────┘
                           │ async replica in a second region (the cell's DR pair)
                           ▼
                     ┌──────────┐
                     │ Cell 1'  │   a cell never calls another cell
                     └──────────┘

  A bad deploy or poison request in Cell 2 hurts 1/N of tenants, not all of them.`;
