/* js-to-u-treesitter.js — JS/TS→U transpiler using tree-sitter.
 *
 * Requires: web-tree-sitter + tree-sitter-javascript.wasm
 * Falls back to Acorn-based converter if tree-sitter unavailable.
 *
 * Usage:
 *   await JsToU.init();
 *   const {code, messages} = JsToU.convert(jsSource);
 */

;(function(exports) {
'use strict';

var parser = null;
var _ready = false;

function uName(n) {
  if (!n || n.length < 2) {
    return {'i':'ii','j':'jj','k':'kk','n':'nn','x':'xx','y':'yy',
            'a':'aa','b':'bb','c':'cc','e':'ee','_':'__'}[n] || n+n;
  }
  return n;
}

function mapType(tsType) {
  if (!tsType) return 'Tree';
  var t = tsType.replace(/\s/g, '');
  return {'number':'I','string':'S','boolean':'B','void':'',
          'any':'Tree','unknown':'Tree','never':'',
          'null':'Tree +N','undefined':'Tree +N',
          'Promise':'Tree','Array':'[Tree]','object':'Tree',
          'bigint':'I64','symbol':'Tree'}[t] || t;
}

// ── Expression emission ──────────────────────────────────────

// ── TypeScript type mapping ──────────────────────────────────────────
var TS_TYPE_MAP = {
  'string':'S', 'number':'N', 'boolean':'L', 'void':'none',
  'any':'Tree', 'unknown':'Tree', 'never':'none', 'undefined':'none',
  'null':'none', 'bigint':'I64', 'symbol':'Tree', 'object':'Tree',
  'Promise':'Tree +A', 'Array':'[Tree]', 'Map':'{Tree: Tree}',
  'Set':'{Tree: L}', 'Record':'{S: Tree}', 'Date':'I',
  'RegExp':'S', 'Error':'Tree', 'Buffer':'[B]',
  'Uint8Array':'[B]', 'Int32Array':'[I32]', 'Float32Array':'[N32]',
  'Float64Array':'[N]', 'ReadonlyArray':'[Tree] -M',
};

function mapTsType(text) {
  if (!text) return 'Tree';
  var t = text.replace(/\s/g,'');
  if (TS_TYPE_MAP[t]) return TS_TYPE_MAP[t];
  // string[] → [S]
  if (t.endsWith('[]')) return '[' + mapTsType(t.slice(0,-2)) + ']';
  // Promise<X> → X +A
  var gm = t.match(/^(\w+)<(.+)>$/);
  if (gm) {
    var base = gm[1], inner = gm[2];
    if (base === 'Promise') return mapTsType(inner) + ' +A';
    if (base === 'Array') return '[' + mapTsType(inner) + ']';
    if (base === 'Map') {
      var parts = splitGenericArgs(inner);
      return '{' + mapTsType(parts[0]) + ': ' + mapTsType(parts[1]) + '}';
    }
    if (base === 'Set') return '{' + mapTsType(inner) + ': L}';
    if (base === 'Record') { var rp = splitGenericArgs(inner); return '{' + mapTsType(rp[0]) + ': ' + mapTsType(rp[1]) + '}'; }
    if (base === 'Partial' || base === 'Required') return mapTsType(inner);
    if (base === 'Readonly') return mapTsType(inner) + ' -M';
    return base + '[' + inner.split(',').map(x => mapTsType(x.trim())).join(', ') + ']';
  }
  // X | null → X +N
  if (t.includes('|')) {
    var parts = t.split('|').map(x => x.trim());
    var hasNull = parts.some(x => x === 'null' || x === 'undefined');
    var rest = parts.filter(x => x !== 'null' && x !== 'undefined');
    if (hasNull && rest.length === 1) return mapTsType(rest[0]) + ' +N';
    if (rest.length === 1) return mapTsType(rest[0]);
    return 'Tree';
  }
  // X & Y → X (intersection, take first)
  if (t.includes('&')) return mapTsType(t.split('&')[0].trim());
  return t;
}

function splitGenericArgs(s) {
  var depth = 0, parts = [], cur = '';
  for (var i = 0; i < s.length; i++) {
    if (s[i] === '<') depth++;
    else if (s[i] === '>') depth--;
    else if (s[i] === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function tsAnnotation(node) {
  // Find type_annotation child → extract text → map
  if (!node || !node.children) return '';
  for (var i = 0; i < node.children.length; i++) {
    var c = node.children[i];
    if (c.type === 'type_annotation') {
      var typeText = '';
      for (var j = 0; j < c.children.length; j++) {
        if (c.children[j].type !== ':') typeText += c.children[j].text;
      }
      return mapTsType(typeText.trim());
    }
  }
  return '';
}

function tsReturnAnnotation(node) {
  var t = tsAnnotation(node);
  return t && t !== 'none' && t !== 'Tree' ? ' -> ' + t : '';
}

function tsParamType(node) {
  var t = tsAnnotation(node);
  return t || 'Tree';
}

function isReadonly(node) {
  if (!node || !node.children) return false;
  return node.children.some(function(c) { return c.text === 'readonly'; });
}

function emitTsParam(p) {
  var name = '';
  var type = 'Tree';
  var opt = '';
  p.children.forEach(function(c) {
    if (c.type === 'identifier') name = uName(c.text);
    if (c.type === 'type_annotation') {
      var tt = c.children.filter(function(x) { return x.type !== ':'; }).map(function(x) { return x.text; }).join('');
      type = mapTsType(tt.trim());
    }
    if (c.text === '?') opt = ' +N';
  });
  return name + ': ' + type + opt;
}

function emitExpr(node) {
  if (!node) return 'none';
  var t = node.type;

  // ── TypeScript-specific expressions ──
  if (t === 'as_expression' || t === 'satisfies_expression') {
    // x as Type → x (erase type assertion)
    return node.children[0] ? emitExpr(node.children[0]) : 'none';
  }
  if (t === 'non_null_expression') {
    // x! → x (erase non-null assertion)
    return node.children[0] ? emitExpr(node.children[0]) : 'none';
  }
  if (t === 'type_assertion') {
    // <Type>x → x (erase angle-bracket assertion)
    var last = node.children[node.children.length - 1];
    return last ? emitExpr(last) : 'none';
  }

  if (t === 'identifier') {
    var n = node.text;
    if (n === 'undefined' || n === 'null') return 'none';
    if (n === 'true') return 'true';
    if (n === 'false') return 'false';
    if (n === 'this') return 't';
    if (n === 'console') return ''; // handled at call level
    return uName(n);
  }

  if (t === 'number') return node.text;
  if (t === 'string' || t === 'template_string') {
    var s = node.text;
    if (t === 'tagged_template_expression') {
    var tag = emitExpr(node.child(0));
    var template = emitExpr(node.child(1));
    return tag + '(' + template + ')';
  }
  if (s.startsWith('`')) {
      // Template literal → U backtick interpolation
      return s.replace(/\$\{/g, '{{').replace(/\}/g, '}}');
    }
    if (s.startsWith("'")) return '"' + s.slice(1,-1) + '"';
    return s;
  }

  if (t === 'true') return 'true';
  if (t === 'false') return 'false';
  if (t === 'null' || t === 'undefined') return 'none';

  if (t === 'augmented_assignment_expression' && node.child(1) && (node.child(1).text === '??=' || node.child(1).text === '||=' || node.child(1).text === '&&=')) {
    var lhs = emitExpr(node.child(0));
    var rhs = emitExpr(node.child(2));
    var op = node.child(1).text;
    if (op === '??=') return lhs + ' = ' + lhs + ' ?? ' + rhs;
    if (op === '||=') return lhs + ' = ' + lhs + ' || ' + rhs;
    return lhs + ' = ' + lhs + ' && ' + rhs;
  }

  if (t === 'binary_expression' || t === 'augmented_assignment_expression' || t === 'logical_expression') {
    var op = '';
    var left = null, right = null;
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (!left && ch.type !== 'comment') left = ch;
      else if (left && !op && ch.isNamed === false) op = ch.text;
      else if (left && op) right = ch;
    }
    if (op === '===' || op === '!==') op = op.slice(0, -1);
    if (op === '&&') op = '&&';
    if (op === '||') op = '||';
    return emitExpr(left) + ' ' + op + ' ' + emitExpr(right);
  }

  if (t === 'unary_expression' || t === 'update_expression') {
    var op = node.child(0).text;
    var arg = node.child(1) || node.child(0);
    if (op === 'typeof') return emitExpr(node.child(1)) + '.type()';
    if (op === '!') return '!(' + emitExpr(node.child(1)) + ')';
    if (op === '++') return emitExpr(arg) + ' + 1';
    if (op === '--') return emitExpr(arg) + ' - 1';
    return op + emitExpr(node.child(1));
  }

  if (t === 'ternary_expression' || t === 'conditional_expression') {
    return emitExpr(node.child(0)) + ' ? ' + emitExpr(node.child(2)) + ' : ' + emitExpr(node.child(4));
  }

  if (t === 'assignment_expression') {
    var lhs = emitExpr(node.child(0));
    var rhs = emitExpr(node.child(2));
    return lhs + ' = ' + rhs;
  }

  if (t === 'call_expression') {
    var func = emitExpr(node.childForFieldName('function') || node.child(0));
    var argNode = node.childForFieldName('arguments');
    var args = [];
    if (argNode) {
      for (var ci = 0; ci < argNode.childCount; ci++) {
        var ch = argNode.child(ci);
        if (ch.type !== '(' && ch.type !== ')' && ch.type !== ',') {
          args.push(emitExpr(ch));
        }
      }
    }
    // Special mappings:
    if (func === '.log' || func === 'console.log' || func === '.log') return 'print(' + args.join(', ') + ')';
    if (func === 'console.error' || func === 'console.warn') return 'print(' + args.join(', ') + ')';
    if (func.endsWith('.forEach')) {
      var obj = func.replace('.forEach', '');
      return obj + '.on(' + args.join(', ') + ')';
    }
    if (func.endsWith('.push')) return func + '(' + args.join(', ') + ')';
    if (func.endsWith('.map')) return func + '(' + args.join(', ') + ')';
    if (func.endsWith('.filter')) return func + '(' + args.join(', ') + ')';
    if (func.endsWith('.reduce')) return func + '(' + args.join(', ') + ')';
    if (func === 'Object.keys') return args[0] + '.keys()';
    if (func === 'Object.values') return args[0] + '.values()';
    if (func === 'Array.isArray') return args[0] + ' :: [Tree]';
    if (func === 'Symbol' || func === 'Symbol.for') return '// Symbol(' + args.join(', ') + ')';
    if (func === 'WeakMap') return '{S: Tree}';
    if (func === 'WeakSet') return '{Tree}';
    if (func === 'Proxy') return '// Proxy(' + args.join(', ') + ')';
    if (func === 'Reflect.get') return args[0] + '.' + args[1];
    if (func === 'Reflect.set') return args[0] + '.' + args[1] + ' = ' + args[2];
    if (func === 'JSON.parse') return 'JSON.decode(' + args.join(', ') + ')';
    if (func === 'JSON.stringify') return 'JSON.encode(' + args.join(', ') + ')';
    if (func === 'parseInt') return args[0] + '.to_int()';
    if (func === 'parseFloat') return 'R(' + args[0] + ')';
    if (func === 'String') return 'S(' + args[0] + ')';
    if (func === 'import') return 'o ' + args[0];
    if (func === 'require') return 'o ' + args[0];
    if (func === 'setTimeout') return 'u_timer_set(' + (args[1]||'0') + ', ' + args[0] + ', none)';
    if (func === 'Promise.resolve') return args[0] || 'none';
    if (func === 'Promise.all') return '// Promise.all(' + args.join(', ') + ')';
    // Remove `new ` — U constructors don't use new:
    if (func.startsWith('new ')) func = func.substring(4);
    return func + '(' + args.join(', ') + ')';
  }

  if (t === 'new_expression') {
    var cls = emitExpr(node.child(1));
    var argNode = node.childForFieldName('arguments');
    var args = [];
    if (argNode) {
      for (var ci = 0; ci < argNode.childCount; ci++) {
        var ch = argNode.child(ci);
        if (ch.type !== '(' && ch.type !== ')' && ch.type !== ',') args.push(emitExpr(ch));
      }
    }
    return cls + '(' + args.join(', ') + ')';
  }

  if (t === 'member_expression') {
    var obj = emitExpr(node.childForFieldName('object') || node.child(0));
    var prop = node.childForFieldName('property') || node.child(2);
    var propText = prop ? prop.text : '?';
    if (obj === 'console') return '.' + propText;
    if (propText === 'length') return obj + '.length';
    if (propText.startsWith('#')) propText = '_' + propText.slice(1);
    return obj + '.' + propText;
  }

  if (t === 'subscript_expression') {
    return emitExpr(node.child(0)) + '[' + emitExpr(node.child(2)) + ']';
  }

  if (t === 'arrow_function') {
    return emitArrow(node);
  }

  if (t === 'function_expression' || t === 'function') {
    return emitArrow(node);
  }

  if (t === 'array') {
    var elems = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== '[' && ch.type !== ']' && ch.type !== ',') elems.push(emitExpr(ch));
    }
    return '[' + elems.join(', ') + ']';
  }

  if (t === 'object') {
    var pairs = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'pair') {
        pairs.push(emitExpr(ch.childForFieldName('key') || ch.child(0)) + ': ' + emitExpr(ch.childForFieldName('value') || ch.child(2)));
      }
      if (ch.type === 'shorthand_property_identifier') {
        pairs.push(ch.text + ': ' + uName(ch.text));
      }
    }
    return '{' + pairs.join(', ') + '}';
  }

  if (t === 'regex') {
    // /pattern/flags → Regex("pattern", "flags")
    var text = node.text;
    var lastSlash = text.lastIndexOf('/');
    var pattern = text.slice(1, lastSlash);
    var flags = text.slice(lastSlash + 1);
    return 'Regex("' + pattern.replace(/"/g, '\\"') + '"' + (flags ? ', "' + flags + '"' : '') + ')';
  }

  if (t === 'spread_element') {
    return '...' + emitExpr(node.child(1));
  }

  if (t === 'await_expression') {
    return 'a ' + emitExpr(node.child(1));
  }

  if (t === 'yield_expression') {
    return 'w ' + emitExpr(node.child(1));
  }

  if (t === 'optional_chain_expression') {
    return emitExpr(node.child(0));
  }

  if (t === 'parenthesized_expression') {
    return '(' + emitExpr(node.child(1)) + ')';
  }

  if (t === 'comma_expression' || t === 'sequence_expression') {
    var parts = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== ',') parts.push(emitExpr(ch));
    }
    return parts.join('; ');
  }

  return node.text;
}

