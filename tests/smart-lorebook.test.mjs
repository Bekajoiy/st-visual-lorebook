import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildRouterMessages,
    collectVisibleRpMessages,
    extractRawRpMessages,
    filterEligibleSmartEntries,
    installSmartLorebookHooks,
    isAllowedGenerationType,
    isEntrySuppressedByTimedEffects,
    onExternalSmartLoreRoute,
    parseRouterResponse,
    smartLorebookInterceptor,
    stripKeywordsFromLoadedLorebooks,
} from '../src/smart-lorebook.js';
import {
    DEFAULT_SMART_SETTINGS,
    getOpenDirectlyFromTopbar,
    getSmartFabPosition,
    getSmartRuntimeState,
    getSmartSettings,
    saveSmartFabPosition,
    setOpenDirectlyFromTopbar,
    setSmartRuntimeState,
    updateSmartSettings,
} from '../src/smart-settings.js';
import { clampSmartFabPosition, getSmartFabBounds } from '../src/smart-modal.js';
import { cleanSummaryOutput, describeSmartConnection, listConnectionProfiles, sendSmartAiRequest, summarizeEntryDescription, testSmartConnection } from '../src/smart-ai.js';

function createMockContext(overrides = {}) {
    const events = new Map();
    const forced = [];
    const extPrompts = [];
    const extSettings = {};

    return {
        events,
        forced,
        extPrompts,
        extensionSettings: extSettings,
        getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
        saveSettingsDebounced() {
            this._savedCount = (this._savedCount || 0) + 1;
        },
        mainApi: 'openai',
        chatId: 'chat-1',
        getCurrentChatId() { return this.chatId; },
        chat: [],
        chatMetadata: { timedWorldInfo: { sticky: {}, cooldown: {} } },
        symbols: { ignore: Symbol.for('ignore') },
        characterId: 0,
        characters: [{ avatar: 'Elara.png', name: 'Elara' }],
        tagMap: { 'Elara.png': ['fantasy', 'ranger'] },
        extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
        extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 },
        CONNECT_API_MAP: { openrouter: { selected: 'openai', source: 'openrouter' } },
        ChatCompletionService: {
            async presetToGeneratePayload(_preset, { temperature, openai_max_tokens }, { model, messages }) {
                return { model, messages, temperature, max_tokens: openai_max_tokens };
            },
        },
        setExtensionPrompt(key, value, position, depth, scan, role) {
            extPrompts.push({ key, value, position, depth, scan, role });
        },
        eventTypes: {
            WORLDINFO_FORCE_ACTIVATE: 'worldinfo_force_activate',
            WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
            GENERATION_STOPPED: 'generation_stopped',
            CHAT_CHANGED: 'chat_changed',
        },
        eventSource: {
            on(type, fn) {
                if (!events.has(type)) events.set(type, []);
                events.get(type).push(fn);
            },
            async emit(type, payload) {
                if (type === 'worldinfo_force_activate') {
                    forced.push(payload);
                }
                for (const fn of (events.get(type) || [])) {
                    await fn(payload);
                }
            },
        },
        ConnectionManagerRequestService: {
            getSupportedProfiles() {
                return [
                    { id: 'prof-fast', name: 'Fast Router', api: 'openrouter', model: 'gemini-flash' },
                ];
            },
            getProfile(id) {
                return id === 'prof-fast' ? { id: 'prof-fast', name: 'Fast Router', api: 'openrouter', model: 'gemini-flash' } : null;
            },
            async sendRequest(profileId, messages) {
                this._profileRequests = (this._profileRequests || 0) + 1;
                return { content: JSON.stringify({ profileId, count: messages.length }) };
            },
        },
        async generateRaw() {
            this._rawRequests = (this._rawRequests || 0) + 1;
            return '{"ids": [1]}';
        },
        ...overrides,
    };
}

function makeDescEntry({
    world = 'TestBook',
    uid = 1,
    title = 'Entry',
    description = 'Trigger when visiting the harbor.',
    content = 'Full harbor lore text that must NEVER leak into router prompt.',
    disable = false,
    constant = false,
    key = [],
    keysecondary = [],
    triggerMode = 'description',
    decorators = [],
    triggers = [],
    characterFilter = null,
    sticky = null,
    cooldown = null,
    delay = null,
    delayUntilRecursion = 0,
    position = 0,
    depth = 4,
    role = 0,
    order = 100,
    probability = 100,
    useProbability = true,
    hash = uid * 101,
} = {}) {
    return {
        world,
        uid,
        hash,
        comment: title,
        content,
        disable,
        constant,
        key,
        keysecondary,
        decorators,
        triggers,
        characterFilter,
        sticky,
        cooldown,
        delay,
        delayUntilRecursion,
        position,
        depth,
        role,
        order,
        probability,
        useProbability,
        extensions: {
            visual_lorebook: {
                categoryId: 'location',
                triggerMode,
                description,
            },
        },
    };
}

async function withMockST(ctx, fn) {
    const prev = globalThis.SillyTavern;
    globalThis.SillyTavern = { getContext: () => ctx };
    try {
        updateSmartSettings({ ...DEFAULT_SMART_SETTINGS });
        setSmartRuntimeState({
            isRouting: false,
            lastStatus: 'idle',
            lastTimestamp: null,
            lastDurationMs: null,
            lastCandidateCount: 0,
            lastCatalogTokens: 0,
            lastSelectedIds: [],
            lastActivatedIds: [],
            lastMessageCount: 0,
            lastMode: '',
            lastModelLabel: '',
            lastError: '',
            lastGenerationType: '',
            lastMethod: '',
            swipeCache: null,
        });
        return await fn();
    } finally {
        globalThis.SillyTavern = prev;
    }
}

