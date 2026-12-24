# Stdlib.md — U Standard Library: Strings, Bytes, Encoding, Utilities

Methods are snake_case. Organized by the type they live on.

## S — String instance methods

### Case and formatting (all Unicode-aware)
```
"hello world".upper()                   // → "HELLO WORLD"
"HELLO WORLD".lower()                   // → "hello world"
"hello world".capitalize()              // → "Hello world" (first char)
"hello world".to_capitalized()          // → "Hello World" (every word)
"straße".upper()                        // → "STRASSE" (Unicode case folding)
"café".capitalize()                     // → "Café"
"CamelCase".to_snake_case()             // → "camel_case"
```

All string operations are Unicode-aware by default. No `mb_` prefix like PHP, no locale variants like C. `S` is UTF-8, `.length` counts characters not bytes, `.upper()` handles full Unicode case folding. For raw byte access, use `.bytes()` → `[B]`.

### Trimming and padding
```
"  hello  ".strip()                     // → "hello"
"  hello  ".trim_start()                // → "hello  "
"  hello  ".trim_end()                  // → "  hello"
"7".pad_start(3, "0")                   // → "007"
"hi".pad_end(5, ".")                    // → "hi..."
```

### Search and match
```
"hello world".has("world")              // → true
"hello world".index("world")            // → 7 (1-based) or none
"hello world".starts_with("hello")      // → true
"hello world".ends_with("world")        // → true
"hello world".replace("world", "U")     // → "hello U"
"hello world".replace_all("l", "L")     // → "heLLo worLd"
```

### Splitting, joining, slicing
```
"a,b,c".split(",")                      // → ["a", "b", "c"]
"a1b2c".split(Regex`\d`)               // → ["a", "b", "c", ""] (regex split)
["a", "b", "c"].join(", ")              // → "a, b, c" (array.join)
", ".join(["a", "b", "c"])              // → "a, b, c" (delimiter.join)
"hello".chars()                         // → ["h", "e", "l", "l", "o"]
"hello".slice(2, 4)                     // → "ell" (1-based inclusive)
"hello".length                          // → 5
"hello".is_empty()                      // → false
"ab".repeat(3)                          // → "ababab"
```

### URL and query string
```
"https://example.com/path?a=1".parse_url()          // → {scheme, host, port, path, query, fragment}
"?a=1&b=2".query_field("a")                         // → "1"
"?a=1&b=2".query_field("c", "3")                    // → "?a=1&b=2&c=3"
"https://a.com/x".same_domain("https://a.com/y")    // → true
"https://example.com".is_url()                       // → true
"192.168.1.1".is_ip_address()                        // → true
```

### Detection / matching
```
"email me@a.com or call 555-1234".match_types(["email", "phone"])
// → {email: ["me@a.com"], phone: ["555-1234"]}

// Supported types: "url", "email", "phone", "twitter", "qbix_user_id"
```

### Encoding (S → [B])
```
"hello".bytes()                         // → [B] (UTF-8 bytes)
"hello".to_n8()                         // → [N8+N] (per-element: 0→none)
"hello".assert_n8()                     // → [N8] (throws if nulls)
```

### Hashing
```
"hello".hash_code()                     // → I (deterministic, matches JS and PHP)
"hello".md5()                           // → S (hex digest)
"hello".sha256()                        // → S (hex digest)
```

### HTML encoding
```
"<b>hi</b>".encode_html()              // → "&lt;b&gt;hi&lt;/b&gt;"
"&lt;b&gt;".decode_html()              // → "<b>"
```

### Normalization
```
"Hello World!".normalize()              // → "hello_world_"
"Hello World!".normalize("-")           // → "hello-world-"
"CamelCase".to_snake_case()             // → "camel_case"
"remove\u200Bthis".remove_invisible()   // → "removethis"
```

### Numeric conversion
```
"ff".hex_to_decimal()                   // → "255"
"255".decimal_to_hex()                  // → "ff"
I("42")                                 // → 42 (parse, throws if invalid)
I+N("abc")                              // → none
R("3.14")                               // → 3.14
```

### Interpolation
```
// Note: backtick strings handle this at the language level:
`Hello, {{name}}!`                      // → S (resolved from scope)

// For runtime interpolation with dynamic field maps:
"Hello, {{name}}!".interpolate({name: "Greg"})   // → "Hello, Greg!"
"Item {{1}}: {{2}}".interpolate(["Book", "$5"])   // → "Item Book: $5"
```

