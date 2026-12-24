// Test which patterns fail and why
const { tokenize } = require('./php-lexer')
const { parse } = require('./php-parser')
const { convertPHP } = require('./php-to-u')
const fs = require('fs')

// Count how many Q files transpile without errors
const qdir = '/tmp/qbix-classes/classes/Q'
const files = fs.readdirSync(qdir).filter(f => f.endsWith('.php'))
let good = 0, bad = 0, total = 0
const issues = {}

for (const f of files) {
  total++
  try {
    const src = fs.readFileSync(`${qdir}/${f}`, 'utf8')
    const r = convertPHP(src)
    const todoCount = (r.code.match(/TODO/g) || []).length
    const unknownCount = (r.code.match(/Unknown/g) || []).length
    if (todoCount + unknownCount > 5) {
      bad++
      issues[f] = `${todoCount} TODOs, ${unknownCount} Unknowns`
    } else {
      good++
    }
  } catch (e) {
    bad++
    issues[f] = `CRASH: ${e.message.slice(0, 60)}`
  }
}

console.log(`Q files: ${good}/${total} good (${bad} with issues)`)
console.log('\nProblematic files:')
for (const [f, msg] of Object.entries(issues).slice(0, 10)) {
  console.log(`  ${f}: ${msg}`)
}
