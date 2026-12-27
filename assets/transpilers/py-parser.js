/* py-parser.js — Python AST builder for the py-to-u transpiler.
 *
 * Takes tokens from py-lexer.js and builds an AST:
 *   Module        → body: [Stmt]
 *   FunctionDef   → name, args, body, decorators, returns, is_async
 *   ClassDef      → name, bases, body, decorators
 *   Assign        → targets, value, type_comment
 *   AugAssign     → target, op, value
 *   AnnAssign     → target, annotation, value
 *   Return        → value
 *   If            → test, body, orelse
 *   For           → target, iter, body, orelse, is_async
 *   While         → test, body, orelse
 *   With          → items, body, is_async
 *   Try           → body, handlers, orelse, finalbody
 *   Raise         → exc, cause
 *   Import        → names
 *   ImportFrom    → module, names
 *   Expr          → value (expression statement)
 *   Call          → func, args, keywords
 *   BinOp         → left, op, right
 *   UnaryOp       → op, operand
 *   Compare       → left, ops, comparators
 *   Attribute     → value, attr
 *   Subscript     → value, slice
 *   Name          → id
 *   Constant      → value, kind
 *   List/Tuple/Dict/Set → elements
 *   Lambda        → args, body
 *   ListComp/DictComp/SetComp/GeneratorExp
 *   Yield/YieldFrom
 *   Starred       → value
 *   FString       → values
 */

