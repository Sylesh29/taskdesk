import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { devScript, devUnit, devUrl, parseLaunch, safeRel, shq } from './devservers.ts';

test('parseLaunch reads the configurations', () => {
  const r = parseLaunch(JSON.stringify({
    version: '0.0.1',
    configurations: [
      { name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5774, env: { NODE_ENV: 'development' } },
      { name: 'api', runtimeExecutable: 'python3', runtimeArgs: ['-m', 'http.server', '5775'], port: 5775, cwd: 'api', autoPort: true, url: 'https://host.example.com:5775' },
    ],
  }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.configs.length, 2);
  assert.deepEqual(r.configs[0], { name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5774, env: { NODE_ENV: 'development' }, autoPort: false });
  assert.equal(r.configs[1].cwd, 'api');
  assert.equal(r.configs[1].autoPort, true);
});

test('parseLaunch skips bad entries with a reason', () => {
  const r = parseLaunch(JSON.stringify({
    configurations: [
      { name: 'a' },
      { name: 'b', runtimeExecutable: 'x', port: 80 },
      { name: 'c', runtimeExecutable: 'x', cwd: '../up' },
      { name: 'd', runtimeExecutable: 'x', env: { 'BAD-KEY': '1' } },
      { name: 'e', runtimeExecutable: 'x', runtimeArgs: [1] },
      { name: 'ok', runtimeExecutable: 'x' },
      { name: 'ok', runtimeExecutable: 'y' },
    ],
  }));
  assert.deepEqual(r.configs.map((c) => c.name), ['ok']);
  assert.equal(r.errors.length, 6);
  assert.match(parseLaunch('{').errors[0], /not valid JSON/);
  assert.match(parseLaunch('{}').errors[0], /no "configurations"/);
});

test('safeRel keeps a folder inside the project', () => {
  assert.ok(safeRel('web/app'));
  assert.ok(safeRel('.'));
  for (const p of ['/etc', '~/x', '../x', 'a/../../b']) assert.equal(safeRel(p), false, p);
});

test('devScript quotes every word and sets PORT', () => {
  const [c] = parseLaunch(JSON.stringify({ configurations: [{ name: 'w', runtimeExecutable: 'npm', runtimeArgs: ['run', "it's; rm -rf /"], port: 5774, cwd: 'web dir', env: { A: '$(whoami)' } }] })).configs;
  const s = devScript(c, 5774, { expose: 'sudo expose-port <port>' });
  assert.match(s, /^cd -- 'web dir' \|\| exit 1$/m);
  assert.match(s, /^export A='\$\(whoami\)'$/m);
  assert.match(s, /^export PORT=5774$/m);
  assert.match(s, /\( sudo expose-port 5774 \) >\/dev\/null 2>&1 <\/dev\/null \|\| true/);
  assert.match(s, /^exec 'npm' 'run' 'it'\\''s; rm -rf \/'$/m);
  // bash reads it back as the same words
  const out = execFileSync('/bin/bash', ['-c', `${shq('printf')} '%s\\n' ${["it's; rm -rf /", '$(x)'].map(shq).join(' ')}`]).toString();
  assert.equal(out, "it's; rm -rf /\n$(x)\n");
});

test('devScript moves the port in the arguments with autoPort', () => {
  const [c] = parseLaunch(JSON.stringify({ configurations: [{ name: 'w', runtimeExecutable: 'python3', runtimeArgs: ['-m', 'http.server', '5700'], port: 5700, autoPort: true }] })).configs;
  assert.match(devScript(c, 5701), /exec 'python3' '-m' 'http.server' '5701'$/);
  assert.doesNotMatch(devScript(c, 5701), /expose/);
});

test('devUnit is a valid, stable unit name per task and server', () => {
  const u = devUnit('task-1', 'web');
  assert.match(u, /^td-dev-[a-f0-9]{16}$/);
  assert.equal(u, devUnit('task-1', 'web'));
  assert.notEqual(u, devUnit('task-1', 'api'));
  assert.notEqual(u, devUnit('task-2', 'web'));
});

test('devUrl: the config url, else the tailnet name, else localhost', () => {
  const [c] = parseLaunch(JSON.stringify({ configurations: [{ name: 'w', runtimeExecutable: 'x', port: 5774 }] })).configs;
  assert.equal(devUrl(c, 5774, 'host.tailXXXX.ts.net'), 'https://host.tailXXXX.ts.net:5774');
  assert.equal(devUrl(c, 5774, null), 'http://localhost:5774');
  assert.equal(devUrl({ ...c, url: 'http://app.example.com:5774/x' }, 5775, null), 'http://app.example.com:5775/x');
  assert.equal(devUrl({ ...c, port: undefined }, undefined, null), null);
});
