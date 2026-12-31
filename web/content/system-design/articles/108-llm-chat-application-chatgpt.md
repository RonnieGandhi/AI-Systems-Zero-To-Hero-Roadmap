A chat app sounds like a messaging system until you notice that each reply costs seconds of GPU time, arrives one token at a time, and comes from a model that remembers nothing. Those three facts shape every box.

> **The answer in 30 seconds.** Store conversations durably. On each turn, rebuild a prompt that fits the model's limit, queue it for a GPU fleet that batches requests token by token, and stream the reply over server-sent events. Every reply has an id, so reconnecting never generates it twice.

## Functional requirements

1. Multi-turn text chat with replies streamed as they are generated.
2. Saved conversations that can be listed, resumed and deleted.
3. Stop a reply midway.
4. Each user sees only their own data.

**Out of scope:** training, images, voice and tool use. Assume you host the model yourself.

**Ask before designing:** do we run the model or call a provider, how long can a conversation get, and is one reply at a time per conversation enough?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Time to first token | p99 under 1.5 s | Streaming and bounded queues |
| Speed after that | 30 to 50 ms per token | A cap on batch size |
| Availability | 99.9% | Spare warm model servers |
| Durability | No saved message lost | The database is the history, not the GPU |
| Cost | GPUs kept busy | Batching and token-based limits |

## Capacity estimates

Take 8,000 new messages a second at peak, each with a 2,000 token prompt and a 500 token reply.

| Estimate | Working | So what |
|---|---|---|
| Output | 8,000 × 500 = 4M tokens/s | At 500 per GPU, about 8,000 GPUs |
| Input | 8,000 × 2,000 = 16M tokens/s | Size separately, it behaves differently |
| Replies in progress | 8,000/s × 500 tokens × 40 ms = 160,000 | 160,000 open streams, about 20 per decode GPU |
| New history | 8,000 × 3 KB × 86,400 = at most about 2 TB a day | A partitioned store |

The GPU rate is an assumption, so say so. **Do not divide all 20 million tokens by the output rate.** Reading a prompt is far faster per token than writing a reply, and mixing them gives an answer several times too big.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Conversation | Owner, title, last activity | User id, newest first |
| Message | Role, text, status | Conversation id + sequence number |
| Generation | One assistant reply, its state and attempt | Generation id |
| Summary | A short form of older turns | Conversation id |
| Stream buffer | Recent chunks for reconnects | Generation id, short lifetime |

```
messages        key (conversation_id, seq)
                role, text, token_count, status, generation_id, model
generations     key generation_id
                conversation_id, user_id, seq, state, attempt, cancel_requested
idempotency     key (user_id, idempotency_key) -> generation_id
user_convs      key (user_id, last_activity_at, conversation_id)
stream:{gen}    Redis stream of chunks, expires after about 10 minutes
```

Use a partitioned store such as DynamoDB, so one conversation is one partition and "last 30 messages" is a single range read. It can also write across keys in one transaction, which Cassandra cannot do across partitions. `user_convs` is a separate copy for the sidebar. The message store is the truth. Anything on a GPU or in Redis can be thrown away.

## API design

```
POST /v1/conversations/{id}/messages    Idempotency-Key
     -> 202 {message_id, generation_id}
GET  /v1/generations/{id}/events        text/event-stream, Last-Event-ID
POST /v1/generations/{id}/cancel
GET  /v1/conversations                  DELETE /v1/conversations/{id}
GET  /v1/conversations/{id}/messages?before=
```

Sending and streaming are separate on purpose. Retrying the `POST` returns the same `generation_id`, and reconnecting the `GET` never starts new work. Every call checks that the conversation belongs to the caller, including the stream and cancel calls that only name a generation.

## High-level design

### Where does the conversation live while you chat?

| | Keep it on one GPU server | Rebuild it from storage each turn |
|---|---|---|
| Speed | No re-reading the history | Re-processes the prompt |
| Server dies | Conversation state is lost | Any server takes the next turn |
| GPU memory | Held while the user types | Freed after each reply |

**My advice:** rebuild it each turn. A user thinks for far longer than the model answers, and GPU memory is your most expensive resource. Then win back speed by **preferring** the server that still has the matching prompt cached. It is a hint, never a requirement.

For streaming, use server-sent events. Output flows one way, and stop is an ordinary request. Use WebSockets if you add live voice.

> Compare in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### Draw this

