const fs = require('fs'), path = require('path'), acorn = require('acorn')

// Setup for translate.js
global.window = {addEventListener:function(){}}
global.CodeMirror = function(){}; CodeMirror.defineMode=function(){}; CodeMirror.defineMIME=function(){}
CodeMirror.fromTextArea=function(){return{on:function(){},setValue:function(){},getValue:function(){return''},refresh:function(){},setOption:function(){}}}
global.document = {getElementById:function(){return{innerHTML:'',textContent:'',addEventListener:function(){}}},querySelectorAll:function(){return[]},querySelector:function(){return null},addEventListener:function(){}}
global.performance = {now:function(){return 0}}
global.acorn = acorn
eval(fs.readFileSync(path.join(__dirname, '..', 'translate.js'), 'utf8'))

// PHP transpiler
delete require.cache[require.resolve('./php-lexer')]
delete require.cache[require.resolve('./php-parser')]
delete require.cache[require.resolve('./php-to-u')]
const { convertPHP } = require('./php-to-u')

function findFiles(dir, ext) {
  const r = []
  try {
    for (const item of fs.readdirSync(dir)) {
      const full = path.join(dir, item)
      try {
        const s = fs.statSync(full)
        if (s.isDirectory()) r.push(...findFiles(full, ext))
        else if (item.endsWith(ext)) r.push(full)
      } catch(e) {}
    }
  } catch(e) {}
  return r
}

const plugins = process.argv.slice(2)
if (!plugins.length) { console.log('Usage: node plugin-batch.js <plugin-dir> [<plugin-dir>...]'); process.exit(1) }

let grandTotal = 0, grandGood = 0, grandLines = 0

for (const pluginDir of plugins) {
  const pluginName = path.basename(pluginDir)
  const outDir = '/home/claude/Q-classes/' + pluginName
  fs.mkdirSync(outDir, { recursive: true })
  
  console.log('\n=== ' + pluginName + ' ===')
  
  // PHP files
  const phpFiles = findFiles(pluginDir, '.php')
  let phpGood = 0, phpTotal = 0, phpLines = 0
  for (const file of phpFiles) {
    phpTotal++
    const rel = path.relative(pluginDir, file)
    const src = fs.readFileSync(file, 'utf8')
    let code
    try { code = convertPHP(src).code } catch(e) { code = '// Parse error: ' + e.message }
    const uName = rel.replace(/\//g, '.').replace('.php', '.u')
    fs.writeFileSync(path.join(outDir, uName), '// ' + uName + ' — from PHP (' + pluginName + ')\n\n' + code + '\n')
    const unknowns = (code.match(/Unknown/g) || []).length
    phpLines += code.split('\n').length
    if (unknowns <= 5 && !code.includes('Parse error')) phpGood++
  }
  console.log('  PHP: ' + phpGood + '/' + phpTotal + ' clean, ' + phpLines + ' lines')
  
  // JS files
  const jsFiles = findFiles(pluginDir, '.js')
  let jsGood = 0, jsTotal = 0, jsLines = 0
  for (const file of jsFiles) {
    jsTotal++
    const rel = path.relative(pluginDir, file)
    const src = fs.readFileSync(file, 'utf8')
    let code
    try { code = convertJS(src).code || '' } catch(e) { code = '// Parse error: ' + e.message }
    const uName = rel.replace(/\//g, '.').replace('.js', '.js.u')
    fs.writeFileSync(path.join(outDir, uName), '// ' + uName + ' — from JS (' + pluginName + ')\n\n' + code + '\n')
    const unknowns = (code.match(/not translatable/gi) || []).length
    jsLines += code.split('\n').length
    if (unknowns <= 5 && !code.includes('Parse error')) jsGood++
  }
  console.log('  JS:  ' + jsGood + '/' + jsTotal + ' clean, ' + jsLines + ' lines')
  console.log('  Total: ' + (phpGood+jsGood) + '/' + (phpTotal+jsTotal) + ' clean')
  
  grandTotal += phpTotal + jsTotal
  grandGood += phpGood + jsGood
  grandLines += phpLines + jsLines
}

console.log('\n=== Grand Total ===')
console.log(grandGood + '/' + grandTotal + ' files clean')
console.log(grandLines + ' lines of U generated')
