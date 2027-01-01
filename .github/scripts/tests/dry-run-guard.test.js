const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DryRunGuard } = require('../dry-run-guard');

const release = (job) => ['on: workflow_dispatch', 'jobs:', ...job, ''].join('\n');

const call = (inputs = []) => release([
  '  build:',
  '    uses: ./.github/workflows/build.yml',
  '    with:',
  '      build_mode: release',
  ...inputs,
]);

const upload = (condition) => [
  'on: workflow_call',
  'jobs:',
  '  build:',
  '    steps:',
  '      - name: Send',
  ...condition,
  '        uses: softprops/action-gh-release@v2',
  '',
].join('\n');

const check = (main, build) => DryRunGuard.check({ 'release.yml': main, 'build.yml': build });

test('an upload in a called workflow with no dry run guard fails', () => {
  const problems = check(call(), upload([]));
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /build\.yml.*Send/);
});

test('a guard on an input that the release does not pass fails', () => {
  const problems = check(call(), upload(['        if: inputs.dry_run != true']));
  assert.strictEqual(problems.length, 1);
});

test('a guard on an input that the release passes is accepted', () => {
  const main = call(['      dry_run: ${{ inputs.dry_run }}']);
  assert.deepStrictEqual(check(main, upload(['        if: inputs.dry_run != true'])), []);
});

test('a guard that another condition can bypass fails', () => {
  const main = call(['      dry_run: ${{ inputs.dry_run }}']);
  const problems = check(main, upload(['        if: inputs.dry_run != true || always()']));
  assert.strictEqual(problems.length, 1);
});

test('a job that needs the success of a guarded job is guarded', () => {
  const jobs = [
    '  approve:',
    '    if: always() && inputs.dry_run == false && (a || b)',
    '    steps:',
    '      - run: echo ok',
    '  deploy:',
    "    if: always() && needs.approve.result == 'success'",
    '    steps:',
    '      - run: git push origin gh-pages',
  ];
  assert.deepStrictEqual(DryRunGuard.check({ 'release.yml': release(jobs) }), []);
});

test('a Google Play upload needs a track that is empty in a dry run', () => {
  const play = (condition) => upload(condition).replace('softprops/action-gh-release@v2', 'r0adkll/upload-google-play@v1');
  const condition = ["        if: steps.play-track.outputs.value != ''"];
  const track = (value) => call([`      play_store_track: ${value}`]);
  const empty = "${{ !inputs.dry_run && 'internal' || '' }}";

  assert.strictEqual(check(call(), play([])).length, 1);
  assert.strictEqual(check(track("'internal'"), play(condition)).length, 1);
  assert.deepStrictEqual(check(track(empty), play(condition)), []);
});

test('an image push needs a caller that a dry run skips', () => {
  const push = upload([]).replace('softprops/action-gh-release@v2', 'docker/build-push-action@v6');
  const publish = (condition) => release([
    '  approve:',
    '    if: inputs.dry_run == false',
    '    steps:',
    '      - run: echo ok',
    '  publish:',
    ...condition,
    '    uses: ./.github/workflows/build.yml',
  ]);

  assert.strictEqual(check(publish([]), push).length, 1);
  assert.deepStrictEqual(check(publish(["    if: needs.approve.result == 'success'"]), push), []);
});

test('a release notice to Sentry in a dry run fails', () => {
  const jobs = (condition) => release([
    '  notify:',
    ...condition,
    '    steps:',
    '      - name: Notify',
    '        run: curl "$SENTRY_RELEASE_WEBHOOK_URL" -X POST',
  ]);
  const check = (condition) => DryRunGuard.check({ 'release.yml': jobs(condition) });
  assert.strictEqual(check([]).length, 1);
  assert.deepStrictEqual(check(['    if: inputs.dry_run == false']), []);
});

test('a release lock in a dry run fails', () => {
  const jobs = [
    '  prepare:',
    '    steps:',
    '      - name: Lock',
    '        uses: ./.github/actions/release-lock',
  ];
  const problems = DryRunGuard.check({ 'release.yml': release(jobs) });
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /Lock/);
});

test('the release and the workflows that it calls send nothing out in a dry run', () => {
  const dir = path.join(__dirname, '..', '..', 'workflows');
  const files = Object.fromEntries(
    fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]),
  );
  assert.deepStrictEqual(DryRunGuard.check(files), []);
});
