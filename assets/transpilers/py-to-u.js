/* py-to-u.js — Python-to-U transpiler (browser-side).
 *
 * Ported from py2u.py (10K lines Python). Handles:
 *   - Classes → d (data types), with __init__ → field declarations
 *   - Functions → f, with type annotations → U types
 *   - Decorators → modifiers (@staticmethod → +G, @property → computed)
 *   - Comprehensions → .map/.filter chains
 *   - with statements → scoped resource management
 *   - try/except → x.on() exception handlers
 *   - yield/yield from → generator protocol
 *   - f-strings → string interpolation
 *   - *args/**kwargs → variadic + options bag
 *   - Type annotations (PEP 484/526/604) → U type modifiers
 *   - Standard library mappings (200+ functions)
 *
 * Variable marshaling:
 *   Python objects are by-reference → U +R (heap-allocated)
 *   Python primitives (int/float/str/bool) are immutable → U default (stack)
 *   Python lists are mutable → U [T] +M
 *   Python dicts are mutable → U {S: T} +M
 *   Python None → U none
 *   self → t (this)
 *   cls → (elided, implicit in +G)
 */

;(function (exports) {
'use strict'

// ── Type mapping ────────────────────────────────────────────────────

var TYPE_MAP = {
  'str': 'S', 'int': 'I', 'float': 'R', 'bool': 'L', 'bytes': '[B]',
  'None': 'none', 'NoneType': 'none', 'Any': 'Tree', 'object': 'Tree',
  'list': '[]', 'dict': '{S: Tree}', 'tuple': '()', 'set': '[Tree]',
  'Optional': '+N', 'List': '[]', 'Dict': '{S: Tree}', 'Tuple': '()',
  'Set': '[Tree]', 'Union': 'Tree', 'Callable': 'F', 'Iterator': 'Tree',
  'Generator': 'Tree', 'Coroutine': 'Tree', 'Awaitable': 'Tree',
  'Sequence': '[]', 'Mapping': '{S: Tree}', 'MutableMapping': '{S: Tree} +M',
  'MutableSequence': '[] +M', 'Iterable': '[]', 'AsyncIterator': 'Tree',
  'TextIO': 'I', 'BinaryIO': 'I', 'IO': 'I', 'Path': 'S',
  'Pattern': 'S', 'Match': 'Tree',
}

// ── Function mapping (200+ Python stdlib → U stdlib) ────────────────

var FUNC_MAP = {
  // Built-ins
  'print': 'log', 'len': '.len', 'range': 'Range', 'enumerate': '.enumerate',
  'zip': 'zip', 'map': '.map', 'filter': '.filter', 'sorted': '.sort',
  'reversed': '.reverse', 'sum': '.sum', 'min': 'Math.min', 'max': 'Math.max',
  'abs': 'Math.abs', 'round': 'Math.round', 'pow': 'Math.pow',
  'int': 'I', 'float': 'R', 'str': 'S', 'bool': 'L', 'list': '[]',
  'dict': '{}', 'set': '[]', 'tuple': '()', 'type': 'typeof',
  'isinstance': '::', 'issubclass': '::', 'hasattr': '.has_field',
  'getattr': '.field', 'setattr': '.set_field', 'delattr': '.del_field',
  'repr': '.repr', 'hash': '.hash', 'id': '.identity', 'dir': '.fields',
  'callable': '.is_callable', 'iter': '.iter', 'next': '.next',
  'any': '.any', 'all': '.all', 'chr': 'from_char_code', 'ord': '.char_code',
  'hex': '.hex', 'oct': '.oct', 'bin': '.bin', 'format': '.format',
  'input': 'System.input', 'open': 'Files.open', 'exit': 'Process.exit',

  // json
  'json.dumps': 'JSON.encode', 'json.loads': 'JSON.decode',
  'json.dump': 'JSON.write_file', 'json.load': 'JSON.read_file',

  // os / os.path
  'os.path.join': 'Files.join', 'os.path.exists': 'Files.exists',
  'os.path.basename': 'Files.basename', 'os.path.dirname': 'Files.dirname',
  'os.path.isfile': 'Files.is_file', 'os.path.isdir': 'Files.is_dir',
  'os.path.splitext': 'Files.split_ext', 'os.path.abspath': 'Files.abs_path',
  'os.getcwd': 'Files.cwd', 'os.listdir': 'Files.list', 'os.makedirs': 'Files.mkdir_p',
  'os.remove': 'Files.remove', 'os.rename': 'Files.rename',
  'os.environ.get': 'Env.get', 'os.getenv': 'Env.get',

  // re
  're.match': 'Regex.match', 're.search': 'Regex.search', 're.sub': 'Regex.replace',
  're.findall': 'Regex.find_all', 're.finditer': 'Regex.find_iter',
  're.split': 'Regex.split', 're.compile': 'Regex.compile',

  // math
  'math.sqrt': 'Math.sqrt', 'math.sin': 'Math.sin', 'math.cos': 'Math.cos',
  'math.tan': 'Math.tan', 'math.log': 'Math.log', 'math.log2': 'Math.log2',
  'math.log10': 'Math.log10', 'math.exp': 'Math.exp', 'math.ceil': 'Math.ceil',
  'math.floor': 'Math.floor', 'math.pi': 'Math.PI', 'math.e': 'Math.E',
  'math.inf': 'Math.INF',

  // hashlib
  'hashlib.md5': 'Hash.md5', 'hashlib.sha1': 'Hash.sha1',
  'hashlib.sha256': 'Hash.sha256', 'hashlib.sha512': 'Hash.sha512',

  // base64
  'base64.b64encode': 'Base64.encode', 'base64.b64decode': 'Base64.decode',
  'base64.urlsafe_b64encode': 'Base64.encode_url', 'base64.urlsafe_b64decode': 'Base64.decode_url',

  // time / datetime
  'time.time': 'Time.now', 'time.sleep': 'Time.sleep', 'time.monotonic': 'Time.monotonic',
  'datetime.datetime.now': 'DateTime.now', 'datetime.datetime.utcnow': 'DateTime.utc_now',
  'datetime.datetime.fromtimestamp': 'DateTime.from_timestamp',
  'datetime.timedelta': 'Duration',

  // collections
  'collections.OrderedDict': '{}', 'collections.defaultdict': '{}',
  'collections.Counter': 'Counter', 'collections.deque': 'Deque',
  'collections.namedtuple': 'd',

  // urllib
  'urllib.parse.urlencode': 'URL.encode_params', 'urllib.parse.urlparse': 'URL.parse',
  'urllib.parse.quote': 'URL.encode', 'urllib.parse.unquote': 'URL.decode',

  // sys
  'sys.exit': 'Process.exit', 'sys.argv': 'Process.args',
  'sys.stdin': 'System.stdin', 'sys.stdout': 'System.stdout',
  'sys.stderr': 'System.stderr',

  // logging
  'logging.info': 'log', 'logging.debug': 'log.debug', 'logging.warning': 'log.warn',
  'logging.error': 'log.error', 'logging.critical': 'log.error',

  // string methods (called as method on str object)
  '.strip': '.trim', '.lstrip': '.trim_start', '.rstrip': '.trim_end',
  '.lower': '.lower', '.upper': '.upper', '.title': '.capitalize',
  '.startswith': '.starts_with', '.endswith': '.ends_with',
  '.replace': '.replace', '.split': '.split', '.join': '.join',
  '.find': '.index', '.rfind': '.last_index', '.count': '.count',
  '.isdigit': '.is_digit', '.isalpha': '.is_alpha', '.isalnum': '.is_alnum',
  '.encode': '.bytes', '.decode': '.__string__',
  '.format': '.format', '.center': '.center', '.ljust': '.pad_end',
  '.rjust': '.pad_start', '.zfill': '.pad_start_zero',

  // list methods
  '.append': '.append', '.extend': '.extend', '.insert': '.insert',
  '.remove': '.remove', '.pop': '.pop', '.index': '.index',
  '.sort': '.sort', '.reverse': '.reverse', '.copy': '.copy',
  '.clear': '.clear',

  // dict methods
  '.keys': '.keys', '.values': '.values', '.items': '.entries',
  '.get': '.get', '.setdefault': '.get_or_set',
  '.update': '.merge', '.pop': '.pop',

  // asyncio
  'asyncio.gather': 'Async.all', 'asyncio.sleep': 'Time.sleep',
  'asyncio.create_task': 'a', 'asyncio.run': '',
  'asyncio.Queue': 'Channel',
}

// ── String method map (for method calls on expressions) ─────────────

var METHOD_MAP = {}
Object.keys(FUNC_MAP).forEach(function (k) {
  if (k[0] === '.') METHOD_MAP[k.substring(1)] = FUNC_MAP[k]
})

// ── Code generation ─────────────────────────────────────────────────

function Emitter(options) {
  this.output = []
  this.indent = 0
  this.messages = []
  this.imports = new Set()
  this.classStack = []     // current class name stack
  this.funcLocals = {}     // current function's local variables
  this.mutables = new Set() // variables that are reassigned
  this.partialMode = !!(options && options.partial)  // emit u f for complex fns
  this.sourceLines = (options && options.sourceLines) || []  // original source
  this.ufCount = 0         // how many u f functions were emitted
}

Emitter.prototype.line = function (s) {
  this.output.push('\t'.repeat(this.indent) + s)
}
Emitter.prototype.warn = function (line, text) {
  this.messages.push({ line: line, text: text, type: 'warn' })
}
Emitter.prototype.info = function (line, text) {
  this.messages.push({ line: line, text: text, type: 'info' })
}

// ── Module ──────────────────────────────────────────────────────────

Emitter.prototype.emitModule = function (node) {
  // Pass 1: collect explicit Python imports
  for (var i = 0; i < node.body.length; i++) {
    if (node.body[i].type === 'Import' || node.body[i].type === 'ImportFrom') {
      this.emitImport(node.body[i])
    }
  }

  // Pass 2: emit body into a buffer
  var bodyLines = []
  var savedOutput = this.output
  this.output = bodyLines
  for (var i = 0; i < node.body.length; i++) {
    if (node.body[i].type !== 'Import' && node.body[i].type !== 'ImportFrom') {
      this.emitStmt(node.body[i])
    }
  }
  this.output = savedOutput

  // Pass 3: scan emitted code for stdlib types that need imports
  var bodyText = bodyLines.join('\n')
  if (bodyText.indexOf('Tree') >= 0) this.imports.add('Tree')
  if (bodyText.indexOf('JSON.') >= 0) this.imports.add('Formats/JSON')
  if (bodyText.indexOf('HTTP.') >= 0) this.imports.add('Network/HTTP')
  if (bodyText.indexOf('Rope') >= 0) this.imports.add('Rope')
  if (bodyText.indexOf('Files.') >= 0) this.imports.add('Files')
  if (bodyText.indexOf('Crypto.') >= 0 || bodyText.indexOf('Hash.') >= 0) this.imports.add('Crypto')
  if (bodyText.indexOf('Database.') >= 0 || bodyText.indexOf('Db') >= 0) this.imports.add('Database')
  if (bodyText.indexOf('Async.') >= 0) this.imports.add('Async')
  if (bodyText.indexOf('Collections.') >= 0) this.imports.add('Collections')

  // Emit imports
  if (this.imports.size > 0) {
    this.imports.forEach(function (imp) { this.line('o "' + imp + '"') }.bind(this))
    this.line('')
  }

  // Append body
  this.output = this.output.concat(bodyLines)

  return this.output.join('\n')
}

// ── Imports ─────────────────────────────────────────────────────────

Emitter.prototype.emitImport = function (node) {
  if (node.type === 'Import') {
    for (var i = 0; i < node.names.length; i++) {
      var mod = node.names[i].name
      this.addImport(mod)
    }
  } else if (node.type === 'ImportFrom') {
    this.addImport(node.module)
  }
}

Emitter.prototype.addImport = function (mod) {
  // Map Python modules to U stdlib paths
  var importMap = {
    'json': 'Formats/JSON', 'os': 'System', 'os.path': 'System',
    'sys': 'System', 're': 'Text/Regex', 'math': 'Math',
    'hashlib': 'Crypto/Hash', 'base64': 'Encoding/Base64',
    'time': 'Time', 'datetime': 'Time/DateTime',
    'collections': 'Collections', 'typing': '',
    'pathlib': 'System', 'urllib': 'Network/URL', 'urllib.parse': 'Network/URL',
    'asyncio': 'Async', 'logging': 'Log', 'socket': 'Network/Socket',
    'http': 'Network/HTTP', 'http.server': 'Network/HTTP',
    'functools': '', 'itertools': '', 'abc': '',
    'dataclasses': '', 'enum': '', 'copy': '',
  }
  var uPath = importMap[mod]
  if (uPath === undefined) {
    // Unknown module — emit as CompatPy import
    this.imports.add('Compat/Py/' + mod.replace(/\./g, '/'))
    this.info(0, 'Unknown module "' + mod + '" — mapped to Compat/Py/' + mod)
  } else if (uPath) {
    this.imports.add(uPath)
  }
}

// ── Statements ──────────────────────────────────────────────────────

Emitter.prototype.emitStmt = function (node) {
  if (!node) return
  switch (node.type) {
    case 'FunctionDef': return this.emitFunction(node)
    case 'ClassDef': return this.emitClass(node)
    case 'Assign': return this.emitAssign(node)
    case 'AugAssign': return this.emitAugAssign(node)
    case 'AnnAssign': return this.emitAnnAssign(node)
    case 'Return': return this.emitReturn(node)
    case 'If': return this.emitIf(node)
    case 'For': return this.emitFor(node)
    case 'While': return this.emitWhile(node)
    case 'With': return this.emitWith(node)
    case 'Try': return this.emitTry(node)
    case 'Raise': return this.emitRaise(node)
    case 'Expr': return this.emitExprStmt(node)
    case 'Pass': return  // U doesn't need pass
    case 'Break': return this.line('break')
    case 'Continue': return this.line('continue')
    case 'Delete': return this.line(this.emitExpr(node.targets[0]) + ' = none')
    case 'Global': return  // U doesn't have global declarations
    case 'Nonlocal': return  // handled by closure capture
    case 'Assert':
      this.line(this.emitExpr(node.test) + ' == false ? x => Error("assertion failed")')
      return
    default:
      this.warn(node.line, 'Unhandled statement: ' + node.type)
  }
}

Emitter.prototype.emitFunction = function (node) {
  var prefix = node.is_async ? 'a ' : ''
  var decorMods = this.decoratorMods(node.decorators || [])
  var isStatic = decorMods.indexOf('+G') >= 0
  var isProperty = decorMods.indexOf('property') >= 0

  // Build parameter list
  var params = []
  var args = node.args
  for (var i = 0; i < args.args.length; i++) {
    var arg = args.args[i]
    if (arg.name === 'self' || arg.name === 'cls') continue
    var pType = this.mapType(arg.annotation)
    var defaultIdx = i - (args.args.length - args.defaults.length)
    var pDefault = ''
    if (defaultIdx >= 0 && args.defaults[defaultIdx]) {
      pDefault = ' = ' + this.emitExpr(args.defaults[defaultIdx])
    }
    var inferredType = pType || this.inferParamType(arg.name, node.body) || 'Tree'
    params.push(arg.name + ': ' + inferredType + pDefault)
  }

  // *args
  if (args.vararg) params.push('args: [Tree]')
  // **kwargs
  if (args.kwarg) params.push('options: {S: Tree}')

  // Return type
  var retType = this.mapType(node.returns) || this.inferReturnType(node.body) || 'Tree'

  // Property → computed field
  if (isProperty) {
    this.line('c ' + node.name + ' -> ' + retType)
    this.indent++
    this.emitBody(node.body)
    this.indent--
    this.line('')
    return
  }

  var mods = decorMods.filter(function (m) { return m !== 'property' }).join('')

  // Check if function is too complex for mechanical transpilation → emit u f
  var complexity = this.assessComplexity(node)
  if (this.partialMode && complexity.tooComplex) {
    // Emit as AI-managed function with original source as @intent
    this.emitUFunction(node, prefix, mods, params, retType, complexity)
    return
  }

  this.line(prefix + 'f' + mods + ' ' + node.name + '(' + params.join(', ') + ') -> ' + retType)
  this.indent++
  this.emitBody(node.body)
  this.indent--
  this.line('')
}

/* Assess whether a function is too complex for mechanical transpilation */
Emitter.prototype.assessComplexity = function (node) {
  var reasons = []
  var body = node.body || []

  // Check for dynamic patterns that can't be mechanically transpiled
  var src = JSON.stringify(body)

  // eval / exec
  if (src.indexOf('"eval"') >= 0 || src.indexOf('"exec"') >= 0) {
    reasons.push('uses eval/exec')
  }
  // __getattr__ / __setattr__ / metaclass
  if (node.name === '__getattr__' || node.name === '__setattr__' ||
      node.name === '__new__' || node.name === '__init_subclass__') {
    reasons.push('metaclass/dunder magic')
  }
  // Deeply nested (>4 levels of indentation in original source)
  var maxDepth = this._measureDepth(body, 0)
  if (maxDepth > 5) {
    reasons.push('nesting depth ' + maxDepth)
  }
  // Generator / yield
  if (src.indexOf('"Yield"') >= 0 || src.indexOf('"YieldFrom"') >= 0) {
    reasons.push('generator/yield')
  }
  // Complex decorators (not simple @staticmethod etc)
  if (node.decorators && node.decorators.length > 0) {
    for (var ii = 0; ii < node.decorators.length; ii++) {
      var dec = node.decorators[ii]
      if (dec.type === 'Call') reasons.push('parameterized decorator')
    }
  }
  // Very long function (>40 statements)
  if (body.length > 40) {
    reasons.push(body.length + ' statements')
  }
  // **kwargs (Python-specific, no direct U equivalent)
  var args = node.args || { args: [], vararg: null, kwarg: null }
  if (args.kwarg) {
    reasons.push('**kwargs')
  }
  // isinstance / type checks (dynamic dispatch)
  if (src.indexOf('"isinstance"') >= 0 || src.indexOf('"type"') >= 0) {
    reasons.push('runtime type checking')
  }
  // lambda inside complex expressions
  var lambdaCount = (src.match(/"Lambda"/g) || []).length
  if (lambdaCount >= 2) {
    reasons.push(lambdaCount + ' lambdas')
  }
  // set() / frozenset (no direct U equivalent)
  if (src.indexOf('"frozenset"') >= 0) {
    reasons.push('frozenset')
  }
  // Complex comprehension with multiple generators
  if (src.indexOf('"ListComp"') >= 0 || src.indexOf('"DictComp"') >= 0) {
    var compCount = (src.match(/"ListComp"|"DictComp"|"SetComp"/g) || []).length
    if (compCount >= 2) reasons.push(compCount + ' comprehensions')
  }
  // Long function with default args (tricky default semantics)
  if (args.defaults && args.defaults.length > 0 && body.length > 20) {
    reasons.push('mutable defaults + complex body')
  }

  return {
    tooComplex: reasons.length > 0,
    reasons: reasons,
    depth: maxDepth,
    stmtCount: body.length,
  }
}

Emitter.prototype._measureDepth = function (nodes, depth) {
  if (!nodes || !nodes.length) return depth
  var max = depth
  for (var ii = 0; ii < nodes.length; ii++) {
    var node = nodes[ii]
    if (!node) continue
    if (node.body) max = Math.max(max, this._measureDepth(node.body, depth + 1))
    if (node.orelse) max = Math.max(max, this._measureDepth(node.orelse, depth + 1))
    if (node.handlers) {
      for (var jj = 0; jj < node.handlers.length; jj++) {
        max = Math.max(max, this._measureDepth(node.handlers[jj].body, depth + 1))
      }
    }
    if (node.finalbody) max = Math.max(max, this._measureDepth(node.finalbody, depth + 1))
  }
  return max
}

/* Emit a function as AI-managed (u f) with doc comments from original source */
Emitter.prototype.emitUFunction = function (node, prefix, mods, params, retType, complexity) {
  this.ufCount++

  // Extract original source lines for @intent
  var startLine = node.line || 0
  var endLine = node.end_line || (startLine + (node.body ? node.body.length : 0) + 2)
  var originalLines = []
  if (this.sourceLines.length > 0 && startLine > 0) {
    for (var ii = startLine - 1; ii < Math.min(endLine, this.sourceLines.length); ii++) {
      originalLines.push(this.sourceLines[ii])
    }
  }

  // Extract Python docstring if present
  var docstring = ''
  if (node.body && node.body.length > 0 && node.body[0].type === 'Expr' &&
      node.body[0].value && node.body[0].value.type === 'Constant' &&
      node.body[0].value.kind === 'string') {
    docstring = node.body[0].value.value
    // Strip triple quotes
    docstring = docstring.replace(/^["']{3}|["']{3}$/g, '').trim()
  }

  // Emit doc comments
  if (docstring) {
    // Split docstring into @intent and @constraint
    var docLines = docstring.split('\n')
    this.line('/// @intent  ' + docLines[0].trim())
    for (var ii = 1; ii < docLines.length; ii++) {
      var dl = docLines[ii].trim()
      if (dl) {
        if (dl.toLowerCase().indexOf('return') === 0 || dl.toLowerCase().indexOf('raise') === 0 ||
            dl.toLowerCase().indexOf('must') === 0 || dl.toLowerCase().indexOf('should') === 0) {
          this.line('/// @constraint  ' + dl)
        } else if (dl.toLowerCase().indexOf('example') === 0 || dl.indexOf('>>>') === 0) {
          this.line('/// @example  ' + dl)
        } else {
          this.line('///   ' + dl)
        }
      }
    }
  }

  // Emit original source as @intent block
  if (originalLines.length > 0) {
    this.line('/// @intent  Original Python source:')
    for (var ii = 0; ii < originalLines.length; ii++) {
      this.line('///   ' + originalLines[ii].replace(/\n$/, ''))
    }
  }

  // Emit complexity reason
  this.line('/// @generated  complexity: ' + complexity.reasons.join(', '))

  // Emit the u f declaration
  this.line(prefix + 'u f' + mods + ' ' + node.name + '(' + params.join(', ') + ') -> ' + retType)
  this.indent++
  this.line('...')
  this.indent--
  this.line('')
}

Emitter.prototype.emitClass = function (node) {
  var bases = ''
  if (node.bases && node.bases.length > 0) {
    bases = ' : ' + node.bases.map(function (b) { return this.emitExpr(b) }.bind(this)).join(', ')
  }

  var decorMods = this.decoratorMods(node.decorators || [])
  this.line('d ' + node.name + bases)

  this.classStack.push(node.name)
  this.indent++

  // First pass: collect field declarations from __init__
  var initNode = null
  for (var i = 0; i < node.body.length; i++) {
    if (node.body[i].type === 'FunctionDef' && node.body[i].name === '__init__') {
      initNode = node.body[i]
      break
    }
  }

  if (initNode) {
    this.emitInitFields(initNode)
  }

  // Second pass: emit methods (skip __init__)
  for (var i = 0; i < node.body.length; i++) {
    var item = node.body[i]
    if (item.type === 'FunctionDef' && item.name === '__init__') continue
    if (item.type === 'FunctionDef') {
      // Rename dunder methods
      var name = item.name
      if (name === '__str__') name = 'to_s'
      else if (name === '__repr__') name = 'repr'
      else if (name === '__len__') name = 'len'
      else if (name === '__eq__') name = 'equals'
      else if (name === '__hash__') name = 'hash'
      else if (name === '__contains__') name = 'has'
      else if (name === '__getitem__') name = 'get'
      else if (name === '__setitem__') name = 'set'
      else if (name === '__iter__') name = 'iter'
      else if (name === '__next__') name = 'next'
      else if (name === '__enter__') name = 'enter'
      else if (name === '__exit__') name = 'exit'
      else if (name.startsWith('__') && name.endsWith('__')) {
        this.info(item.line, 'Dunder method ' + name + ' — may need manual mapping')
      }
      var clone = Object.assign({}, item, { name: name })
      this.emitFunction(clone)
    } else if (item.type === 'Assign' || item.type === 'AnnAssign') {
      // Class-level field declaration
      this.emitClassField(item)
    } else if (item.type === 'Expr' && item.value && item.value.type === 'Constant' && item.value.kind === 'string') {
      // Docstring — emit as comment
      this.line('// ' + String(item.value.value).replace(/^['"]|['"]$/g, '').split('\n')[0])
    } else {
      this.emitStmt(item)
    }
  }

  this.indent--
  this.classStack.pop()
  this.line('')
}

Emitter.prototype.emitInitFields = function (initNode) {
  // Extract self.x = ... assignments from __init__ body
  for (var i = 0; i < initNode.body.length; i++) {
    var stmt = initNode.body[i]
    if (stmt.type === 'Assign' && stmt.targets[0] && stmt.targets[0].type === 'Attribute' &&
        stmt.targets[0].value && stmt.targets[0].value.type === 'Name' && stmt.targets[0].value.id === 'self') {
      var fieldName = stmt.targets[0].attr
      var value = this.emitExpr(stmt.value)
      var isMutable = this.isReassigned(fieldName, initNode.body, i)
      var mod = isMutable ? ' +M' : ''
      // Check if the value references a parameter (by-reference → +R)
      var needsHeap = this.isHeapType(stmt.value)
      if (needsHeap) mod += ' +R'
      this.line(fieldName + ': Tree' + mod + ' = ' + value)
    } else if (stmt.type === 'AnnAssign' && stmt.target && stmt.target.type === 'Attribute' &&
               stmt.target.value && stmt.target.value.type === 'Name' && stmt.target.value.id === 'self') {
      var fieldName = stmt.target.attr
      var uType = this.mapType(stmt.annotation) || 'Tree'
      var value = stmt.value ? this.emitExpr(stmt.value) : this.defaultForType(uType)
      this.line(fieldName + ': ' + uType + ' +M = ' + value)
    }
  }
}

Emitter.prototype.emitClassField = function (item) {
  if (item.type === 'AnnAssign') {
    var name = this.emitExpr(item.target)
    var uType = this.mapType(item.annotation) || 'Tree'
    var val = item.value ? ' = ' + this.emitExpr(item.value) : ' = ' + this.defaultForType(uType)
    this.line(name + ': ' + uType + ' +G' + val)
  } else if (item.type === 'Assign') {
    var target = this.emitExpr(item.targets[0])
    var val = this.emitExpr(item.value)
    this.line(target + ': Tree +G = ' + val)
  }
}

Emitter.prototype.emitAssign = function (node) {
  var target = this.emitExpr(node.targets[0])
  var value = this.emitExpr(node.value)

  // Tuple unpacking: a, b = expr
  if (node.targets[0].type === 'Tuple') {
    var elts = node.targets[0].elts
    var tmpVar = '_tmp_' + (node.line || 0)
    this.line(tmpVar + ' = ' + value)
    for (var i = 0; i < elts.length; i++) {
      this.line(this.emitExpr(elts[i]) + ' = ' + tmpVar + '[' + (i + 1) + ']')
    }
    return
  }

  // self.x = ... → t.x = ...
  target = target.replace(/^self\./, 't.')

  this.line(target + ' = ' + value)
}

Emitter.prototype.emitAugAssign = function (node) {
  var target = this.emitExpr(node.target).replace(/^self\./, 't.')
  var value = this.emitExpr(node.value)
  var op = node.op.replace('=', '')
  if (op === '//') op = '/'  // integer division
  this.line(target + ' = ' + target + ' ' + op + ' ' + value)
}

Emitter.prototype.emitAnnAssign = function (node) {
  var target = this.emitExpr(node.target)
  var uType = this.mapType(node.annotation) || 'Tree'
  if (node.value) {
    this.line(target + ': ' + uType + ' +M = ' + this.emitExpr(node.value))
  } else {
    this.line(target + ': ' + uType + ' +M = ' + this.defaultForType(uType))
  }
}

Emitter.prototype.emitReturn = function (node) {
  if (node.value) {
    this.line('r => ' + this.emitExpr(node.value))
  } else {
    this.line('r => none')
  }
}

Emitter.prototype.emitIf = function (node) {
  this.line(this.emitExpr(node.test) + ' ? (')
  this.indent++
  this.emitBody(node.body)
  this.indent--
  if (node.orelse && node.orelse.length > 0) {
    if (node.orelse.length === 1 && node.orelse[0].type === 'If') {
      this.line(') ! ' + this.emitExpr(node.orelse[0].test) + ' ? (')
      this.indent++
      this.emitBody(node.orelse[0].body)
      this.indent--
      if (node.orelse[0].orelse && node.orelse[0].orelse.length > 0) {
        this.line(') ! (')
        this.indent++
        this.emitBody(node.orelse[0].orelse)
        this.indent--
      }
    } else {
      this.line(') ! (')
      this.indent++
      this.emitBody(node.orelse)
      this.indent--
    }
  }
  this.line(')')
}

Emitter.prototype.emitFor = function (node) {
  var prefix = node.is_async ? 'a ' : ''
  var target = this.emitExpr(node.target)
  var iter = this.emitExpr(node.iter)

  // Tuple unpacking in for: for k, v in d.items()
  if (node.target.type === 'Tuple' && node.target.elts.length === 2) {
    var k = this.emitExpr(node.target.elts[0])
    var v = this.emitExpr(node.target.elts[1])
    this.line(prefix + iter + '.on((' + k + ', ' + v + ') => (')
  } else {
    this.line(prefix + iter + '.on(' + target + ' => (')
  }
  this.indent++
  this.emitBody(node.body)
  this.line('none')
  this.indent--
  this.line('))')
}

Emitter.prototype.emitWhile = function (node) {
  this.line(this.emitExpr(node.test) + ' ? (')
  this.indent++
  this.emitBody(node.body)
  this.line('none')
  this.indent--
  this.line(')')
}

Emitter.prototype.emitWith = function (node) {
  for (var i = 0; i < node.items.length; i++) {
    var item = node.items[i]
    var ctx = this.emitExpr(item.context_expr)
    if (item.optional_vars) {
      this.line(this.emitExpr(item.optional_vars) + ' = ' + ctx + '.enter()')
    } else {
      this.line(ctx + '.enter()')
    }
  }
  this.emitBody(node.body)
  for (var i = node.items.length - 1; i >= 0; i--) {
    var ctx = this.emitExpr(node.items[i].context_expr)
    this.line(ctx + '.exit()')
  }
}

Emitter.prototype.emitTry = function (node) {
  // Emit body, then exception handlers as x.on()
  this.emitBody(node.body)

  for (var i = 0; i < node.handlers.length; i++) {
    var handler = node.handlers[i]
    var excType = handler.type ? this.emitExpr(handler.type) : 'Error'
    var excName = handler.name || 'err'
    this.line('x.on(' + excType + ', ' + excName + ' => (')
    this.indent++
    this.emitBody(handler.body)
    this.line('none')
    this.indent--
    this.line('))')
  }

  if (node.finalbody && node.finalbody.length > 0) {
    this.line('// finally')
    this.emitBody(node.finalbody)
  }
}

Emitter.prototype.emitRaise = function (node) {
  if (node.exc) {
    this.line('x => ' + this.emitExpr(node.exc))
  } else {
    this.line('x => err')  // re-raise
  }
}

Emitter.prototype.emitExprStmt = function (node) {
  if (node.value.type === 'Constant' && node.value.kind === 'string') {
    // Docstring → comment
    var text = String(node.value.value).replace(/^['"]|['"]$/g, '').split('\n')[0]
    this.line('/// ' + text)
    return
  }
  this.line(this.emitExpr(node.value))
}

Emitter.prototype.emitBody = function (body) {
  for (var i = 0; i < body.length; i++) {
    this.emitStmt(body[i])
  }
}

// ── Expressions ─────────────────────────────────────────────────────

Emitter.prototype.emitExpr = function (node) {
  if (!node) return 'none'
  switch (node.type) {
    case 'Constant':
      if (node.kind === 'none') return 'none'
      if (node.kind === 'bool') return node.value ? 'true' : 'false'
      if (node.kind === 'string') return this.emitString(node.value)
      if (node.kind === 'ellipsis') return '...'
      return String(node.value)

    case 'Name':
      if (node.id === 'self') return 't'
      if (node.id === 'cls') return ''
      if (node.id === 'True') return 'true'
      if (node.id === 'False') return 'false'
      if (node.id === 'None') return 'none'
      return node.id

    case 'Attribute':
      var obj = this.emitExpr(node.value)
      if (obj === 't' || obj === 'self') return 't.' + node.attr
      // Map module.func to U equivalent
      var fullName = obj + '.' + node.attr
      if (FUNC_MAP[fullName]) return FUNC_MAP[fullName]
      return obj + '.' + node.attr

    case 'Call': return this.emitCall(node)
    case 'BinOp': return this.emitBinOp(node)
    case 'UnaryOp': return this.emitUnaryOp(node)
    case 'BoolOp': return this.emitBoolOp(node)
    case 'Compare': return this.emitCompare(node)
    case 'Subscript': return this.emitSubscript(node)

    case 'List':
      return '[' + node.elts.map(function (e) { return this.emitExpr(e) }.bind(this)).join(', ') + ']'
    case 'Tuple':
      return '(' + node.elts.map(function (e) { return this.emitExpr(e) }.bind(this)).join(', ') + ')'
    case 'Dict':
      var pairs = []
      for (var i = 0; i < node.keys.length; i++) {
        if (node.keys[i]) {
          pairs.push(this.emitExpr(node.keys[i]) + ': ' + this.emitExpr(node.values[i]))
        } else {
          pairs.push('...' + this.emitExpr(node.values[i]))
        }
      }
      return '{' + pairs.join(', ') + '}'
    case 'Set':
      return '[' + node.elts.map(function (e) { return this.emitExpr(e) }.bind(this)).join(', ') + '].unique'

    case 'Lambda':
      var params = node.args.args.map(function (a) { return a.name }).join(', ')
      return '(' + params + ') => ' + this.emitExpr(node.body)

    case 'IfExp':
      return this.emitExpr(node.test) + ' ? ' + this.emitExpr(node.body) + ' ! ' + this.emitExpr(node.orelse)

    case 'ListComp': return this.emitComprehension(node)
    case 'DictComp': return this.emitDictComprehension(node)
    case 'SetComp': return this.emitComprehension(node) + '.unique'
    case 'GeneratorExp': return this.emitComprehension(node)

    case 'Starred': return '...' + this.emitExpr(node.value)
    case 'Await': return 'a ' + this.emitExpr(node.value)
    case 'Yield': return node.value ? 'yield ' + this.emitExpr(node.value) : 'yield none'
    case 'YieldFrom': return 'yield ' + this.emitExpr(node.value)

    case 'FormattedValue': return this.emitExpr(node.value)
    case 'JoinedStr': return node.values.map(function (v) { return this.emitExpr(v) }.bind(this)).join(' + ')

    default:
      return '/* ' + node.type + ' */'
  }
}

Emitter.prototype.emitString = function (raw) {
  // Handle f-strings: f"hello {name}" → "hello " + name
  if (raw[0] === 'f' || raw[0] === 'F') {
    var inner = raw.substring(2, raw.length - 1)
    var parts = []
    var last = 0
    for (var i = 0; i < inner.length; i++) {
      if (inner[i] === '{' && inner[i + 1] !== '{') {
        if (i > last) parts.push('"' + inner.substring(last, i) + '"')
        var end = inner.indexOf('}', i)
        if (end >= 0) {
          var expr = inner.substring(i + 1, end)
          // Handle format specs: {x:.2f} → x.format(".2f")
          var colonIdx = expr.indexOf(':')
          if (colonIdx >= 0 && expr.indexOf("'") < 0 && expr.indexOf('"') < 0) {
            var varName = expr.substring(0, colonIdx)
            var spec = expr.substring(colonIdx + 1)
            parts.push(varName + '.format("' + spec + '")')
          } else {
            parts.push('S(' + expr + ')')
          }
          i = end
          last = end + 1
        }
      }
    }
    if (last < inner.length) parts.push('"' + inner.substring(last) + '"')
    return parts.join(' + ') || '""'
  }

  // Handle raw strings
  if (raw[0] === 'r' || raw[0] === 'R') return this.singleToDouble(raw.substring(1))
  // Handle byte strings — convert to bytes literal
  if (raw[0] === 'b' || raw[0] === 'B') return this.singleToDouble(raw.substring(1)) + '.bytes'

  return this.singleToDouble(raw)
}

/* Convert Python single-quoted strings to U double-quoted strings */
Emitter.prototype.singleToDouble = function (str) {
  if (str.substring(0, 3) === "'''") {
    // Triple single → triple double
    var inner = str.substring(3, str.length - 3)
    inner = inner.replace(/"/g, '\\"').replace(/\\'/g, "'")
    return '"""' + inner + '"""'
  }
  if (str[0] === "'") {
    var inner = str.substring(1, str.length - 1)
    inner = inner.replace(/"/g, '\\"').replace(/\\'/g, "'")
    return '"' + inner + '"'
  }
  return str
}

Emitter.prototype.emitCall = function (node) {
  var func = this.emitExpr(node.func)
  var args = node.args.map(function (a) { return this.emitExpr(a) }.bind(this))

  // Handle keyword arguments
  var kwargs = []
  for (var i = 0; i < node.keywords.length; i++) {
    var kw = node.keywords[i]
    if (kw.arg) {
      kwargs.push(kw.arg + ': ' + this.emitExpr(kw.value))
    } else {
      args.push('...' + this.emitExpr(kw.value))
    }
  }

  // Map known functions
  var mapped = FUNC_MAP[func]
  if (mapped) {
    if (mapped === '::') {
      // isinstance(x, T) → x :: T
      return args[0] + ' :: ' + args[1]
    }
    if (mapped === '.len') return args[0] + '.len'
    if (mapped === '.enumerate') return args[0] + '.enumerate()'
    func = mapped
  }

  // Map method calls: obj.method() → obj.u_method()
  if (node.func.type === 'Attribute') {
    var methodName = node.func.attr
    if (METHOD_MAP[methodName]) {
      var obj = this.emitExpr(node.func.value)
      return obj + METHOD_MAP[methodName] + '(' + args.join(', ') + ')'
    }
  }

  // super().__init__() → (elided — fields are in d declaration)
  if (func === 'super().__init__' || func === 'super().init') return '// super init'

  // Type constructors
  if (func === 'dict' && kwargs.length > 0) return '{' + kwargs.join(', ') + '}'
  if (func === 'list' && args.length === 0) return '[]'
  if (func === 'dict' && args.length === 0) return '{}'
  if (func === 'set' && args.length === 0) return '[]'

  // Build final call
  var allArgs = args.concat(kwargs.length > 0 ? ['{ ' + kwargs.join(', ') + ' }'] : [])
  return func + '(' + allArgs.join(', ') + ')'
}

Emitter.prototype.emitBinOp = function (node) {
  var left = this.emitExpr(node.left)
  var right = this.emitExpr(node.right)
  var op = node.op
  if (op === '//') op = '/'  // integer division → U integer div
  if (op === '**') return 'Math.pow(' + left + ', ' + right + ')'
  if (op === '@') return left + '.matmul(' + right + ')'  // matrix multiply
  return left + ' ' + op + ' ' + right
}

Emitter.prototype.emitUnaryOp = function (node) {
  var operand = this.emitExpr(node.operand)
  if (node.op === 'not') return '!' + operand
  return node.op + operand
}

Emitter.prototype.emitBoolOp = function (node) {
  var op = node.op === 'and' ? ' && ' : ' || '
  return node.values.map(function (v) { return this.emitExpr(v) }.bind(this)).join(op)
}

Emitter.prototype.emitCompare = function (node) {
  var parts = [this.emitExpr(node.left)]
  for (var i = 0; i < node.ops.length; i++) {
    var op = node.ops[i]
    var comp = this.emitExpr(node.comparators[i])
    if (op === 'in') { parts = [comp + '.has(' + parts[0] + ')']; continue }
    if (op === 'not in') { parts = ['!' + comp + '.has(' + parts[0] + ')']; continue }
    if (op === 'is') op = '=='
    if (op === 'is not') op = '!='
    parts.push(op + ' ' + comp)
  }
  return parts.join(' ')
}

Emitter.prototype.emitSubscript = function (node) {
  var obj = this.emitExpr(node.value)
  if (node.slice.type === 'Slice') {
    var lower = node.slice.lower ? this.emitExpr(node.slice.lower) : '1'
    var upper = node.slice.upper ? this.emitExpr(node.slice.upper) : obj + '.len'
    return obj + '.slice(' + lower + ', ' + upper + ')'
  }
  return obj + '[' + this.emitExpr(node.slice) + ' + 1]'  // 0-based → 1-based
}

Emitter.prototype.emitComprehension = function (node) {
  var elt = this.emitExpr(node.elt)
  var result = ''
  for (var i = node.generators.length - 1; i >= 0; i--) {
    var gen = node.generators[i]
    var target = this.emitExpr(gen.target)
    var iter = this.emitExpr(gen.iter)
    if (i === 0) result = iter
    // Filters
    for (var fi = 0; fi < gen.ifs.length; fi++) {
      result += '.filter(' + target + ' => ' + this.emitExpr(gen.ifs[fi]) + ')'
    }
  }
  var target0 = this.emitExpr(node.generators[0].target)
  result += '.map(' + target0 + ' => ' + elt + ')'
  return result
}

Emitter.prototype.emitDictComprehension = function (node) {
  var key = this.emitExpr(node.key)
  var value = this.emitExpr(node.value)
  var gen = node.generators[0]
  var target = this.emitExpr(gen.target)
  var iter = this.emitExpr(gen.iter)
  var result = iter
  for (var fi = 0; fi < gen.ifs.length; fi++) {
    result += '.filter(' + target + ' => ' + this.emitExpr(gen.ifs[fi]) + ')'
  }
  return result + '.to_map(' + target + ' => (' + key + ', ' + value + '))'
}

// ── Helpers ─────────────────────────────────────────────────────────

Emitter.prototype.mapType = function (ann) {
  if (!ann) return null
  if (ann.type === 'Name') return TYPE_MAP[ann.id] || ann.id
  if (ann.type === 'Constant' && ann.kind === 'none') return 'none'
  if (ann.type === 'Attribute') {
    var full = this.emitExpr(ann)
    return TYPE_MAP[full] || full
  }
  if (ann.type === 'Subscript') {
    var base = this.emitExpr(ann.value)
    var arg = ann.slice
    if (base === 'Optional') return (this.mapType(arg) || 'Tree') + ' +N'
    if (base === 'List') return '[' + (this.mapType(arg) || 'Tree') + ']'
    if (base === 'Dict') return '{S: ' + (this.mapType(arg) || 'Tree') + '}'
    if (base === 'Tuple') return '(' + (this.mapType(arg) || 'Tree') + ')'
    if (base === 'Set') return '[' + (this.mapType(arg) || 'Tree') + ']'
    return base
  }
  if (ann.type === 'BinOp' && ann.op === '|') {
    // PEP 604: X | Y | None → Tree +N
    var types = [this.mapType(ann.left), this.mapType(ann.right)].filter(Boolean)
    if (types.indexOf('none') >= 0) return types.filter(function (t) { return t !== 'none' })[0] + ' +N'
    return 'Tree'
  }
  return null
}

/* Infer parameter type from usage in the function body */
Emitter.prototype.inferParamType = function (paramName, body) {
  if (!body) return null
  var evidence = { S: 0, I: 0, R: 0, L: 0 }
  this.scanParamUsage(paramName, body, evidence)
  /* Pick the type with the most evidence, if any */
  var best = null, bestCount = 0
  for (var ty in evidence) {
    if (evidence[ty] > bestCount) { best = ty; bestCount = evidence[ty] }
  }
  return bestCount > 0 ? best : null
}

Emitter.prototype.scanParamUsage = function (name, nodes, evidence) {
  if (!nodes) return
  for (var ii = 0; ii < nodes.length; ii++) {
    var node = nodes[ii]
    if (!node) continue
    /* String concat: "..." + name or name + "..." */
    if (node.type === 'BinOp' && node.op === '+') {
      if (this.exprUsesName(node, name)) {
        var lt = this.inferExprType(node.left)
        var rt = this.inferExprType(node.right)
        if (lt === 'S' || rt === 'S') evidence.S++
      }
    }
    /* Arithmetic: name * 2, name + 1 */
    if (node.type === 'BinOp' && (node.op === '-' || node.op === '*' || node.op === '/' || node.op === '%' || node.op === '//')) {
      if (this.exprUsesName(node, name)) evidence.I++
    }
    /* Recurse into sub-statements */
    if (node.body) this.scanParamUsage(name, node.body, evidence)
    if (node.orelse) this.scanParamUsage(name, node.orelse, evidence)
    if (node.value && node.value.type === 'BinOp') {
      this.scanParamUsage(name, [node.value], evidence)
    }
    if (node.type === 'Return' && node.value) {
      this.scanParamUsage(name, [node.value], evidence)
    }
  }
}

Emitter.prototype.exprUsesName = function (node, name) {
  if (!node) return false
  if (node.type === 'Name' && node.id === name) return true
  return this.exprUsesName(node.left, name) || this.exprUsesName(node.right, name) ||
    this.exprUsesName(node.func, name) || this.exprUsesName(node.value, name)
}

/* Infer return type from function body — look at return statements */
Emitter.prototype.inferReturnType = function (body) {
  if (!body) return null
  for (var ii = 0; ii < body.length; ii++) {
    var stmt = body[ii]
    if (stmt.type === 'Return' && stmt.value) {
      var ty = this.inferExprType(stmt.value)
      if (ty) return ty
    }
  }
  return null
}

/* Infer type of an expression from its structure */
Emitter.prototype.inferExprType = function (node) {
  if (!node) return null
  switch (node.type) {
    case 'Constant':
      if (node.kind === 'number') {
        return (typeof node.value === 'number' && node.value % 1 !== 0) ? 'R' : 'I'
      }
      if (node.kind === 'string') return 'S'
      if (node.kind === 'bool') return 'L'
      if (node.kind === 'none') return 'none'
      return null
    case 'BinOp':
      if (node.op === '+') {
        var lt = this.inferExprType(node.left)
        if (lt === 'S') return 'S'
        if (lt === 'I' || lt === 'R') return lt
        var rt = this.inferExprType(node.right)
        if (rt === 'S') return 'S'
        return rt
      }
      if (node.op === '/' || node.op === '**') return 'R'
      if (node.op === '//' || node.op === '%') return 'I'
      if (node.op === '-' || node.op === '*') {
        var lt = this.inferExprType(node.left)
        return lt === 'R' ? 'R' : (lt === 'I' ? 'I' : null)
      }
      return null
    case 'Compare':
    case 'BoolOp':
      return 'L'
    case 'List':
    case 'ListComp':
      return null /* would need element inference */
    case 'Call':
      var fn = node.func
      if (fn && fn.type === 'Name') {
        if (fn.id === 'str' || fn.id === 'repr' || fn.id === 'input') return 'S'
        if (fn.id === 'int' || fn.id === 'len' || fn.id === 'ord') return 'I'
        if (fn.id === 'float') return 'R'
        if (fn.id === 'bool') return 'L'
      }
      return null
    default:
      return null
  }
}

Emitter.prototype.defaultForType = function (uType) {
  if (uType === 'S') return '""'
  if (uType === 'I') return '0'
  if (uType === 'R') return '0.0'
  if (uType === 'L') return 'false'
  if (uType.startsWith('[')) return '[]'
  if (uType.startsWith('{')) return '{}'
  return 'none'
}

Emitter.prototype.decoratorMods = function (decorators) {
  var mods = []
  for (var i = 0; i < decorators.length; i++) {
    var dec = this.emitExpr(decorators[i])
    if (dec === 'staticmethod' || dec === 'classmethod') mods.push('+G')
    else if (dec === 'property') mods.push('property')
    else if (dec === 'abstractmethod') mods.push('')
    else this.info(0, 'Decorator @' + dec + ' — may need manual mapping')
  }
  return mods
}

Emitter.prototype.isReassigned = function (name, body, fromIdx) {
  for (var i = fromIdx + 1; i < body.length; i++) {
    var stmt = body[i]
    if (stmt.type === 'Assign' && stmt.targets[0] && stmt.targets[0].type === 'Attribute' &&
        stmt.targets[0].attr === name) return true
    if (stmt.type === 'AugAssign' && stmt.target && stmt.target.type === 'Attribute' &&
        stmt.target.attr === name) return true
  }
  return false
}

Emitter.prototype.isHeapType = function (node) {
  if (!node) return false
  if (node.type === 'List' || node.type === 'Dict' || node.type === 'Set') return true
  if (node.type === 'Call') return true  // object construction
  return false
}

// ── Entry point ─────────────────────────────────────────────────────

function convertPython(source, options) {
  var lexer = typeof require !== 'undefined' ? require('./py-lexer') : window.PyLexer
  var parser = typeof require !== 'undefined' ? require('./py-parser') : window.PyParser

  var tokens = lexer.tokenize(source)
  var result = parser.parse(tokens)
  var ast = result.ast
  var messages = result.messages.slice()

  var opts = options || {}
  if (opts.partial) opts.sourceLines = source.split('\n')
  var emitter = new Emitter(opts)
  var code = emitter.emitModule(ast)

  messages = messages.concat(emitter.messages)

  return {
    code: code,
    messages: messages,
    ufCount: emitter.ufCount,       // how many u f functions were emitted
    partial: !!opts.partial,
  }
}

exports.convertPython = convertPython
exports.Emitter = Emitter
exports.FUNC_MAP = FUNC_MAP
exports.TYPE_MAP = TYPE_MAP

})(typeof module !== 'undefined' ? module.exports : (window.PyToU = {}))