test('top-bar shortcut defaults off and persists only boolean values in extension settings', async () => {
    const ctx = createMockContext();
    await withMockST(ctx, () => {
        delete ctx.extensionSettings.visual_lorebook;
        const initialSaveCount = ctx._savedCount;
        assert.equal(getOpenDirectlyFromTopbar(), false);
        assert.equal(ctx.extensionSettings.visual_lorebook, undefined);
        const smartLorebook = { enabled: true };
        const root = ctx.extensionSettings.visual_lorebook = { smartLorebook };
        for (const value of [undefined, null, false, 'false', 'true', 1, [], {}]) {
            root.openDirectlyFromTopbar = value;
            assert.equal(getOpenDirectlyFromTopbar(), false);
        }
        assert.equal(setOpenDirectlyFromTopbar(true), true);
        assert.equal(root.openDirectlyFromTopbar, true);
        assert.equal(getOpenDirectlyFromTopbar(), true);
        assert.equal(setOpenDirectlyFromTopbar('true'), false);
        assert.equal(root.openDirectlyFromTopbar, false);
        assert.equal(setOpenDirectlyFromTopbar(false), false);
        assert.equal(ctx._savedCount, initialSaveCount + 3);
        assert.equal(root.smartLorebook, smartLorebook);
    });
});

test('isAllowedGenerationType accepts RP turns and rejects internal/dry-run types', () => {
    for (const allowed of [undefined, '', 'normal', 'continue', 'regenerate', 'swipe']) {
        assert.equal(isAllowedGenerationType(allowed), true, `Expected ${String(allowed)} allowed`);
    }
    for (const blocked of ['quiet', 'impersonate', 'background', 'summary', 123]) {
        assert.equal(isAllowedGenerationType(blocked), false, `Expected ${String(blocked)} blocked`);
    }
    assert.equal(isAllowedGenerationType('normal', { dryRun: true }), false);
});

test('collectVisibleRpMessages excludes hidden/system/ignored messages and honors historyDepth', () => {
    const ig = Symbol.for('ignore');
    const chat = [
        { is_user: true, name: 'User', mes: 'Hidden system banner', is_system: true },
        { is_user: false, name: 'Bot', mes: 'Secret note', is_hidden: true },
        { is_user: true, name: 'User', mes: 'Extension small sys', extra: { isSmallSys: true } },
        { is_user: true, name: 'User', mes: 'Ignored turn', [ig]: true },
        { is_user: true, name: 'Alice', mes: 'Turn 1: We walk toward the docks.' },
        { is_user: false, name: 'Guide', mes: 'Turn 2: Mist rolls off the harbor.' },
        { is_user: true, name: 'Alice', mes: 'Turn 3: I check the lantern post.' },
    ];

    const res = collectVisibleRpMessages(chat, 2, { symbols: { ignore: ig } });
    assert.equal(res.totalCount, chat.length);
    assert.equal(res.recent.length, 2);
    assert.equal(res.recent[0].speaker, 'Guide');
    assert.equal(res.recent[1].text, 'Turn 3: I check the lantern post.');

    const sliced = extractRawRpMessages(chat, 2, { symbols: { ignore: ig } });
    assert.equal(sliced.length, 2);
});

test('visible RP uses raw message identity and preserves the host swipe boundary', () => {
    const ctx = { chat: [
        { mes: 'System note', is_system: true },
        { mes: 'Raw visible line', name: 'Alice', is_user: true, send_date: '1' },
        { mes: 'Swiped reply', name: 'Guide', is_user: false, send_date: '2' },
    ] };
    assert.deepEqual(collectVisibleRpMessages([], 8, ctx), { totalCount: 0, recent: [] });
    const transformed = [
        { ...ctx.chat[1], index: 0, mes: 'Prompt regex output, attachment text and internal reasoning' },
        { index: 99, mes: 'Extension-added content' },
    ];
    const result = collectVisibleRpMessages(transformed, 8, ctx);
    assert.deepEqual(result, { totalCount: 2, recent: [{ text: 'Raw visible line', role: 'user', speaker: 'Alice' }] });
});

test('filterEligibleSmartEntries enforces native rules and timed effects', () => {
    const ctx = createMockContext({
        chatMetadata: {
            timedWorldInfo: {
                sticky: {
                    'Book.2': { hash: 202, start: 4, end: 7, protected: false },
                    'Book.3': { hash: 303, start: 2, end: 5, protected: false },
                },
                cooldown: {
                    'Book.4': { hash: 404, start: 3, end: 8, protected: false },
                },
            },
        },
    });

    const entries = [
        makeDescEntry({ world: 'Book', uid: 1, title: 'Valid' }),
        makeDescEntry({ world: 'Book', uid: 2, title: 'Sticky Active', sticky: 3 }),
        makeDescEntry({ world: 'Book', uid: 3, title: 'Sticky Ending Into Cooldown', sticky: 3, cooldown: 2 }),
        makeDescEntry({ world: 'Book', uid: 4, title: 'On Cooldown', cooldown: 5 }),
        makeDescEntry({ world: 'Book', uid: 5, title: 'Delayed', delay: 10 }),
        makeDescEntry({ world: 'Book', uid: 6, title: 'Disabled', disable: true }),
        makeDescEntry({ world: 'Book', uid: 7, title: 'Constant', constant: true }),
        makeDescEntry({ world: 'Book', uid: 8, title: 'TriggerKeysMode', triggerMode: 'keys' }),
        makeDescEntry({ world: 'Book', uid: 9, title: 'EmptyDesc', description: '   ' }),
        makeDescEntry({ world: 'Book', uid: 10, title: 'DontActivate', decorators: ['@@dont_activate'] }),
        makeDescEntry({ world: 'Book', uid: 11, title: 'TriggersMismatch', triggers: ['continue'] }),
        makeDescEntry({ world: 'Book', uid: 12, title: 'WrongChar', characterFilter: { names: ['SomeoneElse'], tags: [], isExclude: false } }),
        makeDescEntry({ world: 'Book', uid: 13, title: 'MatchingTag', characterFilter: { names: [], tags: ['ranger'], isExclude: false } }),
    ];

    assert.equal(isEntrySuppressedByTimedEffects(entries[1], ctx.chatMetadata.timedWorldInfo, 5), true);
    assert.equal(isEntrySuppressedByTimedEffects(entries[2], ctx.chatMetadata.timedWorldInfo, 5), true);
    assert.equal(isEntrySuppressedByTimedEffects(entries[3], ctx.chatMetadata.timedWorldInfo, 5), true);
    assert.equal(isEntrySuppressedByTimedEffects(entries[4], ctx.chatMetadata.timedWorldInfo, 5), true);

    const eligible = filterEligibleSmartEntries(entries, {
        generationType: 'normal',
        timedWorldInfo: ctx.chatMetadata.timedWorldInfo,
        chatLength: 5,
        context: ctx,
    });
    assert.deepEqual(eligible.map(e => e.uid), [1, 13]);
    const noTags = createMockContext({ tagMap: { 'Elara.png': [] } });
    const excludesTag = makeDescEntry({ uid: 14, characterFilter: { tags: ['ranger'], isExclude: true } });
    assert.deepEqual(filterEligibleSmartEntries([entries.at(-1), excludesTag], { context: noTags }).map(entry => entry.uid), [14]);
});

