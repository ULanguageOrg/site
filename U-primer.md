# U — Minimal Primer for LLMs

U is a language whose annotations are simultaneously safety invariants and compiler
optimization licenses. Zero-annotation defaults (`-R -M -N`) are both the safest and
fastest path. Everything is an expression. This primer is the complete surface syntax.

## 1. Keywords — 11 single letters + 3 literals

| kw | meaning | usage |
|----|---------|-------|
| `f` | function | `f name(num: I) -> I` · `f+G` static · `f+V` vectorized |
| `a` | don't await | `a fetch(url)` forks without waiting, result is `+A` future · bare assignment auto-awaits · async functions declared with `f+A` |
| `z` | compile-time | `z f func()` compile-time fn · `z f __load__()` module init · `z memoize(f, 60)` at call sites |
| `d` | declare class | `d Point` · all data types are classes |
| `e` | event/emit/yield | `e value` yields from generator · `e(obj)` event stream access · `e:` declares event types · `e.on()` error handler · `e ErrorType()` throws |
| `x` | exception | `x ErrorType()` throws · `x.on(handler)` catches · `x:` declares thrown types (optional) |
| `o` | outside (import/export) | `o Math` imports · `o => d Data` declares+exports · `o Mod { z HttpClient.get }` capability set |
| `r` | return | `r => expr` (value) · bare `r` returns none |
| `t` | this/self | optional for own members: `from_hex(x)` ≡ `t.from_hex(x)`; `t` absent in a method body ⇒ `+G` (static) inferred |
| `w` | infinity | `[1..w]` or `[1..]` — infinite range. That's it. No other uses. |
| `c` | copy | prefix operator: `c expr` shallow copy · `c+R expr` to heap · `c+R(GPU) expr` to device · `c+M(MVCC) local` into shared MVCC object |

Literals: `none`, `true`, `false` (the only multi-letter keywords). `b` and `y` are
reserved for the future. **Identifier rule: properties may be single-letter;
everything else must be ≥2 letters.** `point.x` and `point.c` are valid fields —
member position after `.` is unambiguous, so even keyword letters work as property
names (copy and is-a are operators, not methods; the only built-in method is
`.on()`). Variables, parameters, functions, and classes are always ≥2 characters,
which is why the ten keyword letters never collide with anything.

Note the symmetry: `f+A` (async modifier) and `z f` (compile-time domain) mark execution
domains as modifiers on `f`. The `a` keyword at call sites means "don't wait" (fork).

## 2. Primitive types — `I U N Q S L B C`

- `I` integer (sized: `I64`; extends to 2048 bits for crypto) · `U` unsigned
- `R` float/double (sized: `R32`, `R64`). **There is no `D` type.**
- `Q` deferred rational: a pair of **floats** (numerator, denominator). Exact for small
  integer ratios (`0.1+0.2==0.3` is structurally true via cross-multiplication);
  carries irrational/transcendental components as float approximations. Symbolic by
  default like `+A`: expressions nest without dividing; collapses to a concrete value
  on assignment to a non-Q type, or `=!` forces one IEEE division. `I/I -> Q+N`
  (÷0 yields `none`). Refinements: `Q2` (denominator ≤100, exact currency).
- `S` string · `L` logical (boolean) · `B` byte · `C64`/`C128` complex
- Lists `[T]`, nested `[[R32+V]]` (a `+R(GPU)` one is a GPU matrix).
- **Collection type annotations** (compact syntax in type position):
  `[S]` = List of strings (sugar for `List[S]`),
  `{S}` = Set of strings (sugar for `Set[S]`),
  `{S: I}` = Map from strings to ints (sugar for `Map[S, I]`).
  These nest: `{S: [I]}` = Map from strings to lists of ints.
  Use `::` against the base type: `val :: List` matches any list.
- **Value literals:** `[1, 2, 3]` = list. `{key: val}` = map.
  `{...base, extra: val}` = spread. `{name, age}` = property shorthand or set
  construction — see type-directed rule above.

## 3. Modifiers — commutative algebra, always TRAILING the token

