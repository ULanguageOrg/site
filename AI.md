# AI in U — Inference, Training, Optimization, and Cache Management

U compiles ML pipelines to native binaries and WebAssembly. No Python, no pip, no CUDA toolkit. One language for data loading, model inference, training, adaptation, and deployment — with a compiler that proves what the resulting binary can and cannot do.

Last verified 2026-09-30. Claims below are marked **verified** (a test asserts it), **implemented** (code exists and runs, no conformance test), or **planned**.

## How it fits together

U is a language that transpiles to C. The ML work lives in the C runtime as a set of single-purpose headers that U code calls through `import`. There is no separate ML framework to install: the tensor ops, the transformer forward pass, the loaders, and the caches are part of the runtime the compiler links against.

```
U source  →  u2c (Python compiler)  →  C  →  gcc  →  native binary + .u.meta
                                       ↑
                              runtime/*.h  (50k lines, 54 headers)
                              runtime/ml/*.h (16.5k lines, 33 files)
```

The `.u.meta` section of the binary records the capability surface the compiler proved. A runner compiled with no `Network` capability provably cannot exfiltrate a prompt — the capability does not exist in the emitted code, so there is no sandbox to escape. Neither vLLM nor llama.cpp can make that claim.

One structural fact to know before reading further, because it explains the shape of the roadmap. **There are two inference paths.** The R64 path (`UTensor`, `double`) carries LoRA, steering vectors, soft prompts, a Q8 KV cache, KV grafting and ONNX weight extraction. The F32 path (`UTensorF32`, quantized matmul) carries all the performance work — SIMD dispatch, flash attention, the thread pool, batch prefill, the prefix cache, the diffusion caches — and uses none of those features. Most remaining work is porting between them rather than writing anything new. `docs/INFERENCE_PLAN.md` has the inventory.

## The `u` keyword — AI writes code, the compiler verifies it

The `u` prefix on a function means the LLM generates the body. The human writes the signature, types, modifiers and intent comments. The compiler sends that context to a model, receives a body, type-checks it against the declared signature and modifiers, and compiles it.

```
/// Calculate the nth Fibonacci number recursively.
u f fibonacci(nth: I) -> I

f main() -> I
    result = fibonacci(10)
    r => result
```

`u2c --ai=anthropic` generates the body, caches it in `.gen.u`, injects it, type-checks, compiles, and the binary prints 55. **Verified.**

Remove the `u` and the generated body inlines into your source, frozen. The AI never touches it again. The point is that a generated body still has to satisfy the capability modifiers the human declared — an LLM cannot quietly add a network call to a function declared `-E`.

## Inference

### Model formats and what actually loads

| Format | Status | Notes |
| --- | --- | --- |
| GGUF — F32, F16, BF16 | **verified** | Conformance-tested against the official `gguf` package |
| GGUF — Q4_0, Q8_0 | **verified** | Fixed 2026-09-30; see the correction below |
| GGUF — K-quants (Q4_K, Q6_K, Q5_K, Q3_K, Q2_K) | **planned** | The ecosystem default. First item in the plan |
| GGUF — I-quants (IQ1–IQ4) | **planned** | Nine types, low-bit |
| safetensors — F16/BF16/F32/F64 | **implemented** | Loader exists; needs both RoPE conventions |
| ONNX — weight extraction | **implemented** | `u_onnx_parse`, a hand-written protobuf initializer reader. Not a graph executor and will not become one |
| BitNet ternary | **implemented** | float → 2-bit ternary, add/sub matmul, no float multiply |

The engine dequantizes 5 of the 34 GGML tensor types. That is the single biggest gap in model coverage, and it is why K-quants lead the roadmap: most published GGUF repos default to `Q4_K_M`, which also mixes in Q6_K.

**A correction to earlier versions of this document.** Previous text claimed Q4_0 and Q8_0 "results match the dequant-then-multiply path exactly." That was false until 2026-09-30. Q4_0 read nibbles as interleaved where GGUF splits them — byte *j* holds weights *j* and *j+16*, not *2j* and *2j+1* — putting 221 of 256 weights in the wrong position, and a matvec returned −34.14 against a reference 19.48. Q8_0 assumed 36-byte blocks with an f32 scale where the format uses 34 bytes with an fp16 scale, desynchronizing every block after the first and producing values near 1e26. Every quantized GGUF file would have produced garbage. Twelve unit tests passed throughout, because none of them read a real file. Both are now conformance-verified against reference vectors from the official `gguf` package.

### Architectures

