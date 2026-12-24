/* test_napi.js — Test the U ↔ N-API bridge with real Node.js */

const bridge = require('./u_napi_bridge.node');

let passed = 0, total = 0;

function test(name, fn) {
    total++;
    try {
        fn();
        passed++;
        console.log(`  ${name} ... ✅`);
    } catch (e) {
        console.log(`  ${name} ... ❌ ${e.message}`);
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assertion failed');
}

function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (a === null || b === null) return a === b;
    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return false;
        return a.every((v, i) => deepEqual(v, b[i]));
    }
    if (typeof a === 'object') {
        const ka = Object.keys(a), kb = Object.keys(b);
        if (ka.length !== kb.length) return false;
        return ka.every(k => deepEqual(a[k], b[k]));
    }
    return false;
}

console.log('═══ N-API Bridge Tests (napi_value ↔ UTree) ═══\n');

// ── 1. Type detection ──────────────────────────────────────────

console.log('── Value type detection ──');

test('null → none', () => {
    assert(bridge.treeType(null) === 'none');
});

test('undefined → none', () => {
    assert(bridge.treeType(undefined) === 'none');
});

test('true → bool', () => {
    assert(bridge.treeType(true) === 'bool');
});

test('false → bool', () => {
    assert(bridge.treeType(false) === 'bool');
});

test('42 → int', () => {
    assert(bridge.treeType(42) === 'int');
});

test('3.14 → num', () => {
    assert(bridge.treeType(3.14) === 'num');
});

test('"hello" → str', () => {
    assert(bridge.treeType('hello') === 'str');
});

test('[1,2,3] → list', () => {
    assert(bridge.treeType([1, 2, 3]) === 'list');
});

test('{a:1} → node', () => {
    assert(bridge.treeType({a: 1}) === 'node');
});

test('Buffer → bytes', () => {
    assert(bridge.treeType(Buffer.from([0xDE, 0xAD, 0xBE, 0xEF])) === 'bytes');
});

// ── 2. Roundtrip tests ─────────────────────────────────────────

console.log('\n── Value roundtrip (JS → UTree → JS) ──');

test('null roundtrip', () => {
    assert(bridge.roundtrip(null) === null);
});

test('true roundtrip', () => {
    assert(bridge.roundtrip(true) === true);
});

test('false roundtrip', () => {
    assert(bridge.roundtrip(false) === false);
});

test('integer 42 roundtrip', () => {
    assert(bridge.roundtrip(42) === 42);
});

test('large int (2^40) roundtrip', () => {
    assert(bridge.roundtrip(1099511627776) === 1099511627776);
});

test('negative int roundtrip', () => {
    assert(bridge.roundtrip(-999) === -999);
});

test('float 3.14159 roundtrip', () => {
    assert(Math.abs(bridge.roundtrip(3.14159) - 3.14159) < 1e-10);
});

test('string "hello world" roundtrip', () => {
    assert(bridge.roundtrip('hello world') === 'hello world');
});

test('empty string roundtrip', () => {
    assert(bridge.roundtrip('') === '');
});

test('unicode string roundtrip', () => {
    assert(bridge.roundtrip('héllo 世界 🌍') === 'héllo 世界 🌍');
});

test('array [1, "two", 3.0, true, null] roundtrip', () => {
    const input = [1, 'two', 3.0, true, null];
    const output = bridge.roundtrip(input);
    assert(deepEqual(output, [1, 'two', 3, true, null]));
});

test('nested array [[1,2],[3,4]] roundtrip', () => {
    const output = bridge.roundtrip([[1, 2], [3, 4]]);
    assert(deepEqual(output, [[1, 2], [3, 4]]));
});

test('object {host:"localhost", port:8080} roundtrip', () => {
    const input = {host: 'localhost', port: 8080, debug: true};
    const output = bridge.roundtrip(input);
    assert(output.host === 'localhost');
    assert(output.port === 8080);
    assert(output.debug === true);
});

test('nested object roundtrip', () => {
    const input = {
        users: [
            {name: 'Greg', age: 35, roles: ['admin', 'dev']},
            {name: 'Alice', age: 28, roles: ['user']}
        ],
        config: {maxRetries: 3, timeout: 30}
    };
    const output = bridge.roundtrip(input);
    assert(output.users[0].name === 'Greg');
    assert(output.users[0].age === 35);
    assert(deepEqual(output.users[0].roles, ['admin', 'dev']));
    assert(output.users[1].name === 'Alice');
    assert(output.config.maxRetries === 3);
});

