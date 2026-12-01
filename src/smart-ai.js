/**
 * Unified AI transport used by both the Smart Lorebook router and the Entry
 * Editor's Description Summarizer.
 *
 * Supports two SillyTavern-native backends:
 *  - 'active': currently active main ST connection via `generateRaw`
 *  - 'profile': saved Connection Manager profile via `ConnectionManagerRequestService`
 */

import { DEFAULT_SUMMARIZE_PROMPT, getSmartSettings } from './smart-settings.js';

function getStContext() {
    try {
        return globalThis.SillyTavern?.getContext?.() || null;
    } catch {
        return null;
    }
}

export function listConnectionProfiles(context = getStContext()) {
    try {
        const disabled = context?.extensionSettings?.disabledExtensions;
        if (Array.isArray(disabled) && disabled.includes('connection-manager')) {
            return [];
        }
        const service = context?.ConnectionManagerRequestService;
        if (!service || typeof service.getSupportedProfiles !== 'function') {
            return [];
        }
        const profiles = service.getSupportedProfiles();
        if (!Array.isArray(profiles)) return [];
        return profiles
            .filter(p => p && typeof p === 'object' && p.id)
            .map(p => ({
                id: String(p.id),
                name: String(p.name || p.id),
                api: String(p.api || ''),
                model: String(p.model || ''),
                preset: String(p.preset || ''),
                proxy: String(p.proxy || ''),
            }))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    } catch {
        return [];
    }
}

export function describeSmartConnection(settings = getSmartSettings(), context = getStContext()) {
    if (settings.connectionMode === 'profile') {
        const profiles = listConnectionProfiles(context);
        const profile = profiles.find(p => p.id === settings.profileId) || null;
        if (!profile) {
            const disabled = Array.isArray(context?.extensionSettings?.disabledExtensions)
                && context.extensionSettings.disabledExtensions.includes('connection-manager');
            const label = disabled
                ? 'Connection Manager extension disabled'
                : (settings.profileId ? 'Selected profile missing' : 'No profile selected');
            return {
                mode: 'profile',
                ok: false,
                profileId: settings.profileId || '',
                profileName: '',
                api: '',
                model: '',
                label,
                shortLabel: label,
            };
        }
        const api = context?.CONNECT_API_MAP?.[profile.api];
        const model = api?.source ? resolveChatProfileModel(context, profile, api.source) : profile.model;
        const apiPart = [profile.api, model].filter(Boolean).join(' · ');
        return {
            mode: 'profile',
            ok: true,
            profileId: profile.id,
            profileName: profile.name,
            api: profile.api,
            model,
            label: apiPart ? `${profile.name} (${apiPart})` : profile.name,
            shortLabel: profile.name,
        };
    }

    const mainApi = String(context?.mainApi || '').trim();
    const hasGenerateRaw = typeof context?.generateRaw === 'function';
    const direct = supportsDirectActiveConnection(context);
    const model = mainApi === 'openai' ? context?.getChatCompletionModel?.() || '' : '';
    const apiDisplay = mainApi ? mainApi : 'default';
    return {
        mode: 'active',
        ok: direct || hasGenerateRaw,
        direct,
        profileId: '',
        profileName: '',
        api: apiDisplay,
        model,
        label: `Active ST (${[apiDisplay, model].filter(Boolean).join(' · ')})`,
        shortLabel: `Active ST (${apiDisplay})`,
    };
}

function resolveChatProfileModel(context, profile, source) {
    return String(profile.model || '').trim() || String(context.getChatCompletionModel?.({
        ...context.chatCompletionSettings,
        chat_completion_source: source,
    }) || '').trim();
}

