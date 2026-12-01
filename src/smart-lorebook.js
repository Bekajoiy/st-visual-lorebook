/**
 * Smart Lorebook Engine: LLM-driven World Info entry activation.
 *
 * Routes visible RP text once per eligible generation and hands the result to
 * SillyTavern's World Info scan without changing stored entries.
 */

import { entryTitle, getEntryVisual, readBookForRouting } from './store.js';
import { sendSmartAiRequest, describeSmartConnection, redactAiError, stripThinking, raceWithSignal } from './smart-ai.js';
import { getSmartRuntimeState, getSmartSettings, setSmartRuntimeState, subscribeSmartState } from './smart-settings.js';

const EXTENSION_PROMPT_PREFIX = 'st_vl_smart:';
const ALLOWED_GEN_TYPES = new Set(['', 'normal', 'continue', 'regenerate', 'swipe']);
const activeFallbackPromptKeys = new Set();
const nativeHookSources = new WeakSet();
const installedHookSources = new WeakSet();
const NATIVE_SCAN_PROMPT = 'QUIET_PROMPT';

let runSeq = 0;
let activeRun = null;
let nativeHandoff = null;
let nativeScan = null;
let watchingSettings = false;

function getStContext() {
    try {
        return globalThis.SillyTavern?.getContext?.() || null;
    } catch {
        return null;
    }
}

export function isAllowedGenerationType(type, options = null) {
    if (options && options.dryRun) return false;
    if (type === undefined || type === null) return true;
    if (typeof type !== 'string') return false;
    return ALLOWED_GEN_TYPES.has(type.trim().toLowerCase());
}

/**
 * Extracts all visible RP messages (stripping system/hidden/ignored messages)
 * and returns `{ allVisible, recent }` sliced to `historyDepth`.
 */
export function collectVisibleRpMessages(chat, historyDepth = 8, context = getStContext()) {
    const originals = Array.isArray(context?.chat) ? context.chat : null;
    const source = Array.isArray(chat) ? chat : originals || [];
    if (!source.length) return { totalCount: 0, recent: [] };

    // ST indexes coreChat after filtering system messages and before its prompt
    // transformations. Earlier interceptors can then remove or reorder items.
    const canUseTools = context?.ToolManager?.isToolCallingSupported?.();
    const indexed = source !== originals && originals
        ? originals.filter(message => message && (!message.is_system || (canUseTools && Array.isArray(message.extra?.tool_invocations))))
        : null;

    const ignoreSym = context?.symbols?.ignore || Symbol.for('ignore');
    const visible = [];

    for (const transformed of source) {
        const msg = indexed && Number.isInteger(transformed?.index) ? indexed[transformed.index] : transformed;
        if (!msg || typeof msg !== 'object') continue;
        if (indexed && transformed !== msg && (msg.name !== transformed.name || msg.is_user !== transformed.is_user
            || msg.send_date !== transformed.send_date || msg.is_system !== transformed.is_system)) continue;
        if (indexed && !Number.isInteger(transformed.index) && !originals.includes(transformed)) continue;
        if (msg.is_system) continue;
        if (msg.is_hidden) continue;
        if (msg[ignoreSym]) continue;
        if (msg.extra && (msg.extra.isSmallSys || msg.extra.is_hidden)) continue;
        if (transformed[ignoreSym] || transformed.is_hidden || transformed.extra?.is_hidden || transformed.extra?.isSmallSys) continue;

        const text = typeof msg.mes === 'string' ? msg.mes.trim() : '';
        if (!text) continue;

        visible.push({
            speaker: typeof msg.name === 'string' && msg.name.trim()
                ? msg.name.trim()
                : (msg.is_user ? 'User' : 'Character'),
            role: msg.is_user ? 'user' : 'assistant',
            text,
        });
    }

    const depth = Math.max(1, Number(historyDepth) || 8);
    return { totalCount: source.length, recent: visible.slice(-depth) };
}

/**
 * Strips system/hidden/ignored messages and returns only visible RP messages
 * trimmed cleanly to the configured history depth.
 */
export function extractRawRpMessages(chat, historyDepth = 8, context = getStContext()) {
    return collectVisibleRpMessages(chat, historyDepth, context).recent;
}

function getTimedEffectEntry(map, entry) {
    if (!map || typeof map !== 'object') return null;
    const key = `${entry.world}.${entry.uid}`;
    if (map[key] && typeof map[key] === 'object') return map[key];
    if (entry.hash !== undefined) {
        for (const item of Object.values(map)) {
            if (item && typeof item === 'object' && String(item.hash) === String(entry.hash)) {
                return item;
            }
        }
    }
    return null;
}

