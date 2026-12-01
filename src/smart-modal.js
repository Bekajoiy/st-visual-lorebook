/**
 * Standalone Smart Lorebook Configuration Modal & Floating Chat Access Button.
 *
 * Accessible both from inside Codex ("Configure Smart Lorebook…") and from the
 * main SillyTavern chat screen via a floating quick-access button without opening
 * the full Codex overlay.
 */

import { escapeHtml } from './store.js';
import { createModal } from './editor.js';
import { describeSmartConnection, listConnectionProfiles, testSmartConnection } from './smart-ai.js';
import {
    DEFAULT_ROUTER_PROMPT,
    DEFAULT_SUMMARIZE_PROMPT,
    getSmartFabPosition,
    getSmartRuntimeState,
    getSmartSettings,
    resetSmartSettingsPrompt,
    saveSmartFabPosition,
    subscribeSmartState,
    updateSmartSettings,
} from './smart-settings.js';

let activeSmartModal = null;
let fabButton = null;
let fabUnsubscribe = null;
let fabDragListeners = null;
const LARGE_CATALOG_TOKENS = 12000;
const FAB_EDGE_PADDING = 8;
const FAB_DRAG_THRESHOLD = 6;

function formatTimestamp(ts) {
    if (!ts) return 'Never';
    try {
        return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
        return 'Recently';
    }
}

function formatMethodLabel(method) {
    switch (method) {
        case 'native_scan': return 'Native World Info scan';
        case 'extension_prompt': return 'Extension Prompt Fallback';
        case 'swipe_cache': return 'Swipe Cache Reuse';
        case 'programmatic': return 'Companion extension';
        case 'skipped': return 'Skipped (0 candidates)';
        default: return 'None';
    }
}

function formatStatusBadge(runtime) {
    if (runtime.isRouting) return { cls: 'is-routing', label: 'Routing…' };
    switch (runtime.lastStatus) {
        case 'ok': return { cls: 'is-ok', label: 'Active' };
        case 'skipped': return { cls: 'is-idle', label: 'Skipped (0 eligible)' };
        case 'aborted': return { cls: 'is-warn', label: 'Cancelled' };
        case 'error': return { cls: 'is-error', label: 'Error' };
        default: return { cls: 'is-idle', label: 'Idle' };
    }
}