function emitArrow(node) {
  var params = node.childForFieldName('parameters') || node.childForFieldName('parameter');
  var body = node.childForFieldName('body');
  var plist = [];
  if (params) {
    if (params.type === 'identifier') {
      plist.push(uName(params.text));
    } else if (params.type === 'formal_parameters') {
      for (var ci = 0; ci < params.childCount; ci++) {
        var ch = params.child(ci);
        if (ch.type === 'identifier') plist.push(uName(ch.text));
        if (ch.type === 'assignment_pattern') plist.push(uName(ch.child(0).text));
        if (ch.type === 'rest_pattern') plist.push('// ...' + ch.child(1).text);
      }
    }
  }
  if (body && body.type === 'statement_block') {
    return plist.join(', ') + ' => (' + emitBlock(body, '') + ')';
  }
  return plist.join(', ') + ' => ' + emitExpr(body);
}

// ── Statement emission ──────────────────────────────────────
function emitStmt(node, indent) {
  if (!node) return '';
  var tab = indent || '';
  var t = node.type;

  // ── TypeScript-specific statements ──
  if (t === 'interface_declaration') {
    var name = getText(node, 'type_identifier') || getText(node, 'identifier') || '?';
    var tp = node.children.find(function(c) { return c.type === 'type_parameters'; });
    var tpStr = tp ? '[' + tp.children.filter(function(c) { return c.type === 'type_parameter'; })
      .map(function(c) { return getText(c, 'type_identifier') || 'T'; }).join(', ') + ']' : '';
    var ext = '';
    var ec = node.children.find(function(c) { return c.type === 'extends_type_clause'; });
    if (ec) { var pn = getText(ec, 'type_identifier'); if (pn) ext = ' : ' + pn; }
    var lines = [ind + 'd ' + name + tpStr + ext];
    var body = node.children.find(function(c) { return c.type === 'interface_body' || c.type === 'object_type'; });
    if (body) body.children.forEach(function(m) {
      if (m.type === 'property_signature') {
        var pn = getText(m, 'property_identifier') || '';
        var pt = tsAnnotation(m) || 'Tree';
        var opt = m.children.some(function(c) { return c.text === '?'; }) ? ' +N' : '';
        var ro = isReadonly(m) ? ' -M' : ' +M';
        lines.push(ind + '\t' + pn + ': ' + pt + ro + opt);
      } else if (m.type === 'method_signature') {
        var mn = getText(m, 'property_identifier') || '';
        var ret = tsReturnAnnotation(m);
        lines.push(ind + '\tf ' + mn + '()' + ret + '\n' + ind + '\t\t...');
      }
    });
    return lines.join('\n');
  }
  if (t === 'enum_declaration') {
    var name = getText(node, 'identifier') || '?';
    var lines = [ind + 'd ' + name];
    var body = node.children.find(function(c) { return c.type === 'enum_body'; });
    var idx = 0;
    if (body) body.children.forEach(function(m) {
      if (m.type === 'enum_assignment') {
        var n = getText(m, 'property_identifier') || '';
        var v = m.children.find(function(c) { return c.type === 'number' || c.type === 'string'; });
        lines.push(ind + '\t' + n + ': I +G = ' + (v ? v.text : idx));
        idx++;
      } else if (m.type === 'property_identifier' || m.type === 'identifier') {
        lines.push(ind + '\t' + m.text + ': I +G = ' + idx);
        idx++;
      }
    });
    return lines.join('\n');
  }
  if (t === 'type_alias_declaration') {
    var name = getText(node, 'type_identifier') || '?';
    return ind + '// type ' + name + ' (erased)';
  }
  if (t === 'ambient_declaration') {
    return ind + '// declare (ambient, erased)';
  }
  if (t === 'module' || t === 'internal_module') {
    var name = getText(node, 'identifier') || getText(node, 'string') || '?';
    var body = node.children.find(function(c) { return c.type === 'statement_block'; });
    var inner = body ? body.children.map(function(c) { return emitStmt(c, depth+1); }).filter(Boolean).join('\n') : '';
    return ind + 'o ' + name + ' => (\n' + inner + '\n' + ind + ')';
  }

  if (t === 'expression_statement') {
    var e = emitExpr(node.child(0));
    return e ? tab + e : '';
  }

  if (t === 'return_statement') {
    var val = node.childCount > 1 ? emitExpr(node.child(1)) : '';
    return tab + 'r => ' + val;
  }

  if (t === 'variable_declaration') {
    var lines = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'variable_declarator') {
        // Check for destructuring:
        var nameNode = ch.childForFieldName('name') || ch.child(0);
        if (nameNode && (nameNode.type === 'array_pattern' || nameNode.type === 'object_pattern')) {
          var init = ch.childForFieldName('value') || ch.child(2);
          var pattern = emitExpr(nameNode);
          lines.push(tab + pattern + ' = ' + (init ? emitExpr(init) : 'none'));
          continue;
        }
        var name = uName(ch.childForFieldName('name') ? ch.childForFieldName('name').text : ch.child(0).text);
        var init = ch.childForFieldName('value') || ch.child(2);
        if (init) {
          var isMut = node.child(0).text !== 'const';
          lines.push(tab + name + (isMut ? ': Tree +M' : '') + ' = ' + emitExpr(init));
        } else {
          lines.push(tab + name + ': Tree +M = none');
        }
      }
    }
    return lines.join('\n');
  }

  if (t === 'if_statement') {
    var cond = emitExpr(node.childForFieldName('condition'));
    var body = emitBlock(node.childForFieldName('consequence'), tab);
    var result = tab + cond + ' & (\n' + body + '\n' + tab + ')';
    var alt = node.childForFieldName('alternative');
    if (alt) {
      if (alt.type === 'if_statement') {
        result += '\n' + emitStmt(alt, tab);
      } else {
        result += '\n' + emitBlock(alt, tab);
      }
    }
    return result;
  }

  if (t === 'for_statement') {
    // Try to detect: for(let i=0; i<N; i++) → (0..N).on(i => (...))
    var body = node.childForFieldName('body');
    // Walk children to find init, condition, update:
    var parts = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== '(' && ch.type !== ')' && ch.type !== ';' && ch.type !== 'for')
        parts.push(ch);
    }
    if (parts.length >= 3) {
      // parts[0] = init, parts[1] = condition, parts[2] = update
      var initNode = parts[0];
      var testNode = parts[1];
      // Try to extract: i=0, i<N → (0..N).on(i => ...)
      var loopVar = null, startVal = '0', endVal = null;
      if (initNode.type === 'lexical_declaration' || initNode.type === 'variable_declaration') {
        var decl = initNode.child(1);
        if (decl && decl.type === 'variable_declarator') {
          loopVar = uName(decl.child(0).text);
          var iv = decl.childForFieldName('value') || decl.child(2);
          if (iv) startVal = emitExpr(iv);
        }
      }
      if (testNode && testNode.type === 'binary_expression') {
        var op = testNode.child(1) ? testNode.child(1).text : '';
        if (op === '<' || op === '<=') {
          endVal = emitExpr(testNode.child(2));
          if (op === '<=') endVal = endVal;
        }
      }
      if (loopVar && endVal) {
        var bodyCode = emitBlock(body, tab);
        return tab + '(' + startVal + '..' + endVal + ').on(' + loopVar + ' => (\n' + bodyCode + '\n' + tab + '))';
      }
    }
    // Fallback: emit as comment + body
    return tab + '// for loop\n' + emitBlock(body, tab);
  }

  if (t === 'for_in_statement') {
    var loopVar = uName(node.child(2).text);
    var obj = emitExpr(node.child(4));
    var body = emitBlock(node.childForFieldName('body') || node.child(6), tab);
    return tab + obj + '.keys().on(' + loopVar + ' => (\n' + body + '\n' + tab + '))';
  }

  if (t === 'for_of_statement' || t === 'for_each_statement') {
    var decl = node.child(2);
    var loopVar = decl.type === 'variable_declaration' ? decl.child(1).child(0).text : decl.text;
    loopVar = uName(loopVar);
    var iter = emitExpr(node.child(4));
    var body = emitBlock(node.childForFieldName('body') || node.child(6), tab);
    return tab + iter + '.on(' + loopVar + ' => (\n' + body + '\n' + tab + '))';
  }

  if (t === 'while_statement') {
    var cond = emitExpr(node.childForFieldName('condition'));
    var body = emitBlock(node.childForFieldName('body'), tab);
    return tab + '// while ' + cond + '\n' + tab + cond + ' & (\n' + body + '\n' + tab + ')';
  }

  if (t === 'do_statement') {
    var body = emitBlock(node.child(1), tab);
    var cond = emitExpr(node.childForFieldName('condition'));
    return body + '\n' + tab + '// while ' + cond;
  }

  if (t === 'switch_statement') {
    var disc = emitExpr(node.childForFieldName('value') || node.child(2));
    var body = node.childForFieldName('body');
    var lines = [tab + '// switch ' + disc];
    if (body) {
      for (var ci = 0; ci < body.childCount; ci++) {
        var ch = body.child(ci);
        if (ch.type === 'switch_case') {
          var val = ch.child(1);
          var caseBody = '';
          for (var si = 2; si < ch.childCount; si++) {
            if (ch.child(si).type !== ':') caseBody += emitStmt(ch.child(si), tab + '\t') + '\n';
          }
          lines.push(tab + disc + ' == ' + emitExpr(val) + ' & (\n' + caseBody + tab + ')');
        }
        if (ch.type === 'switch_default') {
          for (var si = 1; si < ch.childCount; si++) {
            if (ch.child(si).type !== ':') lines.push(emitStmt(ch.child(si), tab));
          }
        }
      }
    }
    return lines.join('\n');
  }

  if (t === 'try_statement') {
    var tryBody = emitBlock(node.child(1), tab);
    var result = tryBody;
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'catch_clause') {
        var param = ch.childForFieldName('parameter');
        var errName = param ? uName(param.text) : 'err';
        var handler = emitBlock(ch.childForFieldName('body') || ch.child(ch.childCount - 1), tab);
        result = tab + 'e.on((' + errName + ': Tree) => (\n' + handler + '\n' + tab + '))\n' + result;
      }
      if (ch.type === 'finally_clause') {
        result += '\n' + emitBlock(ch.child(1), tab);
      }
    }
    return result;
  }

  if (t === 'throw_statement') {
    return tab + 'x ' + emitExpr(node.child(1));
  }

  if (t === 'function_declaration') {
    return emitFuncDecl(node, tab);
  }

  if (t === 'class_declaration') {
    var cName = '';
    var typeParams = '';
    var extStr = '';
    var implStr = '';
    var isAbstract = node.children.some(function(c) { return c.text === 'abstract'; });
    node.children.forEach(function(c) {
      if (c.type === 'type_identifier' || (c.type === 'identifier' && !cName)) cName = c.text;
      if (c.type === 'type_parameters') {
        typeParams = '[' + c.children.filter(function(x) { return x.type === 'type_parameter'; })
          .map(function(x) { return getText(x, 'type_identifier') || 'T'; }).join(', ') + ']';
      }
      if (c.type === 'class_heritage') {
        c.children.forEach(function(h) {
          if (h.type === 'extends_clause') {
            var pn = getText(h, 'identifier') || getText(h, 'type_identifier');
            if (pn) extStr = ' : ' + pn;
          }
          if (h.type === 'implements_clause') {
            var ifaces = h.children.filter(function(x) { return x.type === 'type_identifier'; }).map(function(x) { return x.text; });
            if (ifaces.length && !extStr) extStr = ' : ' + ifaces[0];
          }
        });
      }
    });
    return emitClassDecl(node, tab);
  }

  if (t === 'import_statement') {
    var src = '';
    for (var ci = 0; ci < node.childCount; ci++) {
      if (node.child(ci).type === 'string') src = node.child(ci).text.replace(/['"]/g, '');
    }
    return tab + 'o "' + src + '"';
  }

  if (t === 'export_statement') {
    var decl = node.childForFieldName('declaration');
    if (decl) return emitStmt(decl, tab);
    return tab + '// export';
  }

  if (t === 'lexical_declaration') {
    return emitStmt({type: 'variable_declaration', childCount: node.childCount, child: function(i) { return node.child(i); }}, tab);
  }

  if (t === 'comment') {
    var text = node.text;
    if (text.startsWith('//')) return tab + text;
    return tab + '// ' + text.replace(/\/\*|\*\//g, '').trim();
  }

  if (t === 'empty_statement') return '';
  if (t === 'break_statement') return tab + '// break';
  if (t === 'labeled_statement') {
    var label = node.child(0).text;
    var body = emitStmt(node.child(2), tab);
    return tab + '// label: ' + label + '\n' + body;
  }
  if (t === 'continue_statement') return tab + '// continue';
  if (t === 'with_statement') return tab + '// with (deprecated)';
  if (t === 'debugger_statement') return tab + '// debugger';

  return tab + '// ' + t + ': ' + node.text.split('\n')[0].substring(0, 50);
}

function emitBlock(node, parentIndent) {
  if (!node) return '';
  var tab = parentIndent + '\t';
  var lines = [];
  if (node.type === 'statement_block') {
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== '{' && ch.type !== '}') {
        var line = emitStmt(ch, tab);
        if (line) lines.push(line);
      }
    }
  } else {
    lines.push(emitStmt(node, tab));
  }
  return lines.join('\n');
}