async function sendProfileRequest(context, connection, messages, maxTokens, temperature, signal) {
    const service = context.ConnectionManagerRequestService;
    if (typeof service?.sendRequest !== 'function' || typeof service.getProfile !== 'function') {
        throw new Error('SillyTavern’s saved-profile request service is unavailable.');
    }
    const profile = service.getProfile(connection.profileId);
    const api = context.CONNECT_API_MAP?.[profile?.api];
    const custom = { stream: false, signal, extractData: true, includePreset: false, includeInstruct: false };

    if (api?.selected === 'openai' && api.source) {
        const model = resolveChatProfileModel(context, profile, api.source);
        if (!model) {
            throw new Error(`No model is configured for ${profile.api}. Save a Model in this Connection Profile or select one for ${profile.api} in SillyTavern.`);
        }
        const preset = profile.preset && context.getPresetManager?.('openai')?.getCompletionPresetByName(profile.preset);
        if (profile.preset && !preset) {
            throw new Error('The saved Chat Completion preset is missing. Update the Settings Preset in this Connection Profile.');
        }

        // Apply the saved preset with the profile's source before ST normalizes
        // model-specific fields. Reapplying it after the merge can restore them.
        const presetOverrides = {
            chat_completion_source: api.source, temperature, openai_max_tokens: maxTokens,
            reverse_proxy: '', proxy_password: '', stream_openai: false,
            enable_web_search: false, request_images: false, bias_preset_selected: '',
        };
        const profileUrl = profile['api-url'];
        if (api.source === 'custom' && profileUrl && profileUrl !== (preset?.custom_url || context.chatCompletionSettings?.custom_url)) {
            Object.assign(presetOverrides, { custom_include_headers: '', custom_include_body: '', custom_exclude_body: '' });
        }
        const payload = await context.ChatCompletionService.presetToGeneratePayload(preset || {}, presetOverrides, { model, messages });
        signal.throwIfAborted();

        // Connection Manager supplies the saved proxy, credentials and post-processing.
        const normalizedMessages = payload.messages;
        for (const key of ['messages', 'stream', 'chat_completion_source', 'reverse_proxy', 'proxy_password', 'custom_prompt_post_processing', 'stop', 'user_name', 'char_name', 'group_names']) {
            delete payload[key];
        }
        if (model === profile.model) delete payload.model;
        if (profileUrl) {
            for (const key of ['custom_url', 'vertexai_region', 'zai_endpoint', 'siliconflow_endpoint', 'minimax_endpoint', 'pollinations_endpoint']) {
                delete payload[key];
            }
        }
        // shared.js seeds max_tokens even when the provider uses max_completion_tokens.
        if (payload.max_completion_tokens !== undefined) payload.max_tokens = undefined;
        return service.sendRequest(profile.id, normalizedMessages, maxTokens, custom, payload);
    }

    if (api?.selected === 'textgenerationwebui' && api.type) {
        const override = { temperature };
        const preset = profile.preset && context.getPresetManager?.('textgenerationwebui')?.getCompletionPresetByName(profile.preset);
        if (profile.preset && !preset) {
            throw new Error('The saved Text Completion preset is missing. Update the Settings Preset in this Connection Profile.');
        }
        if (preset || (!profile.model && profile.exclude?.includes('model'))) {
            const { createTextGenGenerationData, getTextGenModel, setting_names } = await import('/scripts/textgen-settings.js');
            signal.throwIfAborted();
            const settings = { ...context.textCompletionSettings };
            if (preset) {
                for (const key of setting_names) {
                    if (Object.hasOwn(preset, key)) settings[key] = preset[key];
                }
            }
            Object.assign(settings, { type: api.type, temp: temperature, dynatemp: false, json_schema: {} });
            const model = profile.model || getTextGenModel(settings);
            if (preset) {
                const data = createTextGenGenerationData(settings, model, null, maxTokens);
                for (const key of ['prompt', 'api_type', 'api_server', 'stop', 'stopping_strings', 'stream']) delete data[key];
                Object.assign(override, data);
            }
            if (model && model !== profile.model) override.model = model;
        }
        signal.throwIfAborted();
        custom.includeInstruct = Boolean(profile.instruct);
        // ST only formats instruct templates and stopping sequences for message arrays.
        const prompt = custom.includeInstruct ? messages : messages.map(message => message.content).join('\n\n');
        return service.sendRequest(profile.id, prompt, maxTokens, custom, override);
    }

    throw new Error('This Connection Profile needs a supported Chat Completion or Text Completion API.');
}

function supportsDirectActiveConnection(context) {
    if (context?.mainApi === 'openai') {
        return Boolean(context.chatCompletionSettings && context.getChatCompletionModel
            && context.ChatCompletionService?.sendRequest);
    }
    return context?.mainApi === 'textgenerationwebui' && Boolean(context.textCompletionSettings
        && context.TextCompletionService?.sendRequest);
}

