const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { SecretGuard } = require('../secret-guard');

const flag = "      HAS_TOKEN: ${{ secrets.TOKEN != '' }}";

const workflow = (steps, env = flag) => [
  'name: x',
  'on: push',
  'jobs:',
  '  build:',
  '    runs-on: ubuntu-latest',
  '    env:',
  env,
  '    steps:',
  ...steps,
  '',
].join('\n');

const skip = [
  '      - name: Skip',
  "        if: env.HAS_TOKEN != 'true'",
  '        run: echo "TOKEN is not set"',
];

const deploy = (condition) => [
  '      - name: Deploy',
  ...condition,
  '        env:',
  '          TOKEN: ${{ secrets.TOKEN }}',
  '        run: deploy "$TOKEN"',
];

const guard = ["        if: env.HAS_TOKEN == 'true'"];

test('a secret value in a job env fails', () => {
  const problems = SecretGuard.check(workflow(['      - run: ls'], '      TOKEN: ${{ secrets.TOKEN }}'));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /job env/);
});

test('a secret value in a workflow env fails', () => {
  const problems = SecretGuard.check('name: x\nenv:\n  A: ${{ secrets.A }}\njobs:\n');
  assert.strictEqual(problems.length, 1);
});

test('a secret expression in a run body fails, even with a guard', () => {
  const inline = SecretGuard.check(workflow([
    '      - name: Deploy',
    ...guard,
    '        run: deploy ${{ secrets.TOKEN }}',
    ...skip,
  ]));
  assert.strictEqual(inline.length, 1);
  assert.match(inline[0], /run/);

  const block = SecretGuard.check(workflow([
    '      - run: |',
    '          echo start',
    '          deploy ${{ secrets.GITHUB_TOKEN }}',
  ]));
  assert.strictEqual(block.length, 1);
});

test('a secret expression in any form in a run body fails', () => {
  for (const expression of ['${{secrets.TOKEN}}', "${{ format('{0}', secrets.TOKEN) }}"]) {
    const problems = SecretGuard.check(workflow([
      '      - name: Deploy',
      ...guard,
      '        env:',
      '          TOKEN: ${{ secrets.TOKEN }}',
      `        run: deploy ${expression}`,
      ...skip,
    ]));
    assert.strictEqual(problems.length, 1, expression);
    assert.match(problems[0], /run/);
  }
});

test('a secret in a step with no guard fails', () => {
  const problems = SecretGuard.check(workflow([...deploy([]), ...skip]));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /TOKEN/);
});

test('a guard that another condition can bypass fails', () => {
  const problems = SecretGuard.check(workflow([
    ...deploy(["        if: env.HAS_TOKEN == 'true' || always()"]),
    ...skip,
  ]));
  assert.strictEqual(problems.length, 1);
});

test('a guard on a flag that the job does not set fails', () => {
  const problems = SecretGuard.check(workflow(['      - run: ls', ...skip], '      A: b'));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /HAS_TOKEN/);
});

test('a guarded step with a skip message passes', () => {
  const problems = SecretGuard.check(workflow([
    ...deploy(['        if: >-', "          github.event_name == 'push' &&", "          env.HAS_TOKEN == 'true'"]),
    ...skip,
  ]));
  assert.deepStrictEqual(problems, []);
});

test('a guarded step with no skip message fails', () => {
  const problems = SecretGuard.check(workflow(deploy(guard)));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /message/);
});

test('a guarded step that reads a secret by name but does not set it fails', () => {
  const problems = SecretGuard.check(workflow([
    '      - name: Sign',
    ...guard,
    '        run: sign --ks-pass env:TOKEN',
    ...skip,
  ]));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /does not set TOKEN/);
});

test('the automatic token and inherited secrets need no guard', () => {
  const steps = [
    '      - run: gh release list',
    '        env:',
    '          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}',
  ];
  const problems = SecretGuard.check(workflow(steps, '      A: b') + '  other:\n    secrets: inherit\n');
  assert.deepStrictEqual(problems, []);
});

test('every workflow in this repository passes', () => {
  const dir = path.join(__dirname, '..', '..', 'workflows');
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length >= 8, `expected the workflows, found ${files.length}`);
  const problems = files.flatMap((f) =>
    SecretGuard.check(fs.readFileSync(path.join(dir, f), 'utf8')).map((p) => `${f}: ${p}`),
  );
  assert.deepStrictEqual(problems, []);
});
