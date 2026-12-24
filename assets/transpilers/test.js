const { tokenize } = require('./php-lexer')
const { parse } = require('./php-parser')
const { convertPHP } = require('./php-to-u')

let passed = 0, failed = 0
function test (name, php, expected) {
  const result = convertPHP(php)
  const ok = expected.every(e => result.code.includes(e))
  if (ok) { passed++ }
  else {
    failed++
    console.log(`  FAIL ${name}`)
    console.log(`    Expected to contain: ${expected.join(', ')}`)
    console.log(`    Got: ${result.code.split('\n')[0]}`)
  }
}

console.log('=== PHP-to-U Transpiler Tests ===\n')

// Functions
test('function decl',
  'function greet($name) { return "Hello " . $name; }',
  ['f greet(', 'r =>', '+'])

test('typed function',
  'function add(int $a, int $b): int { return $a + $b; }',
  ['f add(aa: I, bb: I) -> I', 'r => aa + bb'])

// Classes
test('class decl',
  'class User extends Model { public $name; public function getName() { return $this->name; } }',
  ['d User : Model', 'name:', 'f getName', 'r => t.name'])

test('static method',
  'class Config { public static function get($key) { return self::$data[$key]; } }',
  ['d Config', 'f+G get(', 't.data'])

// Variables
test('assignment',
  '$count = 42; $name = "hello";',
  ['count = 42', 'name = "hello"'])

// Arrays
test('array literal',
  '$arr = [1, 2, 3];',
  ['arr = [1, 2, 3]'])

test('assoc array',
  '$config = ["host" => "localhost", "port" => 3306];',
  ['config = { "host": "localhost"', '"port": 3306'])

// Control flow
test('if/else',
  'if ($x > 0) { return true; } else { return false; }',
  ['xx > 0 ?', 'r => true', '! (', 'r => false'])

test('foreach',
  'foreach ($items as $item) { echo $item; }',
  ['items.on(item =>', 'log(item)'])

test('foreach key/value',
  'foreach ($data as $key => $value) { echo $key; }',
  ['data.on((key, value) =>', 'log(key)'])

// PHP built-in functions
test('strlen → .len',
  'return strlen($str);',
  ['r => str.len'])

test('array_map → .map',
  '$result = array_map($fn, $items);',
  ['result = items.map(fn)'])

test('json_encode',
  'echo json_encode($data);',
  ['json.encode(data)'])

test('strtolower',
  '$lower = strtolower($name);',
  ['lower = name.lower()'])

test('explode → .split',
  '$parts = explode(",", $str);',
  ['parts = str.split(",")'])

// isset / null coalescing
test('isset',
  'if (isset($user)) { return true; }',
  ['user != none'])

test('null coalesce',
  '$name = $data["name"] ?? "default";',
  ['name =', '?? "default"'])

// Try/catch → x.on()
test('try/catch',
  'try { $result = risky(); } catch (Exception $e) { $result = "fallback"; }',
  ['x.on(', 'Exception'])

// $this → t
test('$this',
  '$this->name = "test"; $this->save();',
  ['t.name = "test"', 't.save()'])

// String concat
test('string concat',
  'return "Hello " . $name . "!";',
  ['"Hello " + name + "!"'])

// Q class patterns
test('Q::event',
  'Q::event("MyApp/action", $params);',
  ['Q.event("MyApp/action", params)'])

test('Q_Config::get',
  '$port = Q_Config::get("Q", "webserver", "port");',
  ['Q.Config.get("Q", "webserver", "port")'])

console.log(`\n${passed}/${passed + failed} passed`)
process.exit(failed)
