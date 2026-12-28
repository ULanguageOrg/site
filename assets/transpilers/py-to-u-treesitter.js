/* py-to-u-treesitter.js — Python→U transpiler using tree-sitter.
 *
 * Requires: web-tree-sitter (loaded as window.TreeSitter)
 *           tree-sitter-python.wasm grammar
 *
 * Usage:
 *   await PyToU.init();  // load WASM once
 *   const {code, messages} = PyToU.convert(pythonSource);
 */

;(function(exports) {
'use strict';

var parser = null;
var Python = null;
var _ready = false;

// ── Type mapping ──────────────────────────────────────────────
var TYPE_MAP = {
  'int': 'I', 'float': 'R', 'str': 'S', 'bool': 'B',
  'list': '[Tree]', 'dict': '{S: Tree}', 'set': '{Tree}',
  'bytes': '[I8]', 'None': '', 'none': '', 'NoneType': '',
  'Any': 'Tree', 'object': 'Tree',
  'Optional': '+N',  // handled specially
};

function mapType(t) {
  if (!t) return 'Tree';
  t = t.replace(/\s/g, '');
  // Optional[X] → X +N
  var optMatch = t.match(/^Optional\[(.+)\]$/);
  if (optMatch) return mapType(optMatch[1]) + ' +N';
  // List[X] → [X]
  var listMatch = t.match(/^(?:List|list)\[(.+)\]$/);
  if (listMatch) return '[' + mapType(listMatch[1]) + ']';
  // Dict[K,V] → {K: V}
  var dictMatch = t.match(/^(?:Dict|dict)\[(.+),\s*(.+)\]$/);
  if (dictMatch) return '{' + mapType(dictMatch[1]) + ': ' + mapType(dictMatch[2]) + '}';
  // Set[X] → {X}
  var setMatch = t.match(/^(?:Set|set)\[(.+)\]$/);
  if (setMatch) return '{' + mapType(setMatch[1]) + '}';
  // Tuple → Tree (no tuple in U)
  if (t.startsWith('Tuple')) return 'Tree';
  return TYPE_MAP[t] || t;
}

// ── Name mapping ──────────────────────────────────────────────
function uName(n) {
  if (!n || n.length < 2) {
    // U requires 2+ char identifiers
    if (n === 'i') return 'ii';
    if (n === 'j') return 'jj';
    if (n === 'k') return 'kk';
    if (n === 'n') return 'nn';
    if (n === 'x') return 'xx';
    if (n === 'y') return 'yy';
    if (n === 's') return 'ss';
    if (n === 'v') return 'vv';
    if (n === 'a') return 'aa';
    if (n === 'b') return 'bb';
    if (n === 'c') return 'cc';
    if (n === 'd') return 'dd';
    if (n === 'e') return 'ee';
    if (n === 'f') return 'ff';
    if (n === '_') return '__';
    return n + n;
  }
  // Python reserved → safe names
  if (n === 'self') return 't';
  if (n === 'cls') return 'Cls';
  return n;
}

// ── Mutation tracking ─────────────────────────────────────────
var _mutated = {};
var _declared = {};

function resetTracking() {
  _mutated = {};
  _declared = {};
}

// ── AST walking ───────────────────────────────────────────────
function nodeText(node) {
  return node.text;
}

function emitExpr(node) {
  if (!node) return 'none';
  var t = node.type;

  if (t === 'identifier') {
    var n = nodeText(node);
    if (n === 'None') return 'none';
    if (n === 'True') return 'true';
    if (n === 'False') return 'false';
    if (n === 'self') return 't';
    return uName(n);
  }

  if (t === 'integer' || t === 'float') return nodeText(node);
  if (t === 'string') {
    var s = nodeText(node);
    // f-string: f"hello {name}" → `hello {{name}}`
    if (s.startsWith('f"') || s.startsWith("f'")) {
      var inner = s.slice(2, -1);
      // Strip format specs: {x:.2f} → {{x}}
      inner = inner.replace(/\{([^}:]+):[^}]*\}/g, '{$1}');
      return '`' + inner.replace(/\{/g, '{{').replace(/\}/g, '}}') + '`';
    }
    // Convert single quotes to double:
    if (s.startsWith("'")) return '"' + s.slice(1, -1) + '"';
    return s;
  }
  if (t === 'concatenated_string') {
    var parts = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'string') parts.push(emitExpr(ch));
    }
    return parts.join(' + ');
  }

  if (t === 'true') return 'true';
  if (t === 'false') return 'false';
  if (t === 'none') return 'none';

  if (t === 'binary_operator') {
    var op = nodeText(node.childForFieldName('operator') || node.child(1));
    var left = emitExpr(node.childForFieldName('left') || node.child(0));
    var right = emitExpr(node.childForFieldName('right') || node.child(2));
    if (op === '//') op = '/';  // integer division
    if (op === '**') return 'Math.pow(' + left + ', ' + right + ')';
    if (op === 'and') op = '&&';
    if (op === 'or') op = '||';
    return left + ' ' + op + ' ' + right;
  }

  if (t === 'comparison_operator') {
    // a < b < c → (a < b) && (b < c)
    var parts = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      parts.push(node.child(ci));
    }
    if (parts.length === 3) {
      return emitExpr(parts[0]) + ' ' + nodeText(parts[1]) + ' ' + emitExpr(parts[2]);
    }
    return nodeText(node);
  }

  if (t === 'not_operator') {
    return '!(' + emitExpr(node.child(1)) + ')';
  }

  if (t === 'unary_operator') {
    return nodeText(node.child(0)) + emitExpr(node.child(1));
  }

  if (t === 'boolean_operator') {
    var op = nodeText(node.child(1));
    if (op === 'and') op = '&&';
    if (op === 'or') op = '||';
    return emitExpr(node.child(0)) + ' ' + op + ' ' + emitExpr(node.child(2));
  }

  if (t === 'attribute') {
    var obj = emitExpr(node.childForFieldName('object') || node.child(0));
    var attr = nodeText(node.childForFieldName('attribute') || node.child(2));
    return obj + '.' + attr;
  }

  if (t === 'subscript') {
    var val = emitExpr(node.child(0));
    var sub = node.child(1);
    // Check for slice:
    if (sub) {
      for (var ci = 0; ci < sub.childCount; ci++) {
        if (sub.child(ci).type === 'slice') {
          var sl = sub.child(ci);
          var start = sl.child(0) ? emitExpr(sl.child(0)) : '0';
          var stop = sl.child(2) ? emitExpr(sl.child(2)) : '';
          var step = sl.childCount > 4 ? emitExpr(sl.child(4)) : '';
          if (stop && step) return val + '.slice(' + start + ', ' + stop + ', ' + step + ')';
          if (stop) return val + '.slice(' + start + ', ' + stop + ')';
          return val + '.slice(' + start + ')';
        }
      }
    }
    var idx = sub ? emitExpr(sub.child(1) || sub) : '0';
    return val + '[' + idx + ']';
  }
  if (false && t === 'subscript_OLD') {
    var val = emitExpr(node.child(0));
    var idx = emitExpr(node.child(1).child(1) || node.child(1));
    return val + '[' + idx + ']';
  }

  if (t === 'call') {
    var func = emitExpr(node.childForFieldName('function') || node.child(0));
    var argList = node.childForFieldName('arguments');
    var args = [];
    if (argList) {
      for (var ci = 0; ci < argList.childCount; ci++) {
        var ch = argList.child(ci);
        if (ch.type !== '(' && ch.type !== ')' && ch.type !== ',') {
          args.push(emitExpr(ch));
        }
      }
    }
    // Special function mappings:
    if (func === 'print') return 'print(' + args.join(', ') + ')';
    if (func === 'len') return args[0] + '.length';
    if (func === 'str') return 'S(' + args[0] + ')';
    if (func === 'int') return args[0] + '.to_int()';
    if (func === 'float') return 'R(' + args[0] + ')';
    if (func === 'isinstance') return args[0] + ' :: ' + args[1];
    if (func === 'range') {
      if (args.length === 1) return '(0..' + args[0] + ')';
      if (args.length === 2) return '(' + args[0] + '..' + args[1] + ')';
      return '(' + args[0] + '..' + args[1] + ')';
    }
    if (func === 'super') return 'super';
    if (func === 'super().__init__') return '// super init';
    if (func.startsWith('super().')) return func.replace('super().', 'super.') + '(' + args.join(', ') + ')';
    // .append → .push
    if (func.endsWith('.append')) return func.replace('.append', '.push') + '(' + args.join(', ') + ')';
    return func + '(' + args.join(', ') + ')';
  }

  if (t === 'list') {
    var elems = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== '[' && ch.type !== ']' && ch.type !== ',') {
        elems.push(emitExpr(ch));
      }
    }
    return '[' + elems.join(', ') + ']';
  }

  if (t === 'dictionary') {
    var pairs = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'pair') {
        pairs.push(emitExpr(ch.child(0)) + ': ' + emitExpr(ch.child(2)));
      }
    }
    return '{' + pairs.join(', ') + '}';
  }

  if (t === 'tuple') {
    // U has no tuples — emit as list
    var elems = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== '(' && ch.type !== ')' && ch.type !== ',') {
        elems.push(emitExpr(ch));
      }
    }
    return '[' + elems.join(', ') + ']';
  }

  if (t === 'conditional_expression') {
    // a if cond else b → cond ? a : b
    var val = emitExpr(node.child(0));
    var cond = emitExpr(node.child(2));
    var alt = emitExpr(node.child(4));
    return cond + ' ? ' + val + ' : ' + alt;
  }

  if (t === 'lambda') {
    var params = node.childForFieldName('parameters');
    var body = node.childForFieldName('body');
    var plist = [];
    if (params) {
      for (var ci = 0; ci < params.childCount; ci++) {
        var ch = params.child(ci);
        if (ch.type === 'identifier') plist.push(uName(nodeText(ch)));
      }
    }
    return plist.join(', ') + ' => ' + emitExpr(body);
  }

  if (t === 'list_comprehension') {
    // [f(x) for x in items] → items.map(x => f(x))
    // [x for x in items if cond] → items.filter(x => cond).map(x => x)
    var body = node.child(1); // the expression
    var clause = null;
    for (var ci = 0; ci < node.childCount; ci++) {
      if (node.child(ci).type === 'for_in_clause') clause = node.child(ci);
    }
    if (clause) {
      var loopVar = uName(nodeText(clause.child(1)));
      var iter = emitExpr(clause.child(3));
      var bodyExpr = emitExpr(body);
      // Check for if clause:
      var ifClause = null;
      for (var ci = 0; ci < node.childCount; ci++) {
        if (node.child(ci).type === 'if_clause') ifClause = node.child(ci);
      }
      if (ifClause) {
        var cond = emitExpr(ifClause.child(1));
        return iter + '.filter(' + loopVar + ' => ' + cond + ').map(' + loopVar + ' => ' + bodyExpr + ')';
      }
      if (bodyExpr === loopVar) return iter;
      return iter + '.map(' + loopVar + ' => ' + bodyExpr + ')';
    }
    return nodeText(node);
  }

  if (t === 'named_expression') {
    // walrus: (x := expr) → (x = expr)
    var name = uName(node.child(0).text);
    var val = emitExpr(node.child(2));
    return '(' + name + ' = ' + val + ')';
  }

  if (t === 'parenthesized_expression') {
    return '(' + emitExpr(node.child(1)) + ')';
  }

  if (t === 'await') {
    return 'a ' + emitExpr(node.child(1));
  }

  if (t === 'yield') {
    return 'w ' + emitExpr(node.child(1));
  }


  if (t === 'dictionary_comprehension') {
    // {k: v for k, v in items} → approximate as map
    var clause = null;
    for (var ci = 0; ci < node.childCount; ci++) {
      if (node.child(ci).type === 'for_in_clause') clause = node.child(ci);
    }
    if (clause) {
      var iter = emitExpr(clause.child(3));
      return iter + ' // dict comprehension';
    }
    return nodeText(node);
  }

  if (t === 'set_comprehension') {
    var clause = null;
    for (var ci = 0; ci < node.childCount; ci++) {
      if (node.child(ci).type === 'for_in_clause') clause = node.child(ci);
    }
    if (clause) {
      var iter = emitExpr(clause.child(3));
      return iter + ' // set comprehension';
    }
    return nodeText(node);
  }

  if (t === 'generator_expression') {
    // Same as list comp for U purposes:
    var body = node.child(1);
    var clause = null;
    for (var ci = 0; ci < node.childCount; ci++) {
      if (node.child(ci).type === 'for_in_clause') clause = node.child(ci);
    }
    if (clause) {
      var loopVar = uName(nodeText(clause.child(1)));
      var iter = emitExpr(clause.child(3));
      var bodyExpr = emitExpr(body);
      return iter + '.map(' + loopVar + ' => ' + bodyExpr + ')';
    }
    return nodeText(node);
  }

  // Fallback:
  return nodeText(node);
}

