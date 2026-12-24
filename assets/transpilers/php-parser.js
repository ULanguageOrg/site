/* php-parser.js — Recursive descent parser for PHP.
 * Produces an AST consumed by php-to-u.js.
 * Handles: functions, classes, control flow, expressions, arrays,
 * closures, type hints, static methods, properties.
 */

;(function (exports) {
'use strict'

const TK = (typeof require !== 'undefined' ? require('./php-lexer') : window.PhpLexer).TK

function parse (tokens) {
  let pos = 0
  const peek = () => tokens[pos] || { type: TK.EOF, value: '', line: 0 }
  const advance = () => tokens[pos++]
  // Stamp source line on an AST node from the current token position
  const _loc = (node) => {
    if (node && typeof node === 'object' && !node.line) {
      const t = tokens[pos] || tokens[pos - 1]
      if (t && t.line) node.line = t.line
    }
    return node
  }
  const expect = (type, val) => {
    const t = advance()
    if (t.type !== type || (val !== undefined && t.value !== val))
      throw new Error(`Expected ${val || type} at line ${t.line}, got ${t.value}`)
    return t
  }
  const match = (type, val) => {
    const t = peek()
    if (t.type === type && (val === undefined || t.value === val)) { advance(); return true }
    return false
  }
  const at = (type, val) => {
    const t = peek()
    return t.type === type && (val === undefined || t.value === val)
  }

  function parseProgram () {
    const body = []
    while (!at(TK.EOF)) {
      try { body.push(parseStatement()) }
      catch (e) { advance(); /* skip bad token */ }
    }
    return { type: 'Program', body }
  }

  function parseStatement () {
    const _stmtLine = peek().line
    const _stamp = (n) => { if (n && typeof n === 'object' && !n.line) n.line = _stmtLine; return n }
    const t = peek()

    if (t.type === TK.KEYWORD) {
      switch (t.value) {
        case 'function': return _stamp(parseFunctionDecl())
        case 'class': return _stamp(parseClassDecl())
        case 'interface': return _stamp(parseClassDecl('interface'))
        case 'abstract': advance(); return _stamp(parseClassDecl('abstract'))
        case 'trait': return _stamp(parseClassDecl('trait'))
        case 'if': return _stamp(parseIf())
        case 'do': return _stamp(parseDoWhile())
        case 'while': return _stamp(parseWhile())
        case 'for': return _stamp(parseFor())
        case 'foreach': return _stamp(parseForeach())
        case 'return': return _stamp(parseReturn())
        case 'echo': case 'print': return _stamp(parseEcho())
        case 'throw': return _stamp(parseThrow())
        case 'try': return _stamp(parseTryCatch())
        case 'switch': return _stamp(parseSwitch())
        case 'use': case 'namespace': return _stamp(parseUseNamespace())
        case 'const': return _stamp(parseConst())
        case 'public': case 'private': case 'protected': case 'static':
          return _stamp(parseClassMember())
        case 'unset': {
          advance()
          const args = parseArgList()
          match(TK.SEMICOLON)
          return _stamp({ type: 'Unset', args })
        }
        case 'yield': {
          advance()
          const value = at(TK.SEMICOLON) ? null : parseExpr()
          match(TK.SEMICOLON)
          return _stamp({ type: 'Yield', value })
        }
        case 'break': advance(); match(TK.SEMICOLON); return _stamp({ type: 'Break' })
        case 'continue': advance(); match(TK.SEMICOLON); return _stamp({ type: 'Continue' })
      }
    }

    // Skip stray closing braces/parens (parser recovery)
    if (at(TK.CLOSE_BRACE) || at(TK.CLOSE_PAREN) || at(TK.CLOSE_BRACKET)) {
      advance()
      return _stamp({ type: 'Unknown' })
    }

    // Expression statement
    const expr = parseExpr()
    match(TK.SEMICOLON)
    return _stamp({ type: 'ExprStmt', expr })
  }

  function parseFunctionDecl () {
    const _ln = peek().line
    expect(TK.KEYWORD, 'function')
    const name = advance().value
    const params = parseParams()
    const returnType = parseReturnType()
    const body = parseBlock()
    return { type: 'FunctionDecl', name, params, returnType, body, line: _ln }
  }

  function parseParams () {
    expect(TK.OPEN_PAREN)
    const params = []
    while (!at(TK.CLOSE_PAREN) && !at(TK.EOF)) {
      const param = {}
      // Type hint
      if (at(TK.IDENT) || at(TK.KEYWORD) || at(TK.QUESTION)) {
        if (at(TK.QUESTION)) { advance(); param.nullable = true }
        if (at(TK.IDENT) || at(TK.KEYWORD)) {
          const next = tokens[pos + 1]
          if (next && (next.type === TK.VARIABLE || (next.type === TK.OP && next.value === '&'))) {
            param.typeHint = advance().value
          }
        }
      }
      // & for pass-by-reference (skip it — U doesn't have this)
      if (at(TK.OP, '&')) { advance(); param.byRef = true }
      // ... for variadic
      if (at(TK.OP, '.') && tokens[pos+1] && tokens[pos+1].type === TK.OP && tokens[pos+1].value === '.' &&
          tokens[pos+2] && tokens[pos+2].type === TK.OP && tokens[pos+2].value === '.') {
        advance(); advance(); advance(); param.variadic = true
      }
      if (at(TK.VARIABLE)) {
        param.name = advance().value.slice(1) // strip $
        if (match(TK.OP, '=')) param.default = parseExpr()
        params.push(param)
      } else { advance() } // skip unexpected
      match(TK.COMMA)
    }
    expect(TK.CLOSE_PAREN)
    return params
  }

  function parseReturnType () {
    if (match(TK.COLON)) {
      let nullable = false
      if (match(TK.QUESTION)) nullable = true
      let type = advance().value
      // PHP 8 union and intersection return types: `string|false`,
      // `int|null`, `A&B`. Only the FIRST alternative was consumed, so the
      // `|` and everything after it stayed in the token stream and parsed as
      // statements AFTER the function -- the body then looked empty, the
      // emitter wrote a `...` stub, and `false` / `none` appeared at column 0
      // as free-standing lines. `public function getContent(): string|false`
      // is ordinary modern PHP.
      const alts = [type]
      while (at(TK.OP) && (peek().value === '|' || peek().value === '&')) {
        advance()
        if (at(TK.QUESTION)) advance()
        const nxt = advance()
        const v = String(nxt.value)
        if (v === 'null') nullable = true
        else alts.push(v)
      }
      if (alts.length > 1) return { type: alts, nullable, union: true }
      return { type, nullable }
    }
    return null
  }

  function parseBlock () {
    if (!match(TK.OPEN_BRACE)) return []
    const stmts = []
    while (!at(TK.CLOSE_BRACE) && !at(TK.EOF)) {
      stmts.push(parseStatement())
    }
    expect(TK.CLOSE_BRACE)
    return stmts
  }

  function parseClassDecl (kind) {
    const _ln = peek().line
    if (!kind) { kind = advance().value } // 'class', 'interface', 'trait'
    else { advance() } // consume the keyword (class/interface/trait after abstract)
    const name = advance().value
    let parent = null, interfaces = []
    if (match(TK.KEYWORD, 'extends')) parent = advance().value
    if (match(TK.KEYWORD, 'implements')) {
      do { interfaces.push(advance().value) } while (match(TK.COMMA))
    }
    const body = parseClassBody()
    return { type: 'ClassDecl', name, parent, interfaces, body, kind, line: _ln }
  }

  function parseClassBody () {
    expect(TK.OPEN_BRACE)
    const members = []
    while (!at(TK.CLOSE_BRACE) && !at(TK.EOF)) {
      try { members.push(parseClassMember()) }
      catch (e) { advance() }
    }
    expect(TK.CLOSE_BRACE)
    return members
  }

  function parseClassMember () {
    const mods = []
    while (at(TK.KEYWORD) && ['public','private','protected','static','abstract','final','const'].includes(peek().value)) {
      mods.push(advance().value)
    }
    if (at(TK.KEYWORD, 'function')) {
      const _ln = peek().line
      advance() // 'function'
      const name = advance().value
      const params = parseParams()
      const returnType = parseReturnType()
      const body = (mods.includes('abstract') || at(TK.SEMICOLON)) ? (match(TK.SEMICOLON), []) : parseBlock()
      return { type: 'MethodDecl', name, params, returnType, body, mods, line: _ln }
    }
    if (at(TK.KEYWORD, 'const')) {
      advance()
      const name = advance().value
      expect(TK.OP, '=')
      const value = parseExpr()
      match(TK.SEMICOLON)
      return { type: 'ClassConst', name, value, mods }
    }
    // Property: [type] $name [= default];
    let typeHint = null
    // Skip & (reference)
    if (at(TK.OP, '&')) advance()
    if (at(TK.IDENT) || at(TK.KEYWORD, 'int') || at(TK.KEYWORD, 'float') ||
        at(TK.KEYWORD, 'string') || at(TK.KEYWORD, 'bool') || at(TK.KEYWORD, 'array') ||
        at(TK.KEYWORD, 'mixed') || at(TK.KEYWORD, 'self') || at(TK.KEYWORD, 'callable') || at(TK.KEYWORD, 'callable') ||
        at(TK.QUESTION)) {
      if (at(TK.QUESTION)) { advance() }
      // Look ahead: if next is $var or &$var, this is a type hint
      let lookAhead = pos
      if (tokens[lookAhead + 1] && tokens[lookAhead + 1].type === TK.OP && tokens[lookAhead + 1].value === '&') lookAhead++
      if (tokens[lookAhead + 1] && tokens[lookAhead + 1].type === TK.VARIABLE) {
        typeHint = advance().value
        if (at(TK.OP, '&')) advance() // skip & after type
      }
    }
    if (at(TK.VARIABLE)) {
      const name = advance().value.slice(1)
      let value = null
      if (match(TK.OP, '=')) value = parseExpr()
      match(TK.SEMICOLON)
      return { type: 'PropertyDecl', name, typeHint, value, mods }
    }
    // Skip unknown — if it's a brace, skip the whole block
    if (at(TK.OPEN_BRACE)) {
      const body = parseBlock()
      return { type: 'Unknown' }
    }
    advance()
    return { type: 'Unknown' }
  }

  // ── Control Flow ────────────────────────────────────────────

  function parseIf () {
    const _ln = peek().line
    expect(TK.KEYWORD, 'if')
    expect(TK.OPEN_PAREN)
    const test = parseExpr()
    expect(TK.CLOSE_PAREN)
    const body = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]

    // if / elseif* / else, as a chain rather than one hand-unrolled level.
    //
    // The previous version handled `if`, one `elseif`, and then had a stub for
    // "chained elseif" that consumed the keyword and the test and THREW THEM
    // AWAY, leaving an Unknown node and dropping every remaining arm. The
    // damage did not stop at the lost branch: the Unknown emitted a comment at
    // the wrong indent, which broke the block structure of everything after it
    // in the method. Symfony's prepareRequestUri -- if/elseif/elseif/else -- is
    // a four-arm chain, and so is a great deal of ordinary PHP.
    const arms = []          // {test, body} for each elseif, in order
    let tailElse = null

    for (;;) {
      if (match(TK.KEYWORD, 'elseif')) {
        expect(TK.OPEN_PAREN)
        const t2 = parseExpr()
        expect(TK.CLOSE_PAREN)
        const b2 = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]
        arms.push({ test: t2, body: b2 })
        continue
      }
      if (match(TK.KEYWORD, 'else')) {
        // `else if` is the same chain spelled with a space.
        if (at(TK.KEYWORD, 'if')) { tailElse = [parseIf()]; break }
        tailElse = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]
        break
      }
      break
    }

    // Fold right: the last elseif owns the else, and each earlier arm owns
    // the If built from the one after it.
    let elseBody = tailElse
    for (let i = arms.length - 1; i >= 0; i--) {
      elseBody = [{ type: 'If', test: arms[i].test, body: arms[i].body, elseBody }]
    }
    return { type: 'If', test, body, elseBody, line: _ln }
  }

  function parseDoWhile () {
    expect(TK.KEYWORD, 'do')
    const body = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]
    expect(TK.KEYWORD, 'while')
    expect(TK.OPEN_PAREN)
    const test = parseExpr()
    expect(TK.CLOSE_PAREN)
    match(TK.SEMICOLON)
    return { type: 'DoWhile', test, body }
  }

  function parseWhile () {
    expect(TK.KEYWORD, 'while')
    expect(TK.OPEN_PAREN)
    const test = parseExpr()
    expect(TK.CLOSE_PAREN)
    const body = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]
    return { type: 'While', test, body }
  }

  function parseFor () {
    expect(TK.KEYWORD, 'for')
    expect(TK.OPEN_PAREN)
    // for init can have comma-separated expressions
    const inits = []
    while (!at(TK.SEMICOLON) && !at(TK.EOF)) {
      inits.push(parseExpr())
      if (!match(TK.COMMA)) break
    }
    const init = inits.length <= 1 ? (inits[0] || null) : { type: 'CommaExpr', exprs: inits }
    expect(TK.SEMICOLON)
    const test = at(TK.SEMICOLON) ? null : parseExpr()
    expect(TK.SEMICOLON)
    const update = at(TK.CLOSE_PAREN) ? null : parseExpr()
    expect(TK.CLOSE_PAREN)
    const body = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]
    return { type: 'For', init, test, update, body }
  }

  function parseForeach () {
    expect(TK.KEYWORD, 'foreach')
    expect(TK.OPEN_PAREN)
    const expr = parseExpr()
    expect(TK.KEYWORD, 'as')
    let key = null, value
    if (at(TK.OP, '&')) advance() // skip & reference
    const first = advance() // $var
    if (match(TK.DOUBLE_ARROW)) {
      key = first.value.replace('$', '')
      if (at(TK.OP, '&')) advance() // skip & reference  
      value = advance().value.replace('$', '')
    } else {
      value = first.value.replace('$', '')
    }
    expect(TK.CLOSE_PAREN)
    const body = at(TK.OPEN_BRACE) ? parseBlock() : [parseStatement()]
    return { type: 'Foreach', expr, key, value, body }
  }

  function parseReturn () {
    expect(TK.KEYWORD, 'return')
    if (at(TK.SEMICOLON)) { advance(); return { type: 'Return', value: null } }
    const value = parseExpr()
    match(TK.SEMICOLON)
    return { type: 'Return', value }
  }

  function parseEcho () {
    const kw = advance().value // echo or print
    const args = [parseExpr()]
    while (match(TK.COMMA)) args.push(parseExpr())
    match(TK.SEMICOLON)
    return { type: 'Echo', args }
  }

  function parseThrow () {
    expect(TK.KEYWORD, 'throw')
    const expr = parseExpr()
    match(TK.SEMICOLON)
    return { type: 'Throw', expr }
  }

  function parseTryCatch () {
    expect(TK.KEYWORD, 'try')
    const body = parseBlock()
    const catches = []
    while (match(TK.KEYWORD, 'catch')) {
      expect(TK.OPEN_PAREN)
      const type = advance().value
      const name = at(TK.VARIABLE) ? advance().value.slice(1) : '_'
      expect(TK.CLOSE_PAREN)
      const catchBody = parseBlock()
      catches.push({ type, name, body: catchBody })
    }
    let fin = null
    if (match(TK.KEYWORD, 'finally')) fin = parseBlock()
    return { type: 'TryCatch', body, catches, finally: fin }
  }

  function parseSwitch () {
    expect(TK.KEYWORD, 'switch')
    expect(TK.OPEN_PAREN)
    const expr = parseExpr()
    expect(TK.CLOSE_PAREN)
    expect(TK.OPEN_BRACE)
    const cases = []
    while (!at(TK.CLOSE_BRACE) && !at(TK.EOF)) {
      if (match(TK.KEYWORD, 'case')) {
        const val = parseExpr()
        expect(TK.COLON)
        const body = []
        while (!at(TK.KEYWORD, 'case') && !at(TK.KEYWORD, 'default') && !at(TK.CLOSE_BRACE))
          body.push(parseStatement())
        cases.push({ type: 'Case', value: val, body })
      } else if (match(TK.KEYWORD, 'default')) {
        expect(TK.COLON)
        const body = []
        while (!at(TK.KEYWORD, 'case') && !at(TK.CLOSE_BRACE))
          body.push(parseStatement())
        cases.push({ type: 'Default', body })
      } else advance()
    }
    expect(TK.CLOSE_BRACE)
    return { type: 'Switch', expr, cases }
  }

  function parseUseNamespace () {
    const kw = advance().value
    if (kw === 'namespace' && at(TK.OPEN_BRACE)) {
      // namespace { ... } — global namespace block, just parse the body
      const body = parseBlock()
      return { type: 'NamespaceBlock', body }
    }
    const parts = []
    while (!at(TK.SEMICOLON) && !at(TK.OPEN_BRACE) && !at(TK.EOF)) parts.push(advance().value)
    if (at(TK.OPEN_BRACE)) {
      // namespace Foo\Bar { ... }
      const body = parseBlock()
      return { type: 'NamespaceBlock', path: parts.join(''), body }
    }
    match(TK.SEMICOLON)
    return { type: kw === 'namespace' ? 'Namespace' : 'Use', path: parts.join('') }
  }

  function parseConst () {
    expect(TK.KEYWORD, 'const')
    const name = advance().value
    expect(TK.OP, '=')
    const value = parseExpr()
    match(TK.SEMICOLON)
    return { type: 'ConstDecl', name, value }
  }

  // ── Expressions ─────────────────────────────────────────────

  function parseExpr () { return parseAssignment() }

  function parseAssignment () {
    const left = parseTernary()
    if (at(TK.OP) && ['=', '+=', '-=', '*=', '/=', '.=', '??='].includes(peek().value)) {
      const op = advance().value
      const right = parseAssignment()
      // PHP binds `=` LOOSER than the comparison operators, so
      //     false !== $i = strpos($s, 'x')
      // means  false !== ($i = strpos(...)),  not  (false !== $i) = strpos(...).
      // parseTernary has already consumed the comparison, so the tree arrives
      // inverted and has to be re-associated: the assignment target is the
      // right operand of that comparison.
      // `!$h = $this->all()` means `!($h = ...)`: assignment binds TIGHTER
      // than `!` in PHP. parseTernary consumed the `!` first, so the tree
      // arrives as `(!$h) = ...` -- an assignment to a negation, which is not
      // a thing. Re-associate so the assignment is the operand of the `!`,
      // which also lets the emitter's hoisting see and lift it.
      if (left && left.type === 'Unary' && left.op === '!' && left.expr) {
        return {
          type: 'Unary', op: '!', prefix: true,
          expr: { type: 'Assign', left: left.expr, op, right }
        }
      }
      // `=` binds looser than comparison AND than && / ||, so
      //     '' === $sep && '' !== $u = self::unquote(...)
      // means  … && ('' !== ($u = …)).  The earlier fix covered comparisons
      // only, so an assignment inside a && arrived inverted and emitted
      // `(cond) = value ?`, which is not an assignment target at all.
      const CMP = ['===', '!==', '==', '!=', '<', '>', '<=', '>=', '<=>',
                   '&&', '||', 'and', 'or', 'xor']
      if (left && left.type === 'Binary' && CMP.includes(left.op)) {
        // Re-associate along the RIGHT SPINE. `a && b !== $u = go()` parses as
        // ((a && b) !== $u); the assignment target is the deepest right
        // operand, not the immediate one, so rebuilding only one level left
        // the Assign wrapping the comparison instead of nested inside it.
        let node = left
        const spine = []
        while (node.type === 'Binary' && CMP.includes(node.op)) {
          spine.push(node)
          node = node.right
        }
        const target = node                    // deepest right operand
        let built = { type: 'Assign', left: target, op, right }
        for (let i = spine.length - 1; i >= 0; i--) {
          built = { type: 'Binary', op: spine[i].op, left: spine[i].left, right: built }
        }
        return built
      }
      return { type: 'Assign', left, op, right }
    }
    return left
  }

  function parseTernary () {
    const test = parseOr()
    if (match(TK.QUESTION)) {
      if (match(TK.COLON)) { // Short ternary $a ?: $b
        const alt = parseTernary()
        return { type: 'Ternary', test, consequent: test, alternate: alt }
      }
      const consequent = parseExpr()
      expect(TK.COLON)
      const alternate = parseTernary()
      return { type: 'Ternary', test, consequent, alternate }
    }
    if (match(TK.NULL_COALESCE)) {
      const right = parseTernary()
      return { type: 'NullCoalesce', left: test, right }
    }
    return test
  }

  function parseOr () {
    let left = parseAnd()
    while (at(TK.OP, '||') || at(TK.KEYWORD, 'or')) { advance(); left = { type: 'Binary', op: '||', left, right: parseAnd() } }
    return left
  }

  function parseAnd () {
    let left = parseEquality()
    while (at(TK.OP, '&&') || at(TK.KEYWORD, 'and')) { advance(); left = { type: 'Binary', op: '&&', left, right: parseEquality() } }
    return left
  }

  function parseEquality () {
    let left = parseComparison()
    // instanceof
    if (at(TK.KEYWORD, 'instanceof')) {
      advance()
      const right = advance()
      left = { type: 'InstanceOf', left, class: right.value }
    }
    while (at(TK.OP) && ['==', '!=', '===', '!=='].includes(peek().value)) {
      const op = advance().value
      left = { type: 'Binary', op, left, right: parseComparison() }
    }
    return left
  }

  function parseComparison () {
    let left = parseBitwise()
    if (at(TK.OP, '<=>')) {
      advance()
      left = { type: 'Binary', op: '<=>', left, right: parseBitwise() }
    }
    while (at(TK.OP) && ['<', '>', '<=', '>='].includes(peek().value)) {
      const op = advance().value
      left = { type: 'Binary', op, left, right: parseAddSub() }
    }
    return left
  }

  function parseBitwise () {
    let left = parseAddSub()
    while (at(TK.OP) && ['&', '|', '^', '<<', '>>'].includes(peek().value)) {
      const op = advance().value
      left = { type: 'Binary', op, left, right: parseAddSub() }
    }
    return left
  }

  function parseAddSub () {
    let left = parseMulDiv()
    while (at(TK.OP) && ['+', '-'].includes(peek().value) || at(TK.CONCAT)) {
      const op = advance().value
      left = { type: 'Binary', op, left, right: parseMulDiv() }
    }
    return left
  }

  function parseMulDiv () {
    let left = parseUnary()
    while (at(TK.OP) && ['*', '/', '%', '**'].includes(peek().value)) {
      const op = advance().value
      left = { type: 'Binary', op, left, right: parseUnary() }
    }
    return left
  }

  function parseUnary () {
    // Type casts: (int), (string), (bool), (float), (array), (object)
    if (at(TK.OPEN_PAREN)) {
      const next = tokens[pos + 1]
      if (next && next.type === TK.KEYWORD && ['int','integer','string','float','double','bool','boolean','array','object','unset'].includes(next.value)) {
        const next2 = tokens[pos + 2]
        if (next2 && next2.type === TK.CLOSE_PAREN) {
          advance(); const castType = advance().value; advance()
          return { type: 'Cast', castType, expr: parseUnary() }
        }
      }
    }
    if (at(TK.OP, '!')) { advance(); return { type: 'Unary', op: '!', expr: parseUnary() } }
    if (at(TK.OP, '~')) { advance(); return { type: 'Unary', op: '~', expr: parseUnary() } }
    if (at(TK.OP, '-')) { advance(); return { type: 'Unary', op: '-', expr: parseUnary() } }
    if (at(TK.OP, '++') || at(TK.OP, '--')) {
      const op = advance().value
      return { type: 'Unary', op, expr: parsePostfix(), prefix: true }
    }
    if (at(TK.KEYWORD, 'new')) {
      advance()
      const name = advance().value
      const args = at(TK.OPEN_PAREN) ? parseArgList() : []
      return { type: 'New', name, args }
    }
    if (at(TK.KEYWORD, 'isset')) {
      advance()
      const args = parseArgList()
      return { type: 'Isset', args }
    }
    if (at(TK.KEYWORD, 'empty')) {
      advance()
      const args = parseArgList()
      return { type: 'Empty', args }
    }
    return parsePostfix()
  }

  function parsePostfix () {
    // & reference operator — skip (U doesn't have references)
    if (at(TK.OP, '&')) advance()
    let left = parsePrimary()
    while (true) {
      if (at(TK.ARROW)) {
        advance()
        // Dynamic property: $obj->{'prop'} or $obj->{$var}
        if (at(TK.OPEN_BRACE)) {
          advance()
          const dynProp = parseExpr()
          expect(TK.CLOSE_BRACE)
          // `$obj->{$m}(...)` is a dynamic CALL, not a dynamic property read.
          // Without this the argument list was left dangling: the parser fell
          // out of the method, its parameters leaked into the class as fields,
          // and the class body ended -- taking every later method with it.
          // Laravel's Model::incrementOrDecrement does exactly this, and the
          // escaped methods then collided across files in a project build.
          if (at(TK.OPEN_PAREN)) {
            left = { type: 'DynamicCall', object: left, method: dynProp,
                     args: parseArgList() }
          } else {
            left = { type: 'DynamicAccess', object: left, property: dynProp }
          }
          continue
        }
        const prop = advance().value
        if (at(TK.OPEN_PAREN)) {
          left = { type: 'MethodCall', object: left, method: prop, args: parseArgList() }
        } else {
          left = { type: 'PropertyAccess', object: left, property: prop }
        }
        continue
      }
      if (at(TK.DOUBLE_COLON)) {
        advance()
        const member = advance().value
        if (at(TK.OPEN_PAREN)) {
          left = { type: 'StaticCall', class: left, method: member, args: parseArgList() }
        } else {
          left = { type: 'StaticAccess', class: left, property: member }
        }
        continue
      }
      if (at(TK.OPEN_BRACKET)) {
        advance()
        const index = at(TK.CLOSE_BRACKET) ? null : parseExpr()
        expect(TK.CLOSE_BRACKET)
        left = { type: 'Index', object: left, index }
        continue
      }
      if (at(TK.OPEN_PAREN) && left.type === 'Var') {
        left = { type: 'Call', name: left.name, args: parseArgList() }
        continue
      }
      if (at(TK.OPEN_PAREN) &&
          ['PropertyAccess', 'Index', 'Paren', 'MethodCall', 'Call',
           'StaticAccess', 'DynamicAccess'].includes(left.type)) {
        left = { type: 'CallExpr', callee: left, args: parseArgList() }
        continue
      }
      if (at(TK.OP) && ['++', '--'].includes(peek().value)) {
        left = { type: 'Unary', op: advance().value, expr: left, prefix: false }
        continue
      }
      break
    }
    return left
  }

  function parsePrimary () {
    const t = peek()
    const _ln = t.line
    if (t.type === TK.NUMBER) { advance(); return { type: 'Number', value: t.value, line: _ln } }
    if (t.type === TK.STRING) { advance(); return { type: 'String', value: t.value, quote: t.quote, line: _ln } }
    if (t.type === TK.VARIABLE) {
      advance()
      if (t.value === '$this') return { type: 'This', line: _ln }
      if (t.varvar || t.value.startsWith('$$')) {
        return { type: 'VarVar', name: t.value.replace(/^\$\$/, ''), line: _ln }
      }
      return { type: 'Var', name: t.value.slice(1), line: _ln }
    }
    if (t.type === TK.KEYWORD && ['true', 'false'].includes(t.value)) {
      advance(); return { type: 'Bool', value: t.value === 'true' }
    }
    if (t.type === TK.KEYWORD && t.value === 'null') {
      advance(); return { type: 'Null' }
    }
    if (t.type === TK.KEYWORD && t.value === 'array') {
      advance()
      if (!at(TK.OPEN_PAREN)) return { type: 'Var', name: 'array' }
      // array() is a special syntax — handle => inside
      expect(TK.OPEN_PAREN)
      const elements = []
      while (!at(TK.CLOSE_PAREN) && !at(TK.EOF)) {
        const val = parseExpr()
        if (match(TK.DOUBLE_ARROW)) {
          elements.push({ type: 'KeyValue', key: val, value: parseExpr() })
        } else {
          elements.push(val)
        }
        match(TK.COMMA)
      }
      expect(TK.CLOSE_PAREN)
      return { type: 'Array', elements }
    }
    // instanceof
    if ((t.type === TK.KEYWORD || t.type === TK.IDENT) && t.value === 'clone') {
      advance()
      return { type: 'Clone', expr: parseUnary() }
    }
    if (t.type === TK.IDENT || (t.type === TK.KEYWORD && ['self', 'parent', 'static'].includes(t.value))) {
      advance()
      if (at(TK.OPEN_PAREN)) return { type: 'Call', name: t.value, args: parseArgList() }
      return { type: 'Var', name: t.value }
    }
    // list($a, $b) = expr — destructuring
    if (t.type === TK.KEYWORD && t.value === 'list') {
      advance()
      const args = parseArgList()
      return { type: 'ListExpr', args }
    }
    // match($x) { 'a' => 1, 'b' => 2, default => 0 }
    if (t.type === TK.KEYWORD && t.value === 'match') {
      advance()
      expect(TK.OPEN_PAREN)
      const expr = parseExpr()
      expect(TK.CLOSE_PAREN)
      expect(TK.OPEN_BRACE)
      const arms = []
      while (!at(TK.CLOSE_BRACE) && !at(TK.EOF)) {
        if (match(TK.KEYWORD, 'default')) {
          expect(TK.DOUBLE_ARROW)
          arms.push({ type: 'MatchDefault', value: parseExpr() })
        } else {
          const pattern = parseExpr()
          expect(TK.DOUBLE_ARROW)
          const value = parseExpr()
          arms.push({ type: 'MatchArm', pattern, value })
        }
        match(TK.COMMA)
      }
      expect(TK.CLOSE_BRACE)
      return { type: 'Match', expr, arms }
    }
    // PHP 7.4 arrow functions: fn($x) => $x * 2
    if (t.type === TK.KEYWORD && t.value === 'fn') {
      advance()
      const params = parseParams()
      expect(TK.DOUBLE_ARROW)
      const body = parseExpr()
      return { type: 'ArrowFunc', params, body }
    }
    if (t.type === TK.KEYWORD && t.value === 'function') {
      // Anonymous function / closure
      advance()
      const params = parseParams()
      let uses = []
      if (match(TK.KEYWORD, 'use')) {
        expect(TK.OPEN_PAREN)
        while (!at(TK.CLOSE_PAREN)) {
          const byRef = match(TK.OP, '&')
          uses.push({ name: advance().value.replace('$', ''), byRef })
          match(TK.COMMA)
        }
        expect(TK.CLOSE_PAREN)
      }
      const returnType = parseReturnType()
      const body = parseBlock()
      return { type: 'Closure', params, uses, returnType, body }
    }
    if (match(TK.OPEN_PAREN)) {
      const expr = parseExpr()
      expect(TK.CLOSE_PAREN)
      return expr
    }
    if (match(TK.OPEN_BRACKET)) {
      // Array literal [a, b] or [k => v]
      const elements = []
      while (!at(TK.CLOSE_BRACKET) && !at(TK.EOF)) {
        const val = parseExpr()
        if (match(TK.DOUBLE_ARROW)) {
          elements.push({ type: 'KeyValue', key: val, value: parseExpr() })
        } else {
          elements.push(val)
        }
        match(TK.COMMA)
      }
      expect(TK.CLOSE_BRACKET)
      return { type: 'Array', elements }
    }
    // Unknown — skip
    advance()
    return { type: 'Unknown', value: t.value }
  }

  function parseArgList () {
    expect(TK.OPEN_PAREN)
    const args = []
    while (!at(TK.CLOSE_PAREN) && !at(TK.EOF)) {
      args.push(parseExpr())
      match(TK.COMMA)
    }
    expect(TK.CLOSE_PAREN)
    return args
  }

  return parseProgram()
}

exports.parse = parse

})(typeof module !== 'undefined' ? module.exports : (window.PhpParser = {}))
