import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {analyze, limitReport, markdown} from '../src/engine.js';

function cli(args, input, env = {}) {
  return spawnSync(process.execPath, [resolve('bin/devrescue.js'), ...args], {
    input, encoding: 'utf8', timeout: 5000,
    env: {...process.env, GITHUB_STEP_SUMMARY: '', DEVRESCUE_ACTION_PATH: '', ...env},
  });
}
const log = 'EADDRINUSE\nEADDRINUSE\nENOSPC\nOOMKilled\n';

test('--top keeps highest-occurrence groups and counts the hidden ones', () => {
  const limited = limitReport(analyze(log), 2);
  assert.deepEqual(limited.findings.map(f => f.id), ['port', 'disk']);
  assert.equal(limited.hiddenFindings, 1);
  assert.match(markdown(limited), /1 more grouped finding\(s\) hidden by --top/);
  assert.throws(() => limitReport(analyze(log), 0), /positive integer/);
});

test('CLI --top <N> and --top=<N> limit output; invalid values exit 2', () => {
  const run = cli(['analyze', '-', '--top', '1'], log);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Port is already occupied/);
  assert.doesNotMatch(run.stdout, /Disk space/);
  assert.match(run.stdout, /2 more grouped finding/);
  const json = cli(['analyze', '-', '--top=2', '--json'], log);
  assert.equal(JSON.parse(json.stdout).hiddenFindings, 1);
  for (const bad of [['--top', '0'], ['--top', '-1'], ['--top', 'two'], ['--top'], ['--top', '1', '--top', '2']]) {
    assert.equal(cli(['analyze', '-', ...bad], log).status, 2, bad.join(' '));
  }
});

test('--no-color and NO_COLOR keep output free of ANSI escapes from the input log', () => {
  const colored = '\x1b[31mEADDRINUSE\x1b[0m\n\x1b]8;;https://example.com\x07link\x1b]8;;\x07 ENOSPC\n';
  for (const [args, env] of [
    [['analyze', '-', '--no-color'], {}],
    [['analyze', '-'], {NO_COLOR: '1'}],
    [['analyze', '-'], {}],
  ]) {
    const run = cli(args, colored, env);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!run.stdout.includes('\x1b'), JSON.stringify(args));
    assert.match(run.stdout, /Port is already occupied/);
  }
  assert.equal(cli(['analyze', '-', '--no-color', '--no-color'], log).status, 2);
  const compared = cli(['compare', '-', '-', '--no-color'], colored);
  assert.equal(compared.status, 2); // two stdin inputs stay invalid, flag or not
  assert.match(cli(['--help'], '').stdout, /--no-color/);
});

test('piped stdin works with no file, -, --stdin, and bare devrescue', () => {
  for (const args of [
    ['analyze'], ['analyze', '-'], ['analyze', '--stdin'], ['analyze', '-', '--stdin'],
    [], ['-'], ['--stdin'],
  ]) {
    const run = cli(args, log);
    assert.equal(run.status, 0, `${args.join(' ') || '(bare)'}: ${run.stderr}`);
    assert.match(run.stdout, /Port is already occupied/, args.join(' '));
  }
  const json = cli(['analyze', '--stdin', '--json'], log);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).findings[0].id, 'port');
});

test('--stdin rejects a log file and duplicate flags; help documents piping', () => {
  assert.equal(cli(['analyze', 'examples/build.log', '--stdin'], log).status, 2);
  assert.equal(cli(['analyze', '--stdin', '--stdin'], log).status, 2);
  const help = cli(['--help'], '');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /analyze \[log\|-\] \[--stdin\]/);
  assert.match(help.stdout, /npm test 2>&1 \| devrescue/);
});