Placement rule: the `+X` always follows what it modifies — `f+G`, `x: I +M`,
`R32+V`, `c+R(GPU)`. Order never matters (commutative). Multiple concatenate: `f+G+E`.

**Bipolar axes (defaults are the `-` pole, written by omission):**

| axis | default (unwritten) | opt-in |
|------|--------------------|--------|
| `±R` | `-R` stack-resident, no GC | `+R` heap+ARC; sub-policies `+R(GPU)`, `+R(Network)`, `+R(RAII)` (drop on last ref) |
| `±M` | `-M` immutable (locals, params) / `+M` mutable (class fields). **-M propagates inward** through fields and elements — see below | `+M` mutable; policies `+M(MVCC)`, `+M(Actor)`, `+M(Mutex)`, `+M(CRDT)` |
| `±N` | `-N` non-null | `+N` nullable (may be `none`) |

**Unipolar modifiers:**

| mod | meaning |
|-----|---------|
| `+V` | vectorized — one modifier, one lowering ladder: SIMD lanes, CPU threads, or a GPU grid of warps when data is `+R(GPU)` |
| `+C` | cache domain — near-memory, prefetch-friendly |
| `+A` | async domain — survives suspension; inferred from `a` |
| `+F` | function value — stored callable |
| `+W` | wield/stream — infinite or lazy; `I+W` from `[1..w]` |
| `+G` | global/static — class-level, no instance (`Math.sqrt`); inferred when `t` is absent |
| `+E`/`-E` | effectful / pure (stdlib effect axis) |
| `+D`/`-D` | nondeterministic / deterministic (independent of ±E: RNG draw is `+E+D`; `encrypt_with_iv` is `-E-D`) |

**±M defaults depend on position — who owns the data:**
- **Class fields**: `+M` by default — the class's own methods (`t`) are the intended writers.
- **Local variables**: `-M` by default — immutable bindings. Add `+M` for accumulators.
- **Parameters**: `-M` by default — callee borrows read-only. Add `+M` to declare mutation.

**-M propagates inward.** Through a `-M` reference, everything reachable is read-only:
```u
f process(user: User) -> S          // -M param: can't modify user.name
f fill(items: [I] +M, val: I)       // +M param: items.push(val) is ok
f scan(items: [I]) -> I             // -M param: items.push(x) is an error

d Counter
	count: I +M = 0                  // field: +M by default
	f increment()
		t.count = t.count + 1        // ok — t (self) is the owner, exempt
```
`[[I]] -M` makes everything -M. `[[I +M]] -M` punches a hole (unusual).

## 4. Operators & precedence (1 = loosest)

| # | operators | notes |
|---|-----------|-------|
| 1 | `=`, `=!`, `+=`, `-=`, `*=`, `/=` | assignment, compound assignment; `=!` force-materialize (Q) |
| 2 | `? !`, `\|`, `&&`, `??`, `r =>` | ternary `cond ? then ! else` (**never `? :`**), fallback `\|` (first truthy), null-coalesce `??`, value return |
| 3 | `&` | guard (short-circuit and); `total > 0 & process()` |
| 4 | `==`, `!=`, `<`, `>`, `<=`, `>=` | comparison, returns `L` |
| 5 | `+`, `-`, `~+` | additive; `+` on lists is elementwise (use `.concat()` to join) |
| 6 | `*`, `/`, `//`, `%` | `//` floor division |
| 7 | `^`, `~^`, `~&`, `~\|` | **`^` is POWER**; bitwise is the `~` family: `~&` and, `~\|` or, `~^` xor, `~<`/`~>` shifts |
| 8 | member `.`  call `()`  index `[]` | access and invocation |
| 8 | `++`, `--` (unary) | increment/decrement; require `+M` on target |

Other operators:
- `::` **is-a** (runtime type test / narrowing): `shape :: Shape.Circle ? ... ! ...`.
  One colon = annotation (`val : I` declares), two = question (`val :: I` tests).
  There is no `Class::member` — member access is always `.`.