test('Buffer roundtrip', () => {
    const input = Buffer.from([0xDE, 0xAD, 0xBE, 0xEF]);
    const output = bridge.roundtrip(input);
    assert(Buffer.isBuffer(output));
    assert(output[0] === 0xDE && output[1] === 0xAD && output[2] === 0xBE && output[3] === 0xEF);
});

// ── 3. U function calls from JS ────────────────────────────────

console.log('\n── Calling U functions from JS ──');

test('uCall("Math.add", 2.5, 3.7) → 6.2', () => {
    const result = bridge.uCall('Math.add', 2.5, 3.7);
    assert(Math.abs(result - 6.2) < 1e-10);
});

test('uCall("Math.multiply", 6, 7) → 42', () => {
    const result = bridge.uCall('Math.multiply', 6, 7);
    assert(result === 42);
});

test('uCall("String.upper", "hello") → "HELLO"', () => {
    assert(bridge.uCall('String.upper', 'hello') === 'HELLO');
});

test('uCall("Array.sum", [1,2,3,4,5]) → 15', () => {
    assert(bridge.uCall('Array.sum', [1, 2, 3, 4, 5]) === 15);
});

test('uCall unknown function → null', () => {
    assert(bridge.uCall('Unknown.func', 1) === null);
});

// ── 4. Fiber simulation ────────────────────────────────────────

console.log('\n── Fiber scheduler simulation ──');

test('fiber suspend/resume across promise boundary', () => {
    const result = bridge.fiberSim();
    assert(result.f1 === 'f1 done', `f1: ${result.f1}`);
    assert(result.f2 === 'f2 resumed after promise', `f2: ${result.f2}`);
    assert(result.f3 === 42, `f3: ${result.f3}`);
    assert(result.completed === 3, `completed: ${result.completed}`);
});

// ── 5. Promise bridge (the hardest part) ────────────────────────

console.log('\n── Promise bridge (U async → JS Promise) ──');

async function runAsyncTests() {
    test('asyncCompute returns a Promise', () => {
        const p = bridge.asyncCompute(10, 'hello');
        assert(p instanceof Promise);
    });

    await (async () => {
        total++;
        try {
            const result = await bridge.asyncCompute(5, 'computed!');
            assert(result === 'computed!');
            passed++;
            console.log('  asyncCompute resolves with correct value ... ✅');
        } catch (e) {
            console.log(`  asyncCompute resolves with correct value ... ❌ ${e.message}`);
        }
    })();

    await (async () => {
        total++;
        try {
            const result = await bridge.asyncCompute(10, {answer: 42, nested: [1, 2, 3]});
            assert(result.answer === 42);
            assert(deepEqual(result.nested, [1, 2, 3]));
            passed++;
            console.log('  asyncCompute resolves with complex object ... ✅');
        } catch (e) {
            console.log(`  asyncCompute resolves with complex object ... ❌ ${e.message}`);
        }
    })();

    await (async () => {
        total++;
        try {
            const t0 = Date.now();
            const results = await Promise.all([
                bridge.asyncCompute(5, 'a'),
                bridge.asyncCompute(5, 'b'),
                bridge.asyncCompute(5, 'c'),
            ]);
            const elapsed = Date.now() - t0;
            assert(results[0] === 'a' && results[1] === 'b' && results[2] === 'c');
            assert(elapsed < 500, `parallel took ${elapsed}ms, should be <300ms`);
            passed++;
            console.log(`  Promise.all (3 parallel, ${elapsed}ms) ... ✅`);
        } catch (e) {
            console.log(`  Promise.all parallel ... ❌ ${e.message}`);
        }
    })();

    await (async () => {
        total++;
        try {
            const t0 = Date.now();
            const result = await Promise.race([
                bridge.asyncCompute(1, 'fast'),
                bridge.asyncCompute(5, 'slow'),
            ]);
            const elapsed = Date.now() - t0;
            assert(result === 'fast');
            assert(elapsed < 200, `race took ${elapsed}ms`);
            passed++;
            console.log(`  Promise.race (fast wins, ${elapsed}ms) ... ✅`);
        } catch (e) {
            console.log(`  Promise.race ... ❌ ${e.message}`);
        }
    })();

    console.log(`\n${passed}/${total} tests passed`);
    process.exit(passed === total ? 0 : 1);
}

runAsyncTests();