Llama-class is tested: Llama, Nemotron, Mistral, Qwen. The forward pass is embedding → per layer (RMSNorm → Q/K/V → RoPE → GQA attention with causal mask → KV cache → output projection → residual → RMSNorm → SwiGLU FFN → residual) → final norm → LM head → top-p sampling.

Other architectures (GPT-2, BERT, T5, Mamba) need an architecture-specific forward loop. The ops all exist; the composition differs. `u_gguf_detect_config` currently hard-assumes a causal LLM — it reads `<arch>.embedding_length`, `<arch>.block_count`, `token_embd.weight` and `rope.freq_base` — so a diffusion GGUF fails config detection outright. An architecture dispatch is the second item in the plan.

### Performance, measured

All numbers from a 2-core Xeon at ~5.2 GB/s memory bandwidth. That machine is slow; the **ratios** transfer to other hardware, the absolute figures do not.

| Measurement | Value |
| --- | --- |
| 7B Q4_0 decode, end-to-end | 1.20 tok/s |
| Fraction of memory bandwidth achieved | 86% |
| Q4_0 matmul (4096×4096) | 5.81 GB/s, 20.6 GFLOP/s |
| Q8_0 matmul (4096×4096) | 11.7 GB/s |
| Prefill, batch 256 | 0.94 ms/token |
| Flash attention decode, 512 ctx | 0.91 ms/layer |
| Model load RSS, 59M-param Q4_0 model | 34 MB |

Decode runs at 86% of this machine's memory bandwidth, which means the kernel is close to done. Decode is bandwidth-bound: the engine reads every weight once per token, so 3.79 GB for a 7B Q4_0. Every remaining speedup is either reading fewer bytes (better quantization, Q8/Q4 KV cache) or getting more tokens per byte read (speculative decoding, continuous batching). No amount of kernel tuning moves it.

Two fixes on 2026-09-30 produced the current figures. Vectorizing the Q4_0 nibble unpack — it had been extracting 32 nibbles with scalar loads into `_mm256_setr_ps` — took the matmul from 2.32 to 5.81 GB/s. Hoisting dequantization out of the batch loop, which had been re-dequantizing the entire weight matrix for every token in a batch, took prefill from 8.06 to 0.94 ms/token, a 9× gain that batching had previously bought nothing toward.

Where llama.cpp is still ahead: 5–9% on large-batch prefill, working GPU backends, and architecture coverage. The prefill gap was estimated at 4–8× on the theory that int8 integer dot products were the whole of it; measured, int8 activations closed it to 0.91–0.95× of ggml at large batch, level at batch 8, and ahead at batch 1 (1.45×). K-quants (Q4_K, Q6_K) now load and match the official reference vectors exactly. On decode both engines are bandwidth-bound and reach a similar fraction of peak, so on equal hardware the gap there should be small.

### Memory: the loader fix that made real models possible

The loader used to dequantize every tensor to F32 even when the quantized path never reads those copies. A 3.8 GB 7B Q4_0 model needed roughly 28 GB of RAM to load. Lazy loading — keeping a shape-only descriptor with `data == NULL` for tensors the quantized map supplies — cut a 59M-parameter test model from 310 MB to 34 MB with bit-identical output. For a 20B image model like Qwen-Image-Edit at Q4_0, this is the difference between wanting ~80 GB and mmapping 12 GB.

`u_gguf_set_lazy_quant(0)` forces full F32 materialization when something genuinely needs float weights.

### Diffusion

| Component | Status |
| --- | --- |
| Conv2d (direct + im2col), transposed conv2d | **implemented** |
| GroupNorm, LayerNorm, RMSNorm | **implemented** |
| GELU, SiLU, fused SiLU×gate | **implemented** |
| Cross-attention (tiled online softmax, no causal mask) | **verified** |
| VAE decoder (post-quant conv → mid → 4 up stages → final) | **implemented** |
| Vision encoder / ViT (patch embed, 2D pos embed, blocks) | **implemented** |
| Flash attention | **verified** |
| MMDiT block (joint attention over image + text streams, adaLN) | **planned** |
| Flow-matching / DDIM scheduler | **planned** |
| ControlNet residual branch | **planned** |
| Quantized conv2d / DiT weights | **planned** |

Modern image models are transformers, not convolutional UNets — Flux, SD3 and Qwen-Image are all DiT or MMDiT. That is good news: the bulk of such a model is RMSNorm, QKV projections, attention and MLP, which is the same set the LLM path already runs against the same quantized matmul. The conv2d and VAE code matters only for the VAE, which is a small tail. What stands between the engine and running Qwen-Image-Edit is the MMDiT block and the scheduler, not infrastructure.

