# DataFrame and Tensor Types for U

## The Pitch

Python's data stack (pandas/polars/numpy/torch) is 4 separate libraries with 4 different APIs, all interpreted, all doing FFI into C/Fortran/CUDA underneath. U can collapse this into the type system:

- `[I]` is already a native typed array
- `+V` already dispatches to GPU
- `+R` already handles memory (heap with refcounting)
- Tree already handles schemas and nested data
- The compiler already emits C — so SIMD, cache-aligned layouts, and zero-copy are all reachable

## 1. DataFrame — Columnar Type

```
d DataFrame
    columns: {S: [Tree]}      // name → typed column data
    schema: Tree               // column metadata (name, type, nullable)
    _lazy: [Tree] +R = []     // pending operations (query plan)

    // Construction:
    f from_csv(path: S) -> DataFrame +A
    f from_json(rows: [Tree]) -> DataFrame
    f from_columns(cols: {S: [Tree]}) -> DataFrame

    // Selection:
    f select(cols: [S]) -> DataFrame
    f drop(cols: [S]) -> DataFrame
    f head(nn: I = 5) -> DataFrame
    f tail(nn: I = 5) -> DataFrame
    f slice(start: I, end: I) -> DataFrame

    // Filtering:
    f filter(pred: f(Tree) -> B) -> DataFrame
    f where(col: S, op: S, val: Tree) -> DataFrame

    // Aggregation:
    f groupby(cols: [S]) -> GroupedFrame
    f agg(col: S, func: S) -> Tree    // "sum", "mean", "min", "max", "count"
    f sum(col: S) -> R
    f mean(col: S) -> R
    f min(col: S) -> Tree
    f max(col: S) -> Tree

    // Transforms:
    f with_column(name: S, expr: f([Tree]) -> [Tree]) -> DataFrame
    f rename(old: S, new: S) -> DataFrame
    f sort(col: S, desc: B = false) -> DataFrame
    f unique(col: S) -> DataFrame

    // Joins:
    f join(other: DataFrame, on: S, how: S = "inner") -> DataFrame
    f cross_join(other: DataFrame) -> DataFrame

    // Materialization:
    f collect() -> DataFrame    // execute lazy plan
    f to_csv(path: S) +A
    f to_json() -> [Tree]

    // Column access:
    f col(name: S) -> Column
    f [name: S] -> Column       // subscript access
```

### What +V Does on DataFrame

```
// CPU (default):
df.select(["price"]).sum("price")
// → loop over column array, accumulate

// GPU (+V):
df.select(["price"]).sum("price") +V
// → compiler emits WGSL compute shader:
//   @compute @workgroup_size(64)
//   fn main(@builtin(global_invocation_id) id: vec3<u32>) {
//     atomicAdd(&result, data[id.x]);
//   }
// → dispatches to WebGPU

// Vectorized column transform:
df.with_column("margin", col => col["price"] * 0.15) +V
// → WGSL map shader on the price column
```

### Lazy Evaluation

```
// This builds a plan, doesn't execute:
result = df
    .filter(row => row["age"] > 30)
    .select(["name", "salary"])
    .sort("salary", desc: true)
    .head(10)

// This executes:
result.collect()

// The compiler sees the full plan and can:
// 1. Fuse filter + select (don't materialize intermediate)
// 2. Push predicates down (filter before sort)
// 3. Batch GPU dispatch (one kernel for filter+transform)
```

## 2. Tensor — N-Dimensional Array

```
d Tensor
    data: [R] +R               // flat storage
    shape: [I]                  // dimensions
    strides: [I]               // strides for each dimension
    dtype: S = "f32"           // "f32", "f64", "i32", "i64"

    // Construction:
    f zeros(shape: [I]) -> Tensor
    f ones(shape: [I]) -> Tensor
    f full(shape: [I], val: R) -> Tensor
    f from_list(data: [R], shape: [I]) -> Tensor
    f arange(start: R, stop: R, step: R = 1.0) -> Tensor
    f linspace(start: R, stop: R, count: I) -> Tensor

    // Shape:
    f reshape(shape: [I]) -> Tensor     // zero-copy view
    f transpose() -> Tensor             // swap strides
    f flatten() -> Tensor
    f squeeze() -> Tensor
    f unsqueeze(dim: I) -> Tensor

    // Element-wise (all +V compatible):
    f + (other: Tensor) -> Tensor       // broadcasting
    f - (other: Tensor) -> Tensor
    f * (other: Tensor) -> Tensor
    f / (other: Tensor) -> Tensor

    // Linear algebra:
    f matmul(other: Tensor) -> Tensor   // @ operator
    f dot(other: Tensor) -> R
    f norm() -> R

    // Reduction:
    f sum(dim: I +N) -> Tensor
    f mean(dim: I +N) -> Tensor
    f max(dim: I +N) -> Tensor
    f min(dim: I +N) -> Tensor
    f argmax(dim: I +N) -> Tensor
    f argmin(dim: I +N) -> Tensor

    // Indexing:
    f [indices: [I]] -> Tensor          // fancy indexing
    f slice(dim: I, start: I, end: I) -> Tensor

    // GPU:
    f to_gpu() -> Tensor +R(GPU)        // move to GPU memory
    f to_cpu() -> Tensor                 // read back
```

