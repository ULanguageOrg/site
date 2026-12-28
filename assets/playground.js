/* Playground wiring: translate -> U -> C, with sharing.
 *
 * Pyodide is loaded LAZILY, on the first Compile. It is ~10MB, and most
 * visitors read before they compile -- paying that on page load would make the
 * page feel broken to everyone in order to help the few who press the button.
 */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var srcEl = $('#src'), uOut = $('#uOut'), cOut = $('#cOut'), st = $('#status');
  var lang = 'typescript', pyodide = null, loading = null;
  var lastSourceMap = null;  // captured from transpiler result
  var lastMessages = [];     // transpiler messages [{line, text, type}]
  var lastUDocFacts = [];    // UDoc facts mapped back to source lines
  var lastCompilerDiags = []; // parsed compiler diagnostics [{line, severity, message, suggestion, code}]

  /* ── Diagnostic parser: extract structured info from compiler error strings ── */
  function parseCompilerDiags(errors, warnings) {
    var diags = [];
    function parseLine(raw, defaultSev) {
      // Format: "input.u:LINE: error: MESSAGE\n      CODE\n      ^~~"
      // or:    "input.u:LINE: warning: MESSAGE\n      CODE\n      ^"
      var lines = raw.split('\n');
      var first = lines[0];
      var m = first.match(/^(?:input\.u|[^:]+):(\d+):\s*(error|warning|notice|suggestion):\s*(.*)$/);
      if (!m) {
        // Fallback: try to extract line number
        var lm = first.match(/:(\d+):/);
        diags.push({
          line: lm ? parseInt(lm[1]) : 0,
          severity: defaultSev,
          message: first.replace(/^[^:]+:\d+:\s*/, ''),
          code: lines.length > 1 ? lines.slice(1).join('\n').replace(/^\s+/, '') : '',
          suggestion: ''
        });
        return;
      }
      var lineNum = parseInt(m[1]);
      var severity = m[2];
      var message = m[3];
      var code = '';
      var pointer = '';

      // Extract the code snippet and pointer from remaining lines
      for (var i = 1; i < lines.length; i++) {
        var ln = lines[i];
        if (ln.match(/^\s+\^/)) {
          pointer = ln;
        } else if (ln.trim()) {
          code = ln.replace(/^\s{4,}/, '');
        }
      }

      // Generate suggestion based on common error patterns
      var suggestion = inferSuggestion(message, code);

      diags.push({
        line: lineNum,
        severity: severity,
        message: message,
        code: code,
        pointer: pointer,
        suggestion: suggestion
      });
    }

    (errors || []).forEach(function(e) { parseLine(typeof e === 'string' ? e : (e.message || JSON.stringify(e)), 'error'); });
    (warnings || []).forEach(function(w) { parseLine(typeof w === 'string' ? w : (w.message || JSON.stringify(w)), 'warning'); });
    return diags;
  }

  function inferSuggestion(message, code) {
    // Pattern-match common errors to actionable suggestions
    if (message.match(/return type.*expects (\w+), got (\w+)/)) {
      var parts = message.match(/expects (\w+), got (\w+)/);
      return 'Change the return type to -> ' + parts[2] + ', or convert the value to ' + parts[1];
    }
    if (message.match(/has no return type but returns a value of type (\w+)/)) {
      var t = message.match(/of type (\w+)/)[1];
      return 'Add -> ' + t + ' to the function signature';
    }
    if (message.match(/is not defined/)) {
      var name = message.match(/'([^']+)' is not defined/);
      if (name) return 'Check the spelling of \'' + name[1] + '\', or define it before this line';
    }
    if (message.match(/single letter/)) {
      return 'Rename to at least two characters (e.g. x → xx, i → idx)';
    }
    if (message.match(/functions are defined with f/)) {
      return 'Replace def/function with f';
    }
    if (message.match(/parameter expects (\w+), got (\w+)/)) {
      var pt = message.match(/expects (\w+), got (\w+)/);
      return 'Change the value to match type ' + pt[1] + ', or change the type annotation to ' + pt[2];
    }
    if (message.match(/cannot assign none to non-nullable/)) {
      return 'The function returns nothing — either add a return value, or make the variable nullable with ?';
    }
    if (message.match(/capability.*\+C/i)) {
      return 'Add +C(...) to the function signature to declare this capability';
    }
    return '';
  }

  /* ── Map U line numbers back to source lines via sourceMap ── */
  function uLineToSrcLine(uLine) {
    if (!lastSourceMap || !lastSourceMap.length) return 0;
    // sourceMap entries: {outLine, srcLine} or just numbers
    for (var i = 0; i < lastSourceMap.length; i++) {
      var entry = lastSourceMap[i];
      var oLine = entry.outLine || (i + 1);
      var sLine = entry.srcLine || entry;
      if (typeof entry === 'number') {
        if (i + 1 === uLine) return entry;
      } else if (oLine === uLine) {
        return sLine;
      }
    }
    // Fallback: try closest
    var best = 0, bestDist = 999;
    for (var j = 0; j < lastSourceMap.length; j++) {
      var e = lastSourceMap[j];
      var ol = e.outLine || (j + 1);
      var sl = e.srcLine || e;
      if (typeof e === 'number') { ol = j + 1; sl = e; }
      var d = Math.abs(ol - uLine);
      if (d < bestDist) { bestDist = d; best = sl; }
    }
    return bestDist <= 3 ? best : 0;
  }

  /* Every sample must COMPILE. U rejects single-letter names, so the source
     samples use names that survive translation -- `fib(n)` would translate to
     `f fib(n: I)` and fail on the very first Compile, which is a poor
     introduction to a language whose point is catching that sort of thing. */
  var SAMPLES = {
    u: 'f greet(name: S) -> S\n\tr => "Hello, " + name + "!"\n\n' +
       'f fib(term: I) -> I\n\tterm < 2 ? term\n\tr => fib(term - 1) + fib(term - 2)\n',
    javascript: 'function greet(name) {\n  return "Hello, " + name + "!";\n}\n\n' +
       'function fib(term) {\n  if (term < 2) return term;\n  return fib(term - 1) + fib(term - 2);\n}\n',
    typescript: 'function greet(name: string): string {\n  return "Hello, " + name + "!";\n}\n\n' +
       'function addUp(first: number, second: number): number {\n  return first + second;\n}\n',
    python: 'def greet(name: str) -> str:\n    return "Hello, " + name + "!"\n\n' +
       'def fib(term: int) -> int:\n    if term < 2:\n        return term\n    return fib(term - 1) + fib(term - 2)\n',
    php: '<?php\nfunction greet(string $name): string {\n    return "Hello, " . $name . "!";\n}\n\n' +
       'function fib(int $term): int {\n    if ($term < 2) return $term;\n    return fib($term - 1) + fib($term - 2);\n}\n'
  };

  function show(kind, title, items) {
    st.className = 'pl-status pl-show pl-' + kind;
    st.innerHTML = '<strong>' + title + '</strong>' +
      (items && items.length
        ? '<ul>' + items.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>'
        : '');
  }
  function hide() { st.className = 'pl-status'; }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---- translate: source language -> U ---- */
  function toU() {
    var src = srcEl.value;
    if (lang === 'u') {
      // Syntax-highlight directly
      if (typeof UDoc !== 'undefined') {
        uOut.innerHTML = UDoc.highlight(src);
      } else {
        uOut.textContent = src;
      }
      return src;
    }
    try {
      var res = (lang === 'python') ? convertPy(src)
              : (lang === 'php') ? (typeof convertPHP !== 'undefined' ? convertPHP(src) : {code: '// PHP transpiler not loaded', messages: []})
              : (lang === 'typescript') ? convertTS(src)
              : convertJS(src);
      var out = (res && res.code) || '';
      var notes = (res && res.messages) || [];
      lastSourceMap = (res && res.sourceMap) || null;
      lastMessages = notes;
      // Syntax-highlight the U output
      if (typeof UDoc !== 'undefined' && out) {
        uOut.innerHTML = UDoc.highlight(out);
      } else {
        uOut.textContent = out;
      }
      if (notes.length) show('warn', 'Translation notes:', notes.map(function (m) {
        return typeof m === 'string' ? m : (m.message || JSON.stringify(m));
      }));
      // Update line annotations (errors/warnings mapped to source)
      updateAnnotations();
      // Auto-generate docblocks if checkbox is on
      var dbCheck = document.getElementById('docblockCheck');
      if (dbCheck && dbCheck.checked && typeof UDoc !== 'undefined' && out) {
        var docLang = document.getElementById('udocLang');
        var dl = docLang ? docLang.value : 'en';
        var annotated = generateDocblocks(src, out, lastSourceMap, dl);
        var srcDocOut = document.getElementById('srcDocOut');
        if (srcDocOut) {
          // Render with syntax-colored annotations
          var annots = buildAnnotations(src, out, lastSourceMap, notes);
          srcDocOut.innerHTML = renderDocumentedSource(annotated, annots);
        }
      }
      return out;
    } catch (e) {
      uOut.textContent = '';
      show('err', 'Could not translate that ' + lang + ':', [e.message || String(e)]);
      return '';
    }
  }

  /* Compile endpoint — your u-compile binary behind nginx.
     Change this URL to wherever you deploy the compile service. */
  var COMPILE_URL = 'https://compiler.ulanguage.org/compile';

  function compile() {
    hide();
    clearGutters();
    var u = toU();
    if (!u.trim()) { show('err', 'Nothing to compile.'); return; }
    /* Run UDoc analysis (instant, no server needed) */
    runUDoc(u);
    var btn = $('#run'); btn.disabled = true;
    btn.textContent = '\u27F3 Compiling\u2026';
    show('warn', 'Compiling\u2026', ['Sending to compile service.']);

    fetch(COMPILE_URL + '?format=c', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: u
    }).then(function (resp) {
      return resp.text().then(function (body) {
        var data;
        try { data = JSON.parse(body); } catch (e) {
          if (!resp.ok) {
            show('err', 'Compile service error:', [body.substring(0, 500)]);
            cOut.textContent = '';
            return;
          }
          // Plain C text response (legacy)
          cOut.textContent = body;
          show('ok', 'Compiled. ' + body.length.toLocaleString() + ' bytes of C.');
          return;
        }

        if (data.ok && data.c) {
          cOut.textContent = data.c;
          lastCompilerDiags = parseCompilerDiags([], data.warnings || []);
          if (lastCompilerDiags.length) {
            showDiagnostics(lastCompilerDiags, u);
            show('warn', 'Compiled with ' + lastCompilerDiags.length + ' warning(s).',
              lastCompilerDiags.map(function(d) { return formatDiag(d); }));
          } else {
            show('ok', 'Compiled. ' + data.c.length.toLocaleString() + ' bytes of C.');
          }
        } else {
          lastCompilerDiags = parseCompilerDiags(data.errors || [], data.warnings || []);
          showDiagnostics(lastCompilerDiags, u);
          cOut.textContent = '';
          // Show formatted errors in the output pane
          var outEl = document.getElementById('runOut');
          if (outEl) {
            outEl.innerHTML = formatDiagsHTML(lastCompilerDiags);
          } else {
            show('err', 'Compile errors:', lastCompilerDiags.map(function(d) { return formatDiag(d); }));
          }
        }
      });
    }).catch(function (e) {
      show('err', 'Could not reach compile service:', [
        e.message || String(e),
        'The compile service should be running at ' + COMPILE_URL
      ]);
      cOut.textContent = '';
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '\u25B6 Compile to C';
    });
  }

  function formatDiag(d) {
    var prefix = d.severity === 'error' ? '✗' : d.severity === 'warning' ? '⚠' : 'ℹ';
    return prefix + ' line ' + d.line + ': ' + d.message;
  }

  function formatDiagsHTML(diags) {
    var html = '';
    diags.forEach(function(d) {
      var cls = d.severity === 'error' ? 'diag-error' : d.severity === 'warning' ? 'diag-warn' : 'diag-note';
      var icon = d.severity === 'error' ? '✗' : d.severity === 'warning' ? '⚠' : 'ℹ';
      html += '<div class="diag-item ' + cls + '">';
      html += '<span class="diag-badge">' + icon + ' ' + d.severity + '</span>';
      html += ' <span class="diag-loc">line ' + d.line + '</span>: ';
      html += '<span class="diag-msg">' + esc(d.message) + '</span>';
      if (d.code) {
        html += '<pre class="diag-code">' + esc(d.code) + '</pre>';
      }
      if (d.suggestion) {
        html += '<div class="diag-suggestion">💡 ' + esc(d.suggestion) + '</div>';
      }
      html += '</div>';
    });
    return html;
  }

  /* ── Show diagnostics in gutters on both textareas ── */
  function showDiagnostics(diags, uCode) {
    var uLines = (uCode || '').split('\n').length;
    var srcLines = srcEl.value.split('\n').length;

    // Build gutter data for U pane
    var uGutter = {};
    var srcGutter = {};

    diags.forEach(function(d) {
      if (!d.line || d.line < 1) return;

      // Add to U gutter
      if (!uGutter[d.line]) uGutter[d.line] = [];
      uGutter[d.line].push(d);

      // Map back to source line if we have a sourceMap
      if (lang !== 'u' && lastSourceMap) {
        var srcLine = uLineToSrcLine(d.line);
        if (srcLine > 0) {
          if (!srcGutter[srcLine]) srcGutter[srcLine] = [];
          srcGutter[srcLine].push(d);
        }
      }
    });

    renderGutter('uGutter', uGutter, uLines, 'uOut');
    if (lang !== 'u') {
      renderGutter('srcGutter', srcGutter, srcLines, 'src');
    }
  }

  function clearGutters() {
    var ug = document.getElementById('uGutter');
    var sg = document.getElementById('srcGutter');
    if (ug) ug.innerHTML = '';
    if (sg) sg.innerHTML = '';
    lastCompilerDiags = [];
  }

  function renderGutter(gutterId, gutterData, lineCount, textElId) {
    var gutter = document.getElementById(gutterId);
    if (!gutter) return;

    var textEl = document.getElementById(textElId);
    if (!textEl) return;

    // Match line height to the textarea/pre
    var cs = window.getComputedStyle(textEl);
    var lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.5);
    var pt = parseFloat(cs.paddingTop) || 0;

    gutter.style.paddingTop = pt + 'px';
    var html = '';
    for (var i = 1; i <= lineCount; i++) {
      var diags = gutterData[i];
      if (!diags || !diags.length) {
        html += '<div class="gutter-line" style="height:' + lh + 'px"></div>';
        continue;
      }
      var hasErr = diags.some(function(d) { return d.severity === 'error'; });
      var hasWarn = diags.some(function(d) { return d.severity === 'warning'; });
      var cls = hasErr ? 'gutter-err' : hasWarn ? 'gutter-warn' : 'gutter-note';

      var tip = diags.map(function(d) {
        var icon = d.severity === 'error' ? '✗' : d.severity === 'warning' ? '⚠' : 'ℹ';
        var text = icon + ' ' + d.message;
        if (d.suggestion) text += '\n💡 ' + d.suggestion;
        return text;
      }).join('\n\n');

      html += '<div class="gutter-line ' + cls + '" style="height:' + lh + 'px" data-tip="' + esc(tip).replace(/"/g, '&quot;') + '">';
      html += '<span class="gutter-dot"></span>';
      html += '</div>';
    }
    gutter.innerHTML = html;

    // Sync scroll
    var syncFn = function() {
      gutter.style.transform = 'translateY(-' + textEl.scrollTop + 'px)';
    };
    textEl.removeEventListener('scroll', syncFn);
    textEl.addEventListener('scroll', syncFn);
    gutter._syncFn = syncFn;
    syncFn();

    // Wire tooltips
    gutter.querySelectorAll('[data-tip]').forEach(function(el) {
      el.addEventListener('mouseenter', showTip);
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('touchstart', function(e) {
        e.preventDefault();
        // Toggle on mobile
        if (tipEl && tipEl.style.display === 'block') { hideTip(); return; }
        showTip.call(this, e);
        // Auto-hide after 4s on mobile
        setTimeout(hideTip, 4000);
      });
    });
  }
  function fmt(d) { return (d.line ? 'line ' + d.line + ': ' : '') + d.message; }

  /* ---- UDoc: mechanical fact-finding (runs in-browser, no server) ---- */
  function runUDoc(u) {
    var out = document.getElementById('udocOut');
    var langSel = document.getElementById('udocLang');
    if (!out || typeof UDoc === 'undefined') return;
    try {
      var lang = langSel ? langSel.value : 'en';
      var docs = UDoc.analyze(u);
      if (!docs.length) { out.innerHTML = '— no functions found'; return; }
      // Show highlighted code with inline doc blocks
      out.innerHTML = UDoc.highlightWithDocs(u, lang);
      // Make doc blocks toggleable
      out.querySelectorAll('.u-docblock').forEach(function(el) {
        el.classList.add('collapsed');
        el.addEventListener('click', function() {
          el.classList.toggle('collapsed');
        });
      });
    } catch (e) {
      out.textContent = '— analysis error: ' + e.message;
    }
  }
  // Re-run UDoc when language changes
  var langSel = document.getElementById('udocLang');
  if (langSel) {
    langSel.addEventListener('change', function() {
      var u = document.getElementById('uOut');
      if (u && u.textContent && u.textContent.indexOf('—') !== 0) {
        runUDoc(u.textContent);
      } else if (lang === 'u') {
        runUDoc(srcEl.value);
      }
    });
  }

  /* ---- Docblock generation: annotate original source with UDoc facts ---- */
  function generateDocblocks(originalSource, uCode, sourceMap, docLang) {
    if (typeof UDoc === 'undefined') return originalSource;
    try {
      var docs = UDoc.analyze(uCode);
      if (!docs.length) return originalSource;

      // Build reverse map: for each U function, find its line in the original source
      // sourceMap is an array where sourceMap[uLine] = srcLine (if available from PHP transpiler)
      var uLines = uCode.split('\n');
      var srcLines = originalSource.split('\n');
      var insertions = []; // [{srcLine, docblock}]

      docs.forEach(function (doc) {
        var uLine = doc.line; // 1-based line in U output where function starts
        var srcLine = null;

        if (sourceMap && Array.isArray(sourceMap)) {
          // sourceMap[i] = source line for output line i
          srcLine = sourceMap[uLine - 1] || sourceMap[uLine] || null;
        }

        if (!srcLine) {
          // Fallback: search original source for a function with matching name
          var fname = doc.name;
          for (var i = 0; i < srcLines.length; i++) {
            var ln = srcLines[i];
            // Match common function patterns
            if (ln.match(new RegExp('function\\s+' + fname + '\\s*\\(')) ||
                ln.match(new RegExp('def\\s+' + fname + '\\s*\\(')) ||
                ln.match(new RegExp(fname + '\\s*=\\s*function')) ||
                ln.match(new RegExp(fname + '\\s*\\([^)]*\\)\\s*\\{'))) {
              srcLine = i + 1; // 1-based
              break;
            }
          }
        }

        if (srcLine && srcLine > 0) {
          var block = UDoc.toDocBlock(doc, docLang);
          // Detect indentation of the target line
          var targetLine = srcLines[srcLine - 1] || '';
          var indent = targetLine.match(/^(\s*)/)[1] || '';
          // Indent the docblock to match
          var indented = block.split('\n').map(function (l) { return indent + l; }).join('\n');
          insertions.push({ line: srcLine, block: indented });
        }
      });

      // Sort insertions by line descending so we can insert without shifting earlier indices
      insertions.sort(function (a, b) { return b.line - a.line; });
      insertions.forEach(function (ins) {
        srcLines.splice(ins.line - 1, 0, ins.block);
      });

      return srcLines.join('\n');
    } catch (e) {
      return '// docblock generation error: ' + e.message + '\n' + originalSource;
    }
  }

  // Wire up the inline-docblock checkbox
  var dbCheck = document.getElementById('docblockCheck');
  if (dbCheck) {
    dbCheck.addEventListener('change', function () {
      if (lang === 'u') return;
      toU(); // re-run to trigger docblock generation
    });
  }

  /* ---- Render documented source with inline annotation colors ---- */
  function renderDocumentedSource(source, annots) {
    var lines = source.split('\n');
    var html = '';
    // Track original line number (docblock insertions shift line numbers)
    // The docblocks are comment blocks (start with /** or //) — skip those for annotation lookup
    var origLine = 0;
    var inDocblock = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var trimmed = ln.trim();
      var escaped = esc(ln);

      // Detect docblock lines (these were inserted, not in original)
      if (trimmed.startsWith('/**') || trimmed.startsWith('* @') || trimmed === '*/' || trimmed.startsWith('* ')) {
        html += '<span style="color:#6a9955">' + escaped + '</span>\n';
        continue;
      }

      origLine++;
      var lineAnnots = annots[origLine];
      if (lineAnnots && lineAnnots.length) {
        var hasErr = lineAnnots.some(function (a) { return a.type === 'err'; });
        var hasWarn = lineAnnots.some(function (a) { return a.type === 'warn'; });
        var bg = hasErr ? 'rgba(239,68,68,.12)' : hasWarn ? 'rgba(234,179,8,.08)' : 'transparent';
        var underline = hasErr ? 'text-decoration:underline wavy #ef4444' : hasWarn ? 'text-decoration:underline wavy #eab308' : '';
        html += '<span style="background:' + bg + ';display:inline-block;width:100%;' + underline + '">' + escaped + '</span>';
        // Show annotations below the line
        lineAnnots.forEach(function (a) {
          var color = a.type === 'err' ? '#ef4444' : a.type === 'warn' ? '#eab308' : '#4ade80';
          var icon = a.type === 'err' ? '✗' : a.type === 'warn' ? '⚠' : 'ℹ';
          html += '\n<span style="color:' + color + ';font-size:.82em;padding-left:2em">' + icon + ' ' + esc(a.text) + '</span>';
        });
        html += '\n';
      } else {
        html += escaped + '\n';
      }
    }
    return html;
  }

  /* ---- Line-level annotations: errors/warnings/UDoc facts on source lines ---- */
  function buildAnnotations(src, uCode, sourceMap, messages) {
    // Map from source line (1-based) → [{text, type}]
    var annots = {};
    function addAnnot(srcLine, text, type) {
      if (!srcLine || srcLine < 1) return;
      if (!annots[srcLine]) annots[srcLine] = [];
      // Dedup
      for (var k = 0; k < annots[srcLine].length; k++) {
        if (annots[srcLine][k].text === text) return;
      }
      annots[srcLine].push({ text: text, type: type || 'warn' });
    }

    // 1. Transpiler messages (already have source line numbers)
    (messages || []).forEach(function (m) {
      var line = typeof m === 'object' ? (m.line || 0) : 0;
      var text = typeof m === 'object' ? (m.text || m.message || JSON.stringify(m)) : String(m);
      var type = typeof m === 'object' ? (m.type || 'warn') : 'warn';
      addAnnot(line, text, type);
    });

    // 2. UDoc facts mapped back via sourceMap
    if (typeof UDoc !== 'undefined' && uCode) {
      try {
        var docs = UDoc.analyze(uCode);
        var sm = sourceMap || [];
        docs.forEach(function (doc) {
          var uLine = doc.line; // 1-based line in U where function starts
          var srcLine = null;

          // Use sourceMap to find corresponding source line
          if (sm.length) {
            for (var s = 0; s < sm.length; s++) {
              var entry = sm[s];
              var oLine = entry.outLine || (s + 1);
              var sLine = entry.srcLine || entry;
              if (oLine === uLine || (typeof entry === 'number' && s + 1 === uLine)) {
                srcLine = typeof entry === 'number' ? entry : sLine;
                break;
              }
            }
          }

          // Fallback: match by function name
          if (!srcLine) {
            var srcLines = src.split('\n');
            for (var i = 0; i < srcLines.length; i++) {
              if (srcLines[i].match(new RegExp('(?:function|def|f)\\s+' + doc.name + '\\s*\\('))) {
                srcLine = i + 1;
                break;
              }
            }
          }

          if (!srcLine) return;

          // Add interesting UDoc facts as info annotations
          var facts = doc.facts || [];
          facts.forEach(function (f) {
            if (f.category === 'SAFETY' || f.category === 'SECURITY') {
              addAnnot(srcLine, f.category + ': ' + f.detail, 'err');
            } else if (f.category === 'SMELLS' || f.category === 'PERFORMANCE' ||
                       f.category === 'COMPLEXITY' && f.subject === 'complex lambda') {
              addAnnot(srcLine, f.detail, 'warn');
            } else if (f.category === 'PURITY' && f.subject === 'pure') {
              addAnnot(srcLine, 'pure — safe for memoization', 'info');
            } else if (f.category === 'PATTERNS') {
              addAnnot(srcLine, 'pattern: ' + f.subject, 'info');
            }
          });
        });
      } catch (e) { /* UDoc analysis failure is non-fatal */ }
    }

    return annots;
  }

  function renderAnnotations(annots) {
    var overlay = document.getElementById('srcOverlay');
    if (!overlay) return;

    // Match the textarea's line-height and font
    var cs = window.getComputedStyle(srcEl);
    var lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.7);
    overlay.style.paddingTop = cs.paddingTop;

    var lineCount = srcEl.value.split('\n').length;
    var html = '';
    for (var i = 1; i <= lineCount; i++) {
      var lineAnnots = annots[i];
      if (!lineAnnots || !lineAnnots.length) {
        html += '<div class="pl-annot-line" style="height:' + lh + 'px"></div>';
        continue;
      }
      var hasErr = lineAnnots.some(function (a) { return a.type === 'err'; });
      var hasWarn = lineAnnots.some(function (a) { return a.type === 'warn'; });
      var cls = hasErr ? 'pl-annot-err' : hasWarn ? 'pl-annot-warn' : 'pl-annot-info';
      var tip = lineAnnots.map(function (a) {
        var icon = a.type === 'err' ? '✗' : a.type === 'warn' ? '⚠' : 'ℹ';
        return icon + ' ' + esc(a.text);
      }).join('\n');
      html += '<div class="pl-annot-line ' + cls + '" style="height:' + lh + 'px" data-tip="' + tip.replace(/"/g, '&quot;') + '">';
      html += '<span class="pl-annot-dot"></span>';
      html += '</div>';
    }
    overlay.innerHTML = html;

    // Sync scroll
    srcEl.removeEventListener('scroll', syncOverlayScroll);
    srcEl.addEventListener('scroll', syncOverlayScroll);
    syncOverlayScroll();

    // Wire up touch/hover tooltips
    overlay.querySelectorAll('[data-tip]').forEach(function (el) {
      el.addEventListener('mouseenter', showTip);
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('touchstart', function (e) { e.preventDefault(); showTip.call(this, e); });
    });
  }

  function syncOverlayScroll() {
    var overlay = document.getElementById('srcOverlay');
    if (overlay) overlay.style.transform = 'translateY(-' + srcEl.scrollTop + 'px)';
  }

  var tipEl = null;
  function showTip(e) {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'pl-annot-tip';
      document.body.appendChild(tipEl);
    }
    tipEl.textContent = this.dataset.tip;
    tipEl.style.display = 'block';
    var rect = this.getBoundingClientRect();
    tipEl.style.left = (rect.right + 8) + 'px';
    tipEl.style.top = rect.top + 'px';
    // Keep on screen
    var tipRect = tipEl.getBoundingClientRect();
    if (tipRect.right > window.innerWidth - 16) {
      tipEl.style.left = (rect.left - tipRect.width - 8) + 'px';
    }
    if (tipRect.bottom > window.innerHeight - 16) {
      tipEl.style.top = (window.innerHeight - tipRect.height - 16) + 'px';
    }
  }
  function hideTip() {
    if (tipEl) tipEl.style.display = 'none';
  }

  function updateAnnotations() {
    if (lang === 'u') return; // No source mapping for native U editing
    var src = srcEl.value;
    var uCode = uOut.textContent || '';
    if (!uCode || uCode.indexOf('—') === 0) return;
    var annots = buildAnnotations(src, uCode, lastSourceMap, lastMessages);
    renderAnnotations(annots);
  }

  // Wire up the UDoc-in-U checkbox
  var udocInUCheck = document.getElementById('udocInUCheck');
  if (udocInUCheck) {
    udocInUCheck.addEventListener('change', function () {
      var u = uOut.textContent || '';
      if (!u || u.indexOf('—') === 0) return;
      if (udocInUCheck.checked) {
        var docLang = document.getElementById('udocLang');
        var dl = docLang ? docLang.value : 'en';
        uOut.innerHTML = UDoc.highlightWithDocs(u, dl);
        uOut.querySelectorAll('.u-docblock').forEach(function(el) {
          el.classList.add('collapsed');
          el.addEventListener('click', function() { el.classList.toggle('collapsed'); });
        });
      } else {
        uOut.innerHTML = UDoc.highlight(u);
      }
    });
  }

  /* ---- sharing: the source travels in the URL ---- */
  function shareURL() {
    var payload = lang + '\u0000' + srcEl.value;
    var b64 = btoa(unescape(encodeURIComponent(payload)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return location.origin + location.pathname + '#' + b64;
  }
  function restore() {
    var h = (location.hash || '').slice(1);
    if (!h) { setLang('typescript', true); return; }
    try {
      var s = decodeURIComponent(escape(atob(h.replace(/-/g, '+').replace(/_/g, '/'))));
      var i = s.indexOf('\u0000');
      var l = i < 0 ? 'typescript' : s.slice(0, i);
      setLang(SAMPLES[l] ? l : 'typescript', false);
      srcEl.value = i < 0 ? s : s.slice(i + 1);
      toU();
    } catch (e) { setLang('typescript', true); }
  }

  function setLang(l, fill) {
    lang = l;
    document.querySelectorAll('.pl-seg button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.lang === l ? 'true' : 'false');
    });
    $('#srcLabel').textContent = l === 'u' ? 'your U' : 'your ' + l;
    if (fill) srcEl.value = SAMPLES[l] || '';
    toU();
  }

  /* ---- events ---- */
  document.querySelectorAll('.pl-seg button').forEach(function (b) {
    b.addEventListener('click', function () { setLang(b.dataset.lang, true); hide(); });
  });
  document.querySelectorAll('.pl-tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.pl-tabs button').forEach(function (x) {
        x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
      });
      document.querySelectorAll('.pl-pane').forEach(function (p) {
        p.classList.toggle('pl-active', p.dataset.p === b.dataset.p);
      });
    });
  });
  srcEl.addEventListener('input', function () {
    if (lang !== 'u') toU();
    // Live UDoc analysis when writing U directly
    if (lang === 'u') runUDoc(srcEl.value);
  });
  $('#run').addEventListener('click', compile);
  $('#reset').addEventListener('click', function () {
    location.hash = ''; setLang(lang, true); cOut.textContent = '— press Compile'; hide();
  });
  $('#share').addEventListener('click', function () {
    var url = shareURL();
    history.replaceState(null, '', '#' + url.split('#')[1]);
    var data = { title: 'U playground', text: 'Something I made in U', url: url };
    if (navigator.share) {
      navigator.share(data).catch(function () { copy(url); });
    } else { copy(url); }
  });
  function copy(t) {
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject())
      .then(function () { show('ok', 'Link copied to your clipboard.'); })
      .catch(function () { show('warn', 'Copy this link:', [t]); });
  }
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var udocEl = document.getElementById('udocOut');
      var srcDocEl = document.getElementById('srcDocOut');
      var runOutEl = document.getElementById('runOut');
      var m = {
        src: srcEl.value,
        u: uOut.textContent,
        c: cOut.textContent,
        udoc: udocEl ? udocEl.textContent : '',
        srcDoc: srcDocEl ? srcDocEl.textContent : '',
        output: runOutEl ? runOutEl.textContent : ''
      };
      copy(m[b.dataset.copy] || '');
    });
  });

  restore();

  /* ── Zip upload: transpile entire project ──────────────────────────── */
  var zipInput = document.getElementById('zipUpload');
  if (zipInput) zipInput.addEventListener('change', function(ev) {
    var file = ev.target.files[0];
    if (!file) return;
    
    var reader = new FileReader();
    reader.onload = function(e) {
      if (typeof JSZip === 'undefined') {
        show('err', 'JSZip not loaded. Please refresh and try again.');
        return;
      }
      JSZip.loadAsync(e.target.result).then(function(zip) {
        var results = { ok: 0, fail: 0, totalLines: 0, errors: [], files: [] };
        var promises = [];
        
        zip.forEach(function(path, entry) {
          if (entry.dir) return;
          var ext = path.split('.').pop().toLowerCase();
          if (!['php', 'js', 'ts', 'py', 'u'].includes(ext)) return;
          
          promises.push(entry.async('string').then(function(src) {
            try {
              var res;
              if (ext === 'php') res = (typeof convertPHP !== 'undefined') ? convertPHP(src) : (typeof PhpToU !== 'undefined') ? PhpToU.convertPHP(src) : null;
              else if (ext === 'py') res = (typeof convertPy !== 'undefined') ? convertPy(src) : (typeof PyToU !== 'undefined') ? PyToU.convertPython(src) : null;
              else if (ext === 'ts') res = (typeof convertTS !== 'undefined') ? convertTS(src) : (typeof JsToU !== 'undefined') ? JsToU.convertTS(src) : null;
              else if (ext === 'js') res = (typeof convertJS !== 'undefined') ? convertJS(src) : (typeof JsToU !== 'undefined') ? JsToU.convertJS(src) : null;
              else if (ext === 'u') res = { code: src, messages: [] };
              
              if (!res) { results.fail++; results.errors.push(path + ': transpiler not loaded'); return; }
              
              var u = res.code || '';
              var hasRawLeaks = u.split('\n').some(function(l) {
                var t = l.trim();
                return !t.startsWith('//') && (/\bfunction\b/.test(t) || /\bclass\s+\w+\s*[{:]/.test(t) || 
                       /\bdef\b/.test(t) || /\bself\./.test(t));
              });
              
              if (hasRawLeaks || (res.messages || []).some(function(m) { return m.type === 'err'; })) {
                results.fail++;
                results.errors.push(path);
              } else {
                results.ok++;
                results.totalLines += u.split('\n').length;
                results.files.push({ path: path, code: u });
              }
            } catch(ex) {
              results.fail++;
              results.errors.push(path + ': ' + ex.message.slice(0, 40));
            }
          }));
        });
        
        Promise.all(promises).then(function() {
          var total = results.ok + results.fail;
          var pct = total > 0 ? Math.round(100 * results.ok / total) : 0;
          
          // Show results in the U output pane
          var summary = '// ═══ Batch Transpilation Results ═══\n';
          summary += '// ' + results.ok + '/' + total + ' files clean (' + pct + '%)\n';
          summary += '// ' + results.totalLines + ' lines of U generated\n';
          if (results.errors.length) {
            summary += '//\n// Failed:\n';
            results.errors.forEach(function(e) { summary += '//   ' + e + '\n'; });
          }
          summary += '\n';
          
          // Show first clean file as sample
          if (results.files.length > 0) {
            summary += '// ═══ Sample: ' + results.files[0].path + ' ═══\n';
            summary += results.files[0].code;
          }
          
          if (typeof UDoc !== 'undefined') {
            uOut.innerHTML = UDoc.highlight(summary);
          } else {
            uOut.textContent = summary;
          }
          
          show(results.fail === 0 ? 'ok' : 'warn',
            results.ok + '/' + total + ' files transpiled (' + pct + '%), ' + 
            results.totalLines + ' lines of U',
            results.errors.slice(0, 10));
        });
      }).catch(function(err) {
        show('err', 'Failed to read zip: ' + err.message);
      });
    };
    reader.readAsArrayBuffer(file);
    ev.target.value = ''; // Reset for re-upload
  });

  /* ── Expose diagnostic functions for inline scripts (Run button etc.) ── */
  window._uPlayground = {
    parseCompilerDiags: parseCompilerDiags,
    showDiagnostics: showDiagnostics,
    formatDiagsHTML: formatDiagsHTML,
    formatDiag: formatDiag,
    clearGutters: clearGutters,
    esc: esc
  };
})();