- `c` prefix = copy (see keywords). `@` = matmul (shape-checked, `__matmul__`).
- `<<` = atomic patch (mutates, requires `+M`): `obj << {key: val}`. Customizable via `__patch__`.
- `...` = spread (constructs new value): `{...obj, key: val}`, `[...arr1, ...arr2]`.
- `!` prefix = logical not; `e Err(...)` in an expression arm throws.

**Condition rule:** the condition of `?`/`?!` and the left of `&` MUST be type `L`.
`5 ? one ! two` and `count & run()` are compile errors — write `count > 0 & run()` or
`L(count)`. `|` and `??` are exempt (they select values). A bare assignment in
condition position warns even when its value is `L`.

## 5. Functions, lambdas, returns

```u
f add(lhs: I, rhs: I) -> I
	r => lhs + rhs

f+G decompress(buffer: [B], {
	algorithm: S = "gzip"
}) -> [B]                         // multi-line option bag: one param per line
	...

f parse(text: S) -> Config ! BadFormat   // `! ErrType` declares the error surface
a f fetch_all(urls: [S]) -> [S]        // async
z f __load__()                          // compile-time module initializer
	HttpClient.get = z retry(z trace(HttpClient.get, "http"), 3)
```

- Return type arrow is `->` (not `:`). Errors declared after `!`.
- `r => expr` returns a value; bare `r` returns none. Lambdas: `(val, idx) => expr`,
  zero-arg `() => expr`; single-param lambdas may omit parens: `num => num * 2`.
  Multi-statement bodies parenthesize:
  `val => ( stmt; stmt; final_expr )` — the final expression is the value.
- Named args at call sites: `internal_keypair(secret, format: fmt)`.

## 6. Classes & magic methods

```u
o => d Signature                 // declare + export in one line
	format: S
	public_key: [B]
	address: S+N                 // nullable field

	f+G sign({ secret: [B], format: S = "ES256" }) -> Signature
		...
	f describe() -> S            // uses t (or bare member names) ⇒ instance method
		r => format + ":" + (t.address ?? "-")
```

- Layout follows modifiers, not a struct/class split: all-`-R` instances are
  stack-allocated; `+R` instances are heap+ARC and proxy-capable.