### What +V Does on Tensor

```
// Element-wise multiply — CPU SIMD:
cc = aa * bb

// Element-wise multiply — GPU:
cc = aa * bb +V
// → compiler emits WGSL:
//   @compute @workgroup_size(64)
//   fn main(@builtin(global_invocation_id) id: vec3<u32>) {
//     outp[id.x] = aa[id.x] * bb[id.x];
//   }

// Matrix multiply on GPU:
cc = aa.matmul(bb) +V
// → compiler emits tiled matmul WGSL shader

// GPU-resident data (stays on GPU between operations):
aa = Tensor.from_list([1.0, 2.0, 3.0], [3]) +R(GPU)
bb = Tensor.from_list([4.0, 5.0, 6.0], [3]) +R(GPU)
cc = aa * bb +V          // no CPU↔GPU transfer
dd = cc.sum() +V         // still on GPU
result = dd.to_cpu()     // one transfer at the end
```

## 3. Column Type (for DataFrame expressions)

```
d Column
    name: S
    data: [Tree] +R
    dtype: S                    // "I", "N", "S", "B"

    // Arithmetic (element-wise):
    f + (other: Column) -> Column +V
    f - (other: Column) -> Column +V
    f * (val: R) -> Column +V
    f / (val: R) -> Column +V

    // Comparison (returns boolean column):
    f > (val: Tree) -> Column
    f < (val: Tree) -> Column
    f == (val: Tree) -> Column

    // Aggregation:
    f sum() -> R +V
    f mean() -> R +V
    f min() -> Tree
    f max() -> Tree
    f count() -> I
    f unique() -> [Tree]

    // String operations (when dtype == "S"):
    f str_contains(pat: S) -> Column
    f str_len() -> Column
    f str_lower() -> Column
    f str_upper() -> Column
```

## 4. Implementation Strategy

### Phase 1: Column + DataFrame basics
- Typed column arrays: `[I]`, `[R]`, `[S]` with aligned allocation
- `from_csv`, `from_json`, `select`, `filter`, `head`, `sort`
- Print as table (not JSON) — `__string__` dunder for tabular display
- This is ~2000 lines of C in the runtime

### Phase 2: Aggregation + GroupBy
- `groupby`, `agg`, `sum`, `mean`, `join`
- Hash-based grouping
- ~1500 lines

### Phase 3: Tensor
- Flat storage with shape/strides
- Broadcasting rules
- Element-wise ops, matmul, reductions
- ~2000 lines

### Phase 4: +V GPU dispatch
- DataFrame column ops → WGSL compute shaders
- Tensor ops → WGSL compute shaders (map, reduce, matmul)
- +R(GPU) keeps data in storage buffers between kernels
- ~1000 lines of WGSL emitter extensions

### Phase 5: Lazy evaluation
- Operation fusion (filter+select, multiple transforms)
- Predicate pushdown
- GPU kernel batching
- ~1500 lines

### Why This Beats Polars

1. **Compiled, not interpreted.** Polars calls Rust from Python via FFI.
   U compiles the entire pipeline to C → native or WASM.

2. **One modifier for GPU.** Polars has no GPU support (cuDF is a
   separate library). U: just add +V.

3. **Type-checked schemas.** Column types known at compile time.
   No runtime dtype errors.

4. **Lazy by default, eager when needed.** Same syntax, compiler decides.

5. **Runs in the browser.** DataFrame → WASM → browser tab.
   No server needed for small datasets.

6. **One language.** Not Python + Rust + CUDA. Just U.