test('buildRouterMessages and parseRouterResponse isolate descriptions cleanly and reject bad JSON', () => {
    const entries = [
        makeDescEntry({ uid: 42, description: 'Harbor smuggling ring.', content: 'SECRET_FULL_BODY_ALPHA' }),
        makeDescEntry({ uid: 99, description: 'Mentions Obsidian Tower.', content: 'SECRET_FULL_BODY_BETA' }),
    ];
    const msgs = [{ speaker: 'User', role: 'user', text: 'Let us walk to the harbor.' }];
    const built = buildRouterMessages(msgs, entries, DEFAULT_SMART_SETTINGS);

    assert.match(built.userPrompt, /<chat_messages>/);
    assert.match(built.userPrompt, /<\/chat_messages>/);
    assert.match(built.userPrompt, /<lorebook_catalog>/);
    assert.match(built.userPrompt, /<\/lorebook_catalog>/);
    assert.match(built.userPrompt, /<entry id="1">/);
    assert.match(built.userPrompt, /<entry id="2">/);
    assert.equal(built.userPrompt.includes('SECRET_FULL_BODY'), false);
    assert.equal(built.idMap.get(1).uid, 42);
    assert.equal(built.idMap.get(2).uid, 99);

    assert.deepEqual(parseRouterResponse('```json\n{"ids": [2, 2, 999, 1]}\n```', built.idMap), [2, 1]);
    assert.deepEqual(parseRouterResponse('<think>thinking {"ids":[1]}</think> prose {extra} ```json\n{"ids":[true,false,null,"",[],[1]," 2 ","1e0",1.5]}\n```', built.idMap), [2]);
    assert.deepEqual(parseRouterResponse('<think>example {"ids":[1]} later\n{"ids":[2]}', built.idMap), [2]);
    assert.ok(built.catalogTokens > 0);
    assert.throws(() => parseRouterResponse('Not valid JSON', built.idMap));
    assert.throws(() => parseRouterResponse('{"wrong": [1]}', built.idMap));
});

test('large catalogs report their estimate while retaining every candidate', () => {
    const candidates = Array.from({ length: 500 }, (_, index) => makeDescEntry({ uid: index + 1, description: 'Bronze gate. '.repeat(30) }));
    const built = buildRouterMessages([], candidates, DEFAULT_SMART_SETTINGS);
    assert.equal(built.idMap.size, 500);
    assert.match(built.userPrompt, /<entry id="500">/);
    assert.ok(built.catalogTokens > 12000);
});

test('smartLorebookInterceptor skips cleanly when disabled or zero candidates and isolates legacy keys', async () => {
    const ctx = createMockContext({
        chat: [{ is_user: true, name: 'User', mes: 'Hello docks' }],
    });
    let llmCalls = 0;

    await withMockST(ctx, async () => {
        const legacyDesc = makeDescEntry({ uid: 7, key: ['stale_keyword'], keysecondary: ['stale_sec'] });
        stripKeywordsFromLoadedLorebooks({ globalLore: [legacyDesc], characterLore: [], chatLore: [], personaLore: [] });
        assert.deepEqual(legacyDesc.key, []);
        assert.deepEqual(legacyDesc.keysecondary, []);

        // Disabled globally -> zero LLM calls, zero activations
        await smartLorebookInterceptor(ctx.chat, 4096, () => {}, 'normal', {
            context: ctx,
            getEntries: async () => [makeDescEntry({ uid: 1 })],
            sendRequest: async () => { llmCalls++; return { text: '{"ids":[1]}' }; },
        });
        assert.equal(llmCalls, 0);
        assert.equal(ctx.forced.length, 0);

        // Enabled globally, 0 eligible -> 0 LLM calls
        updateSmartSettings({ enabled: true });
        await smartLorebookInterceptor(ctx.chat, 4096, () => {}, 'normal', {
            context: ctx,
            getEntries: async () => [makeDescEntry({ uid: 1, triggerMode: 'keys', key: ['x'] })],
            sendRequest: async () => { llmCalls++; return { text: '{"ids":[1]}' }; },
        });
        assert.equal(llmCalls, 0);
        assert.equal(getSmartRuntimeState().lastStatus, 'skipped');
    });
});

function nativeMock() {
    const context = createMockContext({
        chat: [
            { is_user: false, name: 'Guide', mes: 'The group heads to the docks.' },
            { is_user: true, name: 'Alice', mes: 'We inspect the Obsidian Tower gate.' },
        ],
        extensionPrompts: {},
    });
    Object.assign(context.eventTypes, {
        GENERATION_STARTED: 'generation_started',
        GENERATION_ENDED: 'generation_ended',
        WORLDINFO_SCAN_DONE: 'worldinfo_scan_done',
        WORLD_INFO_ACTIVATED: 'world_info_activated',
    });
    return context;
}

function heldPromise() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

