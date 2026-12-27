/* py-lexer.js — Python tokenizer for the py-to-u transpiler.
 *
 * Produces tokens from Python source: keywords, identifiers, strings
 * (single/double/triple-quoted, f-strings, raw strings), numbers,
 * operators, delimiters, INDENT/DEDENT/NEWLINE.
 *
 * Python's significant whitespace is handled by tracking an indent
 * stack and emitting INDENT/DEDENT tokens at the start of each logical line.
 */

;(function (exports) {
'use strict'

var KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await',
  'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
  'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
  'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try',
  'while', 'with', 'yield'
])

var OPERATORS = [
  '**=', '//=', '>>=', '<<=', '!=', '==', '<=', '>=', ':=',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '@=',
  '->', '**', '//', '>>', '<<', '...', '&&', '||',
  '+', '-', '*', '/', '%', '&', '|', '^', '~', '<', '>', '=',
  '(', ')', '[', ']', '{', '}', ',', ':', '.', ';', '@', '!', '?'
]

function Token(type, value, line, col) {
  this.type = type
  this.value = value
  this.line = line
  this.col = col
}

function tokenize(source) {
  var tokens = []
  var lines = source.split('\n')
  var indentStack = [0]
  var parenDepth = 0  // inside (), [], {} — no INDENT/DEDENT/NEWLINE

  for (var lineNum = 0; lineNum < lines.length; lineNum++) {
    var raw = lines[lineNum]
    var line = lineNum + 1

    // Skip blank lines and comment-only lines (but still track them)
    var stripped = raw.replace(/^\s+/, '')
    if (stripped === '' || stripped[0] === '#') {
      if (parenDepth === 0 && stripped === '' && tokens.length > 0) {
        tokens.push(new Token('NEWLINE', '\\n', line, 0))
      }
      continue
    }

    // ── Indentation ──
    if (parenDepth === 0) {
      var indent = 0
      for (var ci = 0; ci < raw.length; ci++) {
        if (raw[ci] === ' ') indent++
        else if (raw[ci] === '\t') indent += 4
        else break
      }

      var top = indentStack[indentStack.length - 1]
      if (indent > top) {
        indentStack.push(indent)
        tokens.push(new Token('INDENT', indent, line, 0))
      } else {
        while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
          indentStack.pop()
          tokens.push(new Token('DEDENT', indent, line, 0))
        }
      }
    }

    // ── Tokenize the line ──
    var pos = raw.search(/\S/)
    if (pos < 0) continue

    while (pos < raw.length) {
      var ch = raw[pos]

      // Whitespace
      if (ch === ' ' || ch === '\t') { pos++; continue }

      // Comment
      if (ch === '#') break

      // String literals (single, double, triple, f-strings, raw, byte)
      var strPrefix = ''
      if ((ch === 'f' || ch === 'r' || ch === 'b' || ch === 'F' || ch === 'R' || ch === 'B') &&
          pos + 1 < raw.length && (raw[pos + 1] === '"' || raw[pos + 1] === "'")) {
        strPrefix = ch
        pos++
        ch = raw[pos]
      }
      if ((ch === 'f' || ch === 'r' || ch === 'b') && pos + 1 < raw.length &&
          (raw[pos + 1] === 'r' || raw[pos + 1] === 'b' || raw[pos + 1] === 'f') &&
          pos + 2 < raw.length && (raw[pos + 2] === '"' || raw[pos + 2] === "'")) {
        strPrefix = ch + raw[pos + 1]
        pos += 2
        ch = raw[pos]
      }

      if (ch === '"' || ch === "'") {
        var quote = ch
        var triple = false
        var strStart = pos
        var strCol = pos

        // Check for triple quotes
        if (pos + 2 < raw.length && raw[pos + 1] === quote && raw[pos + 2] === quote) {
          triple = true
          pos += 3
          // Triple-quoted: scan across lines
          var val = ''
          var found = false
          while (lineNum < lines.length) {
            var searchFrom = (val === '') ? pos : 0
            var endIdx = -1
            for (var si = searchFrom; si < lines[lineNum].length - 2; si++) {
              if (lines[lineNum][si] === quote && lines[lineNum][si + 1] === quote && lines[lineNum][si + 2] === quote) {
                // Check it's not escaped
                var bs = 0
                for (var bi = si - 1; bi >= 0 && lines[lineNum][bi] === '\\'; bi--) bs++
                if (bs % 2 === 0) { endIdx = si; break }
              }
            }
            if (endIdx >= 0) {
              val += lines[lineNum].substring(val === '' && lineNum === line - 1 ? pos : 0, endIdx)
              pos = endIdx + 3
              found = true
              break
            }
            val += (val === '' ? lines[lineNum].substring(pos) : lines[lineNum]) + '\n'
            lineNum++
            if (lineNum < lines.length) raw = lines[lineNum]
          }
          tokens.push(new Token('STRING', strPrefix + quote + quote + quote + val + quote + quote + quote, line, strCol))
          continue
        }

        // Single-quoted string
        pos++
        var sval = ''
        while (pos < raw.length && raw[pos] !== quote) {
          if (raw[pos] === '\\' && pos + 1 < raw.length) {
            sval += raw[pos] + raw[pos + 1]
            pos += 2
          } else {
            sval += raw[pos]
            pos++
          }
        }
        if (pos < raw.length) pos++ // consume closing quote
        tokens.push(new Token('STRING', strPrefix + quote + sval + quote, line, strCol))
        continue
      }

      // Numbers
      if ((ch >= '0' && ch <= '9') || (ch === '.' && pos + 1 < raw.length && raw[pos + 1] >= '0' && raw[pos + 1] <= '9')) {
        var numStart = pos
        if (ch === '0' && pos + 1 < raw.length && (raw[pos + 1] === 'x' || raw[pos + 1] === 'X' ||
            raw[pos + 1] === 'o' || raw[pos + 1] === 'O' || raw[pos + 1] === 'b' || raw[pos + 1] === 'B')) {
          pos += 2
          while (pos < raw.length && /[0-9a-fA-F_]/.test(raw[pos])) pos++
        } else {
          while (pos < raw.length && /[0-9_]/.test(raw[pos])) pos++
          if (pos < raw.length && raw[pos] === '.') {
            pos++
            while (pos < raw.length && /[0-9_]/.test(raw[pos])) pos++
          }
          if (pos < raw.length && (raw[pos] === 'e' || raw[pos] === 'E')) {
            pos++
            if (pos < raw.length && (raw[pos] === '+' || raw[pos] === '-')) pos++
            while (pos < raw.length && /[0-9_]/.test(raw[pos])) pos++
          }
          if (pos < raw.length && (raw[pos] === 'j' || raw[pos] === 'J')) pos++
        }
        tokens.push(new Token('NUMBER', raw.substring(numStart, pos), line, numStart))
        continue
      }

      // Identifiers and keywords
      if (/[a-zA-Z_]/.test(ch)) {
        var idStart = pos
        while (pos < raw.length && /[a-zA-Z0-9_]/.test(raw[pos])) pos++
        var word = raw.substring(idStart, pos)
        if (KEYWORDS.has(word)) {
          tokens.push(new Token('KEYWORD', word, line, idStart))
        } else {
          tokens.push(new Token('IDENT', word, line, idStart))
        }
        continue
      }

      // Operators and delimiters
      var matched = false
      for (var oi = 0; oi < OPERATORS.length; oi++) {
        var op = OPERATORS[oi]
        if (raw.substring(pos, pos + op.length) === op) {
          tokens.push(new Token('OP', op, line, pos))
          if (op === '(' || op === '[' || op === '{') parenDepth++
          if (op === ')' || op === ']' || op === '}') parenDepth = Math.max(0, parenDepth - 1)
          pos += op.length
          matched = true
          break
        }
      }
      if (matched) continue

      // Unknown character — skip
      pos++
    }

    // End of logical line
    if (parenDepth === 0) {
      tokens.push(new Token('NEWLINE', '\\n', line, raw.length))
    }
  }

  // Final DEDENT tokens
  while (indentStack.length > 1) {
    indentStack.pop()
    tokens.push(new Token('DEDENT', 0, lines.length, 0))
  }
  tokens.push(new Token('EOF', '', lines.length, 0))

  return tokens
}

exports.tokenize = tokenize
exports.Token = Token
exports.KEYWORDS = KEYWORDS

})(typeof module !== 'undefined' ? module.exports : (window.PyLexer = {}))
