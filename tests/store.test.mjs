import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import * as store from '../src/store.js';
import { observeNativeCache } from '../src/native-cache.js';
import { entrySettingsSummary } from '../src/previews.js';

function makeBook(entries = {}) {
    return {
        entries,
        extensions: {
            visual_lorebook: {
                version: 1,
                categories: store.defaultCategories(),
            },
        },
    };
}

test('importanceLabel exports and defaults are removed while legacy metadata is preserved', async () => {
    assert.equal('IMPORTANCE_LABELS' in store, false);
    assert.equal('entrySubtitle' in store, false);

    const data = makeBook();
    const fresh = store.blankEntry(data, 'character');
    assert.equal('importanceLabel' in fresh.extensions.visual_lorebook, false);
    assert.deepEqual(fresh.extensions.visual_lorebook, {
        categoryId: 'character',
        image: '',
        linkedEntryUids: [],
        sortOrder: 0,
    });

    const visualFresh = store.getEntryVisual(fresh);
    assert.equal('importanceLabel' in visualFresh, false);
    assert.deepEqual(visualFresh, {
        categoryId: 'character',
        image: '',
        description: '',
        triggerMode: 'keys',
        stashedKey: null,
        stashedKeySecondary: null,
        linkedEntryUids: [],
        sortOrder: 0,
    });

    // Legacy entry with importanceLabel + arbitrary unknown metadata round-trips intact.
    const legacy = {
        uid: 7,
        comment: 'Legacy Hero',
        key: ['hero'],
        keysecondary: [],
        content: 'Ancient guardian.',
        extensions: {
            visual_lorebook: {
                categoryId: 'character',
                importanceLabel: 'Critical',
                customFutureFlag: { nested: true },
                sortOrder: 2,
            },
            otherExtension: { keep: 42 },
        },
    };

    const legacyVisual = store.getEntryVisual(legacy);
    assert.equal('importanceLabel' in legacyVisual, false);
    assert.equal(legacyVisual.categoryId, 'character');
    assert.equal(legacyVisual.triggerMode, 'keys');
    assert.equal(legacyVisual.description, '');

    store.setEntryVisual(legacy, { description: 'Trigger whenever hero backstory is discussed', triggerMode: 'description' });
    assert.equal(legacy.extensions.visual_lorebook.importanceLabel, 'Critical');
    assert.deepEqual(legacy.extensions.visual_lorebook.customFutureFlag, { nested: true });
    assert.deepEqual(legacy.extensions.otherExtension, { keep: 42 });
    assert.equal(legacy.extensions.visual_lorebook.description, 'Trigger whenever hero backstory is discussed');
    assert.equal(legacy.extensions.visual_lorebook.triggerMode, 'description');

    const cloned = store.duplicateEntryDraft(makeBook({ 7: legacy }), legacy);
    assert.notEqual(cloned.uid, legacy.uid);
    assert.equal(cloned.comment, 'Legacy Hero (copy)');
    assert.equal(cloned.extensions.visual_lorebook.importanceLabel, 'Critical');
    assert.equal(cloned.extensions.visual_lorebook.description, 'Trigger whenever hero backstory is discussed');
    assert.equal(cloned.extensions.visual_lorebook.triggerMode, 'description');
});

test('getEntryVisual sanitizes malformed description and triggerMode safely', () => {
    const weird = {
        uid: 1,
        extensions: {
            visual_lorebook: {
                categoryId: '',
                image: 123,
                description: ['bad'],
                triggerMode: 'invalid-mode',
                linkedEntryUids: [1, null, '9', {}],
                sortOrder: NaN,
            },
        },
    };
    assert.deepEqual(store.getEntryVisual(weird), {
        categoryId: 'uncategorized',
        image: '',
        description: '',
        triggerMode: 'keys',
        stashedKey: null,
        stashedKeySecondary: null,
        linkedEntryUids: ['1', '9'],
        sortOrder: 0,
    });
});