Note that `u_conv2d.h` takes `const float*` only, so no quantized image model can run until that changes.

## Training

The autograd tape, optimizers and loss functions are implemented on the R64 path: `u_tape_begin`, `u_tape_record`, `u_tape_backward`, `u_tape_grad`, SGD, SGD+momentum, Adam, LR schedules (cosine, warmup, step decay), gradient clipping by norm and by value, MSE and cross-entropy. An XOR network trains to 4/4 accuracy — **verified**.

```
xx = Tensor.from_data([0,0, 0,1, 1,0, 1,1], [4, 2])
yy = Tensor.from_data([0, 1, 1, 0], [4, 1])
w1 = Tensor.he_normal([8, 2]);  b1 = Tensor.zeros([8])
w2 = Tensor.he_normal([1, 8]);  b2 = Tensor.zeros([1])
adam = NN.adam_new(4, 0.01, 0.9, 0.999, 1e-8, 0.0)

[0..2000].on(epoch => (
    hidden = Tensor.relu(NN.linear(xx, w1, b1))
    pred   = Tensor.sigmoid(NN.linear(hidden, w2, b2))
    loss   = NN.mse_loss(pred, yy)
))
// Result: [0.016, 0.992, 0.993, 0.007]
```

This is real training, at a scale that proves the tape is correct. It is not a competitor to PyTorch for pretraining, and the honest use is fine-tuning, probe training, and computing steering vectors.

### Does the `Q` type help with vanishing gradients?

Short answer: no, and putting it in the training inner loop would be actively unsafe as currently implemented. But there is a genuinely valuable role for it that nobody else's engine can offer, so the instinct is worth redirecting rather than dropping.

**Why it does not help.** Vanishing gradients are a spectral property of the function, not an artifact of the number format. Backpropagating through *n* layers multiplies *n* Jacobians; if their spectral norms sit below 1, the product shrinks geometrically. At ρ = 0.8 and n = 50 the gradient is 0.8^50 ≈ 1.4e-5, and computing that in exact rational arithmetic yields exactly the same tiny number. The gradient really is that small. Exactness does not make it larger.

**Why Q is the wrong shape for small values anyway.** `UQ` is `{ double num; double den; }`, exact while both stay under 2^53 ≈ 9e15. For *representing* a small value, that window is narrower than fp32's dynamic range, not wider. A gradient of 1e-20 is an unremarkable fp32 number; in Q it needs a denominator near 1e20, well past the exact window. Q is built for small integer ratios — which is exactly what makes `Q2` (denominator ≤ 100) right for currency — not for extreme magnitudes.

**Why the chain rule exhausts it fast.** `u_q_mul` is `u_q_new(a.num*b.num, a.den*b.den)`, and `u_q_new` GCD-reduces. That reduction genuinely contains growth when values share factors. Generic gradient values do not share factors, so each multiply roughly doubles the bit length of both fields and three or four multiplies leave the exact window.

**And a bug worth filing.** `u_q_new` computes its GCD by casting both fields to `int64_t` and running Euclid. Above 2^53 a double cannot represent consecutive integers, so the modulus operates on a rounded value, the GCD comes back wrong, and `n/g, d/g` are silently wrong — not merely imprecise. There is no exactness guard anywhere in the Q path. For `Q2` currency work this never fires. For anything that multiplies rationals repeatedly it fires silently. **Recommendation: have `u_q_new` detect |num| or den > 2^53 and either set a flag or collapse to a float, rather than returning a corrupt reduction.**

**What actually prevents vanishing gradients, all of which U already has:** He and Xavier initialization (`Tensor.he_normal`), RMSNorm and LayerNorm, residual connections in the transformer forward pass, Adam's per-parameter normalization, and gradient clipping. If the problem is representational rather than spectral — gradients underflowing to zero — the fix is fp32 master weights with loss scaling, which is what mixed-precision training does, not rationals.

**Where Q genuinely earns its place in the ML path.** Three roles, and the first is the valuable one.

A **gradient-check oracle**. Q is exact for small integer ratios, so a small network's gradients can be computed exactly and compared against the f32 autograd. That is precisely the discipline that caught the Q4_0 nibble bug: an independent exact reference, rather than a test that agrees with the implementation it is testing. U would be able to serve as its own reference implementation, which no other inference engine can do, and it is cheap because the oracle only ever runs on small inputs.

**One-rounding reductions.** Because Q defers division and collapses with a single IEEE division, a dot product or a loss accumulation carried in Q rounds once rather than per term — structurally what Kahan summation buys, but by construction. Useful for the reference path and for measuring how much error the SIMD path accumulates. Subject to the same 2^53 caveat, so it wants the guard first.

