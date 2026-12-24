/* php-to-u.js — Convert PHP AST to U source code.
 *
 * Handles: functions → f, classes → d, $this → t, arrays → maps/lists,
 * type hints → U types, try/catch → x.on(), foreach → .on(),
 * static methods → +G, echo → log(), isset → != none, etc.
 *
 * Design: mechanical translation with fixup notes. The output compiles
 * in U's parser; correctness may need manual adjustment for PHP
 * patterns that have no 1:1 U equivalent (mutable arrays, global state).
 */

;(function (exports) {
'use strict'

// ── Type mapping ──────────────────────────────────────────────

const CONST_MAP = {
  'DIRECTORY_SEPARATOR': '"/"',
  'PHP_EOL': '"\\n"',
  'PHP_INT_MAX': '9223372036854775807',
  'PHP_INT_MIN': '-9223372036854775808',
  'PHP_INT_SIZE': '8',
  'PHP_FLOAT_EPSILON': '2.220446049250313e-16',
  'PHP_VERSION': '"8.3.0"',
  'PHP_VERSION_ID': '80300',
  'PHP_OS': '"Linux"',
  'PHP_OS_FAMILY': '"Linux"',
  'M_PI': '3.141592653589793',
  'M_E': '2.718281828459045',
  'NAN': '0.0',
  'INF': '1.0e308',
  // filter_var() selectors -- PhpCompat.filter_var takes the name as a string
  'FILTER_VALIDATE_IP': '"ip"',
  'FILTER_VALIDATE_EMAIL': '"email"',
  'FILTER_VALIDATE_URL': '"url"',
  'FILTER_VALIDATE_INT': '"int"',
  'FILTER_VALIDATE_BOOLEAN': '"bool"',
  'FILTER_DEFAULT': '"default"',
  'FILTER_NULL_ON_FAILURE': '"null_on_failure"',
  'FILTER_FLAG_IPV4': '"ipv4"',
  'FILTER_FLAG_IPV6': '"ipv6"',
  'SORT_STRING': '"string"',
  'SORT_NUMERIC': '"numeric"',
  'SORT_REGULAR': '"regular"',
  'COUNT_RECURSIVE': '1',
  'JSON_THROW_ON_ERROR': '0',
  'JSON_PRETTY_PRINT': '0',
  'ENT_QUOTES': '0',
  'E_ALL': '32767',
  'E_USER_WARNING': '512',
  'E_USER_ERROR': '256',
  'E_USER_DEPRECATED': '16384',
  'SEEK_SET': '0', 'SEEK_CUR': '1', 'SEEK_END': '2',
  'LOCK_EX': '2', 'LOCK_SH': '1', 'LOCK_UN': '3',
}

const TYPE_MAP = {
  'int': 'I', 'integer': 'I', 'float': 'N', 'double': 'N',
  'string': 'S', 'bool': 'L', 'boolean': 'L',
  'array': 'Tree', 'void': 'none', 'null': 'none',
  'mixed': 'Tree', 'self': 'Tree', 'static': 'Tree',
  'callable': 'Tree', 'object': 'Tree',
}

function mapType (phpType) {
  if (!phpType) return null
  // A union type arrives as a list of alternatives (string|false). U has
  // union types, but a transpiled union of a scalar and a sentinel is more
  // faithfully `Tree` -- PHP's `string|false` means "the string, or failure",
  // not a genuine sum type the caller destructures.
  if (Array.isArray(phpType)) {
    const mapped = phpType.map(x => mapType(x)).filter(Boolean)
    const uniq = [...new Set(mapped)]
    return uniq.length === 1 ? uniq[0] : 'Tree'
  }
  if (typeof phpType !== 'string') return 'Tree'
  const t = phpType.toLowerCase()
  return TYPE_MAP[t] || phpType
}

// ── Body-based type inference ─────────────────────────────────

const ARITH_OPS = new Set(['+', '-', '*', '/', '%', '**'])
const CMP_OPS = new Set(['==', '===', '!=', '!==', '<', '>', '<=', '>=', '<=>'])

/** Walk an AST subtree, calling `visitor(node)` on every object node. */
function walkAst (node, visitor) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach(n => walkAst(n, visitor)); return }
  visitor(node)
  for (const k of Object.keys(node)) {
    if (k === 'type') continue
    walkAst(node[k], visitor)
  }
}

/** Infer the U type of a literal or simple expression, or null. */
function inferExprType (expr, localTypes) {
  if (!expr || typeof expr !== 'object') return null
  switch (expr.type) {
    case 'String': return 'S'
    case 'Number': return expr.value.includes('.') ? 'N' : 'I'
    case 'Bool': return 'L'
    case 'Binary':
      if (expr.op === '.') return 'S'                       // PHP string concat
      if (ARITH_OPS.has(expr.op)) {
        const lt = inferExprType(expr.left, localTypes)
        const rt = inferExprType(expr.right, localTypes)
        if (lt === 'N' || rt === 'N') return 'N'
        return 'I'
      }
      return null
    case 'Var':
      return (localTypes && localTypes.get(expr.name)) || null
    default: return null
  }
}

/**
 * Scan a function/method body and return a Map<paramName, uType> for
 * parameters whose type can be inferred from usage patterns.
 */
function inferPhpParamTypes (node) {
  const paramNames = new Set((node.params || []).map(p => p.name))
  const hints = new Map()  // paramName → Set of candidate types

  function add (name, type) {
    if (!paramNames.has(name)) return
    if (!hints.has(name)) hints.set(name, new Set())
    hints.get(name).add(type)
  }

  walkAst(node.body, n => {
    if (!n || !n.type) return
    // Binary: concat, arithmetic, comparison
    if (n.type === 'Binary') {
      const lVar = n.left?.type === 'Var' ? n.left.name : null
      const rVar = n.right?.type === 'Var' ? n.right.name : null
      if (n.op === '.') {
        if (lVar) add(lVar, 'S')
        if (rVar) add(rVar, 'S')
      } else if (ARITH_OPS.has(n.op)) {
        if (lVar) add(lVar, 'I')
        if (rVar) add(rVar, 'I')
      } else if (CMP_OPS.has(n.op)) {
        if (lVar && n.right?.type === 'String') add(lVar, 'S')
        if (rVar && n.left?.type === 'String') add(rVar, 'S')
        if (lVar && n.right?.type === 'Number') add(lVar, 'I')
        if (rVar && n.left?.type === 'Number') add(rVar, 'I')
      }
    }
    // Index: $arr[$key] — the key is likely an integer
    if (n.type === 'Index' && n.index?.type === 'Var') {
      add(n.index.name, 'I')
    }
  })

  // Resolve: if all evidence agrees, use that type; if mixed, Tree
  const result = new Map()
  for (const [name, types] of hints) {
    if (types.size === 1) {
      result.set(name, [...types][0])
    }
    // I + N → N (arithmetic could be either, widen to float)
    else if (types.size === 2 && types.has('I') && types.has('N')) {
      result.set(name, 'N')
    }
    // conflicting evidence → leave as Tree (no entry)
  }
  return result
}

/**
 * Scan a function/method body and return a U return type string, or null
 * if no type can be determined (caller should omit the `-> T` annotation).
 */
function inferReturnType (node) {
  const returns = []
  // Build a rough local-type map from simple assignments
  const localTypes = new Map()
  walkAst(node.body, n => {
    if (!n || !n.type) return
    if (n.type === 'Assign' && n.left?.type === 'Var') {
      const t = inferExprType(n.right, localTypes)
      if (t) localTypes.set(n.left.name, t)
    }
  })
  // Collect return expressions
  walkAst(node.body, n => {
    if (!n || n.type !== 'Return') return
    returns.push(n)
  })
  if (!returns.length) return null

  const types = new Set()
  for (const r of returns) {
    if (!r.value) { types.add('none'); continue }
    const t = inferExprType(r.value, localTypes)
    if (t) types.add(t)
    else return null  // unknown expression → give up
  }
  if (types.size === 0) return null
  if (types.size === 1) return [...types][0]
  // I + N → N
  if (types.size === 2 && types.has('I') && types.has('N')) return 'N'
  return 'Tree'
}

// ── Name conversion ───────────────────────────────────────────

function phpVarToU(name) {
  // U single-letter statement keywords: a c d e f o r t w x z
  // A PHP identifier with one of these names parses as a keyword, so it must
  // be renamed rather than escaped -- there is no escape syntax.
  const U_KEYWORDS = new Set(['a','c','d','e','f','o','r','t','w','x','z']);
  const RESERVED = new Set(['from','match','list','type','fn','in','is','as','or',
    'and','not','for','if','else','while','do','return','class','new','try',
    'catch','throw','true','false','null','none']);
  // Leading double underscore is reserved for U's dunder protocol methods;
  // a PHP field named __cache is not one of those.
  name = String(name).replace(/^\$+/, '');   // sigil may still be attached
  if (/^__/.test(name)) name = '_' + name.replace(/^_+/, '');
  if (U_KEYWORDS.has(name) || RESERVED.has(name)) return name + '_v';
  if (name.length === 1) return name + name;
  return name;
}

function phpClassToU (name) {
  // Q_Config → Q.Config, Q_Uri → Q.Uri
  return name.replace(/_/g, '.')
}

// ── PHP built-in function mapping ─────────────────────────────

