// Run: node test.js  — same checks as the Math check tab
const r = require('./math.js').runTests();
for (const x of r) console.log(x.pass ? 'PASS' : 'FAIL', x.name, x.detail ? '- ' + x.detail : '');
process.exit(r.every(x => x.pass) ? 0 : 1);
