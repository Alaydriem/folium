'use strict';

// A job `env` holds only a `HAS_NAME` flag. A secret value goes into the `env` or
// `with` of a step that tests `env.HAS_NAME == 'true'`, never into a `run` text,
// and its job prints a message when the flag is not set. The workflows are read
// as text: job `env` at four spaces, steps at six, step keys at eight.
class SecretGuard {
  static check(text) {
    return new SecretGuard(text).problems();
  }

  constructor(text) {
    this.lines = text.split(/\r?\n/).filter((l) => !l.trim().startsWith('#'));
    this.found = [];
    this.jobs = [];
  }

  problems() {
    this.read();
    for (const job of this.jobs) this.checkJob(job);
    return this.found;
  }

  read() {
    let inJobs = false;
    let job = null;
    let section = '';
    let step = null;
    for (const line of this.lines) {
      const indent = line.length - line.trimStart().length;
      if (line.trim() !== '' && indent === 0) {
        inJobs = line.startsWith('jobs:');
        job = null;
        step = null;
      } else if (inJobs && /^  [\w-]+:\s*$/.test(line)) {
        job = { name: line.trim().slice(0, -1), flags: new Map(), steps: [] };
        this.jobs.push(job);
        section = '';
        step = null;
        continue;
      } else if (job && indent === 4 && line.trim() !== '') {
        section = line.trim().split(':')[0];
        step = null;
      }
      if (job && section === 'steps' && line.startsWith('      - ')) {
        step = [];
        job.steps.push(step);
      }
      if (step) {
        step.push(line);
      } else if (job && section === 'env' && indent === 6) {
        this.readFlag(job, line);
      } else if (SecretGuard.secrets(line).length > 0) {
        const place = indent === 2 ? 'workflow env' : 'a place that is not a step';
        this.found.push(`secret in ${place}: ${line.trim()}`);
      }
    }
  }

  readFlag(job, line) {
    if (!line.includes('secrets.')) return;
    const match = line.match(/^\s*HAS_(\w+):\s*\$\{\{\s*secrets\.(\w+) != ''\s*\}\}\s*$/);
    if (match && match[1] === match[2]) {
      job.flags.set(match[2], `HAS_${match[1]}`);
    } else {
      this.found.push(`${job.name}: a job env may hold only a HAS_ flag, not: ${line.trim()}`);
    }
  }

  checkJob(job) {
    const guarded = new Set();
    for (const step of job.steps) this.checkStep(job, step, guarded);
    for (const flag of guarded) {
      const reported = job.steps.some(
        (s) => SecretGuard.condition(s).includes(`env.${flag} != 'true'`) && s.join('\n').includes('echo '),
      );
      if (!reported) this.found.push(`${job.name}: no skip message for ${flag}`);
    }
  }

  checkStep(job, step, guarded) {
    const condition = SecretGuard.condition(step);
    const title = step[0].trim();

    for (const [, flag] of condition.matchAll(/env\.(HAS_\w+)/g)) {
      if (![...job.flags.values()].includes(flag)) {
        this.found.push(`${job.name}: no job env sets ${flag}: ${title}`);
      }
    }

    if (/\$\{\{(?:(?!\}\}).)*\bsecrets\b/s.test(SecretGuard.block(step, 'run'))) {
      this.found.push(`${job.name}: a secret expression in a run text: ${title}`);
      return;
    }

    const run = SecretGuard.block(step, 'run');
    for (const [secret, flag] of job.flags) {
      const reads = condition.includes(`env.${flag} == 'true'`) && new RegExp(`\\b${secret}\\b`).test(run);
      if (reads && !step.some((l) => l.trim().startsWith(`${secret}: \${{`))) {
        this.found.push(`${job.name}: a step reads but does not set ${secret}: ${title}`);
      }
    }

    for (const secret of new Set(SecretGuard.secrets(step.join('\n')))) {
      const flag = job.flags.get(secret);
      const holds = flag && condition.includes(`env.${flag} == 'true'`) && !condition.includes('||');
      if (holds) {
        guarded.add(flag);
      } else {
        this.found.push(`${job.name}: a step uses ${secret} with no guard: ${title}`);
      }
    }
  }

  // The text of one step key, with its continuation lines.
  static block(step, key) {
    const start = step.findIndex((l) => new RegExp(`^(      - |        )${key}:`).test(l));
    if (start < 0) return '';
    const lines = [step[start].slice(step[start].indexOf(`${key}:`) + key.length + 1)];
    for (let i = start + 1; i < step.length && (step[i].trim() === '' || /^ {10}/.test(step[i])); i += 1) {
      lines.push(step[i].trim());
    }
    return lines.join('\n').trim();
  }

  static condition(step) {
    return SecretGuard.block(step, 'if').replace(/^[>|]-?\n/, '').replace(/\n/g, ' ');
  }

  static secrets(text) {
    return [...text.matchAll(/\bsecrets\.(\w+)/g)].map((m) => m[1]).filter((n) => n !== 'GITHUB_TOKEN');
  }
}

module.exports = { SecretGuard };
