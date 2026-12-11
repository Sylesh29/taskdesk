import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProviderAccountSharing } from './providersharing.ts';

const admin = { id: 'alice', admin: true };
const bob = { id: 'bob', admin: false };
const carol = { id: 'carol', admin: false };
const people = [admin, bob, carol];
const fixture = (t: { after(f: () => void): void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-sharing-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'accounts.json');
};

test('private by default, named recipient, revocation, company owner, and explicit everyone grant', (t) => {
  const file = fixture(t);
  const registry = new ProviderAccountSharing(file);
  registry.observe('codex', admin.id, 'alice@example.com');
  registry.observe('codex', bob.id, 'bob@example.com');
  const account = registry.list('codex', admin, people).find((a) => a.source === admin.id)!;
  assert.deepEqual(registry.list('codex', bob, people).map((a) => a.source), ['bob']);
  assert.deepEqual(registry.list('codex', { ...carol, admin: true }, people), []);
  assert.throws(() => registry.change('codex', account.id, bob, people, { sharedWith: ['*'] }), /admin/);
  registry.change('codex', account.id, admin, people, { owner: 'company', sharedWith: [bob.id] });
  assert.equal(new ProviderAccountSharing(file).list('codex', bob, people)[0].email, 'alice@example.com');
  assert.deepEqual(registry.list('codex', carol, people), []);
  registry.change('codex', account.id, admin, people, { sharedWith: ['*'] });
  assert.equal(registry.list('codex', carol, people)[0].owner, 'company');
  registry.change('codex', account.id, admin, people, { sharedWith: [] });
  assert.deepEqual(registry.list('codex', carol, people), []);
});

test('grants stay bound to the exact provider and identity across changes and retries', (t) => {
  const registry = new ProviderAccountSharing(fixture(t));
  registry.observe('antigravity-2', admin.id, 'first@example.com');
  const current = () => registry.list('antigravity-2', admin, people)[0];
  const id = current().id;
  registry.change('antigravity-2', id, admin, people, { sharedWith: ['bob'] });
  registry.observe('antigravity-2', admin.id, 'first@example.com');
  assert.equal(current().id, id);
  assert.throws(() => registry.change('antigravity', id, admin, people, { sharedWith: ['*'] }));
  assert.throws(() => registry.change('antigravity-2', id, admin, people, { owner: 'company', sharedWith: ['unknown'] }));
  assert.equal(current().owner, admin.id);
  registry.observe('antigravity-2', admin.id, 'second@example.com');
  assert.notEqual(current().id, id);
  assert.deepEqual(registry.list('antigravity-2', bob, people), []);
  assert.throws(() => registry.change('antigravity-2', id, admin, people, { sharedWith: ['*'] }));
  registry.forget('antigravity-2');
  assert.deepEqual(registry.list('antigravity-2', admin, people), []);
});

test('a member selects a granted company account with their preferred order and available fallbacks', async (t) => {
  const registry = new ProviderAccountSharing(fixture(t));
  registry.observe('codex', admin.id, 'company@example.com');
  registry.observe('codex', bob.id, 'bob@example.com');
  const [company, own] = registry.list('codex', admin, people);
  registry.change('codex', company.id, admin, people, { owner: 'company', sharedWith: ['bob'] });
  const choose = (order: string[], pin: string | null, skip?: string) =>
    registry.select('codex', bob, () => people, order, pin, async (a) => a.id !== skip);
  assert.equal((await choose([], null))?.id, own.id);
  assert.equal((await choose([company.id], null))?.id, company.id);
  assert.equal((await choose([company.id], own.id))?.id, own.id);
  assert.equal((await choose([company.id], null, company.id))?.id, own.id);
  assert.equal(await registry.select('codex', admin, () => people, [], company.id, async () => true), null, 'admin may manage but cannot borrow an account without a grant');
  const afterRevocation = await registry.select('codex', bob, () => people, [], company.id, async (a) => {
    if (a.id === company.id) registry.change('codex', company.id, admin, people, { sharedWith: [] });
    return true;
  });
  assert.equal(afterRevocation?.id, own.id);
  assert.equal((await choose([company.id], company.id))?.id, own.id);
  // orderedFor returns usable grants in preference order (shared only when member has no own grant)
  assert.deepEqual(registry.orderedFor('codex', carol, people).map((a) => a.id), []);
  registry.change('codex', company.id, admin, people, { sharedWith: ['carol'] });
  assert.deepEqual(registry.orderedFor('codex', carol, people).map((a) => a.source), [admin.id]);
});