### Regex (PCRE2)
```
pat = Regex`(\d{4})-(\d{2})-(\d{2})`

"born 1990-05-14".match(pat)            // → Match+N (first match or none)
"1990-05-14 and 2024-01-01".match_all(pat) // → [Match]
"hello world".replace(Regex`\w+`, "X")  // → "X world" (first)
"hello world".replace_all(Regex`\w+`, "X") // → "X X"
"a1b2c3".split(Regex`\d`)               // → ["a", "b", "c", ""]
"test@a.com".is_match(Regex`\S+@\S+`)  // → true (fast, no capture)

// Match object:
m = "2024-01-15".match(pat)
m.text                                   // → "2024-01-15"
m.start                                  // → 1 (1-based)
m.groups                                 // → ["2024", "01", "15"]
m.named                                  // → {} (no named groups in this pattern)

// Named groups:
pat2 = Regex`(?<year>\d{4})-(?<month>\d{2})`
m2 = "2024-01".match(pat2)
m2.named["year"]                         // → "2024"

// Replace with function:
"hello world".replace_all(Regex`\w+`, (m) => m.text.to_upper())
                                         // → "HELLO WORLD"
```

Regex flavor is PCRE2 — named groups, lookahead/lookbehind, atomic groups, possessive quantifiers, Unicode categories (`\p{L}`), recursive subpatterns. All patterns are compile-time validated via `Regex``\`` — syntax errors and ReDoS patterns are caught before runtime.

### Obfuscation
```
"secret".obfuscate(" ")                 // → S (obfuscated)
obfuscated.deobfuscate(" ")             // → "secret"
```

### ID splitting (for filesystem sharding)
```
"abcdefghij".split_id(3, "/")          // → "abc/def/ghi/j"
"abc/def/ghi/j".join_id("/")           // → "abcdefghij"
```

## [B] — Byte buffer instance methods

### Display and inspection
```
buf.display()                           // → "[B](6 bytes: 8950…0d0a)" or "[B](5: \"Hello\")"
buf.length                              // → I
buf.slice(1, 4)                         // → [B]
```

### Encoding ([B] → S)
```
buf.to_hex()                            // → "89504e470d0a"
buf.to_base64()                         // → "iVBORw0K..." (RFC 4648)
buf.to_base64url()                      // → URL-safe, no padding
buf.to_base32()                         // → lowercase RFC 4648, no padding
buf.to_utf8()                           // → S+N (none if invalid UTF-8)
buf.to_ascii()                          // → S+N (none if any byte > 127)
```

### Safe byte conversion
```
buf.to_n8()                             // → [N8+N] (per-element: 0→none, 1-255→N8)
buf.assert_n8()                         // → [N8] (throws if any byte is 0)
```

### Hashing
```
buf.sha256()                            // → [B] (32 bytes raw digest)
buf.sha256_hex()                        // → S ("a7ffc6f8...")
buf.md5()                               // → [B] (16 bytes raw digest)
buf.hmac_sha1(key)                      // → [B] (20 bytes)
```

### Content addressing
```
buf.cid()                               // → S (CIDv1 with raw codec + sha2-256)
```

## [N8] — Natural byte array instance methods

```
ascii.to_bytes()                        // → [B] (zero-cost widening)
ascii.to_hex()                          // → S
ascii.to_base64()                       // → S
ascii.display()                         // → "[N8](5: \"hello\")"
ascii.length                            // → I
```

## S — Static / constructor methods (decoding)

```
S.from_hex("89504e47")                  // → [B]+N (none if invalid hex)
S.from_base64("iVBORw0K")              // → [B]+N (none if invalid)
S.from_base64url("iVA")                // → [B]+N
S.from_utf8(buf)                        // → S+N (none if invalid UTF-8)
S.from_ascii(buf)                       // → S+N (accepts [B] or [N8])
S.from_encoding(buf, "latin1")          // → S+N (legacy encoding → UTF-8)
S.from_encoding(buf, "shift_jis")       // → S+N (IANA encoding names)
"café".to_encoding("latin1")            // → [B]+N (none if chars don't fit)
```

`S` is always UTF-8 internally. Legacy encodings (Latin-1, Shift_JIS, Windows-1252, EUC-KR, etc.) are a boundary concern — decode on input, encode on output. MySQL's `utf8mb4` is standard UTF-8; no special handling needed.

