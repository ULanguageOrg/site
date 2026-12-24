# U Package Manager

## The problem it solves

npm has 2.5 million packages. Any one of them can run arbitrary code at install time. A single compromised maintainer — or a dependency three levels deep that quietly adds `+Net` in a patch release — can exfiltrate secrets from every CI pipeline that installs it. The industry's response is after-the-fact scanning (Snyk, Socket, npm audit) and trust-on-first-use. None of it is structural.

U's package manager makes supply chain integrity structural. Every package carries a compiler-verified capability surface. Every version is signed. Capability changes between versions are flagged before they enter your lockfile. And the signing model is M-of-N from the start — not bolted on later — so "the maintainer's laptop was compromised" doesn't give an attacker the package.

## The M-of-N signing model

Every package has a **trust policy** declaring how many independent signatures are required before it's considered safe to install:

```json
{
  "trust": {
    "require": 2,
    "keys": [
      "maintainer.pub.pem",
      "auditor-acme.pub.pem",
      "auditor-safeguard.pub.pem"
    ]
  }
}
```

`require: 2` means any two of the three keys must sign a release before `u install` accepts it. The maintainer alone can't push a compromised version. A single auditor alone can't either. The threshold is configurable per project — a personal side project might use `require: 1`, a financial services dependency might use `require: 3`.

### Defaults that scale

New packages start with `require: 1` (just the maintainer). The registry tracks how many auditors have signed each version and displays it as a trust score. Popular packages naturally attract auditors — the demand side drives supply — and projects that depend on them can ratchet up their own `require` threshold as auditors become available.

The progression:

| Stage | require | Keys | Typical use |
|-------|---------|------|-------------|
| Personal | 1 | maintainer | Side project, internal tool |
| Published | 1 | maintainer | Early public package |
| Adopted | 2 | maintainer + 1 auditor | Used by other projects |
| Critical | 3 | maintainer + 2 auditors | Infrastructure, security-sensitive |

The registry never forces a minimum. But it shows the trust level, and downstream projects set their own floor: "I won't install anything with fewer than 2 signatures."

### What gets signed

The manifest is a JSON file listing every source file and its SHA-256 hash, plus the capability surface:

```json
{
  "version": "1.3.0",
  "files": {
    "src/http.u": "sha256:a1b2c3...",
    "src/parser.u": "sha256:d4e5f6..."
  },
  "capabilities": ["+Net"],
  "signatures": [
    {"keyId": "maintainer", "value": "base64..."},
    {"keyId": "auditor-acme", "value": "base64..."}
  ]
}
```

A signature covers the entire manifest — the file hashes AND the capability declaration. An auditor signing means: "I've reviewed this code, these hashes are correct, and these capabilities are the only ones it uses." If the maintainer adds `+Exec` in a patch release, the old signatures don't cover the new manifest. The auditors have to re-review and re-sign.

## Capability auditing

This is the distinguishing feature. Every package declares its capability surface in the manifest, and the U compiler verifies it. `+IO` means the code touches the filesystem. `+Net` means it makes network calls. Pure (no capabilities) means it's computation only — it can't exfiltrate data, can't phone home, can't write to disk.

### `u audit` — what changed?

When you update a dependency, `u audit` shows you exactly what changed in the capability surface:

```
$ u update http-client
http-client 1.2.3 → 1.3.0:
  Capabilities: [+Net] → [+Net]
  ✅ No new capabilities
  Signatures: 2 (maintainer, auditor-acme)
  ✅ Meets trust threshold (require: 2)

$ u update analytics-sdk
analytics-sdk 2.0.0 → 2.1.0:
  Capabilities: [+Net] → [+Net, +IO]
  ⚠️  NEW CAPABILITY: +IO (filesystem access added)
  Changed files:
    src/cache.u: added filesystem.write() for local caching
  Signatures: 1 (maintainer only)
  ❌ Below trust threshold (require: 2, have: 1)
  Action: review and re-lock, or wait for auditor signature
```

A dependency that quietly adds `+Exec` or `+IO` in a patch release can't sneak into your lockfile. You see it before it lands, with the exact file and line that introduced the new capability.

### Capability constraints in u.json

Projects declare what capabilities they're willing to accept from dependencies:

```json
{
  "capabilities": {
    "allow": ["+IO", "+Net", "+DB", "+Crypto"],
    "deny": ["+Exec", "+Unsafe"]
  }
}
```

Any dependency — direct or transitive — that uses a denied capability fails at `u install` time. Not at runtime, not at code review, not after the breach.

## Demand-side auditing

The hard problem with code auditing is economics: who pays? Open source maintainers don't have budget for third-party audits, and most packages can't justify the cost.

U's answer: **the demand side pays**. Projects that depend on a package and want a higher trust level can fund audits:

### LLM-assisted auditing

An auditor doesn't have to be a person reading every line. An LLM auditor service can:

1. **Watch the registry** for new versions of packages it's paid to monitor
2. **Diff the capabilities** — if the capability surface hasn't changed, the review is faster
3. **Read every `.u` file** — the compiler-verified capability annotations mean the LLM doesn't have to infer what the code does; it can read the declarations and verify they match the implementation
4. **Flag anomalies** — a JSON parsing library that suddenly uses `+Net` is suspicious regardless of the stated reason
5. **Sign if clean** — the LLM auditor's key is one of the N keys; it contributes to the threshold but doesn't meet it alone

The cost of an LLM audit is tokens, not consultant-hours. A package with 500 lines of U costs pennies to audit with a frontier model. This makes M-of-2 economically viable for every package, not just well-funded ones.

### Auditor marketplace

The registry hosts an auditor directory. Anyone can register as an auditor (human or LLM service) with a public key. Package consumers browse auditors by reputation (packages signed, history, accuracy) and subscribe:

```bash
# As a consumer: require this auditor's signature on my deps
u trust add auditor-safeguard --for "http-*"

# As an auditor: watch and auto-audit new versions
u audit watch "http-*" --key auditor-safeguard.pem --auto
```

Auditors can charge per-audit or per-subscription. The registry handles key distribution; the actual payment channel is between consumer and auditor. What the registry enforces: signatures are cryptographic, capability claims are compiler-verified, and the trust threshold is respected.

### The meta-JSON as a coarse lens

Even without reading source code, the manifest evolution tells a story:

```
v1.0.0  capabilities: []           files: 12   signatures: 1
v1.1.0  capabilities: []           files: 14   signatures: 2
v1.2.0  capabilities: []           files: 14   signatures: 2
v2.0.0  capabilities: [+Net]       files: 18   signatures: 3
v2.0.1  capabilities: [+Net, +IO]  files: 18   signatures: 1  ← suspicious
```

A pure library that suddenly needs `+Net` in a major version is a design decision worth reviewing. The same library adding `+IO` in a patch release with only one signature is a red flag. The manifest trail is machine-readable, diffable, and auditable without reading a line of source.


## Funding model

### Phase 1: Sponsored (now)

The U project runs LLM audits for free on every published version. Cost is a few cents per release — affordable as a project subsidy. The registry shows signature counts, capability diffs, and manifest trails. No payment infrastructure needed. This bootstraps the trust ecosystem.

### Phase 2: Safebux micropayments

When the registry has enough packages that sponsoring every audit isn't sustainable, the developer pays at deploy time. Safebux handles the micropayment because the amounts are genuinely micro — fractions of a cent per install. Credit card minimums and fees make this impossible with traditional payment rails.

The flow:

```
u deploy --production
→ checks trust status of each dependency
→ for underfunded deps: deducts 0.001 Safebux per package
→ funds accumulate in the package's audit pool
→ pool > LLM audit cost: automatic audit triggered
→ pool > human audit cost: bounty posted to auditor marketplace
```

Per-install for regular `u deploy` (developer pays once per lockfile update). Per-load for Safebox deployments (the infrastructure pays automatically every time a module loads, proportional to actual runtime usage).

### Privacy model

Public packages citing public packages is just a dependency graph, which is already public. "Project http-server contributed to the audit fund of package json-parser" is useful transparency.

Private projects are different. Their contributions count toward the total fund — the registry sees "package Z has $4.20 in its audit fund from 2,100 installs" — but doesn't reveal who those installs are. OpenClaiming receipts can be anonymous: the cryptographic claim proves a payment happened without identifying the payer. A private project's dependency tree stays private.

### Phase 3: Intercloud currencies

The open question is proportional contribution: a Safebox processing $50K/day in community currency transactions has more at stake than a dev blog. How much more should it contribute to auditing its dependency tree?

Intercloud answers this. Community currency volume through a Safebox is a real-time measure of economic value at stake. The audit micropayment scales with the value flowing through the system — not because anyone sets a formula, but because Intercloud currency volume is the natural metric for "how critical is this deployment." This requires Intercloud adoption, so it's future infrastructure, but the package manager's OpenClaiming receipt model is designed to be compatible with it.

### The emergent outcome

Nobody decides "this package needs 3 auditors." Production installs drive funding. Funding drives audits. Audits produce signatures. A critical infrastructure package installed by 10,000 production systems accumulates enough funding for continuous LLM auditing plus periodic human review. A niche utility used by three people has one signature and that's proportional to its risk exposure. Like price discovery, the trust level is discovered, not set.

## Project file: u.json