const FUNC_MAP = {
  // ── Multibyte string functions ─────────────────────────────────
  // U strings are UTF-8 throughout, so the mb_* family maps onto the same
  // operations as their byte-oriented counterparts. PHP needs both because
  // its native strings are byte arrays; U does not.
  'mb_strlen': { u: '.len', method: true },
  'mb_substr': { u: '.slice', method: true },
  'mb_strpos': { u: '.index_of', method: true },
  'mb_strtolower': { u: '.lower', method: true },
  'mb_strtoupper': { u: '.upper', method: true },
  'mb_str_split': { u: '.chars', method: true },
  'mb_internal_encoding': { u: 'PhpCompat.internal_encoding', func: true },
  'mb_check_encoding': { u: 'PhpCompat.check_encoding', func: true },
  'mb_detect_encoding': { u: 'PhpCompat.detect_encoding', func: true },

  // ── Runtime configuration ──────────────────────────────────────
  'ini_get': { u: 'PhpCompat.ini_get', func: true },
  'ini_set': { u: 'PhpCompat.ini_set', func: true },
  'error_reporting': { u: 'PhpCompat.error_reporting', func: true },
  'set_time_limit': { u: 'PhpCompat.set_time_limit', func: true },
  'memory_get_usage': { u: 'PhpCompat.memory_get_usage', func: true },
  'gc_collect_cycles': { u: 'PhpCompat.gc_collect_cycles', func: true },

  // ── Validation / filtering ─────────────────────────────────────
  'filter_var': { u: 'PhpCompat.filter_var', func: true },
  'ctype_digit': { u: 'PhpCompat.ctype_digit', func: true },
  'ctype_alpha': { u: 'PhpCompat.ctype_alpha', func: true },
  'ctype_alnum': { u: 'PhpCompat.ctype_alnum', func: true },
  'ctype_xdigit': { u: 'PhpCompat.ctype_xdigit', func: true },

  // ── Misc string ────────────────────────────────────────────────
  'strtr': { u: 'PhpCompat.strtr', func: true },
  'nl2br': { u: 'PhpCompat.nl2br', func: true },
  'wordwrap': { u: 'PhpCompat.wordwrap', func: true },
  'levenshtein': { u: 'PhpCompat.levenshtein', func: true },
  'similar_text': { u: 'PhpCompat.similar_text', func: true },
  'soundex': { u: 'PhpCompat.soundex', func: true },
  'quotemeta': { u: 'PhpCompat.quotemeta', func: true },
  'addslashes': { u: 'PhpCompat.addslashes', func: true },
  'stripslashes': { u: 'PhpCompat.stripslashes', func: true },
  'htmlspecialchars_decode': { u: 'PhpCompat.html_decode', func: true },

  'strlen': { u: '.len', method: true },
  'count': { u: '.len', method: true },
  'substr': { u: '.slice', method: true },
  'strpos': { u: '.index_of', method: true },
  'str_replace': { u: '.replace', method: true, reorder: [2, 0, 1] },
  'strtolower': { u: '.lower', method: true },
  'strtoupper': { u: '.upper', method: true },
  'trim': { u: '.trim', method: true },
  'ltrim': { u: '.trim_start', method: true },
  'rtrim': { u: '.trim_end', method: true },
  'explode': { u: '.split', method: true, reorder: [1, 0] },
  'implode': { u: '.join', method: true, reorder: [1, 0] },
  'in_array': { u: '.contains', method: true, reorder: [1, 0] },
  'array_push': { u: '.push', method: true, reorder: [0, 1] },
  'array_pop': { u: '.pop', method: true },
  'array_map': { u: '.map', method: true, reorder: [1, 0] },
  'array_filter': { u: '.filter', method: true, reorder: [1, 0] },
  'array_merge': { u: '+', binary: true },
  'array_keys': { u: '.keys', method: true },
  'array_values': { u: '.values', method: true },
  'json_encode': { u: 'JSON.encode', func: true },
  'json_decode': { u: 'JSON.decode', func: true },
  'file_get_contents': { u: 'Files.read_text', func: true },
  'file_put_contents': { u: 'Files.write_text', func: true },
  'is_null': { u: '== none', postfix: true },
  'is_string': { u: ':: S', postfix: true },
  'is_int': { u: ':: I', postfix: true },
  'is_array': { u: ':: {S: Tree}', postfix: true },
  'is_numeric': { u: ':: N', postfix: true },
  'intval': { u: '.__int__', method: true },
  'floatval': { u: '.__float__', method: true },
  'strval': { u: '.__string__', method: true },
  'var_dump': { u: 'log', func: true },
  'print_r': { u: 'log', func: true },
  'sprintf': { u: null, custom: true },
  'preg_match': { u: null, custom: true },
  'preg_replace': { u: null, custom: true },
  'preg_match_all': { u: null, custom: true },
  'preg_split': { u: null, custom: true },
  'array_walk': { u: '.on', method: true, note: 'callback args are (val, key)' },
  'array_walk_recursive': { u: '.on_recursive', method: true },
  'array_key_exists': { u: '.has', method: true, reorder: [1, 0] },
  'array_slice': { u: '.slice', method: true, reorder: [0, 1, 2] },
  'array_unique': { u: '.unique', method: true },
  'array_reverse': { u: '.reverse', method: true },
  'array_column': { u: '.pluck', method: true, reorder: [0, 1] },
  'array_combine': { u: null, custom: true },
  'array_splice': { u: '.splice', method: true },
  'array_shift': { u: '.shift', method: true },
  'array_unshift': { u: '.unshift', method: true },
  'array_chunk': { u: '.chunk', method: true, reorder: [0, 1] },
  'array_search': { u: '.index_of', method: true, reorder: [1, 0] },
  'array_diff': { u: '.diff', method: true },
  'array_intersect': { u: '.intersect', method: true },
  'array_flip': { u: '.flip', method: true },
  'array_sum': { u: '.sum', method: true },
  'sort': { u: '.sort', method: true },
  'usort': { u: '.sort', method: true },
  'ksort': { u: '.sort_keys', method: true },
  'str_contains': { u: '.contains', method: true, reorder: [0, 1] },
  'str_starts_with': { u: '.starts_with', method: true, reorder: [0, 1] },
  'str_ends_with': { u: '.ends_with', method: true, reorder: [0, 1] },
  'str_pad': { u: '.pad', method: true },
  'str_repeat': { u: '.repeat', method: true, reorder: [0, 1] },
  'substr_count': { u: '.count', method: true, reorder: [0, 1] },
  'ucfirst': { u: '.capitalize', method: true },
  'lcfirst': { u: '.uncapitalize', method: true },
  'nl2br': { u: '.replace', method: true },
  'htmlspecialchars': { u: '.html_escape', method: true },
  'htmlentities': { u: '.html_escape', method: true },
  'urlencode': { u: '.url_encode', method: true },
  'urldecode': { u: '.url_decode', method: true },
  'rawurlencode': { u: '.url_encode', method: true },
  'rawurldecode': { u: '.url_decode', method: true },
  'base64_encode': { u: 'Encoding.base64_encode', func: true },
  'base64_decode': { u: 'Encoding.base64_decode', func: true },
  'md5': { u: 'Encoding.md5', func: true },
  'sha1': { u: 'Encoding.sha1', func: true },
  'hash': { u: 'Encoding.sha256', func: true },
  'hash_hmac': { u: 'Crypto.hmac', func: true },
  'crypt': { u: 'Crypto.crypt', func: true },
  'password_hash': { u: 'Crypto.password_hash', func: true },
  'password_verify': { u: 'Crypto.password_verify', func: true },
  'password_needs_rehash': { u: 'Crypto.password_needs_rehash', func: true },
  'openssl_random_pseudo_bytes': { u: 'Crypto.random_bytes', func: true },
  'openssl_encrypt': { u: 'Crypto.encrypt', func: true },
  'openssl_decrypt': { u: 'Crypto.decrypt', func: true },
  'openssl_sign': { u: 'Crypto.sign', func: true },
  'openssl_verify': { u: 'Crypto.verify', func: true },
  'mcrypt_create_iv': { u: 'Crypto.random_bytes', func: true },
  'chr': { u: 'S.from_byte', func: true },
  'ord': { u: '.byte', method: true },
  'pack': { u: 'Encoding.pack', func: true },
  'unpack': { u: 'Encoding.unpack', func: true },
  'hex2bin': { u: 'Encoding.hex_decode', func: true },
  'bin2hex': { u: 'Encoding.hex_encode', func: true },
  'http_build_query': { u: 'Q.Uri.encode_query', func: true },
  'parse_url': { u: 'Q.Uri.parse', func: true },
  'parse_str': { u: 'Q.Uri.parse_query', func: true },
  'header': { u: 'Q.Response.header', func: true },
  'setcookie': { u: 'Q.Response.set_cookie', func: true },
  'session_start': { u: 'Q.Session.start', func: true },
  'session_id': { u: 'Q.Session.id', func: true },
  'function_exists': { u: 'PhpCompat.has_function', func: true },
  'class_exists': { u: 'PhpCompat.has_class', func: true },
  'extension_loaded': { u: 'PhpCompat.has_extension', func: true },
  'preg_quote': { u: 'PhpCompat.preg_quote', func: true },
  'addcslashes': { u: 'PhpCompat.addcslashes', func: true },
  'substr_replace': { u: 'PhpCompat.substr_replace', func: true },
  'ucwords': { u: 'PhpCompat.ucwords', func: true },
  'ucfirst': { u: 'PhpCompat.ucfirst', func: true },
  'lcfirst': { u: 'PhpCompat.lcfirst', func: true },
  'str_split': { u: 'PhpCompat.str_split', func: true },
  'ip2long': { u: 'PhpCompat.ip2long', func: true },
  'long2ip': { u: 'PhpCompat.long2ip', func: true },
  'substr_compare': { u: 'PhpCompat.substr_compare', func: true },
  'strncmp': { u: 'PhpCompat.strncmp', func: true },
  'file_exists': { u: 'PhpCompat.file_exists', func: true },
  'is_file': { u: 'PhpCompat.is_file', func: true },
  'is_dir': { u: 'PhpCompat.is_dir', func: true },
  'is_readable': { u: 'PhpCompat.is_readable', func: true },
  'filesize': { u: 'PhpCompat.filesize', func: true },
  'dirname': { u: 'PhpCompat.dirname', func: true },
  'basename': { u: 'PhpCompat.basename', func: true },
  'microtime': { u: 'PhpCompat.microtime', func: true },
  'uniqid': { u: 'PhpCompat.uniqid', func: true },
  'stripos': { u: 'PhpCompat.stripos', func: true },
  'strrpos': { u: 'PhpCompat.strrpos', func: true },
  'strcspn': { u: 'PhpCompat.strcspn', func: true },
  'is_scalar': { u: 'PhpCompat.is_scalar', func: true },
  'inet_ntop': { u: 'PhpCompat.inet_ntop', func: true },
  'gmdate': { u: 'PhpCompat.gmdate', func: true },
  'array_replace': { u: 'PhpCompat.array_replace', func: true },
  'strpbrk': { u: 'PhpCompat.strpbrk', func: true },
  'umask': { u: 'PhpCompat.umask', func: true },
  'func_get_arg': { u: 'PhpCompat.func_get_arg', func: true },
  'rewind': { u: 'PhpCompat.rewind', func: true },
  'ctype_digit': { u: 'PhpCompat.ctype_digit', func: true },
  'ctype_alpha': { u: 'PhpCompat.ctype_alpha', func: true },
  'ctype_xdigit': { u: 'PhpCompat.ctype_xdigit', func: true },
  'strtr': { u: 'PhpCompat.strtr', func: true },
  'filter_var': { u: 'PhpCompat.filter_var', func: true },
  'inet_pton': { u: 'PhpCompat.inet_pton', func: true },
  'func_get_args': { u: 'PhpCompat.func_get_args', func: true },
  'func_num_args': { u: 'PhpCompat.func_num_args', func: true },
  'defined': { u: 'PhpCompat.has_const', func: true },
  'define': { u: null, custom: true },
  'random_bytes': { u: 'Crypto.random_bytes', func: true },
  'time': { u: 'Time.now', func: true },
  'microtime': { u: 'Time.now_ms', func: true },
  'date': { u: 'Time.format', func: true },
  'strtotime': { u: 'Time.parse_http_date', func: true },
  'ceil': { u: 'Math.ceil', func: true },
  'floor': { u: 'Math.floor', func: true },
  'round': { u: 'Math.round', func: true },
  'abs': { u: 'Math.abs', func: true },
  'min': { u: 'Math.min', func: true },
  'max': { u: 'Math.max', func: true },
  'pow': { u: 'Math.pow', func: true },
  'sqrt': { u: 'Math.sqrt', func: true },
  'log': { u: 'Math.log', func: true },
  'rand': { u: 'Math.rand', func: true },
  'mt_rand': { u: 'Math.rand', func: true },
  'number_format': { u: null, custom: true },
  'class_exists': { u: 'PhpCompat.has_class', func: true },
  'extension_loaded': { u: 'PhpCompat.has_extension', func: true },
  'preg_quote': { u: 'PhpCompat.preg_quote', func: true },
  'addcslashes': { u: 'PhpCompat.addcslashes', func: true },
  'substr_replace': { u: 'PhpCompat.substr_replace', func: true },
  'ucwords': { u: 'PhpCompat.ucwords', func: true },
  'ucfirst': { u: 'PhpCompat.ucfirst', func: true },
  'lcfirst': { u: 'PhpCompat.lcfirst', func: true },
  'str_split': { u: 'PhpCompat.str_split', func: true },
  'ip2long': { u: 'PhpCompat.ip2long', func: true },
  'long2ip': { u: 'PhpCompat.long2ip', func: true },
  'substr_compare': { u: 'PhpCompat.substr_compare', func: true },
  'strncmp': { u: 'PhpCompat.strncmp', func: true },
  'file_exists': { u: 'PhpCompat.file_exists', func: true },
  'is_file': { u: 'PhpCompat.is_file', func: true },
  'is_dir': { u: 'PhpCompat.is_dir', func: true },
  'is_readable': { u: 'PhpCompat.is_readable', func: true },
  'filesize': { u: 'PhpCompat.filesize', func: true },
  'dirname': { u: 'PhpCompat.dirname', func: true },
  'basename': { u: 'PhpCompat.basename', func: true },
  'microtime': { u: 'PhpCompat.microtime', func: true },
  'uniqid': { u: 'PhpCompat.uniqid', func: true },
  'stripos': { u: 'PhpCompat.stripos', func: true },
  'strrpos': { u: 'PhpCompat.strrpos', func: true },
  'strcspn': { u: 'PhpCompat.strcspn', func: true },
  'is_scalar': { u: 'PhpCompat.is_scalar', func: true },
  'inet_ntop': { u: 'PhpCompat.inet_ntop', func: true },
  'gmdate': { u: 'PhpCompat.gmdate', func: true },
  'array_replace': { u: 'PhpCompat.array_replace', func: true },
  'strpbrk': { u: 'PhpCompat.strpbrk', func: true },
  'umask': { u: 'PhpCompat.umask', func: true },
  'func_get_arg': { u: 'PhpCompat.func_get_arg', func: true },
  'rewind': { u: 'PhpCompat.rewind', func: true },
  'ctype_digit': { u: 'PhpCompat.ctype_digit', func: true },
  'ctype_alpha': { u: 'PhpCompat.ctype_alpha', func: true },
  'ctype_xdigit': { u: 'PhpCompat.ctype_xdigit', func: true },
  'strtr': { u: 'PhpCompat.strtr', func: true },
  'filter_var': { u: 'PhpCompat.filter_var', func: true },
  'inet_pton': { u: 'PhpCompat.inet_pton', func: true },
  'func_get_args': { u: 'PhpCompat.func_get_args', func: true },
  'func_num_args': { u: 'PhpCompat.func_num_args', func: true },
  'method_exists': { u: 'PhpCompat.has_method', func: true },
  'property_exists': { u: 'PhpCompat.has_property', func: true },
  'get_class': { u: 'PhpCompat.class_of', func: true },
  'is_callable': { u: 'PhpCompat.is_callable', func: true },
  'call_user_func': { u: null, custom: true },
  'call_user_func_array': { u: null, custom: true },
  'extract': { u: null, custom: true },
}

