# Streaming responses, cancellation and client disconnect handling

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A generation can run for a long time, and in that time clients close tabs, mobile networks drop and proxies give up. If the server does not notice, the GPU keeps producing tokens nobody will read while the sequence holds KV memory that queued requests are waiting for. Two things must hold: every request releases its resources exactly once however it ends, and every client can tell whether its stream actually completed.

## Mental model

A stream is a chain of hops: engine, API server, gateway, any proxies and the client. Tokens flow down the chain. Cancellation has to flow back up it, and any hop that swallows the signal leaves everything above it working for nothing. Inside the engine, cancellation is cooperative: it takes effect between iterations, not in the middle of a forward pass.

## How it works

### The wire format

HTTP APIs for generation usually use server-sent events. Each event is one or more `data:` lines followed by a blank line. OpenAI-compatible APIs end the stream with a `[DONE]` sentinel.

```http
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache

data: {"id":"r-81","choices":[{"delta":{"content":"The"}}]}

data: {"id":"r-81","choices":[{"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

The status line is sent before generation finishes, so a later failure cannot change it. Errors have to travel as events, and clients must treat a stream that stops without a finish reason as incomplete. gRPC server streaming handles this with a final status in trailers and has deadlines and cancellation built into the protocol.

### Keeping the stream a stream

A proxy that buffers responses turns a token stream into one large reply at the end. Disable buffering on these routes, for example with `proxy_buffering off` in nginx or an `X-Accel-Buffering: no` response header, and check that compression middleware flushes per event. Long queue waits and long prefills produce no bytes, so idle timeouts can cut healthy requests. Send periodic SSE comment lines as heartbeats and set each hop's timeout above the longest expected silence.

### Detecting that the client has gone

A server does not always learn about a disconnect by itself. Over HTTP/1.1 it finds out when a read or write on the connection fails, which may be only at the next write. HTTP/2 and gRPC can reset a single stream explicitly. A network path that dies silently sends no close at all, and writes can keep succeeding into kernel buffers for a long time, so a deadline and a bounded output buffer are still needed. Frameworks surface disconnects differently, so test it: closing a real socket is the only proof that your stack reports it.

### Propagating cancellation

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant A as API server
    participant E as Engine loop
    C->>G: generation request, streaming
    G->>A: forward with deadline
    A->>E: submit request id
    E-->>A: token deltas
    A-->>G: events
    G-->>C: events, unbuffered
    C--xG: connection closed
    G->>A: cancel upstream call
    A->>E: abort request id
    E->>E: drop at next step boundary
    E->>E: free KV blocks, record usage
```

The handler should abort on every exit path, not just the ones it expects:

```python
async def stream(request, engine):
    handle = engine.submit(request)
    loop = asyncio.get_running_loop()
    deadline = loop.time() + request.timeout_s
    try:
        while True:
            remaining = deadline - loop.time()
            delta = await asyncio.wait_for(handle.next_delta(), timeout=remaining)
            if delta is None:
                break
            yield sse(delta)
        yield "data: [DONE]\n\n"
    except asyncio.TimeoutError:
        yield sse({"error": {"type": "deadline_exceeded"}})
    finally:
        engine.abort(handle.id)   # idempotent, a no-op after normal completion
```

The `finally` block runs only if something closes or cancels the generator, so confirm your framework does that on disconnect. Aborting must cover all states: a queued request is removed before it is ever admitted, a running one is dropped at the next iteration, and a finished one is ignored. Cached prefix blocks may be kept for reuse, but the sequence's ownership of them must be released.

Propagate a **deadline** rather than independent timeouts per hop, so that no layer keeps working after the caller has stopped waiting. The engine should enforce it too, because the handler above checks it only while waiting for the next delta, not while a reader has stopped pulling.

### Slow consumers

The engine step loop must never block on one client's socket. Give each request a bounded output buffer between the engine and the network writer. When it fills, coalesce several deltas into one event, and abort the request if the client still does not drain it.