export function openSmartLorebookModal() {
    if (activeSmartModal && activeSmartModal.isConnected) {
        const dialog = activeSmartModal.querySelector('.st-codex-modal');
        dialog?.querySelector('button, input, select, textarea')?.focus();
        return activeSmartModal;
    }

    const testAbort = { current: null };
    let connectionTestError = null;
    let unsub = null;

    const modal = createModal({
        title: 'Smart Lorebook',
        className: 'st-codex-smart-modal',
        body: `
            <div class="st-codex-sm-tabs" role="tablist" aria-label="Smart Lorebook settings sections">
                <button type="button" class="st-codex-sm-tab" role="tab" id="st-codex-sm-tab-general"
                        aria-selected="true" aria-controls="st-codex-sm-panel-general" data-sm-tab="general">
                    General
                </button>
                <button type="button" class="st-codex-sm-tab" role="tab" id="st-codex-sm-tab-connection"
                        aria-selected="false" aria-controls="st-codex-sm-panel-connection" data-sm-tab="connection">
                    AI Connection
                </button>
                <button type="button" class="st-codex-sm-tab" role="tab" id="st-codex-sm-tab-diagnostics"
                        aria-selected="false" aria-controls="st-codex-sm-panel-diagnostics" data-sm-tab="diagnostics">
                    Prompt &amp; Diagnostics
                </button>
            </div>

            <div class="st-codex-modal-body st-codex-sm-body">
                <section class="st-codex-sm-pane" role="tabpanel" id="st-codex-sm-panel-general"
                         aria-labelledby="st-codex-sm-tab-general" data-sm-pane="general">
                    <label class="st-codex-sm-toggle-row" for="st-codex-sm-enabled">
                        <div>
                            <div class="st-codex-sm-row-title">Enable Smart Lorebook Routing</div>
                        <div class="st-codex-hint">Off stops AI routing. Description entries stay out of keyword matching. Native Constant, Sticky, decorators and Vectors can still apply.</div>
                        </div>
                        <input class="st-codex-checkbox st-codex-sm-checkbox" type="checkbox" id="st-codex-sm-enabled" />
                    </label>
                    <label class="st-codex-sm-toggle-row" for="st-codex-sm-show-fab">
                        <div>
                            <div class="st-codex-sm-row-title">Show floating Smart Lore button on chat</div>
                            <div class="st-codex-hint">Hide the draggable chat-screen button if you prefer opening Smart Lorebook from Codex or Extensions Settings.</div>
                        </div>
                        <input class="st-codex-checkbox st-codex-sm-checkbox" type="checkbox" id="st-codex-sm-show-fab" />
                    </label>

                    <div class="st-codex-sm-grid">
                        <div class="st-codex-field">
                            <label class="st-codex-label" for="st-codex-sm-depth">RP History Depth (messages)</label>
                            <input class="st-codex-input" id="st-codex-sm-depth" type="number" min="1" max="50" step="1" />
                            <span class="st-codex-hint">Only visible RP chat messages are sent; extension prompts are excluded.</span>
                        </div>
                        <div class="st-codex-field">
                            <label class="st-codex-label" for="st-codex-sm-swipe">Swipe Behavior</label>
                            <select class="st-codex-select" id="st-codex-sm-swipe">
                                <option value="reuse">Reuse last selection on Swipe</option>
                                <option value="reevaluate">Re-evaluate Smart Lorebook on Swipe</option>
                            </select>
                            <span class="st-codex-hint">Reuse keeps swipe comparisons fast and consistent; Re-evaluate re-runs the router per swipe.</span>
                        </div>
                    </div>

                    <div class="st-codex-sm-grid st-codex-sm-grid-3">
                        <div class="st-codex-field">
                            <label class="st-codex-label" for="st-codex-sm-timeout">Timeout (seconds)</label>
                            <input class="st-codex-input" id="st-codex-sm-timeout" type="number" min="2" max="60" step="1" />
                        </div>
                        <div class="st-codex-field">
                            <label class="st-codex-label" for="st-codex-sm-max-tokens">Max Router Tokens</label>
                            <input class="st-codex-input" id="st-codex-sm-max-tokens" type="number" min="64" max="2048" step="16" />
                        </div>
                        <div class="st-codex-field">
                            <label class="st-codex-label" for="st-codex-sm-temp">Temperature</label>
                            <input class="st-codex-input" id="st-codex-sm-temp" type="number" min="0" max="1" step="0.05" />
                        </div>
                    </div>
                </section>

                <section class="st-codex-sm-pane" role="tabpanel" id="st-codex-sm-panel-connection"
                         aria-labelledby="st-codex-sm-tab-connection" data-sm-pane="connection" hidden>
                    <p class="st-codex-sm-lead">This AI connection is shared by both the Smart Lorebook router and the Entry Editor's Summarize button.</p>

                    <div class="st-codex-field">
                        <label class="st-codex-label" for="st-codex-sm-conn-mode">Backend Connection</label>
                        <select class="st-codex-select" id="st-codex-sm-conn-mode">
                            <option value="active">Active ST connection (current API)</option>
                            <option value="profile">Saved Connection Profile (ConnectionManagerRequestService)</option>
                        </select>
                        <span class="st-codex-hint" id="st-codex-sm-active-note"></span>
                    </div>

                    <div class="st-codex-field" id="st-codex-sm-profile-wrap">
                        <label class="st-codex-label" for="st-codex-sm-profile">Connection Profile</label>
                        <div class="st-codex-sm-profile-row">
                            <select class="st-codex-select" id="st-codex-sm-profile"></select>
                            <button type="button" class="st-codex-btn st-codex-btn-ghost" id="st-codex-sm-refresh-profiles" title="Refresh connection profiles">
                                <i class="fa-solid fa-rotate"></i>
                                <span>Refresh</span>
                            </button>
                        </div>
                        <span class="st-codex-hint" id="st-codex-sm-profile-hint"></span>
                    </div>

                    <div class="st-codex-sm-conn-box">
                        <div class="st-codex-sm-conn-meta">
                            <span class="st-codex-label">Resolved Endpoint</span>
                            <div class="st-codex-sm-conn-value" id="st-codex-sm-conn-summary"></div>
                        </div>
                        <button type="button" class="st-codex-btn st-codex-btn-ghost" id="st-codex-sm-test-conn">
                            <i class="fa-solid fa-plug" aria-hidden="true"></i>
                            <span>Test Connection</span>
                        </button>
                    </div>
                    <div class="st-codex-sm-status-msg" id="st-codex-sm-test-status" role="status" aria-live="polite" hidden></div>
                </section>

                <section class="st-codex-sm-pane" role="tabpanel" id="st-codex-sm-panel-diagnostics"
                         aria-labelledby="st-codex-sm-tab-diagnostics" data-sm-pane="diagnostics" hidden>
                    <div class="st-codex-field">
                        <div class="st-codex-sm-prompt-head">
                            <label class="st-codex-label" for="st-codex-sm-prompt">Router System Prompt</label>
                            <button type="button" class="st-codex-btn st-codex-btn-ghost st-codex-sm-reset-btn" id="st-codex-sm-reset-prompt">
                                Reset to Default
                            </button>
                        </div>
                        <textarea class="st-codex-textarea st-codex-sm-prompt-textarea" id="st-codex-sm-prompt" rows="7"></textarea>
                        <span class="st-codex-hint">Must preserve strict separation of &lt;chat_messages&gt; and &lt;lorebook_catalog&gt; and return strict JSON {"ids": [...]}.</span>
                    </div>
                    <div class="st-codex-field">
                        <div class="st-codex-sm-prompt-head">
                            <label class="st-codex-label" for="st-codex-sm-summary-prompt">Summarize System Prompt</label>
                            <button type="button" class="st-codex-btn st-codex-btn-ghost st-codex-btn-sm" id="st-codex-sm-reset-summary">Reset to Default</button>
                        </div>
                        <textarea class="st-codex-textarea st-codex-sm-prompt-textarea" id="st-codex-sm-summary-prompt" rows="4"></textarea>
                    </div>

                    <div class="st-codex-sm-diag-panel" id="st-codex-sm-diagnostics"></div>
                </section>
            </div>
        `,
        footer: `
            <div class="st-codex-modal-foot">
                <div class="st-codex-hint st-codex-sm-foot-note" id="st-codex-sm-foot-status"></div>
                <button class="st-codex-btn st-codex-btn-primary" type="button" id="st-codex-sm-done">Done</button>
            </div>
        `,
        onClose: () => {
            testAbort.current?.abort();
            unsub?.();
            if (activeSmartModal === modal) activeSmartModal = null;
        },
    });

    activeSmartModal = modal;
    const root = modal.querySelector('.st-codex-modal');
    const $ = sel => root.querySelector(sel);

    const setActiveTab = tabName => {
        for (const tab of root.querySelectorAll('.st-codex-sm-tab')) {
            const active = tab.dataset.smTab === tabName;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
        }
        for (const pane of root.querySelectorAll('.st-codex-sm-pane')) {
            pane.hidden = pane.dataset.smPane !== tabName;
        }
    };

    const tabs = [...root.querySelectorAll('.st-codex-sm-tab')];
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => setActiveTab(tab.dataset.smTab));
        tab.addEventListener('keydown', event => {
            const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
                Home: 0, End: tabs.length - 1 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            setActiveTab(tabs[next].dataset.smTab);
            tabs[next].focus();
        });
    }
    setActiveTab('general');
    tabs[0].focus({ preventScroll: true });

    const populateProfiles = selectedId => {
        const select = $('#st-codex-sm-profile');
        const hint = $('#st-codex-sm-profile-hint');
        const profiles = listConnectionProfiles();
        select.innerHTML = '';

        if (!profiles.length) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = 'No Connection Manager profiles found';
            select.appendChild(opt);
            select.disabled = true;
            hint.textContent = 'Create a profile in SillyTavern Connection Manager, or use Active ST connection.';
            return;
        }

        select.disabled = false;
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Select a connection profile…';
        select.appendChild(placeholder);

        for (const profile of profiles) {
            const opt = document.createElement('option');
            opt.value = profile.id;
            const detail = [profile.api, profile.model].filter(Boolean).join(' · ');
            opt.textContent = detail ? `${profile.name} (${detail})` : profile.name;
            select.appendChild(opt);
        }

        select.value = profiles.some(p => p.id === selectedId) ? selectedId : '';
        hint.textContent = select.value
            ? 'Selected profile will be called cleanly without touching your main chat API.'
            : 'Choose a saved Connection Profile from the list.';
    };

    const renderDiagnostics = (runtime, connection) => {
        const box = $('#st-codex-sm-diagnostics');
        const badge = formatStatusBadge(runtime);
        const activatedHtml = runtime.lastActivatedIds.length
            ? `<ul class="st-codex-sm-diag-list">${runtime.lastActivatedIds.map(item =>
                `<li><strong>${escapeHtml(item.title)}</strong> <span class="st-codex-hint">(${escapeHtml(item.world || 'book')} · #${escapeHtml(item.uid)})</span></li>`
            ).join('')}</ul>`
            : '<span class="st-codex-hint">World Info has not reported any selected entries as accepted.</span>';
        const selectedHtml = runtime.lastSelectedIds.length
            ? `<ul class="st-codex-sm-diag-list">${runtime.lastSelectedIds.map(item =>
                `<li>${escapeHtml(item.title)} <span class="st-codex-hint">(${escapeHtml(item.world || 'book')} · #${escapeHtml(item.uid)})</span></li>`
            ).join('')}</ul>` : '<span class="st-codex-hint">No entries selected.</span>';

        const errHtml = runtime.lastError
            ? `<div class="st-codex-sm-error-box">${escapeHtml(runtime.lastError)}</div>`
            : '';
        const testErrorHtml = connectionTestError?.connection === JSON.stringify(connection)
            ? `<div class="st-codex-sm-error-box">Connection test failed. ${escapeHtml(connectionTestError.message)}</div>`
            : '';

        box.innerHTML = `
            <div class="st-codex-sm-diag-head">
                <span class="st-codex-label">Last Run Diagnostics</span>
                <span class="st-codex-sm-diag-badge ${badge.cls}">${escapeHtml(badge.label)}</span>
            </div>
            ${errHtml}
            ${testErrorHtml}
            <div class="st-codex-sm-diag-grid">
                <div><span>Last run</span><strong>${escapeHtml(formatTimestamp(runtime.lastTimestamp))}</strong></div>
                <div><span>Latency</span><strong>${runtime.lastDurationMs !== null ? `${runtime.lastDurationMs} ms` : '—'}</strong></div>
                <div><span>Turn type</span><strong>${escapeHtml(runtime.lastGenerationType || '—')}</strong></div>
                <div><span>RP messages</span><strong>${runtime.lastMessageCount}</strong></div>
                <div><span>Candidates</span><strong>${runtime.lastCandidateCount}</strong></div>
                <div><span>Estimated catalog tokens</span><strong>${runtime.lastCatalogTokens.toLocaleString()}</strong></div>
                <div><span>Method</span><strong>${escapeHtml(formatMethodLabel(runtime.lastMethod))}</strong></div>
            </div>
            ${runtime.lastCatalogTokens >= LARGE_CATALOG_TOKENS ? '<p class="st-codex-hint" role="status">Large catalog. All eligible descriptions are sent, which may increase latency or exceed the model context window.</p>' : ''}
            <div class="st-codex-sm-diag-activated">
                <span class="st-codex-label">Router selected (${runtime.lastSelectedIds.length})</span>
                ${selectedHtml}
            </div>
            <div class="st-codex-sm-diag-activated">
                <span class="st-codex-label">Accepted by World Info (${runtime.lastActivatedIds.length})</span>
                ${activatedHtml}
            </div>
        `;
    };

    const syncFromState = () => {
        const s = getSmartSettings();
        const r = getSmartRuntimeState();
        const conn = describeSmartConnection(s);

        $('#st-codex-sm-enabled').checked = s.enabled;
        $('#st-codex-sm-show-fab').checked = s.showFloatingButton;
        if (document.activeElement !== $('#st-codex-sm-depth')) $('#st-codex-sm-depth').value = String(s.historyDepth);
        $('#st-codex-sm-swipe').value = s.swipeBehavior;
        if (document.activeElement !== $('#st-codex-sm-timeout')) $('#st-codex-sm-timeout').value = String(Math.round(s.timeoutMs / 1000));
        if (document.activeElement !== $('#st-codex-sm-max-tokens')) $('#st-codex-sm-max-tokens').value = String(s.maxTokens);
        if (document.activeElement !== $('#st-codex-sm-temp')) $('#st-codex-sm-temp').value = String(s.temperature);

        $('#st-codex-sm-conn-mode').value = s.connectionMode;
        $('#st-codex-sm-profile-wrap').hidden = s.connectionMode !== 'profile';
        populateProfiles(s.profileId);

        const summary = $('#st-codex-sm-conn-summary');
        summary.textContent = conn.label;
        summary.classList.toggle('is-invalid', !conn.ok);
        const activeNote = $('#st-codex-sm-active-note');
        activeNote.textContent = s.connectionMode === 'profile'
            ? 'Uses the saved profile’s API and preset. If the profile omits its model, Codex uses the model configured for that provider.'
            : conn.direct
            ? 'This backend supports per-request settings and cancellation. Some models ignore sampling settings.'
            : 'This backend uses SillyTavern’s current temperature and response length. Cancel closes Codex’s wait, while the backend may continue. For per-request settings and cancellation, choose a Connection Profile.';

        if (document.activeElement !== $('#st-codex-sm-prompt')) {
            $('#st-codex-sm-prompt').value = s.routerPrompt;
        }
        if (document.activeElement !== $('#st-codex-sm-summary-prompt')) {
            $('#st-codex-sm-summary-prompt').value = s.summarizePrompt;
        }

        renderDiagnostics(r, conn);
        $('#st-codex-sm-foot-status').textContent = s.enabled
            ? `Smart Lorebook ON · ${conn.shortLabel}`
            : `Smart Lorebook OFF · ${conn.shortLabel}`;
    };

    $('#st-codex-sm-enabled').addEventListener('change', event => {
        updateSmartSettings({ enabled: event.target.checked });
    });
    $('#st-codex-sm-show-fab').addEventListener('change', event => {
        updateSmartSettings({ showFloatingButton: event.target.checked });
    });
    $('#st-codex-sm-depth').addEventListener('change', event => {
        updateSmartSettings({ historyDepth: Number(event.target.value) });
    });
    $('#st-codex-sm-swipe').addEventListener('change', event => {
        updateSmartSettings({ swipeBehavior: event.target.value });
    });
    $('#st-codex-sm-timeout').addEventListener('change', event => {
        const seconds = Number(event.target.value);
        updateSmartSettings({ timeoutMs: Number.isFinite(seconds) ? seconds * 1000 : 10000 });
    });
    $('#st-codex-sm-max-tokens').addEventListener('change', event => {
        updateSmartSettings({ maxTokens: Number(event.target.value) });
    });
    $('#st-codex-sm-temp').addEventListener('change', event => {
        updateSmartSettings({ temperature: Number(event.target.value) });
    });

    $('#st-codex-sm-conn-mode').addEventListener('change', event => {
        testAbort.current?.abort();
        connectionTestError = null;
        const mode = event.target.value;
        updateSmartSettings({ connectionMode: mode });
        $('#st-codex-sm-test-status').hidden = true;
    });
    $('#st-codex-sm-profile').addEventListener('change', event => {
        testAbort.current?.abort();
        connectionTestError = null;
        updateSmartSettings({ profileId: event.target.value });
        $('#st-codex-sm-test-status').hidden = true;
    });
    $('#st-codex-sm-refresh-profiles').addEventListener('click', () => {
        const current = getSmartSettings();
        populateProfiles(current.profileId);
        syncFromState();
    });

    $('#st-codex-sm-test-conn').addEventListener('click', async () => {
        const btn = $('#st-codex-sm-test-conn');
        const statusEl = $('#st-codex-sm-test-status');
        testAbort.current?.abort();
        const controller = new AbortController();
        testAbort.current = controller;
        const settings = getSmartSettings();
        const resolvedConnection = describeSmartConnection(settings);
        const connection = JSON.stringify(resolvedConnection);
        const isCurrent = () => !controller.signal.aborted && root.isConnected
            && connection === JSON.stringify(describeSmartConnection(getSmartSettings()));

        btn.disabled = true;
        btn.querySelector('span').textContent = 'Testing…';
        statusEl.hidden = false;
        statusEl.className = 'st-codex-sm-status-msg';
        statusEl.textContent = 'Sending test request…';
        connectionTestError = null;
        renderDiagnostics(getSmartRuntimeState(), resolvedConnection);

        try {
            const res = await testSmartConnection({ settings, signal: controller.signal });
            if (!isCurrent()) { statusEl.hidden = true; return; }
            statusEl.className = `st-codex-sm-status-msg ${res.ok ? 'is-ok' : 'is-error'}`;
            statusEl.textContent = res.ok ? `Connected via ${res.label} (${res.durationMs} ms).`
                : `The endpoint replied, but the model did not return the expected diagnostic response from ${res.label}.`;
        } catch (error) {
            if (!isCurrent()) { statusEl.hidden = true; return; }
            const message = error?.message || 'Unknown error';
            statusEl.className = 'st-codex-sm-status-msg is-error';
            statusEl.textContent = `Connection failed: ${message}`;
            connectionTestError = { connection, message };
            renderDiagnostics(getSmartRuntimeState(), resolvedConnection);
        } finally {
            if (testAbort.current === controller) testAbort.current = null;
            if (root.isConnected) {
                btn.disabled = false;
                btn.querySelector('span').textContent = 'Test Connection';
            }
        }
    });

    $('#st-codex-sm-prompt').addEventListener('change', event => {
        const text = event.target.value.trim();
        updateSmartSettings({ routerPrompt: text || DEFAULT_ROUTER_PROMPT });
    });
    $('#st-codex-sm-reset-prompt').addEventListener('click', () => {
        resetSmartSettingsPrompt();
        $('#st-codex-sm-prompt').value = DEFAULT_ROUTER_PROMPT;
    });
    $('#st-codex-sm-summary-prompt').addEventListener('change', event => {
        updateSmartSettings({ summarizePrompt: event.target.value.trim() || DEFAULT_SUMMARIZE_PROMPT });
    });
    $('#st-codex-sm-reset-summary').addEventListener('click', () => {
        updateSmartSettings({ summarizePrompt: DEFAULT_SUMMARIZE_PROMPT });
        $('#st-codex-sm-summary-prompt').value = DEFAULT_SUMMARIZE_PROMPT;
    });

    $('#st-codex-sm-done').addEventListener('click', () => modal.__close());

    syncFromState();
    unsub = subscribeSmartState(() => syncFromState());

    return modal;
}

function updateFloatingButtonState() {
    if (!fabButton) return;
    const settings = getSmartSettings();
    const runtime = getSmartRuntimeState();
    const conn = describeSmartConnection(settings);

    fabButton.hidden = !settings.showFloatingButton;
    fabButton.classList.toggle('is-enabled', settings.enabled);
    fabButton.classList.toggle('is-routing', runtime.isRouting);
    fabButton.classList.toggle('is-error', settings.enabled && runtime.lastStatus === 'error');

    let stateText = settings.enabled ? `On (${conn.shortLabel})` : 'Off';
    if (runtime.isRouting) stateText = 'Routing…';
    else if (settings.enabled && runtime.lastStatus === 'error') stateText = `Error: ${runtime.lastError}`;
    fabButton.title = `Smart Lorebook — ${stateText}`;
    fabButton.setAttribute('aria-label', `Open Smart Lorebook settings. ${stateText}`);
}

export function getSmartFabBounds(viewport, width, height) {
    const horizontalPadding = Math.min(FAB_EDGE_PADDING, Math.max(0, (viewport.width - width) / 2));
    const verticalPadding = Math.min(FAB_EDGE_PADDING, Math.max(0, (viewport.height - height) / 2));
    return {
        left: viewport.offsetLeft + horizontalPadding,
        top: viewport.offsetTop + verticalPadding,
        right: viewport.offsetLeft + Math.max(horizontalPadding, viewport.width - width - horizontalPadding),
        bottom: viewport.offsetTop + Math.max(verticalPadding, viewport.height - height - verticalPadding),
    };
}

export function clampSmartFabPosition(x, y, bounds) {
    return {
        x: Math.min(bounds.right, Math.max(bounds.left, x)),
        y: Math.min(bounds.bottom, Math.max(bounds.top, y)),
    };
}

function enableFloatingButtonDrag(button, signal) {
    let anchor = getSmartFabPosition();
    let drag = null;
    let suppressedPointer = null;
    const viewport = window.visualViewport;
    const getViewport = () => viewport ?? {
        width: window.innerWidth, height: window.innerHeight, offsetLeft: 0, offsetTop: 0,
    };

    function place(x, y, bounds, rect) {
        const position = clampSmartFabPosition(x, y, bounds);
        // Apply the change relative to the current rect. ST's transformed <html>
        // can give fixed elements a containing block with a different origin.
        const previousLeft = button.style.left ? parseFloat(button.style.left) : button.offsetLeft;
        const previousTop = button.style.top ? parseFloat(button.style.top) : button.offsetTop;
        button.style.left = `${previousLeft + position.x - rect.left}px`;
        button.style.top = `${previousTop + position.y - rect.top}px`;
        button.style.right = 'auto';
        return position;
    }

    function layout() {
        if (!button.getClientRects().length) return;
        const visible = getViewport();
        const maxWidth = Math.max(0, visible.width - 2 * FAB_EDGE_PADDING);
        const maxHeight = Math.max(0, visible.height - 2 * FAB_EDGE_PADDING);
        button.style.maxWidth = `${maxWidth}px`;
        button.style.maxHeight = `${maxHeight}px`;
        button.style.paddingInline = maxWidth < 24 ? `${Math.max(0, (maxWidth - 2) / 2)}px` : '';
        if (!anchor && !drag?.moved) {
            button.style.left = '';
            button.style.top = '';
            button.style.right = '';
        }
        const rect = button.getBoundingClientRect();
        const bounds = getSmartFabBounds(visible, rect.width, rect.height);
        const useAnchor = anchor && !drag?.moved;
        const x = useAnchor ? bounds.left + anchor.x * (bounds.right - bounds.left) : rect.left;
        const y = useAnchor ? bounds.top + anchor.y * (bounds.bottom - bounds.top) : rect.top;
        if (useAnchor || x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) {
            place(x, y, bounds, rect);
        }
    }

    button.addEventListener('pointerdown', event => {
        if (drag || !event.isPrimary || event.button !== 0) return;
        suppressedPointer = null;
        const rect = button.getBoundingClientRect();
        button.setPointerCapture(event.pointerId);
        drag = {
            id: event.pointerId, startX: event.clientX, startY: event.clientY,
            grabX: event.clientX - rect.left, grabY: event.clientY - rect.top, moved: false,
        };
    });

    function move(event) {
        if (event.pointerId !== drag?.id) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < FAB_DRAG_THRESHOLD) return;
        drag.moved = true;
        button.classList.add('st-codex-fab-dragging');
        const rect = button.getBoundingClientRect();
        const bounds = getSmartFabBounds(getViewport(), rect.width, rect.height);
        const position = place(event.clientX - drag.grabX, event.clientY - drag.grabY, bounds, rect);
        drag.position = {
            x: bounds.right > bounds.left ? (position.x - bounds.left) / (bounds.right - bounds.left) : anchor?.x ?? 0,
            y: bounds.bottom > bounds.top ? (position.y - bounds.top) / (bounds.bottom - bounds.top) : anchor?.y ?? 0,
        };
    }

    function finish(event) {
        if (event.pointerId !== drag?.id) return;
        if (event.type === 'pointerup') move(event);
        const { id, moved, position } = drag;
        drag = null;
        button.classList.remove('st-codex-fab-dragging');
        if (moved) {
            suppressedPointer = id;
            if (event.type === 'pointerup') {
                anchor = position;
                saveSmartFabPosition(anchor);
            }
            layout();
        }
        if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
    }

    document.addEventListener('pointermove', move, { capture: true, signal });
    document.addEventListener('pointerup', finish, { capture: true, signal });
    document.addEventListener('pointercancel', finish, { capture: true, signal });
    button.addEventListener('lostpointercapture', finish);
    button.addEventListener('click', event => {
        if (event.detail > 0 && suppressedPointer !== null) {
            suppressedPointer = null;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        openSmartLorebookModal();
    });

    window.addEventListener('resize', layout, { signal });
    window.addEventListener('orientationchange', layout, { signal });
    window.addEventListener('scroll', layout, { signal, passive: true });
    viewport?.addEventListener('resize', layout, { signal });
    viewport?.addEventListener('scroll', layout, { signal });
    // Re-clamp after font loading and when Codex reveals a hidden FAB.
    const observer = new ResizeObserver(layout);
    observer.observe(button);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    layout();
}

export function installFloatingSmartButton() {
    if (fabButton && fabButton.isConnected) {
        updateFloatingButtonState();
        return fabButton;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'st-codex-smart-fab';
    btn.className = 'st-codex-fab';
    btn.innerHTML = `
        <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
        <span class="st-codex-fab-label">Smart Lore</span>
        <span class="st-codex-fab-dot" aria-hidden="true"></span>
    `;
    btn.hidden = !getSmartSettings().showFloatingButton;
    document.body.appendChild(btn);
    fabDragListeners?.abort();
    fabDragListeners = new AbortController();
    enableFloatingButtonDrag(btn, fabDragListeners.signal);
    fabButton = btn;

    if (!fabUnsubscribe) {
        fabUnsubscribe = subscribeSmartState(() => updateFloatingButtonState());
    }
    updateFloatingButtonState();
    return fabButton;
}