async function sendDirectActiveRequest(context, messages, maxTokens, temperature, signal) {
    if (context.mainApi === 'openai') {
        const { createGenerationParameters } = await import('/scripts/openai.js');
        signal.throwIfAborted();
        const settings = { ...context.chatCompletionSettings, openai_max_tokens: maxTokens, temp_openai: temperature,
            stream_openai: false, enable_web_search: false, request_images: false };
        const model = context.getChatCompletionModel(settings);
        const { generate_data } = await createGenerationParameters(settings, model, 'quiet', messages);
        signal.throwIfAborted();
        return context.ChatCompletionService.sendRequest({ ...generate_data, stream: false }, true, signal);
    }
    const { createTextGenGenerationData } = await import('/scripts/textgen-settings.js');
    signal.throwIfAborted();
    const settings = { ...context.textCompletionSettings, temp: temperature, dynatemp: false, json_schema: {} };
    const prompt = messages.map(message => message.content).join('\n\n');
    const data = createTextGenGenerationData(settings, null, prompt, maxTokens);
    return context.TextCompletionService.sendRequest({ ...data, stream: false }, true, signal);
}

export function redactAiError(message) {
    return message.replace(/https?:\/\/[^\s<>"']+/gi, '[URL]')
        .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, '$1 [redacted]')
        .replace(/\b((?:api[-_ ]?key|(?:access|refresh|auth)[-_ ]?token|proxy[-_ ]?password|password|authorization|(?:client[-_ ]?)?secret)\b["']?\s*(?:(?:provided\s*)?[:=]\s*|\s+))(["'][^"']*["']|[^\s,;]+)/gi,
            (match, label, value) => /^(?:is|was|not|missing|required|invalid|rejected|expired|provided|configured|for|must)$/i.test(value) ? match : `${label}[redacted]`)
        .replace(/\b(?:sk|rk|pk|ghp|xox[baprs])[-_][\w-]{6,}|\b[\w+/=-]{28,}\b/g, '[redacted]')
        .replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim().slice(0, 500);
}

function getErrorDetail(data) {
    if (typeof data === 'string') {
        try { return getErrorDetail(JSON.parse(data)); } catch { return data.trim().startsWith('<') ? '' : data; }
    }
    return data?.error?.message || data?.message || (typeof data?.error === 'string' ? data.error : '');
}

export async function describeAiError(error, connection) {
    const messages = [];
    const visited = new Set();
    const add = value => {
        if (typeof value !== 'string') return;
        const message = redactAiError(value);
        if (message && !messages.includes(message)) messages.push(message);
    };
    const causes = [];
    for (let cause = error; cause && !visited.has(cause) && causes.length < 8; cause = cause.cause) {
        visited.add(cause);
        causes.unshift(cause);
    }
    for (const cause of causes) {
        const response = cause.response;
        const body = response?.data ?? response?.body ?? cause.data ?? cause.body ?? response;
        const status = response?.status ?? cause.status ?? body?.status;
        if (Number.isInteger(Number(status)) && status >= 400 && status <= 599) {
            const statusText = response?.statusText || cause.statusText;
            add(`HTTP ${status}${statusText ? ` ${statusText}` : ''}`);
        }
        if (typeof Response !== 'undefined' && response instanceof Response) {
            if (response.headers.get('content-type')?.includes('json')) {
                try { add(getErrorDetail(await response.clone().json())); } catch { /* Body may already be consumed. */ }
            }
        } else {
            add(getErrorDetail(body?.response ?? body));
        }
        add(typeof cause === 'string' ? cause : cause.error?.message || cause.message);
    }
    const details = messages.filter(message => !/^(API request failed|Response not OK|Bad Request)$/i.test(message));
    const generic = messages.some(message => /^(Response not OK|Bad Request)$/i.test(message));
    if (connection?.mode === 'profile' && generic && details.length === 0) {
        const target = [connection.api, connection.model].filter(Boolean).join(' · ');
        return `${messages.find(message => /^Bad Request$/i.test(message)) || 'The request was rejected'}${target ? ` (${redactAiError(target)})` : ''}. Check this profile’s model, API credential, and endpoint in SillyTavern. Its server console may have the provider’s full error.`;
    }
    return (details.length ? details : messages).join(' · ').slice(0, 750) || 'Unknown AI request error.';
}

export function stripThinking(value) {
    return String(value ?? '').replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi, '').trim();
}

function makeAbortError(message = 'Request aborted') {
    const err = new Error(message);
    err.name = 'AbortError';
    return err;
}

function extractResponseText(response) {
    if (typeof response === 'string') return response;
    if (!response || typeof response !== 'object') return '';
    if (typeof response.content === 'string') return response.content;
    if (typeof response.text === 'string') return response.text;
    const choiceText = response.choices?.[0]?.message?.content ?? response.choices?.[0]?.text;
    if (typeof choiceText === 'string') return choiceText;
    return '';
}

export async function sendSmartAiRequest({
    systemPrompt = '',
    userPrompt = '',
    maxTokens,
    temperature,
    timeoutMs,
    signal,
    allowLegacy = true,
    settings = getSmartSettings(),
    context = getStContext(),
} = {}) {
    if (!context) {
        throw new Error('SillyTavern context is not available.');
    }

    const tokenLimit = Math.floor(Number(maxTokens));
    const effectiveMaxTokens = Number.isSafeInteger(tokenLimit) && tokenLimit > 0 ? tokenLimit : settings.maxTokens;
    const effectiveTemp = Number.isFinite(Number(temperature)) ? Number(temperature) : settings.temperature;
    const effectiveTimeout = Number.isFinite(Number(timeoutMs)) ? Number(timeoutMs) : settings.timeoutMs;
    const connectionInfo = describeSmartConnection(settings, context);

    const controller = new AbortController();
    let timedOut = false;
    let timer = null;

    const onExternalAbort = () => controller.abort(signal?.reason || makeAbortError('Request aborted'));
    if (signal) {
        if (signal.aborted) {
            throw makeAbortError('Request aborted');
        }
        signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    if (effectiveTimeout > 0) {
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort(makeAbortError(`AI request timed out after ${Math.round(effectiveTimeout / 1000)}s.`));
        }, effectiveTimeout);
    }

    const startedAt = Date.now();

    try {
        let rawResponse;
        const messages = [];
        if (typeof userPrompt !== 'string' || !userPrompt.trim()) throw new Error('The AI request needs a user prompt.');
        if (typeof systemPrompt === 'string' && systemPrompt.trim()) messages.push({ role: 'system', content: systemPrompt });
        messages.push({ role: 'user', content: userPrompt });

        if (settings.connectionMode === 'profile') {
            if (!connectionInfo.ok || !settings.profileId) {
                throw new Error(connectionInfo.label || 'Selected connection profile is unavailable.');
            }
            rawResponse = await raceWithSignal(
                sendProfileRequest(context, connectionInfo, messages, effectiveMaxTokens, effectiveTemp, controller.signal),
                controller.signal,
            );
        } else if (connectionInfo.direct) {
            rawResponse = await raceWithSignal(
                sendDirectActiveRequest(context, messages, effectiveMaxTokens, effectiveTemp, controller.signal),
                controller.signal,
            );
        } else {
            if (!allowLegacy) {
                throw new Error('Programmatic routing requires Active ST Chat Completion, Active ST Text Completion, or a supported saved Connection Profile.');
            }
            if (typeof context.generateRaw !== 'function') {
                throw new Error('SillyTavern active connection (generateRaw) is unavailable.');
            }

            // Omitting responseLength avoids ST's shared TempResponseLength slot.
            // Break literal macro delimiters before the legacy prompt builder.
            const literal = value => value.replace(/\{\{/g, '&#123;&#123;');
            const requestPromise = context.generateRaw({
                prompt: literal(userPrompt),
                systemPrompt: literal(messages.find(message => message.role === 'system')?.content || ''),
                instructOverride: false,
                quietToLoud: false,
                trimNames: false,
            });

            rawResponse = await raceWithSignal(requestPromise, controller.signal);
        }

        const text = extractResponseText(rawResponse).trim();
        if (!text || !stripThinking(text)) {
            const reasoned = Boolean(rawResponse?.reasoning || /<think\b/i.test(text));
            throw new Error(reasoned
                ? 'The model returned reasoning without a final answer. Increase the output allowance or choose a model that returns a final reply.'
                : 'The AI endpoint returned an empty response. A reasoning model may have used its output allowance before answering.');
        }

        return {
            text,
            durationMs: Date.now() - startedAt,
            mode: settings.connectionMode,
            label: connectionInfo.label,
        };
    } catch (error) {
        if (timedOut) {
            const timeoutError = new Error(`AI request timed out after ${Math.round(effectiveTimeout / 1000)}s.`);
            timeoutError.code = 'TIMEOUT';
            throw timeoutError;
        }
        if (controller.signal.aborted && error?.name !== 'AbortError') {
            throw makeAbortError();
        }
        if (error?.name === 'AbortError') throw error;
        const message = await raceWithSignal(describeAiError(error, connectionInfo), controller.signal);
        throw new Error(message);
    } finally {
        if (timer) clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
}

export function raceWithSignal(promise, signal) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
        const onAbort = () => {
            reject(signal.reason instanceof Error ? signal.reason : makeAbortError());
        };
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
        Promise.resolve(promise).then(
            value => {
                signal.removeEventListener('abort', onAbort);
                resolve(value);
            },
            err => {
                signal.removeEventListener('abort', onAbort);
                reject(err);
            },
        );
    });
}

export async function testSmartConnection({ signal, settings = getSmartSettings(), context = getStContext() } = {}) {
    const result = await sendSmartAiRequest({
        systemPrompt: 'Connection diagnostic. Reply briefly with "OK".',
        userPrompt: 'Respond with OK.',
        maxTokens: 512,
        temperature: 0,
        timeoutMs: settings.timeoutMs,
        signal,
        settings,
        context,
    });
    const reply = stripThinking(result.text);
    if (/<think\b/i.test(reply)) throw new Error('The model did not finish reasoning and return a diagnostic reply. Try another model.');
    return {
        ok: /^ok[.!]?$/i.test(reply),
        text: result.text,
        durationMs: result.durationMs,
        label: result.label,
    };
}

export function cleanSummaryOutput(raw) {
    if (typeof raw !== 'string') return '';
    let text = stripThinking(raw);
    // An unfinished thought has no final summary.
    if (/<think\b/i.test(text)) return '';
    // Strip markdown code fences if the model wrapped the prose.
    text = text.replace(/^```[\w-]*\s*/i, '').replace(/```$/i, '').trim();
    // Strip common LLM labels.
    text = text.replace(/^(?:(?:here(?:'s|’s| is)\s+(?:(?:a|the)\s+)?(?:concise\s+)?(?:trigger\s+)?(?:summary|description))|summary|description|trigger\s*description)\s*:\s*/i, '').trim();
    // Strip balanced outer quotation marks.
    if (text.length > 1 && ({ '"': '"', "'": "'", '“': '”', '‘': '’' })[text[0]] === text.at(-1)) {
        text = text.slice(1, -1).trim();
    }
    return text.replace(/\s+/g, ' ').trim();
}

export async function summarizeEntryDescription({
    title = '',
    content = '',
    currentDescription = '',
    signal,
    settings = getSmartSettings(),
    context = getStContext(),
} = {}) {
    const cleanContent = String(content || '').trim();
    if (!cleanContent) {
        throw new Error('Add some Lore Content first before generating a description.');
    }

    const cleanTitle = String(title || '').trim() || 'Untitled entry';
    const userLines = [
        `Entry Title: ${cleanTitle}`,
        'Lore Content:',
        cleanContent,
    ];
    if (String(currentDescription || '').trim()) {
        userLines.push('', `Existing Description (for reference): ${String(currentDescription).trim()}`);
    }

    const response = await sendSmartAiRequest({
        systemPrompt: settings.summarizePrompt || DEFAULT_SUMMARIZE_PROMPT,
        userPrompt: userLines.join('\n'),
        maxTokens: 288,
        temperature: 0.2,
        timeoutMs: Math.max(settings.timeoutMs, 15000),
        signal,
        settings,
        context,
    });

    const cleaned = cleanSummaryOutput(response.text);
    if (!cleaned) {
        throw new Error('The AI returned an empty summary.');
    }

    return {
        description: cleaned,
        durationMs: response.durationMs,
        label: response.label,
    };
}
