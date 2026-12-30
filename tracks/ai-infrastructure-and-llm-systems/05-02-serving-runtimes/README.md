# Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Two runtimes can load the same weights and behave very differently under your traffic. They differ in how they schedule, how they allocate KV memory, what they require before they can start and how they interpret a request. A choice made from someone else's headline benchmark often fails on your own prompt mix, so the job is to know which properties differ and test those.

## Mental model

An LLM runtime is a stack: an API front end, tokenisation and chat templating, a scheduler, a KV memory manager and an execution backend that runs kernels across GPUs. vLLM, SGLang and TensorRT-LLM each provide that stack for LLMs. **Triton Inference Server** is a different layer. It is a general model server that hosts backends, including LLM engines, behind one protocol and one model repository.

So the four names are not interchangeable options. The real questions are which engine executes your model and what, if anything, sits in front of it.

A naming trap: OpenAI's Triton is a language for writing GPU kernels, used inside several runtimes. It has nothing to do with Triton Inference Server.

## How it works

### The common skeleton

```mermaid
flowchart LR
    C["Client or gateway"]
    subgraph rt["Runtime process group"]
        A["API front end<br/>(template, tokenizer)"]
        S["Scheduler<br/>(admission, batching)"]
        M["KV memory manager<br/>(blocks, prefix reuse)"]
        X["Execution backend<br/>(kernels, parallelism)"]
    end
    G["GPUs"]
    C -->|"messages"| A
    A -->|"token ids"| S
    S <--> M
    S -->|"one step"| X
    X --> G
    X -->|"sampled tokens"| S
    S -->|"token ids"| A
    A -->|"text stream"| C
    M -.->|"no free blocks, preempt"| S
```

[Continuous batching](../03-03-continuous-batching/README.md) and paged KV allocation are now common across the LLM engines, so differences lie in policy and in what each engine optimises hardest.

### vLLM

vLLM introduced PagedAttention, which stores each sequence's KV cache in fixed-size blocks so memory is allocated as sequences grow. Around it are iteration-level scheduling, chunked prefill, automatic prefix caching, tensor parallelism, several quantisation formats, multi-adapter LoRA serving and an OpenAI-compatible HTTP server. Recent versions separate the API front end from the engine core loop into different processes.

The settings that shape capacity are `--max-model-len`, `--max-num-seqs`, `--tensor-parallel-size` and `--gpu-memory-utilization`. The last is the share of GPU memory the engine may claim. After weights load, what remains of that share largely decides how many KV blocks exist. Defaults and flag behaviour change between releases, so pin the version and record the full launch command with each deployment.

### SGLang

SGLang's distinctive idea is **RadixAttention**: KV cache entries are indexed by a radix tree over token sequences and kept after a request finishes, with eviction when memory is needed. A later request that shares a prefix reuses whatever part is still cached, including branches of a multi-call program. SGLang also provides a frontend language for programs that make several constrained calls, and accelerates structured output by compiling constraints into a state machine that can skip over tokens whose value is already forced. It serves an OpenAI-compatible API too, so you can use it without the frontend language.

It tends to suit workloads with long shared prefixes, such as agents with large system prompts, few-shot templates and multi-turn chat. [Prefix caching](../03-06-prefix-caching/README.md) covers the internals.

### TensorRT-LLM

TensorRT-LLM is NVIDIA's library for LLM inference on NVIDIA GPUs, with tuned kernels, FP8 and lower-precision paths, paged KV cache and continuous batching, which it calls in-flight batching. In its classic workflow you build an **engine** ahead of time from a checkpoint. The build fixes the target GPU architecture, precision, parallelism layout and limits such as maximum batch size and sequence length. That makes the engine an artefact in its own right, which must be rebuilt and requalified when any of those change. Newer releases also offer a PyTorch-based path without that step, so check which path your version and model use.

### Triton Inference Server

Triton serves models from a repository of directories, each with a `config.pbtxt` and numbered version folders. Backends execute them: TensorRT, ONNX Runtime, PyTorch, Python and LLM engines such as TensorRT-LLM or vLLM. It adds HTTP and gRPC endpoints, metrics, dynamic batching and ensembles that chain models.

```mermaid
flowchart LR
    C["Client"] -->|"HTTP or gRPC"| T["Triton server"]
    R[("Model repository")] -->|"load versions"| T
    T --> P["Python backend<br/>(pre and post processing)"]
    T --> O["ONNX or TensorRT backend<br/>(embedder, classifier)"]
    T --> L["LLM engine backend<br/>(own iteration scheduler)"]
    L -.->|"engine error, request fails"| T
```

Triton's own dynamic batcher groups whole requests, which suits classifiers and embedders. For generation the LLM backend schedules per iteration and Triton acts as the front end. It earns its place when one team serves several model types, and adds little when you serve a single LLM.

### What does not port

An "OpenAI-compatible" endpoint is a similar shape, not identical behaviour. Expect differences in chat template handling, sampling parameter defaults, stop sequence matching, tool-call parsing, structured output options, supported quantisation and adapter formats, token usage reporting and metric names. Put a thin adapter in your [gateway](../05-01-serving-control-and-data-plane/README.md) and keep a contract test suite that runs against every runtime you deploy.

