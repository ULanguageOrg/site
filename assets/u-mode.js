// CodeMirror mode for the U language
(function(mod) {
  if (typeof exports === "object" && typeof module === "object") mod(require("codemirror"));
  else if (typeof define === "function" && define.amd) define(["codemirror"], mod);
  else mod(CodeMirror);
})(function(CodeMirror) {
  CodeMirror.defineMode("u", function() {
    var keywords = new Set([
      "f","d","o","r","t","e","w","a","c","x","z","i","u",
      "none","true","false","self"
    ]);
    var modifiers = new Set([
      "+M","-M","+R","-R","+E","-E","+D","-D","+V","+A","+G","+N","-N","+W","+F"
    ]);
    var builtins = new Set([
      "print","log","System","Console"
    ]);
    var types = new Set([
      "I","R","S","L","B","D","Q","C","T",
      "I8","I16","I32","I64","U8","U16","U32","U64",
      "R32","R64","C64","C128",
      "Tree","JsonValue","Error"
    ]);
    var builtins = new Set([
      "log","print","len","abs","max","min","map","filter","reduce","on",
      "push","pop","get","set","keys","values","join","split",
      "replace","contains","starts_with","ends_with","trim",
      "sort","reverse","slice","bytes","__string__","__int__",
      "__float__","__bytes__","__pack__","__unpack__","__setup__",
      "__equals__","__compare__","__add__","__sub__","__mul__"
    ]);

    return {
      startState: function() { return { inComment: 0, inString: false, inTemplate: false }; },
      token: function(stream, state) {
        // Block comments /* ... */ (nestable)
        if (state.inComment > 0) {
          while (!stream.eol()) {
            if (stream.match("*/")) { state.inComment--; if (state.inComment === 0) return "comment"; }
            else if (stream.match("/*")) { state.inComment++; }
            else stream.next();
          }
          return "comment";
        }
        if (stream.match("/*")) { state.inComment = 1; return "comment"; }

        // Line comments
        if (stream.match("//")) { stream.skipToEnd(); return "comment"; }

        // Template literals
        if (stream.match(/`/)) {
          state.inTemplate = !state.inTemplate;
          return "string-2";
        }
        if (state.inTemplate) {
          if (stream.match("{{")) return "variable-2";
          if (stream.match("}}")) return "variable-2";
          stream.next();
          return "string-2";
        }

        // Strings
        if (stream.match('"')) {
          while (!stream.eol()) {
            if (stream.next() === '"' && stream.peek() !== '"') break;
          }
          return "string";
        }

        // Numbers (hex, float, int)
        if (stream.match(/0x[0-9a-fA-F]+/)) return "number";
        if (stream.match(/[0-9]+\.[0-9]*/)) return "number";
        if (stream.match(/[0-9]+/)) return "number";

        // Modifiers: +M, -R, +V, etc.
        if (stream.match(/[+-][A-Z](?:\([^)]*\))?/)) {
          return "keyword";  // modifiers styled as keywords
        }

        // Operators
        if (stream.match(/=>|->|~&|~\||~\^|~<|~>|\?\?|\.\.\.?|<<|::|[?!&|]=?/)) return "operator";
        if (stream.match(/[+\-*\/%@^=<>!]=?/)) return "operator";

        // Return arrow
        if (stream.match("r =>")) return "keyword";

        // Identifiers
        if (stream.match(/[a-zA-Z_][a-zA-Z0-9_.]*/)) {
          var word = stream.current();
          // Check for function declaration: "f " or "f+"
          if (word === "f" && (stream.peek() === " " || stream.peek() === "+")) return "keyword";
          if (word === "d" && stream.peek() === " ") return "keyword";
          if (word === "o" && stream.peek() === " ") return "keyword";
          if (word === "r" && stream.peek() === " ") return "keyword";
          if (keywords.has(word)) return "keyword";
          if (builtins.has(word)) return "builtin";
          if (types.has(word)) return "type";
          if (builtins.has(word)) return "builtin";
          // Class names (capitalized)
          if (word[0] >= 'A' && word[0] <= 'Z' && word.length > 1) return "type";
          return "variable";
        }

        stream.next();
        return null;
      }
    };
  });
  CodeMirror.defineMIME("text/x-u", "u");
});
