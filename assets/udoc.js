/* udoc.js — Mechanical fact-finding & doc generation for U.
 * Runs entirely in the browser. No server, no WASM, no LLM.
 *
 * API:
 *   UDoc.analyze(src)              → [{name, params, ret, errors, facts}]
 *   UDoc.toProse(doc, lang)        → string (human-readable)
 *   UDoc.toDocBlock(doc, lang)     → string (YUIDoc-style block)
 *   UDoc.toJSON(doc)               → object
 *   UDoc.highlight(src)            → HTML with <span> syntax highlighting
 *   UDoc.highlightWithDocs(src, lang) → HTML with inline doc blocks
 *   UDoc.LANGUAGES                 → ['en','es','he',...]
 */
var UDoc = (function () {
  'use strict';

  // ── Tokenizer ─────────────────────────────────────────────────────
  var KW = new Set(['f','a','c','z','d','r','o','e','w','t','x','none','true','false']);

  function tokenize(src) {
    var T = [], i = 0, line = 1;
    while (i < src.length) {
      var ch = src[i];
      if (ch === '\n') { T.push({k:'NL',v:'\n',line:line}); line++; i++; continue; }
      if (ch === '\t') { T.push({k:'TAB',v:'\t',line:line}); i++; continue; }
      if (ch === ' ') { T.push({k:'WS',v:' ',line:line}); i++; continue; }
      if (ch === '/' && src[i+1] === '/') {
        var cm = ''; while (i < src.length && src[i] !== '\n') { cm += src[i]; i++; }
        T.push({k:'COMMENT',v:cm,line:line}); continue;
      }
      if (ch === '"') {
        var s = '', j = i+1;
        while (j < src.length && src[j] !== '"') { if (src[j]==='\\') j++; s += src[j]; j++; }
        T.push({k:'STR',v:s,line:line}); i = j+1; continue;
      }
      if (/[0-9]/.test(ch)) {
        var num = '';
        while (i < src.length && /[0-9.]/.test(src[i])) num += src[i++];
        T.push({k:'NUM',v:num.indexOf('.')>=0?parseFloat(num):parseInt(num),line:line}); continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        var w = '';
        while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) w += src[i++];
        T.push({k:KW.has(w)?'KW':'ID',v:w,line:line}); continue;
      }
      var op2 = src.substr(i, 2);
      if ('<<,>>,==,!=,>=,<=,->,=>,::,..'.split(',').indexOf(op2) >= 0) {
        T.push({k:'OP',v:op2,line:line}); i+=2; continue;
      }
      T.push({k:'OP',v:ch,line:line}); i++;
    }
    return T;
  }

  // ── Parser ────────────────────────────────────────────────────────
  function parse(src) {
    var T = tokenize(src), p = 0;
    function pk() { return T[p] || {k:'EOF',v:'',line:0}; }
    function nx() { return T[p++] || {k:'EOF',v:'',line:0}; }
    function skipNL() { while (pk().k === 'NL') p++; }

    function parseProgram() {
      var fns = [];
      while (pk().k !== 'EOF') {
        skipNL(); while (pk().k === 'TAB') p++;
        if (pk().k === 'EOF') break;
        if (pk().v === 'd') { skipDecl(); continue; }
        var fn = parseFunc();
        if (fn) fns.push(fn); else p++;
      }
      return fns;
    }
    function skipDecl() { nx(); while (pk().k !== 'EOF' && pk().k !== 'NL') nx(); }

    function parseFunc() {
      var isAI=false, isAsync=false, isCT=false, line=pk().line, fmods=[];
      if (pk().k==='ID' && pk().v==='u' && T[p+1] && T[p+1].v==='f') { isAI=true; nx(); }
      if (pk().v==='a') { isAsync=true; nx(); }
      if (pk().v==='z') { isCT=true; nx(); }
      if (pk().v !== 'f') return null;
      nx();
      while (pk().k==='OP' && pk().v[0]==='+') fmods.push(nx().v);
      var name = pk().k==='ID' ? nx().v : '?';
      if (pk().v==='[') { while (p<T.length && nx().v !== ']') {} }
      var params = [];
      if (pk().v==='(') {
        nx();
        while (pk().v !== ')' && pk().k !== 'EOF') {
          skipNL(); while (pk().k==='TAB') p++;
          if (pk().v===')') break;
          if (pk().k==='ID'||pk().k==='KW') {
            var pn = nx().v, pt = '';
            if (pk().v===':') { nx(); pt = parseTypeExpr(); }
            params.push({name:pn, type:pt});
          }
          if (pk().v===',') nx(); skipNL();
        }
        if (pk().v===')') nx();
      }
      var ret=null, errors=[];
      if (pk().v==='->') { nx(); ret=parseTypeExpr(); }
      while (pk().v==='!') { nx(); errors.push(pk().k==='ID'?nx().v:'?'); }
      skipNL();
      var body = parseBody();
      return {kind:'Function',name:name,params:params,ret:ret,errors:errors,
              body:body,is_async:isAsync,is_ct:isCT,is_ai:isAI,mods:fmods,line:line};
    }

    function parseTypeExpr() {
      var t='';
      while (pk().k!=='EOF') {
        var q=pk();
        if (q.k==='NL'||q.v===','||q.v===')'||q.v==='!'||q.v==='=>') break;
        if (q.v==='->' && t) break;
        t += nx().v;
      }
      return t.trim();
    }

    function parseBody() {
      var stmts=[];
      while (pk().k==='NL') p++;
      while (pk().k==='TAB') {
        p++; while (pk().k==='TAB') p++;
        if (pk().k==='NL'||pk().k==='EOF') { skipNL(); continue; }
        var s=parseStmt(); if (s) stmts.push(s); skipNL();
      }
      return stmts;
    }

    function parseStmt() {
      var line=pk().line;
      if (pk().v==='r' && T[p+1] && T[p+1].v==='=>') { nx();nx(); return {kind:'Return',expr:parseExpr(),line:line}; }
      if (pk().v==='x' && T[p+1] && T[p+1].k==='ID') {
        nx(); var et=nx().v; if (pk().v==='(') skipParens();
        return {kind:'ErrorThrow',typ:et,line:line};
      }
      if (pk().v==='<<' && T[p+1] && T[p+1].v==='(') {
        nx();nx(); var tb=[];
        while (pk().v!==')' && pk().k!=='EOF') {
          skipNL(); while (pk().k==='TAB') p++;
          if (pk().v===')') break;
          var ts=parseStmt(); if (ts) tb.push(ts); skipNL();
        }
        if (pk().v===')') nx();
        return {kind:'TransactionBlock',body:tb,line:line};
      }
      var expr=parseExpr(); if (!expr) return null;
      if (pk().v==='?') { nx(); var then=parseStmt(); return {kind:'Guard',left:expr,right:then,line:line}; }
      if (pk().v==='=' && expr.kind==='Identifier') { nx(); return {kind:'Assignment',lhs:expr,rhs:parseExpr(),line:line}; }
      if (pk().v==='<<') { nx(); return {kind:'Patch',target:expr,fields:parseExpr(),line:line}; }
      return {kind:'ExprStmt',expr:expr,line:line};
    }

    function parseExpr() {
      var left=parsePrimary(); if (!left) return null;
      while (pk().k==='OP' && '+ - * / % < > == != >= <= & | ..'.split(' ').indexOf(pk().v)>=0) {
        var op=nx().v, right=parsePrimary();
        left={kind:'BinOp',op:op,left:left,right:right,line:left.line};
      }
      return left;
    }

    function parsePrimary() {
      while (pk().k==='NL') p++;
      var t=pk(), line=t.line;
      if (t.k==='NUM') { nx(); return {kind:'Literal',value:t.v,typ:'num',line:line}; }
      if (t.k==='STR') { nx(); return {kind:'Literal',value:t.v,typ:'str',line:line}; }
      if (t.v==='none'||t.v==='true'||t.v==='false'||t.v==='w') {
        nx(); return {kind:'Identifier',name:t.v,line:line};
      }
      if (t.k==='ID'||t.k==='KW') { nx(); return parseSuffix({kind:'Identifier',name:t.v,line:line}); }
      if (t.v==='(') { nx(); var e=parseExpr(); if(pk().v===')') nx(); return e; }
      if (t.v==='{') { return parseObj(); }
      if (t.v==='[') { return parseArr(); }
      return null;
    }

    function parseSuffix(nd) {
      while (true) {
        if (pk().v==='.') { nx(); var f=(pk().k==='ID'||pk().k==='KW')?nx().v:'?'; nd={kind:'Member',obj:nd,attr:f,line:nd.line}; }
        else if (pk().v==='(') {
          nx(); var args=[];
          while (pk().v!==')' && pk().k!=='EOF') {
            skipNL(); while(pk().k==='TAB') p++;
            var arg=parseLambdaOrExpr(); if(arg) args.push(arg);
            if(pk().v===',') nx(); skipNL();
          }
          if(pk().v===')') nx(); nd={kind:'Call',func:nd,args:args,line:nd.line};
        } else if (pk().v==='[') {
          nx(); var idx=parseExpr(); if(pk().v===']') nx();
          nd={kind:'BinOp',op:'[]',left:nd,right:idx,line:nd.line};
        } else break;
      }
      return nd;
    }

    function parseLambdaOrExpr() {
      var saved=p;
      if (pk().k==='ID' && T[p+1] && T[p+1].v==='=>') {
        var pn=pk().v; nx();nx(); var body=parseExpr();
        return {kind:'Lambda',params:[{name:pn}],body:body,line:T[saved].line};
      }
      p=saved; return parseExpr();
    }
    function parseObj() {
      nx(); var pairs=[];
      while (pk().v!=='}' && pk().k!=='EOF') {
        skipNL(); while(pk().k==='TAB') p++;
        if (pk().v==='}') break;
        var key=(pk().k==='ID'||pk().k==='KW'||pk().k==='STR')?nx().v:'?';
        if(pk().v===':') nx(); var val=parseExpr();
        pairs.push({key:key,value:val}); if(pk().v===',') nx(); skipNL();
      }
      if(pk().v==='}') nx(); return {kind:'Object',pairs:pairs,line:0};
    }
    function parseArr() {
      nx(); var elems=[];
      while (pk().v!==']' && pk().k!=='EOF') {
        var e=parseExpr(); if(e) elems.push(e); if(pk().v===',') nx();
      }
      if(pk().v===']') nx(); return {kind:'Array',elements:elems,line:0};
    }
    function skipParens() {
      if(pk().v!=='(') return; var d=0;
      while(pk().k!=='EOF') { if(pk().v==='(') d++; if(pk().v===')') { d--;nx();if(d<=0) return; continue; } nx(); }
    }

    return parseProgram();
  }

  // ── AST walk ──────────────────────────────────────────────────────
  var RA = 'body left right lhs rhs expr args elements func obj target fields pairs'.split(' ');
  function walk(n, fn) {
    if (!n) return; fn(n);
    RA.forEach(function(a) {
      var c=n[a]; if (!c) return;
      if (Array.isArray(c)) c.forEach(function(x) { if (x&&x.kind) walk(x,fn); });
      else if (c.kind) walk(c,fn);
    });
  }
  function estr(n) {
    if (!n) return '?'; if (typeof n==='string') return n;
    var k=n.kind;
    if (k==='Identifier') return n.name||'?';
    if (k==='Member') return estr(n.obj)+'.'+n.attr;
    if (k==='Literal') return String(n.value);
    if (k==='BinOp') return n.op==='[]' ? estr(n.left)+'['+estr(n.right)+']' : estr(n.left)+' '+n.op+' '+estr(n.right);
    if (k==='Call') return estr(n.func)+'(...)';
    return n.name||n.value||k||'?';
  }

  // ── Analyze ───────────────────────────────────────────────────────
  function analyze(src) { return parse(src).map(analyzeFn); }

  function analyzeFn(fn) {
    var doc = {name:fn.name, params:fn.params, ret:fn.ret, errors:fn.errors, facts:[], _s:{}, line:fn.line};
    function add(c,s,d) { var k=c+'|'+s+'|'+d; if(doc._s[k]) return; doc._s[k]=1; doc.facts.push({category:c,subject:s,detail:d}); }

    // Signature
    fn.params.forEach(function(p) {
      add('SIGNATURE',p.name,(p.type&&p.type.indexOf('+M')>=0)?'mutable (+M)':'read-only (-M default)');
      if (p.type&&p.type.indexOf('+R')>=0) add('SIGNATURE',p.name,'heap-allocated (+R)');
      if (p.type&&p.type.indexOf('+N')>=0) add('SIGNATURE',p.name,'nullable (+N)');
    });
    if (fn.ret) add('SIGNATURE','returns',fn.ret);
    fn.errors.forEach(function(e) { add('SIGNATURE',e,'declared throwable'); });
    if (fn.is_async) add('SIGNATURE','async','fiber (+A)');
    if (fn.is_ct) add('SIGNATURE','compiletime','z f');
    if (fn.is_ai) add('SIGNATURE','ai-managed','u f');
    fn.mods.forEach(function(m) {
      if (m.indexOf('+E')>=0) add('SIGNATURE','effectful','+E');
      if (m.indexOf('+D')>=0) add('SIGNATURE','nondeterministic','+D');
      if (m.indexOf('+V')>=0) add('SIGNATURE','vectorizable','+V');
    });

    // Purity
    var hasEff=false, hasND=false;
    var EFF='File. HTTP. Log. System. Database. print log send emit save delete write'.split(' ');
    var ND='Random Time.now Math.random'.split(' ');
    walk({kind:'_',body:fn.body}, function(n) {
      if (n.kind==='Call') { var c=estr(n.func); EFF.forEach(function(e){if(c.indexOf(e)>=0)hasEff=true;}); ND.forEach(function(e){if(c.indexOf(e)>=0)hasND=true;}); }
    });
    if (!hasEff&&!fn.is_async) add('PURITY','pure','no side effects');
    if (!hasND) add('PURITY','deterministic','same inputs → same output');
    if (!hasEff&&!hasND&&!fn.is_async) add('PURITY','referentially transparent','can replace with value');

    // Body walk — reads, writes, guards, throws, calls, returns, txns, iterates
    var pn={}; fn.params.forEach(function(p){pn[p.name]=1;});
    var assigns={}, readSet={};
    walk({kind:'_',body:fn.body}, function(n) {
      var k=n.kind;
      if (k==='Member') {
        var o=estr(n.obj);
        if(pn[o]) add('READS',o+'.'+n.attr,'field access');
        if(o==='t') add('READS','t.'+n.attr,'instance field');
        if(o[0]&&o[0]===o[0].toUpperCase()&&o!=='?') add('READS',o+'.'+n.attr,'global (+G)');
      }
      if (k==='Assignment') {
        var tgt=estr(n.lhs), val=estr(n.rhs);
        add('WRITES',tgt,'assigned from '+val);
        assigns[tgt]=(assigns[tgt]||0)+1;
        if(assigns[tgt]>1) add('DATA_FLOW',tgt,'overwritten');
        if(n.lhs&&n.lhs.kind==='Identifier') {
          if(pn[n.lhs.name]) add('DATA_FLOW',n.lhs.name,'shadows parameter');
        }
      }
      if (k==='Patch') add('WRITES',estr(n.target),'atomic MVCC patch (<<)');
      if (k==='Guard') {
        var cond=estr(n.left), then=n.right;
        if(then&&then.kind==='ErrorThrow') add('GUARDS',then.typ||'?','when '+cond);
        else if(then&&then.kind==='Return') add('GUARDS','early return','returns '+estr(then.expr)+' when '+cond);
      }
      if (k==='ErrorThrow') add('THROWS',n.typ||'?','thrown explicitly');
      if (k==='Call') {
        var f=n.func;
        if(f&&f.kind==='Member') {
          var recv=estr(f.obj), meth=f.attr;
          add('CALLS',recv+'.'+meth,'method call');
          if('on map filter reduce take sort find first last'.split(' ').indexOf(meth)>=0)
            add('ITERATES',recv,'.'+meth+'()');
        } else add('CALLS',estr(f),(n.args||[]).length+' args');
      }
      if (k==='Return') add('RETURNS',estr(n.expr),'return value');
      if (k==='TransactionBlock') {
        var patches=[]; walk(n,function(c){if(c.kind==='Patch')patches.push(estr(c.target));});
        add('TRANSACTION','atomic block',patches.length+' patches on '+patches.join(', '));
      }
      if (k==='Identifier') readSet[n.name]=1;
    });

    // Data flow
    fn.params.forEach(function(p) { if(!readSet[p.name]&&p.name!=='t') add('DATA_FLOW',p.name,'unused parameter'); });

    // Complexity
    var stmts=0,branches=0,maxD=0;
    function wC(n,d){if(!n)return;stmts++;if(d>maxD)maxD=d;if(n.kind==='Guard')branches++;
      RA.forEach(function(a){var c=n[a];if(Array.isArray(c))c.forEach(function(x){if(x&&x.kind)wC(x,d+1);});else if(c&&c.kind)wC(c,d+1);});}
    (fn.body||[]).forEach(function(s){wC(s,0);});
    add('COMPLEXITY','statements',String(stmts));
    add('COMPLEXITY','branches',String(branches));
    var score=stmts+branches*2+maxD*3;
    add('COMPLEXITY','rating',score<=3?'trivial':score<=10?'simple':score<=25?'moderate':'complex');

    // Patterns
    var guards=by(doc,'GUARDS'),writes=by(doc,'WRITES'),throws=by(doc,'THROWS');
    var iterates=by(doc,'ITERATES'),txns=by(doc,'TRANSACTION'),returns=by(doc,'RETURNS');
    if(guards.length) add('PATTERNS','guard-and-throw',guards.length+' precondition(s)');
    if(txns.length) add('PATTERNS','transactional','atomic state modification');
    if(!writes.length&&!throws.length&&returns.length) add('PATTERNS','pure transform','computes and returns');
    if(iterates.length>=2) add('PATTERNS','pipeline',iterates.map(function(i){return i.detail;}).join(' → '));
    if(fn.params.length>=6) add('SMELLS','many params',fn.params.length+' parameters');

    // Synopsis
    var syn = [];
    if(txns.length) syn.push('Transaction');
    else if(by(doc,'PATTERNS').some(function(f){return f.subject==='pure transform';})) syn.push('Pure transform');
    else if(iterates.length) syn.push('Pipeline');
    else if(returns.length) syn.push('Computation');
    else syn.push('Procedure');
    syn.push('over '+fn.params.slice(0,3).map(function(p){return p.name;}).join(', '));
    if(throws.length) syn.push('(fails: '+throws.map(function(t){return t.subject;}).join(', ')+')');
    if(!hasEff) syn.push('(pure)');
    add('SYNOPSIS','one-line',syn.join(' '));

    // Contract
    if(guards.length) add('CONTRACT','preconditions',guards.map(function(g){return g.subject+' '+g.detail;}).join('; '));
    else add('CONTRACT','preconditions','none');
    var mvcc=writes.filter(function(w){return w.detail.indexOf('<<')>=0;});
    if(mvcc.length) add('CONTRACT','postconditions','atomically modifies: '+mvcc.map(function(w){return w.subject;}).join(', '));
    else if(returns.length) add('CONTRACT','postconditions','returns '+returns[0].subject);
    var inv=[]; if(!hasEff)inv.push('pure'); if(!hasND)inv.push('deterministic');
    add('CONTRACT','invariants',inv.join(', ')||'none proven');
    if(!hasEff&&!writes.length) add('SAFETY','provably safe','no shared state, no side effects');
    add('CONTRACT','testability',(!hasEff&&!hasND&&fn.params.length<=3)?'highly testable':'needs setup');

    // Error docs
    throws.forEach(function(t) {
      var trigger=guards.filter(function(g){return g.subject===t.subject;});
      add('ERROR_DOC',t.subject,trigger.length?'thrown '+trigger[0].detail:'thrown explicitly');
    });

    // Side effects
    add('SIDE_EFFECTS','summary',mvcc.length?'modifies '+mvcc.map(function(w){return w.subject;}).join(', ')+' via MVCC':'none — pure function');

    return doc;
  }
  function by(doc,cat) { return doc.facts.filter(function(f){return f.category===cat;}); }

  // ── 20 Language Templates ─────────────────────────────────────────
  var LANG = {
    en: {SYNOPSIS:'→ {d}',SIGNATURE:'{s}: {d}',PURITY:'{d}',READS:'reads {s}',WRITES:'modifies {s} ({d})',
         GUARDS:'throws {s} {d}',THROWS:'can throw {s}',CALLS:'calls {s}',RETURNS:'returns {d}',
         TRANSACTION:'{d}',ITERATES:'iterates {s} via {d}',CONTRACT:'{s}: {d}',SAFETY:'{s}: {d}',
         PATTERNS:'pattern: {s} — {d}',COMPLEXITY:'{s}: {d}',ERROR_DOC:'@throws {s} — {d}',
         SIDE_EFFECTS:'effects: {d}',DATA_FLOW:'{s}: {d}',SMELLS:'⚠ {s}: {d}'},
    es: {READS:'lee {s}',WRITES:'modifica {s} ({d})',GUARDS:'lanza {s} {d}',
         THROWS:'puede lanzar {s}',CALLS:'llama a {s}',RETURNS:'devuelve {d}',
         ERROR_DOC:'@lanza {s} — {d}',SIDE_EFFECTS:'efectos: {d}'},
    fr: {READS:'lit {s}',WRITES:'modifie {s} ({d})',GUARDS:'lance {s} {d}',
         THROWS:'peut lancer {s}',CALLS:'appelle {s}',RETURNS:'retourne {d}',
         ERROR_DOC:'@lance {s} — {d}',SIDE_EFFECTS:'effets: {d}'},
    de: {READS:'liest {s}',WRITES:'ändert {s} ({d})',GUARDS:'wirft {s} {d}',
         THROWS:'kann {s} werfen',CALLS:'ruft {s} auf',RETURNS:'gibt {d} zurück',
         ERROR_DOC:'@wirft {s} — {d}',SIDE_EFFECTS:'Effekte: {d}'},
    pt: {READS:'lê {s}',WRITES:'modifica {s} ({d})',GUARDS:'lança {s} {d}',
         THROWS:'pode lançar {s}',CALLS:'chama {s}',RETURNS:'retorna {d}',
         ERROR_DOC:'@lança {s} — {d}',SIDE_EFFECTS:'efeitos: {d}'},
    it: {READS:'legge {s}',WRITES:'modifica {s} ({d})',GUARDS:'lancia {s} {d}',
         THROWS:'può lanciare {s}',CALLS:'chiama {s}',RETURNS:'restituisce {d}',
         ERROR_DOC:'@lancia {s} — {d}',SIDE_EFFECTS:'effetti: {d}'},
    ru: {READS:'читает {s}',WRITES:'изменяет {s} ({d})',GUARDS:'бросает {s} {d}',
         THROWS:'может бросить {s}',CALLS:'вызывает {s}',RETURNS:'возвращает {d}',
         ERROR_DOC:'@бросает {s} — {d}',SIDE_EFFECTS:'эффекты: {d}'},
    uk: {READS:'читає {s}',WRITES:'змінює {s} ({d})',GUARDS:'кидає {s} {d}',
         THROWS:'може кинути {s}',CALLS:'викликає {s}',RETURNS:'повертає {d}',
         ERROR_DOC:'@кидає {s} — {d}',SIDE_EFFECTS:'ефекти: {d}'},
    he: {READS:'{s} נקרא',WRITES:'{s} משתנה ({d})',GUARDS:'זורק {s} כאשר {d}',
         THROWS:'עלול לזרוק {s}',CALLS:'קורא ל-{s}',RETURNS:'מחזיר {d}',
         ERROR_DOC:'@זורק {s} — {d}',SIDE_EFFECTS:'תופעות לוואי: {d}'},
    ar: {READS:'يقرأ {s}',WRITES:'يعدل {s} ({d})',GUARDS:'يرمي {s} عندما {d}',
         THROWS:'قد يرمي {s}',CALLS:'يستدعي {s}',RETURNS:'يرجع {d}',
         ERROR_DOC:'@يرمي {s} — {d}',SIDE_EFFECTS:'آثار: {d}'},
    zh: {READS:'读取 {s}',WRITES:'修改 {s}（{d}）',GUARDS:'当 {d} 时抛出 {s}',
         THROWS:'可能抛出 {s}',CALLS:'调用 {s}',RETURNS:'返回 {d}',
         ERROR_DOC:'@抛出 {s} — {d}',SIDE_EFFECTS:'副作用: {d}'},
    ja: {READS:'{s} を読み取ります',WRITES:'{s} を変更（{d}）',GUARDS:'{d} 時 {s} をスロー',
         THROWS:'{s} の可能性',CALLS:'{s} を呼出',RETURNS:'{d} を返す',
         ERROR_DOC:'@スロー {s} — {d}',SIDE_EFFECTS:'副作用: {d}'},
    ko: {READS:'{s} 읽기',WRITES:'{s} 수정 ({d})',GUARDS:'{d} 시 {s} 던짐',
         THROWS:'{s} 가능',CALLS:'{s} 호출',RETURNS:'{d} 반환',
         ERROR_DOC:'@던짐 {s} — {d}',SIDE_EFFECTS:'부작용: {d}'},
    hi: {READS:'{s} पढ़ता है',WRITES:'{s} बदलता है ({d})',GUARDS:'{d} पर {s} फेंकता है',
         THROWS:'{s} फेंक सकता है',CALLS:'{s} कॉल',RETURNS:'{d} लौटाता है',
         ERROR_DOC:'@फेंकता {s} — {d}',SIDE_EFFECTS:'प्रभाव: {d}'},
    vi: {READS:'đọc {s}',WRITES:'sửa {s} ({d})',GUARDS:'ném {s} khi {d}',
         THROWS:'có thể ném {s}',CALLS:'gọi {s}',RETURNS:'trả về {d}',
         ERROR_DOC:'@ném {s} — {d}',SIDE_EFFECTS:'tác dụng phụ: {d}'},
    sw: {READS:'inasoma {s}',WRITES:'inabadilisha {s} ({d})',GUARDS:'inatupa {s} wakati {d}',
         THROWS:'inaweza kutupa {s}',CALLS:'inaita {s}',RETURNS:'inarudisha {d}',
         ERROR_DOC:'@inatupa {s} — {d}',SIDE_EFFECTS:'athari: {d}'},
    th: {READS:'อ่าน {s}',WRITES:'แก้ไข {s} ({d})',GUARDS:'โยน {s} เมื่อ {d}',
         THROWS:'อาจโยน {s}',CALLS:'เรียก {s}',RETURNS:'คืน {d}',
         ERROR_DOC:'@โยน {s} — {d}',SIDE_EFFECTS:'ผลข้างเคียง: {d}'},
    tr: {READS:'{s} okur',WRITES:'{s} değiştirir ({d})',GUARDS:'{d} durumunda {s} fırlatır',
         THROWS:'{s} fırlatabilir',CALLS:'{s} çağırır',RETURNS:'{d} döndürür',
         ERROR_DOC:'@fırlatır {s} — {d}',SIDE_EFFECTS:'yan etkiler: {d}'},
    pl: {READS:'czyta {s}',WRITES:'modyfikuje {s} ({d})',GUARDS:'rzuca {s} gdy {d}',
         THROWS:'może rzucić {s}',CALLS:'wywołuje {s}',RETURNS:'zwraca {d}',
         ERROR_DOC:'@rzuca {s} — {d}',SIDE_EFFECTS:'efekty: {d}'},
    nl: {READS:'leest {s}',WRITES:'wijzigt {s} ({d})',GUARDS:'gooit {s} als {d}',
         THROWS:'kan {s} gooien',CALLS:'roept {s} aan',RETURNS:'geeft {d} terug',
         ERROR_DOC:'@gooit {s} — {d}',SIDE_EFFECTS:'effecten: {d}'},
  };
  var LANGUAGES = Object.keys(LANG);

  var ORDER = ['SYNOPSIS','SIGNATURE','PURITY','GUARDS','THROWS','TRANSACTION','READS','WRITES',
               'ITERATES','CALLS','RETURNS','PATTERNS','DATA_FLOW','SMELLS','COMPLEXITY',
               'CONTRACT','ERROR_DOC','SIDE_EFFECTS','SAFETY'];

  function tmpl(lang,cat) { return (LANG[lang]||{})[cat] || (LANG.en||{})[cat] || '{s}: {d}'; }
  function fmt(t,s,d) { return t.replace('{s}',s).replace('{d}',d); }

  function toProse(doc, lang) {
    var L=[], seen={};
    var sig=doc.name+'('+doc.params.map(function(p){return p.name;}).join(', ')+')';
    if(doc.ret) sig+=' → '+doc.ret; L.push(sig);
    ORDER.forEach(function(cat) {
      doc.facts.forEach(function(f) {
        if(f.category!==cat) return;
        var k=f.category+f.subject+f.detail; if(seen[k]) return; seen[k]=1;
        L.push('  '+fmt(tmpl(lang||'en',cat),f.subject,f.detail));
      });
    }); return L.join('\n');
  }

  // ── YUIDoc-style doc block ────────────────────────────────────────
  function toDocBlock(doc, lang) {
    lang=lang||'en'; var L=['/**'];
    var syn=by(doc,'SYNOPSIS'); if(syn.length) L.push(' * '+syn[0].detail);
    L.push(' *');
    doc.params.forEach(function(p) {
      var reads=by(doc,'READS').filter(function(f){return f.subject.indexOf(p.name+'.')===0;});
      var desc=reads.length?reads.map(function(r){return r.subject.split('.').pop();}).join(', '):'';
      L.push(' * @param {'+( p.type||'?')+'} '+p.name+(desc?' — accesses: '+desc:''));
    });
    if(doc.ret&&doc.ret!=='none') {
      var rd=by(doc,'RETURNS'); L.push(' * @return {'+ doc.ret+'}'+(rd.length?' '+rd[0].detail:''));
    }
    by(doc,'ERROR_DOC').forEach(function(f) { L.push(' * @throws {'+f.subject+'} '+f.detail); });
    var inv=by(doc,'CONTRACT').filter(function(f){return f.subject==='invariants';});
    if(inv.length&&inv[0].detail!=='none proven') L.push(' * @invariant '+inv[0].detail);
    var pre=by(doc,'CONTRACT').filter(function(f){return f.subject==='preconditions';});
    if(pre.length&&pre[0].detail!=='none') L.push(' * @precondition '+pre[0].detail);
    var eff=by(doc,'SIDE_EFFECTS'); if(eff.length) L.push(' * @effects '+eff[0].detail);
    L.push(' */'); return L.join('\n');
  }

  // ── Syntax highlighting ───────────────────────────────────────────
  function highlight(src) {
    var toks=tokenize(src), html='';
    toks.forEach(function(t) {
      var v = String(t.v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      if (t.k==='KW') html += '<span class="u-kw">'+v+'</span>';
      else if (t.k==='ID' && v[0]===v[0].toUpperCase() && /[A-Z]/.test(v[0]))
        html += '<span class="u-type">'+v+'</span>';
      else if (t.k==='ID') html += '<span class="u-id">'+v+'</span>';
      else if (t.k==='NUM') html += '<span class="u-num">'+v+'</span>';
      else if (t.k==='STR') html += '<span class="u-str">"'+v+'"</span>';
      else if (t.k==='COMMENT') html += '<span class="u-cmt">'+v+'</span>';
      else if (t.k==='OP') html += '<span class="u-op">'+v+'</span>';
      else if (t.k==='NL') html += '\n';
      else if (t.k==='TAB') html += '\t';
      else html += v;
    });
    return html;
  }

  function highlightWithDocs(src, lang) {
    var docs = analyze(src);
    var docsByLine = {};
    docs.forEach(function(d) { docsByLine[d.line] = d; });

    var toks = tokenize(src), html = '', curLine = 1;
    toks.forEach(function(t) {
      // Insert doc block before function line
      if (t.line > curLine) {
        for (var l = curLine+1; l <= t.line; l++) {
          if (docsByLine[l]) {
            var block = toDocBlock(docsByLine[l], lang);
            html += '<span class="u-docblock" data-fn="'+docsByLine[l].name+'">'+
                    block.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+
                    '</span>\n';
          }
        }
        curLine = t.line;
      }
      var v = String(t.v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      if (t.k==='KW') html += '<span class="u-kw">'+v+'</span>';
      else if (t.k==='ID' && /^[A-Z]/.test(t.v)) html += '<span class="u-type">'+v+'</span>';
      else if (t.k==='ID') html += '<span class="u-id">'+v+'</span>';
      else if (t.k==='NUM') html += '<span class="u-num">'+v+'</span>';
      else if (t.k==='STR') html += '<span class="u-str">"'+v+'"</span>';
      else if (t.k==='COMMENT') html += '<span class="u-cmt">'+v+'</span>';
      else if (t.k==='OP') html += '<span class="u-op">'+v+'</span>';
      else if (t.k==='NL') html += '\n';
      else if (t.k==='TAB') html += '\t';
      else html += v;
    });
    return html;
  }

  function toJSON(doc) {
    return {name:doc.name, params:doc.params, ret:doc.ret, errors:doc.errors, facts:doc.facts};
  }

  return {
    analyze:analyze, toProse:toProse, toDocBlock:toDocBlock, toJSON:toJSON,
    highlight:highlight, highlightWithDocs:highlightWithDocs,
    parse:parse, LANGUAGES:LANGUAGES
  };
})();
if (typeof module !== 'undefined') module.exports = UDoc;
