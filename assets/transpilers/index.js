/* transpilers/index.js — Unified entry point for all source-to-U transpilers.
 *
 * Each transpiler follows the same API:
 *   convert(source: string) → { code: string, messages: Array }
 *
 * Messages: [{ line: number, text: string, type: 'err'|'warn'|'info' }]
 *
 * All transpilers map stdlib calls to U equivalents so that transpiled
 * code automatically gets U's performance optimizations:
 *   - json_encode/json.dumps/JSON.stringify → JSON.encode (parallel)
 *   - string concatenation → rope nodes (O(1) concat)
 *   - dicts/arrays/objects → SIMD Swiss-table maps
 *   - all allocations → per-request arena (bulk free)
 */

;(function (exports) {
'use strict'

// ── PHP-to-U (lexer + parser + codegen) ──────────────────────────
if (typeof require !== 'undefined') {
  try { var php = require('./php-to-u'); exports.convertPHP = php.convertPHP } catch (e) {}
} else if (typeof window !== 'undefined' && window.PhpToU) {
  exports.convertPHP = window.PhpToU.convertPHP
}

// ── Python-to-U (lexer + parser + codegen) ───────────────────────
if (typeof require !== 'undefined') {
  try { var py = require('./py-to-u'); exports.convertPython = py.convertPython } catch (e) {}
} else if (typeof window !== 'undefined' && window.PyToU) {
  exports.convertPython = window.PyToU.convertPython
}

// ── JS/TS-to-U (tokenizer + emitter) ────────────────────────────
if (typeof require !== 'undefined') {
  try {
    var js = require('./js-to-u')
    exports.convertJS = js.convertJS
    exports.convertTS = js.convertTS
  } catch (e) {}
} else if (typeof window !== 'undefined') {
  if (window.JsToU) {
    exports.convertJS = window.JsToU.convertJS
    exports.convertTS = window.JsToU.convertTS
  }
}

// ── Backward compat aliases ──────────────────────────────────────
if (exports.convertPython) exports.convertPy = exports.convertPython

exports.languages = {
  php:        { name: 'PHP',        ext: '.php',  convert: 'convertPHP',    files: ['php-lexer.js', 'php-parser.js', 'php-to-u.js'] },
  python:     { name: 'Python',     ext: '.py',   convert: 'convertPython', files: ['py-lexer.js', 'py-parser.js', 'py-to-u.js'] },
  javascript: { name: 'JavaScript', ext: '.js',   convert: 'convertJS',     files: ['js-to-u.js'] },
  typescript: { name: 'TypeScript', ext: '.ts',   convert: 'convertTS',     files: ['js-to-u.js'] },
}

// ── Auto-detect language from source ─────────────────────────────
exports.detectLanguage = function (source) {
  var trimmed = source.trim()
  if (trimmed.startsWith('<?php') || trimmed.startsWith('<?=')) return 'php'
  if (/^(import|from)\s+\w/.test(trimmed) && /\bdef\s+\w/.test(trimmed)) return 'python'
  if (/^(import|from)\s+\w/.test(trimmed) && /:\s*(string|number|boolean|void|any|unknown)/.test(trimmed)) return 'typescript'
  if (/^(import|from|export|const|let|var|function|class)\b/.test(trimmed)) return 'javascript'
  if (/\bclass\s+\w+.*:\s*$/.test(trimmed.split('\n')[0]) || /\bdef\s+\w+\s*\(/.test(trimmed)) return 'python'
  if (/\$\w+\s*=/.test(trimmed) || /function\s+\w+\s*\(/.test(trimmed) && /\$/.test(trimmed)) return 'php'
  return 'javascript'  // default
}

// ── Convert with auto-detection ──────────────────────────────────
exports.convert = function (source, lang) {
  if (!lang) lang = exports.detectLanguage(source)
  var info = exports.languages[lang]
  if (!info) return { code: '// Unknown language: ' + lang, messages: [{ line: 0, text: 'Unknown language', type: 'err' }] }
  var fn = exports[info.convert]
  if (!fn) return { code: '// Transpiler not loaded for ' + lang, messages: [{ line: 0, text: 'Transpiler not loaded', type: 'err' }] }
  return fn(source)
}

})(typeof module !== 'undefined' ? module.exports : (window.Transpilers = {}))