- Magic methods are Python-style dunders: `__setup__`, `__string__`, `__hash__`,
  `__equals__` (must be consistent with `__hash__`), `__merge__` (+M(CRDT)),
  operator methods `__add__ __sub__ __mul__ __div__ __neg__ __abs__ __compare__
  __matmul__`, lifecycle `__load__ __cleanup__ __pack__ __unpack__ __patch__`,
  template hooks `__check__ __validate__ __output__`.
  (**Not** `__construct` — it's `__setup__`.)

## 7. Iteration — no `for`, no `while`

All iteration is `.on()` and the sequence methods (`.map .filter .reduce .slice
.all .any .find`). `.on(fn)` passes `(value, index)` **1-based**.

```u
[1..10].on(num => (            // bounded loop — element type is inferred
	total = total + num
	none                          // three-signal: none=continue
))

[1..w].on(num => (             // INFINITE range: w = infinity
	total = total + num
	total > limit ? true ! none   // true = stop (the only exit)
))

w.on(handler)                     // sugar for [1..w].on(handler)
w.on!(handler)                    // `!` = loud: intentionally forever (handler never signals true)
```

Handler parameter types are inferred from the source — no `: I` annotation needed.
Three-signal protocol: handler's final expression — `true` stops, `false` drops the
element, `none` continues. An infinite range is a loop, never a value: folding it,
or binding/returning its result, is a compile error; a handler that provably cannot
signal `true` is an error unless marked `.on!()`. `.all(pred)`/`.any(pred)` are
boolean predicates; `.all()`/`.any()` on `[T+A]` are async join and race.
Generators: `w value` (statement position) yields; generator fns are `+W`.

## 8. Async (`a`) and compile-time (`z`) — one mechanism, two domains

- `a fetch(url)` spawns; the result is `+A` (an edge in the execution DAG; coroutines
  are nodes; the scheduler follows readiness — no explicit ordering). `+A` is
  auto-awaited where its concrete value is consumed. Suspension frames capture only
  the live-across-suspension set; suspend/resume is O(1). No function coloring.
- `a f` on a method = the method **accepts a still-pending `+A` receiver**. `t`
  stays as a future inside the body, just as declaring `+A` on a parameter keeps
  that argument as a future. A *plain* method on a `+A` value is NOT an error —
  `t` is auto-awaited at the call boundary (same rule as passing `+A` to a
  non-`+A` parameter). Inside an `a f` body, `t.foo()` auto-awaits `t` at that
  point *unless* `foo` is itself `a f`, or the caller wrote `a t.foo()`.
- **Why `a f` exists:** declaring `+A` on a parameter = enter without resolving
  (body receives a future). Omitting `+A` = auto-await before entry (body sees
  concrete value). `a f` gives the same control to `t`, which has no annotation
  slot — there is no way to write `t: Config +A`. So `a f` is the mechanism
  that gives the receiver what `±A` on a parameter gives every other argument.
- `z f` bodies run inside the compiler with zero runtime capabilities. `z` is
  required at compile-time call sites exactly as `a` is at async ones. Method
  replacement (`z retry`, `z trace`, `z memoize`) is contract-verified against the
  full modifier algebra. Loading a file *is* compiling it (`z f __load__()` is the
  entry point) — dynamic loading keeps every compile-time guarantee.
- Capability containment (uniform rule): a module reaches only what its `o`
  declaration names; a dependency reaches only what its includer was granted —
  capabilities flow strictly downward, never widening.

## 9. Modules & templates

- `o` = "outside": `o Math` imports; `o Name => (...)` exports; `o => d Name`
  fuses declare+export; `o Mod { z HttpClient.get }` names the module and its
  compile-time capability set; a trait module is `o => {}` (only adds methods
  to existing classes, contract-verified).
- Nine compile-time template literals: `` tag`... {expr} ...` `` — interpolation is
  context-safe by type (unescaped strings are type errors, not sanitized).
  Hooks: `z f __check__ / __validate__ / __output__`.

## 10. Errors

Declare on the signature (`-> Ret ! BadKey`), throw with `e`:
```u
f decode(bytes: [B]) -> Snapshot ! BadEnvelope
	!obj.has(field) ? e BadEnvelope(field: field)
	...
```
Nullable-guard style: `I/I` returns `Q+N`; test with `?? fallback` or narrow with
`(val = maybe()) != none ? val ! default`.

## 11. Layout & naming — settled rules

- **Indentation is TABS.** One leading tab per nesting level; a leading space where
  a tab is expected is a compile error. Spaces are free *after* the first non-tab
  character, for alignment (lining up `?`/`!` ternary arms, field types).
- No curly braces for blocks — indentation only; `( ... )` for inline multi-line
  expressions (which produce values).
- Comments: `//`.
- Naming: `PascalCase` classes/types/errors, `snake_case` everything else
  (methods, fields, variables, parameters, modules).
  **Acronyms are words:** `parse_url` not `parse_URL`, `HttpClient` not `HTTPClient`,
  `json_decode` not `JSON_decode`. Rationale: capitals are reserved for types and
  modifiers (`+R`, `+M(MVCC)`) — snake_case keeps them unambiguous.
- Chained match reads as aligned ternary arms:
```u
	name = algo == "sha256"  ? "sha-256"
		 ! algo == "sha384"  ? "sha-384"
		 ! e UnknownAlgorithm(name: algo)
```


## Lambdas

Single-param lambdas need no parentheses — even with a type annotation:
```u
val => val * 2                  // untyped
err: Error => "fallback"        // typed, no parens needed
(aa: I, bb: I) => aa + bb       // multi-param needs parens
```

Lambdas return their last expression — NO `r =>`:
```u
arr.map(val => val * 2)         // returns val * 2
arr.on(val => (                 // multi-statement: last value returned
    total = total + val
    total
))
```

## Lists (1-indexed)

U lists are 1-indexed — `arr[1]` is the first element:
```u
arr = [10, 20, 30]
arr[1]        // 10 (first)
arr[arr.len]  // 30 (last)
arr[-1]       // 30 (last, negative indexing)
```

## Destructuring

Extract named fields from a struct — unnamed fields are ignored:
```u
d Point
    x: R +M = 0.0
    y: R +M = 0.0
    z: R +M = 0.0

f get_xy(pp: Point +R) -> R
    {x, y} = pp       // only x and y extracted; z ignored
    r => x * x + y * y
```

Trailing map constructors are compile-time property bags:
```u
config = Config({host: "db", port: 3306})
// Only sets host and port; other fields keep defaults
```

## Conversions are constructors, not methods

One way to do it — there is no `.to_i()` / `.to_set()` / `.to_array()`:
```u
S(42)          // "42"
I("42")        // 42        — throws if invalid
I+N("abc")     // none      — nullable form, never throws
List(some_set) // [T]
Set(some_list) // {T}  — deduplicates
```
The `+N` rides the type name exactly as in an annotation (`vv: I+N`), so the
call site itself says whether you get a throw or a `none`.

## Guard pattern (single-branch ternary)

`cond ? r => value` — if condition, return early. No `!` needed.

```u
f safe_div(aa: I, bb: I) -> I +N
    bb == 0 ? r => none        // guard: exit if zero
    r => aa / bb

f clamp(val: I, lo: I, hi: I) -> I
    val < lo ? r => lo         // multiple guards
    val > hi ? r => hi
    r => val

f parse(text: S) -> I
x: ParseError
    text.len == 0 ? x ParseError({msg: "empty"})  // throw guard
    r => 42
```

After `var == none ? r => ...`, the compiler narrows `var` to non-null:
```u
f sum_list(nn: Node +R +N) -> I
    nn == none ? r => 0        // guard exits
    r => nn.val + sum_list(nn.next)  // safe — nn proven non-null
```

## Ranges

```u
[1..5]       // inclusive: [1,2,3,4,5]
[1...5]      // exclusive: [1,2,3,4]
[1..20; 3]   // step: [1,4,7,10,13,16,19]
[1..]        // infinite (lazy)
```

## Multi-line dot chains

```u
result = arr
    .filter(val => val > 0)
    .map(val => val * 2)
    .reduce((acc, val) => acc + val, 0)
```

## Trailing map constructor

```u
Config({host: "db.prod", port: 3306})  // map destructured into fields
```

## 12. Pitfalls — the drift errors LLMs actually make

1. `? :` ternary → **wrong**; it's `? !`.
2. `&`/`|`/`^`/`>>` for bit ops → **wrong**; bitwise is `~& ~| ~^ ~< ~>`; `^` is power; bare `&` is the logical guard.
3. `+G f name` → **wrong order**; modifiers trail: `f+G name`.
4. `): RetType` → **wrong**; return arrow is `) -> RetType`.
5. `.c()` copy method / `.i()` type test → **removed**; use prefix `c expr` and infix `x :: T`.
6. `c f` for compile-time → **renamed**; compile-time is `z f` (c = copy only).
7. `while`/`for` loops → **don't exist**; use `.on()`, `[a..b]`, `[1..w]` with `true` to stop.
8. Truthy conditions (`if (count)`) → **type error**; conditions must be `L`.
9. `D` for double → **no such type**; floats are `N`.
10. `__construct`, `__toString` → **wrong**; Python-style: `__setup__`, `__string__`, always closed dunders (`__load__`, not `__load`).
11. Spaces for indentation → **compile error**; tabs lead, spaces align.
12. camelCase members → **convention violation**; use snake_case. Acronyms are words: `parse_url` not `parse_URL`, `HttpClient` not `HTTPClient`.
13. Single-letter variables or parameters (`x`, `i`, `z = ...`) → **invalid**; only *properties* may be single-letter. All other identifiers are ≥2 characters.
14. `r Ciphertext(...)` bare value return → write `r => Ciphertext(...)`.
15. `{a, b}` is type-directed → Set if target type is `{T}`, property shorthand otherwise. `config = {a, b}` = map; `items: {S} = {a, b}` = set.
16. Assuming `a f` resolves `t` before entry → **backwards**; `a f` means `t` stays as a future (like `+A` on a param). A plain method auto-awaits `t` first.