function _inferRetType(body) {
  if (!body) return '';
  for (var ci = 0; ci < body.childCount; ci++) {
    var ch = body.child(ci);
    if (ch.type === 'return_statement' && ch.childCount > 1) {
      var val = ch.child(1);
      if (!val) return '';
      if (val.type === 'number') return 'I';
      if (val.type === 'string') return 'S';
      if (val.type === 'true' || val.type === 'false') return 'B';
      if (val.type === 'template_string') return 'S';
      if (val.type === 'array') return '[Tree]';
      if (val.type === 'object') return 'Tree';
      if (val.type === 'binary_expression') {
        // + with string → S, arithmetic → I
        var op = val.child(1) ? val.child(1).text : '';
        if (op === '+') {
          var lt = val.child(0) ? val.child(0).type : '';
          var rt = val.child(2) ? val.child(2).type : '';
          if (lt === 'string' || rt === 'string') return 'S';
          return 'I';
        }
        if ('< > <= >= == != === !=='.indexOf(op) >= 0) return 'B';
        return 'I';
      }
      if (val.type === 'call_expression') return 'Tree';
      if (val.type === 'identifier') return 'Tree';
      if (val.type === 'member_expression') return 'Tree';
      return 'Tree';
    }
    // Check inside if/else blocks:
    if (ch.type === 'if_statement') {
      var rt = _inferRetType(ch.childForFieldName('consequence'));
      if (rt) return rt;
    }
  }
  return '';
}