## Crypto module

```
o Crypto

Crypto.random_string(8)                 // → S (cryptographic, lowercase alpha)
Crypto.random_string(8, "0123456789")   // → S (custom alphabet)
Crypto.random_hex(16)                   // → S (hex string)
Crypto.random_bytes(32)                 // → [B]
Crypto.uuid()                           // → S (v4 UUID)
Crypto.hmac_sha1(data, secret)          // → S (hex)
Crypto.signature(data, secret)          // → S (HMAC-SHA1 of serialized data)
Crypto.sign(data, field_keys, secret)   // → data with signature inserted
```

## JSON module

```
o JSON

JSON.parse(str)                         // → Tree+N (none if invalid)
JSON.stringify(val)                     // → S
JSON.is_valid(str)                      // → L
```

## URL module

```
o URL

URL.encode(str)                         // → S (percent-encoded)
URL.decode(str)                         // → S+N
URL.encode_component(str)               // → S
URL.build_query({a: "1", b: "2"})       // → "a=1&b=2"
URL.parse_query("a=1&b=2")             // → {a: "1", b: "2"}
```

## CSV module

```
o CSV

CSV.parse(input, ",")                   // → [[S]] (rows of fields)
CSV.lines(input)                        // → [S] (raw lines respecting enclosure)
```

## Base encoding module

```
o Base

Base.hex_to_base64("ff00")             // → S
Base.base64_to_hex("iVA=")             // → S
Base.hex_to_url_encoded("ff00")         // → "%ff%00"
```

## Path module

```
o Path

Path.normalize(path)                    // → S (OS-appropriate separators)
Path.split_id("abcdef", 3)             // → "abc/def" (filesystem sharding)
Path.join_id("abc/def")                // → "abcdef"
Path.can_read(path)                    // → L (capability-gated: +IO required)
Path.can_write(path)                   // → L (capability-gated: +IO required)
```

## Variant / A-B testing

```
o Variant

Variant.assign(session_id, index, segments: 2, seed: 0xBABE) // → L
// Deterministic, consistent across PHP/JS/U runtimes
// Uses FNV-1a / MurmurHash-inspired mixing
```

## Notes on design

### Why instance methods on S and [B]?

Encoding and hashing are things you do TO a string or buffer. `buf.to_hex()` reads naturally. `Hex.encode(buf)` doesn't — it forces you to think about which module has the function.

### Why snake_case?

U uses snake_case for all identifiers. `to_hex` not `toHex`, `hash_code` not `hashCode`, `parse_url` not `parseUrl`. This applies to methods, functions, variables, and module names. The only exceptions are type names (`S`, `I`, `N8`, `Tree`) and modifiers (`+R`, `+V`, `+M`).

### Capability gating

Methods that touch the filesystem (`Path.can_read`, `Path.can_write`) require `+IO`. Methods that use cryptographic randomness (`Crypto.random_bytes`, `Crypto.uuid`) require `+Crypto`. Pure computation methods (`S.to_upper`, `[B].to_hex`, `JSON.parse`) require no capabilities.

### Compatibility with Qbix Platform

These methods are designed so that PHP and JS code transpiled from the Qbix Platform maps cleanly:

| PHP / JS | U |
|----------|---|
| `Q_Utils::hashCode($s)` | `s.hash_code()` |
| `Q_Utils::randomHexString(16)` | `Crypto.random_hex(16)` |
| `Q_Utils::hexToBase64($h)` | `Base.hex_to_base64(h)` |
| `Q_Utils::signature($data, $secret)` | `Crypto.signature(data, secret)` |
| `Q_Utils::uuid()` | `Crypto.uuid()` |
| `$s->encodeHTML()` / `s.encodeHTML()` | `s.encode_html()` |
| `$s->parseUrl()` / `s.parseUrl()` | `s.parse_url()` |
| `$s->interpolate($fields)` | `s.interpolate(fields)` |
| `JSON.isValid(s)` | `JSON.is_valid(s)` |
| `Q_Utils::normalize($text)` | `text.normalize()` |
| `Q_Utils::splitId($id, 3)` | `Path.split_id(id, 3)` |
| `Q_Utils::toBase64($input)` | `input.to_base64()` or `Base.to_base64(input)` |
| `Q_Utils::cid($content)` | `content.bytes().cid()` |