function dispatchSmartRoute(detail) {
    const target = new EventTarget();
    target.addEventListener('st-codex:route-smart-lore', onExternalSmartLoreRoute);
    const event = new CustomEvent('st-codex:route-smart-lore', { detail, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function mockRouteBooks(t, books) {
    return t.mock.method(globalThis, 'fetch', async (url, { body, signal }) => {
        assert.equal(url, '/api/worldinfo/get');
        signal.throwIfAborted();
        const { name } = JSON.parse(body);
        assert.ok(Object.hasOwn(books, name), `Unexpected book read: ${name}`);
        return Response.json({ entries: books[name] });
    });
}

function useBridgeProfile() {
    updateSmartSettings({ connectionMode: 'profile', profileId: 'prof-fast' });
}

test('route-smart-lore acknowledges synchronously and ignores invalid detail', async () => {
    const ctx = createMockContext();
    await withMockST(ctx, async () => {
        const detail = { messages: [{ role: 'user', text: 'Hello' }] };
        for (const invalid of [null, 123, {}, { messages: 'Hello' }, { messages: [] },
            Object.freeze({ ...detail }), Object.seal({ ...detail })]) {
            assert.equal(dispatchSmartRoute(invalid).defaultPrevented, false);
            assert.equal(invalid?.handled, undefined);
            assert.equal(invalid?.promise, undefined);
        }
        assert.equal(dispatchSmartRoute(detail).defaultPrevented, true);
        assert.equal(detail.handled, true);
        assert.ok(detail.promise instanceof Promise);
        const { durationMs, ...result } = await detail.promise;
        assert.ok(durationMs >= 0);
        assert.deepEqual(result, { ok: true, skippedReason: 'disabled', error: null, entries: [], candidateCount: 0 });
        assert.equal(ctx._rawRequests, undefined);
        assert.equal(ctx.ConnectionManagerRequestService._profileRequests, undefined);
    });
});

test('route-smart-lore skips AI when no eligible Description entries remain', async t => {
    const ctx = createMockContext();
    await withMockST(ctx, async () => {
        mockRouteBooks(t, { TestBook: {
            disabled: makeDescEntry({ disable: true }),
            emptyDescription: makeDescEntry({ description: '  ' }),
            keyword: makeDescEntry({ triggerMode: 'keys' }),
            decorated: makeDescEntry({ content: '@@dont_activate\nNever include.' }),
        } });
        useBridgeProfile();
        const detail = {
            messages: [{ is_user: true, mes: 'The harbor.' }], worldNames: ['TestBook'],
            respectEnabled: false, recordDiagnostics: true,
        };
        dispatchSmartRoute(detail);
        const { durationMs, ...result } = await detail.promise;
        assert.ok(durationMs >= 0);
        assert.deepEqual(result, { ok: true, skippedReason: 'no_candidates', error: null, entries: [], candidateCount: 0 });
        assert.equal(ctx.ConnectionManagerRequestService._profileRequests, undefined);
        assert.equal(getSmartRuntimeState().lastMethod, 'programmatic');
        assert.equal(getSmartRuntimeState().lastStatus, 'skipped');
    });
});

test('route-smart-lore uses the custom window and exclusions while preserving concurrent native routing', async t => {
    const ctx = nativeMock();
    const entry = makeDescEntry({ uid: 10, content: 'Harbor lore.' });
    const retained = makeDescEntry({ uid: 11, title: 'Market', description: 'Visit the market.', order: 0, position: 4, role: 2 });
    mockRouteBooks(t, { TestBook: {
        'harbor-entry': entry,
        'duplicate-uid': makeDescEntry({ uid: 11, description: 'Exclude by storage key.' }),
        'market-entry': retained,
    } });
    await withMockST(ctx, async () => {
        updateSmartSettings({ enabled: true, historyDepth: 1, maxTokens: 192, temperature: 0.2 });
        useBridgeProfile();
        installSmartLorebookHooks(ctx);
        const mainAi = heldPromise();
        const mainRouting = smartLorebookInterceptor(ctx.chat, 4096, null, 'normal', {
            context: ctx, getEntries: async () => [entry], sendRequest: () => mainAi.promise,
        });
        const bridgeAi = heldPromise();
        const bridgeStarted = heldPromise();
        ctx.ConnectionManagerRequestService.sendRequest = (_profileId, messages, tokens, _custom, payload) => {
            const prompt = messages[1].content;
            assert.match(prompt, /role="user" speaker="Alice &amp; Bob">Market &lt;open&gt;/);
            assert.match(prompt, /role="assistant" speaker="Guide">Still open/);
            assert.match(prompt, /Visit the market\./);
            assert.doesNotMatch(prompt, /hidden thought|silent thought|Exclude by storage key|Trigger when visiting the harbor|Full harbor lore|Obsidian Tower/);
            assert.equal(tokens, 192);
            assert.equal(payload.temperature, 0.2);
            bridgeStarted.resolve();
            return bridgeAi.promise;
        };
        const detail = {
            messages: [
                { role: 'user', name: 'Alice & Bob', text: '<think>hidden thought</think>Market <open>' },
                { is_user: false, name: 'Guide', mes: 'Still open<think>silent thought' },
            ],
            worldNames: ['TestBook'],
            excludeEntries: [{ world: 'TestBook', uid: '10' }, { world: 'TestBook', storageKey: 'duplicate-uid' }],
        };
        dispatchSmartRoute(detail);
        await Promise.race([bridgeStarted.promise, detail.promise.then(result => assert.fail(JSON.stringify(result)))]);
        mainAi.resolve({ text: '{"ids":[1]}' });
        await mainRouting;
        const runtime = getSmartRuntimeState();
        const { hash, decorators, ...transient } = structuredClone(entry);
        ctx.extensionPrompts.QUIET_PROMPT = { scan: true };
        bridgeAi.resolve({ content: '{"ids":[1,2]}' });

        const result = await detail.promise;
        assert.equal(result.ok, true);
        assert.equal(result.skippedReason, null);
        assert.equal(result.error, null);
        assert.equal(result.candidateCount, 1);
        assert.deepEqual(result.entries, [{
            world: 'TestBook', uid: 11, storageKey: 'market-entry', comment: 'Market',
            content: retained.content, description: 'Visit the market.',
            position: 4, depth: 4, order: 0, role: 2, probability: 100, constant: false,
        }]);
        result.entries[0].content = 'Caller edit';
        assert.notEqual(result.entries[0].content, retained.content);
        assert.deepEqual(getSmartRuntimeState(), runtime);
        assert.deepEqual(ctx.extPrompts, []);
        assert.deepEqual(ctx.forced, []);

        await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED, { globalLore: [transient] });
        assert.equal(transient.content, '@@activate\nHarbor lore.');
        await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
    });
});

test('route-smart-lore aborts its provider request and sanitizes provider errors', async t => {
    const ctx = createMockContext();
    mockRouteBooks(t, { TestBook: { selected: makeDescEntry() } });
    await withMockST(ctx, async () => {
        useBridgeProfile();
        const controller = new AbortController();
        const started = heldPromise();
        let providerSignal;
        let rejectProvider;
        ctx.ConnectionManagerRequestService.sendRequest = (_id, _messages, _tokens, { signal }) => {
            providerSignal = signal;
            return new Promise((resolve, reject) => {
                rejectProvider = reject;
                started.resolve();
            });
        };
        const detail = {
            messages: [{ role: 'user', text: 'The harbor' }], worldNames: ['TestBook'],
            respectEnabled: false, signal: controller.signal,
        };
        dispatchSmartRoute(detail);
        await Promise.race([started.promise, detail.promise.then(result => assert.fail(JSON.stringify(result)))]);
        controller.abort(new Error('secret: caller-private'));
        const result = await detail.promise;
        assert.equal(providerSignal.aborted, true);
        assert.equal(result.ok, false);
        assert.equal(result.skippedReason, 'aborted');
        assert.equal(result.candidateCount, 1);
        assert.deepEqual(result.entries, []);
        assert.doesNotMatch(result.error, /caller-private/);
        rejectProvider(new Error('Late provider rejection'));

        ctx.ConnectionManagerRequestService.sendRequest = async () => {
            throw new Error('Unsupported temperature. API key: sk-privatefixture; https://private.invalid');
        };
        const errorDetail = { ...detail, signal: undefined };
        dispatchSmartRoute(errorDetail);
        const failure = await errorDetail.promise;
        assert.equal(failure.ok, false);
        assert.equal(failure.skippedReason, 'error');
        assert.match(failure.error, /Unsupported temperature.*\[redacted\]/);
        assert.doesNotMatch(failure.error, /sk-privatefixture|private\.invalid/);
    });
});

test('route-smart-lore times out during discovery and never calls legacy generateRaw', async t => {
    const ctx = createMockContext();
    await withMockST(ctx, async () => {
        updateSmartSettings({ enabled: true, timeoutMs: 2000 });
        t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
        let readSignal;
        const reading = heldPromise();
        const fetch = t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
            readSignal = signal;
            reading.resolve();
            return new Promise(() => {});
        });
        const detail = { messages: [{ is_user: true, mes: 'The harbor.' }], worldNames: ['TestBook'] };
        dispatchSmartRoute(detail);
        await Promise.race([reading.promise, detail.promise.then(result => assert.fail(JSON.stringify(result)))]);
        t.mock.timers.tick(2000);
        const timeout = await detail.promise;
        assert.equal(readSignal.aborted, true);
        assert.equal(timeout.ok, false);
        assert.equal(timeout.skippedReason, 'timeout');
        assert.equal(timeout.durationMs, 2000);

        fetch.mock.mockImplementation(async () => Response.json({ entries: { selected: makeDescEntry() } }));
        dispatchSmartRoute(detail);
        const legacy = await detail.promise;
        assert.equal(legacy.skippedReason, 'error');
        assert.match(legacy.error, /requires Active ST Chat Completion/);
        assert.equal(ctx._rawRequests, undefined);
    });
});

