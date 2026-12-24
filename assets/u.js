/* U site behaviour: highlighting, nav, playground, sharing. */
(function () {
  "use strict";

  var esc = function (s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  };

  /* ---- U highlighter -------------------------------------------------
     Single-pass tokenizer (never re-scans emitted HTML, which is the classic
     highlighter bug). Modifiers are matched first and coloured by POLE:
     `+` modifiers red, `-` modifiers blue — the same pair as the logo. */
  var U_KW = /^(f|d|r|a|o|x|if|else|elif|for|while|in|return|match|case|break|continue|new|self|true|false|null|and|or|not)$/;
  var U_TYPE = /^([A-Z][A-Za-z0-9_]*|I|S|R|B|Q|I8|I16|I32|I64|U8|U16|U32|U64|R32|R64)$/;

  var U_RE = new RegExp([
    "(//[^\\n]*)",                                   // 1 comment
    '("(?:[^"\\\\\\n]|\\\\.)*")',                    // 2 string
    "([+\\-][A-Z](?:\\([^)]*\\))?)",                 // 3 modifier  <- pole coloured
    "(\\b\\d+\\.?\\d*\\b)",                          // 4 number
    "([A-Za-z_][A-Za-z0-9_]*)(?=\\s*\\()",           // 5 call
    "([A-Za-z_][A-Za-z0-9_]*)"                       // 6 word
  ].join("|"), "g");

  function hlU(src) {
    var out = "", last = 0, m;
    U_RE.lastIndex = 0;
    while ((m = U_RE.exec(src)) !== null) {
      out += esc(src.slice(last, m.index));
      var cls;
      if (m[1]) cls = "t-com";
      else if (m[2]) cls = "t-str";
      else if (m[3]) cls = m[3].charAt(0) === "+" ? "t-mod-pos" : "t-mod-neg";
      else if (m[4]) cls = "t-num";
      else if (m[5]) cls = "t-fn";
      else if (m[6]) cls = U_KW.test(m[6]) ? "t-kw" : (U_TYPE.test(m[6]) ? "t-type" : null);
      var txt = esc(m[0]);
      out += cls ? '<span class="' + cls + '">' + txt + "</span>" : txt;
      last = m.index + m[0].length;
    }
    return out + esc(src.slice(last));
  }

  var C_KW = /^(static|inline|const|struct|typedef|return|if|else|for|while|void|int32_t|int64_t|uint32_t|uint8_t|size_t|double|float|char|bool|sizeof|NULL)$/;
  var C_RE = new RegExp([
    "(/\\*[\\s\\S]*?\\*/|//[^\\n]*)",
    '("(?:[^"\\\\\\n]|\\\\.)*")',
    "(#\\s*[a-z]+)",
    "(\\b\\d+\\.?\\d*\\b)",
    "([A-Za-z_][A-Za-z0-9_]*)(?=\\s*\\()",
    "([A-Za-z_][A-Za-z0-9_]*)"
  ].join("|"), "g");

  function hlC(src) {
    var out = "", last = 0, m;
    C_RE.lastIndex = 0;
    while ((m = C_RE.exec(src)) !== null) {
      out += esc(src.slice(last, m.index));
      var cls = null;
      if (m[1]) cls = "t-com";
      else if (m[2]) cls = "t-str";
      else if (m[3]) cls = "t-kw";
      else if (m[4]) cls = "t-num";
      else if (m[5]) cls = "t-fn";
      else if (m[6] && C_KW.test(m[6])) cls = "t-type";
      var txt = esc(m[0]);
      out += cls ? '<span class="' + cls + '">' + txt + "</span>" : txt;
      last = m.index + m[0].length;
    }
    return out + esc(src.slice(last));
  }

  window.UHL = { u: hlU, c: hlC, esc: esc };

  /* ---- auto-highlight anything marked up in the page ---- */
  function paint(root) {
    (root || document).querySelectorAll("pre[data-lang]").forEach(function (pre) {
      if (pre.dataset.painted) return;
      var raw = pre.textContent;
      pre.innerHTML = pre.dataset.lang === "c" ? hlC(raw) : hlU(raw);
      pre.dataset.painted = "1";
    });
  }

  /* ---- toast ---- */
  var toastEl = null;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.classList.remove("show"); }, 2100);
  }
  window.UToast = toast;

  function copy(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(label || "Copied");
      }, function () { toast("Copy failed — select and copy manually"); });
    } else {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast(label || "Copied"); }
      catch (e) { toast("Copy failed — select and copy manually"); }
      document.body.removeChild(ta);
    }
  }
  window.UCopy = copy;

  /* ---- nav ---- */
  function initNav() {
    var t = document.querySelector(".nav-toggle");
    var l = document.querySelector(".nav-links");
    if (!t || !l) return;
    t.addEventListener("click", function () {
      var open = l.classList.toggle("open");
      t.setAttribute("aria-expanded", open ? "true" : "false");
    });
    /* Dropdown menus: tap to open on mobile, click label navigates on desktop */
    document.querySelectorAll(".nav-dd > .nl").forEach(function (trigger) {
      trigger.addEventListener("click", function (e) {
        if (window.innerWidth <= 860) {
          e.preventDefault();
          trigger.parentElement.classList.toggle("open");
        }
      });
    });
    /* Close dropdowns when clicking outside */
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".nav-dd")) {
        document.querySelectorAll(".nav-dd.open").forEach(function (dd) {
          dd.classList.remove("open");
        });
      }
    });
  }

  /* ---- copy buttons on any .code block that asks for one ---- */
  function initCopyables() {
    document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var el = document.querySelector(btn.dataset.copyTarget);
        if (el) copy(el.textContent, "Copied to clipboard");
      });
    });
  }

  /* ---- share via URL hash (works today, no server) ---- */
  function encodeCode(src) {
    try { return btoa(unescape(encodeURIComponent(src))); }
    catch (e) { return ""; }
  }
  function decodeCode(b64) {
    try { return decodeURIComponent(escape(atob(b64))); }
    catch (e) { return ""; }
  }
  window.UShare = { encode: encodeCode, decode: decodeCode };

  document.addEventListener("DOMContentLoaded", function () {
    paint(document);
    initNav();
    initCopyables();
    window.UPaint = paint;
  });
})();
