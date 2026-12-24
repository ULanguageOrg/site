// js-batch.js — batch convert Node.js files to U
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')

// Set up globals for translate.js
global.window = { addEventListener: function(){} }
global.CodeMirror = function(){}
CodeMirror.defineMode = function(){}
CodeMirror.defineMIME = function(){}
CodeMirror.fromTextArea = function(){return{on:function(){},setValue:function(){},getValue:function(){return''},refresh:function(){},setOption:function(){}}}
global.document = {getElementById:function(){return{innerHTML:'',textContent:'',addEventListener:function(){}}}, querySelectorAll:function(){return[]},querySelector:function(){return null},addEventListener:function(){}}
global.performance = {now:function(){return 0}}
global.acorn = acorn

// Load the JS transpiler
eval(fs.readFileSync(path.join(__dirname, '..', 'translate.js'), 'utf8'))

const srcDir = '/tmp/qbix-classes/classes'
const outDir = '/home/claude/Q-classes'

function findFiles(dir, ext) {
  const results = []
  for (const item of fs.readdirSync(dir)) {
    const full = path.join(dir, item)
    try {
      const stat = fs.statSync(full)
      if (stat.isDirectory()) results.push(...findFiles(full, ext))
      else if (item.endsWith(ext)) results.push(full)
    } catch(e) {}
  }
  return results
}

const jsFiles = findFiles(srcDir, '.js')
let good = 0, total = 0, totalLines = 0

for (const file of jsFiles) {
  total++
  const rel = path.relative(srcDir, file)
  const src = fs.readFileSync(file, 'utf8')
  
  let code
  try {
    const result = convertJS(src)
    code = result.code || ''
  } catch (e) {
    code = '// Parse error: ' + e.message
  }
  
  // Build output name: Q/Config.js → Q.Config.js.u (to not conflict with PHP .u)
  const uName = rel.replace(/\//g, '.').replace('.js', '.js.u')
  const header = '// ' + uName + ' — transpiled from Node.js (Qbix Platform)\n\n'
  fs.writeFileSync(path.join(outDir, uName), header + code + '\n')
  
  const lineCount = code.split('\n').length
  totalLines += lineCount
  const parseErr = code.includes('Parse error')
  const unknowns = (code.match(/not translatable/gi) || []).length
  const quality = parseErr ? '✗' : (unknowns <= 3 ? '✓' : '~')
  if (!parseErr && unknowns <= 5) good++
  
  console.log(quality + ' ' + uName.padEnd(40) + lineCount.toString().padStart(5) + ' lines' +
    (unknowns > 0 ? '  ' + unknowns + ' untrans' : '') +
    (parseErr ? '  ERR' : ''))
}

console.log()
console.log(good + '/' + total + ' files clean')
console.log(totalLines + ' total lines of U from JS')