test('non-destructive triggerMode switching stashes and restores keys cleanly', () => {
    const entry = store.blankEntry(makeBook(), 'location');
    entry.key = ['citadel', 'keep'];
    entry.keysecondary = ['north gate'];
    entry.selective = true;
    entry.selectiveLogic = 3;

    store.setEntryVisual(entry, { description: 'When players enter the citadel' });
    store.applyTriggerModeKeys(entry, {
        triggerMode: 'description',
        key: entry.key,
        keysecondary: entry.keysecondary,
    });

    assert.equal(store.getEntryVisual(entry).triggerMode, 'description');
    assert.equal(store.getEntryVisual(entry).description, 'When players enter the citadel');
    assert.deepEqual(entry.key, []);
    assert.deepEqual(entry.keysecondary, []);
    assert.deepEqual(store.getEffectiveEntryKeys(entry), {
        key: ['citadel', 'keep'],
        keysecondary: ['north gate'],
    });
    assert.deepEqual(entry.extensions.visual_lorebook.stashedKey, ['citadel', 'keep']);
    assert.deepEqual(entry.extensions.visual_lorebook.stashedKeySecondary, ['north gate']);

    // Switch back to keys mode without wiping description, restoring native keys and cleaning stash.
    store.applyTriggerModeKeys(entry, { triggerMode: 'keys' });
    assert.equal(store.getEntryVisual(entry).triggerMode, 'keys');
    assert.equal(store.getEntryVisual(entry).description, 'When players enter the citadel');
    assert.deepEqual(entry.key, ['citadel', 'keep']);
    assert.deepEqual(entry.keysecondary, ['north gate']);
    assert.equal('stashedKey' in entry.extensions.visual_lorebook, false);
    assert.equal('stashedKeySecondary' in entry.extensions.visual_lorebook, false);
});

test('security helpers escape HTML, validate hex colors, and filter image URLs', () => {
    assert.equal(
        store.escapeHtml('<img src=x onerror="alert(\'xss\')">&'),
        '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;',
    );
    assert.equal(store.sanitizeColor('#5B8DEF'), '#5b8def');
    assert.equal(store.sanitizeColor('#abc'), '#aabbcc');
    assert.equal(store.sanitizeColor('red; background:url(https://evil)'), '#8b8b96');

    assert.equal(store.sanitizeImageSrc('https://example.com/pic.png'), 'https://example.com/pic.png');
    assert.equal(store.sanitizeImageSrc('data:image/webp;base64,AAA'), 'data:image/webp;base64,AAA');
    assert.equal(store.sanitizeImageSrc('assets/my image.png'), 'assets/my image.png');
    assert.equal(store.sanitizeImageSrc('javascript:alert(1)'), '');
    assert.equal(store.sanitizeImageSrc('data:text/html,<script>alert(1)</script>'), '');
    assert.equal(store.sanitizeImageSrc('evil"onload="alert(1)'), '');
});

test('categories, ordering, and entrySettingsSummary behave deterministically', () => {
    const data = makeBook({
        '1': { uid: 1, comment: 'A', key: ['a'], content: 'alpha', extensions: { visual_lorebook: { categoryId: 'character', sortOrder: 1 } } },
        '2': { uid: 2, comment: 'B', key: ['b'], content: 'beta', constant: true, extensions: { visual_lorebook: { categoryId: 'character', sortOrder: 0, linkedEntryUids: ['1'] } } },
    });

    const sorted = store.sortedEntries(data).map(item => store.entryUid(item.entry));
    assert.deepEqual(sorted, ['2', '1']);

    store.applyOrder(data, 'location', ['1']);
    assert.equal(store.getEntryVisual(data.entries['1']).categoryId, 'location');
    assert.equal(store.getEntryVisual(data.entries['1']).sortOrder, 0);

    const added = store.addCategory(data, 'Items', '#22d3ee');
    assert.equal(added.name, 'Items');
    assert.ok(store.removeCategory(data, 'location'));
    assert.equal(store.getEntryVisual(data.entries['1']).categoryId, 'uncategorized');
    assert.equal(store.removeCategory(data, 'uncategorized'), false);

    const summary = entrySettingsSummary({
        position: 4,
        depth: 2,
        role: 1,
        order: 50,
        constant: true,
        useProbability: true,
        probability: 80,
        preventRecursion: true,
        excludeRecursion: false,
        delayUntilRecursion: 2,
        matchPersonaDescription: true,
    });
    const insertion = Object.fromEntries(summary[0][1]);
    assert.equal(insertion.Position, 'At Depth');
    assert.equal(insertion.Depth, 2);
    assert.equal(insertion.Role, 'User');
});

