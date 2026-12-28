
/* The playground uses plain textareas, so CodeMirror may be absent. The
   translators themselves need nothing but acorn -- only the editor wiring did.
   Stubbing it here keeps this file usable headless (the validation harness runs
   it in node) and in a page that has no editor. */
if (typeof CodeMirror === 'undefined') {
  var CodeMirror = function () { return null; };
  CodeMirror.defineMode = function () {};
  CodeMirror.defineMIME = function () {};
  CodeMirror.fromTextArea = function () {
    return { on: function () {}, setValue: function () {}, getValue: function () { return ''; },
             refresh: function () {}, setOption: function () {} };
  };
}

/* U translators — JavaScript / TypeScript / Python -> U.
   Extracted from the js-to-u prototype. Entry points: convertJS(src),
   convertPy(src). Requires acorn for the JS/TS paths; the Python path is
   a hand-written scanner. Liberal in what it accepts, strict in what it
   emits -- output is fed to the real u2c, so 'looks like U' is not
   enough. */

// U Mode inline
(function(C){"use strict";C.defineMode("u-lang",function(){var k=new Set("a c d e f o r t w x z".split(" ")),l=new Set(["none","true","false"]),t=new Set("I N S L B Q U".split(" "));return{startState:()=>({ic:false}),token:function(s,st){if(st.ic){if(s.match("*/")){st.ic=false;return"u-comment"}s.next();return"u-comment"}if(s.match("/*")){st.ic=true;return"u-comment"}if(s.match("//")){s.skipToEnd();return"u-comment"}if(s.match('"')){while(!s.eol()){var c=s.next();if(c==="\\")s.next();else if(c==='"')break}return"u-string"}if(s.match(/^-?\d+(\.\d+)?([eE][+-]?\d+)?/))return"u-number";if(s.match(/^[+-][A-Z](\([^)]*\))?/))return"u-modifier";if(s.match("=>")||s.match("??")||s.match("?.")||s.match("::")||s.match("...")||s.match("..")||s.match("!=")||s.match("==")||s.match(">=")||s.match("<=")||s.match("+=")||s.match("-="))return"u-operator";if(s.match(/^[?!@&|<>+\-*\/%=^~]/))return"u-operator";if(s.match(/^[a-zA-Z_]\w*/)){var w=s.current();if(k.has(w))return"u-keyword";if(l.has(w))return"u-bool";if(t.has(w)&&w.length===1)return"u-type";if(w[0]===w[0].toUpperCase()&&w.length>1&&/[a-z]/.test(w))return"u-type";return"u-ident"}if(s.match(/^[(){}\[\]:;,.]/))return"u-operator";s.next();return null},lineComment:"//"}}); C.defineMIME("text/x-u","u-lang")})(CodeMirror);

var EX={javascript:[
["Hello World","function greet(name) {\n  return \"Hello, \" + name + \"!\";\n}\nconsole.log(greet(\"World\"));"],
["Fibonacci","function fib(n) {\n  if (n < 2) return n;\n  return fib(n - 1) + fib(n - 2);\n}"],
["Factorial","function factorial(n) {\n  if (n <= 1) return 1;\n  return n * factorial(n - 1);\n}"],
["Map + Filter","var nums = [1, 2, 3, 4, 5];\nvar result = nums\n  .filter(x => x > 2)\n  .map(x => x * 2);"],
["Reduce sum","function sum(arr) {\n  return arr.reduce((acc, val) => acc + val, 0);\n}"],
["Find first","function findBig(arr) {\n  return arr.find(x => x > 100);\n}"],
["Class + method","class Point {\n  constructor(x, y) {\n    this.x = x;\n    this.y = y;\n  }\n  distanceTo(other) {\n    var dx = this.x - other.x;\n    var dy = this.y - other.y;\n    return Math.sqrt(dx * dx + dy * dy);\n  }\n}"],
["Inheritance","class Shape {\n  area() { return 0; }\n}\nclass Circle extends Shape {\n  constructor(r) { super(); this.r = r; }\n  area() { return 3.14159 * this.r * this.r; }\n}"],
["Null guard","function safeDivide(a, b) {\n  if (b === 0) return null;\n  return a / b;\n}"],
["Clamp","function clamp(val, lo, hi) {\n  if (val < lo) return lo;\n  if (val > hi) return hi;\n  return val;\n}"],
["String ops","function normalize(s) {\n  return s.strip().toLowerCase().replace(/ /g, \"_\");\n}"],
["Higher-order","function apply(fn, value) {\n  return fn(value);\n}\nvar result = apply(x => x * 2, 21);"],
["Default param","function greet(name = \"World\") {\n  return \"Hello, \" + name;\n}"],
["Ternary chain","function classify(n) {\n  return n > 0 ? \"positive\" : n < 0 ? \"negative\" : \"zero\";\n}"],
["Object literal","var config = {\n  host: \"localhost\",\n  port: 5432,\n  debug: false\n};"],
["Arrow fns","var double = x => x * 2;\nvar add = (a, b) => a + b;\nvar greet = name => \"Hi \" + name;"],
["Split + map","var text = \"hello world foo\";\nvar lengths = text.split(\" \").map(w => w.length);"],
["For loop","function sumRange(n) {\n  var total = 0;\n  for (var i = 1; i <= n; i++) {\n    total += i;\n  }\n  return total;\n}"],
["Async","async function fetchData(url) {\n  var response = await fetch(url);\n  return response.json();\n}"],
["Set check","function hasItem(s, item) {\n  return s.has(item);\n}"],
["typeof guard","function isNum(val) {\n  if (typeof val === 'number') return true;\n  return false;\n}"],
["Template literal","function greet(name, age) {\n  return \`Hello \${name}, you are \${age}\`;\n}"]
],python:[
["Hello World","def greet(name):\n    return f\"Hello, {name}!\"\nprint(greet(\"World\"))"],
["Fibonacci","def fib(n):\n    if n < 2:\n        return n\n    return fib(n - 1) + fib(n - 2)"],
["Factorial","def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)"],
["List comp","nums = [1, 2, 3, 4, 5]\nresult = [x * 2 for x in nums if x > 2]"],
["Class","class Point:\n    def __init__(self, x, y):\n        self.x = x\n        self.y = y\n    def distance_to(self, other):\n        dx = self.x - other.x\n        dy = self.y - other.y\n        return (dx * dx + dy * dy) ** 0.5"],
["Inheritance","class Shape:\n    def area(self):\n        return 0\n\nclass Circle(Shape):\n    def __init__(self, r):\n        self.r = r\n    def area(self):\n        return 3.14159 * self.r * self.r"],
["Guard","def safe_divide(a, b):\n    if b == 0:\n        return None\n    return a / b"],
["Clamp","def clamp(val, lo, hi):\n    if val < lo:\n        return lo\n    if val > hi:\n        return hi\n    return val"],
["String ops","def normalize(s):\n    return s.strip().lower().replace(\" \", \"_\")"],
["Default param","def greet(name=\"World\"):\n    return f\"Hello, {name}\""],
["Lambda+map","double = lambda x: x * 2\nnums = list(map(double, [1, 2, 3]))"],
["Ternary","def classify(n):\n    return \"positive\" if n > 0 else \"negative\" if n < 0 else \"zero\""],
["Dict","config = {\n    \"host\": \"localhost\",\n    \"port\": 5432,\n    \"debug\": False\n}"],
["For loop","def sum_range(n):\n    total = 0\n    for i in range(1, n + 1):\n        total += i\n    return total"],
["Async","async def fetch_data(url):\n    response = await aiohttp.get(url)\n    return await response.json()"],
["Set check","def has_item(s, item):\n    return item in s"],
["Split+join","def word_count(text):\n    words = text.split(\" \")\n    return len(words)"],
["Type hints","def add(a: int, b: int) -> int:\n    return a + b"],
["Enumerate","def find_index(arr, target):\n    for i, val in enumerate(arr):\n        if val == target:\n            return i\n    return -1"],
["Type check","def is_string(val):\n    return isinstance(val, str)"],
["Type convert","def to_int(val):\n    return int(val)"],
["Decorator","def logged(fn):\n    def wrapper(*args):\n        print(f\"calling {fn.__name__}\")\n        return fn(*args)\n    return wrapper"]
],typescript:[
["Hello World","function greet(name: string): string {\n  return \"Hello, \" + name + \"!\";\n}"],
["Typed function","function add(a: number, b: number): number {\n  return a + b;\n}"],
["Interface","interface Drawable {\n  draw(): void;\n  resize(w: number, h: number): void;\n}"],
["Generic class","class Box<T> {\n  value: T;\n  constructor(val: T) { this.value = val; }\n  get(): T { return this.value; }\n}"],
["Enum","enum Color {\n  Red = 0,\n  Green = 1,\n  Blue = 2\n}"],
["Nullable","function safeDivide(a: number, b: number): number | null {\n  if (b === 0) return null;\n  return a / b;\n}"],
["Array methods","function process(items: number[]): number {\n  return items\n    .filter(x => x > 0)\n    .map(x => x * 2)\n    .reduce((a, b) => a + b, 0);\n}"],
["Class + method","class Point {\n  x: number;\n  y: number;\n  constructor(x: number, y: number) {\n    this.x = x;\n    this.y = y;\n  }\n  distanceTo(other: Point): number {\n    var dx = this.x - other.x;\n    var dy = this.y - other.y;\n    return Math.sqrt(dx * dx + dy * dy);\n  }\n}"],
["Async","async function fetchData(url: string): Promise<string> {\n  var response = await fetch(url);\n  return response.text();\n}"],
["Union type","function format(val: number | string): string {\n  if (typeof val === 'number') return val.toString();\n  return val;\n}"],
["Readonly","interface Config {\n  readonly host: string;\n  readonly port: number;\n}"],
["Record","var scores: Record<string, number> = {\n  alice: 95,\n  bob: 87\n};"],
["Type guard","function isString(val: unknown): val is string {\n  return typeof val === 'string';\n}"],
["Optional param","function greet(name: string, greeting?: string): string {\n  return (greeting || 'Hello') + ', ' + name;\n}"],
["Destructuring","function getXY(point: {x: number, y: number}): [number, number] {\n  var { x, y } = point;\n  return [x, y];\n}"],
["Map/Set","function uniqueWords(text: string): Set<string> {\n  return new Set(text.split(' '));\n}"],
["For...of","function sum(arr: number[]): number {\n  var total = 0;\n  for (var x of arr) total += x;\n  return total;\n}"],
["Switch","function httpStatus(code: number): string {\n  switch(code) {\n    case 200: return 'OK';\n    case 404: return 'Not Found';\n    case 500: return 'Server Error';\n    default: return 'Unknown';\n  }\n}"],
["Try/catch","function safeParse(json: string): any {\n  try {\n    return JSON.parse(json);\n  } catch (e) {\n    return null;\n  }\n}"],
["Generic fn","function first<T>(arr: T[]): T | undefined {\n  return arr[0];\n}"]
]
};

var lang='javascript',srcE,outE,dbt=null;
function popEx(){var s=document.getElementById('examples');if(!s)return;s.innerHTML='<option value="">Load example\u2026</option>';EX[lang].forEach(([n],i)=>{var o=document.createElement('option');o.value=i;o.textContent=n;s.appendChild(o)})}
function loadExample(i){if(i===''||!srcE)return;srcE.setValue(EX[lang][+i][1]);document.getElementById('examples').value=''}
function switchLang(l){lang=l;
  // TypeScript uses JS parser (Acorn) — TS type annotations stripped pre-parse
  var cmMode = (l === 'typescript') ? 'javascript' : l;document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t.dataset.lang===l));document.getElementById('src-lang').textContent=l==='javascript'?'JavaScript':l==='typescript'?'TypeScript':'Python';srcE.setOption('mode',cmMode);popEx();doTranspile()}

// Stock descriptive names for single-letter JS/TS variables
var _STOCK={i:'index',j:'jndex',k:'key',v:'val',n:'num',m:'msg',e:'err',f:'func',a:'arg',b:'buf',c:'ch',d:'data',h:'handle',l:'len',o:'obj',p:'pos',q:'query',r:'res',s:'str',t:'tmp',u:'usr',w:'ww',x:'xx',y:'yy',z:'zz',
I:'II',J:'JJ',K:'Key',V:'Val',N:'Num',A:'Arg',B:'Buf',C:'Ch',D:'Data',E:'Err',F:'Func',G:'Gen',H:'Handle',L:'Len',M:'Msg',O:'Obj',P:'Pos',Q:'Query',R:'Res',S:'Str',T:'Tmp',U:'Usr',W:'WW',X:'XX',Y:'YY',Z:'ZZ'};
var _nameMapJS={};
var _usedJS=new Set();
function uName(nm){if(typeof nm!=='string')return nm;
if(_nameMapJS[nm])return _nameMapJS[nm];
if(nm.length===1&&/[A-Za-z]/.test(nm)){
var base=_STOCK[nm]||(nm+nm);var cand=base;var suf=2;
while(_usedJS.has(cand)){cand=base+suf;suf++}
_usedJS.add(cand);_nameMapJS[nm]=cand;return cand}
_usedJS.add(nm);_nameMapJS[nm]=nm;return nm;}
function inferType(n,ctx){if(!n)return null;ctx=ctx||{};if(n.type==='Literal'){if(typeof n.value==='number')return Number.isInteger(n.value)?'I':'N';if(typeof n.value==='string')return'S';if(typeof n.value==='boolean')return'L';if(n.value===null)return'none'}if(n.type==='TemplateLiteral')return'S';if(n.type==='ArrayExpression')return'[I] +R';if(n.type==='BinaryExpression'){if(['==','!=','<','>','<=','>=','===','!=='].includes(n.operator))return'L';var l=inferType(n.left),r=inferType(n.right);if(l==='N'||r==='N')return'N';if(l==='S'||r==='S')return'S';return'N'}if(n.type==='UnaryExpression'&&n.operator==='!')return'L';if(n.type==='ConditionalExpression')return inferType(n.consequent);return null}