### Retries and resumption

A reconnecting client cannot resume a generation unless someone kept the output. Either hold a short-lived replay buffer keyed by request id, or have the client start again and accept that the new answer may differ. Retried requests should carry an idempotency key, so a server that records it can attach them to work still running or kept instead of starting a second copy. Tokens produced before a cancellation still belong in usage records. Application-level side effects are covered in [retries, timeouts and recovery](../../applied-ai-and-agent-engineering/09-04-deadlines-retries-degraded-modes/README.md).

## Worked example

[SIMULATED] The cost of not cancelling. Assume 20 requests per second, each producing 500 tokens at 25 tokens/s, so 20 s of generation. Assume 10% of clients leave after 1 s.

```text
running sequences if all run to completion = 20 x 20          = 400
abandoned requests per second              = 20 x 0.10        = 2
time each keeps running for nobody         = 20 - 1           = 19 s
sequences generating for nobody            = 2 x 19           = 38
share of running capacity wasted           = 38 / 400         = 9.5%
```

That share is also memory, because each of those sequences holds KV blocks.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Server-sent events | Plain HTTP and easy clients | One direction only, errors in-band |
| WebSocket | Messages both ways, explicit cancel | Stateful connections to balance and drain |
| gRPC streaming | Deadlines, cancellation and status built in | Extra support needed for browsers |
| Abort on disconnect | Capacity returns immediately | A reconnecting client starts over |
| Finish and buffer on disconnect | Reconnect can replay | Spends GPU time and needs storage |

Abort by default. Finish and buffer only for expensive jobs where the caller has said it will come back, and then treat them as asynchronous jobs with an identifier rather than as broken streams.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Text arrives all at once | A proxy or middleware is buffering | Timestamps of bytes at each hop | Disable buffering on streaming routes |
| Running requests exceed open connections | Abort not reaching the engine | Engine running count against gateway streams | Abort in `finally`, test with killed clients |
| Free KV blocks never recover | Leak on an error or timeout path | Blocks held by finished request ids | Single release path and periodic reconciliation |
| Long prompts cut off before first token | Idle timeout during prefill | Which hop closed the connection | Heartbeats and longer idle timeouts |
| Clients accept truncated answers | No check for a finish reason | Client parsing logic | Require a terminal event and reason |
| Whole batch stalls intermittently | Step loop blocked writing to a slow client | Step time against socket backlog | Decouple with bounded buffers |

## Build it yourself

Write an SSE server over a fake engine that emits one token per tick and tracks memory blocks per request.

1. Add a client that reads a few events and then closes the socket.
2. Measure the time from close to block release, and fix your code until it is bounded.
3. Inject failures: put a buffering proxy in front, add a client that reads very slowly, and raise an exception midway through generation.
4. After each run, assert that no blocks are held and that each request was released once.

## Check your understanding

1. **Why can a 200 response still be a failed generation?** The status is sent before generation ends, so later errors arrive as events or as a truncated stream.
2. **Why is disconnect detection not automatic?** A silent connection may only reveal itself as dead when the server reads or writes it.
3. **When does an abort take effect in the engine?** At the next iteration boundary for a running sequence, or before admission for a queued one.
4. **Why propagate deadlines instead of per-hop timeouts?** Independent timeouts let lower layers keep working after the caller has given up.
5. **What stops a slow reader from hurting others?** A bounded per-request buffer, so the engine loop never waits on a socket.

## Related topics

- [Anatomy of an inference engine and request execution lifecycle](../03-01-inference-engine-anatomy/README.md)
- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [Replica health, failover and high-availability serving](../06-06-replica-health-failover/README.md)
- [Token-, request-, queue- and model-level metrics](../06-04-serving-metrics/README.md)

## Further reading

- WHATWG HTML Standard, server-sent events.
- RFC 9113, HTTP/2.
- gRPC documentation on deadlines and cancellation.