function isTimedEffectActiveNow(map, type, entry, chatLength) {
    const val = getTimedEffectEntry(map, entry);
    if (!val) return { active: false, justEnded: false };
    if (!entry[type]) return { active: false, justEnded: false };
    if (entry.hash !== undefined && val.hash !== undefined && String(entry.hash) !== String(val.hash)) {
        return { active: false, justEnded: false };
    }
    const start = Number(val.start);
    const end = Number(val.end);
    if (chatLength <= start && !val.protected) return { active: false, justEnded: false };
    if (chatLength >= end) return { active: false, justEnded: true };
    return { active: true, justEnded: false };
}

/**
 * Mirrors SillyTavern's native timed-effect suppression logic so the router
 * skips entries already kept active by `sticky`, blocked by `cooldown`, or
 * waiting for `delay`.
 */
export function isEntrySuppressedByTimedEffects(entry, timedWorldInfo, chatLength) {
    if (!entry) return true;
    const len = Number(chatLength) || 0;

    if (entry.delay && len < Number(entry.delay)) {
        return true;
    }

    const twi = timedWorldInfo && typeof timedWorldInfo === 'object' ? timedWorldInfo : {};
    const stickyState = isTimedEffectActiveNow(twi.sticky, 'sticky', entry, len);
    if (stickyState.active) {
        return true;
    }
    // In SillyTavern, ending a sticky effect with `cooldown` transitions directly to cooldown on this turn.
    if (stickyState.justEnded && entry.cooldown) {
        return true;
    }

    const cooldownState = isTimedEffectActiveNow(twi.cooldown, 'cooldown', entry, len);
    if (cooldownState.active) {
        return true;
    }

    return false;
}

function resolveCurrentCharacterContext(context) {
    const chid = context?.characterId;
    const charObj = chid !== undefined && chid !== null && Array.isArray(context?.characters)
        ? context.characters[chid]
        : null;
    const charAvatar = typeof charObj?.avatar === 'string' ? charObj.avatar : '';
    const charFilename = charAvatar ? charAvatar.replace(/\.[^/.]+$/, '') : '';

    let charTags = [];
    if (charAvatar && context?.tagMap && Array.isArray(context.tagMap[charAvatar])) {
        charTags = context.tagMap[charAvatar];
    }

    return {
        isGroup: Boolean(context?.groupId),
        charAvatar,
        charFilename,
        charTags,
    };
}

function passesCharacterFilter(entry, charCtx) {
    const cf = entry?.characterFilter;
    if (!cf || typeof cf !== 'object') return true;

    if (Array.isArray(cf.names) && cf.names.length > 0) {
        const included = cf.names.includes(charCtx.charFilename || null);
        if (cf.isExclude ? included : !included) return false;
    }

    if (Array.isArray(cf.tags) && cf.tags.length > 0 && charCtx.charAvatar) {
        const included = charCtx.charTags.some(t => cf.tags.includes(t));
        if (cf.isExclude ? included : !included) return false;
    }

    return true;
}

/**
 * Filters all active lorebook entries down to valid Smart Lorebook candidates.
 * No artificial entry or description cap is applied.
 */
export function filterEligibleSmartEntries(entries, {
    generationType = 'normal',
    timedWorldInfo = null,
    chatLength = 0,
    context = getStContext(),
} = {}) {
    if (!Array.isArray(entries) || !entries.length) return [];

    const normalizedType = generationType ? String(generationType).toLowerCase() : 'normal';
    const charCtx = resolveCurrentCharacterContext(context);
    const eligible = [];

    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.disable) continue;
        if (entry.constant) continue;

        const visual = getEntryVisual(entry);
        if (visual.triggerMode !== 'description') continue;
        if (!visual.description.trim()) continue;

        const decorators = Array.isArray(entry.decorators) ? entry.decorators : [];
        if (decorators.includes('@@dont_activate') || decorators.includes('@@activate')) continue;
        if (entry.delayUntilRecursion) continue;

        if (Array.isArray(entry.triggers) && entry.triggers.length > 0) {
            if (!entry.triggers.includes(normalizedType)) continue;
        }

        if (!passesCharacterFilter(entry, charCtx)) continue;
        if (isEntrySuppressedByTimedEffects(entry, timedWorldInfo, chatLength)) continue;

        eligible.push(entry);
    }

    return eligible;
}

