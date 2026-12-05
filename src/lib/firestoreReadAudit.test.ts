import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createReadAuditRegistry,
  extractTargetPath,
  normalizeCollectionPattern,
} from './firestoreReadAudit.ts';

test('extractTargetPath resolves DocumentReference, CollectionReference, and Query', () => {
  assert.equal(extractTargetPath({ path: 'users/u1/private/info' }), 'users/u1/private/info');
  assert.equal(
    extractTargetPath({
      _query: { path: { canonicalString: () => 'chats/chat_123/messages' } },
    }),
    'chats/chat_123/messages'
  );
  assert.equal(
    extractTargetPath({ _query: { collectionGroup: 'messages' } }),
    'collectionGroup:messages'
  );
  assert.equal(extractTargetPath(null), 'unknown');
});

test('normalizeCollectionPattern replaces document IDs with wildcards', () => {
  assert.equal(normalizeCollectionPattern('listings'), 'listings');
  assert.equal(normalizeCollectionPattern('users/u123/private/info'), 'users/*/private/*');
  assert.equal(normalizeCollectionPattern('chats/c999/messages'), 'chats/*/messages');
});

test('createReadAuditRegistry aggregates server vs cache reads per screen and caller', () => {
  const summaries: string[] = [];
  const registry = createReadAuditRegistry({
    initialScreen: 'marketplace',
    enableConsoleFlush: true,
    onScreenSummary: (report) => {
      summaries.push(`${report.screen}:${report.totals.serverReads}:${report.totals.cacheReads}`);
    },
  });

  registry.recordEvent({
    op: 'onSnapshot:init',
    path: 'listings',
    caller: 'App.tsx:972',
    docsReturned: 400,
    billedReads: 400,
    fromCache: false,
    isListenerOpen: true,
  });

  registry.recordEvent({
    op: 'getDocs',
    path: 'users',
    caller: 'silaData.ts:6935',
    docsReturned: 0,
    billedReads: 1,
    fromCache: true,
  });

  registry.setScreen('workspace');
  assert.deepEqual(summaries, ['marketplace:400:1']);

  registry.recordEvent({
    op: 'onSnapshot:init',
    path: 'chats/c_1/messages',
    caller: 'WorkspaceView.tsx:612',
    docsReturned: 50,
    billedReads: 50,
    fromCache: false,
    isListenerOpen: true,
  });

  const report = registry.getReport();
  assert.equal(report.activeScreen, 'workspace');
  assert.equal(report.screens.marketplace.totals.serverReads, 400);
  assert.equal(report.screens.marketplace.totals.cacheReads, 1);
  assert.equal(report.screens.marketplace.totals.listenersOpened, 1);
  assert.equal(report.screens.workspace.totals.serverReads, 50);
  assert.equal(report.screens.workspace.byPath['chats/*/messages'].docsReturned, 50);
  assert.equal(report.recentEvents.length, 3);

  registry.reset();
  assert.equal(Object.keys(registry.getReport().screens).length, 0);
});