function emitFuncDecl(node, tab) {
  var name = node.childForFieldName('name') ? node.childForFieldName('name').text : '';
  var params = node.childForFieldName('parameters');
  var body = node.childForFieldName('body');
  var isAsync = false;
  var isGenerator = false;
  for (var ci = 0; ci < node.childCount; ci++) {
    if (node.child(ci).text === 'async') isAsync = true;
      if (node.child(ci).text === '*' || node.child(ci).type === '*') isGenerator = true;
  }
  var plist = [];
  if (params) {
    for (var ci = 0; ci < params.childCount; ci++) {
      var ch = params.child(ci);
      if (ch.type === 'identifier') plist.push(uName(ch.text) + ': Tree');
      if (ch.type === 'assignment_pattern') plist.push(uName(ch.child(0).text) + ': Tree +M = ' + emitExpr(ch.child(2)));
      if (ch.type === 'rest_pattern') plist.push('// ...' + ch.child(1).text);
    }
  }
  var asyncMod = isAsync ? '+A ' : (isGenerator ? '+W ' : '');
  var bodyCode = emitBlock(body, tab);
  var retType = _inferRetType(body);
  var retStr = retType ? ' -> ' + retType : '';
  return tab + 'f' + asyncMod + ' ' + name + '(' + plist.join(', ') + ')' + retStr + '\n' + bodyCode;
}