// ── Statement emission ────────────────────────────────────────
function emitStmt(node, indent) {
  if (!node) return '';
  var tab = indent || '';
  var t = node.type;

  if (t === 'expression_statement') {
    return tab + emitExpr(node.child(0));
  }

  if (t === 'return_statement') {
    var val = node.childCount > 1 ? emitExpr(node.child(1)) : '';
    return tab + 'r => ' + val;
  }

  if (t === 'pass_statement') return tab + '...';

  if (t === 'assignment') {
    var lhs_node = node.childForFieldName('left') || node.child(0);
    // Multiple assignment: a, b = expr → [a, b] = expr
    if (lhs_node && (lhs_node.type === 'pattern_list' || lhs_node.type === 'tuple_pattern')) {
      var names = [];
      for (var ci = 0; ci < lhs_node.childCount; ci++) {
        var ch = lhs_node.child(ci);
        if (ch.type === 'identifier') names.push(uName(ch.text));
      }
      var rhs = emitExpr(node.childForFieldName('right') || node.child(2));
      return tab + '[' + names.join(', ') + '] = ' + rhs;
    }
    // Star expression: a, *b = [1,2,3] → a = items[0]; b = items[1..]
    if (lhs_node && lhs_node.type === 'pattern_list') {
      var items = [];
      for (var ci = 0; ci < lhs_node.childCount; ci++) {
        var ch = lhs_node.child(ci);
        if (ch.type === 'list_splat_pattern') {
          items.push('...' + uName(ch.child(1).text));
        } else if (ch.type === 'identifier') {
          items.push(uName(ch.text));
        }
      }
      var rhs = emitExpr(node.childForFieldName('right') || node.child(2));
      return tab + '[' + items.join(', ') + '] = ' + rhs;
    }
    var lhs = emitExpr(node.childForFieldName('left') || node.child(0));
    var rhs = emitExpr(node.childForFieldName('right') || node.child(2));
    _mutated[lhs.split('.')[0]] = true;
    return tab + lhs + ' = ' + rhs;
  }

  if (t === 'augmented_assignment') {
    var lhs = emitExpr(node.child(0));
    var op = nodeText(node.child(1)).replace('=', '');
    var rhs = emitExpr(node.child(2));
    _mutated[lhs.split('.')[0]] = true;
    return tab + lhs + ' = ' + lhs + ' ' + op + ' ' + rhs;
  }

  if (t === 'if_statement') {
    var cond = emitExpr(node.childForFieldName('condition') || node.child(1));
    var body = emitBlock(node.childForFieldName('consequence'), tab);
    var result = tab + cond + ' & (\n' + body + '\n' + tab + ')';
    // Handle elif/else:
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'elif_clause') {
        var econd = emitExpr(ch.child(1));
        var ebody = emitBlock(ch.child(3) || ch.child(2), tab);
        result += '\n' + tab + econd + ' & (\n' + ebody + '\n' + tab + ')';
      }
      if (ch.type === 'else_clause') {
        var ebody = emitBlock(ch.child(1), tab);
        result += '\n' + ebody;
      }
    }
    return result;
  }

  if (t === 'for_statement' || t === 'async_for_statement') {
    var loopVar = uName(nodeText(node.child(1)));
    var iter = emitExpr(node.child(3));
    var body = emitBlock(node.child(5) || node.child(4), tab);
    return tab + iter + '.on(' + loopVar + ' => (\n' + body + '\n' + tab + '))';
  }

  if (t === 'while_statement') {
    var cond = emitExpr(node.child(1));
    var body = emitBlock(node.child(3) || node.child(2), tab);
    return tab + '// while ' + cond + '\n' + tab + cond + ' & (\n' + body + '\n' + tab + ')';
  }

  if (t === 'try_statement') {
    var tryBody = emitBlock(node.child(1), tab);
    var result = tryBody;
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'except_clause') {
        var errType = ch.childCount > 2 ? nodeText(ch.child(1)) : 'Tree';
        var errName = ch.childCount > 3 ? uName(nodeText(ch.child(3))) : 'err';
        var handler = emitBlock(ch.child(ch.childCount - 1), tab);
        result = tab + 'e.on((' + errName + ': ' + errType + ') => (\n' + handler + '\n' + tab + '))\n' + result;
      }
    }
    return result;
  }

  if (t === 'raise_statement') {
    return tab + 'x ' + (node.childCount > 1 ? emitExpr(node.child(1)) : '');
  }

  if (t === 'import_statement') {
    var mod = nodeText(node.child(1));
    return tab + 'o "' + mod + '"';
  }

  if (t === 'import_from_statement') {
    // from X import Y, Z → o "X"
    var mod = '';
    var names = [];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'dotted_name' || ch.type === 'relative_import') mod = ch.text;
      if (ch.type === 'import_from_specifier' || ch.type === 'dotted_name' && ci > 2) {
        names.push(ch.text);
      }
    }
    if (!mod && node.childCount > 1) mod = node.child(1).text;
    return tab + 'o "' + mod + '"' + (names.length ? ' // ' + names.join(', ') : '');
  }
  if (false && t === 'import_from_OLD') {
    var mod = nodeText(node.child(1));
    return tab + 'o "' + mod + '"';
  }

  if (t === 'decorated_definition') {
    var deco = node.child(0);
    var decoName = deco ? nodeText(deco).replace(/^@/, '') : '';
    var defn = node.child(1);
    if (defn && defn.type === 'function_definition') {
      var fname = nodeText(defn.childForFieldName('name'));
      if (decoName === 'property') {
        // @property def name(self): → name: Type (computed field)
        var retType = defn.childForFieldName('return_type');
        var rt = retType ? mapType(nodeText(retType)) : 'Tree';
        return tab + '// @property\n' + emitFunction(defn, tab, true);
      }
      if (decoName === 'staticmethod' || decoName === 'classmethod') {
        var funcCode = emitFunction(defn, tab, true);
        return funcCode.replace(tab + 'f ', tab + 'f+G ');
      }
      return tab + '// @' + decoName + '\n' + emitFunction(defn, tab, true);
    }
    return tab + '// @' + decoName + '\n' + emitStmt(node.child(1), tab);
  }
  if (false && t === 'decorated_definition_OLD') {
    var deco = nodeText(node.child(0));
    var defn = emitStmt(node.child(1), tab);
    return tab + '// ' + deco + '\n' + defn;
  }

  if (t === 'function_definition') {
    return emitFunction(node, tab, false);
  }

  if (t === 'class_definition') {
    return emitClass(node, tab);
  }

  if (t === 'with_statement') {
    // with X as Y: → Y = X; body; (approximate)
    var items = [];
    var body = null;
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'with_clause') {
        for (var si = 0; si < ch.childCount; si++) {
          var item = ch.child(si);
          if (item.type === 'with_item') {
            var val = emitExpr(item.child(0));
            var alias = item.childCount > 2 ? uName(item.child(2).text) : null;
            if (alias) items.push(tab + alias + ' = ' + val);
            else items.push(tab + val);
          }
        }
      }
      if (ch.type === 'block') body = ch;
    }
    var bodyCode = body ? emitBlock(body, tab) : '';
    return items.join('\n') + '\n' + bodyCode;
  }
  if (false && t === 'with_statement_OLD') {
    return tab + '// with ' + nodeText(node.child(1));
  }

  if (t === 'match_statement') {
    var subject = emitExpr(node.child(1));
    var lines = [tab + '// match ' + subject];
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type === 'case_clause') {
        var pattern = ch.child(1) ? nodeText(ch.child(1)) : '_';
        var body = emitBlock(ch.child(ch.childCount - 1), tab);
        lines.push(tab + subject + ' == ' + pattern + ' & (\n' + body + '\n' + tab + ')');
      }
    }
    return lines.join('\n');
  }

  if (t === 'async_with_statement') {
    // async with X as Y: → Y = a X; body
    return emitStmt({type: 'with_statement', childCount: node.childCount, child: function(i){return node.child(i);}, childForFieldName: function(n){return node.childForFieldName(n);}}, tab);
  }

  if (t === 'assert_statement') {
    return tab + '// assert ' + emitExpr(node.child(1));
  }

  if (t === 'delete_statement') {
    return tab + '// del ' + emitExpr(node.child(1));
  }

  if (t === 'global_statement') {
    return tab + '// global ' + nodeText(node.child(1));
  }

  if (t === 'break_statement') return tab + '// break';
  if (t === 'continue_statement') return tab + '// continue';

  if (t === 'comment') return tab + '// ' + nodeText(node).replace(/^#\s*/, '');

  // Fallback:
  return tab + '// ' + t + ': ' + nodeText(node).split('\n')[0].substring(0, 60);
}