function escapeXmlText(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Builds isolated XML-delimited router messages containing ONLY RP chat messages
 * and temporary sequential candidate IDs + descriptions (never full entry `content`).
 */
export function buildRouterMessages(rpMessages, candidates, settings = getSmartSettings()) {
    const idMap = new Map();

    const chatXml = rpMessages.map((msg, idx) => {
        const speakerAttr = escapeXmlText(msg.speaker).replace(/"/g, '&quot;');
        return `  <message index="${idx + 1}" role="${msg.role}" speaker="${speakerAttr}">${escapeXmlText(msg.text)}</message>`;
    }).join('\n');

    const catalogXml = candidates.map((entry, idx) => {
        const seqId = idx + 1;
        idMap.set(seqId, entry);
        const visual = getEntryVisual(entry);
        return `  <entry id="${seqId}">\n    <description>${escapeXmlText(visual.description.trim())}</description>\n  </entry>`;
    }).join('\n');

    const userPrompt = [
        '<chat_messages>',
        chatXml,
        '</chat_messages>',
        '',
        '<lorebook_catalog>',
        catalogXml,
        '</lorebook_catalog>',
        '',
        'Return ONLY valid JSON of the form {"ids": [1, 2]} selecting entry ids relevant to <chat_messages>. Return {"ids": []} if none apply.',
    ].join('\n');

    return {
        systemPrompt: settings.routerPrompt,
        userPrompt,
        idMap,
        catalogTokens: Math.ceil(catalogXml.length / 4),
    };
}

/**
 * Extracts strictly validated integer IDs from the router LLM's JSON response.
 */
export function parseRouterResponse(rawText, validIdsSet) {
    if (typeof rawText !== 'string' || !rawText.trim()) {
        throw new Error('Router returned an empty response.');
    }

    let cleaned = stripThinking(rawText);
    const unclosed = /<think\b[^>]*>/i.exec(cleaned);
    if (unclosed) {
        // A model can omit the closing tag. Recover only a complete trailing
        // answer, rather than accepting an example earlier in its reasoning.
        cleaned = cleaned.slice(unclosed.index + unclosed[0].length).replace(/```\s*$/, '').trim();
    }
    let parsed;
    for (const candidate of jsonObjects(cleaned)) {
        if (unclosed && !cleaned.endsWith(candidate)) continue;
        try {
            const value = JSON.parse(candidate);
            if (Array.isArray(value?.ids)) { parsed = value; break; }
        } catch { /* Prose can also contain balanced braces. */ }
    }
    if (!parsed) {
        throw new Error('Router JSON must be an object with an "ids" array.');
    }

    const selected = [];
    const seen = new Set();
    for (const rawId of parsed.ids) {
        const num = typeof rawId === 'string' && /^-?\d+$/.test(rawId.trim()) ? Number(rawId) : rawId;
        if (!Number.isInteger(num) || seen.has(num)) continue;
        if (validIdsSet && !validIdsSet.has(num)) continue;
        seen.add(num);
        selected.push(num);
    }

    return selected;
}

function* jsonObjects(text) {
    const starts = [];
    let quoted = false;
    let escaped = false;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (quoted) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === '"') quoted = false;
        } else if (char === '"' && starts.length) quoted = true;
        else if (char === '{') starts.push(index);
        else if (char === '}' && starts.length) yield text.slice(starts.pop(), index + 1);
    }
}

function clearFallbackExtensionPrompts(context = getStContext()) {
    const registry = context?.extensionPrompts;
    const keys = new Set([...activeFallbackPromptKeys, ...Object.keys(registry || {}).filter(key => key.startsWith(EXTENSION_PROMPT_PREFIX))]);
    for (const key of keys) {
        try {
            if (registry && Object.hasOwn(registry, key)) delete registry[key];
            else context?.setExtensionPrompt?.(key, '', 0, 0);
        } catch (error) {
            console.warn('[VisualLorebook] Could not clear a fallback prompt.', error);
            continue;
        }
        activeFallbackPromptKeys.delete(key);
    }
}

function mapPositionToExtensionType(position, context) {
    const types = context?.extension_prompt_types || { IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 };
    if (position === 4) return types.IN_CHAT ?? 1;
    if (position === 0) return types.BEFORE_PROMPT ?? 2;
    return types.IN_PROMPT ?? 0;
}

function mapRoleToExtensionRole(role, context) {
    const roles = context?.extension_prompt_roles || { SYSTEM: 0, USER: 1, ASSISTANT: 2 };
    if (role === 1) return roles.USER ?? 1;
    if (role === 2) return roles.ASSISTANT ?? 2;
    return roles.SYSTEM ?? 0;
}

function entryRef(entry) {
    return [String(entry.world || ''), String(entry.uid)];
}

function entryIdentity(entry) {
    return JSON.stringify(entryRef(entry));
}

function diagnosticEntry(entry) {
    const [world, uid] = entryRef(entry);
    return { world, uid, title: entryTitle(entry) };
}

function activateViaFallbackPrompts(selectedEntries, chatLength, context, run) {
    if (typeof context?.setExtensionPrompt !== 'function') return 'none';

    const order = entry => Number.isFinite(Number(entry.order)) ? Number(entry.order) : 100;
    const sorted = [...selectedEntries].sort((a, b) => order(a) - order(b));
    const metadata = context.chatMetadata;
    let stickyChanged = false;
    let injected = false;
    try {
        for (const entry of sorted) {
            ensureCurrentRun(run, context);
            if (entry.useProbability && Number.isFinite(Number(entry.probability)) && Number(entry.probability) < 100
                && Math.random() * 100 >= Number(entry.probability)) continue;
            const content = typeof entry.content === 'string' ? entry.content.trim() : '';
            if (!content) continue;

            const key = EXTENSION_PROMPT_PREFIX + entryIdentity(entry);
            const pos = mapPositionToExtensionType(Number(entry.position ?? 0), context);
            const depth = Number.isFinite(Number(entry.depth)) ? Number(entry.depth) : 4;
            const role = mapRoleToExtensionRole(Number(entry.role ?? 0), context);
            activeFallbackPromptKeys.add(key);
            context.setExtensionPrompt(key, content, pos, depth, false, role);
            injected = true;

            if (metadata && Number(entry.sticky) > 0) {
                metadata.timedWorldInfo ??= {};
                metadata.timedWorldInfo.sticky ??= {};
                metadata.timedWorldInfo.sticky[entry.world + '.' + entry.uid] = {
                    hash: entry.hash,
                    start: chatLength,
                    end: chatLength + Number(entry.sticky),
                    protected: false,
                };
                stickyChanged = true;
            }
        }
        if (stickyChanged) context.saveMetadataDebounced?.();
    } catch (error) {
        clearFallbackExtensionPrompts(context);
        throw error;
    }
    return injected ? 'extension_prompt' : 'none';
}

function getChatId(context) {
    return String(context?.getCurrentChatId?.() ?? context?.chatId ?? '');
}

function buildSwipeCacheSignature(rpMessages, totalCount, context, candidates, settings, connection) {
    const input = JSON.stringify([
        getChatId(context), totalCount, rpMessages,
        candidates.map(entry => [...entryRef(entry), getEntryVisual(entry).description, entry.hash]),
        settings.routerPrompt, settings.historyDepth, settings.connectionMode, settings.profileId,
        settings.temperature, settings.maxTokens, settings.timeoutMs, connection.label, context?.getChatCompletionModel?.(),
    ]);
    // Two 32-bit accumulators keep the cache small even for large catalogs.
    let first = 2166136261;
    let second = 5381;
    for (let index = 0; index < input.length; index++) {
        const char = input.charCodeAt(index);
        first = Math.imul(first ^ char, 16777619);
        second = Math.imul(second, 33) ^ char;
    }
    return [input.length, first, second].join(':');
}

async function loadActiveSortedEntries(getEntriesOverride) {
    if (typeof getEntriesOverride === 'function') return await getEntriesOverride();
    const { getSortedEntries } = await import('/scripts/world-info.js');
    return await getSortedEntries();
}

async function loadExternalCandidates(worldNames, context, signal) {
    const byOrder = (a, b) => Number(b.order ?? 0) - Number(a.order ?? 0);
    const load = async names => {
        const books = await Promise.all([...new Set(names)].map(async world => {
            const book = await readBookForRouting(world, signal);
            return Object.entries(book?.entries ?? {})
                .filter(([, entry]) => entry && typeof entry === 'object')
                .map(([storageKey, entry]) => ({ ...entry, storageKey, world }));
        }));
        return books.flat().sort(byOrder);
    };
    if (worldNames.length) return load(worldNames);

    // getSortedEntries emits WORLDINFO_ENTRIES_LOADED and can consume a main-chat
    // handoff. Use the same native sources and precedence without emitting it.
    const wi = await import('/scripts/world-info.js');
    signal.throwIfAborted();
    const globalNames = wi.selected_world_info ?? [];
    const chat = context?.chatMetadata?.[wi.METADATA_KEY];
    const persona = context?.powerUserSettings?.persona_description_lorebook;
    const character = context?.characters?.[context.characterId];
    const { charFilename } = resolveCurrentCharacterContext(context);
    const extra = wi.world_info?.charLore?.find(item => item.name === charFilename)?.extraBooks ?? [];
    const characterNames = [character?.data?.extensions?.world, ...extra]
        .filter(name => name && name !== chat && name !== persona && !globalNames.includes(name));
    const [globalLore, characterLore, chatLore, personaLore] = await Promise.all([
        load(globalNames),
        load(characterNames),
        load(chat && !globalNames.includes(chat) ? [chat] : []),
        load(persona && persona !== chat && !globalNames.includes(persona) ? [persona] : []),
    ]);
    const strategy = Number(wi.world_info_character_strategy);
    const strategies = wi.world_info_insertion_strategy;
    const characterAndGlobal = strategy === strategies?.character_first ? [...characterLore, ...globalLore]
        : strategy === strategies?.global_first ? [...globalLore, ...characterLore]
            : [...globalLore, ...characterLore].sort(byOrder);
    return [...chatLore, ...personaLore, ...characterAndGlobal];
}

function hasActivationDecorator(content) {
    if (typeof content !== 'string' || !content.startsWith('@@')) return false;
    // Native decorators are leading lines. A triple-@ line is a fallback
    // after an unrecognized decorator.
    let fallback = false;
    for (const line of content.split('\n')) {
        if (!line.startsWith('@@')) break;
        const triple = line.startsWith('@@@');
        if (triple && !fallback) continue;
        const decorator = triple ? line.slice(1) : line;
        if (decorator === '@@activate' || decorator === '@@dont_activate') return true;
        fallback = !/^@@(?:activate|dont_activate)/.test(decorator);
    }
    return false;
}

function projectExternalEntry(entry) {
    const { world, uid, storageKey, comment, content, position, depth, order, role, probability, constant } = entry;
    return {
        world, uid: typeof uid === 'string' || Number.isSafeInteger(uid) ? uid : storageKey, storageKey,
        comment: typeof comment === 'string' ? comment : '',
        content: typeof content === 'string' ? content : '',
        description: getEntryVisual(entry).description,
        position: Number.isFinite(position) ? position : 0,
        depth: Number.isFinite(depth) ? depth : 4,
        order: Number.isFinite(order) ? order : 100,
        role: Number.isFinite(role) ? role : 0,
        probability: Number.isFinite(probability) ? probability : 100,
        constant: Boolean(constant),
    };
}

async function requestRouterSelection(router, settings, context, signal, aiOptions) {
    const { systemPrompt, userPrompt, idMap } = router;
    const { sendRequest = sendSmartAiRequest, timeoutMs, allowLegacy } = aiOptions;
    const response = await raceWithSignal(sendRequest({
        systemPrompt, userPrompt, maxTokens: settings.maxTokens, temperature: settings.temperature,
        timeoutMs, signal, settings, context, allowLegacy,
    }), signal);
    return parseRouterResponse(response.text, idMap).map(id => idMap.get(id));
}

async function routeExternalSmartLore(detail) {
    const started = Date.now();
    const context = getStContext();
    const diagnostic = {
        lastTimestamp: started, lastActivatedIds: [], lastSelectedIds: [],
        lastCatalogTokens: 0, lastMessageCount: 0, lastMode: '', lastModelLabel: '',
        lastGenerationType: '', lastMethod: 'programmatic',
    };
    let recordDiagnostics = false;
    let candidateCount = 0;
    let timer;
    let signal;
    const timeout = new DOMException('Smart Lorebook routing timed out.', 'TimeoutError');
    const finish = (skippedReason = null, error = null, entries = []) => {
        const ok = !error;
        const durationMs = Date.now() - started;
        if (recordDiagnostics) {
            setSmartRuntimeState({
                ...diagnostic, lastCandidateCount: candidateCount, lastDurationMs: durationMs,
                lastStatus: ok ? (skippedReason ? 'skipped' : 'ok') : (skippedReason === 'aborted' ? 'aborted' : 'error'),
                lastError: error ?? '',
            });
        }
        return { ok, skippedReason, error, entries, candidateCount, durationMs };
    };

    try {
        const { messages, worldNames, excludeEntries, signal: callerSignal, respectEnabled = true } = detail;
        recordDiagnostics = detail.recordDiagnostics === true;
        const settings = getSmartSettings();
        diagnostic.lastMode = settings.connectionMode;
        if (respectEnabled && !settings.enabled) return finish('disabled');

        const controller = new AbortController();
        signal = callerSignal ? AbortSignal.any([callerSignal, controller.signal]) : controller.signal;
        const deadline = started + settings.timeoutMs;
        const checkDeadline = () => {
            signal.throwIfAborted();
            if (Date.now() >= deadline) controller.abort(timeout);
            signal.throwIfAborted();
        };
        timer = setTimeout(() => controller.abort(timeout), Math.max(0, deadline - Date.now()));
        checkDeadline();

        const messageWindow = messages.map(message => {
            if (!message || typeof message !== 'object') return null;
            const { role, text } = message;
            return {
                ...message,
                is_system: message.is_system || (role != null && role !== 'user' && role !== 'assistant'),
                is_user: role == null ? message.is_user : role === 'user',
                mes: stripThinking(typeof text === 'string' ? text : message.mes).replace(/<think\b[^>]*>[\s\S]*$/i, ''),
            };
        });
        const { recent: rpMessages } = collectVisibleRpMessages(messageWindow, messageWindow.length, { symbols: context?.symbols });
        diagnostic.lastMessageCount = rpMessages.length;
        const names = Array.isArray(worldNames) ? worldNames.filter(name => typeof name === 'string' && name.trim()) : [];
        checkDeadline();
        const entries = await raceWithSignal(loadExternalCandidates(names, context, signal), signal);
        checkDeadline();
        const excluded = Array.isArray(excludeEntries) ? excludeEntries : [];
        const candidates = filterEligibleSmartEntries(entries, { chatLength: messageWindow.length, context })
            .filter(entry => !hasActivationDecorator(entry.content) && !excluded.some(item =>
                item?.world === entry.world && (
                    (typeof item.storageKey === 'string' && item.storageKey === entry.storageKey)
                    || ((typeof item.uid === 'string' || Number.isSafeInteger(item.uid)) && String(item.uid) === String(entry.uid))
                )));
        candidateCount = candidates.length;
        checkDeadline();
        if (!candidateCount) return finish('no_candidates');
        if (!rpMessages.length) return finish('error', 'The message window contains no visible conversation text.');

        const router = buildRouterMessages(rpMessages, candidates, settings);
        diagnostic.lastCatalogTokens = router.catalogTokens;
        if (recordDiagnostics) diagnostic.lastModelLabel = describeSmartConnection(settings, context).label;
        checkDeadline();
        const selected = await requestRouterSelection(router, settings, context, signal, { timeoutMs: 0, allowLegacy: false });
        const projected = selected.map(projectExternalEntry);
        diagnostic.lastSelectedIds = selected.map(diagnosticEntry);
        checkDeadline();
        return finish(null, null, projected);
    } catch (error) {
        if (signal?.aborted && signal.reason === timeout) return finish('timeout', timeout.message);
        if (signal?.aborted || error?.name === 'AbortError') return finish('aborted', 'Smart Lorebook routing aborted.');
        const message = typeof error?.message === 'string' ? error.message : '';
        return finish('error', redactAiError(message) || 'Smart Lorebook routing failed.');
    } finally {
        clearTimeout(timer);
    }
}

export function onExternalSmartLoreRoute(event) {
    try {
        const detail = event.detail;
        if (!detail || typeof detail !== 'object' || !Object.isExtensible(detail)
            || !Array.isArray(detail.messages) || !detail.messages.length) return;
        const outputs = ['handled', 'promise'];
        const descriptors = outputs.map(key => Object.getOwnPropertyDescriptor(detail, key));
        if (descriptors.some(descriptor => descriptor && !descriptor.writable)) return;
        let acknowledged = false;
        const promise = Promise.resolve().then(() => acknowledged && routeExternalSmartLore(detail));
        Object.defineProperties(detail, Object.fromEntries(outputs.map((key, index) => [key, {
            ...(descriptors[index] || { writable: true, enumerable: true, configurable: true }),
            value: index === 0 ? true : promise,
        }])));
        event.preventDefault();
        acknowledged = true;
    } catch {
        // Payloads with inaccessible properties or unwritable outputs are ignored.
    }
}

function clearNativeHandoff() {
    clearTimeout(nativeHandoff?.timer);
    nativeHandoff = null;
}

export function abortSmartRouting(context = getStContext()) {
    ++runSeq;
    const run = activeRun;
    activeRun = null;
    if (run) run.controller.abort(new DOMException('Routing cancelled.', 'AbortError'));
    clearNativeHandoff();
    nativeScan = null;
    clearFallbackExtensionPrompts(context);
    if (run) setSmartRuntimeState({
        isRouting: false, lastStatus: 'aborted', lastTimestamp: Date.now(),
        lastDurationMs: Date.now() - run.started, lastError: 'Routing cancelled.',
    });
}

function ensureCurrentRun(run, context) {
    run.controller.signal.throwIfAborted();
    if (Date.now() >= run.deadline) throw new Error('Smart Lorebook timed out.');
    if (activeRun !== run || run.seq !== runSeq || !getSmartSettings().enabled || getChatId(context) !== run.chatId) {
        throw new DOMException('Routing cancelled.', 'AbortError');
    }
}

// ST 1.19 creates a fresh QUIET_PROMPT registry item immediately before its WI
// scan. A normal generation owns only the next entries-loaded event after
// that point. Never publish to the host-wide externalActivations map.
function prepareNativeHandoff(selectedEntries, context, run) {
    const entries = new Map(selectedEntries.map(entry => [entryIdentity(entry), entry]));
    nativeHandoff = {
        seq: run.seq, chatId: run.chatId, deadline: run.deadline,
        promptBeforeScan: context.extensionPrompts[NATIVE_SCAN_PROMPT],
        entries,
        timer: setTimeout(clearNativeHandoff, Math.max(0, run.deadline - Date.now())),
    };
    return 'native_scan';
}

function consumeNativeHandoff(payload, context) {
    const handoff = nativeHandoff;
    if (!handoff) return;
    const prompt = context.extensionPrompts[NATIVE_SCAN_PROMPT];
    if (!prompt?.scan || (prompt.depth !== undefined && prompt.depth !== 0)
        || (prompt.position !== undefined && prompt.position !== 0) || prompt === handoff.promptBeforeScan) return;
    clearNativeHandoff();
    if (handoff.seq !== runSeq || Date.now() >= handoff.deadline
        || handoff.chatId !== getChatId(context) || !getSmartSettings().enabled) return;

    const decorated = new Map();
    for (const list of [payload?.globalLore, payload?.characterLore, payload?.chatLore, payload?.personaLore]) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
            if (!entry || getEntryVisual(entry).triggerMode !== 'description') continue;
            const key = entryIdentity(entry);
            const selected = handoff.entries.get(key);
            if (!selected || decorated.has(key) || !sameScanEntry(entry, selected)) continue;
            entry.content = '@@activate\n' + entry.content;
            decorated.set(key, selected.hash);
        }
    }
    if (decorated.size) nativeScan = { seq: handoff.seq, chatId: handoff.chatId, decorated, accepted: new WeakSet() };
}

function sameScanEntry(raw, selected) {
    // Only plain, unchanged lore receives the transient native decorator.
    // The host already owns entries with an explicit content decorator.
    if (typeof raw.content !== 'string' || !raw.content.trim() || raw.content.startsWith('@@')) return false;
    const comparable = ({ hash, decorators, ...entry }) => entry;
    return JSON.stringify(comparable(raw)) === JSON.stringify(comparable(selected));
}

function restoreNativeScanEntries(args, context) {
    const scan = nativeScan;
    if (!scan || scan.seq !== runSeq || scan.chatId !== getChatId(context)) return;
    for (const entry of args?.sortedEntries || []) {
        const key = entryIdentity(entry);
        if (!scan.decorated.has(key) || !entry.decorators?.includes('@@activate')) continue;
        entry.decorators = entry.decorators.filter(decorator => decorator !== '@@activate');
        // Timing is keyed to the scan hash. Restore the undecorated hash before
        // ST writes Sticky/Cooldown, and leave subsequent recursion native.
        entry.hash = scan.decorated.get(key);
        scan.accepted.add(entry);
    }
    scan.decorated.clear();
}

function activateSelectedEntries(entries, chatLength, context, run) {
    ensureCurrentRun(run, context);
    if (!entries.length) return 'none';
    if (nativeHookSources.has(context?.eventSource) && context.extensionPrompts) {
        return prepareNativeHandoff(entries, context, run);
    }
    return activateViaFallbackPrompts(entries, chatLength, context, run);
}

export async function smartLorebookInterceptor(chat, _contextSize, _abort, type, options = null) {
    const context = options?.context || getStContext();
    clearFallbackExtensionPrompts(context);
    if (!isAllowedGenerationType(type, options) || activeRun) return;

    const settings = getSmartSettings();
    if (!settings.enabled) return;
    clearNativeHandoff();
    nativeScan = null;

    const started = Date.now();
    const run = { seq: ++runSeq, chatId: getChatId(context), started, deadline: started + settings.timeoutMs, controller: new AbortController() };
    activeRun = run;
    const { signal } = run.controller;
    const timer = setTimeout(() => {
        run.controller.abort(new Error('Smart Lorebook timed out after ' + Math.round(settings.timeoutMs / 1000) + 's.'));
    }, settings.timeoutMs);
    const genType = String(type || 'normal').trim().toLowerCase() || 'normal';
    const diagnostic = {
        lastTimestamp: started, lastActivatedIds: [], lastSelectedIds: [], lastError: '',
        lastCandidateCount: 0, lastCatalogTokens: 0, lastMessageCount: 0,
        lastMode: settings.connectionMode, lastModelLabel: '', lastGenerationType: genType, lastMethod: 'skipped',
    };
    setSmartRuntimeState({ ...diagnostic, isRouting: true });

    try {
        diagnostic.lastModelLabel = describeSmartConnection(settings, context).label;
        const { totalCount: chatLength, recent: rpMessages } = collectVisibleRpMessages(chat, settings.historyDepth, context);
        diagnostic.lastMessageCount = rpMessages.length;
        if (!rpMessages.length) {
            setSmartRuntimeState({ ...diagnostic, lastStatus: 'skipped', lastDurationMs: 0 });
            return;
        }

        const entries = await raceWithSignal(loadActiveSortedEntries(options?.getEntries), signal);
        ensureCurrentRun(run, context);
        const candidates = filterEligibleSmartEntries(entries, {
            generationType: genType, timedWorldInfo: context?.chatMetadata?.timedWorldInfo, chatLength, context,
        });
        diagnostic.lastCandidateCount = candidates.length;
        if (!candidates.length) {
            setSmartRuntimeState({ ...diagnostic, lastStatus: 'skipped', lastDurationMs: Date.now() - started });
            return;
        }
        const router = buildRouterMessages(rpMessages, candidates, settings);
        diagnostic.lastCatalogTokens = router.catalogTokens;
        const signature = buildSwipeCacheSignature(rpMessages, chatLength, context, candidates, settings, { label: diagnostic.lastModelLabel });
        const cache = getSmartRuntimeState().swipeCache;
        const reuse = genType === 'swipe' && settings.swipeBehavior === 'reuse' && cache?.signature === signature;
        let selected;
        if (reuse) {
            const wanted = new Set(cache.activatedRefs.map(entryIdentity));
            selected = candidates.filter(entry => wanted.has(entryIdentity(entry)));
        } else {
            selected = await requestRouterSelection(router, settings, context, signal, {
                sendRequest: options?.sendRequest || sendSmartAiRequest,
                timeoutMs: Math.max(1, run.deadline - Date.now()),
            });
        }
        const method = activateSelectedEntries(selected, chatLength, context, run);
        const chosenRefs = selected.map(diagnosticEntry);
        setSmartRuntimeState({
            ...diagnostic, lastStatus: 'ok', lastDurationMs: Date.now() - started,
            lastSelectedIds: chosenRefs, lastMethod: reuse ? 'swipe_cache' : method,
            swipeCache: { signature, activatedRefs: chosenRefs },
        });
    } catch (error) {
        if (activeRun !== run) return;
        if (error?.name !== 'AbortError') console.warn('[VisualLorebook] Smart Lorebook routing error:', error);
        clearNativeHandoff();
        clearFallbackExtensionPrompts(context);
        setSmartRuntimeState({
            ...diagnostic, lastStatus: error?.name === 'AbortError' ? 'aborted' : 'error',
            lastDurationMs: Date.now() - started, lastError: error?.message || 'Unknown Smart Lorebook routing error.',
        });
    } finally {
        clearTimeout(timer);
        if (activeRun === run) {
            activeRun = null;
            setSmartRuntimeState({ isRouting: false });
        }
    }
}

/**
 * Clears native keyword arrays in SillyTavern's transient loaded scan copies
 * whenever an entry is in `description` mode, ensuring unmigrated legacy books
 * never fire keyword matches regardless of whether Smart Lorebook is enabled.
 */
export function stripKeywordsFromLoadedLorebooks(payload) {
    if (!payload || typeof payload !== 'object') return;
    const lists = [payload.globalLore, payload.characterLore, payload.chatLore, payload.personaLore];
    for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
            if (!entry || typeof entry !== 'object') continue;
            if (getEntryVisual(entry).triggerMode === 'description') {
                entry.key = [];
                entry.keysecondary = [];
            }
        }
    }
}

export function installSmartLorebookHooks(context = getStContext()) {
    // Expose global generate_interceptor name referenced in manifest.json
    globalThis.visualLorebookSmartInterceptor = smartLorebookInterceptor;

    const es = context?.eventSource;
    const et = context?.eventTypes || context?.event_types;
    if (!es || !et || installedHookSources.has(es)) return;
    installedHookSources.add(es);

    if (!watchingSettings) {
        watchingSettings = true;
        let enabled = getSmartSettings().enabled;
        subscribeSmartState(({ settings }) => {
            const turnedOff = enabled && !settings.enabled;
            enabled = settings.enabled;
            if (turnedOff) {
                abortSmartRouting();
                setSmartRuntimeState({ swipeCache: null });
            }
        });
    }

    if (context.extensionPrompts && et.GENERATION_STARTED && et.WORLDINFO_ENTRIES_LOADED
        && et.WORLDINFO_SCAN_DONE && et.WORLD_INFO_ACTIVATED) {
        nativeHookSources.add(es);
        es.on(et.WORLDINFO_SCAN_DONE, args => restoreNativeScanEntries(args, getStContext() || context));
        es.on(et.WORLD_INFO_ACTIVATED, entries => {
            const scan = nativeScan;
            if (!scan || scan.seq !== runSeq || scan.chatId !== getChatId(getStContext() || context)) return;
            nativeScan = null;
            setSmartRuntimeState({ lastActivatedIds: entries.filter(entry => scan.accepted.has(entry)).map(diagnosticEntry) });
        });
    }

    if (et.WORLDINFO_ENTRIES_LOADED) {
        es.on(et.WORLDINFO_ENTRIES_LOADED, payload => {
            stripKeywordsFromLoadedLorebooks(payload);
            if (nativeHookSources.has(es)) consumeNativeHandoff(payload, getStContext() || context);
        });
    }
    for (const type of [et.GENERATION_STARTED, et.GENERATION_STOPPED, et.GENERATION_ENDED].filter(Boolean)) {
        es.on(type, () => abortSmartRouting(getStContext() || context));
    }
    if (et.CHAT_CHANGED) {
        es.on(et.CHAT_CHANGED, () => {
            abortSmartRouting(getStContext() || context);
            setSmartRuntimeState({ swipeCache: null, isRouting: false });
        });
    }
    for (const type of [et.WORLDINFO_UPDATED, et.WORLDINFO_SETTINGS_UPDATED].filter(Boolean)) {
        es.on(type, () => {
            if (activeRun || nativeHandoff) abortSmartRouting(getStContext() || context);
            setSmartRuntimeState({ swipeCache: null });
        });
    }
}