function emitClassDecl(node, tab) {
  // Check for decorators:
  var decoLines = [];
  if (node.previousSibling && node.previousSibling.type === 'decorator') {
    decoLines.push(tab + '// ' + node.previousSibling.text);
  }
  var name = node.childForFieldName('name') ? node.childForFieldName('name').text : '?';
  var parent = '';
  var superNode = node.childForFieldName('superclass') || node.childForFieldName('heritage');
  // Check for extends:
  for (var ci = 0; ci < node.childCount; ci++) {
    if (node.child(ci).type === 'class_heritage') {
      for (var si = 0; si < node.child(ci).childCount; si++) {
        var sh = node.child(ci).child(si);
        if (sh.type === 'identifier') parent = ' : ' + sh.text;
      }
    }
  }
  var lines = [tab + 'd ' + name + parent];
  var body = node.childForFieldName('body');
  if (body) {
    // Scan constructor for this.X assignments → fields:
    var fields = {};
    for (var ci = 0; ci < body.childCount; ci++) {
      var ch = body.child(ci);
      if (ch.type === 'method_definition') {
        var mname = ch.childForFieldName('name') ? ch.childForFieldName('name').text : '';
        if (mname === 'constructor') {
          scanConstructor(ch.childForFieldName('body'), fields);
        }
      }
      if (ch.type === 'static_block') {
        lines.push(tab + '\t// static init block');
        lines.push(emitBlock(ch, tab + '\t'));
        continue;
      }
      if (ch.type === 'field_definition' || ch.type === 'public_field_definition') {
        var fname = ch.childForFieldName('property') ? ch.childForFieldName('property').text : ch.child(0).text;
        var finit = ch.childForFieldName('value') || ch.child(2);
        fields[fname] = emitExpr(finit) || 'none';
      }
    }
    for (var f in fields) {
      lines.push(tab + '\t' + f + ': Tree +M = ' + fields[f]);
    }
    if (Object.keys(fields).length) lines.push('');
    // Emit methods:
    for (var ci = 0; ci < body.childCount; ci++) {
      var ch = body.child(ci);
      if (ch.type === 'method_definition') {
        var mname = ch.childForFieldName('name') ? ch.childForFieldName('name').text : '';
        if (mname === 'constructor') continue;
        var isStatic = false;
        for (var si = 0; si < ch.childCount; si++) {
          if (ch.child(si).text === 'static') isStatic = true;
        }
        var staticMod = isStatic ? '+G ' : '';
        lines.push(emitFuncDecl(ch, tab + '\t'));
      }
    }
  }
  return lines.join('\n');
}