// ── Regex literal parsing ─────────────────────────────────────

function parseRegexLiteral (node) {
  // PHP regex: '/pattern/flags' → { pattern, flags }
  if (node && node.type === 'String') {
    const raw = node.value
    const m = raw.match(/^\/(.+)\/([gimsux]*)$/)
    if (m) return { pattern: m[1], flags: m[2] }
    // Also handle # delimiters
    const m2 = raw.match(/^#(.+)#([gimsux]*)$/)
    if (m2) return { pattern: m2[1], flags: m2[2] }
    // PHP permits any non-alphanumeric delimiter: @…@, ~…~, !…!, {…} etc.
    const m3 = raw.match(/^([@~!%|+])(.+)\1([gimsux]*)$/)
    if (m3) return { pattern: m3[2], flags: m3[3] }
    const m4 = raw.match(/^\{(.+)\}([gimsux]*)$/)
    if (m4) return { pattern: m4[1], flags: m4[2] }
    return { pattern: raw, flags: '' }
  }
  return { pattern: emitExpr(node), flags: '' }
}

function uRegex (pattern, flags) {
  let p = String(pattern)
  p = p.replace(/\\"/g, '"')          // \" is not an escape here, it ends the literal
  if (p.includes('\u0060')) {          // backtick: no escape exists, use a string
    return JSON.stringify(p)
  }
  return 'regex' + '\u0060' + p + '\u0060' + (flags || '')
}

// ── Emitter ───────────────────────────────────────────────────

function reindent (s, indent) {
  // Give every line of a multi-line fragment the caller's indent.
  if (s.indexOf('\n') === -1) return s
  return s.split('\n').map((l, i) => i === 0 ? l : indent + l.replace(/^\t*/, '')).join('\n')
}


// PHP function-scopes locals; U block-scopes them. A variable first assigned
// inside a guard arm and read after it is ordinary PHP and an undefined name
// in U. Hoisting a declaration to the top of the function body restores the
// PHP semantics -- this is the same job a `var` hoist does for JavaScript.

// Retype `name = {}` as a typed list when the surrounding body pushes to it.
// PHP arrays are both; U needs the choice made at the declaration.
function typeArrayLocals (bodyCode) {
  if (!bodyCode) return bodyCode
  const lines = bodyCode.split('\n')
  // Also match a NON-EMPTY brace literal: `parts = {""}` is PHP's `[' ']`,
  // still a list when the body pushes to it. Matching only `{}` left those
  // typed as maps, and `.push` on a map is not a C operation.
  const EMPTY = /^(\t*)([A-Za-z_]\w*)( *(?::[^=]*)?)= *\{([^{}]*)\} *$/
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(EMPTY)
    if (!m) continue
    const [, ind, name, , inner] = m
    // A literal with `key: value` pairs is a map, not a list.
    if (inner && /:/.test(inner)) continue
    const pushRe = new RegExp('(?<![\\w.])' + name + '\\.push\\(')
    const keyRe = new RegExp('(?<![\\w.])' + name + '\\.set\\(|(?<![\\w.])' + name + '\\[')
    const pushes = lines.some((l, j) => j !== i && pushRe.test(l))
    const keys = lines.some((l, j) => j !== i && keyRe.test(l))
    if (pushes) {
      const init = (inner && inner.trim()) ? `[${inner.trim()}]` : '[]'
      lines[i] = `${ind}${name}: [Tree] +M = ${init}`
    }
  }
  return lines.join('\n')
}

function hoistLocals (bodyCode, tab) {
  if (!bodyCode) return bodyCode
  const lines = bodyCode.split('\n')
  const baseIndent = tab
  const assigned = new Map()     // name -> depth of first assignment
  const topLevel = new Set()     // assigned at function-body depth already
  // Matches `name = value` AND `name: Type +M = value`. A typed declaration
  // inside a guard arm is block-scoped in U but function-scoped in PHP, and
  // skipping those left the most common case -- `parts: [Tree] +M = [""]`
  // assigned in one arm and read after the guard -- undeclared in the C.
  const ASSIGN = /^(\t*)([A-Za-z_]\w*)\s*(?::[^=]*)?=\s*[^=]/
  for (const l of lines) {
    const m = l.match(ASSIGN)
    if (!m) continue
    const depth = m[1].length
    const name = m[2]
    if (depth === baseIndent.length) { topLevel.add(name); continue }
    if (!assigned.has(name)) assigned.set(name, depth)
  }
  const need = [...assigned.keys()].filter(n => !topLevel.has(n))
  if (!need.length) return bodyCode
  // Hoist EVERY name first assigned below the top level, not only those read
  // outside their block. A guard arm lowers to a C ternary branch, so even an
  // assignment used one line later in the same arm has no declaration -- the
  // declaration cannot live inside a conditional expression.
  const typedInBlock = new Set()
  for (const l of lines) {
    const m = l.match(/^(\t*)([A-Za-z_]\w*)\s*:\s*[^=]+=/)
    if (m && m[1].length > baseIndent.length) typedInBlock.add(m[2])
  }
  const used = [...new Set([...need, ...typedInBlock])].filter(n => !topLevel.has(n))
  const _unusedFilter = (n => {
    const re = new RegExp('(?<![\\w.])' + n + '(?![\\w])')
    return lines.some(l => {
      const m = l.match(ASSIGN)
      const isAssignHere = m && m[2] === n
      const depth = l.length - l.replace(/^\t*/, '').length
      return !isAssignHere && depth <= assigned.get(n) - 1 && re.test(l)
    })
  })
  if (!used.length) return bodyCode
  // Keep the declared type when the original line had one: hoisting
  // `parts: [Tree] +M = [""]` as a bare Tree made `.push` a map operation.
  const declType = new Map()
  for (const l of lines) {
    const m = l.match(/^\t*([A-Za-z_]\w*)\s*:\s*([^=]+?)\s*=/)
    if (m && !declType.has(m[1])) {
      // strip trailing modifiers (+M, +N, +R ...) -- the hoisted declaration
      // supplies its own.
      declType.set(m[1], m[2].replace(/(\s*[+-][A-Za-z](\([^)]*\))?)+$/, '').trim())
    }
  }
  const decls = used.map(n => {
    const ty = declType.get(n)
    if (!ty) return `${baseIndent}${n}: Tree +M +N = none`
    // Give a list/map its empty literal rather than none, which cannot be
    // pushed to and would need a null check at every use.
    if (ty.startsWith('[')) return `${baseIndent}${n}: ${ty} = []`
    if (ty.startsWith('{')) return `${baseIndent}${n}: ${ty} = {}`
    return `${baseIndent}${n}: ${ty} +N = none`
  })
  // The inner line was a DECLARATION; with the name hoisted it must become a
  // plain assignment, or the same name is declared twice in one scope.
  const hoistedSet = new Set(used)
  const rewritten = lines.map(l => {
    const m = l.match(/^(\t*)([A-Za-z_]\w*)\s*:\s*[^=]+=\s*(.*)$/)
    if (m && hoistedSet.has(m[2]) && m[1].length > baseIndent.length) {
      return `${m[1]}${m[2]} = ${m[3]}`
    }
    return l
  })
  return decls.concat(rewritten).join('\n')
}

// ── Source map builder ──────────────────────────────────────────
// Walk the AST in source order and collect {srcLine, text} pairs.
// After emit() produces the U code, match each output line to the
// nearest AST node that produced it.

