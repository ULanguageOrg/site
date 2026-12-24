delete require.cache[require.resolve('./php-lexer')]
delete require.cache[require.resolve('./php-parser')]
delete require.cache[require.resolve('./php-to-u')]
const { convertPHP } = require('./php-to-u')

console.log('=== New conversion tests ===\n')

// Interpolated string
let r = convertPHP('<?php $x = "Hello $name!";')
console.log('interp:', r.code.trim())
console.log(r.code.includes('{{name}}') ? '  PASS' : '  FAIL')

// compact
r = convertPHP('<?php $r = compact("name", "age");')
console.log('compact:', r.code.trim())
console.log(r.code.includes('"name": name') ? '  PASS' : '  FAIL')

// preg_match  
r = convertPHP('<?php preg_match("/[a-z]+/i", $str, $m);')
console.log('preg_match:', r.code.trim())
console.log(r.code.includes('regex') ? '  PASS' : '  FAIL')

// preg_replace
r = convertPHP('<?php $c = preg_replace("/[^a-z]/", "", $s);')
console.log('preg_replace:', r.code.trim())
console.log(r.code.includes('.replace') ? '  PASS' : '  FAIL')

// sprintf
r = convertPHP('<?php $m = sprintf("Hi %s age %d", $n, $a);')
console.log('sprintf:', r.code.trim())
console.log(r.code.includes('{{') ? '  PASS' : '  FAIL')

// Run audit
const fs = require('fs')
const qdir = '/tmp/qbix-classes/classes/Q'
const files = fs.readdirSync(qdir).filter(f => f.endsWith('.php'))
let good = 0
for (const f of files) {
  try {
    const src = fs.readFileSync(qdir + '/' + f, 'utf8')
    const r2 = convertPHP(src)
    const unknowns = (r2.code.match(/Unknown/g) || []).length
    if (unknowns <= 5) good++
  } catch (e) {}
}
console.log('\nQ files: ' + good + '/' + files.length + ' good')