test('native scan receives a one-shot selection, restores its hash, and reports host acceptance', async () => {
    const ctx = nativeMock();
    await withMockST(ctx, async () => {
        installSmartLorebookHooks(ctx);
        updateSmartSettings({ enabled: true });
        const entry = makeDescEntry({ uid: 10, sticky: 3 });
        const { hash, decorators, ...transient } = structuredClone(entry);
        const native = { globalLore: [transient] };
        const route = () => smartLorebookInterceptor(ctx.chat, 4096, null, 'normal', {
            context: ctx, getEntries: async () => [entry], sendRequest: async () => ({ text: '{"ids":[1]}' }),
        });

        await route();
        assert.equal(ctx.forced.length, 0);
        assert.equal(getSmartRuntimeState().lastSelectedIds[0].uid, '10');
        assert.deepEqual(getSmartRuntimeState().lastActivatedIds, []);
        await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED, native);
        assert.equal(transient.content, entry.content, 'background lore read cannot consume the handoff');
        ctx.extensionPrompts.QUIET_PROMPT = { scan: true };
        await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED, native);
        assert.equal(transient.content, '@@activate\n' + entry.content);
        assert.equal(entry.content.startsWith('@@'), false);
        const scanEntry = { ...transient, content: entry.content, decorators: ['@@activate'], hash: 777 };
        await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_SCAN_DONE, { sortedEntries: [scanEntry] });
        assert.equal(scanEntry.hash, hash);
        assert.deepEqual(scanEntry.decorators, decorators);
        await ctx.eventSource.emit(ctx.eventTypes.WORLD_INFO_ACTIVATED, [scanEntry]);
        assert.equal(getSmartRuntimeState().lastActivatedIds[0].uid, '10');

        await route();
        await ctx.eventSource.emit(ctx.eventTypes.GENERATION_STARTED);
        const clean = { ...transient, content: entry.content };
        ctx.extensionPrompts.QUIET_PROMPT = { scan: true };
        await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED, { globalLore: [clean] });
        assert.equal(clean.content, entry.content, 'an abandoned generation leaves no activation for another scan');
    });
});

test('Swipe reuse includes earlier RP text and candidate descriptions in the fingerprint', async () => {
    const ctx = nativeMock();
    await withMockST(ctx, async () => {
        installSmartLorebookHooks(ctx);
        updateSmartSettings({ enabled: true, swipeBehavior: 'reuse' });
        const entry = makeDescEntry({ uid: 10 });
        let calls = 0;
        const route = type => smartLorebookInterceptor(ctx.chat, 4096, null, type, {
            context: ctx, getEntries: async () => [entry],
            sendRequest: async () => { calls++; return { text: '{"ids":[1]}' }; },
        });
        await route('normal');
        await route('swipe');
        assert.equal(calls, 1);
        assert.equal(getSmartRuntimeState().lastMethod, 'swipe_cache');
        ctx.chat[0].mes = 'The party chooses a different approach.';
        await route('swipe');
        assert.equal(calls, 2);
        entry.extensions.visual_lorebook.description = 'The city after sunset.';
        await route('swipe');
        assert.equal(calls, 3);
        updateSmartSettings({ swipeBehavior: 'reevaluate' });
        await route('swipe');
        assert.equal(calls, 4);
    });
});