function buildSourceMap (ast, code) {
  // Collect all source lines from AST nodes in a flat list
  const srcLines = []
  function walk (node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (node.line) srcLines.push(node.line)
    // Walk children in a stable order
    for (const k of ['body', 'params', 'args', 'test', 'value', 'expr',
                      'elseBody', 'catches', 'finally', 'cases', 'stmts',
                      'init', 'update', 'left', 'right', 'consequent',
                      'alternate', 'elements', 'object', 'callee', 'uses',
                      'arms', 'method', 'property', 'index']) {
      if (node[k]) walk(node[k])
    }
  }
  walk(ast)

  // Build the output-line → source-line map
  // Strategy: emit each top-level AST node separately to know its output extent
  // Simpler: for each output line, find the AST node whose emit produced it
  // Simplest: use a line-counting re-emit approach
  const outLines = code.split('\n')
  const map = []

  // Walk the AST depth-first to build an ordered list of
  // (srcLine, keyword/identifier) pairs. Then for each output line,
  // find lines containing those keywords to map back.
  const markers = []
  function collectMarkers (node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collectMarkers); return }
    if (node.line && node.type) {
      let sig = null
      switch (node.type) {
        case 'FunctionDecl': sig = 'f ' + (node.name || ''); break
        case 'ClassDecl': sig = (node.kind === 'interface' ? 'o ' : 'o => d ') + (node.name || ''); break
        case 'MethodDecl': sig = 'f' + (node.mods?.includes('static') ? '+G' : '') + ' ' + (node.name || ''); break
        case 'If': sig = '? '; break
        case 'While': sig = 'w '; break
        case 'Foreach': sig = '.on('; break
        case 'For': sig = 'w '; break
        case 'Return': sig = 'r =>'; break
        case 'Echo': sig = 'log('; break
        case 'PropertyDecl': sig = (node.name || '') + ':'; break
        case 'ExprStmt':
          // Try to extract a signature from the inner expression
          if (node.expr && node.expr.type === 'Assign') sig = (node.expr.left?.name || node.expr.left?.value || '') + ' ='
          break
        case 'Assign': sig = (node.left?.name || node.left?.value || '') + ' ='; break
        default: sig = null
      }
      markers.push({ srcLine: node.line, sig, type: node.type })
    }
    for (const k of ['body', 'params', 'args', 'test', 'value', 'expr',
                      'elseBody', 'catches', 'finally', 'cases', 'stmts',
                      'init', 'update', 'left', 'right', 'consequent',
                      'alternate', 'elements', 'arms']) {
      if (node[k]) collectMarkers(node[k])
    }
  }
  collectMarkers(ast)

  // For each output line, find the best matching marker
  let markerIdx = 0
  let lastSrcLine = 1
  for (let i = 0; i < outLines.length; i++) {
    const line = outLines[i].trim()
    if (!line || line.startsWith('//')) {
      map.push({ outLine: i + 1, srcLine: lastSrcLine })
      continue
    }

    // Try to match a marker
    let bestMarker = null
    for (let j = markerIdx; j < markers.length; j++) {
      const m = markers[j]
      if (m.sig && line.includes(m.sig)) {
        bestMarker = m
        markerIdx = j + 1
        break
      }
    }

    if (bestMarker) {
      lastSrcLine = bestMarker.srcLine
    }
    map.push({ outLine: i + 1, srcLine: lastSrcLine })
  }

  return map
}

