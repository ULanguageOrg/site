# U Webserver — Parity with Qbix PHP Webserver

## Current state

| Module | U webserver | Qbix PHP | Gap |
|--------|-------------|----------|-----|
| HTTP serving | 512 lines | 5,251 lines | Core works; PHP has chunked encoding, keep-alive tuning, X-Accel-Redirect, X-Cache-Tree |
| WebSocket | 211 lines | 1,012 lines | Upgrade + rooms work; PHP has binary frames, fragmentation, ping/pong, close codes |
| Router | 62 lines | 103 lines | Path matching works; PHP has parameter extraction, middleware chains |
| TLS | 39 lines | 437 lines | Cert loading works; PHP has ACME auto-renewal, SNI, OCSP stapling |
| Cache | 77 lines | 810 lines (2 files) | In-memory works; PHP has component caching, ETag, conditional requests |
| Headers | 65 lines | 460+139 lines | Basic works; PHP has getallheaders compat, cookie parsing, CORS |
| Image resize | 134 lines | 426 lines | Basic works; PHP has format detection, quality, WebP conversion |
| Dashboard | 118 lines | 582 lines | Stats work; PHP has real-time charts, connection table, config viewer |
| Compression | 59 lines | 177 lines | gzip works; PHP has brotli, pre-compress, content-type filtering |
| Multipart | 71 lines | 87 lines | Parsing works; both similar |
| MIME | 53 lines | — | Types work |
| Certs | 87 lines | 437 lines | Basic works |
| Well-known | 69 lines | — | ACME works |
| Trust | 258 lines | 537 lines | M-of-N signing ✅ |
| **Compat** | **443 lines** | **1,675 lines** | **NEW: PHP/TS drop-in transpile-and-serve** |
| Handler | 73 lines | — | .u handler files |
| **Total** | **2,596 + 443 = 3,039** | **22,788** | |

## Missing modules (not yet in U webserver)

| Module | PHP lines | What it does | Priority |
|--------|-----------|-------------|----------|
| Pool | 646 | Fork-after-preload, shared-nothing workers, 30MB shared COW | High — needed for production concurrency |
| Panel | 2,024 | Full admin web UI (HTML/CSS/JS served by the webserver itself) | Medium — nice to have, not blocking |
| Cluster | 402 | Leader election via consistent hashing, heartbeat, failover, WS room redirect | Medium — needed for multi-node |
| Log | 315 | Structured logging with levels, rotation, format templates | High — every server needs it |
| State | 235 | Shared state between workers (SHM or MVCC tree) | Medium |
| Identity | 179 | Auth — API keys, JWT validation, session tokens | Medium |
| Proxy | 149 | Reverse proxy — forward requests to upstream, cache responses | Low |
| Snapshot | 188 | Process state capture/restore for zero-downtime restarts | Low |
| HotReload | 169 | inotify/kqueue file watcher + handler reload without restart | High — essential for dev |
| Scheduler | 143 | Cron-like task scheduling | Low |
| Uri | 311 | URI parsing, query string, path normalization | Medium |
| Utils | 325 | Utility functions used across modules | Medium |
| Q.php core | 1,910 | Event system, config, autoloader, plugin registration | High — the framework core |
| Example apps | ~700 | Chat, collab, stream, todo, counter, swarm | Medium — adoption accelerator |

## What the compat layer enables

The new compat layer (443 lines) adds drop-in support for existing codebases:

1. **PHP files**: Drop a `.php` file in `web/` → auto-transpiled to U via `php-to-u.js` → sent to remote compiler → compiled to `.so` → loaded and served

2. **TypeScript files**: Drop a `.ts` file in `web/` → transpiled via `js-py-ts.js` → same pipeline

3. **Cross-file linking**: The compat layer builds an import graph from `require`/`include` (PHP) and `import`/`export` (TS). All files in the dependency tree are transpiled and sent as a `compile_project` bundle to the remote compiler. Cross-module types resolve through the U type system.

4. **Caching**: Content-hashed. Same input → same `.so`. Only retranspile on file change. The compiled `.so` survives server restarts.

5. **Capability reporting**: Each compiled module carries its capability surface. The webserver can enforce policies: "handlers in web/public/ may not use +Exec."

## Recommended build order

1. **Log** (315 lines PHP → ~150 lines U) — every other module needs it
2. **HotReload** (169 lines → ~80 lines U) — essential for development
3. **Pool** (646 lines → ~300 lines U) — needed for production
4. **Uri** (311 lines → ~150 lines U) — many modules depend on it
5. **Cluster** (402 lines → ~200 lines U) — needed for scale
6. **Panel** (2,024 lines) — last, because it's mostly HTML/CSS/JS served by the webserver