```board
group blue Request path: client gateway chat router
group green Generation: gpu

client [0,0] white: Chat client | renders tokens
gateway [1,0] white: Gateway | auth and token quotas | owns the stream
chat [2,0] blue: Chat service | builds the prompt | checks ownership
router [3,0] white: Model router | bounded queue | prefers cached prefix | falls back by load
gpu [3,1] green: GPU servers | continuous batching | paged memory
db [2,1] yellow: Message store | by conversation and order
buffer [1,1] purple: Stream buffer | chunks by generation id
safety [2,2] red: Safety checks | on input and output

client -> gateway
gateway -> chat
chat -> router
router -> gpu
chat -> db
gpu ..> buffer
buffer ..> gateway: stream, replay
buffer ..> db
chat -> safety
```

Build it up in this order:

1. **One model server:** send the prompt, stream the reply.
2. **Memory:** save messages and rebuild the prompt each turn.
3. **Load:** a queue and router over many batching GPU servers.
4. **Flaky networks:** generation ids, a replay buffer and cancel.

### One message, end to end

1. The user sends "and what about next year?". The gateway authenticates and reserves tokens from the user's quota.
2. The chat service checks ownership, then writes the user message, a `queued` generation and the idempotency record in one transaction.
3. It loads the recent turns and the summary, counts tokens and builds a prompt that fits.
4. The router queues it for a model server, preferring one that already holds the earlier turns.
5. A GPU worker claims the generation, reads the prompt (prefill), then writes one token at a time (decode).
6. Chunks go to the stream buffer. The gateway reads them and forwards them to the browser.
7. The worker saves the final text, marks the generation `completed` and records the tokens used.
8. Unused quota is returned. A background job updates the summary if the chat has grown.

## Deep dives

### A 300 message conversation does not fit. What do you send?

**The obvious approach** sends the whole history. At 500 tokens a message, 300 messages is 150,000 tokens. It overflows many models, and even where it fits you pay to reread it on every turn. The next obvious fix, "drop the oldest", forgets the user's name and the goal they stated in the first message.

**Instead**, budget the window. The rule: **prompt tokens plus reserved reply tokens must not exceed the model's limit.** Count with the model's own tokeniser and fill in this order:

```
budget = model_limit - reserved_reply           # 16,000 - 1,000 = 15,000
budget -= count(system) + count(new_message)    # - 500 - 200    = 14,300
budget -= count(summary)                        # - 800          = 13,500
for turn in history, newest first:
    if count(turn) > budget: break
    include turn; budget -= count(turn)         # about 27 turns of 500
```

Update the summary in the background, so no user waits for it. Trigger it when unsummarised turns pass a threshold, and record the last `seq` it covers so the builder knows where verbatim history must start. If the summary is behind, send fewer recent turns and accept a gap for one reply.

Retrieving older messages by similarity helps with "what did I say about the budget?", at the cost of another index that must also be deleted with the chat.

**What breaks next:** a summary drops details, and re-summarising summaries drifts. Keep the originals and rebuild from them now and then. A single pasted document larger than the window needs its own answer: reject it with a clear message, or split and retrieve from it.

### How do you serve thousands of users on one model?

A reply has two phases. **Prefill** reads the whole prompt and sets the time to first token. **Decode** writes one token at a time and sets the speed.

**The obvious approach** collects 32 requests, runs them together and returns when all finish. One 2,000 token reply holds 31 finished slots idle, and a new arrival waits for the whole group, which can be over a minute at 40 ms a token.

**Instead**, use **continuous batching**: the server rebuilds the batch after every token step.

```
loop:
    while queue has a request and free KV pages cover it:
        admit it and run its prefill
    run one decode step for every active request
    for r in finished or cancelled:
        free r's pages, emit its last chunk
```

Each active request keeps a **KV cache**, the model's working memory of what it has read, which grows with every token. It usually limits how many users fit. As an illustration, at 0.3 MB a token a 2,500 token conversation holds 0.75 GB, so 30 GB of free GPU memory fits about 40 requests. Allocate it in small pages, as vLLM does, so no memory is stranded in reserved but unused blocks.

Two tensions remain. A bigger batch gives more total throughput and slower tokens for each user, so cap it at your per-token target. And a very long prompt entering the batch stalls everyone's next token, so split its prefill into chunks and interleave them with decoding.

**What breaks next:** replies grow and memory runs out mid-flight. Either admit conservatively, or evict a request and recompute it later. Never let the process crash with out of memory, which kills every reply on that GPU.

> See [LLM Serving](/system-design/technologies/inference-and-agent-runtime).

### The connection drops mid-reply. Then what?

**The obvious approach** ties generation to the HTTP request. The phone goes into a tunnel, the request dies, the app sends the prompt again, and you pay twice for a different answer.

**Instead**, the generation lives on its own, and the stream is only a view of it:

```diagram
queued ----> running ----> completed
  |             |
  |             +--------> cancelled     (Stop, or nobody came back)
  |             |
  |             +--------> failed -----> queued    (retry)
  +--------------------->  cancelled
```

Each chunk has an event id made of the generation id, the attempt number and a counter. On reconnect the browser sends `Last-Event-ID`, the gateway replays later chunks from the buffer and then follows live. Any gateway can do this, because the buffer is shared.

The buffer is short-lived. After it expires, return the saved text from the database. Save partial text every second or so, not every token: at 160,000 streams, that is 160,000 writes a second instead of 4 million.

If nobody comes back within a grace period, cancel the work to free the GPU. **Stop** cancels at once: remove it from the batch at the next token step and save the partial reply marked as cancelled.

**What breaks next:** the buffer is lost. Generation continues and the final text is still saved, so the client polls the message until it completes.

### How do you make sure one reply is generated once, even when servers die?

Three gaps can each produce zero replies or two:

| Gap | Obvious result | What closes it |
|---|---|---|
| Client retries the `POST` | Two replies | Unique `(user_id, key)` returns the first `generation_id` |
| Chat service dies after writing, before queueing | Stuck on "thinking" | A sweeper requeues old `queued` or silent `running` generations |
| Worker stalls, a second worker takes over | Both write the reply | An attempt number checked on every write |

The queue can deliver a job twice, so a worker does not trust it. It **claims** the generation:

```
claim:  set state='running', attempt = attempt+1, heartbeat=now
        where generation_id = :g
          and (state = 'queued'
               or (state = 'running' and heartbeat < now - 15 s))

save:   set text = :text, heartbeat = now
        where generation_id = :g and attempt = :mine and state = 'running'
```

The second condition is what protects you. A worker frozen for 30 seconds wakes up, tries to save and changes nothing, because the attempt has moved on. Stop sets `cancel_requested`. The worker reads it, saves the partial text and moves the state to `cancelled`, and the sweeper does the same if the worker has vanished.

This gives you one **stored** reply, not one GPU run. A replaced attempt may have spent tokens that nobody sees.

**What breaks next:** a new attempt can produce different words. When the attempt number in the stream rises, the client clears the partial text and starts again, and it ignores late chunks from a lower attempt. Never splice two attempts together. Cap attempts, or a prompt that crashes the model will take down server after server.