**Exact bookkeeping.** Learning-rate schedules, data split ratios, loss weights, token accounting, and `Q2` for billing. Unglamorous, and where it will actually get used.

## Model adaptation

All four mechanisms exist on the R64 path and need porting to F32. Code below reflects the R64 API.

**LoRA hot-swap.** Load a 10–50 MB adapter and apply it per request with no model reload. Applied at runtime as a separate low-rank matmul rather than merged into the base weights — merging into quantized weights would mean dequantize, merge, requantize, and would lose the per-request swap that makes it useful for multi-tenancy.

```
adapter = Safetensors.load("formal-voice-lora.safetensors")
lora = LoRA.load(adapter, 32, 8, 16.0)
logits = llama_forward_lora(tokens, n_tok, model, kv, lora)
```

**Steering vectors.** A direction added to the residual stream, with adjustable strength. `u_steering_compute` implements the standard contrastive method — `mean(positive) − mean(negative)`, normalized. Two changes are needed on the way to F32: the config holds one vector for one layer where practice calls for per-layer vectors injected around 75% of model depth, and there is no hidden-state capture path in the F32 engine to compute the vectors from in the first place.

Published guidance: useful strength sits near λ 0.15, coherence degrades badly past 0.35, and the effect fades after 300–500 tokens — which is the failure that shows up in production rather than in testing.

**Soft prompts.** Per-user tuning at roughly 1 KB, prepending learned embedding vectors ahead of the token embeddings.

**KV cache grafting.** Process a document once, save its KV, graft it into every later conversation. The model "remembers" the document with no re-reading and no RAG chunking.

### Style control comes from Grokers

Grokers already ingests brand guides, websites, design tokens, images and spreadsheets and emits `Safebox/convention` streams: `voice/*` writing rules, `vocabulary` with approved terms, `vocabulary/banned` with prohibited terms and replacements, `style/colors`, `style/fonts`, `style/layout`. Each carries `severity` (mandatory / preferred / optional), `conventionDomain` and `scope`, and `Safebox_Context::enrich()` step 3 already loads them into prompt context filtered by domain.

So the engine should not invent a style format — it should consume convention streams. The design question is which mechanism each convention routes to, and `severity` answers it.

| `severity` | Mechanism | Why |
| --- | --- | --- |
| `mandatory` | Constrained decoding / logit mask | A banned term with a stated replacement is a hard constraint. Prompting asks politely; a logit mask makes the token unreachable |
| `preferred` | Steering vector | Tone is the hard-to-verbalize case steering handles well, and graded strength matches a preference |
| `optional` | Prompt preamble | Cheap, and the prefix cache makes a stable preamble nearly free after the first request |

`vocabulary/banned` is the highest-value, lowest-effort item in the whole style story: a token-id blocklist applied at sampling, built once per convention set, with no training, no contrastive pairs and no hidden-state capture. It is also the only mechanism here that is *guaranteed* rather than probabilistic.

Contrastive pairs for steering come free, because `vocabulary` and `vocabulary/banned` are a positive and negative set by construction — which removes the usual hardest part of building steering vectors, assembling the corpus.

Ordering matters for cache hits: put `conventionDomain: '*'` conventions first and scoped ones last, so the radix tree shares the maximum prefix across dialogs.

## Optimizations

| Optimization | What it does | Status |
| --- | --- | --- |
| SIMD dispatch | AVX2, AVX-512, NEON, scalar fallback, selected at compile time | **verified** on AVX2, scalar, NEON |
| Quantized in-place matmul | Weights stay compressed; no dequantization allocation | **verified** |
| Flash attention | Online softmax tiled over KV in blocks of 64, scores stay in L1/L2 | **verified** |
| Thread pool | Persistent pthreads on a barrier; no per-matmul `pthread_create` | **implemented** |
| Batch prefill | All prompt tokens' projections as one `[N,d]×[d,d]` matmul | **verified** |
| Fused SiLU×gate | One pass instead of two | **implemented** |
| Precomputed RoPE frequencies | Removes `powf` from the hot loop | **implemented** |
| Zero-alloc decode | 11 pre-allocated scratch buffers in `UInferenceContext` | **implemented** |
| O(n log n) top-p sampling | Replaces repeated linear scans | **implemented** |
| Lazy quantized loading | Shape-only descriptors for tensors the quantized map supplies | **verified** |
| WGSL compute shaders | matmul F32/Q4_0/Q8_0, attention, flash attention, conv2d, cross-attention | **implemented** |
| int8 activations + VNNI/AMX | Integer dot products; closes the prefill gap | **planned** |
| Continuous batching | N requests share one weight read per step | **planned** |
| Speculative decoding | One weight read verifies *k* drafted tokens | **planned** |

