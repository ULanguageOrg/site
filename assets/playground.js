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

  /* Every sample must COMPILE. U rejects single-letter names, so the source
     samples use names that survive translation -- `fib(n)` would translate to
     `f fib(n: I)` and fail on the very first Compile, which is a poor
     introduction to a language whose point is catching that sort of thing. */
  var SAMPLES = {
    u: 'f greet(name: S) -> S\n\tr => "Hello, " + name + "!"\n\n' +
       'f addUp(first: I, second: I) -> I\n\tr => first + second\n\n' +
       'greet("Test")\naddUp(3, 4)\n',
    javascript: 'function greet(name) {\n  return "Hello, " + name + "!";\n}\n\n' +
       'function addUp(first, second) {\n  return first + second;\n}\n\n' +
       'greet("Test");\naddUp(3, 4);\n',
    typescript: 'function greet(name: string): string {\n  return "Hello, " + name + "!";\n}\n\n' +
       'function addUp(first: number, second: number): number {\n  return first + second;\n}\n\n' +
       'greet("Test")\naddUp(3, 4)\n',
    python: 'def greet(name: str) -> str:\n    return "Hello, " + name + "!"\n\n' +
       'def add_up(first, second):\n    return first + second\n\n' +
       'greet("Test")\nadd_up(3, 4)\n',
    php: '<?php\nfunction greet(string $name): string {\n    return "Hello, " . $name . "!";\n}\n\n' +
       'function addUp(int $first, int $second): int {\n    return $first + $second;\n}\n\n' +
       'greet("Test");\naddUp(3, 4);\n'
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
        if (typeof UDoc !== 'undefined') { uOut.innerHTML = UDoc.highlight(src); } else { uOut.textContent = src; }
      } else {
        if (typeof UDoc !== 'undefined') { uOut.innerHTML = UDoc.highlight(src); } else { uOut.textContent = src; }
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
      // Syntax-highlight the U output
      if (typeof UDoc !== 'undefined' && out) {
        if (typeof UDoc !== 'undefined') { uOut.innerHTML = UDoc.highlight(out); } else { uOut.textContent = out; }
      } else {
        if (typeof UDoc !== 'undefined') { uOut.innerHTML = UDoc.highlight(out); } else { uOut.textContent = out; }
      }
      if (notes.length) show('warn', 'Translation notes:', notes.map(function (m) {
        return typeof m === 'string' ? m : (m.message || JSON.stringify(m));
      }));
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
      return resp.text().then(function (raw) {
        var cSource = raw;
        try { var d = JSON.parse(raw); if (d.c) cSource = d.c.replace(/\\n/g, "\n").replace(/\\t/g, "\t"); if (d.errors && d.errors.length) { show('err', 'Did not compile:', d.errors);
            // Highlight error lines in U pane:
            if (uOut && d.errors) {
              var uSrc = (lang === 'u') ? srcEl.value : uOut.textContent;
              var uLines = uSrc.split('\n');
              var errLines = {};
              d.errors.forEach(function(e) {
                var m = typeof e === 'string' && e.match(/^input\.u:(\d+):/);
                if (m) errLines[parseInt(m[1])] = (typeof e === 'string' ? e.split('\n')[0] : '');
              });
              var html = '';
              uLines.forEach(function(l, i) {
                var ln = i + 1;
                var escaped = l.replace(/</g, '&lt;').replace(/>/g, '&gt;');
                if (errLines[ln]) {
                  html += '<span style="background:rgba(248,113,113,.15);display:block;border-left:3px solid #f87171;padding-left:8px">' + escaped + '</span>';
                  html += '<span style="color:#f87171;font-size:.8em;padding-left:12px;display:block">' + errLines[ln].replace(/</g,'&lt;').substring(0, 100) + '</span>';
                } else {
                  html += escaped + '\n';
                }
              });
              uOut.innerHTML = html;
            } cOut.textContent = ''; return; } } catch(e) {}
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
    // Clear any previous compile errors/output:
    if (cOut) cOut.textContent = '— press Compile';
    var runOut = document.getElementById('runOut') || document.querySelector('.pl-out-wrap pre');
    if (runOut) runOut.textContent = '— press Run to execute';

    if (lang === 'u') {
      if (uOut && srcEl) {
        srcEl.value = uOut.textContent || '';
        uOut.innerHTML = '<span style="color:#556">— editing U directly in the source pane</span>';
      }
      if (document.getElementById('srcLabel')) document.getElementById('srcLabel').textContent = 'your U';
    } else {
      if (document.getElementById('srcLabel')) document.getElementById('srcLabel').textContent = 'your ' + lang.toUpperCase();
      toU();
    }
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
      var m = { src: srcEl.value, u: uOut.textContent, c: cOut.textContent };
      copy(m[b.dataset.copy] || '');
    });
  });

  restore();
  // Re-transpile after tree-sitter async init completes:
  var _retryCount = 0;
  var _retryTimer = setInterval(function() {
    _retryCount++;
    if (_retryCount > 20) { clearInterval(_retryTimer); return; }
    if (window._tsJsReady || _retryCount === 1) {
      toU();
      if (window._tsJsReady) clearInterval(_retryTimer);
    }
  }, 500);
})();

/* ── Zip upload: transpile entire project ──────────────────────────── */
(function() {
  var zipInput = document.getElementById('zipUpload');
  if (!zipInput) return;
  
  zipInput.addEventListener('change', function(ev) {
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
              if (ext === 'php') res = typeof convertPHP !== 'undefined' ? convertPHP(src) : null;
              else if (ext === 'py') res = typeof convertPy !== 'undefined' ? convertPy(src) : null;
              else if (ext === 'ts') res = typeof convertTS !== 'undefined' ? convertTS(src) : null;
              else if (ext === 'js') res = typeof convertJS !== 'undefined' ? convertJS(src) : null;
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
            uOut.textContent = summary;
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