function jx(n){if(!n)return'none';switch(n.type){
case'Literal':if(n.regex){var _pat=n.regex.pattern;if(/^[a-zA-Z0-9 _\-,.]+$/.test(_pat))return JSON.stringify(_pat);return'Regex`'+_pat+'`'+(n.regex.flags||'')}return n.value===null?'none':n.value===true?'true':n.value===false?'false':typeof n.value==='string'?JSON.stringify(n.value):String(n.value);
case'Identifier':return n.name==='undefined'?'none':n.name==='Infinity'?'w':uName(n.name);
case'TemplateLiteral':{var s='`';n.quasis.forEach((q,i)=>{s+=q.value.raw;if(i<n.expressions.length)s+='{{'+jx(n.expressions[i])+'}}'});return s+'`'}
case'BinaryExpression':case'LogicalExpression':{
      // typeof x === 'string' → x :: S
      if ((n.operator === '===' || n.operator === '==') && n.left.type === 'UnaryExpression' && n.left.operator === 'typeof' && n.right.type === 'Literal') {
        var typeMap = {string:'S',number:'N',boolean:'L',undefined:'none',object:'+R'};
        var uType = typeMap[n.right.value] || n.right.value;
        return jx(n.left.argument) + ' :: ' + uType;
      }
      if ((n.operator === '!==' || n.operator === '!=') && n.left.type === 'UnaryExpression' && n.left.operator === 'typeof' && n.right.type === 'Literal') {
        var typeMap = {string:'S',number:'N',boolean:'L',undefined:'none'};
        var uType = typeMap[n.right.value] || n.right.value;
        return '!(' + jx(n.left.argument) + ' :: ' + uType + ')';
      }var o=n.operator;if(o==='===')o='==';if(o==='!==')o='!=';if(o==='&&')o='&';if(o==='||')o='??';if(o==='**')o='^';return jx(n.left)+' '+o+' '+jx(n.right)}
case'AwaitExpression':return jx(n.argument);
      case'UnaryExpression':return n.operator==='!'?'!'+jx(n.argument):n.operator==='-'?'-'+jx(n.argument):n.operator+jx(n.argument);
case'UpdateExpression':return n.argument.name+' = '+n.argument.name+(n.operator==='++'?' + 1':' - 1');
case'AssignmentExpression':{var l=jx(n.left);if(n.operator==='=')return l+' = '+jx(n.right);var o=n.operator.slice(0,-1);return l+' = '+l+' '+o+' '+jx(n.right)}
case'ConditionalExpression':return jx(n.test)+' ? '+jx(n.consequent)+' ! '+jx(n.alternate);
case'MemberExpression':{var o=jx(n.object);if(o==='console')return'log';if(o==='Math'){var m=n.property.name||n.property.value;if(m==='PI')return'3.14159';if(m==='sqrt')return'// use ^ 0.5';return m}var p=n.computed?('.at('+jx(n.property)+')'):(n.optional?'?.':'.')+(n.property.name||n.property.value);return o+p}
case'CallExpression':{if(n.callee.type==='MemberExpression'&&jx(n.callee.object)==='Math'){var mm=n.callee.property.name||n.callee.property.value;var ar=n.arguments.map(x=>jx(x));if(mm==='sqrt')return'('+ar[0]+') ^ 0.5';if(mm==='pow')return'('+ar[0]+') ^ '+ar[1];if(mm==='abs')return'('+ar[0]+').abs()';if(mm==='floor')return'('+ar[0]+').floor()';if(mm==='ceil')return'('+ar[0]+').ceil()';if(mm==='round')return'('+ar[0]+').round()';if(mm==='max')return ar.join('.max(')+')'.repeat(Math.max(0,ar.length-1));if(mm==='min')return ar.join('.min(')+')'.repeat(Math.max(0,ar.length-1));return'('+ar.join(', ')+')'}if(n.callee.type==='MemberExpression'&&(n.callee.property.name==='toString')){return'S('+jx(n.callee.object)+')'}if(n.callee.type==='MemberExpression'&&jx(n.callee.object)==='JSON'){var jm=n.callee.property.name;if(jm==='parse')return'json.decode('+n.arguments.map(x=>jx(x)).join(', ')+')';if(jm==='stringify')return'json.encode('+n.arguments.map(x=>jx(x)).join(', ')+')';return'json.'+jm+'('+n.arguments.map(x=>jx(x)).join(', ')+')'}var c=jx(n.callee),a=n.arguments.map(x=>jx(x)).join(', ');if(c==='log'||c==='log.log')return'log('+a+')';
// Method rename: JS camelCase → U names
var _mcall=c.match(/^(.+)\.(\w+)$/);if(_mcall){var _obj=_mcall[1],_meth=_mcall[2];
var _methMap={
'indexOf':'index','lastIndexOf':'last_index',
'toLowerCase':'lower','toUpperCase':'upper',
'toString':'__string__','valueOf':'__int__',
'charAt':'at','charCodeAt':'code_at',
'padStart':'pad_start','padEnd':'pad_end',
'trimStart':'trim_start','trimEnd':'trim_end',
'forEach':'on','every':'all','some':'any',
'findIndex':'find_index','replaceAll':'replace',
'splice':'slice','substring':'slice',
'push':'push','pop':'pop','shift':'shift','unshift':'unshift',
'has':'has','delete':'delete','clear':'clear',
'size':'len'};
var _um=_methMap[_meth];if(_um){
if(_um==='len')return _obj+'.len';
return _obj+'.'+_um+'('+a+')'}};
      if(c==='Array.isArray')return'('+a+' :: [I])';
      if(c==='Object.keys')return a+'.keys()';
      if(c==='Object.values')return a+'.values()';
      if(c==='Object.entries')return a+'.entries()';
      if(c==='Object.assign')return a.split(', ')[0]+'.merge('+a.split(', ').slice(1).join(', ')+')';
      if(c==='Array.isArray')return a+' :: [Tree]';
      if(c==='Number.parseInt'||c==='parseInt')return a+'.__int__()';
      if(c==='Number.parseFloat'||c==='parseFloat')return a+'.__float__()';
      if(c==='String'||c==='String')return 'S('+a+')';
      if(c==='String'||c==='S')return'S('+a+')';
      if(c==='Number'||c==='parseInt'||c==='parseFloat')return'N('+a+')';
      if(c==='Boolean')return'L('+a+')';if(c.includes('Math.sqrt'))return'('+a+') ^ 0.5';var cc=c;cc=cc.replace('.forEach','.on').replace('.indexOf','.index_of').replace('.toLowerCase','.to_lower').replace('.toUpperCase','.to_upper').replace('.startsWith','.starts_with').replace('.endsWith','.ends_with').replace('.includes','.includes');// More method mappings
      cc=cc.replace('.forEach(','.on(').replace('.indexOf(','.index(').replace('.toLowerCase()','.lower()').replace('.toUpperCase()','.upper()').replace('.startsWith(','.startswith(').replace('.endsWith(','.endswith(').replace('.toString()','')  /* S(x) is the U form */.replace('.padStart(','.pad_start(').replace('.padEnd(','.pad_end(').replace('.charAt(','.char_at(').replace('.substring(','.slice(').replace('.some(','.any(').replace('.every(','.all(').replace('.findIndex(','.index(');
      cc=cc.replace(/([a-zA-Z_]\w*(?:\.\w+)*)\.to_string\(\)/g,'S($1)').replace(/([a-zA-Z_]\w*(?:\.\w+)*)\.toString\(\)/g,'S($1)');
      if(cc.endsWith('.length'))cc=cc.replace('.length','.len');return cc+'('+a+')'}
case'ArrowFunctionExpression':case'FunctionExpression':{var pl=n.params.map(x=>uName(x.type==='AssignmentPattern'?jx(x.left):(x.name||jx(x))));var p=pl.length===1?pl[0]:'('+pl.join(', ')+')';if(n.body.type==='BlockStatement'){if(n.body.body.length===1&&n.body.body[0].type==='ReturnStatement')return p+' => '+jx(n.body.body[0].argument);return p+' => ('+n.body.body.map(s=>js(s,'\t')).join('; ')+')'}return p+' => '+jx(n.body)}
case'ArrayExpression':return'['+n.elements.map(e=>jx(e)).join(', ')+']';
case'ObjectExpression':return'{'+n.properties.map(p=>{if(p.type==='SpreadElement')return'...'+jx(p.argument);var k=p.key?(p.key.name||p.key.value||jx(p.key)):'?';if(p.shorthand)return k;return k+': '+jx(p.value)}).join(', ')+'}';
case'ThisExpression':return't';
case'NewExpression':{
var _cn=jx(n.callee);
if(_cn==='Map')return'{:}';
if(_cn==='Set')return'[]';
return _cn+'('+n.arguments.map(a=>jx(a)).join(', ')+')'}
case'ChainExpression':return jx(n.expression);
case'SpreadElement':return'...'+jx(n.argument);
case'RestElement':return'...'+jx(n.argument);
case'ObjectPattern':{
  // {a, b, ...rest} = obj → destructure
  var props=n.properties.map(function(p){
    if(p.type==='RestElement') return '...'+jx(p.argument);
    var key=p.key?(p.key.name||p.key.value):'?';
    var val=p.value?jx(p.value):key;
    return p.shorthand?key:(key+': '+val);
  });
  return '{'+props.join(', ')+'}';
}
case'ArrayPattern':{
  var elems=n.elements.map(function(e){
    if(!e) return '_';
    if(e.type==='RestElement') return '...'+jx(e.argument);
    return jx(e);
  });
  return '['+elems.join(', ')+']';
}
case'SequenceExpression':return n.expressions.map(e=>jx(e)).join('; ');
case'ImportExpression':return'/* dynamic import */ require('+jx(n.source)+')';
case'ArrayPattern':return'['+n.elements.map(e=>e?jx(e):'_').join(', ')+']';
case'AssignmentPattern':return jx(n.left)+' = '+jx(n.right);
default:return'/* '+n.type+' */'}}

function grt(b){if(!b)return null;for(var s of b){if(s.type==='ReturnStatement'&&s.argument)return inferType(s.argument);if(s.type==='IfStatement'){var t=grt(s.consequent.body||[s.consequent]);if(t)return t}}return null}

function js(n,ind){if(ind==null)ind='\t';if(!n)return'';switch(n.type){
case'FunctionDeclaration':{var nm=uName(n.id?n.id.name:'_anon');// Scan body for parameter type hints
      var paramTypes = {}; if (typeof _tsFuncParamTypes_g !== 'undefined') { Object.keys(_tsFuncParamTypes_g).forEach(function(k) { paramTypes[k] = _tsFuncParamTypes_g[k]; }); }
      var msgs = [];
      if (n.body && n.body.body) { var _pset = new Set(n.params.map(function(p){return p.type==='AssignmentPattern'?(p.left.name||''):(p.name||'')})); scanBodyForTypes(n.body.body, paramTypes, msgs, _pset); }
      var ps=n.params.map(p=>{var _orig = p.type==='AssignmentPattern'?(p.left.name||jx(p.left)):(p.name||jx(p));var pname = uName(_orig);var nn = pname;
      var pt = p.type==='AssignmentPattern' ? inferType(p.right) : (paramTypes[_orig] || null);var df=p.type==='AssignmentPattern'?' = '+jx(p.right):'';return pt?nn+': '+pt+df:nn+': N'+df}).join(', ');var b=n.body.body.map(s=>js(s,ind+'\t')).join('\n');var rt=grt(n.body.body); if (typeof _tsFuncRetTypes_g !== 'undefined' && _tsFuncRetTypes_g[nm]) rt = _tsFuncRetTypes_g[nm]; return(n.async?'f+A ':'f ')+nm+'('+ps+')'+(rt?' -> '+rt:'')+'\n'+b}
case'ReturnStatement':return ind+'r => '+(n.argument?jx(n.argument):'none');
case'VariableDeclaration':{
      var d = n.declarations[0];
      // Destructuring: var {a, b, ...rest} = obj
      if (d.id.type === 'ObjectPattern') {
        var names = d.id.properties.map(p => {
          if (p.type === 'RestElement') return '...' + uName(p.argument.name || jx(p.argument));
          return uName(p.key.name || jx(p.key));
        });
        var init = jx(d.init);
        return ind + '{' + names.join(', ') + '} = ' + init;
      }
      // Array destructuring: var [a, b] = arr
      if (d.id.type === 'ArrayPattern') {
        var elems = d.id.elements.map((e2, i) => {
          if (!e2) return null;
          if (e2.type === 'RestElement') return ind + uName(e2.argument.name || jx(e2.argument)) + ' = ' + jx(d.init) + '.slice(' + (i+1) + ')';
          return ind + uName(e2.name || jx(e2)) + ' = ' + jx(d.init) + '.at(' + i + ')';
        }).filter(Boolean);
        return elems.join('\n');
      }
      return n.declarations.map(d=>{var nm=uName(d.id.name||jx(d.id));if(!d.init)return ind+nm+' = none';var v=jx(d.init);var tp=inferType(d.init);var mt=n.kind==='let'?' +M':'';return ind+nm+(tp?': '+tp+mt:'')+' = '+v}).join('\n');}
case'ExpressionStatement':return ind+jx(n.expression);
case'IfStatement':{var asList=b=>!b?[]:b.type==='BlockStatement'?b.body:[b];var cons=asList(n.consequent);var alt=asList(n.alternate);var isRet=st=>st&&st.type==='ReturnStatement';
// if (cond) return x   ->   cond ? r => x
if(alt.length===0&&cons.length===1&&isRet(cons[0])){var r=cons[0].argument;return ind+jx(n.test)+' ? r => '+(r?jx(r):'none')}
// if (cond) <single stmt>   ->   cond ? (stmt)
if(alt.length===0&&cons.length===1){return ind+jx(n.test)+' ? ('+js(cons[0],'').trim()+')'}
// if (cond) return a; else return b   ->   cond ? r => a ! r => b
if(cons.length===1&&isRet(cons[0])&&alt.length===1&&isRet(alt[0])){var a=cons[0].argument,b=alt[0].argument;return ind+jx(n.test)+' ? r => '+(a?jx(a):'none')+' ! r => '+(b?jx(b):'none')}
// General fallback: emit guarded blocks as commented structure (never crash).
var s=ind+'// if '+jx(n.test)+'\n'+cons.map(x=>js(x,ind+'\t')).join('\n');if(alt.length){s+='\n'+ind+'// else\n'+alt.map(x=>js(x,ind+'\t')).join('\n')}return s}
case'WhileStatement':{var cd=jx(n.test);var wb=n.body.type==='BlockStatement'?n.body.body.map(x=>js(x,ind+'\t')).join('\n'):js(n.body,ind+'\t');return ind+'[1..w].on(_ => (\n'+ind+'\t!('+cd+') ? true ! false\n'+wb+'\n'+ind+'))'}
    case'ForOfStatement':{
      var vn = uName(n.left.declarations ? n.left.declarations[0].id.name : jx(n.left));
      var iter = jx(n.right);
      var b = n.body.type==='BlockStatement' ? n.body.body.map(x=>js(x,ind+'\t')).join('\n') : js(n.body,ind+'\t');
      return ind+iter+'.on('+vn+' => (\n'+b+'\n'+ind+'))'}
    case'ForInStatement':{
      var vn2 = uName(n.left.declarations ? n.left.declarations[0].id.name : jx(n.left));
      var obj2 = jx(n.right);
      return ind+obj2+'.on(('+vn2+', _val) => (\n'+ind+'\t// for...in body\n'+ind+'))'}
    case'ForStatement':{var st='1',en='nn',vn='idx';if(n.init&&n.init.declarations){var d=n.init.declarations[0];vn=uName(d.id.name);st=jx(d.init)}if(n.test&&n.test.right)en=jx(n.test.right);var inc=n.test&&(n.test.operator==='<='||n.test.operator==='>=');var dt=inc?'..':'...';var b=n.body.type==='BlockStatement'?n.body.body.map(x=>js(x,ind+'\t')).join('\n'):js(n.body,ind+'\t');return ind+'['+st+dt+en+'].on('+vn+' => (\n'+b+'\n'+ind+'))'}
case'ClassDeclaration':{var nm=uName(n.id.name);var sup=n.superClass?' : '+jx(n.superClass):'';var flds=[],mths=[];for(var m of n.body.body){if(m.kind==='constructor'){for(var s of m.value.body.body)if(s.type==='ExpressionStatement'&&s.expression.type==='AssignmentExpression'&&s.expression.left.type==='MemberExpression'&&jx(s.expression.left.object)==='t'){var fn=s.expression.left.property.name;var tp=inferType(s.expression.right)||'I';var zero=(tp==='S'?'""':tp==='L'?'false':tp==='N'?'0.0':'0');flds.push(ind+'\t'+fn+': '+tp+' +M = '+zero)}}else if(m.kind==='method'){var mn=m.key.name;var isAsync=m.value.async;var ps=m.value.params.map(p=>{
var pn=p.name||jx(p);var pt='I';
// Infer from body: if param.field is accessed → Tree
if(m.value.body&&m.value.body.body){var _src=m.value.body.body.map(function(s){return jx?jx(s):''}).join(' ');
if(new RegExp('\\b'+pn+'\\.(\\w+)').test(_src))pt='Tree';
else if(new RegExp('\\b'+pn+'\\[').test(_src))pt='{S: Tree}';
else if(new RegExp('for.*of\\s+'+pn).test(_src)||new RegExp(pn+'\\.forEach').test(_src)||new RegExp(pn+'\\.map').test(_src))pt='[Tree]'}
return uName(pn)+': '+pt}).join(', ');var mb=m.value.body.body.map(s=>js(s,ind+'\t\t')).join('\n');var rt=grt(m.value.body.body);mths.push(ind+'\t'+(isAsync?'f+A ':'f ')+mn+'('+ps+')'+(rt?' -> '+rt:'')+'\n'+mb)}}return'd '+nm+sup+'\n'+flds.join('\n')+(flds.length&&mths.length?'\n':'')+mths.join('\n')}
case'SwitchStatement':{
      var disc = jx(n.discriminant);
      var out2 = '';
      for (var c of n.cases) {
        if (c.test) {
          // case val: → disc == val ? r => ... (if body is return)
          var body = c.consequent.filter(s=>s.type!=='BreakStatement');
          if (body.length===1 && body[0].type==='ReturnStatement') {
            out2 += ind+disc+' == '+jx(c.test)+' ? r => '+(body[0].argument?jx(body[0].argument):'none')+'\n';
          } else {
            out2 += ind+'// case '+jx(c.test)+':\n';
            body.forEach(s => { out2 += js(s, ind+'\t')+'\n'; });
          }
        } else {
          // default:
          var body = c.consequent.filter(s=>s.type!=='BreakStatement');
          body.forEach(s => { out2 += js(s, ind)+'\n'; });
        }
      }
      return out2.trimEnd()}
    case'BlockStatement':case'BlockStatement':return n.body.map(s=>js(s,ind)).join('\n');
case'ThrowStatement':return ind+'x '+jx(n.argument);
    case'TryStatement':{
      // try { body } catch(e) { handler } → body x.on((err: Error) => handler)
      var tryBody = (n.block.body||[]).map(s=>js(s,ind)).join('\n');
      if(!n.handler) return tryBody;
      var p = n.handler.param ? n.handler.param.name : 'err';
      if (p === 'e') p = 'err';
      if (p.length === 1) p = p + p;
      var catchBody = (n.handler.body.body||[]).map(s=>js(s,ind+'\t\t')).join('\n');
      // Single-statement try → inline x.on()
      var tryStmts = (n.block.body||[]).filter(s=>s.type!=='EmptyStatement');
      if(tryStmts.length===1){
        var s=tryStmts[0];
        // return expr → r => expr x.on(...)
        if(s.type==='ReturnStatement'&&s.argument){
          var val=jx(s.argument);
          // Single-line catch body → extract the value
          var catchStmts=(n.handler.body.body||[]).filter(s2=>s2.type!=='EmptyStatement');
          if(catchStmts.length===1&&catchStmts[0].type==='ReturnStatement'){
            var fb=jx(catchStmts[0].argument);
            return ind+'r => '+val+' x.on(\n'+ind+'\t('+p+': Error) => '+fb+'\n'+ind+')';
          }
          return ind+'r => '+val+' x.on(\n'+ind+'\t('+p+': Error) => (\n'+catchBody+'\n'+ind+'\t)\n'+ind+')';
        }
        // assignment: x = expr → x = expr x.on(...)
        if(s.type==='ExpressionStatement'&&s.expression.type==='AssignmentExpression'){
          var lhs=jx(s.expression.left), rhs=jx(s.expression.right);
          var catchStmts=(n.handler.body.body||[]).filter(s2=>s2.type!=='EmptyStatement');
          if(catchStmts.length===1&&catchStmts[0].type==='ExpressionStatement'&&
             catchStmts[0].expression.type==='AssignmentExpression'&&
             jx(catchStmts[0].expression.left)===lhs){
            var fb=jx(catchStmts[0].expression.right);
            return ind+lhs+' = '+rhs+' x.on(\n'+ind+'\t('+p+': Error) => '+fb+'\n'+ind+')';
          }
        }
        if(s.type==='VariableDeclaration'&&s.declarations.length===1){
          var d=s.declarations[0], nm=jx(d.id), val=jx(d.init);
          return ind+nm+' = '+val+' x.on(\n'+ind+'\t('+p+': Error) => (\n'+catchBody+'\n'+ind+'\t)\n'+ind+')';
        }
      }
      // Multi-statement → wrap in block x.on(...)
      return ind+'(\n'+tryBody+'\n'+ind+') x.on(\n'+ind+'\t('+p+': Error) => (\n'+catchBody+'\n'+ind+'\t)\n'+ind+')';
    }
    case'BreakStatement':return '';
    case'ContinueStatement':return ind+'// continue';
    case'DoWhileStatement':{var db=n.body.type==='BlockStatement'?n.body.body.map(x=>js(x,ind+'\t')).join('\n'):js(n.body,ind+'\t');return ind+'// do-while\n'+db+'\n'+ind+jx(n.test)+' ? (\n'+db+'\n'+ind+')'}
    case'DebuggerStatement':return ind+'// debugger';
    case'LabeledStatement':return ind+'// label: '+n.label.name+'\n'+js(n.body,ind);
    case'EmptyStatement':return '';
    default:return ind+jx(n)}}


