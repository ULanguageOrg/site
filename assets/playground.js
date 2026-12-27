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
      if (!resp.ok) {
        return resp.text().then(function (body) {
          try {
            var err = JSON.parse(body);
            var msgs = err.errors || [err.details || err.error || 'Unknown error'];
            if (typeof msgs === 'string') msgs = [msgs];
            show('err', 'Did not compile:', msgs.map(function(m) {
              return typeof m === 'string' ? m : (m.message || JSON.stringify(m));
            }));
          } catch (e) {
            show('err', 'Compile service error:', [body.substring(0, 500)]);
          }
          cOut.textContent = '';
        });
      }
      return resp.text().then(function (cSource) {
        cOut.textContent = cSource;
        show('ok', 'Compiled. ' + cSource.length.toLocaleString() + ' bytes of C.');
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
})();