```json
{
  "name": "my-app",
  "version": "1.0.0",
  "entry": "src/main.u",
  "dependencies": {
    "http": "^1.2.0",
    "json": "^0.9.0",
    "acme-auth": "git:github.com/acme/auth-u#v2.1.0"
  },
  "capabilities": {
    "allow": ["+IO", "+Net", "+DB"],
    "deny": ["+Exec", "+Unsafe"]
  },
  "trust": {
    "require": 2,
    "keys": ["developer.pub.pem", "auditor-1.pub.pem", "auditor-2.pub.pem"]
  }
}
```

## Lockfile: u.lock

Deterministic builds. The lockfile records the exact version, hash, capability surface, and signature count of every resolved dependency:

```json
{
  "http": {
    "version": "1.2.3",
    "resolved": "https://pkg.ulanguage.org/http/1.2.3.tar.gz",
    "hash": "sha256:a1b2c3d4e5f6...",
    "capabilities": ["+Net"],
    "signatures": 2,
    "signers": ["maintainer", "auditor-acme"]
  },
  "json": {
    "version": "0.9.1",
    "resolved": "https://pkg.ulanguage.org/json/0.9.1.tar.gz",
    "hash": "sha256:f6e5d4c3b2a1...",
    "capabilities": [],
    "signatures": 3,
    "signers": ["maintainer", "auditor-acme", "auditor-safeguard"]
  }
}
```

Same `u.lock` = same build = same binary. The capability snapshots mean `u install` can detect when an update adds capabilities, even if the version number only bumped a patch.

## Commands

```bash
u init                    # create u.json
u install                 # resolve, verify signatures, fetch
u install http@^1.2       # add dependency
u remove http             # remove dependency
u update                  # update all within semver + trust constraints
u audit                   # capability diff since last lock
u audit watch "pkg-*"     # subscribe to changes (for auditors)
u sign                    # sign the project manifest
u publish                 # push to registry
u verify                  # check all deps match lockfile hashes + signatures
u trust add KEY           # add a trusted auditor key
u trust remove KEY        # remove a trusted auditor key
u trust show              # show trust policy and auditor status
u lock                    # regenerate u.lock
u build                   # compile project
u run                     # build + execute
u test                    # build + run tests
```

## Resolution algorithm

1. Read `u.json` → collect dependency specs
2. For each dep, query the registry for versions matching the semver constraint
3. Build the dependency graph (deps can have their own deps)
4. Resolve conflicts: one version per package, highest compatible wins
5. For each resolved version, check the trust policy:
   - Does it have enough signatures? (Compare against the project's `trust.require`)
   - Are the signers in the project's trusted key set?
   - If not: abort with a clear message ("http 1.3.0 has 1 signature, you require 2")
6. Check capability constraints: if a dep declares `+Exec` but the project denies `+Exec`, abort
7. Download and hash-verify each package
8. Write `u.lock` with full capability + signature snapshots

## Registry: pkg.ulanguage.org

Each package is a tar.gz containing source, manifest, and signatures. The registry is append-only for versions (you can't delete a published version — downstream lockfiles depend on it).

### Alternative sources

```
"http": "^1.2.0"                                    # registry
"acme-auth": "git:github.com/acme/auth-u#v2.1.0"   # git tag
"utils": "path:../shared/utils"                     # local (monorepo)
"crypto": "url:https://example.com/crypto-1.0.tar.gz"  # direct URL
```

Git and URL sources still require signature verification — the manifest travels with the package, not the registry.

## Monorepo support

```
my-project/
  u.json               # workspace root: { "workspace": ["packages/*"] }
  packages/
    core/u.json         # "name": "my-core"
    web/u.json          # depends on my-core via path:../core
    cli/u.json
```

`u build` in the workspace root builds all members in dependency order. Path dependencies resolve within the workspace without fetching or signature checks — they're your own code.

## Existing compiler infrastructure

The compiler already has partial implementations:

- `package.py` (87 lines): `find_uproject()`, `load_manifest()`, `resolve_deps()`
- `lockfile.py` (92 lines): SHA-256 fingerprinting, Merkle root, verify
- `registry.py` (161 lines): registry client (fetch, search, version list)
- `publish.py` (164 lines): package publishing (tar, upload, verify)
- `signing.py` (374 lines): RSA keypair generation, sign, verify, key management
- `supply.py` (449 lines): supply chain analysis, capability diffing between versions
- `cli.py`: `u2c lock`, `u2c publish`, `u2c install` subcommands

The main gaps: the registry server itself (the client exists), the auditor marketplace, and the `u audit watch` subscription system. The M-of-N verification logic exists in `signing.py` and `trust.u` (the webserver's Trust module). The capability diffing exists in `supply.py`. What's needed is wiring them into the install/update flow and building the registry API.
