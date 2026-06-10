let passed = 0;
let failed = 0;
let total = 0;
const results = [];

function testCase(name, fn) {
  total += 1;
  const number = String(total).padStart(2, '0');

  try {
    fn();
    passed += 1;
    results.push({ number, status: 'PASS', name });
  } catch (error) {
    failed += 1;
    results.push({ number, status: 'FAIL', name });
    console.error(`${number}. FAIL  ${name}`);
    error.message = `Test ${number} - ${name}: ${error.message}`;
    throw error;
  }
}

function printSummary(suiteName) {
  if (results.length === 0) {
    console.log(`${suiteName}: no tests found`);
    return;
  }

  const nameWidth = Math.max('Test case'.length, ...results.map((result) => result.name.length));
  const border = `+----+--------+${'-'.repeat(nameWidth + 2)}+`;

  console.log('');
  console.log(`Suite: ${suiteName}`);
  console.log(border);
  console.log(`| #  | Status | ${'Test case'.padEnd(nameWidth)} |`);
  console.log(border);
  results.forEach((result) => {
    console.log(`| ${result.number} | ${result.status.padEnd(6)} | ${result.name.padEnd(nameWidth)} |`);
  });
  console.log(border);
  console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed}`);
}

module.exports = {
  testCase,
  printSummary
};
