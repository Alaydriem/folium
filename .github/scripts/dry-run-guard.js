'use strict';

// `release.yml` with `dry_run: true` must send nothing out: no push, upload to a
// service, tag, publish, build number or release lock. This reads `release.yml` and the
// workflows that it calls, and needs a guard on each step that can do one.
// Run artifacts stay inside the run and are not counted.
class DryRunGuard {
  static EFFECTS = [
    /uses: \.\/\.github\/actions\/get-build-number/,
    /uses: \.\/\.github\/actions\/release-lock/,
    /uses: softprops\/action-gh-release/,
    /uses: peaceiris\/actions-gh-pages/,
    /uses: apple-actions\/upload-testflight-build/,
    /uses: r0adkll\/upload-google-play/,
    /uses: codecov\/codecov-action/,
    /sentry\/cli@\S+ (sourcemaps|debug-files) upload/,
    /uses: docker\/build-push-action/,
    /curl .*SENTRY_RELEASE_WEBHOOK_URL/,
    /\bgit (push|tag)\b|\bgh release\b|notarytool submit/,
  ];

  // Each condition that is false in a dry run, with the `with` lines that the
  // caller must pass for it. `release.yml` needs no caller.
  static GUARDS = {
    'inputs.dry_run != true': ['dry_run: ${{ inputs.dry_run }}'],
    'inputs.dry_run == false': ['dry_run: ${{ inputs.dry_run }}'],
    'inputs.testflight_upload == true': ['testflight_upload: ${{ !inputs.dry_run }}'],
    "steps.play-track.outputs.value != ''": [
      "play_store_track: ${{ !inputs.dry_run && 'internal' || '' }}",
    ],
    "inputs.version == ''": ['version: ${{ needs.prepare-release.outputs.new_version }}'],
  };

  static check(files) {
    const main = DryRunGuard.jobs(files['release.yml']);
    const problems = DryRunGuard.checkJobs('release.yml', main, null);
    const skipped = DryRunGuard.guardedJobs(main, null);
    for (const job of main) {
      if (skipped.has(job.name)) continue;
      const called = job.body.match(/^    uses: \.\/\.github\/workflows\/(\S+)/m);
      if (called) {
        problems.push(...DryRunGuard.checkJobs(called[1], DryRunGuard.jobs(files[called[1]]), job));
      }
    }
    return problems;
  }

  static jobs(text) {
    const body = text.split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n');
    const parts = body.slice(body.search(/^jobs:/m)).split(/^  (?=[\w-]+:\s*$)/m).slice(1);
    return parts.map((part) => ({
      name: part.slice(0, part.indexOf(':')),
      body: part,
      condition: DryRunGuard.condition(part.split('\n'), '    '),
      steps: part.split(/^(?=      - )/m).slice(1).map((s) => s.split('\n')),
    }));
  }

  // The `if` text at the given indent, on one line.
  static condition(lines, indent) {
    const start = lines.findIndex((l) => l.startsWith(`${indent}if:`) || l.startsWith(`      - if:`));
    if (start < 0) return '';
    const parts = [lines[start].slice(lines[start].indexOf('if:') + 3)];
    for (let i = start + 1; i < lines.length && lines[i].startsWith(`${indent}  `); i += 1) {
      parts.push(lines[i]);
    }
    return parts.join(' ').trim().replace(/^[>|]-?/, '').trim();
  }

  // The terms that must all be true. A condition with `||` outside parentheses has none.
  static terms(condition) {
    const terms = [''];
    let depth = 0;
    for (let i = 0; i < condition.length; i += 1) {
      const pair = condition.slice(i, i + 2);
      depth += condition[i] === '(' ? 1 : condition[i] === ')' ? -1 : 0;
      if (depth === 0 && pair === '||') return [];
      if (depth === 0 && pair === '&&') {
        terms.push('');
        i += 1;
      } else {
        terms[terms.length - 1] += condition[i];
      }
    }
    return terms.map((t) => t.trim());
  }

  static guarded(condition, caller) {
    return DryRunGuard.terms(condition).some((term) => {
      const passed = DryRunGuard.GUARDS[term];
      return passed !== undefined && (caller === null || passed.every((line) => caller.body.includes(line)));
    });
  }

  // The jobs that a dry run skips, in the order of the file.
  static guardedJobs(jobs, caller) {
    const names = new Set();
    for (const job of jobs) {
      const after = DryRunGuard.terms(job.condition).some((term) => {
        const need = term.match(/^needs\.([\w-]+)\.result == 'success'$/);
        return need !== null && names.has(need[1]);
      });
      if (after || DryRunGuard.guarded(job.condition, caller)) names.add(job.name);
    }
    return names;
  }

  static checkJobs(file, jobs, caller) {
    const skipped = DryRunGuard.guardedJobs(jobs, caller);
    const problems = [];
    for (const job of jobs) {
      if (skipped.has(job.name)) continue;
      for (const step of job.steps) {
        const text = step.join('\n');
        const semantic = text.includes('semantic-release-action') && !text.includes('dry_run: ${{ inputs.dry_run }}');
        const effect = DryRunGuard.EFFECTS.some((e) => e.test(text));
        if (semantic || (effect && !DryRunGuard.guarded(DryRunGuard.condition(step, '        '), caller))) {
          problems.push(`${file}: ${job.name}: runs in a dry run: ${step[0].trim()}`);
        }
      }
    }
    return problems;
  }
}

module.exports = { DryRunGuard };