test('observeNativeCache distinguishes disk snapshots, native drafts, and confirmed updates', async () => {
    const backing = new Map();
    const cache = new Map();
    cache.cloneOnGet = true;
    cache.cloneOnSet = false;
    cache.set = function (k, v) { backing.set(k, v); return Map.prototype.set.call(this, k, v); };
    const originalFetch = globalThis.fetch;

    try {
        const diskPayload = { entries: { '1': { uid: 1, comment: 'Disk' } } };
        const diskJson = JSON.stringify(diskPayload);
        const host = {
            fetch: async (url, options) => {
                if (url === '/api/worldinfo/edit') {
                    return new Response(JSON.stringify({ ok: true }), { status: 200 });
                }
                return new Response(diskJson, { status: 200 });
            },
        };
        const guard = observeNativeCache(cache, host);
        assert.ok(guard);

        // Simulated native disk read cached as-is should not flag conflict.
        const readRes = await host.fetch('/api/worldinfo/get', {
            method: 'POST',
            cache: 'no-cache',
            body: JSON.stringify({ name: 'BookA' }),
        });
        const readData = await readRes.json();
        cache.set('BookA', readData);
        assert.equal(guard.hasConflict('BookA', diskJson), false);

        // Native draft mutation in cache flags conflict until edit ack + confirmation.
        const draftObj = { entries: { '1': { uid: 1, comment: 'Native Draft' } } };
        cache.set('BookA', draftObj);
        assert.equal(guard.hasConflict('BookA', diskJson), true);

        await host.fetch('/api/worldinfo/edit', {
            method: 'POST',
            body: JSON.stringify({ name: 'BookA', data: draftObj }),
        });
        guard.confirmNativeUpdate('BookA', draftObj);
        assert.equal(guard.hasConflict('BookA', JSON.stringify(draftObj)), false);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('native cache recovers after retry and ignores requests settling after deletion or clear', async () => {
    const cache = Object.assign(new Map(), { cloneOnGet: true, cloneOnSet: false });
    let reply = async () => { throw new Error('Native connection dropped'); };
    const host = { fetch: async () => await reply() };
    const guard = observeNativeCache(cache, host);
    const data = { entries: { 1: { uid: 1 } } };
    const nativeSave = () => host.fetch('/api/worldinfo/edit', { method: 'POST', body: JSON.stringify({ name: 'Book', data }) });

    cache.set('Book', data);
    await assert.rejects(nativeSave, /connection dropped/);
    assert.equal(guard.isUncertain('Book'), true);
    reply = async () => Response.json({ ok: true });
    await nativeSave();
    guard.confirmNativeUpdate('Book', data);
    assert.equal(guard.isUncertain('Book'), false);
    assert.equal(guard.hasConflict('Book', JSON.stringify(data)), false);

    for (const remove of [() => cache.delete('Book'), () => cache.clear()]) {
        const replyPromise = Promise.withResolvers();
        reply = () => replyPromise.promise;
        cache.set('Book', data);
        const save = nativeSave();
        remove();
        replyPromise.reject(new Error('Old request dropped'));
        await assert.rejects(save, /Old request/);
        assert.equal(guard.isUncertain('Book'), false);
        assert.equal(guard.hasConflict('Book', JSON.stringify(data)), false);
    }
});

test('save queue serializes after optimistic rollback and keeps the next independent edit', async () => {
    const hostModule = `export const worldInfoCache = new Map();
        export const originalWIDataKeyMap = { comment: 'comment', enabled: 'enabled' };
        export function setWIOriginalDataValue(data, uid, path, value) {
            data.originalData.entries.find(entry => entry.uid === uid)[path] = value;
        }`;
    const hook = registerHooks({ resolve(specifier, context, next) {
        if (specifier !== '/scripts/world-info.js') return next(specifier, context);
        return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(hostModule)}` };
    } });
    const originalFetch = globalThis.fetch;
    const priorContext = globalThis.SillyTavern;
    const firstEntered = Promise.withResolvers();
    const firstReply = Promise.withResolvers();
    const initial = {
        entries: { 1: { uid: 1, disable: false }, 2: { uid: 2, comment: 'Before' } },
        originalData: { entries: [{ uid: 1, enabled: true }, { uid: 2, comment: 'Before' }] },
    };
    let disk = structuredClone(initial);
    let writes = 0;
    globalThis.SillyTavern = { getContext: () => ({
        getRequestHeaders: () => ({}), eventSource: { emit() {} }, event_types: { WORLDINFO_UPDATED: 'updated' },
    }) };
    globalThis.fetch = async (url, request) => {
        if (url === '/api/worldinfo/get') return Response.json(disk);
        assert.equal(url, '/api/worldinfo/edit');
        if (++writes === 1) {
            firstEntered.resolve();
            await firstReply.promise;
            return new Response(null, { status: 503 });
        }
        disk = JSON.parse(request.body).data;
        return Response.json({ ok: true });
    };
    try {
        const data = await store.loadBook('Fixture');
        const first = assert.rejects(store.setEntryDisabled('Fixture', data, 1, true), /HTTP 503/);
        await firstEntered.promise;
        data.entries[2].comment = 'After';
        const second = store.saveBook('Fixture', data);
        firstReply.resolve();
        await first;
        assert.equal(await second, true);
        assert.equal(disk.entries[1].disable, false);
        assert.equal(disk.entries[2].comment, 'After');
        assert.deepEqual(disk.originalData.entries, [{ uid: 1, enabled: true }, { uid: 2, comment: 'After' }]);
        assert.equal(writes, 2);
        await store.deleteEntriesByKey('Fixture', data, ['2']);
        assert.deepEqual(disk.originalData.entries, [{ uid: 1, enabled: true }]);
    } finally {
        hook.deregister();
        globalThis.fetch = originalFetch;
        globalThis.SillyTavern = priorContext;
    }
});

test('legacy lorebook entries without visual_lorebook metadata or triggerMode upgrade cleanly without mutation on read', async () => {
    const bareEntry = { uid: 3, comment: 'Old Entry', key: ['old'], keysecondary: ['sec'], content: 'Body' };
    const bareBook = { entries: { '3': bareEntry } };

    // Viewing categories or entry visual state must not inject extensions onto a bare native book.
    const cats = store.getCategories(bareBook);
    assert.ok(cats.length > 0);
    assert.equal(bareBook.extensions, undefined);

    const visual = store.getEntryVisual(bareEntry);
    assert.deepEqual(visual, {
        categoryId: 'uncategorized',
        image: '',
        description: '',
        triggerMode: 'keys',
        stashedKey: null,
        stashedKeySecondary: null,
        linkedEntryUids: [],
        sortOrder: 0,
    });
    assert.equal(bareEntry.extensions, undefined);
    assert.deepEqual(store.getEffectiveEntryKeys(bareEntry), { key: ['old'], keysecondary: ['sec'] });

    // Description entry saved in an older build without stashedKey still resolves cleanly.
    const legacyDescNoStash = {
        uid: 4,
        key: ['legacyKey'],
        content: 'Lore',
        extensions: { visual_lorebook: { triggerMode: 'description', description: 'When at docks' } },
    };
    assert.deepEqual(store.getEffectiveEntryKeys(legacyDescNoStash), { key: ['legacyKey'], keysecondary: [] });

    // listWorlds degrades cleanly to [] when getWorldInfoNames and world-info module are absent.
    const prevST = globalThis.SillyTavern;
    globalThis.SillyTavern = { getContext: () => ({}) };
    try {
        assert.deepEqual(await store.listWorlds(), []);
    } finally {
        globalThis.SillyTavern = prevST;
    }
});