Two known gaps in the current build. The `#if` chain in `u_simd.h` tests `__AVX2__` first, so on every real x86 the AVX-512 branch is unreachable dead code — and that branch also lacks the quantized matmuls entirely, which is why nobody noticed. And the target CPUs support `avx512_vnni` and `amx_int8`, both completely unused.

## Cache management

This is the part of the engine with no equivalent elsewhere, and the part worth understanding in detail. Everything in this section is **verified** unless marked otherwise.

The governing idea: reuse must be *exact*. A cache that is merely fast is not interesting; a cache that quietly changes results is worse than no cache. Every claim below is tested against a cold path rather than against stored expectations.

### LLM side: the prefix cache

`u_prefix_cache.h` indexes cached KV state by the tokens themselves, so reuse needs no cooperation from the caller. A chat server receives a flat token sequence; the reusable part is whatever prefix happens to match something seen before — a system prompt, a shared few-shot block, the conversation so far.

**Why it is exact.** In a causal transformer the K and V vectors at position *i* depend only on tokens 0..*i*. Two sequences sharing a prefix therefore have bit-identical KV over that prefix. Serving a matched prefix from cache and prefilling only the remainder produces the same logits as a cold run. Tested on a real GGUF model across a three-turn conversation: `max|diff| = 0.000e+00` on every turn.

**Structure.** A radix tree over token IDs with compressed edges, so a 2000-token system prompt is one edge rather than 2000 nodes.

```
root
 └── [system prompt] ──┬── [user turn A] ── [assistant reply A] ...
                       └── [user turn B] ...
```

Each node stores KV for **its own token range only** — `[parent->depth, depth)` — not the whole prefix. Restore walks root→node copying each segment into place. Storage therefore tracks distinct tokens in the tree rather than conversations: ten conversations sharing a system prompt store 100 KB where per-node full prefixes would cost 550 KB. Measured, and exactly the ideal figure.

The layout matches `UInferenceContext`'s flat KV (`[max_seq_len * d_kv]` per layer), so restore is a memcpy per layer per segment with no format conversion. That is deliberately *not* the CoW page representation, which would need a materialization pass on every request.

**How to use it.**

```c
UPrefixNode* node = NULL;
int32_t matched = u_prefix_cache_lookup(cache, tokens, n, &node);
if (node) {
    u_prefix_cache_restore(cache, node, ctx->kv_k_layers, ctx->kv_v_layers);
    u_prefix_cache_release(cache, node);     // unpins; eviction may now take it
}
for (int p = matched; p < n; p++)            // prefill only the remainder
    u_inference_forward_token_ctx(ctx, ...);
u_prefix_cache_insert(cache, tokens, n,
                      (const float* const*)ctx->kv_k_layers,
                      (const float* const*)ctx->kv_v_layers);
```

Lookup pins the node it returns so eviction on another thread cannot free it mid-restore; release unpins. Eviction is LRU over leaves against a byte budget, and interior nodes keep their KV while they have children because a descendant's restore walks through them.

**What it costs and what it saves.** At 7B dimensions a hit costs 0.31 ms/token of memcpy against 428 ms/token to recompute — **1388× cheaper**. Over a 1500-token system prompt and ten turns of 60 tokens: 18,300 tokens prefilled cold against 2,100 cached, with restore overhead at 0.6% of the cached total. Time to first token on turn 10 drops 34×.

**Known limits.** Reuse only works from position 0, because positions differ otherwise — the same document pasted after two different preambles shares nothing. A hit still costs a memcpy; zero-copy via page indirection, as PagedAttention does, would make it free. Eviction is pure LRU where it should be value-weighted by `tokens_saved × hit_frequency / bytes`.

### Diffusion side

A diffusion model is not autoregressive, so the prefix cache has nothing to bite on in the denoising loop — each step rewrites the entire latent and there is no "earlier tokens stay valid" structure. The same *discipline* applies on a different axis: for an LLM, K/V are constant across future tokens because of causality; for diffusion, conditioning is constant across steps because the conditioning does not change.

`u_diffusion_cache.h` exploits that in four ways.

**Cross-attention K/V hoisting.** The text-conditioning K and V are what the image attends *to*; they depend on the prompt and the layer weights, never on the timestep or the latent. Projecting them once instead of once per step removes (n_steps − 1) copies of that work — 95% at 20 steps, 98% at 50. `u_cross_attention_cached` hands the cached pointers to the same kernel the uncached path uses, so the cache cannot change results; measured `max|diff| = 0.0e+00` across 20 steps.