function emitBlock(node, parentIndent) {
  if (!node) return '';
  var tab = parentIndent + '\t';
  var lines = [];
  if (node.type === 'block') {
    for (var ci = 0; ci < node.childCount; ci++) {
      var ch = node.child(ci);
      if (ch.type !== 'comment' || nodeText(ch).trim()) {
        var line = emitStmt(ch, tab);
        if (line) lines.push(line);
      }
    }
  } else {
    lines.push(emitStmt(node, tab));
  }
  return lines.join('\n');
}

// ── Function emission ─────────────────────────────────────────
function emitFunction(node, tab, isMethod) {
  var name = nodeText(node.childForFieldName('name'));
  var params = node.childForFieldName('parameters');
  var retType = node.childForFieldName('return_type');
  var body = node.childForFieldName('body');
  var isAsync = false;

  // Check for async:
  for (var ci = 0; ci < node.childCount; ci++) {
    if (nodeText(node.child(ci)) === 'async') isAsync = true;
  }

  // Build param list:
  var plist = [];
  if (params) {
    for (var ci = 0; ci < params.childCount; ci++) {
      var p = params.child(ci);
      if (p.type === 'identifier') {
        var pn = nodeText(p);
        if (pn === 'self' || pn === 'cls') continue;
        plist.push(uName(pn) + ': Tree');
      }
      if (p.type === 'typed_parameter') {
        var pn = nodeText(p.child(0));
        if (pn === 'self') continue;
        var pt = mapType(nodeText(p.child(2)));
        plist.push(uName(pn) + ': ' + pt);
      }
      if (p.type === 'default_parameter') {
        var pn = nodeText(p.child(0));
        if (pn === 'self') continue;
        var defVal = emitExpr(p.child(2));
        plist.push(uName(pn) + ': Tree +M = ' + defVal);
      }
      if (p.type === 'typed_default_parameter') {
        var pn = nodeText(p.child(0));
        if (pn === 'self') continue;
        var pt = mapType(nodeText(p.child(2)));
        var defVal = emitExpr(p.child(4));
        plist.push(uName(pn) + ': ' + pt + ' +M = ' + defVal);
      }
      if (p.type === 'list_splat_pattern') {
        var splatName = uName(p.child(1) ? p.child(1).text : 'args');
        plist.push(splatName + ': [Tree]');
      }
      if (p.type === 'dictionary_splat_pattern') {
        var splatName = uName(p.child(1) ? p.child(1).text : 'kwargs');
        plist.push(splatName + ': {S: Tree}');
      }
      if (false && p.type === 'list_splat_pattern_DISABLED') {
        plist.push('// ' + nodeText(p) + ' (varargs not supported)');
      }
    }
  }

  // Handle __init__ → constructor fields
  if (name === '__init__') {
    // Emit as constructor initializer block, not a separate function
    var bodyCode = emitBlock(body, tab);
    return bodyCode;
  }

  var asyncMod = isAsync ? '+A ' : '';
  var retStr = retType ? ' -> ' + mapType(nodeText(retType)) : '';
  var bodyCode = emitBlock(body, tab);

  return tab + 'f' + asyncMod + ' ' + name + '(' + plist.join(', ') + ')' + retStr + '\n' + bodyCode;
}