;(function (exports) {
'use strict'

function Parser(tokens) {
  this.tokens = tokens
  this.pos = 0
  this.messages = []
}

Parser.prototype.peek = function () { return this.tokens[this.pos] || { type: 'EOF', value: '' } }
Parser.prototype.advance = function () { return this.tokens[this.pos++] }
Parser.prototype.expect = function (type, value) {
  var t = this.advance()
  if (t.type !== type || (value !== undefined && t.value !== value)) {
    this.messages.push({ line: t.line, text: 'Expected ' + type + (value ? ' ' + value : '') + ', got ' + t.type + ' ' + t.value, type: 'err' })
  }
  return t
}
Parser.prototype.match = function (type, value) {
  var t = this.peek()
  if (t.type === type && (value === undefined || t.value === value)) { this.advance(); return true }
  return false
}
Parser.prototype.at = function (type, value) {
  var t = this.peek()
  return t.type === type && (value === undefined || t.value === value)
}
Parser.prototype.skipNewlines = function () {
  while (this.at('NEWLINE')) this.advance()
}

// ── Module ──────────────────────────────────────────────────────────

Parser.prototype.parseModule = function () {
  var body = []
  this.skipNewlines()
  while (!this.at('EOF')) {
    var stmt = this.parseStatement()
    if (stmt) body.push(stmt)
    this.skipNewlines()
  }
  return { type: 'Module', body: body }
}

// ── Statements ──────────────────────────────────────────────────────

Parser.prototype.parseStatement = function () {
  this.skipNewlines()
  var t = this.peek()

  // Decorators
  if (t.type === 'OP' && t.value === '@') return this.parseDecorated()

  if (t.type === 'KEYWORD') {
    switch (t.value) {
      case 'def': return this.parseFunctionDef(false)
      case 'async':
        this.advance()
        if (this.at('KEYWORD', 'def')) return this.parseFunctionDef(true)
        if (this.at('KEYWORD', 'for')) return this.parseFor(true)
        if (this.at('KEYWORD', 'with')) return this.parseWith(true)
        return this.parseExprStmt()
      case 'class': return this.parseClassDef()
      case 'return': return this.parseReturn()
      case 'if': return this.parseIf()
      case 'for': return this.parseFor(false)
      case 'while': return this.parseWhile()
      case 'with': return this.parseWith(false)
      case 'try': return this.parseTry()
      case 'raise': return this.parseRaise()
      case 'import': return this.parseImport()
      case 'from': return this.parseImportFrom()
      case 'pass': this.advance(); return { type: 'Pass', line: t.line }
      case 'break': this.advance(); return { type: 'Break', line: t.line }
      case 'continue': this.advance(); return { type: 'Continue', line: t.line }
      case 'del': return this.parseDel()
      case 'global': return this.parseGlobal()
      case 'nonlocal': return this.parseNonlocal()
      case 'assert': return this.parseAssert()
      case 'yield': return { type: 'Expr', value: this.parseYield(), line: t.line }
    }
  }

  return this.parseExprStmt()
}

Parser.prototype.parseDecorated = function () {
  var decorators = []
  while (this.at('OP', '@')) {
    this.advance()
    decorators.push(this.parseExpr())
    this.skipNewlines()
  }
  var stmt = this.parseStatement()
  if (stmt && (stmt.type === 'FunctionDef' || stmt.type === 'ClassDef')) {
    stmt.decorators = decorators
  }
  return stmt
}

Parser.prototype.parseFunctionDef = function (isAsync) {
  var t = this.expect('KEYWORD', 'def')
  var name = this.expect('IDENT').value
  var args = this.parseFuncArgs()
  var returns = null
  if (this.match('OP', '->')) returns = this.parseExpr()
  this.expect('OP', ':')
  var body = this.parseBlock()
  return { type: 'FunctionDef', name: name, args: args, body: body,
           decorators: [], returns: returns, is_async: isAsync, line: t.line }
}

Parser.prototype.parseFuncArgs = function () {
  this.expect('OP', '(')
  var args = [], defaults = [], vararg = null, kwarg = null, kwonly = [], kw_defaults = []
  var seenStar = false
  while (!this.at('OP', ')') && !this.at('EOF')) {
    if (this.match('OP', '*')) {
      if (this.at('OP', ',') || this.at('OP', ')')) {
        seenStar = true; this.match('OP', ','); continue
      }
      vararg = this.expect('IDENT').value
      if (this.match('OP', ':')) this.parseExpr() // annotation
      this.match('OP', ','); seenStar = true; continue
    }
    if (this.match('OP', '**')) {
      kwarg = this.expect('IDENT').value
      if (this.match('OP', ':')) this.parseExpr()
      this.match('OP', ','); continue
    }
    var argName = this.expect('IDENT').value
    var annotation = null
    if (this.match('OP', ':')) annotation = this.parseExpr()
    var defVal = null
    if (this.match('OP', '=')) defVal = this.parseExpr()
    if (seenStar) {
      kwonly.push({ name: argName, annotation: annotation })
      kw_defaults.push(defVal)
    } else {
      args.push({ name: argName, annotation: annotation })
      if (defVal) defaults.push(defVal)
    }
    this.match('OP', ',')
  }
  this.expect('OP', ')')
  return { args: args, defaults: defaults, vararg: vararg, kwarg: kwarg,
           kwonly: kwonly, kw_defaults: kw_defaults }
}

Parser.prototype.parseClassDef = function () {
  var t = this.expect('KEYWORD', 'class')
  var name = this.expect('IDENT').value
  var bases = []
  if (this.match('OP', '(')) {
    while (!this.at('OP', ')') && !this.at('EOF')) {
      bases.push(this.parseExpr())
      this.match('OP', ',')
    }
    this.expect('OP', ')')
  }
  this.expect('OP', ':')
  var body = this.parseBlock()
  return { type: 'ClassDef', name: name, bases: bases, body: body, decorators: [], line: t.line }
}

Parser.prototype.parseReturn = function () {
  var t = this.advance() // consume 'return'
  var value = null
  if (!this.at('NEWLINE') && !this.at('EOF') && !this.at('DEDENT'))
    value = this.parseExpr()
  return { type: 'Return', value: value, line: t.line }
}

Parser.prototype.parseIf = function () {
  var t = this.advance() // consume 'if'
  var test = this.parseExpr()
  this.expect('OP', ':')
  var body = this.parseBlock()
  var orelse = []
  this.skipNewlines()
  if (this.at('KEYWORD', 'elif')) {
    orelse = [this.parseIf()]
  } else if (this.match('KEYWORD', 'else')) {
    this.expect('OP', ':')
    orelse = this.parseBlock()
  }
  return { type: 'If', test: test, body: body, orelse: orelse, line: t.line }
}

Parser.prototype.parseFor = function (isAsync) {
  var t = this.advance() // consume 'for'
  var target = this.parseTargetList()
  this.expect('KEYWORD', 'in')
  var iter = this.parseExpr()
  this.expect('OP', ':')
  var body = this.parseBlock()
  var orelse = []
  this.skipNewlines()
  if (this.match('KEYWORD', 'else')) {
    this.expect('OP', ':')
    orelse = this.parseBlock()
  }
  return { type: 'For', target: target, iter: iter, body: body, orelse: orelse, is_async: isAsync, line: t.line }
}

Parser.prototype.parseWhile = function () {
  var t = this.advance()
  var test = this.parseExpr()
  this.expect('OP', ':')
  var body = this.parseBlock()
  var orelse = []
  this.skipNewlines()
  if (this.match('KEYWORD', 'else')) { this.expect('OP', ':'); orelse = this.parseBlock() }
  return { type: 'While', test: test, body: body, orelse: orelse, line: t.line }
}

Parser.prototype.parseWith = function (isAsync) {
  var t = this.advance()
  var items = []
  do {
    var ctx = this.parseExpr()
    var asName = null
    if (this.match('KEYWORD', 'as')) asName = this.parseExpr()
    items.push({ context_expr: ctx, optional_vars: asName })
  } while (this.match('OP', ','))
  this.expect('OP', ':')
  return { type: 'With', items: items, body: this.parseBlock(), is_async: isAsync, line: t.line }
}

Parser.prototype.parseTry = function () {
  var t = this.advance()
  this.expect('OP', ':')
  var body = this.parseBlock()
  var handlers = [], orelse = [], finalbody = []
  this.skipNewlines()
  while (this.at('KEYWORD', 'except')) {
    this.advance()
    var excType = null, excName = null
    if (!this.at('OP', ':')) {
      excType = this.parseExpr()
      if (this.match('KEYWORD', 'as')) excName = this.expect('IDENT').value
    }
    this.expect('OP', ':')
    handlers.push({ type: excType, name: excName, body: this.parseBlock() })
    this.skipNewlines()
  }
  if (this.match('KEYWORD', 'else')) { this.expect('OP', ':'); orelse = this.parseBlock(); this.skipNewlines() }
  if (this.match('KEYWORD', 'finally')) { this.expect('OP', ':'); finalbody = this.parseBlock() }
  return { type: 'Try', body: body, handlers: handlers, orelse: orelse, finalbody: finalbody, line: t.line }
}

Parser.prototype.parseRaise = function () {
  var t = this.advance()
  var exc = null, cause = null
  if (!this.at('NEWLINE') && !this.at('EOF')) {
    exc = this.parseExpr()
    if (this.match('KEYWORD', 'from')) cause = this.parseExpr()
  }
  return { type: 'Raise', exc: exc, cause: cause, line: t.line }
}

Parser.prototype.parseImport = function () {
  var t = this.advance()
  var names = []
  do {
    var mod = this.parseDottedName()
    var alias = null
    if (this.match('KEYWORD', 'as')) alias = this.expect('IDENT').value
    names.push({ name: mod, asname: alias })
  } while (this.match('OP', ','))
  return { type: 'Import', names: names, line: t.line }
}

Parser.prototype.parseImportFrom = function () {
  var t = this.advance() // consume 'from'
  var module = this.parseDottedName()
  this.expect('KEYWORD', 'import')
  var names = []
  if (this.match('OP', '*')) {
    names.push({ name: '*', asname: null })
  } else {
    var hasParen = this.match('OP', '(')
    do {
      this.skipNewlines()
      var nm = this.expect('IDENT').value
      var alias = null
      if (this.match('KEYWORD', 'as')) alias = this.expect('IDENT').value
      names.push({ name: nm, asname: alias })
    } while (this.match('OP', ','))
    if (hasParen) { this.skipNewlines(); this.expect('OP', ')') }
  }
  return { type: 'ImportFrom', module: module, names: names, line: t.line }
}

Parser.prototype.parseDel = function () { var t = this.advance(); return { type: 'Delete', targets: [this.parseExpr()], line: t.line } }
Parser.prototype.parseGlobal = function () { var t = this.advance(); var names = []; do { names.push(this.expect('IDENT').value) } while (this.match('OP', ',')); return { type: 'Global', names: names, line: t.line } }
Parser.prototype.parseNonlocal = function () { var t = this.advance(); var names = []; do { names.push(this.expect('IDENT').value) } while (this.match('OP', ',')); return { type: 'Nonlocal', names: names, line: t.line } }
Parser.prototype.parseAssert = function () { var t = this.advance(); var test = this.parseExpr(); var msg = null; if (this.match('OP', ',')) msg = this.parseExpr(); return { type: 'Assert', test: test, msg: msg, line: t.line } }

Parser.prototype.parseDottedName = function () {
  var parts = [this.expect('IDENT').value]
  while (this.match('OP', '.')) parts.push(this.expect('IDENT').value)
  return parts.join('.')
}

// ── Block (indented body) ───────────────────────────────────────────

Parser.prototype.parseBlock = function () {
  this.skipNewlines()
  var body = []
  if (this.match('INDENT')) {
    while (!this.at('DEDENT') && !this.at('EOF')) {
      var stmt = this.parseStatement()
      if (stmt) body.push(stmt)
      this.skipNewlines()
    }
    this.match('DEDENT')
  } else {
    // Single-line body (e.g., `if x: return y`)
    var stmt = this.parseStatement()
    if (stmt) body.push(stmt)
  }
  return body
}

// ── Expression statement / assignment ───────────────────────────────

Parser.prototype.parseExprStmt = function () {
  var expr = this.parseExpr()
  if (!expr) return null
  var t = this.peek()

  // Type annotation: x: int = ...
  if (t.type === 'OP' && t.value === ':' && expr.type === 'Name') {
    this.advance()
    var ann = this.parseExpr()
    var value = null
    if (this.match('OP', '=')) value = this.parseExpr()
    return { type: 'AnnAssign', target: expr, annotation: ann, value: value, line: expr.line }
  }

  // Assignment: x = ...
  if (t.type === 'OP' && t.value === '=') {
    this.advance()
    var val = this.parseExpr()
    return { type: 'Assign', targets: [expr], value: val, line: expr.line }
  }

  // Augmented assignment: x += ...
  var augOps = ['+=', '-=', '*=', '/=', '//=', '%=', '**=', '&=', '|=', '^=', '<<=', '>>=']
  if (t.type === 'OP' && augOps.indexOf(t.value) >= 0) {
    var op = this.advance().value
    var val = this.parseExpr()
    return { type: 'AugAssign', target: expr, op: op, value: val, line: expr.line }
  }

  // Multiple assignment: a = b = c
  if (t.type === 'OP' && t.value === '=' && expr.type !== 'Call') {
    var targets = [expr]
    while (this.match('OP', '=')) {
      targets.push(this.parseExpr())
    }
    var value = targets.pop()
    return { type: 'Assign', targets: targets, value: value, line: expr.line }
  }

  return { type: 'Expr', value: expr, line: expr.line }
}

// ── Target list (for `for x, y in ...`) ─────────────────────────────

Parser.prototype.parseTargetList = function () {
  var first = this.parseExpr()
  if (!this.at('OP', ',') || this.at('KEYWORD', 'in')) return first
  var elts = [first]
  while (this.match('OP', ',') && !this.at('KEYWORD', 'in')) {
    elts.push(this.parseExpr())
  }
  return { type: 'Tuple', elts: elts, line: first.line }
}

// ── Expressions (Pratt parser) ──────────────────────────────────────

Parser.prototype.parseExpr = function () { return this.parseTernary() }

Parser.prototype.parseTernary = function () {
  var expr = this.parseOr()
  if (this.match('KEYWORD', 'if')) {
    var test = this.parseOr()
    this.expect('KEYWORD', 'else')
    var orelse = this.parseTernary()
    return { type: 'IfExp', test: test, body: expr, orelse: orelse, line: expr.line }
  }
  return expr
}

Parser.prototype.parseOr = function () {
  var left = this.parseAnd()
  while (this.match('KEYWORD', 'or')) {
    var right = this.parseAnd()
    left = { type: 'BoolOp', op: 'or', values: [left, right], line: left.line }
  }
  return left
}

Parser.prototype.parseAnd = function () {
  var left = this.parseNot()
  while (this.match('KEYWORD', 'and')) {
    var right = this.parseNot()
    left = { type: 'BoolOp', op: 'and', values: [left, right], line: left.line }
  }
  return left
}

Parser.prototype.parseNot = function () {
  if (this.match('KEYWORD', 'not')) {
    return { type: 'UnaryOp', op: 'not', operand: this.parseNot(), line: this.tokens[this.pos - 1].line }
  }
  return this.parseComparison()
}

Parser.prototype.parseComparison = function () {
  var left = this.parseBitOr()
  var ops = [], comparators = []
  while (true) {
    var t = this.peek()
    var op = null
    if (t.type === 'OP' && ['<', '>', '<=', '>=', '==', '!='].indexOf(t.value) >= 0) { op = this.advance().value }
    else if (t.type === 'KEYWORD' && t.value === 'in') { op = this.advance().value }
    else if (t.type === 'KEYWORD' && t.value === 'not' && this.tokens[this.pos + 1] && this.tokens[this.pos + 1].type === 'KEYWORD' && this.tokens[this.pos + 1].value === 'in') { this.advance(); this.advance(); op = 'not in' }
    else if (t.type === 'KEYWORD' && t.value === 'is') { this.advance(); if (this.match('KEYWORD', 'not')) op = 'is not'; else op = 'is' }
    else break
    ops.push(op)
    comparators.push(this.parseBitOr())
  }
  if (ops.length === 0) return left
  return { type: 'Compare', left: left, ops: ops, comparators: comparators, line: left.line }
}

Parser.prototype.parseBitOr = function () { var l = this.parseBitXor(); while (this.at('OP', '|') && !(this.tokens[this.pos + 1] && this.tokens[this.pos + 1].type === 'OP' && this.tokens[this.pos + 1].value === '|')) { this.advance(); l = { type: 'BinOp', op: '|', left: l, right: this.parseBitXor(), line: l.line } } return l }
Parser.prototype.parseBitXor = function () { var l = this.parseBitAnd(); while (this.match('OP', '^')) { l = { type: 'BinOp', op: '^', left: l, right: this.parseBitAnd(), line: l.line } } return l }
Parser.prototype.parseBitAnd = function () { var l = this.parseShift(); while (this.at('OP', '&') && !(this.tokens[this.pos + 1] && this.tokens[this.pos + 1].type === 'OP' && this.tokens[this.pos + 1].value === '&')) { this.advance(); l = { type: 'BinOp', op: '&', left: l, right: this.parseShift(), line: l.line } } return l }
Parser.prototype.parseShift = function () { var l = this.parseAdd(); while (this.at('OP', '<<') || this.at('OP', '>>')) { var op = this.advance().value; l = { type: 'BinOp', op: op, left: l, right: this.parseAdd(), line: l.line } } return l }

Parser.prototype.parseAdd = function () {
  var l = this.parseMul()
  while (this.at('OP', '+') || this.at('OP', '-')) {
    var op = this.advance().value
    l = { type: 'BinOp', op: op, left: l, right: this.parseMul(), line: l.line }
  }
  return l
}

Parser.prototype.parseMul = function () {
  var l = this.parseUnary()
  while (this.at('OP', '*') || this.at('OP', '/') || this.at('OP', '//') || this.at('OP', '%') || this.at('OP', '@')) {
    var op = this.advance().value
    l = { type: 'BinOp', op: op, left: l, right: this.parseUnary(), line: l.line }
  }
  return l
}

Parser.prototype.parseUnary = function () {
  if (this.at('OP', '-') || this.at('OP', '+') || this.at('OP', '~')) {
    var op = this.advance()
    return { type: 'UnaryOp', op: op.value, operand: this.parseUnary(), line: op.line }
  }
  return this.parsePower()
}

Parser.prototype.parsePower = function () {
  var l = this.parseAwait()
  if (this.match('OP', '**')) return { type: 'BinOp', op: '**', left: l, right: this.parseUnary(), line: l.line }
  return l
}

Parser.prototype.parseAwait = function () {
  if (this.match('KEYWORD', 'await')) {
    return { type: 'Await', value: this.parseUnary(), line: this.tokens[this.pos - 1].line }
  }
  return this.parsePostfix()
}

Parser.prototype.parsePostfix = function () {
  var expr = this.parseAtom()
  while (true) {
    if (this.match('OP', '.')) {
      var attr = this.expect('IDENT').value
      expr = { type: 'Attribute', value: expr, attr: attr, line: expr.line }
    } else if (this.at('OP', '(')) {
      expr = this.parseCall(expr)
    } else if (this.match('OP', '[')) {
      var slice = this.parseSlice()
      this.expect('OP', ']')
      expr = { type: 'Subscript', value: expr, slice: slice, line: expr.line }
    } else break
  }
  return expr
}

Parser.prototype.parseCall = function (func) {
  this.expect('OP', '(')
  var args = [], keywords = []
  while (!this.at('OP', ')') && !this.at('EOF')) {
    this.skipNewlines()
    if (this.match('OP', '**')) {
      keywords.push({ arg: null, value: this.parseExpr() })
    } else if (this.match('OP', '*')) {
      args.push({ type: 'Starred', value: this.parseExpr(), line: func.line })
    } else {
      var val = this.parseExpr()
      if (val && val.type === 'Name' && this.match('OP', '=')) {
        keywords.push({ arg: val.id, value: this.parseExpr() })
      } else {
        args.push(val)
      }
    }
    this.skipNewlines()
    this.match('OP', ',')
  }
  this.expect('OP', ')')
  return { type: 'Call', func: func, args: args, keywords: keywords, line: func.line }
}

Parser.prototype.parseSlice = function () {
  if (this.at('OP', ':')) {
    this.advance()
    var upper = this.at('OP', ']') || this.at('OP', ':') ? null : this.parseExpr()
    var step = null
    if (this.match('OP', ':')) step = this.at('OP', ']') ? null : this.parseExpr()
    return { type: 'Slice', lower: null, upper: upper, step: step }
  }
  var lower = this.parseExpr()
  if (this.match('OP', ':')) {
    var upper = this.at('OP', ']') || this.at('OP', ':') ? null : this.parseExpr()
    var step = null
    if (this.match('OP', ':')) step = this.at('OP', ']') ? null : this.parseExpr()
    return { type: 'Slice', lower: lower, upper: upper, step: step }
  }
  return lower
}

Parser.prototype.parseYield = function () {
  var t = this.advance()
  if (this.match('KEYWORD', 'from')) return { type: 'YieldFrom', value: this.parseExpr(), line: t.line }
  if (this.at('NEWLINE') || this.at('EOF') || this.at('OP', ')') || this.at('OP', ']')) return { type: 'Yield', value: null, line: t.line }
  return { type: 'Yield', value: this.parseExpr(), line: t.line }
}

// ── Atoms ───────────────────────────────────────────────────────────

Parser.prototype.parseAtom = function () {
  var t = this.peek()

  // Keywords as values
  if (t.type === 'KEYWORD') {
    if (t.value === 'True') { this.advance(); return { type: 'Constant', value: true, kind: 'bool', line: t.line } }
    if (t.value === 'False') { this.advance(); return { type: 'Constant', value: false, kind: 'bool', line: t.line } }
    if (t.value === 'None') { this.advance(); return { type: 'Constant', value: null, kind: 'none', line: t.line } }
    if (t.value === 'lambda') return this.parseLambda()
    if (t.value === 'yield') return this.parseYield()
    if (t.value === 'not') return this.parseNot()
  }

  // Number
  if (t.type === 'NUMBER') {
    this.advance()
    var v = t.value.replace(/_/g, '')
    var n = v.indexOf('.') >= 0 || v.indexOf('e') >= 0 || v.indexOf('E') >= 0 ? parseFloat(v) : parseInt(v, 10)
    return { type: 'Constant', value: n, kind: 'number', line: t.line }
  }

  // String
  if (t.type === 'STRING') {
    this.advance()
    return { type: 'Constant', value: t.value, kind: 'string', line: t.line }
  }

  // Identifier
  if (t.type === 'IDENT') {
    this.advance()
    return { type: 'Name', id: t.value, line: t.line }
  }

  // Parenthesized / tuple / generator
  if (t.type === 'OP' && t.value === '(') {
    this.advance()
    if (this.match('OP', ')')) return { type: 'Tuple', elts: [], line: t.line }
    var first = this.parseExpr()
    // Generator expression
    if (this.at('KEYWORD', 'for')) {
      var comp = this.parseComprehension(first, 'GeneratorExp')
      this.expect('OP', ')')
      return comp
    }
    // Tuple
    if (this.match('OP', ',')) {
      var elts = [first]
      while (!this.at('OP', ')') && !this.at('EOF')) {
        this.skipNewlines()
        elts.push(this.parseExpr())
        if (!this.match('OP', ',')) break
      }
      this.expect('OP', ')')
      return { type: 'Tuple', elts: elts, line: t.line }
    }
    this.expect('OP', ')')
    return first
  }

  // List / list comprehension
  if (t.type === 'OP' && t.value === '[') {
    this.advance()
    if (this.match('OP', ']')) return { type: 'List', elts: [], line: t.line }
    var first = this.parseExpr()
    if (this.at('KEYWORD', 'for')) {
      var comp = this.parseComprehension(first, 'ListComp')
      this.expect('OP', ']')
      return comp
    }
    var elts = [first]
    while (this.match('OP', ',')) {
      this.skipNewlines()
      if (this.at('OP', ']')) break
      elts.push(this.parseExpr())
    }
    this.skipNewlines()
    this.expect('OP', ']')
    return { type: 'List', elts: elts, line: t.line }
  }

  // Dict / set / comprehension
  if (t.type === 'OP' && t.value === '{') {
    this.advance()
    if (this.match('OP', '}')) return { type: 'Dict', keys: [], values: [], line: t.line }
    var first = this.parseExpr()
    // Dict
    if (this.match('OP', ':')) {
      var val = this.parseExpr()
      if (this.at('KEYWORD', 'for')) {
        var comp = this.parseComprehension({ key: first, value: val }, 'DictComp')
        this.expect('OP', '}')
        return comp
      }
      var keys = [first], values = [val]
      while (this.match('OP', ',')) {
        this.skipNewlines()
        if (this.at('OP', '}')) break
        if (this.match('OP', '**')) {
          keys.push(null)
          values.push(this.parseExpr())
        } else {
          keys.push(this.parseExpr())
          this.expect('OP', ':')
          values.push(this.parseExpr())
        }
      }
      this.skipNewlines()
      this.expect('OP', '}')
      return { type: 'Dict', keys: keys, values: values, line: t.line }
    }
    // Set
    if (this.at('KEYWORD', 'for')) {
      var comp = this.parseComprehension(first, 'SetComp')
      this.expect('OP', '}')
      return comp
    }
    var elts = [first]
    while (this.match('OP', ',')) {
      this.skipNewlines()
      if (this.at('OP', '}')) break
      elts.push(this.parseExpr())
    }
    this.skipNewlines()
    this.expect('OP', '}')
    return { type: 'Set', elts: elts, line: t.line }
  }

  // Starred
  if (t.type === 'OP' && t.value === '*') {
    this.advance()
    return { type: 'Starred', value: this.parseExpr(), line: t.line }
  }

  // Ellipsis
  if (t.type === 'OP' && t.value === '...') {
    this.advance()
    return { type: 'Constant', value: '...', kind: 'ellipsis', line: t.line }
  }

  // Fallback
  this.advance()
  return { type: 'Name', id: t.value || '?', line: t.line }
}

Parser.prototype.parseLambda = function () {
  var t = this.advance() // consume 'lambda'
  var args = { args: [], defaults: [], vararg: null, kwarg: null, kwonly: [], kw_defaults: [] }
  if (!this.at('OP', ':')) {
    // Simple arg list
    while (!this.at('OP', ':') && !this.at('EOF')) {
      if (this.match('OP', '*')) { args.vararg = this.expect('IDENT').value }
      else if (this.match('OP', '**')) { args.kwarg = this.expect('IDENT').value }
      else {
        var name = this.expect('IDENT').value
        var def = null
        if (this.match('OP', '=')) def = this.parseExpr()
        args.args.push({ name: name, annotation: null })
        if (def) args.defaults.push(def)
      }
      this.match('OP', ',')
    }
  }
  this.expect('OP', ':')
  var body = this.parseExpr()
  return { type: 'Lambda', args: args, body: body, line: t.line }
}

Parser.prototype.parseComprehension = function (elt, type) {
  var generators = []
  while (this.match('KEYWORD', 'for')) {
    /* Target: collect tokens until 'in' keyword (not inside parens) */
    var target = this.parseCompTarget()
    this.expect('KEYWORD', 'in')
    var iter = this.parseCompIter()
    var ifs = []
    while (this.match('KEYWORD', 'if')) ifs.push(this.parseCompIter())
    generators.push({ target: target, iter: iter, ifs: ifs })
  }
  if (type === 'DictComp') return { type: type, key: elt.key, value: elt.value, generators: generators, line: elt.key.line }
  return { type: type, elt: elt, generators: generators, line: elt.line }
}

/* Parse the target of a comprehension for-clause — stops at 'in' keyword */
Parser.prototype.parseCompTarget = function () {
  var first = this.parseAtom()
  if (!this.at('OP', ',') || this.at('KEYWORD', 'in')) return first
  var elts = [first]
  while (this.match('OP', ',') && !this.at('KEYWORD', 'in')) {
    elts.push(this.parseAtom())
  }
  return { type: 'Tuple', elts: elts, line: first.line }
}

/* Parse an expression inside a comprehension — stops before `for`, `if`,
 * `in`, and closing brackets. This prevents the parser from consuming the
 * comprehension's structural keywords as operators.
 *
 * Python grammar: comp_for uses `or_test` (no ternary, no bare `in`).
 * We approximate this by collecting tokens up to the delimiter and
 * parsing that slice as a standalone expression. */
Parser.prototype.parseCompIter = function () {
  /* Collect tokens until we hit a comprehension keyword or bracket */
  var startPos = this.pos
  var depth = 0
  while (this.pos < this.tokens.length) {
    var t = this.tokens[this.pos]
    if (!t || t.type === 'EOF') break
    if (t.type === 'OP' && (t.value === '(' || t.value === '[' || t.value === '{')) depth++
    if (t.type === 'OP' && (t.value === ')' || t.value === ']' || t.value === '}')) {
      if (depth === 0) break
      depth--
    }
    /* Stop at comprehension keywords only at depth 0 */
    if (depth === 0 && t.type === 'KEYWORD' && (t.value === 'if' || t.value === 'for')) break
    this.pos++
  }
  var endPos = this.pos
  /* Parse the collected slice as a standalone expression */
  if (endPos === startPos) return { type: 'Name', id: '?', line: 0 }
  var slice = this.tokens.slice(startPos, endPos)
  slice.push({ type: 'EOF', value: '', line: 0 })
  var subParser = new Parser(slice)
  return subParser.parseExpr()
}

// ── Entry point ─────────────────────────────────────────────────────

function parse(tokens) {
  var parser = new Parser(tokens)
  var ast = parser.parseModule()
  return { ast: ast, messages: parser.messages }
}

exports.parse = parse
exports.Parser = Parser

})(typeof module !== 'undefined' ? module.exports : (window.PyParser = {}))