```c
UCrossAttnKV* xkv = u_cross_kv_new(n_layers, n_ctx, n_heads, d_head);
for (int l = 0; l < n_layers; l++)
    u_cross_kv_project(xkv, l, encoder_out, d_enc, wk[l], wv[l]);   // once
for (int step = 0; step < n_steps; step++)                           // many
    for (int l = 0; l < n_layers; l++)
        u_cross_attention_cached(q, xkv, l, out, n_q);
```

**Conditioning cache.** Prompt → encoder output, skipping the text encoder entirely on a repeat. Entries own a copy of the prompt string, so a hash collision is caught by the compare rather than silently serving the wrong conditioning.

**Timestep embeddings.** Sinusoidal, depending only on the timestep and width, so the whole schedule is built once and indexed per step.

**Trajectory cache, with two deliberately separate doors.** `u_traj_resume_exact` keys on everything that determines the trajectory — seed, conditioning, schedule, guidance — so a hit is the latent a full run would have produced. Raising the step count from 30 to 40 hits and computes only the remaining 10. A prompt edit **misses**, which is correct and is tested.

`u_traj_resume_similar` is explicitly approximate: it returns a latent from a trajectory that shares the seed but was produced under different conditioning, for "same image, adjusted prompt." Early steps fix composition, so handing off at 30–50% of the schedule keeps the layout while the new prompt drives the rest. At a 40% handoff it saved 43% of steps. The result is **not** what a cold run with the new prompt would give, and the API makes the caller say so rather than offering it silently from the exact path.

**The change that would make image editing properly fast (planned).** In an MMDiT model each stream has its own QKV projection before joint attention, so image-stream K/V depend on the image latents and weights and *not on the prompt*. `UCrossAttnKV` currently carries a single `cond_hash`; splitting it into an image key and a text key means a prompt edit invalidates only the text half and the entire image side stays valid — exactly, with no quality compromise. That is strictly better than the trajectory trick, which trades exactness for composition. One caveat to verify: Qwen-Image-Edit's text encoder is a vision-language model, so if it ingests the image jointly the text-side key becomes (prompt, image). The image side is unaffected either way.

Also planned: a VAE encode cache (the encode of an input image depends only on that image, so it survives every prompt change), and CFG batching — running conditional and unconditional as one batch-2 forward halves weight reads per step.

### Which scenarios actually speed up

| Scenario | Mechanism | Effect |
| --- | --- | --- |
| Multi-turn chat with a system prompt | Prefix cache | 34× faster time-to-first-token by turn 10; 88% of tokens reused |
| Many users sharing one system prompt | Prefix cache + radix sharing | Prompt stored once, not per conversation |
| Same document, many questions | KV grafting | Document processed once, grafted into each conversation |
| Branching a conversation | `fork()` | KV copied in RAM in microseconds, ephemeral |
| Resuming a conversation after restart | ZFS-backed KV | Survives reboot; no amnesia |
| Exploring alternatives from one point | ZFS clone | Copy-on-write, instant, durable |
| Rolling back a conversation | ZFS snapshot | Restore a prior state |
| Same prompt, re-rendered at more steps | `u_traj_resume_exact` | Only the additional steps computed |
| Same image, edited prompt | Image-stream K/V split (planned) | Entire image side valid, exactly |
| Same image, edited prompt (today) | `u_traj_resume_similar` | 43% of steps saved, composition held, approximate |
| Repeated prompt across generations | Conditioning cache | Text encoder skipped entirely |
| Any N-step sample | Cross-attention hoisting | 95–98% of conditioning projection removed |

### `fork()` and ZFS — two tiers, and what each is actually for

These serve different needs and the distinction matters.

**`fork()` is for ephemeral branching.** Copying a KV cache via `fork()` takes microseconds and costs nothing until written, because the OS shares pages copy-on-write. Use it to branch a conversation, run a speculative continuation, or isolate a request. It dies with the process.

**ZFS is for durable, branchable state.** KV slots mmap'd from ZFS dataset files mean snapshotting a conversation is `zfs snapshot` and branching one is `zfs clone` — copy-on-write, instant, and persistent across reboots. vLLM and llama.cpp lose every KV cache on restart. System prompts, document memory and conversation state all survive.

**The application-level CoW in `u_kv_cow.h` is finer-grained than either** and is what the engine uses by default. It does copy-on-write at the KV-page level, on the thing that actually diverges, without needing a process per session. `fork()` shares the whole address space at 4 KB granularity and starts diverging on any write anywhere; page-level KV CoW copies only the KV pages two conversations genuinely disagree about.