function emit (node, indent) {
  if (!node) return ''
  indent = indent || ''
  currentIndent = indent
  const tab = indent + '\t'

  switch (node.type) {
    case 'Program': {
      // A PHP file is a SCRIPT as well as a set of declarations: statements at
      // file scope run top to bottom, and a bare `return` there exits the
      // include. U has no file scope to return from, so those statements were
      // emitted at column 0 and every `r => ...` among them was rejected as a
      // return outside a function -- 47 of the corpus's remaining failures.
      //
      // Wrapping the script part in a function models PHP's semantics exactly:
      // the statements run in order when it is called, and `return` leaves it.
      const DECL = new Set(['ClassDecl', 'FunctionDecl', 'InterfaceDecl',
                            'TraitDecl', 'EnumDecl', 'NamespaceBlock',
                            'Use', 'UseStmt', 'Comment', 'ConstDecl'])
      const decls = []
      const script = []
      for (const n of node.body) {
        (DECL.has(n.type) ? decls : script).push(n)
      }
      // PHP allows a function to be DECLARED inside a conditional:
      //     if (!function_exists('sodium_bin2hex')) {
      //         function sodium_bin2hex($s) { ... }
      //     }
      // Once executed the name is global, so hoisting the declaration out is
      // faithful -- the guard exists only to avoid redefining it. Left in
      // place, the nested `f name(...)` header emitted at column 0 while its
      // body stayed indented, and every `r =>` inside it was a return with no
      // enclosing function.
      const hoisted = []
      const NEVER_DESCEND = new Set(['ClassDecl', 'InterfaceDecl', 'TraitDecl',
                                     'EnumDecl', 'MethodDecl', 'FunctionDecl',
                                     'Closure', 'ArrowFunc'])
      const hoistFns = (nodes) => {
        for (const n of nodes || []) {
          if (!n || typeof n !== 'object') continue
          // A class's `body` is its METHODS. Descending into one lifted them
          // out of their class and into the file-level script wrapper.
          if (NEVER_DESCEND.has(n.type)) continue
          for (const k of ['body', 'elseBody', 'cases', 'stmts']) {
            const v = n[k]
            if (!Array.isArray(v)) continue
            const keep = []
            for (const s of v) {
              if (s && s.type === 'FunctionDecl') hoisted.push(s)
              else keep.push(s)
            }
            n[k] = keep
            hoistFns(keep)
          }
        }
      }
      hoistFns(script)
      hoistFns(decls)
      const seenFn = new Set()
      const hoistedUniq = []
      for (const fn of hoisted) {
        const nm = fn && fn.name
        if (nm && seenFn.has(nm)) continue
        if (nm) seenFn.add(nm)
        hoistedUniq.push(fn)
      }
      hoisted.length = 0
      hoisted.push(...hoistedUniq)

      // A hoisted function keeps the indentation it had while nested, so its
      // header lands at column 0 with a body two levels deep. Renormalise so
      // the body sits exactly one level under the header.
      const normalise = (s) => {
        const lines = s.split('\n')
        if (lines.length < 2) return s
        let min = Infinity
        for (const l of lines.slice(1)) {
          if (!l.trim()) continue
          min = Math.min(min, l.length - l.replace(/^\t*/, '').length)
        }
        if (!isFinite(min) || min === 1) return s
        const shift = min - 1
        return [lines[0]].concat(lines.slice(1).map(l => {
          if (!l.trim()) return l
          const d = l.length - l.replace(/^\t*/, '').length
          return '\t'.repeat(Math.max(1, d - shift)) + l.replace(/^\t*/, '')
        })).join('\n')
      }
      const declCode = [
        ...decls.map(n => emit(n, '')),
        ...hoisted.map(n => normalise(emit(n, '')))
      ].filter(Boolean).join('\n\n')
      if (!script.length) return declCode

      const bodyCode = script.map(n => emit(n, '\t')).filter(Boolean).join('\n')
      if (!bodyCode.trim()) return declCode
      // PHP scripts can do IO, DB, network — declare all needed capabilities
      const scriptFn = 'f+C(DbRead, DbWrite, NetRead, NetSend, FileRead, FileWrite) ' + scriptFnName() + '()\n' + bodyCode
      return [declCode, scriptFn].filter(Boolean).join('\n\n')
    }

    case 'FunctionDecl': {
      const inferred = inferPhpParamTypes(node)
      const params = node.params.map(p => {
        const t = mapType(p.typeHint) || inferred.get(p.name) || 'Tree'
        const name = phpVarToU(p.name)
        let s = `${name}: ${t}`
        if (p.nullable) s = `${name}: ${t} +N`
        return s
      }).join(', ')
      let ret = ''
      if (node.returnType) {
        ret = ` -> ${mapType(node.returnType.type)}`
      } else {
        const inRet = inferReturnType(node)
        if (inRet) ret = ` -> ${inRet}`
      }
      const body = node.body.map(s => emit(s, tab)).filter(Boolean).join('\n')
      // top-level function: same name normalisation, no private prefix
      const _fname = phpVarToU(node.name)
      return `f ${_fname}(${params})${ret}\n${body}`
    }

    case 'ClassDecl': {
      const name = phpClassToU(node.name)
      const parent = node.parent ? ` : ${phpClassToU(node.parent)}` : ''
      // Remember the parent while emitting members so `parent::m()` inside a
      // method can name it; restore afterwards for nested/sibling classes.
      const _prevParent = currentParent
      const _prevClass = currentClass
      const _prevStatics = currentStatics
      currentParent = node.parent ? phpClassToU(node.parent) : ''
      currentClass = name
      // Which of this class's methods are static, so `self::m()` can be
      // emitted as a class call rather than an instance call.
      currentStatics = new Set(
        (node.body || [])
          .filter(m => m && m.type === 'MethodDecl' && (m.mods || []).includes('static'))
          .map(m => m.name))
      const members = node.body.map(m => emit(m, tab)).filter(Boolean).join('\n\n')
      currentParent = _prevParent
      currentClass = _prevClass
      currentStatics = _prevStatics
      return `d ${name}${parent}\n\n${members}`
    }

    case 'MethodDecl': {
      const isStatic = node.mods.includes('static')
      const isPrivate = node.mods.includes('private')
      const mods = isStatic ? '+G' : ''
      const _mname = ((n) => { const _m = new Map([['__construct','init'],['__destruct','destroy'],['__toString','to_string'],['__get','get_prop'],['__set','set_prop'],['__call','call_method'],['__clone','clone_obj'],['__isset','is_set_prop'],['__unset','unset_prop'],['__invoke','invoke_fn'],['__sleep','sleep_fn'],['__wakeup','wakeup_fn'],['__debugInfo','debug_info']]); return _m.get(n) || phpVarToU(n); })(node.name)
      const prefix = ''   // see note: renaming decls but not calls broke both
      const inferred = inferPhpParamTypes(node)
      const params = node.params.map(p => {
        const t = mapType(p.typeHint) || inferred.get(p.name) || 'Tree'
        const name = phpVarToU(p.name)
        // The parser captures parameter defaults; the emitter dropped them, so
        // `groupParts($m, $s, $first = true)` became a 2-parameter function and
        // every 3-argument call was an arity error in the generated C.
        const def = p.default ? ` = ${emitExpr(p.default)}` : ''
        return `${name}: ${t}${def}`
      }).join(', ')
      let ret = ''
      if (node.returnType) {
        ret = ` -> ${mapType(node.returnType.type)}`
      } else {
        const inRet = inferReturnType(node)
        if (inRet) ret = ` -> ${inRet}`
      }
      const body = typeArrayLocals(hoistLocals(
        node.body.map(s => emit(s, tab)).filter(Boolean).join('\n'), tab))
      if (!body) return `${indent}f${mods} ${prefix}${_mname}(${params})${ret}\n${tab}...`
      return `${indent}f${mods} ${prefix}${_mname}(${params})${ret}\n${body}`
    }

    case 'PropertyDecl': {
      const t = mapType(node.typeHint) || 'Tree'
      const isStatic = node.mods.includes('static')
      const isPrivate = node.mods.includes('private')
      const mods = isStatic ? ' +G +M' : ' +M'
      const nm = phpVarToU(node.name)
      const prefix = (isPrivate && !nm.startsWith('_')) ? '_' : ''
      const def = node.value ? ` = ${emitExpr(node.value)}` : ''
      return `${indent}${prefix}${nm}: ${t}${mods}${def}`
    }

    case 'ClassConst': {
      return `${indent}${phpVarToU(node.name)}: Tree -M = ${emitExpr(node.value)}`
    }

    case 'If': {
      // Hoist assignments out of the condition: U has no assignment-expression,
      // so `if (false !== $i = strpos(...))` must become two statements.
      const hoisted = []
      // Walk EVERY child, not a fixed field list: assignments hide in ternary
      // branches, call arguments and index expressions too, and a partial walk
      // left those in place to be rejected as statements-inside-parens.
      const strip = (n) => {
        if (!n || typeof n !== 'object') return n
        if (Array.isArray(n)) return n.map(strip)
        if (n.type === 'Closure' || n.type === 'ArrowFunc') return n
        if (n.type === 'Assign' && n.left &&
            (n.left.type === 'Var' || n.left.type === 'PropertyAccess')) {
          hoisted.push(`${indent}${emitExpr(n.left)} = ${emitExpr(strip(n.right))}`)
          return n.left
        }
        for (const k of Object.keys(n)) {
          if (k === 'type') continue
          const v = n[k]
          if (v && typeof v === 'object') n[k] = strip(v)
        }
        return n
      }
      const test = emitExpr(strip(node.test))
      const body = node.body.map(s => emit(s, tab)).filter(Boolean).join('\n')
      // Hoisting a nested function declaration can empty a guard's body, and a
      // dangling `?` with no block is a syntax error.
      if (!body.trim() && (!node.elseBody || !node.elseBody.length)) {
        return hoisted.concat([`${indent}// ${test} ?  (body hoisted)`]).join('\n')
      }
      let out = hoisted.concat([`${indent}${test} ?`, body]).join('\n')
      if (node.elseBody) {
        const eb = node.elseBody.map(s => emit(s, tab)).filter(Boolean).join('\n')
        out += `\n${indent}:\n${eb}`
      }
      return out
    }
    case 'While': {
      const test = reindent(emitExpr(node.test), indent)
      const body = node.body.map(s => emit(s, tab + '\t')).filter(Boolean).join('\n')
      return `${indent}[1..w].on!(__ => (\n${tab}\t${test} ?\n${body}\n${tab}\t:\n${tab}\t\tr => true\n${tab}))`
    }
    case 'Foreach': {
      const expr = emitExpr(node.expr)
      const val = phpVarToU(node.value)
      const body = node.body.map(s => emit(s, tab)).filter(Boolean).join('\n')
      if (node.key) {
        const key = phpVarToU(node.key)
        return `${indent}${expr}.on((${key}: Tree, ${val}: Tree) => (\n${body}\n${indent}))`
      }
      return `${indent}${expr}.on((${val}: Tree) => (\n${body}\n${indent}))`
    }
    case 'For': {
      const body = node.body.map(s => emit(s, tab + '\t')).filter(Boolean).join('\n')
      if (node.init && node.test && node.update) {
        const init = reindent(emitExpr(node.init), indent)
        const test = emitExpr(node.test)
        const upd = emitExpr(node.update)
        return `${indent}${init}\n${indent}[1..w].on!(__ => (\n${tab}\t${test} ?\n${body}\n${tab}\t\t${upd}\n${tab}\t:\n${tab}\t\tr => true\n${tab}))`
      }
      // for(;;) with no test: still an infinite loop, so it needs .on!
      // and the paren-wrapped body every other loop site uses.
      return `${indent}[1..w].on!(__ => (\n${body}\n${tab}))`
    }
    case 'Return': {
      if (!node.value) return `${indent}r => none`
      const hoisted = []
      const strip = (n) => {
        if (!n || typeof n !== 'object') return n
        if (Array.isArray(n)) return n.map(strip)
        if (n.type === 'Closure' || n.type === 'ArrowFunc') return n
        if (n.type === 'Assign' && n.left &&
            (n.left.type === 'Var' || n.left.type === 'PropertyAccess')) {
          hoisted.push(`${indent}${emitExpr(n.left)} = ${emitExpr(strip(n.right))}`)
          return n.left
        }
        for (const k of Object.keys(n)) {
          if (k === 'type') continue
          const v = n[k]
          if (v && typeof v === 'object') n[k] = strip(v)
        }
        return n
      }
      const val = emitExpr(strip(node.value))
      return hoisted.concat([`${indent}r => ${val}`]).join('\n')
    }

    case 'Echo': {
      const args = node.args.map(emitExpr).join(' + ')
      return `${indent}log(${args})`
    }

    case 'Throw': {
      return `${indent}x ${emitExpr(node.expr)}`
    }

    case 'TryCatch': {
      const tryStmts = node.body.filter(s => s.type !== 'Unknown')
      if (node.catches.length === 0) {
        return tryStmts.map(s => emit(s, indent)).filter(Boolean).join('\n')
      }

      // U attaches a handler to a single expression: `expr x.on(handler)`.
      // There is no block form -- `( stmts ) x.on(...)` is rejected, because
      // statements cannot appear inside a parenthesised expression. So the try
      // body is emitted as ordinary statements and the handler rides on the
      // LAST one, which is the statement whose failure the handler is for in
      // the overwhelmingly common single-risky-call shape.
      const handlers = node.catches.map(cc => {
        const cName = phpVarToU(cc.name || 'err')
        const cType = phpClassToU(cc.type || 'Error')
        const body = (cc.body || []).filter(s => s.type !== 'Unknown')
        if (body.length === 1 && body[0].type === 'Return') {
          return `${tab}(${cName}: ${cType}) => ${emitExpr(body[0].value)}`
        }
        if (body.length === 0) return `${tab}(${cName}: ${cType}) => none`
        const inner = body.map(s => emit(s, tab + '\t')).filter(Boolean).join('\n')
        return `${tab}(${cName}: ${cType}) => (\n${inner}\n${tab})`
      }).join(',\n')

      const lines = tryStmts.map(s => emit(s, indent)).filter(Boolean)
      if (!lines.length) return `${indent}// try block was empty`

      // Attach to the last statement. If it is a bare `r => x`, the handler
      // must sit inside the returned expression, not after the arrow.
      let last = lines[lines.length - 1]
      const rm = last.match(/^(\s*)r => (.*)$/)
      if (rm) {
        last = `${rm[1]}r => ${rm[2]} x.on(\n${handlers}\n${indent})`
      } else {
        last = `${last} x.on(\n${handlers}\n${indent})`
      }
      lines[lines.length - 1] = last
      return lines.join('\n')
    }

    case 'Switch': {
      const expr = emitExpr(node.expr)
      const cases = node.cases.map(c => {
        if (c.type === 'Default') {
          const body = c.body.filter(s => s.type !== 'Break').map(s => emit(s, tab)).join('\n')
          return `${indent}:\n${body}`
        }
        const val = emitExpr(c.value)
        const body = c.body.filter(s => s.type !== 'Break').map(s => emit(s, tab)).join('\n')
        return `${indent}${expr} == ${val} ?\n${body}`
      }).join('\n')
      return `${indent}// switch → conditional chain\n${cases}`
    }

    case 'ExprStmt': {
      const ex = node.expr
      if (ex && ex.type === 'Call') ex._stmt = true
      // [$a, $b] = expr  /  list($a, $b) = expr
      // U has no destructuring form, so bind a temp once and index it. The
      // temp matters: repeating the RHS would call explode() once per target.
      if (ex && ex.type === 'Assign' && ex.left && (
            ex.left.type === 'Array' || ex.left.type === 'ListExpr' ||
            (ex.left.type === 'Call' && ex.left.name === 'list'))) {
        const targets = (ex.left.elements || ex.left.args || [])
          .filter(Boolean).map(a => emitExpr(a))
        if (targets.length) {
          const tmp = '_d' + (destructCounter++)
          const out = [`${indent}${tmp} = ${emitExpr(ex.right)}`]
          targets.forEach((v, i) => out.push(`${indent}${v} = ${tmp}[${i + 1}]`))
          return out.join('\n')
        }
      }
      // ++x / x++ / --x as a statement: the effect IS the statement.
      if (ex && ex.type === 'Unary' && (ex.op === '++' || ex.op === '--')) {
        const tgt = emitExpr(ex.expr)
        return `${indent}${tgt} = ${tgt} ${ex.op[0]} 1`
      }
      const _h = []
      const _strip = (n) => {
        if (!n || typeof n !== 'object') return n
        if (Array.isArray(n)) return n.map(_strip)
        if (n.type === 'Closure' || n.type === 'ArrowFunc') return n
        if (n.type === 'Assign' && n.left &&
            (n.left.type === 'Var' || n.left.type === 'PropertyAccess')) {
          _h.push(`${indent}${emitExpr(n.left)} = ${emitExpr(_strip(n.right))}`)
          return n.left
        }
        for (const k of Object.keys(n)) {
          if (k === 'type' || k === '_stmt') continue
          const v = n[k]
          if (v && typeof v === 'object') n[k] = _strip(v)
        }
        return n
      }
      // Only descend into ARGUMENTS: a top-level assignment statement is fine
      // as-is and must not hoist itself.
      const CALLS = new Set(['Call', 'MethodCall', 'StaticCall'])
      if (ex && CALLS.has(ex.type) && Array.isArray(ex.args)) {
        ex.args = ex.args.map(_strip)
      }
      // Chained assignment: PHP's `$a = $b = $c = $v` assigns right to left and
      // yields a value at each step. U has no assignment-expression, so the
      // chain unrolls into separate statements, innermost first.
      if (ex && ex.type === 'Assign' && ex.op === '=' &&
          ex.right && ex.right.type === 'Assign') {
        const targets = []
        let cur = ex
        while (cur && cur.type === 'Assign' && cur.op === '=') {
          targets.push(cur.left)
          cur = cur.right
        }
        const value = emitExpr(cur)
        const out = []
        let prev = value
        for (let i = targets.length - 1; i >= 0; i--) {
          const t = emitExpr(targets[i])
          out.push(`${indent}${t} = ${prev}`)
          prev = t
        }
        return out.join('\n')
      }
      const _out = emitExpr(ex)
      return _h.concat([`${indent}${_out}`]).join('\n')
    }

    case 'NamespaceBlock': {
      const body = (node.body || []).map(s => emit(s, indent)).filter(Boolean).join('\n\n')
      return body
    }

    case 'Use': case 'Namespace':
      return `${indent}// ${node.type.toLowerCase()} ${node.path}`

    case 'ConstDecl':
      return `${indent}${node.name === '__construct' ? 'init' : node.name} = ${emitExpr(node.value)}`

    case 'DoWhile': {
      // `do { ... } while (false !== $pos = strpos(...))` puts an assignment
      // in the loop test. U has no assignment-expression, so it is hoisted to
      // its own statement immediately BEFORE the test -- which for a do-while
      // is the correct position, since the test runs after the body.
      //
      // An earlier attempt stripped the assignment out of the test but never
      // emitted the hoisted lines, silently deleting it. The lines are emitted
      // here, at the test's own indent.
      const hoisted = []
      const lift = (n) => {
        if (!n || typeof n !== 'object') return n
        if (Array.isArray(n)) return n.map(lift)
        if (n.type === 'Closure' || n.type === 'ArrowFunc') return n
        if (n.type === 'Assign' && n.left &&
            (n.left.type === 'Var' || n.left.type === 'PropertyAccess')) {
          hoisted.push(`${tab}\t${emitExpr(n.left)} = ${emitExpr(lift(n.right))}`)
          return n.left
        }
        for (const k of Object.keys(n)) {
          if (k === 'type') continue
          if (n[k] && typeof n[k] === 'object') n[k] = lift(n[k])
        }
        return n
      }
      node.test = lift(node.test)
      const test = emitExpr(node.test)
      const body = node.body.map(s => emit(s, tab + '\t')).filter(Boolean).join('\n')
      const pre = hoisted.length ? hoisted.join('\n') + '\n' : ''
      return `${indent}[1..w].on!(__ => (\n${body}\n${pre}${tab}\t!(${test}) ?\n${tab}\t\tr => true\n${tab}))`
    }
    case 'Break': return indent + 'r => true'
    case 'Unset': {
      return node.args.map(a => indent + emitExpr(a) + ' = none').join('\n')
    }

    case 'Yield': {
      const val = node.value ? emitExpr(node.value) : 'none'
      return indent + 'w ' + val + '  // yield'
    }

    case 'Continue': return indent + 'r => none'
    case 'Unknown': return ''

    default:
      return `${indent}// TODO: ${node.type}`
  }
}