// ── Class emission ────────────────────────────────────────────
function emitClass(node, tab) {
  var name = nodeText(node.childForFieldName('name'));
  var superclass = node.childForFieldName('superclasses');
  var body = node.childForFieldName('body');

  var parent = '';
  if (superclass) {
    var bases = [];
    for (var ci = 0; ci < superclass.childCount; ci++) {
      var ch = superclass.child(ci);
      if (ch.type === 'identifier' && nodeText(ch) !== 'object') {
        bases.push(nodeText(ch));
      }
    }
    if (bases.length) parent = ' : ' + bases[0];
  }

  var lines = [tab + 'd ' + name + parent];

  // Scan __init__ for self.X = ... assignments → fields
  var fields = {};
  function scanInit(n) {
    if (!n) return;
    for (var ci = 0; ci < n.childCount; ci++) {
      var ch = n.child(ci);
      if (ch.type === 'expression_statement') {
        var expr = ch.child(0);
        if (expr && expr.type === 'assignment') {
          var lhs = expr.child(0);
          if (lhs && lhs.type === 'attribute') {
            var obj = nodeText(lhs.child(0));
            var attr = nodeText(lhs.child(2));
            if (obj === 'self') {
              var rhs = expr.child(2);
              var rhsType = 'Tree';
              if (rhs) {
                if (rhs.type === 'integer') rhsType = 'I';
                else if (rhs.type === 'float') rhsType = 'R';
                else if (rhs.type === 'string') rhsType = 'S';
                else if (rhs.type === 'true' || rhs.type === 'false') rhsType = 'B';
                else if (rhs.type === 'list') rhsType = '[Tree]';
                else if (rhs.type === 'dictionary') rhsType = '{S: Tree}';
              }
              fields[attr] = { type: rhsType, default: emitExpr(rhs) };
            }
          }
        }
      }
      scanInit(ch);
    }
  }

  if (body) {
    for (var ci = 0; ci < body.childCount; ci++) {
      var ch = body.child(ci);
      if (ch.type === 'function_definition') {
        var fname = nodeText(ch.childForFieldName('name'));
        if (fname === '__init__') scanInit(ch.childForFieldName('body'));
      }
      // __slots__: compact layout hint
      if (ch.type === 'expression_statement') {
        var expr = ch.child(0);
        if (expr && expr.type === 'assignment') {
          var lhs = expr.child(0);
          if (lhs && lhs.text === '__slots__') {
            // Extract slot names as fields if not already from __init__:
            var rhs = expr.child(2);
            if (rhs && (rhs.type === 'list' || rhs.type === 'tuple')) {
              for (var si = 0; si < rhs.childCount; si++) {
                var slot = rhs.child(si);
                if (slot.type === 'string') {
                  var sname = slot.text.replace(/['"]/g, '');
                  if (!fields[sname]) fields[sname] = {type: 'Tree', default: 'none'};
                }
              }
            }
          }
        }
      }
    }
  }

  // Emit fields:
  for (var fname in fields) {
    var f = fields[fname];
    lines.push(tab + '\t' + fname + ': ' + f.type + ' +M = ' + f.default);
  }
  if (Object.keys(fields).length) lines.push('');

  // Emit methods (except __init__):
  if (body) {
    for (var ci = 0; ci < body.childCount; ci++) {
      var ch = body.child(ci);
      if (ch.type === 'function_definition') {
        var fname = nodeText(ch.childForFieldName('name'));
        if (fname === '__init__') continue;
        // Map dunder methods:
        var DUNDER = {'__str__':'to_string','__repr__':'debug','__eq__':'equals',
          '__ne__':'not_equals','__lt__':'less_than','__gt__':'greater_than',
          '__le__':'less_equal','__ge__':'greater_equal','__len__':'length',
          '__contains__':'contains','__iter__':'iterator','__next__':'next',
          '__enter__':'enter','__exit__':'exit','__hash__':'hash',
          '__bool__':'to_bool','__add__':'add','__sub__':'sub',
          '__mul__':'mul','__truediv__':'div','__getitem__':'get',
          '__setitem__':'set','__delitem__':'delete'};
        if (fname.startsWith('__') && fname.endsWith('__')) {
          if (!DUNDER[fname]) continue;
          // Rename and emit:
          // Temporarily patch the name node:
        }
        lines.push(emitFunction(ch, tab + '\t', true));
      }
      if (ch.type === 'decorated_definition') {
        var deco = nodeText(ch.child(0));
        var defn = ch.child(1);
        if (defn && defn.type === 'function_definition') {
          var fname = nodeText(defn.childForFieldName('name'));
          if (fname === '__init__') continue;
          lines.push(tab + '\t// ' + deco);
          lines.push(emitFunction(defn, tab + '\t', true));
        }
      }
    }
  }

  return lines.join('\n');
}

// ── Main entry ────────────────────────────────────────────────
async function init() {
  if (_ready) return;
  await TreeSitter.init();
  parser = new TreeSitter();
  Python = await TreeSitter.Language.load(
    'https://cdn.jsdelivr.net/npm/tree-sitter-python@0.23.6/tree-sitter-python.wasm'
  );
  parser.setLanguage(Python);
  _ready = true;
}

function convert(code) {
  var msgs = [];
  if (!_ready) {
    msgs.push({line: 0, text: 'Tree-sitter not initialized — call PyToU.init() first', type: 'err'});
    return {code: '// tree-sitter not loaded', messages: msgs};
  }

  resetTracking();
  var tree = parser.parse(code);
  var root = tree.rootNode;
  var lines = [];

  for (var ci = 0; ci < root.childCount; ci++) {
    var ch = root.child(ci);
    var line = emitStmt(ch, '');
    if (line) lines.push(line);
  }

  // Build source map by matching output lines to Python source
  var sourceMap = [];
  var outLines = lines.join('\n\n').split('\n');
  var pyLines = code.split('\n');
  
  for (var oi = 0; oi < outLines.length; oi++) {
    var ol = outLines[oi].trim();
    var name = null, pyPattern = null;
    
    // Class: `d ClassName` ← `class ClassName`
    if (/^d\s+\w/.test(ol)) {
      name = ol.split(/[\s+(]/)[1];
      if (name) pyPattern = new RegExp('class\\s+' + name.replace(/\./g, '_') + '\\b');
    }
    // Function: `f name(` ← `def name(`
    else if (/^\t*f[+\w]*\s+\w+\(/.test(ol)) {
      var m = ol.match(/f[+\w]*\s+(\w+)\(/);
      if (m) { name = m[1]; pyPattern = new RegExp('def\\s+' + name + '\\s*\\('); }
    }
    
    if (name && pyPattern) {
      for (var pi = 0; pi < pyLines.length; pi++) {
        if (pyPattern.test(pyLines[pi])) {
          sourceMap.push({genLine: oi + 1, genCol: 0, srcLine: pi + 1, srcCol: 0, name: name});
          break;
        }
      }
    }
  }
  
  return {code: lines.join('\n\n'), messages: msgs, sourceMap: sourceMap};
}

exports.PyToU = {
  init: init,
  convert: convert,
  mapType: mapType,
  uName: uName,
};

})(typeof module !== 'undefined' ? module.exports : window);