Two practical notes. Base weights are mmap'd from the model file, so every process mapping the same file already shares physical pages through the page cache — `fork()` adds nothing to weight sharing, only to KV sharing. And OpenZFS has historically double-cached mmap'd files between ARC and the page cache, which for a 12 GB mmap'd model would matter; measure before committing to ZFS for model storage rather than for KV state.

### How they compose for multi-tenant serving

These mechanisms layer, and the layering is what gives the system its operational superpowers. Consider 100 users on one Safebox, all using the same 7B model with the same system prompt, each in their own conversation.

**Layer 0: Weight sharing.** The model file is mmap'd once. Every process, every session, every fork sees the same physical pages through the kernel's page cache. Cost of 100 users sharing one model: zero additional RAM for weights.

**Layer 1: Prefix cache (radix tree).** The system prompt's KV is computed once and stored as one edge in the radix tree. All 100 users match it on lookup. Each user pays only the memcpy to restore it into their session's KV buffer — 0.31 ms/token versus 428 ms/token to recompute. The radix tree stores distinct token sequences, not copies per user.

**Layer 2: `u_kv_cow.h` (page-level CoW).** Once a user's KV diverges from the shared prefix (their first user message), only the pages they write are copied. A 2048-context KV at 7B dimensions is roughly 1 GB; if two users share a 500-token prefix and diverge for 200 tokens, the divergent pages are roughly 100 MB per user, not 1 GB.

**Layer 3: `fork()` for ephemeral work.** A speculative decode, a regeneration, or a "try both options" branch forks the process. The forked child inherits the parent's entire KV state via OS-level CoW in microseconds. When the child exits, its pages are freed. No serialization, no copy, no network hop.

**Layer 4: ZFS for durable state.** Each user's KV can be backed by a ZFS dataset file. `zfs snapshot pool/kv/user42@turn5` freezes the state after turn 5 — if the server restarts, or the user comes back tomorrow, the KV is still there. `zfs clone pool/kv/user42@turn5 pool/kv/user42-branch` creates a durable branch from that point, copy-on-write at the filesystem block level.

**How they compose:**

```
                 mmap'd weights (shared, zero-copy)
                          │
                 prefix cache (radix tree)
                 ┌────────┴────────┐
           [system prompt KV]    [other prefix]
            ┌──────┼──────┐
         user A  user B  user C    ← page-level KV CoW
           │
     fork() ──► speculative child  ← ephemeral OS-level CoW
           │
     ZFS dataset ──► snapshot      ← durable, survives reboot
                  ──► clone        ← durable branch
```

The key insight: each layer handles a different axis of sharing. Weights share across all users (mmap). Prefix KV shares across users with the same prompt prefix (radix tree). Divergent KV shares at page granularity (CoW). Ephemeral branches share via `fork()`. Durable branches share via ZFS clones. No single mechanism covers all five; the composition does.

**What this means operationally.** A Safebox serving 100 concurrent users on a 7B model at 2048 context needs roughly 4 GB for weights + 100 × (divergent KV pages) instead of 100 × (4 GB weights + 1 GB KV). With a shared system prompt covering 500 of 2048 positions, the KV overhead per user is roughly 75% of a full KV — still substantial, but the prefix cache eliminates 500 tokens of prefill per request, and `fork()` makes branching free. On restart, ZFS-backed users resume without re-prefilling anything. No other inference engine offers this combination.

### Cache breakpoint protocol

The runner implements a cache breakpoint protocol compatible with Anthropic's API and the Safebots/LLM.js five-block prompt discipline, with unlimited breakpoints where Anthropic's API allows four.

| Provider | Cache mechanism | U equivalent |
| --- | --- | --- |
| Anthropic | `cache_control` on content blocks, max 4 breakpoints | Unlimited breakpoints, per-bot tenant isolation, LRU eviction |
| OpenAI | Automatic prefix detection, no explicit control | Explicit prefix hashes — deterministic hits, no guessing |
| U runner | KV snapshots on ZFS, `fork()`-shared across sessions | Survives restarts, branchable, graftable |

Each breakpoint saves a KV snapshot. On the next call the runner checks prefix hashes deepest-first; the deepest match gives the most cached tokens, and only the suffix after it runs through the model.

A property worth noting for anything that regenerates prompts from stored rules: because the prefix cache keys on the **token sequence** rather than on an identifier, invalidation is free and correct. When Grokers re-ingests a brand guide and posts `Streams/changed`, the convention text changes, the preamble tokens change, and the cache misses exactly when it should — while hitting for every request where the conventions are unchanged. No invalidation logic is required on the engine side.