test('route ownership starts before discovery and cancels on Off, Stop and chat change', async () => {
    const ctx = nativeMock();
    await withMockST(ctx, async () => {
        installSmartLorebookHooks(ctx);
        const entry = makeDescEntry();
        for (const transition of ['off', 'stop', 'chat']) {
            for (const stage of ['discovery', 'transport']) {
                updateSmartSettings({ enabled: true });
                const held = heldPromise();
                const entered = heldPromise();
                let aiCalls = 0;
                const options = {
                    context: ctx,
                    getEntries: async () => {
                        if (stage === 'discovery') { entered.resolve(); return await held.promise; }
                        return [entry];
                    },
                    sendRequest: async () => {
                        aiCalls++;
                        entered.resolve();
                        return await held.promise;
                    },
                };
                const route = smartLorebookInterceptor(ctx.chat, 4096, null, 'normal', options);
                await entered.promise;
                await smartLorebookInterceptor(ctx.chat, 4096, null, 'normal', {
                    ...options, getEntries: () => { assert.fail('Overlapping discovery should get no lock'); },
                });
                if (transition === 'off') updateSmartSettings({ enabled: false });
                else if (transition === 'stop') await ctx.eventSource.emit(ctx.eventTypes.GENERATION_STOPPED);
                else {
                    ctx.chatId += '-new';
                    await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
                }
                await route;
                held.resolve(stage === 'discovery' ? [entry] : { text: '{"ids":[1]}' });
                ctx.extensionPrompts.QUIET_PROMPT = { scan: true };
                const { hash, decorators, ...scanEntry } = entry;
                await ctx.eventSource.emit(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED, { globalLore: [scanEntry] });
                assert.equal(scanEntry.content, entry.content);
                assert.equal(ctx.forced.length, 0);
                assert.equal(aiCalls, stage === 'discovery' ? 0 : 1);
                assert.equal(getSmartRuntimeState().lastStatus, 'aborted');
            }
        }
    });
});

test('entire route times out when discovery never settles', async () => {
    const ctx = nativeMock();
    await withMockST(ctx, async () => {
        installSmartLorebookHooks(ctx);
        updateSmartSettings({ enabled: true, timeoutMs: 2000 });
        await smartLorebookInterceptor(ctx.chat, 4096, null, 'normal', {
            context: ctx, getEntries: () => new Promise(() => {}),
            sendRequest: () => { assert.fail('AI ran after discovery timed out'); },
        });
        assert.equal(getSmartRuntimeState().lastStatus, 'error');
        assert.match(getSmartRuntimeState().lastError, /timed out/);
        assert.equal(getSmartRuntimeState().isRouting, false);
    });
});

test('fallback honors order zero and clears prompts on quiet, impersonate, Stop, chat change and Off', async t => {
    const ctx = createMockContext({
        chat: [{ is_user: true, name: 'Alice', mes: 'We inspect the gate.' }],
        saveMetadataDebounced() { this.metadataSaved = true; },
    });
    await withMockST(ctx, async () => {
        installSmartLorebookHooks(ctx);
        const tower = makeDescEntry({ uid: 10, sticky: 2, position: 4, depth: 3, role: 1, order: 0, content: 'Tower' });
        const market = makeDescEntry({ uid: 11, order: 50, content: 'Market' });
        mockRouteBooks(t, { TestBook: { tower } });
        useBridgeProfile();
        ctx.ConnectionManagerRequestService.sendRequest = async () => ({ content: '{"ids":[1]}' });
        const options = { context: ctx, getEntries: async () => [market, tower], sendRequest: async () => ({ text: '{"ids":[1,2]}' }) };
        for (const halt of ['quiet', 'impersonate', 'stop', 'chat', 'off']) {
            updateSmartSettings({ enabled: true });
            await smartLorebookInterceptor(ctx.chat, 4096, null, 'normal', options);
            assert.deepEqual(ctx.extPrompts.slice(-2).map(prompt => prompt.value), ['Tower', 'Market']);
            assert.equal(ctx.extPrompts.at(-2).depth, 3);
            assert.equal(ctx.extPrompts.at(-2).role, 1);
            assert.equal(ctx.metadataSaved, true);
            if (halt === 'quiet') {
                const prompts = structuredClone(ctx.extPrompts);
                const metadata = structuredClone(ctx.chatMetadata);
                const diagnostics = getSmartRuntimeState();
                const detail = { messages: ctx.chat, worldNames: ['TestBook'], recordDiagnostics: true };
                dispatchSmartRoute(detail);
                assert.equal((await detail.promise).entries[0].storageKey, 'tower');
                assert.deepEqual(ctx.extPrompts, prompts);
                assert.deepEqual(ctx.chatMetadata, metadata);
                assert.deepEqual(getSmartRuntimeState().swipeCache, diagnostics.swipeCache);
                assert.equal(getSmartRuntimeState().lastMethod, 'programmatic');
            }
            if (halt === 'off') updateSmartSettings({ enabled: false });
            else if (halt === 'stop') await ctx.eventSource.emit(ctx.eventTypes.GENERATION_STOPPED);
            else if (halt === 'chat') await ctx.eventSource.emit(ctx.eventTypes.CHAT_CHANGED);
            else await smartLorebookInterceptor(ctx.chat, 4096, null, halt, options);
            assert.deepEqual(ctx.extPrompts.slice(-2).map(prompt => prompt.value), ['', '']);
        }
    });
});

