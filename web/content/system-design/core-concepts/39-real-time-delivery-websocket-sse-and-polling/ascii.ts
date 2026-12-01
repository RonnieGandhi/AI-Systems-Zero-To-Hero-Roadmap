export const diagram1 = `
  Four ways to move a server event to a client (time flows downward, C = client, S = server)

  Short polling                Long polling                 Server-Sent Events           WebSocket
  ──────────────────────────   ──────────────────────────   ──────────────────────────   ──────────────────────────
  C ─ GET ───────► S           C ─ GET ───────► S           C ─ GET ───────► S           C ─ Upgrade ────► S
  C ◄─ 200 empty ─ S             (S holds it open)          C ◄─ 200 stream ─ S          C ◄─ 101 ──────── S
    wait T seconds                      .                     stream stays open            socket stays open
  C ─ GET ───────► S                    .                            .                            .
  C ◄─ 200 empty ─ S                    .                            .                            .
    wait T seconds               event E happens              event E happens              event E happens
  C ─ GET ───────► S           C ◄─ 200 + E ──── S          C ◄─ data: E ──── S          C ◄─ frame E ──── S
  C ◄─ 200 + E ─── S           C ─ GET (again) ─► S           (same stream)              C ─ frame ──────► S
                                 (S holds it open)                                         full duplex

  Delay: 0 to T s, avg T/2     Delay: one-way latency       Delay: one-way latency       Delay: one-way latency
  Cost: one request per T s    Cost: one request per event  Cost: one open stream        Cost: one open socket`;

export const diagram2 = `
  Send, route and deliver: a message from A reaches B through the gateway that holds B's socket

    Sender A           Gateway G1          Message Svc         Session map         Gateway G2           Device B
        │                   │                   │                   │                   │                   │
        ├───── 1 frame ────►┤                   │                   │                   │                   │
        │                   ├──── 2 append ────►┤                   │                   │                   │
        │                   │                   │ seq=118, log it   │                   │                   │
        │                   ├◄─ 3 durable ok ───┤                   │                   │                   │
        ├◄─ 4 ack seq=118 ──┤                   │                   │                   │                   │
        │                   ├───────────────────┼ 5 who has B? ────►┤                   │                   │
        │                   ├◄──────────────────┼────── G2 ─────────┤                   │                   │
        │                   ├───────────────────┼─ 6 PUBLISH gw:G2 ─┼──────────────────►┤                   │
        │                   │                   │                   │                   ├─── 7 frame 118 ──►┤
        │                   │                   │                   │                   ├◄─── 8 ack 118 ────┤
        │                   │                   │                   │                   │                   │

  Setup: when B connected, G2 wrote user B -> G2 into the session map with a TTL that every heartbeat refreshes.
  If step 5 finds no live session for B, or no ack arrives: G1 ──► push queue ──► APNs / FCM.
  B wakes, reconnects to any gateway and sends resume {last_seq}. The log, not the push, carries the message.`;

export const diagram3 = `
  Reconnect and resume: subscribe first, replay the gap, drain the live buffer, dedupe by seq

       Client                        Gateway                     Stream log                     Live bus
          │                             │                             │                             │
          │ last applied seq = 100      │                             │                             │
          ├───── 1 connect + auth ─────►┤                             │                             │
          ├── 2 resume {stream, 100} ──►┤                             │                             │
          │                             ├───────────── 3 subscribe, buffer live frames ────────────►┤
          │                             ├───── 4 read seq > 100 ─────►┤                             │
          │                             ├◄───── 5 seq 101..105 ───────┤                             │
          ├◄──── 6 replay 101..105 ─────┤                             │                             │
          │                             ├◄────────────── 7 live 105, 106 (buffered) ────────────────┤
          ├◄──── 8 drain 105, 106 ──────┤                             │                             │
          │ drop dup 105, apply 106     │                             │                             │
          │                             ├◄────────────────── 9 live 107, 108 ... ───────────────────┤
          ├◄──── 10 push 107, 108 ──────┤                             │                             │
          ├── 11 ack 108 (cumulative) ─►┤                             │                             │
          │                             │                             │                             │

  If seq 100 is older than the log retains: step 5 becomes resync_required, and the client fetches a full snapshot.`;