function emitExpr (node) {
  if (!node) return 'none'

  switch (node.type) {
    case 'Number': return node.value
    case 'String': {
      const raw = node.value || ''
      // PHP interpolated string: "$name has {$arr['key']}" → `{{name}} has {{arr.get("key")}}`
      if ((node.quote === '"' || node.heredoc) && raw.includes('$')) {
        // Convert PHP interpolation to U template
        let result = raw
        // {$var['key']} → {{var.get("key")}}
        result = result.replace(/\{\$(\w+)\['([^']+)'\]\}/g, '{{$1.get("$2")}}')
        result = result.replace(/\{\$(\w+)\["([^"]+)"\]\}/g, '{{$1.get("$2")}}')
        // {$var->prop} → {{var.prop}}
        result = result.replace(/\{\$(\w+)->(\w+)\}/g, '{{$1.$2}}')
        // {$var} → {{var}}
        result = result.replace(/\{\$(\w+)\}/g, '{{$1}}')
        // $var['key'] → {{var.get("key")}}
        result = result.replace(/\$(\w+)\['([^']+)'\]/g, '{{$1.get("$2")}}')
        result = result.replace(/\$(\w+)\["([^"]+)"\]/g, '{{$1.get("$2")}}')
        // $var->prop → {{var.prop}}
        result = result.replace(/\$(\w+)->(\w+)/g, '{{$1.$2}}')
        // $var → {{var}}
        result = result.replace(/\$(\w+)/g, '{{$1}}')
        // $this is `t` in U. The expression emitter knew this; the
        // interpolation path did not, so every interpolated `{$this->x}`
        // produced an undefined `this`.
        result = result.replace(/\{\{this\./g, '{{t.')
        result = result.replace(/\{\{this\}\}/g, '{{t}}')
        // Fix single-char vars
        result = result.replace(/\{\{(\w)\}\}/g, (_, v) => '{{' + v + v + '}}')
        if (result.includes('{{')) {
          if (result.includes('\u0060')) {
            // backtick present: build "lit" + expr + "lit" instead of a template
            const pieces = []
            let rest = result
            const re = /\{\{([^}]+)\}\}/g
            let last = 0, mm
            while ((mm = re.exec(rest)) !== null) {
              if (mm.index > last) pieces.push(JSON.stringify(rest.slice(last, mm.index)))
              pieces.push(mm[1].trim())
              last = mm.index + mm[0].length
            }
            if (last < rest.length) pieces.push(JSON.stringify(rest.slice(last)))
            return pieces.length ? '(' + pieces.join(' + ') + ')' : '""'
          }
          return '\u0060' + result + '\u0060'
        }
      }
      return '"' + raw
        .replace(/\\"/g, '"')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\t/g, '\\t')
        + '"'
    }
    case 'Bool': return node.value ? 'true' : 'false'
    case 'Null': return 'none'
    case 'Var': {
      if (Object.prototype.hasOwnProperty.call(CONST_MAP, node.name)) {
        return CONST_MAP[node.name]
      }
      return phpVarToU(node.name)
    }
    case 'ListExpr': {
      // Marker only: a ListExpr on the LHS is rewritten by the Assign case
      // into a temp plus indexed reads, because U has no destructuring form.
      return '[' + node.args.map(emitExpr).join(', ') + ']'
    }

    case 'Match': {
      // match($x) { 'a' => 1, 'b' => 2, default => 0 }
      //   -> x == 'a' ? 1 ! x == 'b' ? 2 ! 0
      //
      // The arms were joined with a SPACE, producing
      //   `x == 'a' ? 1 x == 'b' ? 2`
      // with no `!` between them -- two ternaries run together, which parses
      // as nothing. Each arm's alternative is the rest of the chain, so they
      // have to be folded from the right.
      //
      // `match (true) { cond => v, ... }` is PHP's if/elseif chain: the
      // subject is literally `true`, so `true == cond` is just `cond`.
      const subj = emitExpr(node.expr)
      const isCondForm = node.expr && node.expr.type === 'Bool' &&
                         String(node.expr.value) === 'true'
      const arms = node.arms.filter(a => a.type !== 'MatchDefault')
      const dflt = node.arms.find(a => a.type === 'MatchDefault')
      let out = dflt ? emitExpr(dflt.value) : 'none'
      for (let i = arms.length - 1; i >= 0; i--) {
        const cond = isCondForm
          ? emitExpr(arms[i].pattern)
          : `${subj} == ${emitExpr(arms[i].pattern)}`
        out = `(${cond} ? ${emitExpr(arms[i].value)} ! ${out})`
      }
      return out
    }

    case 'CommaExpr': {
      return node.exprs.map(emitExpr).join('\n')
    }

    case 'VarVar': {
      // $$name → _vars.get(name) — variable variables use a local map
      return '_vars.get(' + phpVarToU(node.name) + ')'
    }
    case 'This': return 't'

    case 'Assign': {
      // Keyed / appended writes are METHOD CALLS in U, not assignments to a
      // call expression.
      if (node.left && node.left.type === 'Index' && node.op === '=') {
        const obj = emitExpr(node.left.object)
        const val = emitExpr(node.right)
        if (node.left.index === null) return `${obj}.push(${val})`
        if (node.left.index.type === 'String')
          return `${obj}.set("${node.left.index.value}", ${val})`
        if (node.left.index.type === 'Number')
          return `${obj}.set(${parseInt(node.left.index.value) + 1}, ${val})`
        return `${obj}.set(${emitExpr(node.left.index)} + 1, ${val})`
      }
      // list($a, $b) = expr → destructuring
      if (node.left && node.left.type === 'Call' && node.left.name === 'list') {
        const vars = node.left.args.map(a => emitExpr(a))
        const right = emitExpr(node.right)
        const lines = vars.map((v, i) => v + ' = ' + right + '[' + (i+1) + ']')
        return lines.join('\n')
      }
      // `$obj->{$name} = v` is a dynamic property WRITE. Emitting the read
      // form gives `obj.get(name) = v` -- an assignment to a call.
      if (node.left && node.left.type === 'DynamicAccess') {
        const o = emitExpr(node.left.object)
        const k = emitExpr(node.left.property)
        const v = emitExpr(node.right)
        if (node.op === '=') return `${o}.set(${k}, ${v})`
        if (node.op === '.=') return `${o}.set(${k}, ${o}.get(${k}) + ${v})`
        const bop = node.op.slice(0, -1)
        return `${o}.set(${k}, ${o}.get(${k}) ${bop} ${v})`
      }
      const left = emitExpr(node.left)
      const right = emitExpr(node.right)
      if (node.op === '.=') return `${left} = ${left} + ${right}`
      if (node.op === '??=') return `${left} = (${left} != none ? ${left} ! ${right})`
      return `${left} ${node.op} ${right}`
    }

    case 'Binary': {
      const left = emitExpr(node.left)
      const right = emitExpr(node.right)
      if (node.op === '.') return `${left} + ${right}`  // PHP string concat
      if (node.op === '<=>') return `${left}.compare(${right})`
      if (node.op === '===') return `${left} == ${right}`
      if (node.op === '!==') return `${left} != ${right}`
      if (node.op === '&') return `${left}.bit_and(${right})`
      if (node.op === '|') return `${left}.bit_or(${right})`
      if (node.op === '^') return `${left}.bit_xor(${right})`
      if (node.op === '<<') return `${left}.bit_shl(${right})`
      if (node.op === '>>') return `${left}.bit_shr(${right})`
      if (node.op === '&&') return `(${left} ? ${right} ! false)`
      if (node.op === '||') return `(${left} ? true ! ${right})`
      return `${left} ${node.op} ${right}`
    }

    case 'Unary': {
      const inner = emitExpr(node.expr)
      // Only ++ and -- are ever postfix in PHP. Everything else (! ~ - +) is
      // prefix regardless of what the parser recorded, and emitting those
      // suffixed produces `rows!` / `E_DEPRECATED~`, which parse as nothing.
      if (node.op === '++' || node.op === '--') {
        // U has no increment operator. In expression position the value is the
        // pre-increment value; the bump is dropped.
        return node.prefix ? `(${inner} ${node.op[0]} 1)` : inner
      }
      if (node.op === '~') return `${inner}.bit_not()`
      // PHP `!$var` where $var is not boolean: U needs an explicit boolean test.
      // `!$text` → `text == none` (PHP falsy covers null, 0, "", false, [])
      // Keep `!` for already-boolean expressions (comparisons, function calls to bool funcs)
      if (node.op === '!' && node.expr) {
        const et = node.expr.type
        if (et === 'Var' || et === 'PropertyAccess' || et === 'MethodCall' ||
            et === 'ArrayAccess' || et === 'StaticCall') {
          // Emit as explicit == none test for U's type checker
          return `(${inner} == none)`
        }
      }
      return `${node.op}${inner}`
    }

    case 'Ternary':
      return `${emitExpr(node.test)} ? ${emitExpr(node.consequent)} : ${emitExpr(node.alternate)}`

    case 'NullCoalesce': {
      const _l = emitExpr(node.left)
      return `(${_l} != none ? ${_l} : ${emitExpr(node.right)})`
    }

    case 'PropertyAccess': {
      const obj = emitExpr(node.object)
      return `${obj}.${phpVarToU(node.property)}`
    }

    case 'MethodCall': {
      const obj = emitExpr(node.object)
      const args = node.args.map(emitExpr).join(', ')
      return `${obj}.${node.method}(${args})`
    }

    case 'StaticCall': {
      const cls = typeof node.class === 'string' ? phpClassToU(node.class)
        : node.class.type === 'Var' ? phpClassToU(node.class.name)
        : emitExpr(node.class)
      // StaticAccess normalised self/static to `t`; StaticCall never did, so
      // `self::b()` emitted a call on an undefined name `self` -- 2,863
      // occurrences across the corpus, the single largest undefined symbol.
      let cls2 = (cls === 'self' || cls === 'static' || cls === 'this') ? 't' : cls
      // `parent::m()` has no U spelling -- U calls the parent by NAME. The
      // emitter tracks the enclosing class's parent so the call resolves.
      if (cls2 === 'parent') cls2 = currentParent || 'Tree'
      // A STATIC method must be called on the class, not on `t`: codegen
      // passes the receiver as an implicit self argument, and a +G function
      // has no such parameter ("too many arguments" in the generated C).
      if (cls2 === 't' && currentClass && currentStatics.has(node.method)) {
        cls2 = currentClass
      }
      const args = node.args.map(emitExpr).join(', ')
      return `${cls2}.${node.method}(${args})`
    }

    case 'StaticAccess': {
      // `Foo::class` is PHP's class-NAME literal, not a member read. Emitting
      // `Foo.class` made the class a value in expression position, and every
      // `class_exists(Foo::class)` line became an undefined-name error.
      if (node.property === 'class') {
        let cn = typeof node.class === 'string' ? phpClassToU(node.class)
          : emitExpr(node.class)
        if (cn === 'self' || cn === 'static' || cn === 'this') cn = 't'
        if (cn === 'parent') cn = currentParent || 'Tree'
        return JSON.stringify(cn)
      }
      let cls = typeof node.class === 'string' ? phpClassToU(node.class)
        : emitExpr(node.class)
      if (cls === 'self' || cls === 'static' || cls === 'this') cls = 't'
      if (cls === 'parent') cls = currentParent || 'Tree'
      let prop = node.property
      if (prop.startsWith('$')) prop = prop.slice(1)
      return `${cls}.${prop}`
    }

    case 'Call': {
      // substr/mb_substr: PHP (offset, length) → U .slice(offset+1, offset+length+1)
      if (node.name === 'substr' || node.name === 'mb_substr') {
        const s = emitExpr(node.args[0])
        const offset = node.args[1] ? emitExpr(node.args[1]) : '0'
        if (node.args.length >= 3) {
          const len = emitExpr(node.args[2])
          return `${s}.slice(${offset} + 1, ${offset} + ${len} + 1)`
        }
        return `${s}.slice(${offset} + 1)`
      }
      // array_slice: PHP (arr, offset, length) → U arr.slice(offset+1, offset+length+1)
      if (node.name === 'array_slice') {
        const arr = emitExpr(node.args[0])
        const offset = node.args[1] ? emitExpr(node.args[1]) : '0'
        if (node.args.length >= 3) {
          const len = emitExpr(node.args[2])
          return `${arr}.slice(${offset} + 1, ${offset} + ${len} + 1)`
        }
        return `${arr}.slice(${offset} + 1)`
      }
      // strpos/mb_strpos: keep 0-based return value
      if (node.name === 'strpos' || node.name === 'mb_strpos' || node.name === 'strrpos') {
        return `${emitExpr(node.args[0])}.find(${emitExpr(node.args[1])})`
      }
      const mapped = FUNC_MAP[node.name]
      if (mapped) {
        // Custom handlers for complex PHP functions
        if (mapped.custom) {
          switch (node.name) {
            case 'compact': {
              // compact('a', 'b', 'c') → { "a": aa, "b": bb, "c": cc }
              const pairs = node.args.map(a => {
                const name = a.type === 'String' ? a.value : emitExpr(a)
                const varName = phpVarToU(name.replace(/"/g, ''))
                return `"${name.replace(/"/g, '')}": ${varName}`
              }).join(', ')
              return `{ ${pairs} }`
            }
            case 'extract': {
              const arg = emitExpr(node.args[0])
              return '/* extract(' + arg + ') */'
            }
            case 'array_combine': {
              return 'Map.from_keys_values(' + emitExpr(node.args[0]) + ', ' + emitExpr(node.args[1]) + ')'
            }
            case 'call_user_func': {
              const fn2 = emitExpr(node.args[0])
              const ca = node.args.slice(1).map(emitExpr).join(', ')
              return fn2 + '(' + ca + ')'
            }
            case 'call_user_func_array': {
              if (node.args[0] && node.args[0].type === 'Array' && node.args[0].elements && node.args[0].elements.length === 2) {
                const obj2 = emitExpr(node.args[0].elements[0])
                const meth = node.args[0].elements[1].type === 'String' ? node.args[0].elements[1].value : emitExpr(node.args[0].elements[1])
                const ca2 = node.args.length > 1 ? emitExpr(node.args[1]) : ''
                return obj2 + '.' + meth + '(' + ca2 + ')'
              }
              return emitExpr(node.args[0]) + '(' + (node.args.length > 1 ? emitExpr(node.args[1]) : '') + ')'
            }
            case 'define': {
              return emitExpr(node.args[0]) + ' = ' + emitExpr(node.args[1])
            }
            case 'number_format': {
              return emitExpr(node.args[0]) + '.format(' + (node.args[1] ? emitExpr(node.args[1]) : '0') + ')'
            }
            case 'preg_match': {
              // preg_match('/pattern/flags', $str, $matches)
              const patternArg = node.args[0]
              const strArg = node.args[1]
              const matchArg = node.args[2]
              const { pattern, flags } = parseRegexLiteral(patternArg)
              const str = emitExpr(strArg)
              if (matchArg) {
                const m = emitExpr(matchArg)
                // only bind when this call IS the whole statement
                if (node._stmt) return `${m} = ${uRegex(pattern, flags)}.match(${str})`
                return `${uRegex(pattern, flags)}.test(${str})`
              }
              return `${uRegex(pattern, flags)}.test(${str})`
            }
            case 'preg_match_all': {
              const patternArg = node.args[0]
              const strArg = node.args[1]
              const matchArg = node.args[2]
              const { pattern, flags } = parseRegexLiteral(patternArg)
              const str = emitExpr(strArg)
              if (matchArg) {
                const m = emitExpr(matchArg)
                return `${m} = ${uRegex(pattern, flags)}.match_all(${str})`
              }
              return `${uRegex(pattern, flags)}.match_all(${str})`
            }
            case 'preg_replace': {
              // preg_replace('/pattern/', $replacement, $subject)
              const patternArg = node.args[0]
              const replArg = node.args[1]
              const subjectArg = node.args[2]
              const { pattern, flags } = parseRegexLiteral(patternArg)
              return `${emitExpr(subjectArg)}.replace(${uRegex(pattern, flags)}, ${emitExpr(replArg)})`
            }
            case 'preg_split': {
              const patternArg = node.args[0]
              const strArg = node.args[1]
              const { pattern, flags } = parseRegexLiteral(patternArg)
              return `${emitExpr(strArg)}.split(${uRegex(pattern, flags)})`
            }
            case 'sprintf': {
              // sprintf("Hello %s, you are %d", $name, $age)
              // → `Hello {{name}}, you are {{age}}`
              if (node.args.length > 0 && node.args[0].type === 'String') {
                let fmt = node.args[0].value
                let argIdx = 1
                fmt = fmt.replace(/%[sdfu%]/g, (m) => {
                  if (m === '%%') return '%'
                  if (argIdx < node.args.length) {
                    return '{{' + emitExpr(node.args[argIdx++]) + '}}'
                  }
                  return m
                })
                return '`' + fmt + '`'
              }
              return `/* sprintf */ ${node.args.map(emitExpr).join(', ')}`
            }
          }
        }
        const args = (mapped.reorder || node.args.map((_, i) => i)).map(i => emitExpr(node.args[i]))
        if (mapped.method) return `${args[0]}${mapped.u}(${args.slice(1).join(', ')})`
        if (mapped.func) return `${mapped.u}(${args.join(', ')})`
        if (mapped.postfix) return `${args[0]} ${mapped.u}`
        if (mapped.binary) return `${args[0]} ${mapped.u} ${args[1]}`
        if (mapped.comment) return 'none'  // never emit // into an expression
      }
      const args = node.args.map(emitExpr).join(', ')
      return `${node.name === '__construct' ? 'init' : node.name}(${args})`
    }

    case 'New': {
      // `new self(...)` / `new static(...)`: the class name is in node.name
      // here, and was used verbatim, so `self` reached the output as a call to
      // an undefined name.
      if (['self', 'static', 'this'].includes(node.name)) {
        const args0 = (node.args || []).map(emitExpr).join(', ')
        return `${currentClass || 'Tree'}(${args0})`
      }
      const name = phpClassToU(node.name)
      const args = node.args.map(emitExpr).join(', ')
      return `${name}(${args})`
    }

    case 'CallExpr': {
      // Calling the result of an expression: ($this->handler)(a, b)
      return `${emitExpr(node.callee)}(${(node.args || []).map(emitExpr).join(', ')})`
    }

    case 'Index': {
      const obj = emitExpr(node.object)
      if (node.index === null) return `${obj}.push`
      const idx = emitExpr(node.index)
      // PHP array access → map.get() for string keys
      if (node.index.type === 'String') return `${obj}.get("${node.index.value}")`
      // U is 1-based: arr[0] → arr[1], arr[i] → arr[i + 1]
      if (node.index.type === 'Number') {
        const val = parseInt(node.index.value)
        // Negative index: arr[-1] → arr[arr.length], arr[-2] → arr[arr.length - 1]
        if (val < 0) {
          if (val === -1) return `${obj}[${obj}.length]`
          return `${obj}[${obj}.length - ${-val - 1}]`
        }
        return `${obj}[${val + 1}]`
      }
      // Negative unary: arr[-$i] → arr[obj.length - $i + 1]
      if (node.index.type === 'UnaryOp' && node.index.op === '-') {
        return `${obj}[${obj}.length - ${emitExpr(node.index.expr)} + 1]`
      }
      return `${obj}[${idx} + 1]`
    }

    case 'Array': {
      const isMap = node.elements.some(e => e.type === 'KeyValue')
      if (isMap) {
        const pairs = node.elements.map(e => {
          if (e.type === 'KeyValue') return `${emitExpr(e.key)}: ${emitExpr(e.value)}`
          return emitExpr(e)
        }).join(', ')
        return `{ ${pairs} }`
      }
      return node.elements.length === 0 ? '{}' : `{${node.elements.map(emitExpr).join(', ')}}`
    }

    case 'Closure': {
      const params = node.params.map(p => phpVarToU(p.name) + ': Tree').join(', ')
      if (node.body.length === 1 && node.body[0].type === 'Return') {
        return `(${params}) => ${emitExpr(node.body[0].value)}`
      }
      const _ci = currentIndent
      const body = typeArrayLocals(hoistLocals(
        node.body.map(s => emit(s, _ci + '\t')).filter(Boolean).join('\n'),
        _ci + '\t'))
      currentIndent = _ci
      return `(${params}) => (\n${body}\n${_ci})`
    }

    case 'Isset': {
      return node.args.map(a => `${emitExpr(a)} != none`).join(' ? ')
    }

    case 'Empty': {
      const arg = emitExpr(node.args[0])
      return `(${arg} == none ? true ! ${arg}.len == 0)`
    }

    case 'Cast': {
      const expr = emitExpr(node.expr)
      const castMap = { 'int': '.__int__()', 'integer': '.__int__()', 'float': '.__float__()',
        'double': '.__float__()', 'string': '.__string__()', 'bool': '.__bool__()',
        'boolean': '.__bool__()', 'array': '' }
      const suffix = castMap[node.castType] || ''
      return suffix ? expr + suffix : expr
    }

    case 'Clone': {
      // PHP's `clone $x` is a shallow copy; U spells that `~x`.
      return '~' + emitExpr(node.expr)
    }

    case 'DynamicAccess': {
      // $obj->{'prop'} → obj.get(prop)
      return emitExpr(node.object) + '.get(' + emitExpr(node.property) + ')'
    }

    case 'DynamicCall': {
      // $obj->{$m}(a, b) — the method name is only known at run time. PHP
      // routes an unresolved call through __call, which this transpiler maps
      // to call_method, so the same convention is used here.
      const args = (node.args || []).map(emitExpr).join(', ')
      return emitExpr(node.object) + '.call_method(' + emitExpr(node.method) +
             ', {' + args + '})'
    }

    case 'InstanceOf': {
      // `$x instanceof self` — self/static are not class names in U.
      let icls = node.class
      if (['self', 'static', 'this'].includes(icls)) icls = currentClass || 'Tree'
      else if (icls === 'parent') icls = currentParent || 'Tree'
      else icls = phpClassToU(icls)
      return emitExpr(node.left) + ' :: ' + icls
    }

    case 'ArrowFunc': {
      const params = node.params.map(p => phpVarToU(p.name) + ': Tree').join(', ')
      return '(' + params + ') => ' + emitExpr(node.body)
    }

    default:
      return `/* TODO: ${node.type} */`
  }
}

function addSourceComments(code, filename) {
  // Add // @source filename:line comments to help map back
  if (!filename) return code
  const lines = code.split('\n')
  return lines.map((line, i) => {
    if (line.trim() && !line.trim().startsWith('//')) {
      return line + '  // @source ' + filename + ':' + (i + 1)
    }
    return line
  }).join('\n')
}

function convertViewTemplate (source) {
  // PHP view template: mixed HTML + <?php ?> — convert to html template literal
  // Replace <?php echo $var ?> with {{var}}
  // Replace <?= $var ?> with {{var}}  
  // Replace <?php code ?> with inline U code
  let result = source
  // Short echo tags: <?= expr ?>
  result = result.replace(/<\?=\s*(.+?)\s*\?>/g, (_, expr) => {
    const cleaned = expr.replace(/\$/g, '').replace(/->/g, '.').replace(/::/g, '.').trim()
    return '{{' + cleaned + '}}'
  })
  // Full echo: <?php echo expr ?>
  result = result.replace(/<\?php\s+echo\s+(.+?)\s*;?\s*\?>/g, (_, expr) => {
    const cleaned = expr.replace(/\$/g, '').replace(/->/g, '.').replace(/::/g, '.').trim()
    return '{{' + cleaned + '}}'
  })
  // Other PHP blocks: <?php code ?> — comment them
  result = result.replace(/<\?php\s+(.+?)\s*\?>/gs, (_, code) => {
    return '/* ' + code.replace(/\*\//g, '* /').slice(0, 60) + ' */'
  })
  // Strip remaining <?php and ?>
  result = result.replace(/<\?php/g, '').replace(/\?>/g, '')
  return 'html`' + result.trim() + '`'
}

let destructCounter = 1
let currentFilename = ''
let currentParent = ''
let currentClass = ''
let currentStatics = new Set()

function scriptFnName () {
  // One per FILE: `_file_main` in every file collided in project builds.
  const base = String(currentFilename || 'file')
    .replace(/\.php$/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return '_script_' + (base || 'file')
}
let currentIndent = ''

// ── Mutability pass ──────────────────────────────────────────────
// Detects variables assigned more than once and adds +M to their
// first assignment. U variables are immutable by default; PHP
// variables are always mutable. This pass bridges the gap.
function addMutability (uCode) {
  const lines = uCode.split('\n')
  const SKIP = new Set(['r', 'f', 'd', 'e', 'x', 't', 'w', 'none', 'true', 'false'])
  const firstAssign = {}   // name → { line, indent }
  const assignCount = {}   // name → count
  // Track the base indent of the current function body
  let funcBodyIndent = ''

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart()
    if (!trimmed || trimmed.startsWith('//')) continue

    // Track function body indent
    if (trimmed.startsWith('f ') || trimmed.startsWith('f+')) {
      // Next line's indent is the function body indent
      if (i + 1 < lines.length) {
        const next = lines[i + 1]
        const m2 = next.match(/^(\t+)/)
        if (m2) funcBodyIndent = m2[1]
      }
    }

    // Match: name = value  (not == or !=)
    const m = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s(?!=)/)
    if (!m) {
      // Also match typed: name: Type +M = value
      const tm = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:/)
      if (tm && !SKIP.has(tm[1])) {
        const name = tm[1]
        assignCount[name] = (assignCount[name] || 0) + 1
        if (firstAssign[name] === undefined) {
          firstAssign[name] = { line: i, indent: lines[i].match(/^(\s*)/)[1] }
        }
      }
      // Standalone name inside .on! → loop counter increment
      const incr = trimmed.match(/^\t*([a-zA-Z_][a-zA-Z0-9_]*)$/)
      if (incr && !SKIP.has(incr[1]) && firstAssign[incr[1]] !== undefined) {
        assignCount[incr[1]] = (assignCount[incr[1]] || 1) + 1
      }
      continue
    }
    const name = m[1]
    if (SKIP.has(name)) continue

    const lineIndent = lines[i].match(/^(\s*)/)[1]
    assignCount[name] = (assignCount[name] || 0) + 1
    if (firstAssign[name] === undefined) {
      firstAssign[name] = { line: i, indent: lineIndent }
    }
  }

  // Track which lines need a hoisted declaration before them
  const hoistBefore = {}  // line index → [{name, ty}]

  for (const name of Object.keys(firstAssign)) {
    if ((assignCount[name] || 0) < 2) continue
    const { line: idx, indent } = firstAssign[name]
    const line = lines[idx]
    const trimmed = line.trimStart()

    // Skip if already has type annotation from transpiler
    if (trimmed.match(/^[a-zA-Z_]\w*\s*:.*\+M/)) continue

    const eq = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s(.*)/)
    if (!eq) continue
    const val = eq[2].trim()

    let ty = _inferType(val)

    // Check if first assignment is inside a conditional (deeper indent)
    if (funcBodyIndent && indent.length > funcBodyIndent.length) {
      // Variable first assigned inside a branch — need to hoist
      // Find the conditional line (the ? line before this)
      for (let j = idx - 1; j >= 0; j--) {
        const jt = lines[j].trimStart()
        const ji = lines[j].match(/^(\s*)/)[1]
        if (ji.length < indent.length && (jt.endsWith('?') || jt.endsWith('{'))) {
          // Hoist a declaration before this conditional
          if (!hoistBefore[j]) hoistBefore[j] = []
          hoistBefore[j].push({ name, ty })
          break
        }
      }
    } else {
      // Normal case: annotate the first assignment in place
      lines[idx] = indent + name + ': ' + ty + ' +M = ' + val
    }
  }

  // Insert hoisted declarations
  if (Object.keys(hoistBefore).length > 0) {
    const result = []
    for (let i = 0; i < lines.length; i++) {
      if (hoistBefore[i]) {
        const indent = funcBodyIndent || '\t'
        for (const { name, ty } of hoistBefore[i]) {
          // Default value: type-appropriate zero. PHP vars start as null
          // but U's type checker is strict about +N, so use typed zeros.
          const def = ty === 'S' ? '""' : ty === 'I' ? '0' : ty === 'L' ? 'false' : ty === 'R' ? '0.0' : '{}'
          result.push(indent + name + ': ' + ty + ' +M = ' + def)
        }
      }
      result.push(lines[i])
    }
    return result.join('\n')
  }

  return lines.join('\n')
}

function _inferType (val) {
  if (/^-?\d+$/.test(val)) return 'I'
  if (/^-?\d+\.\d+$/.test(val)) return 'R'
  if (/^"/.test(val)) return 'S'
  if (/^(true|false)$/.test(val)) return 'L'
  if (/^\[/.test(val)) return '[Tree]'
  if (/^\{/.test(val)) return '{S: Tree}'
  if (/\+\s*"/.test(val) || /"\s*\+/.test(val)) return 'S'
  if (/\.dirname\(|\.trim\(|\.lower\(|\.upper\(|\.slice\(/.test(val)) return 'S'
  if (/^[A-Z_]+\s*\+/.test(val)) return 'S'
  return 'Tree'
}

function convertPHP (source, filename) {
  destructCounter = 1
  currentFilename = filename || ''
  const lexer = typeof require !== 'undefined' ? require('./php-lexer') : window.PhpLexer
  const parser = typeof require !== 'undefined' ? require('./php-parser') : window.PhpParser
  const messages = []

  // Detect view templates (files that are primarily HTML with embedded PHP)
  const trimmed = source.trim()
  const isView = (
    (trimmed.startsWith('<') && !trimmed.startsWith('<?php')) ||
    (trimmed.startsWith('<?php') && trimmed.indexOf('?>') > 0 && trimmed.indexOf('?>') < 100 && 
     trimmed.indexOf('<', trimmed.indexOf('?>')) > 0)
  )
  if (isView) {
    try {
      const code = convertViewTemplate(source)
      return { code, messages }
    } catch (e) {
      // Fall through to normal parsing
    }
  }

  try {
    const tokens = lexer.tokenize(source)
    const ast = parser.parse(tokens)
    const raw = emit(ast, '')
    const code = addMutability(raw.trim())
    // Build source map from AST line numbers
    const sourceMap = buildSourceMap(ast, code)
    return { code, messages, sourceMap, filename: filename || '' }
  } catch (e) {
    messages.push({ line: 0, text: 'Parse error: ' + e.message, type: 'err' })
    return { code: '// Parse error\n// ' + e.message, messages }
  }
}

exports.convertPHP = convertPHP
exports.emit = emit
exports.mapType = mapType
exports.FUNC_MAP = FUNC_MAP

})(typeof module !== 'undefined' ? module.exports : (window.PhpToU = {}))