test('smart-ai supports profile listing, summarize validation/cleanup, and active or profile transport', async () => {
    const ctx = createMockContext({
        async generateRaw({ prompt }) {
            assert.match(prompt, /Entry Title: Moon Gate/);
            return '  ```text\nDescription: "Ancient silver portal beneath the whispering pines."  \n``` ';
        },
    });

    await withMockST(ctx, async () => {
        const profiles = listConnectionProfiles(ctx);
        assert.equal(profiles.length, 1);
        assert.equal(profiles[0].name, 'Fast Router');

        const activeDesc = describeSmartConnection(getSmartSettings(), ctx);
        assert.equal(activeDesc.ok, true);

        updateSmartSettings({ connectionMode: 'profile', profileId: 'prof-fast' });
        const profileDesc = describeSmartConnection(getSmartSettings(), ctx);
        assert.equal(profileDesc.ok, true);
        assert.match(profileDesc.label, /Fast Router/);

        updateSmartSettings({ connectionMode: 'active' });
        assert.equal(cleanSummaryOutput('Summary: "Clean prose here."'), 'Clean prose here.');

        await assert.rejects(
            () => summarizeEntryDescription({ title: 'Empty', content: '   ', context: ctx }),
            /Lore Content/i,
        );

        const summary = await summarizeEntryDescription({
            title: 'Moon Gate',
            content: 'Only opens under full moons when bloodline seals touch the keystone.',
            context: ctx,
        });
        assert.equal(summary.description, 'Ancient silver portal beneath the whispering pines.');
    });

    installSmartLorebookHooks(ctx);
    assert.equal(typeof globalThis.visualLorebookSmartInterceptor, 'function');
});

test('profile errors retain provider causes and reasoning-only output gets actionable feedback', async () => {
    const ctx = createMockContext();
    const settings = { ...DEFAULT_SMART_SETTINGS, connectionMode: 'profile', profileId: 'prof-fast' };
    const send = () => sendSmartAiRequest({ userPrompt: 'Test', settings, context: ctx });
    ctx.ConnectionManagerRequestService.sendRequest = async () => {
        throw new Error('API request failed', { cause: new Error('Provider rejected credentials', { cause: new Error('HTTP 401') }) });
    };
    await assert.rejects(send(), /HTTP 401.*Provider rejected credentials/);
    ctx.ConnectionManagerRequestService.sendRequest = async () => {
        const cause = new Error('Bad Request');
        cause.response = new Response(JSON.stringify({ error: { message: 'Unsupported temperature. api_key="private!credential" at https://example.test/?token=private. Authorization: Bearer test-credential' } }), {
            status: 400, statusText: 'Bad Request', headers: { 'Content-Type': 'application/json' },
        });
        throw new Error('API request failed', { cause });
    };
    await assert.rejects(send(), error => {
        assert.match(error.message, /HTTP 400 Bad Request.*Unsupported temperature/);
        assert.doesNotMatch(error.message, /private|test-credential|example\.test/);
        assert.equal(error.cause, undefined);
        return true;
    });
    ctx.ConnectionManagerRequestService.sendRequest = async () => {
        throw new Error('API request failed', { cause: new Error('Bad Request') });
    };
    await assert.rejects(send(), /Bad Request \(openrouter · gemini-flash\).*server console/);
    ctx.ConnectionManagerRequestService.sendRequest = async (_id, _prompt, maxTokens, { signal }) => {
        assert.equal(maxTokens, 512);
        assert.ok(signal instanceof AbortSignal);
        return { content: '', reasoning: 'Thinking only.' };
    };
    await assert.rejects(testSmartConnection({ settings, context: ctx }), /reasoning without a final answer/);
    ctx.ConnectionManagerRequestService.sendRequest = async () => ({ content: '<think>details</think>OK.' });
    assert.equal((await testSmartConnection({ settings, context: ctx })).ok, true);
    ctx.ConnectionManagerRequestService.sendRequest = async () => ({ content: 'An unrelated response' });
    assert.equal((await testSmartConnection({ settings, context: ctx })).ok, false);
    assert.equal(cleanSummaryOutput('<think>Planning</think>Here is a concise trigger description: “Use at the gate.”'), 'Use at the gate.');
    assert.equal(cleanSummaryOutput('<think>Reasoning cut short'), '');
});

test('saved profiles pass the correct five arguments for chat and text completion', async () => {
    const chat = { id: 'chat', api: 'nanogpt', preset: 'Saved Chat', exclude: ['model'] };
    const text = { id: 'text', api: 'koboldcpp', model: 'local' };
    const preset = { chat_completion_source: 'claude', temperature: 0.8 };
    const calls = [];
    const ctx = createMockContext({
        CONNECT_API_MAP: {
            nanogpt: { selected: 'openai', source: 'nanogpt' },
            koboldcpp: { selected: 'textgenerationwebui', type: 'koboldcpp' },
        },
        chatCompletionSettings: { chat_completion_source: 'openai', nanogpt_model: 'provider-model' },
        getChatCompletionModel(settings) {
            assert.equal(settings.chat_completion_source, 'nanogpt');
            return settings.nanogpt_model;
        },
        getPresetManager(type) {
            assert.equal(type, 'openai');
            return { getCompletionPresetByName(name) { assert.equal(name, 'Saved Chat'); return preset; } };
        },
        ChatCompletionService: {
            async presetToGeneratePayload(input, overrides, { model, messages }) {
                assert.equal(input, preset);
                assert.equal(model, 'provider-model');
                assert.equal(overrides.chat_completion_source, 'nanogpt');
                assert.equal(overrides.temperature, 0.12);
                assert.equal(overrides.openai_max_tokens, 200);
                assert.equal(overrides.reverse_proxy, '');
                return { model, messages, max_completion_tokens: 200, reverse_proxy: 'unused', stream: false };
            },
        },
        ConnectionManagerRequestService: {
            getSupportedProfiles: () => [chat, text],
            getProfile: id => [chat, text].find(profile => profile.id === id),
            async sendRequest(...args) { calls.push(args); return { content: 'OK' }; },
        },
    });
    const settings = { ...DEFAULT_SMART_SETTINGS, connectionMode: 'profile' };
    const send = profileId => sendSmartAiRequest({
        context: ctx, settings: { ...settings, profileId },
        systemPrompt: 'System', userPrompt: 'User', maxTokens: 200.9, temperature: 0.12,
    });
    const messages = [{ role: 'system', content: 'System' }, { role: 'user', content: 'User' }];
    for (const id of ['chat', 'text']) assert.equal((await send(id)).text, 'OK');
    text.instruct = 'ChatML';
    assert.equal((await send('text')).text, 'OK');
    assert.deepEqual(calls.map(([id, prompt, tokens, { signal, ...flags }, override]) => {
        assert.ok(signal instanceof AbortSignal);
        assert.equal(signal.aborted, false);
        return [id, prompt, tokens, flags, override];
    }), [
        ['chat', messages, 200, { stream: false, extractData: true, includePreset: false, includeInstruct: false },
            { model: 'provider-model', max_completion_tokens: 200, max_tokens: undefined }],
        ['text', 'System\n\nUser', 200, { stream: false, extractData: true, includePreset: false, includeInstruct: false }, { temperature: 0.12 }],
        ['text', messages, 200, { stream: false, extractData: true, includePreset: false, includeInstruct: true }, { temperature: 0.12 }],
    ]);
    assert.equal(ctx.chatCompletionSettings.chat_completion_source, 'openai');

    ctx.chatCompletionSettings.nanogpt_model = '';
    await assert.rejects(send('chat'), /No model is configured for nanogpt.*Save a Model/);
    assert.equal(calls.length, 3);
});