> The pattern: [Idempotency and Effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What do you do when GPUs run out?

**The obvious approach** is autoscaling. A new GPU server takes minutes to start and load tens of gigabytes of weights, and there may be no spare GPUs to rent. A spike is over, or has timed everyone out, before help arrives.

**Instead**, control what gets in:

- **Limit by tokens**, not requests. One long prompt can cost as much as fifty short ones. Reserve prompt plus maximum reply from the user's bucket at the start and refund the rest at the end.
- **Bound the queue.** If the expected wait is beyond your first-token target, say "busy" now instead of after 30 seconds. A queued request costs nothing and a half-served one costs GPU time.
- **Order by tier,** and drop queued requests whose client has gone.
- **Route simple work** to a smaller model.
- **Shed optional work** first, such as titles and summaries.

Watch queue wait and KV memory in use, not only GPU utilisation. A GPU can read 100% busy while there is room for ten more requests, or for none.

> More in [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| GPU server dies | The reply pauses, then restarts | Heartbeat expires, another worker claims with a new attempt |
| Gateway dies | A brief reconnect | Resume from the buffer on any gateway |
| Stream buffer lost | No live typing for a moment | Poll the saved message |
| Message store slow | Sending fails or is slow | Refuse new turns rather than generate replies you cannot save |
| Summary job fails | Older details missing | Send recent turns, retry later |
| Safety service down | Depends on policy | Fail closed for input checks, and say so |
| Region lost | Recent messages may be missing | Serve from the replica and state the recovery point |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Rebuild context each turn | Any server can answer | Repeated prompt processing |
| Larger batches | Cheaper tokens | Slower replies per user |
| Prefer the cached server | Faster first token | Possible hot spots |
| Summaries | Long chats stay affordable | Lost detail |
| Self-hosted models | Control and cost at high use | A GPU fleet to run |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The model remembers the chat" | The server resends the context every turn |
| "We use WebSockets for streaming" | One-way output fits server-sent events |
| "Rate limit requests per minute" | Budget tokens, which track GPU cost |
| "Autoscale the GPUs when busy" | Keep warm spare capacity and queue |
| "On reconnect, send the prompt again" | Resume the same generation by id |
| "The queue delivers each job exactly once" | Workers claim with an attempt number |

**How deep to go:** with one to two years of experience, streaming, saved history and fitting the context window make a strong answer. Senior candidates are expected to explain prefill and decode, batching and overload.

## 60-second recall

- **Turn:** save message, build prompt, route, generate, stream, save.
- **Model:** remembers nothing between turns.
- **Budget:** prompt plus reply must fit the limit.
- **GPU:** prefill then decode, continuous batching, KV cache is the limit.
- **Stream:** server-sent events with resumable ids.
- **Numbers:** 4M output tokens/s, roughly 8,000 GPUs for decode.
- **Line to remember:** one reply, one generation id.

:::depth Senior | Message order and two open tabs | Someone has to hand out the next number.
Two tabs send at once. If both read "last message is 41" and write 42, one is lost. Make the insert conditional on 42 not existing, and let the loser retry with 43. Or keep a counter on the conversation and increment it atomically, which is simpler to reason about and leaves gaps if a later write fails.

Then decide what two simultaneous turns mean. The simplest rule is one active generation per conversation: the send sets `active_generation` on the conversation only if it is empty, and the second tab gets a 409 and shows the reply already in progress. Clear the field when the generation ends, and let the sweeper clear it if the worker vanished.

Editing an earlier message or pressing "regenerate" creates a branch. If you support it, give each message a `parent_id`. The visible chat is then the path from the newest leaf back to the root, and the context builder walks that path instead of reading a flat range.
:::

:::depth Senior | Checking output that is already on screen | Streaming and moderation pull against each other.
Input checks run before generation. Output is harder, because tokens reach the user as they are made. You have three options:

- Check the whole reply first, which destroys streaming.
- Check small windows and hold a few tokens back.
- Stream and retract afterwards, which means the user already saw it.

A window of 50 tokens at 25 tokens a second delays the screen by about 2 seconds, which is noticeable. A window of 10 delays it by under half a second but gives the classifier less context, so it misses things that only make sense across sentences. Many designs run a fast check on short windows and a slower one on the complete reply.

Choose by risk. A general assistant usually checks in windows and stops the generation on a violation. A product for children may hold back full sentences. State the choice, and record the verdict with the message.
:::

:::depth Senior | Cache reuse without leaking | Shared prefixes are safe only when keyed properly.
Many requests start with the same system instructions, and a later turn repeats all the earlier ones. A server that keeps those KV pages can skip that part of prefill. If 1,800 of 2,000 prompt tokens are cached, it processes 200, and time to first token falls accordingly. The saving depends entirely on your traffic, so measure the hit rate.

Key reuse on the exact tokens and the model version. A timestamp at the top of the system prompt destroys it, because everything after the first changed token must be reprocessed. Put stable text first and changing text last.

The router can hash the first few thousand tokens to pick a server, with a load limit that spills to another when that one is busy. Spread a very popular prefix over several servers, or affinity turns into a hot spot. Consider isolating caches per organisation, since response timing can reveal whether someone else sent the same text.
:::

:::depth Senior | More tokens from the same GPU | Each trick buys throughput with quality, memory or complexity.
At thousands of GPUs, a 20% gain is a large bill saved. The usual levers:

**Quantisation** stores weights in 8 or 4 bits instead of 16. Less memory leaves more room for KV cache, so more requests fit. Quality can drop, so compare on your own evaluation set before shipping.

**Speculative decoding** has a small model guess several tokens, which the large model checks in one step. When guesses are usually right, replies get faster. When the batch is already full, the extra work can reduce total throughput.

**Separate prefill and decode servers** stop long prompts from stalling token output, at the price of moving KV caches between machines.

Do not quote a speed-up you have not measured. Gains depend on the model, the prompt and reply lengths and the batch size. Benchmark with your real length distribution, and report tokens per second at the latency target, not peak throughput.
:::

:::depth Staff | Regions, deletion and model upgrades | State you can rebuild, state you cannot.
Give each user a home region and replicate history asynchronously. Losing a region can lose the latest messages, so state that recovery point. GPU caches are not replicated at all. They rebuild, which means the first turns after failover are slower and the surviving region needs spare capacity for the extra users.

Deleting a conversation must reach messages, summaries, search indexes, stream buffers, evaluation samples and logs. Hide it immediately, record a deletion job, and purge each store until all report done. A running generation for that chat is cancelled first, or it writes a reply into a deleted conversation.

Roll a new model out as a separate pool behind the router, send it a small share of conversations, compare quality, refusals and latency, then shift. Keep the old pool until you are sure. Record the model version on every reply, so a complaint can be traced, and recount tokens if the tokeniser changed.
:::