## U vs. vLLM vs. llama.cpp

| | **U** | **vLLM** | **llama.cpp** |
| - | --- | --- | --- |
| Weight formats | GGUF + safetensors + ONNX weights + BitNet | safetensors | GGUF |
| Quantization | Q4_0, Q8_0, BitNet (K-quants planned) | AWQ, GPTQ, FP8 | Q2–Q8, IQ, BitNet |
| GPU | WGSL shaders written, host dispatch implemented | CUDA, ROCm | CUDA, Metal, Vulkan |
| Multi-user | `fork()` CoW — OS-level isolation | Internal batching, shared process | Server mode, shared process |
| KV cache | Page-level CoW, ZFS-backed, persistent, forkable | In-process, volatile | In-process, volatile |
| Prefix reuse | Radix tree over tokens, exact, automatic | PagedAttention + prefix caching | Partial |
| Diffusion caching | Cross-attn hoist + conditioning + trajectory | None | None |
| Adapters | LoRA hot-swap per request | LoRA, restart required | LoRA, restart required |
| Training | Autograd + Adam built-in | No | No |
| Capability proof | `.u.meta`, compiler-proven | None | None |
| WASM | Compiles to WASM | No | Yes, limited |

**Where U is genuinely ahead.** Provable capability surface via `.u.meta`. Persistent, branchable KV caches on ZFS. Per-request adapter swap. Exact prefix reuse with a tested bit-identical guarantee. Diffusion-side caching that neither alternative attempts. Native Safebox protocol with no wrapper.

**Where it is behind.** Large-batch prefill by 5–9% against ggml, having been 60% behind before int8 activations; it is level at batch 8 and ahead at batch 1. Architecture coverage — Llama-class is tested, others need a forward loop. GPU throughput, where vLLM's CUDA path is far more mature. Continuous batching. K-quants are no longer on this list: Q4_K and Q6_K load and match the official `gguf` reference vectors exactly.

**The honest summary.** U is the right choice for CPU inference on attested hardware where provable safety, persistent and branchable KV caches, exact prefix reuse, per-request adapters and zero-dependency deployment matter more than peak GPU throughput. It is not yet the right choice for maximum-throughput GPU serving, and it will not open a `Q4_K_M` file until the K-quant work is done.

## Building and testing

```bash
# the runner
gcc -O2 -DU_ML -I runtime -I runtime/ml -o u-runner runtime/ml/u_safebox_runner.c \
    -lm -lpthread -Wno-unused-function -Wno-unused-result
./u-runner --test                       # 12/12 kernel tests

# the full ML suite — unit, GGUF conformance, end-to-end, reuse caches
pip download gguf -d tools/ggufpkg --no-deps
unzip -o tools/ggufpkg/*.whl -d tools/ggufpkg/gguf_src
./run_ml_tests.sh                       # 18/18 across AVX2, scalar, NEON

# benchmarks
gcc -O3 -march=native -DU_ML -DU_NUM_THREADS=2 -I runtime -I runtime/ml \
    -o u-bench runtime/ml/u_bench.c -lm -lpthread
./u-bench                               # kernel + end-to-end throughput
./u-cache-bench                         # prefix + diffusion cache wins
```

`run_ml_tests.sh` runs three layers, and the layering is the point. Unit tests check kernels. GGUF conformance checks block layout against reference vectors from the official `gguf` package. End-to-end builds a real GGUF locally and compares logits against a NumPy reference. The Q4_0 and Q8_0 bugs passed every unit test for weeks; only the conformance layer caught them. **A test that never reads a real file proves nothing about format handling.**

## Deployment

```bash
cp u-runner /opt/safebox/runners/
./u-runner /srv/safebox/models/<hash>/model.gguf /run/safebox/services/u-llm.sock
```

The runner speaks the Safebox `Protocol.LLM.Local` wire format — camelCase JSON, HMAC auth, audit hashes — so Safebots and LLM.js need no changes. Endpoints: `/v1/chat`, `/v1/chat/stream` (SSE), `/v1/complete`, `/v1/complete/stream`, `/v1/healthz`, plus internal KV endpoints for save, load, fork, graft and delete.

For model distribution: convert any format offline into one the engine reads, publish the converted set to a volume in the same cloud region as the inference hosts, and address models through symlinks so a version bump is a symlink swap and a rollback is the same operation backwards.

Client-side WASM is viable for small models — classifiers under 10 MB, embeddings, tokenization, sentiment. Use the server for LLMs, diffusion, and anything wanting a GPU.