// Scan function body to infer parameter types from usage
function scanBodyForTypes(stmts, types, msgs, _paramSet) {
  function scanExpr(node, paramNames) {
    if (!node) return;
    // param used in comparison → likely I or N
    // param.field → Tree (object with properties)
    if (node.type === 'MemberExpression' && !node.computed && node.object &&
        node.object.type === 'Identifier' && paramNames.has(node.object.name)) {
      if (!types[node.object.name]) types[node.object.name] = 'Tree';
    }
    // param[x] → {S: Tree} or [Tree] (dict/array)
    if (node.type === 'MemberExpression' && node.computed && node.object &&
        node.object.type === 'Identifier' && paramNames.has(node.object.name)) {
      if (!types[node.object.name]) types[node.object.name] = '{S: Tree}';
    }
    // for (x of param) → [Tree]
    if (node.type === 'ForOfStatement' && node.right && 
        node.right.type === 'Identifier' && paramNames.has(node.right.name)) {
      types[node.right.name] = '[Tree]';
    }
    // param.method() where method is forEach/map/filter → [Tree]
    if (node.type === 'CallExpression' && node.callee && node.callee.type === 'MemberExpression' &&
        node.callee.object && node.callee.object.type === 'Identifier' && 
        paramNames.has(node.callee.object.name)) {
      var _mn = node.callee.property && node.callee.property.name;
      if (['forEach','map','filter','reduce','find','some','every','flatMap'].includes(_mn)) {
        if (!types[node.callee.object.name]) types[node.callee.object.name] = '[Tree]';
      }
    }
    if (node.type === 'BinaryExpression') {
      var op = node.operator;
      if (['<','>','<=','>='].includes(op)) {
        tagType(node.left, 'I', paramNames, types);
        tagType(node.right, 'I', paramNames, types);
      }
      if (['+'].includes(op)) {
        // + is ambiguous: I, N, or S
        var lt = inferType(node.left), rt = inferType(node.right);
        if (lt === 'S' || rt === 'S') {
          tagType(node.left, 'S', paramNames, types);
          tagType(node.right, 'S', paramNames, types);
          // Warn about implicit string conversion
          if (lt && lt !== 'S' && node.left.type === 'Identifier' && paramNames.has(node.left.name))
            msgs.push({line: node.left.start, text: node.left.name + ': implicit conversion to S in + (add .string())', type: 'warn'});
          if (rt && rt !== 'S' && node.right.type === 'Identifier' && paramNames.has(node.right.name))
            msgs.push({line: node.right.start, text: node.right.name + ': implicit conversion to S in + (add .string())', type: 'warn'});
        } else if (lt === 'N' || rt === 'N') {
          tagType(node.left, 'N', paramNames, types);
          tagType(node.right, 'N', paramNames, types);
        } else {
          tagType(node.left, 'I', paramNames, types);
          tagType(node.right, 'I', paramNames, types);
        }
      }
      if (['-','*','/','%'].includes(op)) {
        tagType(node.left, 'I|N', paramNames, types);
        tagType(node.right, 'I|N', paramNames, types);
      }
      if (['===','!==','==','!='].includes(op)) {
        // equality — don't constrain type unless compared to literal
        if (node.right.type === 'Literal' && node.right.value === null)
          tagType(node.left, '+N', paramNames, types); // nullable
        if (node.right.type === 'Literal' && node.right.value === 0)
          tagType(node.left, 'I', paramNames, types);
      }
      scanExpr(node.left, paramNames);
      scanExpr(node.right, paramNames);
    }
    if (node.type === 'MemberExpression' && !node.computed) {
      var prop = node.property.name;
      if (prop === 'length') { /* length is ambiguous (string or list) — don't tag Any */ }
      scanExpr(node.object, paramNames);
      if (['strip','trim','trimStart','trimEnd','toLowerCase','toUpperCase','lower','upper','split','replace','charAt','substring','substr','startsWith','endsWith','padStart','padEnd','repeat'].indexOf(prop) >= 0)
        tagType(node.object, 'S', paramNames, types);
      if (prop === 'push' || prop === 'pop' || prop === 'map' || prop === 'filter' || prop === 'reduce' || prop === 'forEach' || prop === 'find' || prop === 'some' || prop === 'every')
        tagType(node.object, '[I] +R', paramNames, types);
    }
    if (node.type === 'CallExpression') {
      scanExpr(node.callee, paramNames);
      node.arguments.forEach(a => scanExpr(a, paramNames));
    }
    if (node.type === 'ConditionalExpression') {
      scanExpr(node.test, paramNames);
      scanExpr(node.consequent, paramNames);
      scanExpr(node.alternate, paramNames);
    }
    if (node.type === 'UnaryExpression') scanExpr(node.argument, paramNames);
  }
  function tagType(node, typ, paramNames, types) {
    if (!node || node.type !== 'Identifier') return;
    if (!paramNames.has(node.name)) return;
    var existing = types[node.name];
    if (!existing) { types[node.name] = typ; return; }
    // Merge: if same, keep; if different, union
    if (existing === typ) return;
    if (existing.includes(typ) || typ.includes(existing)) return;
    // Simple: I and N → N (widen)
    if ((existing === 'I' && typ === 'N') || (existing === 'N' && typ === 'I')) { types[node.name] = 'N'; return; }
    // Otherwise keep existing (first guess wins)
  }
  // Collect param names from the enclosing function
  var paramNames = _paramSet || new Set();
  for (var _si = 0; _si < stmts.length; _si++) { var s = stmts[_si];
    // Recurse into compound statements for type inference
    if (s.type === 'ForOfStatement') {
      // for (var x of param) → param is [Tree]
      if (s.right && s.right.type === 'Identifier' && paramNames.has(s.right.name)) {
        types[s.right.name] = '[Tree]';
      }
      if (s.body && s.body.body) s.body.body.forEach(function(cs){ stmts.push(cs) });
    }
    if (s.type === 'ForStatement' && s.body && s.body.body) s.body.body.forEach(function(cs){ stmts.push(cs) });
    if (s.type === 'IfStatement') {
      if (s.consequent && s.consequent.body) s.consequent.body.forEach(function(cs){ stmts.push(cs) });
      if (s.alternate && s.alternate.body) s.alternate.body.forEach(function(cs){ stmts.push(cs) });
    }

    if (s.type === 'ReturnStatement') scanExpr(s.argument, paramNames);
    if (s.type === 'ExpressionStatement') scanExpr(s.expression, paramNames);
    if (s.type === 'IfStatement') { scanExpr(s.test, paramNames); }
    if (s.type === 'VariableDeclaration') s.declarations.forEach(d => scanExpr(d.init, paramNames));
  }
  // Actually we need ALL identifiers to be scannable
  // Re-scan with all idents as param candidates
  function collectIdents(node, set) {
    if (!node) return;
    if (node.type === 'Identifier') set.add(node.name);
    for (var k of Object.keys(node)) {
      var v = node[k];
      if (v && typeof v === 'object') {
        if (Array.isArray(v)) v.forEach(c => { if (c && c.type) collectIdents(c, set); });
        else if (v.type) collectIdents(v, set);
      }
    }
  }
  stmts.forEach(s => collectIdents(s, paramNames));
  stmts.forEach(s => {
    if (s.type === 'ReturnStatement') scanExpr(s.argument, paramNames);
    if (s.type === 'ExpressionStatement') scanExpr(s.expression, paramNames);
    if (s.type === 'IfStatement') { scanExpr(s.test, paramNames); if (s.consequent) (s.consequent.body||[s.consequent]).forEach(x => { if(x.type==='ReturnStatement') scanExpr(x.argument, paramNames); }); }
    if (s.type === 'VariableDeclaration') s.declarations.forEach(d => scanExpr(d.init, paramNames));
  });
}