## Worked example

A comparison is only useful if the client measures what users feel. This probe records time to first content and the gaps between chunks against a streaming chat endpoint.

```python
import json, time, requests

def probe(base_url, model, prompt, max_tokens=200):
    start, stamps, usage = time.perf_counter(), [], {}
    body = {"model": model, "stream": True, "max_tokens": max_tokens,
            "stream_options": {"include_usage": True},
            "messages": [{"role": "user", "content": prompt}]}
    with requests.post(f"{base_url}/v1/chat/completions", json=body,
                       stream=True, timeout=120) as response:
        response.raise_for_status()
        for line in response.iter_lines():
            if not line.startswith(b"data: ") or line == b"data: [DONE]":
                continue
            chunk = json.loads(line[6:])
            usage = chunk.get("usage") or usage
            choices = chunk.get("choices") or []
            if choices and choices[0].get("delta", {}).get("content"):
                stamps.append(time.perf_counter())
    return {"ttft": stamps[0] - start if stamps else None,
            "gaps": [b - a for a, b in zip(stamps, stamps[1:])],
            "completion_tokens": usage.get("completion_tokens")}
```

A chunk is not necessarily one token, because engines may emit several at once, for instance with speculative decoding. Divide decode time by the reported completion token count when you need per-token figures. OpenAI-style streaming reports that count only when asked, so confirm that each runtime honours `stream_options`. Drive the probe with a replayed arrival trace, not a fixed number of looping clients, or a slow server will quietly reduce its own load.

## Trade-offs

| Runtime | Strongest fit | What you accept |
|---|---|---|
| vLLM | General LLM serving with broad model and hardware support | Fast-moving releases to qualify |
| SGLang | Heavy prefix sharing and structured generation | Verify coverage for your models and hardware |
| TensorRT-LLM | Maximum tuning on NVIDIA GPUs | Vendor lock-in and, in the classic flow, an engine build pipeline |
| Triton Inference Server | Many model types behind one serving layer | An extra layer and its configuration to operate |

Choose by elimination. Remove anything that does not support your hardware, model architecture, precision and required features. Then compare the survivors on a replayed trace of your own prompts at your latency target, and include the operational costs: start-up time, metrics quality, upgrade cadence and how easily you can debug a wrong token.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Out of memory at start-up | Memory share, context length or batch limits too high for the GPU | Weight size against capacity and the launch flags | Lower the limits, shard or quantise |
| Different answers after switching runtime | Chat template, tokenizer or sampling defaults differ | The exact token ids sent to the model | Pin templates and set sampling parameters explicitly |
| Model fails to load after an upgrade | Architecture, config or checkpoint format handling changed | Release notes and the startup log | Pin versions and test upgrades in a staging pool |
| Engine refuses to start on new hardware | Prebuilt engine targets another GPU architecture | Build metadata stored with the artefact | Build one engine per target and record it in the registry |
| Throughput drops after an upgrade | Scheduler or default flag changed | Effective configuration printed at start | Compare configurations, replay the benchmark trace |
| Tool calls arrive as plain text | Parser not matched to the model's format | Raw output before parsing | Configure the parser for that model and add a contract test |

## Build it yourself

Serve one small open-weights model on two runtimes.

1. Send identical token ids with greedy decoding to both and diff the outputs. Small divergences can come from numerics alone, so first confirm the prompts match exactly.
2. Run the probe under a replayed trace with a long shared system prompt, then with no shared prefix.
3. Inject failures: a burst of very long prompts, clients that disconnect mid-stream, and a configured context length that does not fit in memory.
4. Record time to first token, inter-token gaps, errors and how long each process takes to become ready.

## Check your understanding

1. **Why is Triton Inference Server not a direct alternative to vLLM?** Triton is a serving layer that hosts backends. vLLM is an LLM engine and can itself be one of those backends.
2. **What does RadixAttention add over per-request KV caching?** It indexes cached prefixes in a tree and keeps them after requests finish, so later requests reuse shared parts.
3. **Why is a prebuilt TensorRT-LLM engine a separate artefact?** It is tied to a GPU architecture, precision, parallelism layout and size limits, so it has its own build, version and qualification.
4. **Why can two compatible APIs still give different results?** They may apply different templates and defaults, so the model receives different tokens or samples differently.
5. **Why replay an arrival trace instead of running fixed concurrency?** Fixed concurrency slows its own arrival rate when the server slows, which hides queueing.

## Related topics

- [Anatomy of an inference engine and request execution lifecycle](../03-01-inference-engine-anatomy/README.md)
- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)
- [Prefix caching and shared-context reuse](../03-06-prefix-caching/README.md)
- [Model-serving architecture: control plane and data plane](../05-01-serving-control-and-data-plane/README.md)
- [Model rollout, rollback and compatibility management](../05-08-rollout-and-rollback/README.md)

## Further reading

- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
- Zheng et al., "SGLang: Efficient Execution of Structured Language Model Programs", NeurIPS 2024.
- NVIDIA TensorRT-LLM documentation.
- NVIDIA Triton Inference Server documentation.
