// U Language Mode for CodeMirror 5
// Usage: <script src="u-mode.js"></script>
// Then: CodeMirror.fromTextArea(el, { mode: 'u-lang' })
//
// Highlights: keywords (a c d e f o r t w x z none true false),
// types (I N S L B Q + uppercase identifiers), modifiers (+R -M etc),
// strings, numbers, comments, operators

(function(CodeMirror) {
  "use strict";

  CodeMirror.defineMode("u-lang", function() {
    const keywords = new Set(['a','c','d','e','f','o','r','t','w','x','z']);
    const literals = new Set(['none','true','false']);
    const types = new Set(['I','N','S','L','B','Q','U']);

    return {
      startState: function() { return { inString: false, inComment: false }; },

      token: function(stream, state) {
        // Block comments
        if (state.inComment) {
          if (stream.match("*/")) { state.inComment = false; return "u-comment"; }
          stream.next();
          return "u-comment";
        }
        if (stream.match("/*")) { state.inComment = true; return "u-comment"; }

        // Line comments
        if (stream.match("//")) { stream.skipToEnd(); return "u-comment"; }

        // Strings (double-quoted with interpolation)
        if (stream.match('"')) {
          while (!stream.eol()) {
            var ch = stream.next();
            if (ch === '\\') stream.next(); // skip escaped
            else if (ch === '"') break;
          }
          return "u-string";
        }

        // Template literals
        if (stream.match('`')) {
          while (!stream.eol()) {
            var ch = stream.next();
            if (ch === '\\') stream.next();
            else if (ch === '`') break;
          }
          return "u-string";
        }

        // Numbers
        if (stream.match(/^-?\d+(\.\d+)?([eE][+-]?\d+)?/)) return "u-number";

        // Modifiers: +R, -M, +A(500), +R(GPU), etc
        if (stream.match(/^[+-][A-Z](\([^)]*\))?/)) return "u-modifier";

        // Multi-char operators
        if (stream.match("=>") || stream.match("??") || stream.match("?.") ||
            stream.match("::") || stream.match("...") || stream.match("..") ||
            stream.match("!=") || stream.match("==") || stream.match(">=") ||
            stream.match("<=") || stream.match("+=") || stream.match("-=") ||
            stream.match("*=") || stream.match("/=")) {
          return "u-operator";
        }

        // Single-char operators
        if (stream.match(/^[?!@&|<>+\-*\/%=^~]/)) return "u-operator";

        // Words (identifiers, keywords, types)
        if (stream.match(/^[a-zA-Z_]\w*/)) {
          var word = stream.current();
          if (keywords.has(word)) return "u-keyword";
          if (literals.has(word)) return "u-bool";
          if (types.has(word) && word.length === 1) return "u-type";
          // PascalCase = type name
          if (word[0] === word[0].toUpperCase() && word.length > 1 && /[a-z]/.test(word)) return "u-type";
          // After f keyword on same line, next ident is function name
          return "u-ident";
        }

        // Brackets and punctuation
        if (stream.match(/^[(){}\[\]:;,.]/)) return "u-operator";

        stream.next();
        return null;
      },

      lineComment: "//",
      blockCommentStart: "/*",
      blockCommentEnd: "*/"
    };
  });

  CodeMirror.defineMIME("text/x-u", "u-lang");
})(CodeMirror);