function _tsParamTypes(src){var map={};var T2U={string:'S',number:'N',boolean:'L'};var re=/function\s+\w+\s*\(([^)]*)\)/g,sg;while((sg=re.exec(src))){sg[1].split(',').forEach(function(p){var m=p.trim().match(/^(\w+)(\?)?\s*:\s*(\w+)/);if(m){var ut=T2U[m[3]];if(ut)map[m[1]]=ut+(m[2]?' +N':'')}})}return map}
var _tsFuncParamTypes_g = {}, _tsFuncRetTypes_g = {};
function convertJS(code){_usedJS=new Set();_nameMapJS={};var msgs=[];try{var ast;try{ast=acorn.parse(code,{ecmaVersion:2022,sourceType:'module'})}catch(e1){ast=acorn.parse(code,{ecmaVersion:2022,sourceType:'script'})}var out=ast.body.map(n=>js(n,'')).join('\n\n');// Post-process: this→t, common JS patterns
    out = out.replace(/\bthis\./g, 't.')
    out = out.replace(/\bconsole\.log\(/g, 'print(')
    out = out.replace(/\bconsole\.error\(/g, 'print(')
    out = out.replace(/\bnull\b/g, 'none')
    out = out.replace(/\bundefined\b/g, 'none')
    out = out.replace(/\btypeof\s+(\w+)\s*===?\s*'(\w+)'/g, '$1 :: $2')
    out = out.replace(/\b(\w+)\.length\b/g, '$1.length')
    out = out.replace(/\b(\w+)\.push\(/g, '$1.push(')
    out = out.replace(/\b(\w+)\.forEach\((?:function\s*)?\(?(\w+)\)?\s*=>?/g, '$1.on($2 =>')
    out = out.replace(/\bObject\.keys\((\w+)\)/g, '$1.keys()')
    out = out.replace(/\bArray\.isArray\((\w+)\)/g, '($1 :: [Tree])')
    out = out.replace(/\b(\w+)\.map\((?:function\s*)?\(?(\w+)\)?\s*=>?/g, '$1.map($2 =>')
    out = out.replace(/\b(\w+)\.filter\((?:function\s*)?\(?(\w+)\)?\s*=>?/g, '$1.filter($2 =>')
    out = out.replace(/\bnew (\w+)\(/g, '$1(')
    out = out.replace(/\bconst\s+/g, '')
    out = out.replace(/\blet\s+/g, '')
    out = out.replace(/\bvar\s+/g, '')
    // import X from 'Y' → o "Y"
    out = out.replace(/^import\s+.*?from\s+['"]([^'"]+)['"]/gm, 'o "$1"')
    out = out.replace(/^import\s+['"]([^'"]+)['"]/gm, 'o "$1"')
    // export default → (strip)
    out = out.replace(/^export\s+default\s+/gm, '')
    out = out.replace(/^export\s+/gm, '')
    // async function → f+A
    out = out.replace(/^(\t*)async\s+f\s+/gm, '$1f+A ')
    // await X → a X
    out = out.replace(/\bawait\s+/g, 'a ')
    // ?.  → ? (null-safe)
    out = out.replace(/\?\./g, '?.')
    // ?? → ??
    // throw X → x X
    out = out.replace(/^(\t*)throw\s+/gm, '$1x ')
    // try { → (strip, handled by e.on)
    // catch(e) { → e.on((err: Tree) => (
    return{code:out.trim(),messages:msgs}}catch(e){msgs.push({line:e.loc?.line||0,text:'Parse error: '+e.message,type:'err'});return{code:'// Parse error\n// '+e.message,messages:msgs}}}

var _renames=[];
// One renaming scheme for Python, used by BOTH the signature path and the
// body path. They used to disagree: uName() mapped s -> "str" via _STOCK
// while _renOutStr mapped s -> "ss", so `def area(s): return s.area()`
// emitted `f area(str: Tree)` over a body that called ss.area(). Every
// single-letter parameter produced code that could not compile.
function _pyRen(nm){return (nm&&nm.length===1&&/[A-Za-z]/.test(nm))?(_STOCK[nm]||(nm+nm)):nm}
function _renOutStr(expr,names){if(!names||!names.length)return expr;var out='',i=0;while(i<expr.length){var ch=expr[i];if(ch==='"'||ch==="'"){var j=i+1;while(j<expr.length&&expr[j]!==ch){if(expr[j]==='\\')j++;j++}out+=expr.slice(i,j+1);i=j+1}else{var j=i;while(j<expr.length&&expr[j]!=='"'&&expr[j]!=="'")j++;var seg=expr.slice(i,j);for(var nm of names){seg=seg.replace(new RegExp('(^|[^.\\w])'+nm+'(?![\\w])','g'),(m,pre)=>pre+_pyRen(nm))}out+=seg;i=j}}return out}
function px(e){if(!e)return'none';e=e.trim();e=e.replace(/\bawait\s+/g,'');var _rm=e.match(/^range\((.+)\)$/);if(_rm){var _a=_rm[1].split(',').map(function(x){return x.trim()});if(_a.length===1)return '[1..'+px(_a[0])+']';if(_a.length>=2)return '['+px(_a[0])+'..'+px(_a[1])+']'}// Dict comprehension: {k: v for k, v in items if cond}
    var _dc=e.match(/^\{\s*(.+?):\s*(.+?)\s+for\s+(\w+)\s*,\s*(\w+)\s+in\s+(.+?)(?:\s+if\s+(.+?))?\s*\}$/);
    if(_dc){
      var _dk=_dc[1],_dv=_dc[2],_dk2=uName(_dc[3]),_dv2=uName(_dc[4]),_dit=px(_dc[5].trim()),_dcond=_dc[6];
      var _drn=function(s){return s.replace(new RegExp('\\b'+_dc[3]+'\\b','g'),_dk2).replace(new RegExp('\\b'+_dc[4]+'\\b','g'),_dv2)};
      var _dout=_dit;
      if(_dcond)_dout+='.filter(('+_dk2+', '+_dv2+') => '+px(_drn(_dcond))+')';
      _dout+='.map(('+_dk2+', '+_dv2+') => { '+px(_drn(_dk))+': '+px(_drn(_dv))+' })';
      return _dout
    }
    // Set comprehension: {x for x in items}
    var _sc=e.match(/^\{\s*(.+?)\s+for\s+(\w+)\s+in\s+(.+?)(?:\s+if\s+(.+?))?\s*\}$/);
    if(_sc){
      var _sv=uName(_sc[2]),_sit=px(_sc[3].trim()),_scond=_sc[4];
      var _srn=function(s){return s.replace(new RegExp('\\b'+_sc[2]+'\\b','g'),_sv)};
      var _sout=_sit;
      if(_scond)_sout+='.filter('+_sv+' => '+px(_srn(_scond))+')';
      _sout+='.map('+_sv+' => '+px(_srn(_sc[1]))+')';
      return _sout
    }
    var _lc=e.match(/^\[\s*(.+?)\s+for\s+(\w+)\s+in\s+(.+?)(?:\s+if\s+(.+?))?\s*\]$/);if(_lc){var _ex=_lc[1],_v=uName(_lc[2]),_it=px(_lc[3].trim()),_cd=_lc[4];var _rn=function(str){return str.replace(new RegExp('\\b'+_lc[2]+'\\b','g'),_v)};var _o=_it;if(_cd)_o+='.filter('+_v+' => '+px(_rn(_cd))+')';_o+='.map('+_v+' => '+px(_rn(_ex))+')';return _o}// del obj[key] → obj.delete(key)
    var _delm=e.match(/^del\s+(\S+)\.at\((.+?)\)$/);
    if(_delm)return _delm[1]+'.delete('+_delm[2]+')';
    var _delm2=e.match(/^del\s+(\S+)\[(.+?)\]$/);
    if(_delm2)return px(_delm2[1])+'.delete('+px(_delm2[2])+')';
    // dict.get(key) → dict.get(key) ?? none (already works)
    // dict[key] = val → dict << { key: val }
    // f-strings: f"hello {name}" → "hello " + name.__string__()
    var _fm2=e.match(/^f["'](.+)["']$/);
    if(_fm2){
      var _fs=_fm2[1];
      var _parts=_fs.split(/\{([^}]+)\}/);
      var _out=[];
      for(var _pi=0;_pi<_parts.length;_pi++){
        if(_pi%2===0){if(_parts[_pi])_out.push('"'+_parts[_pi]+'"')}
        else{_out.push(px(_parts[_pi])+'.__string__()')}
      }
      return _out.join(' + ')
    }
    e=e.replace(/\bNone\b/g,'none')
    // 0-based → 1-based array indexing for U
    // All bracket access → .at() — unified access that handles
    // integer keys (0-based→1-based) and string keys (direct lookup)
    e=e.replace(/\[([^\]]+)\]/g, function(_,inner){ return '.at('+inner.trim()+')' }).replace(/\bTrue\b/g,'true').replace(/\bFalse\b/g,'false');e=e.replace(/\*\*/g,'^');e=e.replace(/\band\b/g,'&').replace(/\bor\b/g,'|').replace(/\bnot\b/g,'!');e=e.replace(/\bis\s+none\b/gi,'== none').replace(/\bis\s+not\s+none\b/gi,'!= none');e=e.replace(/\bself\./g,'t.');e=e.replace(/\blen\(([^)]+)\)/g,'$1.len')
    e=e.replace(/\bisinstance\(([^,]+),\s*(\w+)\)/g,'$1 :: $2')
    e=e.replace(/\bhasattr\(([^,]+),\s*['"]([^'"]+)['"]\)/g,'$1.has("$2")')
    e=e.replace(/\bgetattr\(([^,]+),\s*['"]([^'"]+)['"](,\s*[^)]+)?\)/g,'$1.get("$2")')
    e=e.replace(/\bsetattr\(([^,]+),\s*['"]([^'"]+)['"],\s*([^)]+)\)/g,'$1.set("$2", $3)')
    e=e.replace(/\bstr\(([^)]+)\)/g,'$1.__string__()')
    e=e.replace(/\bint\(([^)]+)\)/g,'$1.__int__()')
    e=e.replace(/\bfloat\(([^)]+)\)/g,'$1.__float__()')
    e=e.replace(/\bbool\(([^)]+)\)/g,'$1.__bool__()')
    e=e.replace(/\bprint\(([^)]*)\)/g,'log($1)')
    // Python builtins → U methods
    e=e.replace(/\bmax\(([^,]+),\s*([^)]+)\)/g,'$1.max($2)')
    e=e.replace(/\bmin\(([^,]+),\s*([^)]+)\)/g,'$1.min($2)')
    e=e.replace(/\babs\(([^)]+)\)/g,'($1).abs()')
    e=e.replace(/\bsorted\(([^)]+)\)/g,'$1.sort()')
    e=e.replace(/\breversed\(([^)]+)\)/g,'$1.reverse()')
    // list(filter(fn, iter)) → iter.filter(fn)
    var _lf=e.match(/^list\(filter\((.+),\s*([\w.]+)\)\)$/);
    if(_lf)return px(_lf[2])+'.filter('+px(_lf[1])+')'
    // list(map(fn, iter)) → iter.map(fn)
    var _lm=e.match(/^list\(map\((.+),\s*([\w.]+)\)\)$/);
    if(_lm)return px(_lm[2])+'.map('+px(_lm[1])+')'
    e=e.replace(/\blist\(([^)]+)\)/g,'[$1]')
    e=e.replace(/\bdict\(([^)]+)\)/g,'{$1}')
    e=e.replace(/\btuple\(([^)]+)\)/g,'($1)')
    // filter(lambda, iterable) → iterable.filter(lambda)
    var _filt=e.match(/^filter\((.+),\s*(.+)\)$/);
    if(_filt){return px(_filt[2].trim())+'.filter('+px(_filt[1].trim())+')'}
    // map(func, iterable) → iterable.map(func)
    var _mapm=e.match(/^map\((.+),\s*(.+)\)$/);
    if(_mapm){return px(_mapm[2].trim())+'.map('+px(_mapm[1].trim())+')'}
    // sum(gen) → gen.reduce((a,b) => a+b, 0)
    e=e.replace(/\bsum\(([^)]+)\)/g,'$1.reduce((acc, val) => acc + val, 0)')
    // any(gen) → gen.any()
    e=e.replace(/\bany\(([^)]+)\)/g,'$1.any()')
    // all(gen) → gen.all()
    e=e.replace(/\ball\(([^)]+)\)/g,'$1.all()')
    // next(iter(x), None) → x.first ?? none
    e=e.replace(/\bnext\(iter\(([^)]+)\),\s*none\)/g,'$1.first ?? none')
    e=e.replace(/\bnext\(iter\(([^)]+)\)\)/g,'$1.first')
    // strip() → trim()
    e=e.replace(/\.strip\(\)/g,'.trim()')
    e=e.replace(/\.lstrip\(\)/g,'.trim_start()')
    e=e.replace(/\.rstrip\(\)/g,'.trim_end()')
    // startswith/endswith → starts_with/ends_with
    e=e.replace(/\.startswith\(/g,'.starts_with(')
    e=e.replace(/\.endswith\(/g,'.ends_with(')
    // .append() → .push()
    e=e.replace(/\.append\(/g,'.push(')
    // .extend() → .concat()
    e=e.replace(/\.extend\(/g,'.concat(')
    // .items() stays .entries() in U for consistency
    e=e.replace(/\.items\(\)/g,'.entries()')
    // .update() → .merge()
    e=e.replace(/\.update\(/g,'.merge(')
    e=e.replace(/\bjson\.dumps\(([^)]+)\)/g,'json.encode($1)')
    e=e.replace(/\bjson\.loads\(([^)]+)\)/g,'json.decode($1)')
    e=e.replace(/\bjson\.load\(([^)]+)\)/g,'json.decode($1.read())')
    e=e.replace(/\bjson\.dump\(([^,]+),\s*([^)]+)\)/g,'$2.write(json.encode($1))')
    e=e.replace(/\bos\.path\.join\(/g,'filesystem.join(')
    e=e.replace(/\bos\.path\.exists\(/g,'filesystem.exists(')
    e=e.replace(/\bos\.makedirs\(/g,'filesystem.mkdir(')
    e=e.replace(/\bhashlib\.(\w+)\(([^)]*)\)/g,'Crypto.$1($2)')
    e=e.replace(/\b(\w+)\.append\(/g,'$1.push(')
    e=e.replace(/\b(\w+)\.extend\(/g,'$1.concat(')
    e=e.replace(/\b(\w+)\.items\(\)/g,'$1.entries()')
    e=e.replace(/\b(\w+)\.keys\(\)/g,'$1.keys()')
    e=e.replace(/\b(\w+)\.values\(\)/g,'$1.values()')
    e=e.replace(/\b(\w+)\.strip\(\)/g,'$1.trim()')
    e=e.replace(/\b(\w+)\.lower\(\)/g,'$1.lower()')
    e=e.replace(/\b(\w+)\.upper\(\)/g,'$1.upper()')
    e=e.replace(/\b(\w+)\.startswith\(([^)]+)\)/g,'$1.starts_with($2)')
    e=e.replace(/\b(\w+)\.endswith\(([^)]+)\)/g,'$1.ends_with($2)')
    e=e.replace(/\b(\w+)\.replace\(/g,'$1.replace(')
    e=e.replace(/\b(\w+)\.split\(/g,'$1.split(')
    e=e.replace(/\b(\w+)\.join\(([^)]+)\)/g,'$2.join($1)')
    e=e.replace(/\bnot\s+/g,'!')
    e=e.replace(/\s+and\s+/g,' ? ')
    e=e.replace(/\s+or\s+/g,' ?? ')
    e=e.replace(/\bNone\b/g,'none')
    e=e.replace(/\bTrue\b/g,'true')
    e=e.replace(/\bFalse\b/g,'false');e=e.replace(/\bprint\(/g,'log(');
    // f-string: f"...{expr}..." → "...{{expr}}..."
    e=e.replace(/\bf"([^"]*)"/g, function(m, inner) {
      return '"' + inner.replace(/\{([^}]+)\}/g, '{{$1}}') + '"';
    });
    e=e.replace(/\bf'([^']*)'/g, function(m, inner) {
      return '"' + inner.replace(/\{([^}]+)\}/g, '{{$1}}') + '"';
    });
    // isinstance(x, Type) → x :: Type
    e=e.replace(/isinstance\(([^,]+),\s*(str|int|float|bool|list)\)/g, (m, obj, typ) => {
      var tm = {str:'S',int:'I',float:'N',bool:'L',list:'[I]'};
      return obj.trim() + ' :: ' + (tm[typ]||typ);
    });
    // str(x) → S(x), int(x) → I(x), float(x) → N(x)
    e=e.replace(/\bstr\(([^)]+)\)/g,'S($1)');
    e=e.replace(/\bint\(([^)]+)\)/g,'I($1)');
    e=e.replace(/\bfloat\(([^)]+)\)/g,'N($1)');e=e.replace(/\.lower\(\)/g,'.lower()').replace(/\.upper\(\)/g,'.upper()');e=e.replace(/\.strip\(\)/g,'.strip()');e=e.replace(/\.append\(/g,'.push(');
    e=e.replace(/\.index\(/g,'.index(');
    e=e.replace(/\.count\(/g,'.count(');
    e=e.replace(/\.startswith\(/g,'.startswith(');
    e=e.replace(/\.endswith\(/g,'.endswith(');
    e=e.replace(/\.find\(/g,'.find(');
    e=e.replace(/\.extend\(/g,'// extend → use [...a, ...b]');
    e=e.replace(/\.pop\(\)/g,'.pop()');
    e=e.replace(/\.reverse\(\)/g,'.reverse()');
    e=e.replace(/\.sort\(\)/g,'.sort()');e=e.replace(/\brange\((\d+),\s*(\d+)\)/g,'[$1...$2]');e=e.replace(/\brange\((\d+)\)/g,'[1...$1]');var tm=e.match(/^(.+?)\s+if\s+(.+?)\s+else\s+(.+)$/);if(tm)e=px(tm[2])+' ? '+px(tm[1])+' ! '+px(tm[3]);e=e.replace(/\blambda\s+([^:]+):\s*/g,function(mt,pp){pp.split(',').forEach(function(p){p=p.trim();if(p.length===1&&/[A-Za-z]/.test(p)&&_renames.indexOf(p)<0)_renames.push(p)});return pp+' => '});var mm=e.match(/^list\(map\((.+?),\s*(.+)\)\)$/);if(mm)e=px(mm[2])+'.map('+px(mm[1])+')';e=_renOutStr(e,_renames);return e}
function pyT(t){
    if(!t) return 'I';
    // Generic types
    t = t.replace(/List\[(\w+)\]/g, function(_,inner){ return '['+pyT(inner)+']'; });
    t = t.replace(/Dict\[(\w+),\s*(\w+)\]/g, function(_,k,v){ return '{'+pyT(k)+':'+pyT(v)+'}'; });
    t = t.replace(/Optional\[(\w+)\]/g, function(_,inner){ return pyT(inner)+' +N'; });
    t = t.replace(/Tuple\[([^\]]+)\]/g, function(_,inner){ return '('+inner.split(',').map(function(x){return pyT(x.trim())}).join(', ')+')'; });
    t = t.replace(/Set\[(\w+)\]/g, function(_,inner){ return '{'+pyT(inner)+'}'; });return{int:'I',float:'N',str:'S',bool:'L',bytes:'B',None:'none',list:'[I] +R',dict:'{S:I} +R',List:'[I] +R',Dict:'{S:I} +R',Optional:'+N',Any:'I|N|S'}[t]||t}

// ── Python → U: the refusal catalogue ──────────────────────────────────
// A transpiler that always "succeeds" is worse than one that stops. Every
// entry below is a Python construct whose meaning cannot be carried into U.
// `error` means the emitted U is NOT a faithful translation and must not be
// trusted; `warn` means it was translated but the mapping is lossy or the
// semantics shifted. Codes are stable so they can be grepped and tracked.
var U_REFUSALS = [
  // ---- the program is not statically knowable -------------------------
  {c:'PY001', sev:'error', re:/\beval\s*\(/,
   m:'eval() — the program is not fully known until it runs. There is no U equivalent.',
   fix:'Replace with an explicit dispatch table or parser.'},
  {c:'PY002', sev:'error', re:/\bexec\s*\(/,
   m:'exec() — executes generated source at runtime. There is no U equivalent.',
   fix:'Replace with a real function call.'},
  {c:'PY003', sev:'error', re:/\b(globals|locals|vars)\s*\(\s*\)/,
   m:'globals()/locals()/vars() — reads the interpreter symbol table. U has no symbol table at runtime.',
   fix:'Pass the values explicitly, or use a map.'},
  {c:'PY004', sev:'error', re:/\b(getattr|setattr|delattr|hasattr)\s*\(/,
   m:'Dynamic attribute access — the attribute name is a runtime value, not a struct field.',
   fix:'Use a {S: T} map if the keys are dynamic, or name the field directly.'},

  // ---- object model ----------------------------------------------------
  {c:'PY010', sev:'error', re:/\bdef\s+__(getattr|setattr|getattribute|delattr)__\s*\(/,
   m:'__getattr__/__setattr__ — attribute access is arbitrary user code. U resolves fields statically.',
   fix:'Expose an explicit .get(key)/.set(key,val) method instead.'},
  {c:'PY011', sev:'error', re:/\bmetaclass\s*=/,
   m:'Metaclass — class construction is programmable at runtime. U class layout is fixed at compile time.',
   fix:'Replace with a factory function.'},
  {c:'PY012', sev:'error', re:/^\s*class\s+\w+\s*\(\s*\w+\s*,\s*\w+/,
   m:'Multiple inheritance — U has single inheritance and no MRO.',
   fix:'Compose with fields, or flatten to one base.'},
  {c:'PY013', sev:'error', re:/\bdef\s+__(enter|exit)__\s*\(/,
   m:'Context-manager protocol — U has no with-statement lifecycle.',
   fix:'Use explicit open/close calls.'},
  {c:'PY014', sev:'warn',  re:/@property\b/,
   m:'@property — emitted as a plain method; call sites need () added.',
   fix:'Add () at every call site, or make it a field.'},
  {c:'PY015', sev:'error', re:/\bsuper\s*\(\s*\)\s*\.\s*__(new|init_subclass)__/,
   m:'super().__new__/__init_subclass__ — allocation and subclass hooks are not user-controllable in U.',
   fix:'Move the logic into a factory function.'},

  // ---- control flow ----------------------------------------------------
  {c:'PY020', sev:'error', re:/(^|\s)yield(\s|$)/,
   m:'yield — a generator needs a suspendable frame. U functions use a C stack frame.',
   fix:'Return a list, or restructure as a callback with .on().'},
  {c:'PY021', sev:'error', re:/\bawait\s+.*\b(anext|__aiter__)|^\s*async\s+(for|with)\b/,
   m:'async for / async with — asynchronous iteration and context managers have no U mapping.',
   fix:'Use f+A with explicit awaits on plain calls.'},
  {c:'PY022', sev:'warn',  re:/^\s*with\s+.+:/,
   m:'with-statement — translated as a plain scope; __enter__/__exit__ are NOT called.',
   fix:'Add the acquire/release calls explicitly.'},
  {c:'PY023', sev:'warn',  re:/^\s*finally\s*:/,
   m:'finally — U error handling is expression-level (x / !); no unwind block is emitted.',
   fix:'Move cleanup after the guarded expression.'},
  {c:'PY024', sev:'error', re:/^\s*match\s+.+:\s*$/,
   m:'match/case — structural pattern matching has no U equivalent.',
   fix:'Rewrite as a guard chain.'},
  {c:'PY025', sev:'error', re:/^\s*(nonlocal|global)\s+/,
   m:'global/nonlocal rebinding — U closures capture by declared mutability (+M), not by scope escape.',
   fix:'Pass the value in and return it out, or declare the binding +M in the enclosing function.'},

  // ---- typing ----------------------------------------------------------
  {c:'PY030', sev:'error', re:/\*\*\s*\w+\s*[,)]/,
   m:'**kwargs — a keyword-argument dict expanded at the call site. U has fixed arity.',
   fix:'Take an explicit {S: T} parameter.'},
  {c:'PY031', sev:'error', re:/\bdef\s+\w+\s*\([^)]*\*\w+/,
   m:'*args variadic parameter — U parameters are fixed.',
   fix:'Take a list parameter.'},
  {c:'PY032', sev:'error', re:/^\s*\w+\s*,\s*\*\w+\s*=/,
   m:'Star-unpacking assignment — no U equivalent.',
   fix:'Index the list explicitly.'},
  {c:'PY033', sev:'warn',  re:/\bisinstance\s*\([^,]+,\s*\(/,
   m:'isinstance with a tuple of types — only the first type is carried into the :: check.',
   fix:'Split into separate :: checks joined with |.'},

  // ---- imports ----------------------------------------------------------
  {c:'PY060', sev:'warn', re:/^\s*if\s+(typing\.)?TYPE_CHECKING\s*:/,
   m:'if TYPE_CHECKING: block dropped — it is type-only and never runs.',
   fix:'None needed; U types are resolved at compile time.'},
  {c:'PY061', sev:'warn', re:/^\s+(import\s+\w|from\s+[\w.]+\s+import\b)/,
   m:'Function-local import hoisted to file level — U imports are file-scoped.',
   fix:'If it was deferred to break an import cycle, check the cycle still resolves.'},

  // ---- decorators -------------------------------------------------------
  {c:'PY007', sev:'error', re:/^\s*@(?!dataclass\b|staticmethod\b|classmethod\b|property\b|abstractmethod\b|override\b)[\w.]+/,
   m:'Decorator dropped — it rewrites the function at import time and that effect is not carried into U.',
   fix:'Inline what the decorator does, or register the function explicitly.'},

  // ---- mutation of the program itself ----------------------------------
  {c:'PY040', sev:'error', re:/^\s*(?!self\.)\w+\.\w+\s*=\s*(?!.*==)/,
   m:'Assignment to an attribute of an imported module or class (monkey-patching) — U layouts are fixed at compile time.',
   fix:'Call the replacement directly instead of rebinding.'},
  {c:'PY041', sev:'warn',  re:/^\s*del\s+/,
   m:'del — translated to .delete() for subscripts; deleting a bare name has no U equivalent.',
   fix:'Let the binding go out of scope.'},

  // ---- lossy but translated -------------------------------------------
  {c:'PY050', sev:'warn', raw:true, re:/%\s*\(|["'][^"']*%[sdrf]/,
   m:'%-style string formatting — not translated; use an f-string so it becomes a U c"..." template.',
   fix:'Rewrite as an f-string.'},
  {c:'PY051', sev:'warn', raw:true, re:/f["'][^"']*\{[^{}]*:[^{}]*\}/,
   m:'f-string format spec (e.g. {x:.2f}) — the spec is dropped; only the value is interpolated.',
   fix:'Format the value before interpolating.'},
  {c:'PY052', sev:'warn',  re:/\/\//,
   m:'// floor division — emitted as /, which is integer division only when both sides are I.',
   fix:'Confirm both operands are I, or round explicitly.'},
  {c:'PY053', sev:'warn',  re:/:=/,
   m:'Walrus assignment inside an expression — hoisted is safer; U expressions do not bind names.',
   fix:'Assign on its own line first.'}
];

// Strip string and comment content so a keyword inside a literal does not
// trigger a refusal. This is what made the original checker report "clean".
function _pyStrip(ln){
  var out='',i=0,n=ln.length;
  while(i<n){
    var ch=ln[i];
    if(ch==='#'){break}
    if(ch==='"'||ch==="'"){
      var q=ch,j=i+1;
      while(j<n&&ln[j]!==q){if(ln[j]==='\\')j++;j++}
      out+=' '.repeat(j-i+1);i=j+1;continue
    }
    out+=ch;i++
  }
  return out
}

// Detect a name bound to two different literal types — the single most
// common reason a translated file will not type-check.
function _pyRebinds(lines){
  var seen={},hits=[];
  function litType(v){
    v=(v||'').trim();
    if(/^["']|^f["']/.test(v))return 'S';
    if(/^(True|False)$/.test(v))return 'L';
    if(/^-?\d+\.\d+/.test(v))return 'N';
    if(/^-?\d+$/.test(v))return 'I';
    if(/^\[/.test(v))return 'list';
    if(/^\{/.test(v))return 'map';
    return null
  }
  lines.forEach(function(ln,ix){
    var m=ln.replace(/(^|[^"'])#.*$/,'$1').match(/^\s*(\w+)\s*=\s*(.+)$/);
    if(!m)return;
    var t=litType(m[2]);
    if(!t)return;
    if(seen[m[1]]&&seen[m[1]].t!==t){
      hits.push({line:ix+1,name:m[1],from:seen[m[1]].t,to:t,at:seen[m[1]].line})
    }
    seen[m[1]]={t:t,line:ix+1}
  });
  return hits
}

// Run the catalogue over a source file.
function pyScan(code){
  var lines=code.split('\n'),diags=[];
  lines.forEach(function(raw,ix){
    var ln=_pyStrip(raw);
    if(!raw.trim()||/^\s*#/.test(raw))return;
    U_REFUSALS.forEach(function(rule){
      // rule.raw: the pattern lives INSIDE a string literal (f-string format
      // specs, %-formatting), which _pyStrip has deliberately blanked.
      if(rule.re.test(rule.raw?raw:ln)){
        diags.push({line:ix+1,code:rule.c,sev:rule.sev,msg:rule.m,fix:rule.fix,src:raw.trim()})
      }
    })
  });
  _pyRebinds(lines).forEach(function(h){
    diags.push({line:h.line,code:'PY034',sev:'error',
      msg:'"'+h.name+'" holds '+h.from+' at line '+h.at+' and '+h.to+' here. U bindings have one type.',
      fix:'Use two names, or a union type.',src:''})
  });
  diags.sort(function(a,b){return a.line-b.line});
  return diags
}

// Render the banner that goes at the top of the emitted U. A file with any
// error-level diagnostic is NOT a translation and says so in its first line.
function pyBanner(diags){
  if(!diags.length)return '';
  var errs=diags.filter(function(d){return d.sev==='error'}),
      warns=diags.filter(function(d){return d.sev==='warn'}),
      L=[];
  if(errs.length){
    L.push('// ═══════════════════════════════════════════════════════════════');
    L.push('// TRANSLATION INCOMPLETE — '+errs.length+' construct'+(errs.length>1?'s':'')+' could not be carried into U.');
    L.push('// The code below is NOT equivalent to the Python it came from.');
    L.push('// ═══════════════════════════════════════════════════════════════');
  }else{
    L.push('// ── translated with '+warns.length+' caveat'+(warns.length>1?'s':'')+' — review before use ──');
  }
  diags.forEach(function(d){
    L.push('// '+(d.sev==='error'?'✗':'△')+' '+d.code+'  line '+d.line+'  '+d.msg);
    if(d.fix)L.push('//     → '+d.fix);
  });
  L.push('');
  return L.join('\n')+'\n'
}

function convertPy(code){
var _pyOrigSrc=code;
// A `if TYPE_CHECKING:` block exists only for the type checker and never
// executes. Left in, its imports were emitted inside a parenthesised U block
// and broke the parse. Remove the block (the refusal scan still reports it).
code=(function(sc){
  // Hoist function-local imports. Python defers them to break cycles; U has
  // no local import form, so left in place they emitted `import` inside a
  // parenthesised block and broke the parse.
  var ls0=sc.split('\n'),hoist=[],rest=[];
  ls0.forEach(function(l){
    if(/^\s+(import\s+\w|from\s+[\w.]+\s+import\b)/.test(l)){hoist.push(l.trim())}
    else{rest.push(l)}
  });
  sc=(hoist.length?hoist.join('\n')+'\n':'')+rest.join('\n');
  var ls=sc.split('\n'),keep=[],skip=-1;
  for(var q=0;q<ls.length;q++){
    var ind=ls[q].match(/^(\s*)/)[1].length;
    if(skip>=0){ if(ls[q].trim()==='' || ind>skip){continue} skip=-1 }
    if(/^\s*if\s+(typing\.)?TYPE_CHECKING\s*:/.test(ls[q])){skip=ind;continue}
    keep.push(ls[q])
  }
  return keep.join('\n')})(code);
var msgs=[],lines=code.split('\n'),out=[];var i=0;function gi(l){return l.match(/^(\s*)/)[1].length}
var _stk=[];var _mut={};var _seen={};var _declared={};var _callTypes={};(function(){var _defs={};lines.forEach(function(ln){var dm=ln.match(/^\s*def\s+(\w+)\s*\(([^)]*)\)/);if(dm){_defs[dm[1]]=dm[2].split(',').map(function(p){return p.trim().replace(/[:=].*/,'').trim()}).filter(function(p){return p&&p!=='self'})}});lines.forEach(function(ln){Object.keys(_defs).forEach(function(fn){var cm=ln.match(new RegExp('\\b'+fn+'\\s*\\(([^)]*)\\)'));if(cm&&!/^\s*def\s/.test(ln)){var args=cm[1].split(',').map(function(a){return a.trim()});args.forEach(function(a,ix){var pn=_defs[fn][ix];if(!pn)return;var t=null;if(/^["']/.test(a))t='S';else if(/^\d+\.\d+/.test(a))t='N';else if(/^\d+$/.test(a))t='I';else if(/^(True|False)$/.test(a))t='L';if(t){_callTypes[fn]=_callTypes[fn]||{};_callTypes[fn][pn]=t}})}})})}());// Body-usage type inference: scan function bodies for param usage patterns
(function(){
  var _currentFn = null, _currentParams = [];
  lines.forEach(function(ln) {
    var dm = ln.match(/^\s*def\s+(\w+)\s*\(([^)]*)\)/);
    if (dm) {
      _currentFn = dm[1];
      _currentParams = dm[2].split(',').map(function(p){
        return p.trim().replace(/[:=].*/,'').trim()
      }).filter(function(p){return p && p !== 'self'});
      return;
    }
    if (!_currentFn || !_currentParams.length) return;
    _currentParams.forEach(function(pn) {
      if (!pn || pn==='*' || pn==='/' || !/^\w+$/.test(pn) || (_callTypes[_currentFn] && _callTypes[_currentFn][pn])) return;
      // param.field → Tree (object access)
      if (new RegExp('\\b' + pn + '\\.(\\w+)').test(ln) && !/^\s*self\./.test(ln)) {
        _callTypes[_currentFn] = _callTypes[_currentFn] || {};
        _callTypes[_currentFn][pn] = 'Tree';
      }
      // for x in param → [Tree] (iterable)
      if (new RegExp('for\\s+\\w+\\s+in\\s+' + pn + '\\b').test(ln)) {
        _callTypes[_currentFn] = _callTypes[_currentFn] || {};
        _callTypes[_currentFn][pn] = '[Tree]';
      }
      // param[key] → {S:Tree} (dict access)
      if (new RegExp(pn + '\\[').test(ln) && !/\bfor\b/.test(ln)) {
        _callTypes[_currentFn] = _callTypes[_currentFn] || {};
        if (!_callTypes[_currentFn][pn]) _callTypes[_currentFn][pn] = '{S: Tree}';
      }
    });
  });
})();
lines.forEach(function(ln){var am=ln.trim().match(/^(\w+)\s*([:+\-*\/]?=)[^=]/);if(am){var vn=am[1],op=am[2];if(op!=='='&&op!==':='){_mut[vn]=true}else{if(_seen[vn])_mut[vn]=true;_seen[vn]=true}}});function _tabsFor(nd){return '\t'.repeat(Math.max(0,Math.floor(nd/4)))}function _closeTo(nd){while(_stk.length&&_stk[_stk.length-1].indent>=nd){var b=_stk.pop();out.push(_tabsFor(b.indent)+b.closer)}}

// Post-process Python→U output
var _origConvertPy = convertPy;
convertPy = function(code) {
  var result = _origConvertPy(code);
  var out = result.code;
  // self. → t.
  out = out.replace(/\bself\./g, 't.');
  // None → none
  out = out.replace(/\bNone\b/g, 'none');
  // True/False
  out = out.replace(/\bTrue\b/g, 'true');
  out = out.replace(/\bFalse\b/g, 'false');
  // len(x) → x.length
  out = out.replace(/\blen\((\w+)\)/g, '$1.length');
  // isinstance(x, T) → x :: T
  out = out.replace(/\bisinstance\((\w+),\s*(\w+)\)/g, '$1 :: $2');
  // .append → .push
  out = out.replace(/\.append\(/g, '.push(');
  // str(x) → S(x), int(x) → x.to_int(), float(x) → R(x)
  out = out.replace(/\bstr\(([^)]+)\)/g, 'S($1)');
  out = out.replace(/\bint\(([^)]+)\)/g, '$1.to_int()');
  out = out.replace(/\bfloat\(([^)]+)\)/g, 'R($1)');
  // f-strings: f"hello {name}" → `hello {{name}}`
  out = out.replace(/f"([^"]*)"/g, function(m, s) { return '`' + s.replace(/\{/g, '{{').replace(/\}/g, '}}') + '`'; });
  out = out.replace(/f'([^']*)'/g, function(m, s) { return '`' + s.replace(/\{/g, '{{').replace(/\}/g, '}}') + '`'; });
  // @decorator → // @decorator
  out = out.replace(/^(\t*)@(\w+)/gm, '$1// @$2');
  // [x for x in items] → items
  out = out.replace(/\[\s*(\w+)\s+for\s+\w+\s+in\s+(\w+)\s*\]/g, '$2');
  // [f(x) for x in items] → items.map(x => f(x))
  out = out.replace(/\[\s*(\w+)\((\w+)\)\s+for\s+\2\s+in\s+(\w+)\s*\]/g, '$3.map($2 => $1($2))');
  // raise X → x X
  out = out.replace(/^(\t*)raise\s+/gm, '$1x ');
  // await X → a X
  out = out.replace(/\bawait\s+/g, 'a ');
  // yield X → w X
  out = out.replace(/^(\t*)yield\s+/gm, '$1w ');
  // global x → // global x
  out = out.replace(/^(\t*)global\s+/gm, '$1// global ');
  // with X → // with X
  out = out.replace(/^(\t*)with\s+/gm, '$1// with ');
  // super().__init__ → // super
  out = out.replace(/\bsuper\(\)\.__init__\(/g, '// super(');
  result.code = out;
  return result;
};


function _zeroFor(t){
if(t==='S')return '""';if(t==='L')return 'false';if(t==='N')return '0.0';
if(t==='I')return '0';if(t==='B')return '0';if(t==='Q')return '0';
if(t==='Tree +N'||t==='Lock')return 'none';
if(t==='{S: Tree}')return '{:}';
if(t==='[Tree]'||t.startsWith('['))return '[]';
if(t.includes('+N'))return 'none';
// Class type: default is ClassName({}) — but not single-letter U types
if(/^[A-Z][a-z]/.test(t))return t+'({})';
return '0'}
function inferPyType(v){v=(v||'').trim();
if(v==='None'||v==='none')return 'Tree +N';
if(/^["']/.test(v)||/^f["']/.test(v))return 'S';
if(/^(true|false|True|False)$/.test(v))return 'L';
if(/^\d+\.\d+/.test(v))return 'N';
if(/^\d+$/.test(v))return 'I';
if(v==='{}')return '{S: Tree}';
if(v==='[]'||v.startsWith('['))return '[Tree]';
if(/^(threading\.Lock|Lock)\(\)$/.test(v))return 'Lock';
// Class construction: ClassName(...) → ClassName
var cm=v.match(/^([A-Z]\w*)\(/);
if(cm)return cm[1];
return 'I'}
function _mapPyType(t){if(!t)return null;t=t.trim();
if(t==='str')return'S';if(t==='int')return'I';if(t==='float')return'N';
if(t==='bool')return'L';if(t==='bytes')return'B';if(t==='None'||t==='none')return'none';
var nm=t.match(/^(.+?)\s*\|\s*[Nn]one$/);if(nm)return(_mapPyType(nm[1])||'Tree')+' +N';
if(/\blist\b/i.test(t))return'[Tree]';if(/\bdict\b/i.test(t))return'{S: Tree}';
if(/\btuple\b/i.test(t))return'[Tree]';if(/\bset\b/i.test(t))return'[Tree]';
if(/^[A-Z]\w+$/.test(t))return t;  // Class name
return'Tree'}
function _inferRet(di,dind){for(var k=di+1;k<lines.length;k++){var bl=lines[k];var bs=bl.trimStart();if(!bs)continue;if(gi(bl)<=dind)break;var rm=bs.match(/^return\s+(.+)$/);if(rm){var rv=rm[1].trim();if(/^f?["']/.test(rv))return 'S';if(/^(True|False)$/.test(rv))return 'L';if(/^-?\d+\.\d+/.test(rv))return 'N';if(/^-?\d+$/.test(rv))return 'I';return null}}return null}
while(i<lines.length){
// Skip docstring blocks ("""...""")
if(lines[i].trimStart().startsWith('"""') || lines[i].trimStart().startsWith("'''")){
  var _dq=lines[i].trimStart().startsWith('"""')?'"""':"'''";
  // Check if single-line docstring
  var _ds=lines[i].trimStart();
  if(_ds.indexOf(_dq, 3) >= 0){out.push('\t'.repeat(Math.floor(gi(lines[i])/4))+'// '+_ds.slice(3, _ds.indexOf(_dq,3)));i++;continue}
  // Multi-line: skip until closing
  out.push('\t'.repeat(Math.floor(gi(lines[i])/4))+'// '+_ds.slice(3));
  i++;
  while(i<lines.length && !lines[i].includes(_dq)){
    out.push('\t'.repeat(Math.max(1,Math.floor(gi(lines[i])/4)))+'// '+lines[i].trimStart());
    i++}
  if(i<lines.length){out.push('\t'.repeat(Math.floor(gi(lines[i])/4))+'// '+lines[i].trimStart().replace(_dq,''));i++}
  continue}
var raw=lines[i],s=raw.trimStart(),ind=gi(raw),tabs='\t'.repeat(Math.max(1,Math.floor(ind/4))||0).slice(0,ind>0?undefined:0);
if(!s||s.startsWith('#')){out.push(s.startsWith('#')?tabs+'//'+s.slice(1):'');i++;continue}
if(s.startsWith('__slots__')){i++;continue}
_closeTo(ind);
// *args handling moved to after _ss computation
if(s.startsWith('@')){out.push(tabs+'// [decorator] '+s.trim()+' — in U this maps to the z prefix (z f name); applied manually');msgs.push({line:i+1,text:'Python decorator maps to U\'s z prefix (compile-time/AOP); emitted as a note.',type:'warn'});i++;continue}
if(s.startsWith('from ')||s.startsWith('import ')){out.push(tabs+'// '+s);i++;continue}
// Strip typing module annotations and join multi-line defs
var _ss=s.replace(/\*\*\w+(?:\s*:\s*[^,)]+)?/g,'').replace(/\^\w+(?:\s*:\s*[^,)]+)?/g,'').replace(/\bt\.Any\b/g,'Tree').replace(/\bt\.Optional\[([^\]]+)\]/g,'$1').replace(/\bt\.Union\[([^\]]+)\]/g,'$1').replace(/\bt\.List\[([^\]]+)\]/g,'[$1]').replace(/\bt\.Dict\[([^\]]+)\]/g,'{$1}').replace(/\bt\.Iterator\b/g,'[Tree]').replace(/\bt\.Callable\b/g,'(Tree) -> Tree').replace(/\bt\.AnyStr\b/g,'S').replace(/\s*\|\s*None\b/g,' +N');
// Multi-line def: join continuation lines
if(_ss.match(/^(?:async\s+)?def\s+\w+\s*\(/) && !_ss.includes('):') && !_ss.includes(') ->')) {
  var _jk=i+1;while(_jk<lines.length && _jk < i + 30 && !((_ss.split('(').length-1) <= (_ss.split(')').length-1) && (_ss.includes('):') || _ss.includes(') ->')))){_ss+=' '+lines[_jk].trim().replace(/\bt\.Any\b/g,'Tree').replace(/\bt\.Optional\[([^\]]+)\]/g,'$1').replace(/\s*\|\s*None\b/g,' +N');_jk++}
  if(_ss.includes('):') || _ss.includes(') ->')){i=_jk-1}
}
// Handle *args/**kwargs and ^ leftovers in _ss
_ss=_ss.replace(/\^\w+(?:\s*:\s*[^,)]+)?/g, '').replace(/,\s*,/g,',').replace(/\(\s*,/,'(').replace(/,\s*\)/,')');
if(/\*\w+/.test(_ss)&&/[(,]\s*\*/.test(_ss)){
  _ss=_ss.replace(/\*\*(\w+)(?:\s*:\s*[^,)]+)?/g,'').replace(/\*(\w+)/g,'...$1').replace(/,\s*,/g,',').replace(/\(\s*,/,'(').replace(/,\s*\)/,')');
}
var m=_ss.match(/^(async\s+)?def\s+(\w+)\s*\((.*)\)\s*(?:->\s*([^:]+))?\s*:/);
if(m){if(m[2]==='__init__'){var _ci=gi(raw);var _fields=[];var _k=i+1;while(_k<lines.length){var _bl=lines[_k];var _bs=_bl.trimStart();if(!_bs){_k++;continue}if(gi(_bl)<=_ci)break;var _fm=_bs.match(/^self\.(\w+)\s*=\s*(.+)$/);if(_fm){
// Infer field type: if RHS is a param name, check param's default/type
var _rhs=_fm[2].trim();
var _ft=null;
// Check if RHS is a parameter name from __init__
var _paramMatch=m[3]?m[3].split(',').map(function(p){return p.trim()}).filter(function(p){return p!=='self'}):[];
var _isParam=_paramMatch.some(function(pm){
  var pn=pm.replace(/[:=].*/,'').trim();
  if(pn===_rhs){
    // Found: check default value
    var dm=pm.match(/=\s*(.+)$/);
    if(dm){_ft=inferPyType(dm[1].trim())}
    // Check type hint
    var tm=pm.match(/:\s*(\w+)/);
    if(tm){var _h={'int':'I','float':'N','str':'S','bool':'L'};_ft=_h[tm[1]]||tm[1]}
    return true
  }
  return false
});
if(!_ft)_ft=inferPyType(_rhs);
_ft=_ft||'I';
// If inferred type has +N, field needs +N
var _nullable=(_ft.includes('+N')||_rhs==='None'||_rhs==='none')?' +N':'';
var _cleanType=_ft.replace(/\s*\+N/g,'');
_fields.push(tabs+_fm[1]+': '+_cleanType+' +M'+_nullable+' = '+_zeroFor(_ft))}_k++}_fields.forEach(function(fl){out.push(fl)});i=_k;continue}var isA=!!m[1],nm=uName(m[2]),rp=m[3],rh=m[4];
var ps=rp?rp.split(',').map(p=>{p=p.trim();if(p==='self'||p.startsWith('*'))return null;var dm=p.match(/^(\w+)(?:\s*:\s*([\w\[\], ]+))?\s*=\s*(.+)$/);if(dm){var tp=dm[2]?pyT(dm[2].trim()):inferPyType(dm[3]);return _pyRen(dm[1])+': '+tp+' = '+px(dm[3])}var tm=p.match(/^(\w+)\s*:\s*([\w\[\], ]+)$/);if(tm)return _pyRen(tm[1])+': '+pyT(tm[2].trim());var bare=p.match(/^(\w+)$/);if(bare){var _ct=(_callTypes[m[2]]&&_callTypes[m[2]][bare[1]])||'I';return _pyRen(bare[1])+': '+_ct}return p}).filter(Boolean).join(', '):'';
if(rp){_renames=rp.split(',').map(function(p){p=p.trim().replace(/[:=].*$/,'').trim().replace(/^\*+/,'');return p}).filter(function(p){return p.length===1&&/[A-Za-z]/.test(p)})}else{_renames=[]}
if(nm==='// constructor'){out.push(tabs+'// constructor')}else{var _rh=rh?pyT(rh):_inferRet(i,gi(raw));out.push(tabs+(isA?'f+A ':'f ')+nm+'('+ps+')'+(_rh?' -> '+_rh:''))}i++;continue}
m=s.match(/^class\s+(\w+)(?:\((\w+)\))?\s*:/);if(m){out.push(tabs+'d '+m[1]+(m[2]&&m[2]!=='object'?' : '+m[2]:''));i++;continue}
m=s.match(/^if\s+(.+):/);if(m&&i+1<lines.length){
var nx=lines[i+1]?.trimStart();
// Simple: if X: return Y (no else) 
if(nx&&nx.startsWith('return ')&&!(lines[i+2]?.trimStart().startsWith('el'))){out.push(tabs+px(m[1])+' ? r => '+px(nx.slice(7)));i+=2;continue}
// if X: return A / else: return B → X ? r => A ! r => B
if(nx&&nx.startsWith('return ')&&lines[i+2]?.trimStart()==='else:'){
var _elBody=lines[i+3]?.trimStart();
if(_elBody&&_elBody.startsWith('return ')){out.push(tabs+px(m[1])+' ? r => '+px(nx.slice(7)));out.push(tabs+'! r => '+px(_elBody.slice(7)));i+=4;continue}
// elif chain: if X: return A / elif Y: return B / else: return C
}
if(nx&&nx.startsWith('return ')){
var _nxt2=lines[i+2]?.trimStart();
var _elifM=_nxt2?.match(/^elif\s+(.+):/);
if(_elifM){
out.push(tabs+px(m[1])+' ? r => '+px(nx.slice(7)));
i+=2;
// consume elif chain
while(i<lines.length){
var _el=lines[i]?.trimStart();var _em=_el?.match(/^elif\s+(.+):/);
if(_em){var _eb=lines[i+1]?.trimStart();if(_eb&&_eb.startsWith('return ')){out.push(tabs+px(_em[1])+' ? r => '+px(_eb.slice(7)));i+=2;continue}break}
if(_el==='else:'){var _fb=lines[i+1]?.trimStart();if(_fb&&_fb.startsWith('return ')){out.push(tabs+'! r => '+px(_fb.slice(7)));i+=2}break}
break}
continue}}
// if X: single_stmt (no else)
if(nx&&!nx.startsWith('return ')&&!(lines[i+2]?.trimStart().startsWith('el'))&&gi(lines[i+1])>ind){
var _ifBody=[];var _ifK=i+1;while(_ifK<lines.length){var _il=lines[_ifK];if(!_il.trim()){_ifK++;continue}if(gi(_il)<=ind)break;var _ilt=_il.trimStart();if(_ilt.startsWith('return ')){_ifBody.push(tabs+'\t'+'r => '+px(_ilt.slice(7)))}else{_ifBody.push(tabs+'\t'+px(_ilt))};_ifK++}
// Check for elif/else after
var _elseBody=[];var _elifCond=null;
if(_ifK<lines.length){var _en=lines[_ifK]?.trimStart();
if(_en&&_en.startsWith('else:')){_ifK++;while(_ifK<lines.length){var _el2=lines[_ifK];if(!_el2.trim()){_ifK++;continue}if(gi(_el2)<=ind)break;var _eline=_el2.trimStart();if(_eline.startsWith('return ')){_elseBody.push(tabs+'\t'+'r => '+px(_eline.slice(7)))}else{_elseBody.push(tabs+'\t'+px(_eline))};_ifK++}}
else if(_en){var _em3=_en.match(/^elif\s+(.+):/);if(_em3){_elifCond=_em3[1];_ifK++;while(_ifK<lines.length){var _el3=lines[_ifK];if(!_el3.trim()){_ifK++;continue}if(gi(_el3)<=ind)break;var _el3line=_el3.trimStart();if(_el3line.startsWith('return ')){_elseBody.push(tabs+'\t'+'r => '+px(_el3line.slice(7)))}else{_elseBody.push(tabs+'\t'+px(_el3line))};_ifK++}}}}
if(_ifBody.length===1&&_elseBody.length===0){out.push(tabs+px(m[1])+' ? '+_ifBody[0].trim())}
else if(_elseBody.length>0){out.push(tabs+px(m[1])+' ? (\n'+_ifBody.join('\n')+'\n'+tabs+')');if(_elifCond){out.push(tabs+px(_elifCond)+' ? (\n'+_elseBody.join('\n')+'\n'+tabs+')')}else{out.push(tabs+'! (\n'+_elseBody.join('\n')+'\n'+tabs+')')}}
else{out.push(tabs+px(m[1])+' ? (\n'+_ifBody.join('\n')+'\n'+tabs+')')}
i=_ifK;continue}}
if(s.startsWith('return ')){out.push(tabs+'r => '+px(s.slice(7)));i++;continue}
    // try: → collect try body, attach x.on() from except
    if(s==='try:'){var _tryLines=[];var _tryInd=ind;i++;while(i<lines.length){var _tl=lines[i];var _ts=_tl.trimStart();if(!_ts){i++;continue}if(gi(_tl)<=_tryInd)break;_tryLines.push(tabs+'\t'+px(_ts));i++}var _excepts=[];while(i<lines.length){var _el=lines[i];var _es=_el.trimStart();var _em2=_es.match(/^except\s+(\w+)(?:\s+as\s+(\w+))?:/);if(!_em2)break;var _etype=_em2[1]||'Error';var _ename=(_em2[2]&&_em2[2]!=='e')?_em2[2]:'err';i++;var _catchLines=[];while(i<lines.length){var _cl=lines[i];var _cs=_cl.trimStart();if(!_cs){i++;continue}if(gi(_cl)<=_tryInd)break;_catchLines.push(tabs+'\t\t'+px(_cs));i++}_excepts.push({type:_etype,name:_ename,body:_catchLines})}if(_tryLines.length===1&&_tryLines[0].includes('r =>')){var _expr=_tryLines[0].trim().replace(/^r => /,'');var _h=_excepts.map(function(ex){if(ex.body.length===1&&ex.body[0].includes('r =>')){return tabs+'\t('+ex.name+': '+ex.type+') => '+ex.body[0].trim().replace(/^r => /,'')}return tabs+'\t('+ex.name+': '+ex.type+') => (\n'+ex.body.join('\n')+'\n'+tabs+'\t)'});out.push(tabs+'r => '+_expr+' x.on(\n'+_h.join(',\n')+'\n'+tabs+')')}else{var _h2=_excepts.map(function(ex){return tabs+'\t('+ex.name+': '+ex.type+') => (\n'+ex.body.join('\n')+'\n'+tabs+'\t)'});out.push(tabs+'(\n'+_tryLines.join('\n')+'\n'+tabs+') x.on(\n'+_h2.join(',\n')+'\n'+tabs+')')}continue}
    // except without preceding try
    m=s.match(/^except\s+(\w+)(?:\s+as\s+(\w+))?:/);
    if(m){i++;continue}
    // raise X → x X
    if(s.startsWith('raise ')){out.push(tabs+'x '+px(s.slice(6)));i++;continue}
// with open(...) as f → f = open(...) (U manages resources via RAII)
    // with expr: (no as) → just emit body (U handles cleanup via RAII)
    m=s.match(/^with\s+([\w.]+)\s*:/);
    if(m&&!m[0].includes(' as ')){_stk.push({indent:ind,closer:'// end with'});i++;continue}
    m=s.match(/^with\s+(.+?)\s+as\s+(\w+)\s*:/);
    if(m){out.push(tabs+uName(m[2])+' = '+px(m[1]));_stk.push({indent:ind,closer:'// end with'});i++;continue}
    if(s==='return'){out.push(tabs+'r => none');i++;continue}
m=s.match(/^self\.(\w+)\s*=\s*(.+)$/);if(m){out.push(tabs+'t.'+m[1]+' = '+px(m[2]));i++;continue}
var _em=s.match(/^for\s+(\w+)\s*,\s*(\w+)\s+in\s+enumerate\((.+?)\)\s*:/);if(_em){var _idx=_em[1],_val=_em[2],_it=_em[3];[_idx,_val].forEach(function(v){if(v.length===1&&/[A-Za-z]/.test(v)&&_renames.indexOf(v)<0)_renames.push(v)});out.push(tabs+px(_it)+'.on(('+uName(_val)+', '+uName(_idx)+') => (');_stk.push({indent:ind,closer:'))'});i++;continue}var _mm=s.match(/^for\s+(\w+)\s*,\s*(\w+)\s+in\s+(.+):/);if(_mm){var _a=_mm[1],_b=_mm[2],_z=_mm[3];[_a,_b].forEach(function(v){if(v.length===1&&/[A-Za-z]/.test(v)&&_renames.indexOf(v)<0)_renames.push(v)});out.push(tabs+px(_z)+'.on(('+uName(_a)+', '+uName(_b)+') => (');_stk.push({indent:ind,closer:'))'});i++;continue}m=s.match(/^for\s+(\w+)\s+in\s+(.+):/);if(m){var _lv=m[1];if(_lv.length===1&&/[A-Za-z]/.test(_lv)&&_renames.indexOf(_lv)<0)_renames.push(_lv);out.push(tabs+px(m[2])+'.on('+uName(_lv)+' => (');_stk.push({indent:ind,closer:'))'});i++;continue}
m=s.match(/^(\w+)\s*([:+\-*\/]?=)\s*(.+)$/);if(m){var _vn=m[1];var _decl=(_mut[_vn]&&!_declared[_vn]);if(_decl)_declared[_vn]=true;var _pfx=_decl?(': I +M '):' ';if(m[2]==='='||m[2]===':=')out.push(tabs+_vn+_pfx+'= '+px(m[3]));else{var o=m[2].slice(0,-1);out.push(tabs+_vn+_pfx+'= '+_vn+' '+o+' '+px(m[3]))}i++;continue}
out.push(tabs+px(s));i++}
_closeTo(-1);
    // Scan for implicit conversions
    var uCode = out.join('\n');
    // Warn about + with mixed types (could be string concat)
    var lines2 = uCode.split('\n');
    lines2.forEach((l, i) => {
      if (l.includes('.__string__()') === false && /\+ "/.test(l)) {
        // string concat with non-string — might need .string()
      }
    });
    // ── Idiom repairs ────────────────────────────────────────────────
    // These used to pass through verbatim and produce U that cannot parse.
    // Each is a genuine mapping, not a rename.

    // `x in seq` / `x not in seq` → containment call. U has no `in` operator.
    // Guarded so the `in` of a for-header is never touched.
    // `not` has already become `!` by this point in the pipeline, so the
    // negated form arrives as `x ! in seq` — handle that spelling first.
    uCode = uCode.replace(/^(\s*)(?!.*\bfor\b)(.*?)([\w.\[\]()"']+)\s*!\s*in\s+([\w.\[\]()]+)/gm,
        function(_, sp, pre, needle, hay){ return sp + pre + hay + '.contains(' + needle + ') == false' });
    uCode = uCode.replace(/^(\s*)(?!.*\bfor\b)(.*?)([\w.\[\]()"']+)\s+not\s+in\s+([\w.\[\]()]+)/gm,
        function(_, sp, pre, needle, hay){ return sp + pre + hay + '.contains(' + needle + ') == false' });
    uCode = uCode.replace(/^(\s*)(?!.*\bfor\b)(.*?)([\w.\[\]()"']+)\s+in\s+([\w.\[\]()]+)/gm,
        function(_, sp, pre, needle, hay){ return sp + pre + hay + '.contains(' + needle + ')' });

    // Chained comparison `0 < x < 10` → `0 < x & x < 10`. Python evaluates the
    // middle term once and ands the pair; U has no chained form at all, so the
    // untranslated version was a parse error.
    uCode = uCode.replace(/([\w.()"']+)\s*(<=?|>=?)\s*([\w.()"']+)\s*(<=?|>=?)\s*([\w.()"']+)/g,
        function(m, a, o1, b, o2, c){ return a+' '+o1+' '+b+' & '+b+' '+o2+' '+c });

    // `assert cond, "msg"` → a guard that throws. Silently dropping an assert
    // removes a check the author put there on purpose.
    uCode = uCode.replace(/^(\s*)assert\s+([^,]+?)\s*,\s*(.+)$/gm,
        function(_, sp, cond, msg){ return sp + '(' + cond.trim() + ') == false ? x Error({ message: ' + msg.trim() + ' })' });
    uCode = uCode.replace(/^(\s*)assert\s+(.+)$/gm,
        function(_, sp, cond){ return sp + '(' + cond.trim() + ') == false ? x Error({ message: "assertion failed" })' });

    // `pass` is a statement placeholder; U's is the value `none`.
    uCode = uCode.replace(/^(\s*)pass\s*$/gm, '$1none');

    // Tuple swap `a, b = b, a` → two statements through a temp. U has no
    // tuple, so the comma form was emitted verbatim and never parsed.
    uCode = uCode.replace(/^(\s*)(\w+)\s*,\s*(\w+)\s*=\s*(\w+)\s*,\s*(\w+)\s*$/gm,
        function(m, sp, l1, l2, r1, r2){
            if (l1 === r2 && l2 === r1) {
                return sp+'_swap = '+l1+'\n'+sp+l1+' = '+l2+'\n'+sp+l2+' = _swap';
            }
            return sp+l1+' = '+r1+'\n'+sp+l2+' = '+r2;
        });

    // Final cleanup: convert any remaining Python keywords in output
    uCode = uCode.replace(/\bself\./g, 't.')
      .replace(/^(\s*)return\s+(.+)$/gm, '$1r => $2')
      .replace(/^(\s*)return$/gm, '$1r => none')
      .replace(/^(\s*)raise\s+(.+)$/gm, '$1x $2')
      .replace(/^(\s*)if\s+(.+):\s*$/gm, '$1$2 ? (')
      .replace(/^(\s*)elif\s+(.+):\s*$/gm, '$1) $2 ? (')
      .replace(/^(\s*)else:\s*$/gm, '$1) ! (');
    // Refusal pass: report what could not be carried over, and say so in
    // the first line of the output. A file with any error-level diagnostic
    // is not a translation, and callers can check .ok rather than grepping.
    var _diags = pyScan(code);
    if(/^\s*if\s+(typing\.)?TYPE_CHECKING\s*:/m.test(_pyOrigSrc)){
      _diags.push({line:1,code:'PY060',sev:'warn',
        msg:'if TYPE_CHECKING: block dropped — it is type-only and never runs.',
        fix:'None needed; U resolves types at compile time.',src:''})
    }
    _diags.sort(function(a,b){return a.line-b.line});
    _diags.forEach(function(d){
      msgs.push({line:d.line, type:(d.sev==='error'?'err':'warn'),
                 text:d.code+': '+d.msg})
    });
    var _ok = !_diags.some(function(d){return d.sev==='error'});
    return{code:(pyBanner(_diags)+uCode.trim()).trim(),
           messages:msgs, diagnostics:_diags, ok:_ok}}


// ── TS type → U type mapping ────────────────────────────────────────
function _tsTypeToU(t) {
  if (!t) return 'I';
  t = t.trim();
  // Remove | null, | undefined
  t = t.replace(/\s*\|\s*(?:null|undefined)/g, '');
  // Primitive mappings
  var map = {
    'string': 'S', 'number': 'N', 'boolean': 'L', 'void': 'none',
    'any': 'Tree', 'unknown': 'Tree', 'never': 'none',
    'bigint': 'I', 'symbol': 'S', 'object': 'Tree',
    'String': 'S', 'Number': 'N', 'Boolean': 'L',
    'Date': 'S', 'RegExp': 'S', 'Error': 'S',
    'Buffer': '[B]', 'Uint8Array': '[B]',
  };
  if (map[t]) return map[t];
  // Array types: T[] → [U], Array<T> → [U]
  var arrM = t.match(/^(\w+)\[\]$/);
  if (arrM) return '[' + _tsTypeToU(arrM[1]) + ']';
  arrM = t.match(/^Array<(.+)>$/);
  if (arrM) return '[' + _tsTypeToU(arrM[1]) + ']';
  // Promise<T> → T (U handles async differently)
  var promM = t.match(/^Promise<(.+)>$/);
  if (promM) return _tsTypeToU(promM[1]);
  // Record<K,V> → {K:V}
  var recM = t.match(/^Record<(\w+),\s*(.+)>$/);
  if (recM) return '{' + _tsTypeToU(recM[1]) + ':' + _tsTypeToU(recM[2]) + '}';
  // Map<K,V> → {K:V}
  var mapM = t.match(/^Map<(\w+),\s*(.+)>$/);
  if (mapM) return '{' + _tsTypeToU(mapM[1]) + ':' + _tsTypeToU(mapM[2]) + '}';
  // Set<T> → [T]
  var setM = t.match(/^Set<(.+)>$/);
  if (setM) return '[' + _tsTypeToU(setM[1]) + ']';
  // Union: A | B → Tree (can't express in U simply)
  if (t.includes('|')) return 'Tree';
  // Tuple: [A, B] → (A, B)
  // Unknown → pass through as-is (class name)
  return t;
}

function _tsDefault(t) {
  t = (t || '').trim().replace(/\s*\|.*/,'');
  if (['string','String'].includes(t)) return '""';
  if (['number','Number','bigint'].includes(t)) return '0';
  if (['boolean','Boolean'].includes(t)) return 'false';
  if (t.endsWith('[]') || t.startsWith('Array')) return '[]';
  return '0';
}

function _tsStripParamTypes(params) {
  return params.replace(/(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*/g, '$1')
               .replace(/(\w+)\?/g, '$1');
}

function convertTS(code) {
  _usedJS = new Set(); _nameMapJS = {};
  var srcCode = code;
  var msgs = [];
  
  // Phase 1: Extract type info
  var _tsArrayVars = {}, _tsMapVars = {};
  // Extract param AND return types from TS annotations before stripping
  _tsFuncParamTypes_g = {}; _tsFuncRetTypes_g = {};
  srcCode.replace(/function\s+(\w+)\s*\([^)]*\)\s*:\s*(\w[\w\[\]<>|,\s]*?)\s*\{/g, function(_, fn, rt) {
    _tsFuncRetTypes_g[fn] = _tsTypeToU(rt.trim());
    return _;
  });
  _tsFuncParamTypes_g = _tsParamTypes(srcCode);
  srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*\w+\[\]/g, function(_,n){ _tsArrayVars[n]=true; return _; });
  srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*Array</g, function(_,n){ _tsArrayVars[n]=true; return _; });
  srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*Record</g, function(_,n){ _tsMapVars[n]=true; return _; });
  
  // Phase 2: Convert TS constructs to U
  // interface → d
  srcCode = srcCode.replace(/^(?:export\s+)?interface\s+(\w+)(?:<[^>]*>)?(?:\s+extends\s+([\w,\s]+))?\s*\{([^}]*)\}/gm, function(_, name, ext, body) {
    var u = 'd ' + name + (ext ? ' : ' + ext.trim() : '');
    body.split(/[;\n]/).forEach(function(line) {
      line = line.trim(); if (!line) return;
      var mm = line.match(/^(\w+)\s*[\?(]?([^)]*)\)?\s*(?::\s*([\w\[\]<>|, ]+))?$/);
      if (mm && line.includes('(')) {
        var ret = mm[3] && mm[3] !== 'void' ? ' -> ' + _tsTypeToU(mm[3]) : '';
        u += '\n\tf ' + mm[1] + '()!' + ret;
      } else {
        var pm = line.replace(/readonly\s+/, '').match(/^(\w+)\??\s*:\s*(.+)$/);
        if (pm) u += '\n\t' + pm[1] + ': ' + _tsTypeToU(pm[2]) + ' +M = ' + _tsDefault(pm[2]);
      }
    });
    return u;
  });
  
  // type alias → comment (handle both simple and object types)
  srcCode = srcCode.replace(/^(?:export\s+)?type\s+\w+[^=]*=\s*\{[^}]*\}\s*;?$/gm, function(m) {
    return '// ' + m.trim();
  });
  srcCode = srcCode.replace(/^(?:export\s+)?type\s+[^\n]+$/gm, function(m) {
    if (m.trim().startsWith('//')) return m; // already commented
    return '// ' + m.trim();
  });
  
  // enum → d
  srcCode = srcCode.replace(/^(?:export\s+)?(?:const\s+)?enum\s+(\w+)\s*\{([^}]*)\}/gm, function(_, name, body) {
    var u = 'd ' + name;
    var idx = 0;
    body.split(',').forEach(function(v) {
      v = v.trim(); if (!v) return;
      var parts = v.split('=').map(function(x){return x.trim()});
      u += '\n\t' + parts[0] + ': I +G = ' + (parts[1] || String(idx));
      idx++;
    });
    return u;
  });
  
  // Phase 3: Strip remaining TS syntax
  srcCode = srcCode
    .replace(/(\w)\?(\s*[:),])/g, '$1$2')
    .replace(/\b(?:Readonly|Partial|Required|Pick|Omit|Record|Extract|Exclude)<([^>]+)>/g, '$1')
    .replace(/readonly\s+/g, '')
    .replace(/<[A-Za-z_{][\w, =<>{}:.;|\s\[\]]*>/g, '')
    // After generic strip, T[] type params become bare — strip them
    .replace(/\b[A-Z]\[\]/g, 'any[]')
    .replace(/as\s+[A-Za-z_][\w.\[\]<>| ]*/g, '')
    .replace(/\)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*(?=\s*[{=>])/g, ')')
    .replace(/((?:const|let|var)\s+\w+)\s*:\s*(?:\[[^\]]*\]|[A-Za-z_{][\w.\[\]<>{}:;| ]*)\s*(=)/g, '$1 $2')
    .replace(/([(,]\s*\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*(?=\s*[,)=])/g, '$1')
    // Rest param type: ...args: T → ...args
    .replace(/(\.\.\.\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*/g, '$1')
    // Array type params: items: string[] → items
    .replace(/([(,]\s*\w+)\s*:\s*\w+\[\](?=\s*[,)=])/g, '$1')
    // Class property declarations: db: any; → /* db */
    .replace(/^(\s*)(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*;/gm, '$1// $2')
    // Remaining : Type before ; at end of line
    .replace(/(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*;/g, '$1;')
    .replace(/^(\s*\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*$/gm, '$1')
    .replace(/(\w)!(?=[.;,)\]\s=]|$)/g, function(m, pre, off, str) {
      // Don't strip ! inside string literals
      var before = str.substring(0, off);
      var dq = (before.match(/"/g) || []).length;
      var sq = (before.match(/'/g) || []).length;
      if (dq % 2 === 1 || sq % 2 === 1) return m; // inside string
      return pre;
    })
    .replace(/^declare\s+/gm, '')
    .replace(/^export\s+default\s+/gm, '')
    .replace(/^export\s+(?=(?:const|let|var|function|class|async))/gm, '')
    .replace(/\s*\|\s*(?:null|undefined)/g, '')
    .replace(/satisfies\s+[A-Za-z_][\w.\[\]<>| ]*/g, '')
    .replace(/\babstract\s+/g, '')
    .replace(/\bas\s+[A-Za-z_][\w.\[\]<>| ]*/g, "")
    .replace(/^(\s*)(public|private|protected|readonly)\s+/gm, '$1').replace(/^(\s*)(public|private|protected|readonly)\s+/gm, '$1')
    .replace(/(constructor\s*\([^)]*?)(?:public|private|protected|readonly)\s+(\w+)/g, '$1$2')
    .replace(/(constructor\s*\([^)]*?)(?:public|private|protected|readonly)\s+(\w+)/g, '$1$2')
    // Mid-line access modifiers (single-line class bodies)
    .replace(/\b(private|public|protected)\s+(readonly\s+)?/g, '')
    .replace(/\breadonly\s+/g, '')
    // Re-strip param types after modifier removal (constructor(private readonly config: Config) → constructor(config))
    .replace(/([(,]\s*\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*(?=\s*[,)=])/g, '$1')
    // Single-line class property: items: Type = val → items = val (non-anchored)
    .replace(/(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*(=[^;]*;)/g, '$1 $2')
    // Single-line class property declaration: name: Type; → // name
    .replace(/(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*;/g, '/* $1 */')
    // Readonly<{...}> → the inner type after generic strip
    .replace(/Readonly<([^>]+)>/g, '$1')
    // T extends { ... } in generics — already stripped by generic strip
    // But `extends { id: number }` might leave bare { id: number }
    .replace(/extends\s*\{[^}]*\}/g, '')
    // Class property: key: string = null → key = null
    .replace(/^(\s*)(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*(=[^;]*);?$/gm, '$1$2 $3;')
    // Class property declaration (no init): key: Type; → // key
    .replace(/^(\s*)(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*;/gm, '$1// $2')
    // Method signatures without body: run(): void; → run() {}
    .replace(/(\w+)\s*\(([^)]*)\)\s*:\s*[\w\[\]<>| ]+\s*;/g, '$1($2) {}')
    // Callback type params: (x: number) => void → Function
    .replace(/:\s*\([^)]*\)\s*=>\s*[\w\[\]<>| ]+/g, '')
    ;
  

  // Mixed U+JS: split and convert JS blocks through convertJS
  var _hasJSKW = /\b(class|function|const|let|var)\b/.test(srcCode);
  if (!_hasJSKW) {
    return { code: srcCode.trim(), messages: msgs };
  }
  var _allLines = srcCode.split('\n'), _uPart = [], _jsPart = [], _inJS = false;
  for (var _li = 0; _li < _allLines.length; _li++) {
    var _lt = _allLines[_li].trim();
    if (/^(class|function|const|let|var|async)\b/.test(_lt)) _inJS = true;
    if (/^[dfc] /.test(_lt) || /^f\+/.test(_lt)) _inJS = false;
    if (_inJS) _jsPart.push(_allLines[_li]); else _uPart.push(_allLines[_li]);
  }
  var _uText = _uPart.filter(function(l){return l.trim()}).join('\n');
  if (_jsPart.length > 0) {
    var _jsR2 = convertJS(_jsPart.join('\n'));
    if (_jsR2.code && !_jsR2.code.startsWith('// Parse error')) _uText += '\n' + _jsR2.code;
    return { code: _uText.trim(), messages: msgs.concat(_jsR2.messages || []) };
  }
// Parse as JS
  var _jsResult = convertJS(srcCode);
  // If JS parse produces empty/error but we have U content (comments, d lines),
  // return the pre-processed srcCode
  if (!_jsResult.code || _jsResult.code.startsWith('// Parse error')) {
    // If srcCode has real content beyond comments, try harder
    var _nonComment = srcCode.split('\n').filter(function(l){return l.trim() && !l.trim().startsWith('//')}).join('\n');
    if (_nonComment.trim()) {
      var _retry = convertJS(_nonComment);
      if (_retry.code && !_retry.code.startsWith('// Parse error')) {
        // Prepend the comments
        var _comments = srcCode.split('\n').filter(function(l){return l.trim().startsWith('//')}).join('\n');
        return { code: (_comments ? _comments + '\n' : '') + _retry.code, messages: msgs.concat(_retry.messages) };
      }
    }
    if (srcCode.trim().startsWith('//') || srcCode.trim().startsWith('d ')) {
      return { code: srcCode.trim(), messages: msgs };
    }
  }
  return _jsResult;
}


function doTranspile(){var code=srcE.getValue(),con=document.getElementById('console');con.innerHTML='';if(!code.trim()){outE.setValue('');document.getElementById('status-text').textContent='Ready';document.getElementById('stats').textContent='';return}
var t0=performance.now();var srcCode = code;
  // ── TypeScript → JavaScript preprocessing ─────────────────────────
  // Strategy: extract TS type info for smarter transpilation,
  // then strip TS syntax so acorn can parse as JS.
  // TS is the primary transpiler; JS is the special case where
  // this preprocessing is skipped.
  
  var _tsTypes = (lang === 'typescript') ? _tsParamTypes(srcCode) : {};
  var _tsArrayVars = {};  // var name → true if typed as array
  var _tsMapVars = {};    // var name → true if typed as object/Record
  
  if (lang === 'typescript') {
    // Phase 1: Extract type information BEFORE stripping
    // Track which variables are arrays vs objects from type annotations
    srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*(\w+)\[\]/g, function(_,name) {
      _tsArrayVars[name] = true; return _; });
    srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*Array<[^>]+>/g, function(_,name) {
      _tsArrayVars[name] = true; return _; });
    srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*Record<[^>]+>/g, function(_,name) {
      _tsMapVars[name] = true; return _; });
    srcCode.replace(/(?:const|let|var)\s+(\w+)\s*:\s*Map<[^>]+>/g, function(_,name) {
      _tsMapVars[name] = true; return _; });
    // Function params
    srcCode.replace(/(\w+)\s*:\s*\w+\[\]/g, function(_,name) {
      _tsArrayVars[name] = true; return _; });

    // Phase 2: Convert TS-specific constructs to U BEFORE stripping
    
    // interface → d (handle multi-line)
    srcCode = srcCode.replace(/^interface\s+(\w+)(?:\s+extends\s+[\w,\s]+)?\s*\{([\s\S]*?)^\}/gm, function(_, name, body) {
      var u = 'd ' + name;
      body.split(/[;\n]/).forEach(function(line) {
        line = line.trim(); if (!line || line === '{' || line === '}') return;
        // Method: name(params): RetType
        var mm = line.match(/^(\w+)\s*(?:<[^>]*>)?\s*\(([^)]*)\)\s*(?::\s*([\w\[\]<>|]+))?$/);
        if (mm) {
          var ret = mm[3] && mm[3] !== 'void' ? ' -> ' + _tsTypeToU(mm[3]) : '';
          u += '\n\tf ' + mm[1] + '(' + _tsStripParamTypes(mm[2]) + ')!' + ret;
          return;
        }
        // Property: name: Type (with optional readonly)
        var pm = line.replace(/^readonly\s+/, '').match(/^(\w+)\??\s*:\s*(.+)$/);
        if (pm) {
          u += '\n\t' + pm[1] + ': ' + _tsTypeToU(pm[2]) + ' +M = ' + _tsDefault(pm[2]);
        }
      });
      return u;
    });
    
    // type alias → // type alias (comment, no direct U equivalent)
    srcCode = srcCode.replace(/^type\s+\w+(?:<[^>]*>)?\s*=\s*[^;]+;?$/gm, function(m) {
      return '// ' + m.trim();
    });
    
    // enum → d with static fields
    srcCode = srcCode.replace(/^(?:export\s+)?(?:const\s+)?enum\s+(\w+)\s*\{([^}]*)\}/gm, function(_, name, body) {
      var u = 'd ' + name;
      var idx = 0;
      body.split(',').forEach(function(v) {
        v = v.trim(); if (!v) return;
        var parts = v.split('=').map(function(x) { return x.trim(); });
        var val = parts[1] || String(idx);
        u += '\n\t' + parts[0] + ': I +G = ' + val;
        idx = parseInt(val) + 1 || idx + 1;
      });
      return u;
    });
    
    // Phase 3: Strip remaining TS syntax for acorn
    srcCode = srcCode
      // Optional params: x? → x
      .replace(/(\w)\?(\s*[:),])/g, '$1$2')
      // Generic type params: <T>, <T extends U>
      .replace(/\b(?:Readonly|Partial|Required|Pick|Omit|Record|Extract|Exclude)<([^>]+)>/g, '$1')
    .replace(/readonly\s+/g, '')
    .replace(/<[A-Za-z_{][\w, =<>{}:.;|\s\[\]]*>/g, '')
      // Type assertions: x as Type, <Type>x
      .replace(/\bas\s+[A-Za-z_][\w.\[\]<>|]*/g, '')
      .replace(/<[A-Za-z_][\w.\[\]<>|]*>(?=\w)/g, '')
      // Return type annotations: ): RetType {
      .replace(/\)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*(?=\s*\{)/g, ')')
      .replace(/\)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*(?=\s*=>)/g, ')')
      // Variable type annotations: var x: Type =
      .replace(/((?:const|let|var)\s+\w+)\s*:\s*(?:\[[^\]]*\]|[A-Za-z_{][\w.\[\]<>{}:;| ]*)\s*(=)/g, '$1 $2')
      // Param type annotations: (x: Type) and (x: Type, y: Type)
      .replace(/(\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*(?=\s*[,)=])/g, '$1')
      // Standalone type annotations at end: x: Type\n
      .replace(/^(\s*\w+)\s*:\s*[A-Za-z_][\w.\[\]<>| ]*\s*$/gm, '$1')
      // Non-null assertion: x!. or x!;
      .replace(/(\w)!(?=[.;,)\]\s=]|$)/g, function(m, pre, off, str) {
      // Don't strip ! inside string literals
      var before = str.substring(0, off);
      var dq = (before.match(/"/g) || []).length;
      var sq = (before.match(/'/g) || []).length;
      if (dq % 2 === 1 || sq % 2 === 1) return m; // inside string
      return pre;
    })
      // declare keyword
      .replace(/^declare\s+/gm, '')
      // export default, export
      // (keep the declaration, just strip 'export')
      .replace(/^export\s+default\s+/gm, '')
      .replace(/^export\s+(?=(?:const|let|var|function|class|async|interface|type|enum))/gm, '')
      // | null, | undefined in types (any remaining)
      .replace(/\s*\|\s*(?:null|undefined)/g, '')
      // satisfies Type
      .replace(/\bsatisfies\s+[A-Za-z_][\w.\[\]<>| ]*/g, '')
    // abstract keyword
    .replace(/\babstract\s+/g, '')
    // Method signatures without body: run(): void; → run() {}
    .replace(/(\w+)\s*\(([^)]*)\)\s*:\s*[\w\[\]<>| ]+\s*;/g, '$1($2) {}')
      // Namespace blocks
      .replace(/^namespace\s+\w+\s*\{/gm, '{')
      // implements, extends with generics
      .replace(/\bimplements\s+[A-Za-z_][\w, <>.]*(?=\s*\{)/g, '')
      // Abstract
      .replace(/\babstract\s+/g, '')
      // Access modifiers in class bodies
      .replace(/^(\s*)(public|private|protected|readonly)\s+/gm, '$1').replace(/^(\s*)(public|private|protected|readonly)\s+/gm, '$1')
      // Parameter properties in constructors: constructor(private x: T)
      .replace(/(constructor\s*\([^)]*?)(?:public|private|protected|readonly)\s+(\w+)/g, '$1$2')
      ;
  }
  // If TS stripping already produced pure U (interface/enum → d ...), and there's
  // no residual JS to parse, pass it through instead of re-parsing as JavaScript.
  var res;
  if (lang === 'typescript' && /^d\s/m.test(srcCode) &&
      !/\b(function|class|const|let|var|return|=>)\b/.test(srcCode)) {
    res = { code: srcCode.trim(), messages: [] };
  } else {
    res = (lang==='python') ? convertPy(srcCode) : convertJS(srcCode);
  }
  if (lang === 'typescript' && res && res.code) {
    res.code = res.code.replace(/\b(\w+): (I|S|N|L)\b/g, function(mt, pn, ty){
      var uName2 = pn.length===1 ? (_STOCK[pn]||(pn+pn)) : pn;
      // match against both raw and renamed param name
      var key = Object.keys(_tsTypes).filter(function(k){return k===pn || (k.length===1 && (_STOCK[k]||(k+k))===pn)})[0];
      return key ? (pn + ': ' + _tsTypes[key]) : mt;
    });
  }var dt=(performance.now()-t0).toFixed(1);outE.setValue(res.code);
res.messages.forEach(m=>{var d=document.createElement('div');d.className='console-line '+(m.type||'');d.innerHTML=(m.line?'<span class="ln">L'+m.line+'</span>':'')+m.text;if(m.line)d.onclick=()=>srcE.setCursor(m.line-1);con.appendChild(d)});
document.getElementById('stats').textContent=code.split('\n').length+'\u2192'+res.code.split('\n').length+' lines \u00b7 '+dt+'ms';document.getElementById('status-text').textContent=res.messages.some(m=>m.type==='err')?'Errors':'Transpiled'}

window.addEventListener('DOMContentLoaded',()=>{
var _srcEl=document.getElementById('src');
  if(_srcEl && _srcEl.tagName==='TEXTAREA' && typeof CodeMirror!=='undefined' && CodeMirror.fromTextArea)
  srcE=CodeMirror.fromTextArea(_srcEl,{mode:'javascript',theme:'material-darker',lineNumbers:true,tabSize:2,indentWithTabs:false});
var _outEl=document.getElementById('out');
  if(_outEl && typeof CodeMirror!=='undefined' && CodeMirror.fromTextArea)
  outE=CodeMirror.fromTextArea(_outEl,{mode:'u-lang',theme:'material-darker',lineNumbers:true,readOnly:true,tabSize:4});
if(srcE&&srcE.on)srcE.on('change',()=>{clearTimeout(dbt);dbt=setTimeout(doTranspile,300)});
if(srcE){popEx();srcE.setValue(EX.javascript[0][1]);}});

/* TypeScript support lived inside doTranspile(), which needs the original
   page's DOM. Exposed here so any caller can translate TS: strip the
   annotations, then hand the result to the JavaScript path. Without this a TS
   sample reached acorn with its types intact and came back "Parse error". */
// (convertTS defined above)
if (typeof window !== 'undefined') window.convertTS = convertTS;