function scanConstructor(body, fields) {
  if (!body) return;
  for (var ci = 0; ci < body.childCount; ci++) {
    var ch = body.child(ci);
    if (ch.type === 'expression_statement') {
      var expr = ch.child(0);
      if (expr && expr.type === 'assignment_expression') {
        var lhs = expr.child(0);
        if (lhs && lhs.type === 'member_expression') {
          var obj = lhs.child(0);
          if (obj && obj.text === 'this') {
            var prop = lhs.childForFieldName('property') || lhs.child(2);
            if (prop) {
              fields[prop.text] = emitExpr(expr.child(2));
            }
          }
        }
      }
    }
  }
}

// ── Main ─────────────────────────────────────────────────────
async function init() {
  if (_ready) return;
  await TreeSitter.init();
  parser = new TreeSitter();
  var JS = await TreeSitter.Language.load(
    'https://cdn.jsdelivr.net/npm/tree-sitter-javascript@0.23.1/tree-sitter-javascript.wasm'
  );
  parser.setLanguage(JS);
  _ready = true;
}

function convert(code) {
  var msgs = [];
  if (!_ready) {
    msgs.push({line: 0, text: 'Tree-sitter not initialized', type: 'err'});
    return {code: '// tree-sitter not loaded', messages: msgs};
  }
  var tree = parser.parse(code);
  var root = tree.rootNode;
  var lines = [];
  for (var ci = 0; ci < root.childCount; ci++) {
    var line = emitStmt(root.child(ci), '');
    if (line) lines.push(line);
  }
  // Build source map
  var sourceMap = [];
  var outLines = lines.join('\n\n').split('\n');
  var jsLines = code.split('\n');
  
  for (var oi = 0; oi < outLines.length; oi++) {
    var ol = outLines[oi].trim();
    var name = null, jsPattern = null;
    
    if (/^d\s+\w/.test(ol)) {
      name = ol.split(/[\s+(]/)[1];
      if (name) jsPattern = new RegExp('class\\s+' + name + '\\b');
    }
    else if (/^\t*f[+\w]*\s+\w+\(/.test(ol)) {
      var m = ol.match(/f[+\w]*\s+(\w+)\(/);
      if (m) { name = m[1]; jsPattern = new RegExp('(function\\s+' + name + '|' + name + '\\s*[=(].*=>)'); }
    }
    
    if (name && jsPattern) {
      for (var ji = 0; ji < jsLines.length; ji++) {
        if (jsPattern.test(jsLines[ji])) {
          sourceMap.push({genLine: oi + 1, genCol: 0, srcLine: ji + 1, srcCol: 0, name: name});
          break;
        }
      }
    }
  }
  
  return {code: lines.join('\n\n'), messages: msgs, sourceMap: sourceMap};
}

exports.JsToU = {
  init: init,
  convert: convert,
  mapType: mapType,
  uName: uName,
};

})(typeof module !== 'undefined' ? module.exports : window);
