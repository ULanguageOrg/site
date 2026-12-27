/* js-to-u.js — JavaScript/TypeScript-to-U transpiler (browser-side).
 *
 * Uses acorn (if available) or a built-in recursive descent parser
 * to build an AST from JS/TS source, then emits U code.
 *
 * Handles:
 *   - ES6+ classes → d (data types)
 *   - Arrow functions, async/await → f / a f
 *   - Destructuring → tuple/field extraction
 *   - Template literals → string interpolation
 *   - import/export → o
 *   - Promise → async (a)
 *   - TypeScript type annotations → U type modifiers
 *   - 100+ stdlib mappings (Array, String, Object, JSON, Math, etc.)
 *
 * Variable marshaling:
 *   JS objects are by-reference → U +R (heap-allocated) for objects
 *   JS primitives are by-value → U default (stack)
 *   const → U default (immutable), let/var → U +M (mutable)
 *   null/undefined → U none
 *   this → t
 */

;(function (exports) {
'use strict'

// ── Type mapping (TypeScript → U) ───────────────────────────────────

var TYPE_MAP = {
  'string': 'S', 'number': 'R', 'boolean': 'L', 'void': 'none',
  'any': 'Tree', 'unknown': 'Tree', 'never': 'none', 'object': 'Tree',
  'null': 'none', 'undefined': 'none', 'bigint': 'I',
  'symbol': 'S', 'Function': 'F', 'Promise': 'Tree',
  'Array': '[]', 'Record': '{S: Tree}', 'Map': '{S: Tree}',
  'Set': '[Tree]', 'Date': 'DateTime', 'RegExp': 'S',
  'Error': 'Error', 'Buffer': '[B]', 'Uint8Array': '[B]',
  'Int32Array': '[I]', 'Float32Array': '[R]', 'Float64Array': '[R]',
  'ReadonlyArray': '[] +R', 'Readonly': '+R',
  'Partial': '+N', 'Required': '', 'Omit': 'Tree', 'Pick': 'Tree',
  'HTMLElement': 'Tree', 'Event': 'Tree', 'Response': 'Tree', 'Request': 'Tree',
}

// ── Function/method mapping ─────────────────────────────────────────

var CALL_MAP = {
  // JSON → U parallel JSON
  'JSON.stringify': 'JSON.encode', 'JSON.parse': 'JSON.decode',
  // Console
  'console.log': 'log', 'console.error': 'log.error',
  'console.warn': 'log.warn', 'console.info': 'log',
  'console.dir': 'log', 'console.table': 'log',
  'console.time': 'Timer.start', 'console.timeEnd': 'Timer.end',
  // Math
  'Math.floor': 'Math.floor', 'Math.ceil': 'Math.ceil',
  'Math.round': 'Math.round', 'Math.abs': 'Math.abs',
  'Math.min': 'Math.min', 'Math.max': 'Math.max',
  'Math.sqrt': 'Math.sqrt', 'Math.pow': 'Math.pow',
  'Math.random': 'Math.random', 'Math.log': 'Math.log',
  'Math.sin': 'Math.sin', 'Math.cos': 'Math.cos',
  'Math.tan': 'Math.tan', 'Math.PI': 'Math.PI', 'Math.E': 'Math.E',
  // Object
  'Object.keys': 'Tree.keys', 'Object.values': 'Tree.values',
  'Object.entries': 'Tree.entries', 'Object.assign': 'Tree.merge',
  'Object.freeze': '.c(+R)', 'Object.create': 'Tree',
  'Object.defineProperty': '.define_field',
  // Array
  'Array.isArray': '.is_list', 'Array.from': '[]',
  // Promise
  'Promise.all': 'Async.all', 'Promise.race': 'Async.race',
  'Promise.resolve': 'Async.resolve', 'Promise.reject': 'Async.reject',
  'Promise.allSettled': 'Async.all_settled',
  // Timing
  'setTimeout': 'Timer.after', 'setInterval': 'Timer.every',
  'clearTimeout': 'Timer.cancel', 'clearInterval': 'Timer.cancel',
  // Encoding
  'encodeURIComponent': 'URL.encode', 'decodeURIComponent': 'URL.decode',
  'encodeURI': 'URL.encode_full', 'decodeURI': 'URL.decode_full',
  'atob': 'Base64.decode', 'btoa': 'Base64.encode',
  // Global
  'parseInt': 'I', 'parseFloat': 'R', 'isNaN': '.is_nan',
  'isFinite': '.is_finite', 'String': 'S', 'Number': 'R', 'Boolean': 'L',
  // Node.js
  'require': 'o', 'process.exit': 'Process.exit',
  'process.env': 'Env', 'process.argv': 'Process.args',
  'Buffer.from': 'Bytes.from', 'Buffer.alloc': 'Bytes.alloc',
  // fetch
  'fetch': 'HTTP.fetch', 'Response.json': '.json',
}

// Method mappings (called on instances)
var METHOD_MAP = {
  // Array
  'push': 'append', 'pop': 'pop', 'shift': 'shift', 'unshift': 'prepend',
  'indexOf': 'index', 'includes': 'has', 'slice': 'slice', 'splice': 'splice',
  'join': 'join', 'map': 'map', 'filter': 'filter', 'reduce': 'reduce',
  'forEach': 'on', 'find': 'find', 'findIndex': 'find_index',
  'some': 'any', 'every': 'all', 'sort': 'sort', 'reverse': 'reverse',
  'flat': 'flatten', 'flatMap': 'flat_map', 'fill': 'fill',
  'entries': 'entries', 'keys': 'keys', 'values': 'values',
  'concat': '+', 'at': 'get',
  // String
  'trim': 'trim', 'trimStart': 'trim_start', 'trimEnd': 'trim_end',
  'toLowerCase': 'lower', 'toUpperCase': 'upper',
  'startsWith': 'starts_with', 'endsWith': 'ends_with',
  'replace': 'replace', 'replaceAll': 'replace_all',
  'split': 'split', 'substring': 'slice', 'substr': 'slice',
  'charAt': 'char_at', 'charCodeAt': 'char_code',
  'padStart': 'pad_start', 'padEnd': 'pad_end', 'repeat': 'repeat',
  'match': 'match', 'search': 'search', 'toString': 'to_s',
  // Map/Set
  'get': 'get', 'set': 'set', 'has': 'has', 'delete': 'remove',
  'clear': 'clear', 'size': 'len',
  // Promise
  'then': 'then', 'catch': 'x.on', 'finally': 'finally',
  // Date
  'getTime': 'timestamp', 'toISOString': 'to_iso', 'toJSON': 'to_json',
  // JSON
  'stringify': 'encode', 'parse': 'decode',
}

// ── Simple recursive descent parser ─────────────────────────────────
// (For when acorn isn't available — covers common patterns)

function JsToken(type, value, line) { this.type = type; this.value = value; this.line = line }

function tokenizeJs(source) {
  var tokens = [], pos = 0, line = 1
  while (pos < source.length) {
    var ch = source[pos]
    // Whitespace
    if (ch === '\n') { line++; pos++; continue }
    if (ch === ' ' || ch === '\t' || ch === '\r') { pos++; continue }
    // Comments
    if (ch === '/' && source[pos + 1] === '/') {
      while (pos < source.length && source[pos] !== '\n') pos++
      continue
    }
    if (ch === '/' && source[pos + 1] === '*') {
      pos += 2
      while (pos < source.length - 1 && !(source[pos] === '*' && source[pos + 1] === '/')) { if (source[pos] === '\n') line++; pos++ }
      pos += 2; continue
    }
    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      var quote = ch, start = pos++, val = ''
      if (ch === '`') {
        // Template literal — preserve for later conversion
        while (pos < source.length && source[pos] !== '`') {
          if (source[pos] === '\\') { val += source[pos] + source[pos + 1]; pos += 2 }
          else { if (source[pos] === '\n') line++; val += source[pos]; pos++ }
        }
        pos++
        tokens.push(new JsToken('TEMPLATE', val, line))
      } else {
        while (pos < source.length && source[pos] !== quote) {
          if (source[pos] === '\\') { val += source[pos] + source[pos + 1]; pos += 2 }
          else { val += source[pos]; pos++ }
        }
        pos++
        tokens.push(new JsToken('STRING', quote + val + quote, line))
      }
      continue
    }
    // Numbers
    if ((ch >= '0' && ch <= '9') || (ch === '.' && pos + 1 < source.length && source[pos + 1] >= '0' && source[pos + 1] <= '9')) {
      var nstart = pos
      if (ch === '0' && pos + 1 < source.length && (source[pos + 1] === 'x' || source[pos + 1] === 'o' || source[pos + 1] === 'b')) {
        pos += 2
        while (pos < source.length && /[0-9a-fA-F_n]/.test(source[pos])) pos++
      } else {
        while (pos < source.length && /[0-9._eEn]/.test(source[pos])) pos++
      }
      tokens.push(new JsToken('NUMBER', source.substring(nstart, pos), line))
      continue
    }
    // Identifiers / keywords
    if (/[a-zA-Z_$]/.test(ch)) {
      var istart = pos
      while (pos < source.length && /[a-zA-Z0-9_$]/.test(source[pos])) pos++
      var word = source.substring(istart, pos)
      tokens.push(new JsToken(/^(const|let|var|function|class|if|else|for|while|do|switch|case|default|break|continue|return|throw|try|catch|finally|new|delete|typeof|instanceof|in|of|void|import|export|from|as|async|await|yield|extends|implements|interface|type|enum|namespace|static|get|set|super|this|null|undefined|true|false|debugger|with)$/.test(word) ? 'KEYWORD' : 'IDENT', word, line))
      continue
    }
    // Operators
    var ops3 = ['===', '!==', '>>>', '**=', '&&=', '||=', '??=', '...']
    var ops2 = ['=>', '==', '!=', '<=', '>=', '&&', '||', '??', '**', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '?.']
    var matched = false
    for (var oi = 0; oi < ops3.length; oi++) {
      if (source.substring(pos, pos + 3) === ops3[oi]) { tokens.push(new JsToken('OP', ops3[oi], line)); pos += 3; matched = true; break }
    }
    if (!matched) for (var oi = 0; oi < ops2.length; oi++) {
      if (source.substring(pos, pos + 2) === ops2[oi]) { tokens.push(new JsToken('OP', ops2[oi], line)); pos += 2; matched = true; break }
    }
    if (!matched) { tokens.push(new JsToken('OP', ch, line)); pos++ }
  }
  tokens.push(new JsToken('EOF', '', line))
  return tokens
}

// ── Emitter ─────────────────────────────────────────────────────────

function JsEmitter() {
  this.output = []
  this.indent = 0
  this.messages = []
  this.imports = new Set()
}

JsEmitter.prototype.line = function (s) { this.output.push('\t'.repeat(this.indent) + s) }
JsEmitter.prototype.info = function (line, text) { this.messages.push({ line: line, text: text, type: 'info' }) }

JsEmitter.prototype.convert = function (source, isTS) {
  var tokens = tokenizeJs(source)
  var pos = 0

  // Helper: peek/advance
  function peek() { return tokens[pos] || { type: 'EOF', value: '' } }
  function advance() { return tokens[pos++] || { type: 'EOF', value: '' } }
  function match(type, value) {
    if (peek().type === type && (value === undefined || peek().value === value)) { advance(); return true }
    return false
  }
  function at(type, value) {
    return peek().type === type && (value === undefined || peek().value === value)
  }
  function skipSemicolons() { while (match('OP', ';')) {} }

  var self = this

  // ── Import handling ──
  function convertImport() {
    advance() // consume 'import'
    // import { X, Y } from 'mod'
    // import X from 'mod'
    // import * as X from 'mod'
    // import 'mod' (side-effect)

    if (at('STRING')) {
      var mod = advance().value.replace(/['"]/g, '')
      self.addJsImport(mod)
      return
    }

    // Skip the imported names — just get the module
    var depth = 0
    while (!at('EOF')) {
      if (at('KEYWORD', 'from')) break
      if (at('OP', '{')) depth++
      if (at('OP', '}')) depth--
      advance()
    }
    if (match('KEYWORD', 'from')) {
      var mod = advance().value.replace(/['"]/g, '')
      self.addJsImport(mod)
    }
  }

  // ── Statement-level conversion ──
  function convertStatement() {
    skipSemicolons()
    var t = peek()

    if (t.type === 'EOF') return false

    // import
    if (t.type === 'KEYWORD' && t.value === 'import') { convertImport(); skipSemicolons(); return true }

    // export
    if (t.type === 'KEYWORD' && t.value === 'export') {
      advance()
      if (match('KEYWORD', 'default')) {
        // export default → just emit the value
      }
      return convertStatement()
    }

    // class
    if (t.type === 'KEYWORD' && t.value === 'class') { convertClass(); return true }

    // function / async function
    if (t.type === 'KEYWORD' && t.value === 'function') { convertFunction(false); skipSemicolons(); return true }
    if (t.type === 'KEYWORD' && t.value === 'async') {
      advance()
      if (at('KEYWORD', 'function')) { convertFunction(true); skipSemicolons(); return true }
      // async arrow or expression
      pos--
    }

    // interface / type (TS) — skip
    if (isTS && t.type === 'KEYWORD' && (t.value === 'interface' || t.value === 'type')) {
      convertTsType()
      return true
    }

    // const/let/var
    if (t.type === 'KEYWORD' && (t.value === 'const' || t.value === 'let' || t.value === 'var')) {
      convertVarDecl()
      skipSemicolons()
      return true
    }

    // if/for/while/try/switch/return/throw
    if (t.type === 'KEYWORD') {
      switch (t.value) {
        case 'if': convertIf(); return true
        case 'for': convertFor(); return true
        case 'while': convertWhile(); return true
        case 'try': convertTry(); return true
        case 'return': convertReturn(); skipSemicolons(); return true
        case 'throw': convertThrow(); skipSemicolons(); return true
        case 'switch': convertSwitch(); return true
        case 'break': advance(); self.line('break'); skipSemicolons(); return true
        case 'continue': advance(); self.line('continue'); skipSemicolons(); return true
      }
    }

    // Expression statement — collect to semicolon/newline
    var expr = collectExpr()
    if (expr) {
      self.line(convertExpr(expr))
      skipSemicolons()
    }
    return true
  }

  // ── Collect tokens for an expression until delimiter ──
  function collectExpr() {
    var toks = [], depth = 0
    while (!at('EOF')) {
      if (depth === 0 && (at('OP', ';') || at('OP', '}'))) break
      if (at('OP', '(') || at('OP', '[') || at('OP', '{')) depth++
      if (at('OP', ')') || at('OP', ']') || at('OP', '}')) { if (depth === 0) break; depth-- }
      toks.push(advance())
    }
    return toks.length > 0 ? toks : null
  }

  // ── Convert collected expression tokens to U ──
  function convertExpr(toks) {
    var parts = []
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i]
      // Map known calls
      if (t.type === 'IDENT' || t.type === 'KEYWORD') {
        // Check for dotted access: obj.method
        var fullName = t.value
        while (i + 2 < toks.length && toks[i + 1].value === '.' && (toks[i + 2].type === 'IDENT' || toks[i + 2].type === 'KEYWORD')) {
          fullName += '.' + toks[i + 2].value
          i += 2
        }
        // Map full name
        if (CALL_MAP[fullName]) { parts.push(CALL_MAP[fullName]); continue }
        // Map this → t
        if (fullName === 'this') { parts.push('t'); continue }
        // Map null/undefined → none
        if (fullName === 'null' || fullName === 'undefined') { parts.push('none'); continue }
        if (fullName === 'true') { parts.push('true'); continue }
        if (fullName === 'false') { parts.push('false'); continue }

        // Check if last part is a known method
        var lastDot = fullName.lastIndexOf('.')
        if (lastDot >= 0) {
          var method = fullName.substring(lastDot + 1)
          if (METHOD_MAP[method]) {
            parts.push(fullName.substring(0, lastDot) + '.' + METHOD_MAP[method])
            continue
          }
        }
        parts.push(fullName)
        continue
      }

      // Template literal → string interpolation
      if (t.type === 'TEMPLATE') {
        var tmpl = t.value
        var result = []
        var re = /\$\{([^}]+)\}/g, m, lastIdx = 0
        while ((m = re.exec(tmpl)) !== null) {
          if (m.index > lastIdx) result.push('"' + tmpl.substring(lastIdx, m.index) + '"')
          result.push('S(' + m[1] + ')')
          lastIdx = re.lastIndex
        }
        if (lastIdx < tmpl.length) result.push('"' + tmpl.substring(lastIdx) + '"')
        parts.push(result.join(' + ') || '""')
        continue
      }

      // Operators
      if (t.type === 'OP') {
        if (t.value === '===') { parts.push('=='); continue }
        if (t.value === '!==') { parts.push('!='); continue }
        if (t.value === '=>') { parts.push('=>'); continue }
        if (t.value === '??') { parts.push('??'); continue }
        if (t.value === '?.') { parts.push('.'); continue }
        if (t.value === '...') { parts.push('...'); continue }
        if (t.value === 'new') continue  // U doesn't need new
      }

      // Pass through
      parts.push(t.value)
    }
    return parts.join(' ').replace(/\s+/g, ' ').replace(/ \. /g, '.').replace(/ \( /g, '(').replace(/ \) /g, ')').replace(/ , /g, ', ').replace(/ ;/g, '')
  }

  // ── Class ──
  function convertClass() {
    advance() // consume 'class'
    var name = advance().value
    var base = ''
    if (match('KEYWORD', 'extends')) base = ' : ' + advance().value
    // TS: implements
    if (match('KEYWORD', 'implements')) {
      while (!at('OP', '{') && !at('EOF')) advance()
    }
    self.line('d ' + name + base)
    self.indent++
    if (match('OP', '{')) {
      while (!at('OP', '}') && !at('EOF')) {
        skipSemicolons()
        if (at('OP', '}')) break
        convertClassMember()
      }
      match('OP', '}')
    }
    self.indent--
    self.line('')
  }

  function convertClassMember() {
    var isStatic = match('KEYWORD', 'static')
    var isAsync = match('KEYWORD', 'async')
    var isGet = at('KEYWORD', 'get') && tokens[pos + 1] && tokens[pos + 1].type === 'IDENT'
    var isSet = at('KEYWORD', 'set') && tokens[pos + 1] && tokens[pos + 1].type === 'IDENT'
    if (isGet) advance()
    if (isSet) advance()

    var name = advance().value
    if (name === 'constructor') name = '__init__'

    // Method
    if (at('OP', '(')) {
      var prefix = (isAsync ? 'a ' : '') + 'f' + (isStatic ? '+G' : '')
      var params = collectParens()
      var retType = ''
      if (isTS && match('OP', ':')) {
        retType = collectTsType()
      }
      self.line(prefix + ' ' + name + '(' + convertParams(params) + ') -> ' + (retType || 'Tree'))
      self.indent++
      convertBlock()
      self.indent--
      return
    }

    // Property with TS type
    if (isTS && match('OP', ':')) {
      var typ = collectTsType()
      var val = ''
      if (match('OP', '=')) {
        var expr = collectExpr()
        val = ' = ' + (expr ? convertExpr(expr) : 'none')
      }
      var mod = isStatic ? ' +G' : ''
      self.line(name + ': ' + typ + mod + (val || ' = ' + defaultForUType(typ)))
      skipSemicolons()
      return
    }

    // Property with value
    if (match('OP', '=')) {
      var expr = collectExpr()
      var mod = isStatic ? ' +G' : ''
      self.line(name + ': Tree' + mod + ' +M = ' + (expr ? convertExpr(expr) : 'none'))
      skipSemicolons()
    }
  }

  // ── Function ──
  function convertFunction(isAsync) {
    advance() // consume 'function'
    var isGenerator = match('OP', '*')
    var name = at('IDENT') ? advance().value : '_anonymous'
    var params = collectParens()
    var retType = ''
    if (isTS && match('OP', ':')) retType = collectTsType()
    var prefix = (isAsync ? 'a ' : '') + 'f'
    self.line(prefix + ' ' + name + '(' + convertParams(params) + ') -> ' + (retType || 'Tree'))
    self.indent++
    convertBlock()
    self.indent--
    self.line('')
  }

  // ── Variable declaration ──
  function convertVarDecl() {
    var kind = advance().value  // const/let/var
    var isMut = kind !== 'const'

    // Destructuring: const { a, b } = expr  or  const [a, b] = expr
    if (at('OP', '{') || at('OP', '[')) {
      var destructToks = []
      var depth = 0
      while (!at('EOF')) {
        if (at('OP', '{') || at('OP', '[')) depth++
        if (at('OP', '}') || at('OP', ']')) { depth--; destructToks.push(advance()); if (depth === 0) break }
        destructToks.push(advance())
      }
      // TS type annotation
      if (isTS && match('OP', ':')) collectTsType()
      if (match('OP', '=')) {
        var valToks = collectExpr()
        var val = valToks ? convertExpr(valToks) : 'none'
        // Extract names from destructuring
        var names = []
        for (var di = 0; di < destructToks.length; di++) {
          if (destructToks[di].type === 'IDENT') names.push(destructToks[di].value)
        }
        var tmp = '_d_' + (peek().line || 0)
        self.line(tmp + ' = ' + val)
        for (var ni = 0; ni < names.length; ni++) {
          var mod = isMut ? ': Tree +M' : ''
          self.line(names[ni] + mod + ' = ' + tmp + '.' + names[ni])
        }
      }
      return
    }

    var name = advance().value
    var tsType = ''
    if (isTS && match('OP', ':')) tsType = collectTsType()
    var mod = isMut ? ' +M' : ''
    if (match('OP', '=')) {
      var valToks = collectExpr()
      var val = valToks ? convertExpr(valToks) : 'none'
      var typeStr = tsType ? ': ' + tsType : ''
      self.line(name + typeStr + mod + ' = ' + val)
    } else {
      var typeStr = tsType ? ': ' + tsType : ': Tree'
      self.line(name + typeStr + mod + ' = ' + defaultForUType(tsType || 'Tree'))
    }
  }

  // ── Control flow ──
  function convertIf() {
    advance() // 'if'
    var cond = collectParens()
    self.line(convertExpr(cond) + ' ? (')
    self.indent++
    convertBlock()
    self.indent--
    if (match('KEYWORD', 'else')) {
      if (at('KEYWORD', 'if')) {
        self.line(') !')
        convertIf()
        return
      }
      self.line(') ! (')
      self.indent++
      convertBlock()
      self.indent--
    }
    self.line(')')
  }

  function convertFor() {
    advance() // 'for'
    // for await
    var isAwait = match('KEYWORD', 'await')
    // for...of / for...in
    if (match('OP', '(')) {
      var first = advance()
      if (first.type === 'KEYWORD' && (first.value === 'const' || first.value === 'let' || first.value === 'var')) {
        first = advance()
      }
      var varName = first.value
      if (at('KEYWORD', 'of') || at('KEYWORD', 'in')) {
        var isIn = advance().value === 'in'
        var iterToks = []
        var depth = 0
        while (!at('EOF')) {
          if (at('OP', ')') && depth === 0) break
          if (at('OP', '(')) depth++
          if (at('OP', ')')) depth--
          iterToks.push(advance())
        }
        match('OP', ')')
        var iter = convertExpr(iterToks)
        if (isIn) iter += '.keys()'
        var prefix = isAwait ? 'a ' : ''
        self.line(prefix + iter + '.on(' + varName + ' => (')
        self.indent++
        convertBlock()
        self.line('none')
        self.indent--
        self.line('))')
        return
      }
      // C-style for — collect three parts
      pos -= 2  // back up
      var allToks = []
      depth = 1
      while (!at('EOF')) {
        if (at('OP', '(')) depth++
        if (at('OP', ')')) { depth--; if (depth === 0) { advance(); break } }
        allToks.push(advance())
      }
      // Simple: emit as while loop
      self.line('// for loop (C-style)')
      self.line(convertExpr(allToks))
      convertBlock()
      return
    }
  }

  function convertWhile() {
    advance()
    var cond = collectParens()
    self.line(convertExpr(cond) + ' ? (')
    self.indent++
    convertBlock()
    self.line('none')
    self.indent--
    self.line(')')
  }

  function convertTry() {
    advance() // 'try'
    convertBlock()
    if (match('KEYWORD', 'catch')) {
      var errName = 'err'
      if (match('OP', '(')) {
        errName = advance().value
        // TS type
        if (isTS && match('OP', ':')) collectTsType()
        match('OP', ')')
      }
      self.line('x.on(Error, ' + errName + ' => (')
      self.indent++
      convertBlock()
      self.line('none')
      self.indent--
      self.line('))')
    }
    if (match('KEYWORD', 'finally')) {
      self.line('// finally')
      convertBlock()
    }
  }

  function convertReturn() {
    advance()
    var expr = collectExpr()
    if (expr && expr.length > 0) {
      self.line('r => ' + convertExpr(expr))
    } else {
      self.line('r => none')
    }
  }

  function convertThrow() {
    advance()
    var expr = collectExpr()
    self.line('x => ' + (expr ? convertExpr(expr) : 'Error("unknown")'))
  }

  function convertSwitch() {
    advance() // 'switch'
    var cond = collectParens()
    var condStr = convertExpr(cond)
    match('OP', '{')
    while (!at('OP', '}') && !at('EOF')) {
      if (match('KEYWORD', 'case')) {
        var caseToks = []
        while (!at('OP', ':') && !at('EOF')) caseToks.push(advance())
        match('OP', ':')
        self.line(condStr + ' == ' + convertExpr(caseToks) + ' ? (')
        self.indent++
        while (!at('KEYWORD', 'case') && !at('KEYWORD', 'default') && !at('OP', '}') && !at('EOF')) {
          if (at('KEYWORD', 'break')) { advance(); skipSemicolons(); break }
          convertStatement()
        }
        self.indent--
        self.line(')')
      } else if (match('KEYWORD', 'default')) {
        match('OP', ':')
        self.line('// default')
        while (!at('OP', '}') && !at('EOF')) {
          if (at('KEYWORD', 'break')) { advance(); skipSemicolons(); break }
          convertStatement()
        }
      }
    }
    match('OP', '}')
  }

  // ── Block ──
  function convertBlock() {
    if (match('OP', '{')) {
      while (!at('OP', '}') && !at('EOF')) convertStatement()
      match('OP', '}')
    } else {
      convertStatement()
    }
  }

  // ── Helpers ──
  function collectParens() {
    var toks = [], depth = 0
    if (match('OP', '(')) depth = 1
    while (!at('EOF')) {
      if (at('OP', '(')) depth++
      if (at('OP', ')')) { depth--; if (depth === 0) { advance(); break } }
      toks.push(advance())
    }
    return toks
  }

  function convertParams(toks) {
    var params = [], current = [], depth = 0
    for (var i = 0; i < toks.length; i++) {
      if (toks[i].value === ',' && depth === 0) {
        if (current.length > 0) params.push(convertOneParam(current))
        current = []
      } else {
        if (toks[i].value === '(' || toks[i].value === '{' || toks[i].value === '[') depth++
        if (toks[i].value === ')' || toks[i].value === '}' || toks[i].value === ']') depth--
        current.push(toks[i])
      }
    }
    if (current.length > 0) params.push(convertOneParam(current))
    return params.join(', ')
  }

  function convertOneParam(toks) {
    var name = '', uType = '', defaultVal = '', isRest = false
    for (var i = 0; i < toks.length; i++) {
      if (toks[i].value === '...') { isRest = true; continue }
      if (toks[i].value === ':' && isTS) {
        // Collect type
        i++
        var typeParts = []
        while (i < toks.length && toks[i].value !== '=') { typeParts.push(toks[i].value); i++ }
        uType = mapTsType(typeParts.join(' '))
        i--
        continue
      }
      if (toks[i].value === '=') {
        i++
        var defParts = []
        while (i < toks.length) { defParts.push(toks[i]); i++ }
        defaultVal = ' = ' + convertExpr(defParts)
        break
      }
      if (toks[i].type === 'IDENT' && !name) name = toks[i].value
    }
    if (isRest) return name + ': [' + (uType || 'Tree') + ']'
    return name + (uType ? ': ' + uType : '') + defaultVal
  }

  function convertTsType() {
    var toks = [], depth = 0
    while (!at('EOF')) {
      if (depth === 0 && (at('OP', '{') || at('OP', '=') || at('OP', ',') || at('OP', ')') || at('OP', ';'))) break
      if (at('OP', '<') || at('OP', '(')) depth++
      if (at('OP', '>') || at('OP', ')')) depth--
      toks.push(advance())
    }
    return mapTsType(toks.map(function (t) { return t.value }).join(' '))
  }

  function collectTsType() { return convertTsType() }

  function mapTsType(raw) {
    raw = raw.trim()
    if (TYPE_MAP[raw]) return TYPE_MAP[raw]
    if (raw.endsWith('[]')) return '[' + (mapTsType(raw.slice(0, -2)) || 'Tree') + ']'
    if (raw.indexOf('|') >= 0) {
      var parts = raw.split('|').map(function (s) { return s.trim() })
      if (parts.indexOf('null') >= 0 || parts.indexOf('undefined') >= 0) {
        var real = parts.filter(function (p) { return p !== 'null' && p !== 'undefined' })
        return (real.length === 1 ? mapTsType(real[0]) : 'Tree') + ' +N'
      }
      return 'Tree'
    }
    return TYPE_MAP[raw] || raw
  }

  function defaultForUType(t) {
    if (t === 'S') return '""'
    if (t === 'I' || t === 'R') return '0'
    if (t === 'L') return 'false'
    if (t.startsWith('[')) return '[]'
    if (t.startsWith('{')) return '{}'
    return 'none'
  }

  // ── TS interface/type → d ──
  function convertTsType_decl() {
    var kind = advance().value  // 'interface' or 'type'
    var name = advance().value

    if (kind === 'type') {
      // type X = ... → skip (type alias)
      match('OP', '=')
      while (!at('OP', ';') && !at('EOF') && !at('KEYWORD')) advance()
      skipSemicolons()
      self.info(0, 'Type alias "' + name + '" — mapped to Tree')
      return
    }

    // interface → d
    var base = ''
    if (match('KEYWORD', 'extends')) {
      var bases = [advance().value]
      while (match('OP', ',')) bases.push(advance().value)
      base = ' : ' + bases.join(', ')
    }
    self.line('d ' + name + base)
    self.indent++
    if (match('OP', '{')) {
      while (!at('OP', '}') && !at('EOF')) {
        skipSemicolons()
        if (at('OP', '}')) break
        var isOptional = false
        var fieldName = advance().value
        if (match('OP', '?')) isOptional = true
        if (match('OP', ':')) {
          var fieldType = collectTsType()
          var mod = isOptional ? ' +N' : ''
          self.line(fieldName + ': ' + fieldType + mod)
        }
        skipSemicolons()
        match('OP', ',')
      }
      match('OP', '}')
    }
    self.indent--
    self.line('')
  }

  // Wire up TS type handling
  var origConvertTsType = convertTsType
  function convertTsTypeDecl() { return convertTsType_decl() }

  // ── Main loop ──

  // Add standard imports
  self.imports.add('Formats/JSON')

  while (convertStatement()) {}

  // Prepend imports
  var importLines = []
  self.imports.forEach(function (imp) { importLines.push('o "' + imp + '"') })
  if (importLines.length > 0) importLines.push('')

  return importLines.join('\n') + '\n' + self.output.join('\n')
}

JsEmitter.prototype.addJsImport = function (mod) {
  // Map npm packages to U stdlib
  var npmMap = {
    'express': 'Network/App', 'koa': 'Network/App', 'fastify': 'Network/App',
    'axios': 'Network/HTTP', 'node-fetch': 'Network/HTTP', 'got': 'Network/HTTP',
    'ws': 'Network/WebSocket', 'socket.io': 'Network/WebSocket',
    'fs': 'System/Files', 'path': 'System/Files', 'os': 'System',
    'crypto': 'Crypto', 'http': 'Network/HTTP', 'https': 'Network/HTTP',
    'url': 'Network/URL', 'querystring': 'Network/URL',
    'events': 'Events', 'stream': 'Streams', 'util': 'System',
    'child_process': 'System/Process', 'cluster': 'System/Cluster',
    'zlib': 'Compression', 'buffer': 'Bytes',
    'lodash': '', 'underscore': '', 'ramda': '',
    'moment': 'Time/DateTime', 'dayjs': 'Time/DateTime', 'date-fns': 'Time/DateTime',
    'uuid': 'Crypto/UUID', 'bcrypt': 'Crypto/BCrypt',
    'jsonwebtoken': 'Crypto/JWT', 'cors': 'Network/CORS',
    'dotenv': 'System/Env', 'config': 'System/Config',
    'pg': 'Database/Postgres', 'mysql2': 'Database/MySQL',
    'mongodb': 'Database/Mongo', 'redis': 'Database/Redis',
    'sequelize': 'Database', 'prisma': 'Database', 'typeorm': 'Database',
    'jest': 'Test', 'mocha': 'Test', 'chai': 'Test',
  }
  // Relative imports
  if (mod.startsWith('.')) {
    this.imports.add(mod.replace(/^\.\//, '').replace(/\.(js|ts|mjs|cjs)$/, ''))
    return
  }
  var base = mod.split('/')[0]
  if (npmMap[base] !== undefined) {
    if (npmMap[base]) this.imports.add(npmMap[base])
    else this.info(0, 'Package "' + mod + '" — utility library, functions mapped inline')
  } else {
    this.imports.add('Compat/JS/' + mod.replace(/\//g, '/'))
    this.info(0, 'Unknown package "' + mod + '" — mapped to Compat/JS/' + mod)
  }
}

// ── Entry points ────────────────────────────────────────────────────

function convertJS(source, options) {
  var emitter = new JsEmitter(options)
  var code = emitter.convert(source, false)
  return { code: code, messages: emitter.messages, ufCount: emitter.ufCount || 0, partial: !!(options && options.partial) }
}

function convertTS(source, options) {
  var emitter = new JsEmitter(options)
  var code = emitter.convert(source, true)
  return { code: code, messages: emitter.messages, ufCount: emitter.ufCount || 0, partial: !!(options && options.partial) }
}

exports.convertJS = convertJS
exports.convertTS = convertTS
exports.CALL_MAP = CALL_MAP
exports.METHOD_MAP = METHOD_MAP
exports.TYPE_MAP = TYPE_MAP

})(typeof module !== 'undefined' ? module.exports : (window.JsToU = {}))