test('Smart Lore FAB validates persisted anchors and clamps against an offset visual viewport', () => {
    let stored = null;
    const storage = {
        getItem(key) { assert.equal(key, 'visual_lorebook.smart_fab_position'); return stored; },
        setItem(key, value) { assert.equal(key, 'visual_lorebook.smart_fab_position'); stored = value; },
    };
    assert.equal(getSmartFabPosition(storage), null);
    for (const corrupt of ['{', '{"x":"0.25","y":0}', '{"x":0,"y":2}', '{"x":0.5}', '{}']) {
        stored = corrupt;
        assert.equal(getSmartFabPosition(storage), null);
    }
    saveSmartFabPosition({ x: 0.25, y: 1 }, storage);
    assert.deepEqual(getSmartFabPosition(storage), { x: 0.25, y: 1 });
    assert.equal(getSmartFabPosition({ get localStorage() { throw new Error('Storage blocked'); } }), null);

    const bounds = getSmartFabBounds({ offsetLeft: 100, offsetTop: 70, width: 390, height: 400 }, 110, 34);
    assert.deepEqual(bounds, { left: 108, top: 78, right: 372, bottom: 428 });
    assert.deepEqual(clampSmartFabPosition(700, 15, bounds), { x: 372, y: 78 });
    assert.deepEqual(clampSmartFabPosition(200, 300, bounds), { x: 200, y: 300 });
    assert.deepEqual(getSmartFabBounds({ offsetLeft: 0, offsetTop: 0, width: 42, height: 40 }, 40, 38),
        { left: 1, top: 1, right: 1, bottom: 1 });
});

test('showFloatingButton defaults to true, persists via saveSettingsDebounced, and upgrades legacy settings cleanly', async () => {
    const ctx = createMockContext();
    await withMockST(ctx, () => {
        delete ctx.extensionSettings.visual_lorebook;
        assert.equal(DEFAULT_SMART_SETTINGS.showFloatingButton, true);
        assert.equal(getSmartSettings().showFloatingButton, true);
        assert.equal(getSmartSettings().swipeBehavior, 'reuse');
        assert.equal(typeof getSmartSettings().summarizePrompt, 'string');
        assert.ok(getSmartSettings().summarizePrompt.length > 0);
        assert.equal(getOpenDirectlyFromTopbar(), false);

        // Legacy partial settings object missing newer smartLorebook fields and top-level flags.
        ctx.extensionSettings.visual_lorebook = {
            smartLorebook: {
                enabled: true,
                historyDepth: 12,
            },
        };
        const upgraded = getSmartSettings();
        assert.equal(upgraded.enabled, true);
        assert.equal(upgraded.historyDepth, 12);
        assert.equal(upgraded.showFloatingButton, true);
        assert.equal(upgraded.swipeBehavior, 'reuse');
        assert.equal(upgraded.summarizePrompt, DEFAULT_SMART_SETTINGS.summarizePrompt);

        for (const nonBool of ['false', 0, null, undefined, {}, []]) {
            ctx.extensionSettings.visual_lorebook.smartLorebook.showFloatingButton = nonBool;
            assert.equal(getSmartSettings().showFloatingButton, true);
        }

        const beforeSaveCount = ctx._savedCount || 0;
        const disabled = updateSmartSettings({ showFloatingButton: false });
        assert.equal(disabled.showFloatingButton, false);
        assert.equal(ctx.extensionSettings.visual_lorebook.smartLorebook.showFloatingButton, false);
        assert.equal(ctx._savedCount, beforeSaveCount + 1);

        const enabled = updateSmartSettings({ showFloatingButton: true });
        assert.equal(enabled.showFloatingButton, true);
        assert.equal(ctx.extensionSettings.visual_lorebook.smartLorebook.showFloatingButton, true);
        assert.equal(ctx._savedCount, beforeSaveCount + 2);
    });
});

test('degrades gracefully on SillyTavern builds missing WORLDINFO_SCAN_DONE and ConnectionManagerRequestService', async () => {
    const ctx = createMockContext({
        chat: [{ is_user: true, name: 'Alice', mes: 'We arrive at the harbor.' }],
        ConnectionManagerRequestService: undefined,
        getWorldInfoNames: undefined,
    });
    delete ctx.eventTypes.WORLDINFO_SCAN_DONE;
    delete ctx.eventTypes.WORLD_INFO_ACTIVATED;

    await withMockST(ctx, async () => {
        assert.deepEqual(listConnectionProfiles(ctx), []);
        updateSmartSettings({ enabled: true, connectionMode: 'profile', profileId: 'missing-prof' });
        const brokenConn = describeSmartConnection(getSmartSettings(), ctx);
        assert.equal(brokenConn.ok, false);

        updateSmartSettings({ enabled: true, connectionMode: 'active' });
        installSmartLorebookHooks(ctx);
        await smartLorebookInterceptor(ctx.chat, 4096, () => {}, 'normal', {
            context: ctx,
            getEntries: async () => [makeDescEntry({ uid: 5, content: 'Harbor fallback lore.' })],
            sendRequest: async () => ({ text: '{"ids":[1]}' }),
        });

        assert.equal(getSmartRuntimeState().lastStatus, 'ok');
        assert.equal(getSmartRuntimeState().lastMethod, 'extension_prompt');
        assert.equal(ctx.extPrompts.at(-1).value, 'Harbor fallback lore.');
    });
});
