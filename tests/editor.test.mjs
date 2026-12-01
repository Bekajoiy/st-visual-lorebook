import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = Number(process.env.TEST_WIDTH) || 1280;
const HEIGHT = Number(process.env.TEST_HEIGHT) || 800;
const PREVIEW = (process.env.TEST_PREVIEW || '').trim().toLowerCase();
const SCREENSHOT = process.env.TEST_SCREENSHOT || '';
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || '';
const LIVE_URL = process.env.TEST_LIVE_URL || '';

async function saveShot(cdp, name) {
    const outPath = SCREENSHOT_DIR ? path.join(SCREENSHOT_DIR, `${name}.png`) : SCREENSHOT;
    if (!outPath) return;
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await cdp.evalJs(`document.querySelector('.st-codex-toast')?.classList.remove('st-codex-toast-show')`, { awaitPromise: false, timeoutMs: 3000 }).catch(() => {});
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, 20000);
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
};

function findBrowserExecutable() {
    if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
    const candidates = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/microsoft-edge',
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('Could not locate Chrome or Edge executable. Set CHROME_PATH.');
}

function createInitialBooks() {
    return {
        'Codex Test Book': {
            entries: {
                '0': {
                    uid: 0,
                    key: ['elara', 'silverleaf', 'ranger'],
                    keysecondary: ['moonwood'],
                    comment: 'Elara of Moonwood',
                    content: 'A seasoned scout guarding the ancient silver canopy and secret trails.',
                    constant: false,
                    vectorized: false,
                    selective: true,
                    selectiveLogic: 0,
                    order: 100,
                    position: 0,
                    disable: false,
                    probability: 100,
                    useProbability: true,
                    depth: 4,
                    extensions: {
                        visual_lorebook: {
                            categoryId: 'character',
                            image: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="80" height="80"%3E%3Crect width="80" height="80" fill="%23376cce"/%3E%3C/svg%3E',
                            importanceLabel: 'Critical',
                            customLegacyTag: 'keep-me',
                            linkedEntryUids: [],
                            sortOrder: 0,
                        },
                    },
                },
                '1': {
                    uid: 1,
                    key: [],
                    keysecondary: [],
                    comment: 'World Magic System Law With A Very Long Title That Should Ellipsize Cleanly',
                    content: 'Arcane energy flows through ley lines beneath every mountain range.',
                    constant: true,
                    vectorized: false,
                    selective: false,
                    selectiveLogic: 0,
                    order: 110,
                    position: 1,
                    disable: false,
                    probability: 100,
                    useProbability: true,
                    depth: 4,
                    extensions: {
                        visual_lorebook: {
                            categoryId: 'uncategorized',
                            image: '',
                            linkedEntryUids: [],
                            sortOrder: 0,
                        },
                    },
                },
                '2': {
                    uid: 2,
                    key: ['sunspire', 'observatory'],
                    keysecondary: [],
                    comment: 'Sunspire Observatory',
                    content: 'High atop the basalt cliffs sits an astral dome built by forgotten scholars.',
                    constant: false,
                    vectorized: true,
                    selective: true,
                    selectiveLogic: 0,
                    order: 100,
                    position: 4,
                    depth: 2,
                    role: 0,
                    disable: false,
                    probability: 100,
                    useProbability: true,
                    extensions: {
                        visual_lorebook: {
                            categoryId: 'location',
                            image: '',
                            description: 'Used when visiting the eastern cliffs.',
                            triggerMode: 'description',
                            linkedEntryUids: [],
                            sortOrder: 0,
                        },
                    },
                },
                '3': {
                    uid: 3,
                    key: ['iron guild'],
                    keysecondary: ['smuggler'],
                    comment: 'Dormant Guild Charter',
                    content: 'Disabled guild notes kept for later chapters.',
                    constant: false,
                    vectorized: false,
                    selective: true,
                    selectiveLogic: 1,
                    order: 90,
                    position: 0,
                    disable: true,
                    probability: 100,
                    useProbability: true,
                    depth: 4,
                    extensions: {
                        visual_lorebook: {
                            categoryId: 'faction',
                            image: '',
                            linkedEntryUids: [],
                            sortOrder: 0,
                        },
                    },
                },
            },
            extensions: {
                visual_lorebook: {
                    version: 1,
                    categories: [
                        { id: 'uncategorized', name: 'Uncategorized', color: '#8b8b96', order: 0, collapsed: false, locked: true },
                        { id: 'character', name: 'Character', color: '#5b8def', order: 1, collapsed: false },
                        { id: 'location', name: 'Location', color: '#34d399', order: 2, collapsed: false },
                        { id: 'faction', name: 'Faction', color: '#a78bfa', order: 3, collapsed: false },
                        { id: 'rule', name: 'Rule', color: '#fbbf24', order: 4, collapsed: false },
                    ],
                },
            },
        },
        'Codex Integration Book': {
            entries: {
                'legacy-key': { uid: 42, comment: 'External entry', content: 'Integration fixture' },
                '0': { uid: 0, comment: 'Other entry', content: 'UID precedence fixture' },
            },
        },
    };
}

function startMockServer() {
    const books = createInitialBooks();
    let rejectNextEdit = false;
    const editRequests = [];

    const mockHostHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Codex Test Harness</title>
<link rel="stylesheet" href="/style.css">
<style>
  html, body { margin: 0; padding: 0; background: #0a0a0c; color: #ececf1; font-family: system-ui, sans-serif; }
  .fa-solid, .fa-regular { display: inline-block; width: 1em; height: 1em; text-align: center; font-style: normal; }
  .fa-solid::before, .fa-regular::before { content: "•"; font-size: 0.8em; }
  .fa-plus::before { content: "+"; }
  .fa-xmark::before { content: "×"; }
  .fa-pen::before { content: "✎"; }
  .fa-sliders::before { content: "☰"; }
  .fa-copy::before { content: "❐"; }
  .fa-key::before { content: "⚿"; }
  .fa-trash::before, .fa-trash-can::before { content: "⌫"; }
  .fa-chevron-down::before { content: "▾"; }
  .fa-angles-left::before { content: "«"; }
  .fa-angles-right::before { content: "»"; }
  .fa-check::before { content: "✓"; }
  .fa-wand-magic-sparkles::before { content: "✦"; }
  .fa-circle-exclamation::before { content: "!"; }
  .fa-plug::before { content: "⚡"; }
  .fa-rotate::before { content: "↻"; }
  .drawer-content.closedDrawer { display: none; }
</style>
</head>
<body>
  <div id="extensionsMenu"></div>
  <div id="extensions_settings"></div>
  <div id="WI-SP-button" class="drawer">
    <div class="drawer-toggle drawer-header">
      <div id="WIDrawerIcon" class="drawer-icon fa-solid fa-book-atlas closedIcon" title="World Info"></div>
    </div>
    <div id="WorldInfo" class="drawer-content closedDrawer">
      <div class="flex-container"><h3>World Info</h3></div>
    </div>
  </div>
  <script>
    document.querySelector('#WI-SP-button .drawer-toggle').addEventListener('click', () => {
      const icon = document.getElementById('WIDrawerIcon');
      const drawer = document.getElementById('WorldInfo');
      drawer.classList.toggle('openDrawer');
      drawer.classList.toggle('closedDrawer');
      icon.classList.toggle('openIcon');
      icon.classList.toggle('closedIcon');
    });
    const listeners = new Map();
    const eventSource = {
      on(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      async emit(type, ...args) { for (const fn of (listeners.get(type) || [])) await fn(...args); },
    };
    const event_types = {
      WORLDINFO_UPDATED: 'worldinfo_updated',
      WORLDINFO_SETTINGS_UPDATED: 'worldinfo_settings_updated',
      WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
      WORLDINFO_FORCE_ACTIVATE: 'worldinfo_force_activate',
      GENERATION_STOPPED: 'generation_stopped',
      CHAT_CHANGED: 'chat_changed',
    };
    const worldNames = ${JSON.stringify(Object.keys(books))};
    const extensionSettings = {};
    const mockChat = [
      { is_user: true, name: 'Traveler', mes: 'We climb toward the Sunspire Observatory at dusk.' },
    ];
    window.SillyTavern = {
      getContext() {
        return {
          getWorldInfoNames: () => worldNames.slice(),
          chatMetadata: { world_info: 'Codex Test Book', timedWorldInfo: { sticky: {}, cooldown: {} } },
          extensionSettings,
          saveSettingsDebounced() {},
          mainApi: 'openai',
          chatId: 'test-chat-1',
          getCurrentChatId() { return 'test-chat-1'; },
          chat: mockChat,
          symbols: { ignore: Symbol.for('ignore') },
          extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
          extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 },
          setExtensionPrompt() {},
          CONNECT_API_MAP: { openrouter: { selected: 'openai', source: 'openrouter' } },
          ChatCompletionService: {
            async presetToGeneratePayload(_preset, overrides, { model, messages }) {
              return { model, messages, max_tokens: overrides.openai_max_tokens, temperature: overrides.temperature };
            },
          },
          ConnectionManagerRequestService: {
            getSupportedProfiles() {
              return [{ id: 'prof-fast', name: 'Fast Router', api: 'openrouter', model: 'gemini-flash' }];
            },
            getProfile(id) {
              return id === 'prof-fast' ? { id: 'prof-fast', name: 'Fast Router', api: 'openrouter', model: 'gemini-flash' } : null;
            },
            async sendRequest() {
              if (window.__holdConnection) await window.__holdConnection;
              if (window.__failConnection) {
                throw new Error('API request failed', { cause: new Error('Unsupported temperature. API key: sk-privatefixture') });
              }
              return { content: window.__bridgeFixture ? '{"ids":[1]}' : 'OK' };
            },
          },
          async generateRaw({ systemPrompt, prompt, responseLength }) {
            if (responseLength !== undefined) throw new Error('Legacy AI must not change the shared response length');
            if (String(systemPrompt || '').includes('Connection diagnostic')) return 'OK';
            if (String(prompt || '').includes('Lore Content:')) {
              if (window.__holdSummary) await window.__holdSummary;
              return 'Triggers when characters visit Moonwood or investigate Elara.';
            }
            return '{"ids": [1]}';
          },
          eventSource,
          event_types,
          SlashCommandParser: { addCommandObject() {} },
          SlashCommand: { fromProps(p) { return p; } },
          getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
          splitKeywordsAndRegexes(input) {
            return String(input || '').split(',').map(s => s.trim()).filter(Boolean);
          },
          async getTokenCountAsync(text) {
            const words = String(text || '').trim().split(/\\s+/).filter(Boolean);
            return words.length * 2;
          },
          async updateWorldInfoList() {},
          async reloadEditor() {},
        };
      },
    };
    window.jQuery = fn => {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => fn());
      else queueMicrotask(() => fn());
    };
  </script>
  <script type="module" src="/index.js"></script>
</body>
</html>`;

    const mockWorldInfoModule = `
export const worldInfoCache = new Map();
worldInfoCache.cloneOnGet = true;
worldInfoCache.cloneOnSet = false;
export const world_names = ${JSON.stringify(Object.keys(books))};
export const METADATA_KEY = 'world_info';
export async function updateWorldInfoList() {}
export async function reloadEditor() {}
export function splitKeywordsAndRegexes(input) {
  return String(input || '').split(',').map(s => s.trim()).filter(Boolean);
}
export async function createWorldInfoEntry(name, container) {
  return { uid: 99, key: [], keysecondary: [], comment: '', content: '', constant: false, vectorized: false, selective: true, selectiveLogic: 0, order: 100, position: 0, disable: false, probability: 100, useProbability: true, depth: 4 };
}
export async function deleteWorldInfo() {}
`;

    const mockTokenizersModule = `
export async function getTokenCountAsync(text) {
  const words = String(text || '').trim().split(/\\s+/).filter(Boolean);
  return words.length * 2;
}
`;

    const server = http.createServer(async (req, res) => {
        const url = (req.url || '/').split('?')[0];
        if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(mockHostHtml);
            return;
        }
        if (req.method === 'GET' && url === '/scripts/world-info.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(mockWorldInfoModule);
            return;
        }
        if (req.method === 'GET' && url === '/scripts/tokenizers.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(mockTokenizersModule);
            return;
        }
        if (req.method === 'POST') {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const raw = Buffer.concat(chunks).toString('utf8');
            const body = raw ? JSON.parse(raw) : {};
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (url === '/api/worldinfo/get') {
                res.end(JSON.stringify(books[body.name] || { entries: {} }));
                return;
            }
            if (url === '/api/worldinfo/list') {
                res.end(JSON.stringify(Object.keys(books).map(id => ({ file_id: id }))));
                return;
            }
            if (url === '/api/worldinfo/edit') {
                if (rejectNextEdit) {
                    rejectNextEdit = false;
                    res.writeHead(503);
                    res.end(JSON.stringify({ error: 'Fixture unavailable' }));
                    return;
                }
                books[body.name] = body.data;
                editRequests.push({ name: body.name, data: structuredClone(body.data) });
                res.end(JSON.stringify({ ok: true }));
                return;
            }
            if (url === '/api/files/sanitize-filename') {
                res.end(JSON.stringify({ fileName: body.fileName }));
                return;
            }
            res.writeHead(404);
            res.end(JSON.stringify({ error: 'Not found' }));
            return;
        }

        const safePath = path.normalize(path.join(ROOT, url));
        if (!safePath.startsWith(ROOT) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
            res.writeHead(404);
            res.end('Not found');
            return;
        }
        const ext = path.extname(safePath);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(safePath).pipe(res);
    });

    return {
        books,
        editRequests,
        rejectNextEdit() { rejectNextEdit = true; },
        start: () => new Promise(resolve => server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            resolve(`http://127.0.0.1:${port}/`);
        })),
        stop: () => new Promise(resolve => server.close(() => resolve())),
    };
}

async function launchBrowser(executable) {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-codex-cdp-'));
    const args = [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        'about:blank',
    ];
    const proc = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const wsUrl = await new Promise((resolve, reject) => {
        let stderr = '';
        const timer = setTimeout(() => reject(new Error(`Timed out starting browser:\n${stderr}`)), 15000);
        proc.stderr.on('data', chunk => {
            stderr += chunk.toString('utf8');
            const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (match) {
                clearTimeout(timer);
                resolve(match[1]);
            }
        });
        proc.once('exit', code => {
            clearTimeout(timer);
            reject(new Error(`Browser exited early (${code}):\n${stderr}`));
        });
    });

    const targetsRes = await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
    const targets = await targetsRes.json();
    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('error', reject, { once: true });
    });

    let nextId = 1;
    const pending = new Map();
    const eventListeners = new Map();
    ws.addEventListener('message', msg => {
        const data = JSON.parse(msg.data);
        if (data.id && pending.has(data.id)) {
            const { resolve, reject } = pending.get(data.id);
            pending.delete(data.id);
            if (data.error) reject(new Error(`${data.error.message} (${data.error.code})`));
            else resolve(data.result);
        } else if (data.method && eventListeners.has(data.method)) {
            for (const fn of eventListeners.get(data.method)) fn(data.params);
        }
    });

    const send = (method, params = {}, timeoutMs = 35000) => new Promise((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => {
            if (!pending.has(id)) return;
            pending.delete(id);
            reject(new Error(`CDP call timed out: ${method}`));
        }, timeoutMs);
        pending.set(id, {
            resolve: value => { clearTimeout(timer); resolve(value); },
            reject: error => { clearTimeout(timer); reject(error); },
        });
        ws.send(JSON.stringify({ id, method, params }));
    });
    const on = (method, fn) => {
        if (!eventListeners.has(method)) eventListeners.set(method, []);
        eventListeners.get(method).push(fn);
    };
    const evalJs = async (expression, { awaitPromise = true, timeoutMs = 15000 } = {}) => {
        const res = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }, timeoutMs);
        if (res.exceptionDetails) {
            throw new Error(`Page eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
        }
        return res.result?.value;
    };

    const close = async () => {
        try { ws.close(); } catch {}
        try { proc.kill(); } catch {}
        await new Promise(resolve => setTimeout(resolve, 150));
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    };

    return { send, on, evalJs, close };
}

async function runLiveSmokeTest(cdp) {
    const extPrefix = '/scripts/extensions/third-party/st-visual-lorebook/';
    await cdp.send('Fetch.enable', {
        patterns: [
            { urlPattern: `*${extPrefix}*`, requestStage: 'Request' },
            { urlPattern: '*/api/worldinfo/edit*', requestStage: 'Request' },
            { urlPattern: '*/api/chats/save*', requestStage: 'Request' },
        ],
    });
    const blockedWrites = [];
    cdp.on('Fetch.requestPaused', async params => {
        const url = params.request.url;
        try {
            const parsed = new URL(url);
            if (params.request.method === 'GET' && parsed.pathname.startsWith(extPrefix)) {
                const rel = parsed.pathname.slice(extPrefix.length);
                const localPath = path.normalize(path.join(ROOT, rel));
                if (localPath.startsWith(ROOT) && fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
                    const ext = path.extname(localPath);
                    await cdp.send('Fetch.fulfillRequest', {
                        requestId: params.requestId,
                        responseCode: 200,
                        responseHeaders: [
                            { name: 'Content-Type', value: MIME_TYPES[ext] || 'application/octet-stream' },
                            { name: 'Cache-Control', value: 'no-store' },
                        ],
                        body: fs.readFileSync(localPath).toString('base64'),
                    });
                    return;
                }
            }
            if (url.includes('/api/worldinfo/edit') || url.includes('/api/chats/save')) {
                blockedWrites.push(url);
                await cdp.send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' });
                return;
            }
        } catch {
            // Fall through to continueRequest so paused requests never deadlock.
        }
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {});
    });

    await cdp.send('Page.navigate', { url: LIVE_URL });
    await cdp.send('Page.bringToFront', {}, 5000).catch(() => {});
    const deadline = Date.now() + 25000;
    let ready = false;
    while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 500));
        ready = await cdp.evalJs(
            `Boolean(window.visualLorebook && document.getElementById('st-codex-open-button') && document.getElementById('st-codex-smart-fab') && !document.getElementById('preloader'))`,
            { awaitPromise: false, timeoutMs: 4000 },
        ).catch(() => false);
        if (ready) break;
    }
    assert.equal(ready, true, 'SillyTavern failed to initialize Visual Lorebook within 25s');

    const fabBeforeCodex = await cdp.evalJs(`(() => {
        const fab = document.getElementById('st-codex-smart-fab');
        const rc = fab?.getBoundingClientRect();
        const inViewport = Boolean(rc && rc.top >= 0 && rc.bottom <= window.innerHeight && rc.left >= 0 && rc.right <= window.innerWidth && rc.width > 0 && rc.height > 0);
        const visible = Boolean(fab && getComputedStyle(fab).display !== 'none' && inViewport);
        fab?.click();
        const modalOpen = Boolean(document.querySelector('.st-codex-smart-modal'));
        const overlayStillClosed = !window.visualLorebook.isOpen();
        document.querySelector('#st-codex-sm-done')?.click();
        return { visible, modalOpen, overlayStillClosed };
    })()`, { awaitPromise: false, timeoutMs: 10000 });
    assert.deepEqual(fabBeforeCodex, { visible: true, modalOpen: true, overlayStillClosed: true });

    await cdp.evalJs(`(() => {
        const { getContext } = SillyTavern;
        const { extensionSettings } = getContext();
        const key = 'visual_lorebook';
        const original = extensionSettings[key];
        extensionSettings[key] = { ...original };
        SillyTavern.getContext = () => ({ ...getContext(), saveSettingsDebounced() {} });
        window.__restoreTopbarSmokeSettings = () => {
            SillyTavern.getContext = getContext;
            if (original === undefined) delete extensionSettings[key];
            else extensionSettings[key] = original;
            delete window.__restoreTopbarSmokeSettings;
        };
    })()`);
    try {
        await runTopbarShortcutChecks(cdp);
    } finally {
        await cdp.evalJs('window.__restoreTopbarSmokeSettings()');
    }

    await cdp.evalJs(`(async () => {
        await window.visualLorebook.open();
        await new Promise(r => setTimeout(r, 400));
        return true;
    })()`, { awaitPromise: true, timeoutMs: 25000 });

    await assertWindowLayout(cdp);
    const liveOk = await cdp.evalJs(`(() => {
        const isDesktop = ${WIDTH > 900 ? 'true' : 'false'};
        const overlay = document.querySelector('#st-codex-overlay');
        const fab = document.getElementById('st-codex-smart-fab');
        const beforeHead = document.querySelector('.st-codex-section-head');
        const beforeTop = beforeHead ? beforeHead.getBoundingClientRect().top : null;
        document.querySelector('#st-codex-bulk-edit')?.click();
        const activeHead = document.querySelector('.st-codex-section-head');
        const afterTop = activeHead ? activeHead.getBoundingClientRect().top : null;
        document.querySelector('#st-codex-bulk-edit')?.click();
        const restoredHead = document.querySelector('.st-codex-section-head');
        const restoredTop = restoredHead ? restoredHead.getBoundingClientRect().top : null;
        return {
            mounted: Boolean(window.visualLorebook.state?.mounted),
            open: window.visualLorebook.isOpen(),
            fabHiddenInsideCodex: Boolean(fab && getComputedStyle(fab).display === 'none'),
            hasWorldGroup: Boolean(document.querySelector('.st-codex-world-group #st-codex-world-select') && document.querySelector('.st-codex-world-group #st-codex-new-book')),
            hasToolbar: Boolean(document.querySelector('#st-codex-toolbar #st-codex-bulk-edit') && document.querySelector('#st-codex-toolbar #st-codex-compact')),
            hasSmartRail: Boolean(document.querySelector('#st-codex-rail-right #st-codex-smart-rail')),
            noSortOrInfo: !document.querySelector('#st-codex-sort-title') && !document.querySelector('#st-codex-info'),
            noPills: !document.querySelector('#st-codex-pillbar'),
            noPlaceholderAdd: !document.querySelector('.st-codex-card-add'),
            noCardBadge: !document.querySelector('.st-codex-badge'),
            noSubtitle: !document.querySelector('.st-codex-card-subtitle'),
            bulkShiftDelta: !isDesktop || beforeTop === null || afterTop === null || restoredTop === null
                ? 0
                : Math.max(Math.abs(afterTop - beforeTop), Math.abs(restoredTop - beforeTop)),
            overlayHeightMatchesViewport: Boolean(overlay && Math.abs(overlay.getBoundingClientRect().height - window.innerHeight) <= 2),
            nativeDrawerIntact: Boolean(document.getElementById('WorldInfo') && document.getElementById('world_editor_select') && document.getElementById('st-codex-open-button')),
        };
    })()`, { awaitPromise: false, timeoutMs: 15000 });
    assert.deepEqual(liveOk, {
        mounted: true,
        open: true,
        fabHiddenInsideCodex: true,
        hasWorldGroup: true,
        hasToolbar: true,
        hasSmartRail: true,
        noSortOrInfo: true,
        noPills: true,
        noPlaceholderAdd: true,
        noCardBadge: true,
        noSubtitle: true,
        bulkShiftDelta: 0,
        overlayHeightMatchesViewport: true,
        nativeDrawerIntact: true,
    });

    await runLiveNativeScan(cdp, extPrefix);
    await runLiveSavedProfiles(cdp, extPrefix);
    if (SCREENSHOT || SCREENSHOT_DIR) {
        await cdp.send('Page.bringToFront', {}, 5000).catch(() => {});
        await saveShot(cdp, WIDTH <= 900 ? 'live-mobile-codex' : 'live-desktop-codex');
    }

    if (WIDTH > 768) await mouseGesture(cdp, { x: 4, y: 4 });
    else await cdp.evalJs(`document.querySelector('#st-codex-close').click()`);
    await waitForBrowser(cdp, '!window.visualLorebook.isOpen()');
    const fabAfterCodex = await cdp.evalJs(`(() => {
        const fab = document.getElementById('st-codex-smart-fab');
        const rc = fab?.getBoundingClientRect();
        const inViewport = Boolean(rc && rc.top >= 0 && rc.bottom <= window.innerHeight && rc.left >= 0 && rc.right <= window.innerWidth && rc.width > 0 && rc.height > 0);
        return Boolean(fab && getComputedStyle(fab).display !== 'none' && inViewport && !window.visualLorebook.isOpen());
    })()`, { awaitPromise: false, timeoutMs: 10000 });
    assert.equal(fabAfterCodex, true);
    assert.equal(blockedWrites.length, 0);
    await cdp.send('Fetch.disable', {}, 3000).catch(() => {});
    if (SCREENSHOT_DIR) {
        await cdp.send('Page.bringToFront', {}, 5000).catch(() => {});
        await saveShot(cdp, WIDTH <= 900 ? 'live-mobile-chat-fab' : 'live-desktop-chat-fab');
    }
}

async function runLiveSavedProfiles(cdp, prefix) {
    const result = await cdp.evalJs(`(async () => {
        const ai = await import(${JSON.stringify(prefix + 'src/smart-ai.js')});
        const smartSettings = await import(${JSON.stringify(prefix + 'src/smart-settings.js')});
        const ctx = SillyTavern.getContext();
        const profileList = ctx.extensionSettings.connectionManager.profiles;
        const fixtures = [
            { id: 'vl-fixture-openai', api: 'openai', model: 'o1' },
            { id: 'vl-fixture-claude', api: 'claude', model: 'claude-fable-5' },
            { id: 'vl-fixture-google', api: 'google', model: 'gemini-2.5-flash' },
            { id: 'vl-fixture-router', api: 'openrouter', model: 'openai/o3' },
            { id: 'vl-fixture-custom', api: 'custom', model: 'custom-model', 'api-url': 'https://example.invalid/v1' },
            { id: 'vl-fixture-text', api: 'koboldcpp', 'api-url': 'http://127.0.0.1:5001' },
            { id: 'vl-fixture-text-instruct', api: 'koboldcpp', 'api-url': 'http://127.0.0.1:5001' },
        ];
        const ccPresets = ctx.getPresetManager('openai').getPresetList().preset_names;
        const tcPresets = ctx.getPresetManager('textgenerationwebui').getPresetList().preset_names;
        const instructPresets = ctx.getPresetManager('instruct').getPresetList().preset_names;
        const firstPreset = names => Array.isArray(names) ? names.find(Boolean) : Object.keys(names)[0];
        fixtures[0].preset = firstPreset(ccPresets);
        fixtures[6].preset = firstPreset(tcPresets);
        fixtures[6].instruct = firstPreset(instructPresets);
        const selected = profileList.find(profile => profile.id === smartSettings.getSmartSettings().profileId);
        const nanoId = selected?.api === 'nanogpt' && !selected.model ? selected.id : 'vl-fixture-nano';
        if (nanoId === 'vl-fixture-nano') fixtures.push({ id: nanoId, api: 'nanogpt', exclude: ['model'] });
        const savedNano = ctx.chatCompletionSettings.nanogpt_model;
        if (!savedNano) ctx.chatCompletionSettings.nanogpt_model = 'fixture-nano-model';
        const payloads = [];
        let reject = false;
        const originalFetch = window.fetch;
        const modelSetting = ctx.chatCompletionSettings.nanogpt_model;
        window.fetch = async (url, options) => {
            if (!/\\/api\\/backends\\/(chat|text)-completions\\/generate$/.test(String(url))) return originalFetch(url, options);
            const data = JSON.parse(options.body);
            payloads.push({
                source: data.chat_completion_source ?? data.api_type, correctNanoModel: data.model === modelSetting,
                model: data.chat_completion_source === 'nanogpt' ? undefined : data.model,
                max: data.max_tokens, alternateMax: data.max_completion_tokens, maxNew: data.max_new_tokens,
                hasTemperature: Object.hasOwn(data, 'temperature'), hasTopP: Object.hasOwn(data, 'top_p'),
                roles: data.messages?.map(message => message.role), plain: data.prompt === 'Fixture system.\\n\\nFixture user.',
                formatted: typeof data.prompt === 'string' && data.prompt.includes('Fixture system.') && data.prompt.includes('Fixture user.')
                    && data.prompt !== 'Fixture system.\\n\\nFixture user.',
                expectedUrl: data.custom_url === 'https://example.invalid/v1' || data.api_server === 'http://127.0.0.1:5001',
                aborted: options.signal.aborted, streamed: data.stream,
            });
            if (reject) return new Response(JSON.stringify({ error: { message: 'Unsupported temperature. API key: sk-fixturesecret' } }), { status: 400 });
            if (data.chat_completion_source === 'nanogpt' && !data.model) {
                return new Response(JSON.stringify({ error: { message: 'Bad Request' } }));
            }
            const message = data.messages?.some(message => message.content.includes('Lore Content:')) ? 'A concise summary.' : 'OK';
            return new Response(JSON.stringify({ choices: [{ message: { content: message }, text: message }] }));
        };
        profileList.push(...fixtures);
        const settings = profileId => ({ ...smartSettings.DEFAULT_SMART_SETTINGS, connectionMode: 'profile', profileId });
        try {
            let oldError;
            try {
                await ctx.ConnectionManagerRequestService.sendRequest(nanoId, [{ role: 'user', content: 'Fixture diagnostic.' }], 128,
                    { stream: false, extractData: true, includePreset: false, includeInstruct: true }, { temperature: 0 });
            } catch (e) { oldError = [e.message, e.cause?.message]; }
            const nanoTest = await ai.testSmartConnection({ settings: settings(nanoId), context: ctx });
            const nanoSummary = await ai.summarizeEntryDescription({ title: 'Fixture', content: 'Fixture lore.', settings: settings(nanoId), context: ctx });
            for (const profile of fixtures.slice(0, 7)) {
                await ai.sendSmartAiRequest({
                    systemPrompt: 'Fixture system.', userPrompt: 'Fixture user.', maxTokens: 192, temperature: 0.1,
                    settings: settings(profile.id), context: ctx,
                });
            }
            reject = true;
            let error;
            try { await ai.testSmartConnection({ settings: settings(nanoId), context: ctx }); } catch (e) { error = e.message; }
            return { oldError, nanoOk: nanoTest.ok, nanoSummary: nanoSummary.description, payloads, error,
                hasPresets: Boolean(fixtures[0].preset && fixtures[6].preset && fixtures[6].instruct) };
        } finally {
            profileList.splice(profileList.length - fixtures.length, fixtures.length);
            ctx.chatCompletionSettings.nanogpt_model = savedNano;
            window.fetch = originalFetch;
        }
    })()`, { timeoutMs: 20000 });
    assert.equal(result.nanoOk, true);
    assert.deepEqual(result.oldError, ['API request failed', 'Bad Request']);
    assert.equal(result.nanoSummary, 'A concise summary.');
    assert.equal(result.hasPresets, true);
    assert.equal(result.error, 'Unsupported temperature. API key: [redacted]');
    const [oldNano, nanoTest, nanoSummary, openai, claude, google, router, custom, text, instruct] = result.payloads;
    for (const payload of result.payloads) {
        assert.equal(payload.streamed, false);
        assert.equal(payload.aborted, false);
    }
    assert.deepEqual([nanoTest.max, nanoSummary.max], [512, 288]);
    assert.equal(oldNano.correctNanoModel, false);
    assert.ok(nanoTest.correctNanoModel && nanoSummary.correctNanoModel);
    for (const reasoning of [openai, router]) {
        assert.equal(reasoning.max, undefined);
        assert.equal(reasoning.alternateMax, 192);
        assert.equal(reasoning.hasTemperature, false);
        assert.equal(reasoning.hasTopP, false);
    }
    assert.deepEqual(openai.roles, ['user', 'user']);
    assert.deepEqual(claude.roles, ['system', 'user']);
    assert.equal(claude.hasTemperature, false);
    assert.equal(google.max, 192);
    assert.equal(custom.expectedUrl, true);
    assert.ok(text.plain && text.expectedUrl && instruct.formatted && instruct.expectedUrl);
    for (const payload of [text, instruct]) assert.deepEqual([payload.max, payload.maxNew], [192, 192]);
    console.log('Live SillyTavern saved-profile payload and redacted error checks passed.');
}

async function runLiveNativeScan(cdp, prefix) {
    const observed = await cdp.evalJs(`(async () => {
        const wi = await import('/scripts/world-info.js');
        const ai = await import(${JSON.stringify(prefix + 'src/smart-ai.js')});
        const ctx = SillyTavern.getContext();
        const flags = ctx.event_types;
        const metadata = ctx.chatMetadata;
        const oldWorld = metadata.world_info;
        const oldTimed = metadata.timedWorldInfo;
        const previousExtensionSettings = ctx.extensionSettings.visual_lorebook;
        const previousPrompt = ctx.extensionPrompts.QUIET_PROMPT;
        const activationListeners = ctx.eventSource.events[flags.WORLD_INFO_ACTIVATED];
        const book = 'Codex read-only fixture ' + Date.now();
        const ref = book + '.901';
        const raw = { name: 'Fixture User', mes: 'The party reaches the bronze gate.', is_user: true, send_date: 'fixture' };
        const transformed = { ...raw, index: 0, mes: 'Private fixture attachment and prompt-only reasoning.' };
        const make = (uid, content, probability) => ({
            uid, key: [], keysecondary: [], comment: 'Fixture ' + uid, content,
            position: 1, order: 100, sticky: 2, useProbability: true, probability,
            extensions: { visual_lorebook: { triggerMode: 'description', description: 'When the party approaches the bronze gate.' } },
        });
        const fixture = { entries: { 901: make(901, 'Codex native scan accepted fixture.', 100), 902: make(902, 'Codex probability rejection fixture.', -1) } };
        let sameObject = false;
        let stableHash;
        let routerInput;
        const isolate = payload => {
            for (const list of Object.values(payload)) {
                if (Array.isArray(list)) list.splice(0, list.length, ...list.filter(entry => entry.world === book));
            }
        };
        const inspect = args => {
            const accepted = args.new.all.find(entry => entry.world === book && entry.uid === 901);
            if (accepted) sameObject ||= args.sortedEntries.includes(accepted);
        };
        ctx.eventSource.on(flags.WORLDINFO_ENTRIES_LOADED, isolate);
        ctx.eventSource.on(flags.WORLDINFO_SCAN_DONE, inspect);
        try {
            // WorldInfoInfo's UI listener expects a real selected chat. The fixture
            // runs at startup without one and only verifies native/Codex acceptance.
            ctx.eventSource.events[flags.WORLD_INFO_ACTIVATED] = activationListeners.filter(listener =>
                !String(listener).includes('wi-get-timed-effect'));
            metadata.world_info = book;
            metadata.timedWorldInfo = { sticky: {}, cooldown: {} };
            ctx.extensionSettings.visual_lorebook = { smartLorebook: { enabled: true } };
            wi.worldInfoCache.set(book, fixture);
            await window.visualLorebook.smartLorebook.interceptor([transformed], 4096, null, 'normal', {
                context: { ...ctx, chat: [raw] },
                getEntries: async () => {
                    const result = await wi.getSortedEntries();
                    stableHash = result.find(entry => entry.world === book && entry.uid === 901)?.hash;
                    return result;
                },
                sendRequest: async ({ userPrompt }) => { routerInput = userPrompt; return { text: '{"ids":[1,2]}' }; },
            });
            ctx.setExtensionPrompt('QUIET_PROMPT', '', 0, 0, true);
            const prompt = await wi.getWorldInfoPrompt([raw.mes], 4096, false, { trigger: 'normal' });
            const runtime = window.visualLorebook.smartLorebook.getRuntimeState();

            const beforeTokens = ctx.chatCompletionSettings.openai_max_tokens;
            let request;
            await ai.sendSmartAiRequest({
                systemPrompt: 'Test fixture.', userPrompt: raw.mes, maxTokens: 123, temperature: 0.17,
                context: { ...ctx, mainApi: 'openai', getChatCompletionModel: () => 'gpt-4o-mini',
                    chatCompletionSettings: { ...ctx.chatCompletionSettings, chat_completion_source: 'openai', reverse_proxy: '' },
                    ChatCompletionService: { async sendRequest(data, extract, signal) {
                        request = { max: data.max_tokens, temperature: data.temperature, signal: !!signal, extract };
                        return { content: 'OK' };
                    } },
                },
            });
            return {
                rawOnly: routerInput?.includes(raw.mes) && !routerInput.includes(transformed.mes),
                accepted: prompt.worldInfoAfter.includes(fixture.entries[901].content),
                rejected: !prompt.worldInfoAfter.includes(fixture.entries[902].content), sameObject,
                stableStickyHash: typeof stableHash === 'number' && metadata.timedWorldInfo.sticky[ref]?.hash === stableHash,
                selected: runtime.lastSelectedIds.map(entry => entry.uid).sort(),
                nativeAccepted: runtime.lastActivatedIds.map(entry => entry.uid),
                originalUnchanged: wi.worldInfoCache.get(book).entries[901].content === fixture.entries[901].content,
                request, responseLengthUnchanged: ctx.chatCompletionSettings.openai_max_tokens === beforeTokens,
            };
        } finally {
            ctx.eventSource.events[flags.WORLD_INFO_ACTIVATED] = activationListeners;
            ctx.eventSource.removeListener(flags.WORLDINFO_ENTRIES_LOADED, isolate);
            ctx.eventSource.removeListener(flags.WORLDINFO_SCAN_DONE, inspect);
            wi.worldInfoCache.delete(book);
            if (oldWorld === undefined) delete metadata.world_info; else metadata.world_info = oldWorld;
            if (oldTimed === undefined) delete metadata.timedWorldInfo; else metadata.timedWorldInfo = oldTimed;
            if (previousPrompt === undefined) delete ctx.extensionPrompts.QUIET_PROMPT;
            else ctx.extensionPrompts.QUIET_PROMPT = previousPrompt;
            if (previousExtensionSettings === undefined) delete ctx.extensionSettings.visual_lorebook;
            else ctx.extensionSettings.visual_lorebook = previousExtensionSettings;
        }
    })()`, { timeoutMs: 20000 });
    assert.deepEqual(observed, {
        rawOnly: true, accepted: true, rejected: true, sameObject: true, stableStickyHash: true,
        selected: ['901', '902'], nativeAccepted: ['901'], originalUnchanged: true,
        request: { max: 123, temperature: 0.17, signal: true, extract: true }, responseLengthUnchanged: true,
    });
    console.log('Live read-only native scan and isolated AI transport checks passed.');
}

async function waitForBrowser(cdp, condition) {
    const matched = await cdp.evalJs(`(async () => {
        for (let i = 0; i < 150; i++) {
            if (${condition}) return true;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        return false;
    })()`);
    assert.equal(matched, true, `Timed out waiting for ${condition}`);
}

async function runExternalOpenChecks(cdp) {
    const dispatch = `detail => {
        const event = new CustomEvent('st-codex:open-entry', { detail, cancelable: true });
        window.dispatchEvent(event);
        return { prevented: event.defaultPrevented, handled: detail?.handled === true };
    }`;
    const acknowledged = { prevented: true, handled: true };
    const select = `document.querySelector('#st-codex-world-select').value`;
    const title = `document.querySelector('#st-codex-ed-title')?.value`;
    const keep = `document.querySelector('[data-choice="keep"]')`;

    const invalid = await cdp.evalJs(`[null, {}, { world: 123 }, { world: '  ' }].map(${dispatch})`);
    assert.deepEqual(invalid, Array(4).fill({ prevented: false, handled: false }));
    assert.deepEqual(await cdp.evalJs(`(${dispatch})({ world: 'codex test book', uid: 0 })`), acknowledged);
    assert.equal(await cdp.evalJs('window.visualLorebook.isOpen()'), false);

    const overlapping = await cdp.evalJs(`[{
        world: 'Codex Integration Book', uid: 0, storageKey: 'legacy-key',
    }, { world: 'Codex Test Book', uid: 0 }].map(${dispatch})`);
    assert.deepEqual(overlapping, [acknowledged, acknowledged]);
    await waitForBrowser(cdp, `${select} === 'Codex Integration Book' && ${title} === 'External entry'`);
    assert.equal(await cdp.evalJs(`getComputedStyle(document.querySelector('#st-codex-smart-fab')).display`), 'none');

    assert.deepEqual(await cdp.evalJs(`(() => {
        document.querySelector('#st-codex-ed-title').value = 'Unsaved integration draft';
        return (${dispatch})({ world: 'Codex Test Book', uid: 0 });
    })()`), acknowledged);
    await waitForBrowser(cdp, `Boolean(${keep})`);
    await cdp.evalJs(`${keep}.click()`);
    assert.equal(await cdp.evalJs(title), 'Unsaved integration draft');
    assert.equal(await cdp.evalJs(select), 'Codex Integration Book');

    await cdp.evalJs(`(${dispatch})({ world: 'Codex Test Book', uid: 0 })`);
    await waitForBrowser(cdp, `Boolean(${keep})`);
    await cdp.evalJs(`document.querySelector('[data-choice="discard"]').click()`);
    await waitForBrowser(cdp, `${select} === 'Codex Test Book' && ${title} === 'Elara of Moonwood'`);

    await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click()`);
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-modal-backdrop")');
    const newCategory = `document.querySelector('.st-codex-cat-active .st-codex-cat-name')?.value`;
    await cdp.evalJs(`document.querySelector('#st-codex-manage-categories').click();
        document.querySelector('#st-codex-cat-add').click();
        (${dispatch})({ world: 'Codex Integration Book', uid: '42' });`);
    await waitForBrowser(cdp, `Boolean(${keep})`);
    await cdp.evalJs(`${keep}.click()`);
    assert.equal(await cdp.evalJs(newCategory), 'New Category');
    assert.equal(await cdp.evalJs(select), 'Codex Test Book');

    await cdp.evalJs(`(${dispatch})({ world: 'Codex Integration Book', uid: '42' })`);
    await waitForBrowser(cdp, `Boolean(${keep})`);
    await cdp.evalJs(`document.querySelector('[data-choice="discard"]').click()`);
    await waitForBrowser(cdp, `${select} === 'Codex Integration Book' && ${title} === 'External entry'`);

    assert.deepEqual(await cdp.evalJs(`(${dispatch})(Object.freeze({
        world: 'Codex Test Book', uid: 0, openEditor: false,
    }))`), { prevented: true, handled: false });
    await waitForBrowser(cdp, `${select} === 'Codex Test Book' && !document.querySelector('.st-codex-modal-backdrop')`);
    await cdp.evalJs(`(${dispatch})({ world: 'Codex Integration Book', uid: 999 })`);
    await waitForBrowser(cdp, `window.visualLorebook.state.worldName === 'Codex Integration Book'`);
    assert.equal(await cdp.evalJs(`Boolean(document.querySelector('.st-codex-modal-backdrop'))`), false);
    await cdp.evalJs('window.visualLorebook.close()');
    console.log('External open-entry acknowledgement, entry lookup, and draft guards passed.');
}

async function runExternalRouteCheck(cdp) {
    const result = await cdp.evalJs(`(async () => {
        const smart = window.visualLorebook.smartLorebook;
        const previous = smart.getSettings();
        const detail = { messages: [{ role: 'user', text: 'We reach the eastern cliffs.' }] };
        try {
            smart.updateSettings({ enabled: true, connectionMode: 'profile', profileId: 'prof-fast' });
            window.__bridgeFixture = true;
            const event = new CustomEvent('st-codex:route-smart-lore', { detail, cancelable: true });
            window.dispatchEvent(event);
            const acknowledged = event.defaultPrevented && detail.handled === true && detail.promise instanceof Promise;
            return { acknowledged, response: await detail.promise };
        } finally {
            delete window.__bridgeFixture;
            smart.updateSettings(previous);
        }
    })()`);
    assert.equal(result.acknowledged, true);
    assert.equal(result.response.ok, true, JSON.stringify(result.response));
    assert.equal(result.response.candidateCount, 1);
    assert.deepEqual(result.response.entries.map(({ world, storageKey }) => ({ world, storageKey })),
        [{ world: 'Codex Test Book', storageKey: '2' }]);
    console.log('External Smart Lorebook routing acknowledgement and active chat book discovery passed.');
}

async function assertWindowLayout(cdp, expectedWidth = WIDTH, expectedHeight = HEIGHT) {
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-window").getAnimations().length');
    const observed = await cdp.evalJs(`(() => {
        const overlay = document.querySelector('#st-codex-overlay');
        const shell = overlay.querySelector(':scope > .st-codex-window');
        const { left, top, right, bottom, width, height } = shell.getBoundingClientRect();
        const { width: overlayWidth, height: overlayHeight } = overlay.getBoundingClientRect();
        const { borderRadius, borderTopWidth, boxShadow, overflow, maxWidth } = getComputedStyle(shell);
        return { left, top, right, bottom, width, height, overlayWidth, overlayHeight,
            borderRadius, borderTopWidth, boxShadow, overflow, maxWidth, zIndex: getComputedStyle(overlay).zIndex,
            mainMaxWidth: document.querySelector('.st-codex-sections') && getComputedStyle(document.querySelector('.st-codex-sections')).maxWidth };
    })()`);
    assert.deepEqual([observed.overlayWidth, observed.overlayHeight, observed.zIndex], [expectedWidth, expectedHeight, '30000']);
    assert.equal(observed.overflow, 'hidden');
    assert.equal(observed.maxWidth, '1680px');
    if (observed.mainMaxWidth !== null) assert.equal(observed.mainMaxWidth, '1120px');
    if (expectedWidth <= 768) {
        assert.deepEqual([observed.left, observed.top, observed.width, observed.height, observed.borderRadius],
            [0, 0, expectedWidth, expectedHeight, '0px']);
        assert.equal(observed.borderTopWidth, '0px');
        assert.equal(observed.boxShadow, 'none');
    } else {
        assert.ok(observed.left > 0 && observed.top > 0 && observed.right < expectedWidth && observed.bottom < expectedHeight);
        assert.equal(observed.left, expectedWidth - observed.right);
        assert.equal(observed.top, expectedHeight - observed.bottom);
        assert.equal(observed.borderRadius, '14px');
        assert.equal(observed.borderTopWidth, '1px');
    }
}

async function mouseGesture(cdp, start, end = start, modifiers = 0) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...start, modifiers, button: 'left', buttons: 1, clickCount: 1 });
    if (start !== end) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, modifiers, button: 'left', buttons: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, modifiers, button: 'left', buttons: 0, clickCount: 1 });
}

async function runTopbarShortcutChecks(cdp, server) {
    const icon = `document.getElementById('WIDrawerIcon')`;
    const setting = `document.getElementById('st-codex-ext-topbar')`;
    const drawerButton = '#st-codex-native-drawer';
    const drawerOpen = `document.getElementById('WorldInfo').classList.contains('openDrawer')`;
    const codexOpen = 'window.visualLorebook.isOpen()';
    const waitState = (codex, drawer) => waitForBrowser(cdp, `${codexOpen} === ${codex} && ${drawerOpen} === ${drawer}`);
    const click = async (selector, modifiers = 0) => {
        const point = await cdp.evalJs(`(() => {
            const element = document.querySelector(${JSON.stringify(selector)});
            const { left, top, width, height } = element.getBoundingClientRect();
            const x = left + width / 2, y = top + height / 2;
            return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
        })()`);
        assert.ok(point, `${selector} must be visible and clickable`);
        await mouseGesture(cdp, point, point, modifiers);
    };
    const setShortcut = enabled => cdp.evalJs(`if (${setting}.checked !== ${enabled}) ${setting}.click()`);
    const originallyEnabled = await cdp.evalJs(`${setting}.checked`);
    if (server) assert.equal(originallyEnabled, false);
    await setShortcut(false);
    const originalTitle = await cdp.evalJs(`${icon}.getAttribute('title')`);
    await cdp.evalJs(`if (${drawerOpen}) ${icon}.click()`);
    await waitState(false, false);

    await click('#WIDrawerIcon');
    await waitState(false, true);
    await click('#WIDrawerIcon');
    await waitState(false, false);

    await setShortcut(true);
    assert.equal(await cdp.evalJs(`SillyTavern.getContext().extensionSettings.visual_lorebook.openDirectlyFromTopbar`), true);
    assert.match(await cdp.evalJs(`${icon}.title`), /Open Codex.*Shift\+Click/);
    await click('#WIDrawerIcon', 8); // CDP modifier mask for Shift
    await waitState(false, true);
    await click('#WIDrawerIcon');
    await waitState(false, false);

    await click('#WIDrawerIcon');
    await waitState(true, false);
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-window").getAnimations().length');
    if (server) {
        await waitForBrowser(cdp, 'Boolean(document.querySelector(\'.st-codex-card[data-uid="0"]\'))');
        await cdp.evalJs(`(() => {
            document.querySelector('.st-codex-card[data-uid="0"]').click();
            const title = document.querySelector('#st-codex-ed-title');
            title.value = 'Unsaved native drawer fixture';
            title.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('${drawerButton}').click();
        })()`);
        await waitForBrowser(cdp, 'Boolean(document.querySelector("[data-choice=keep]"))');
        await cdp.evalJs(`document.querySelector('[data-choice="keep"]').click()`);
        await waitForBrowser(cdp, `!document.querySelector('${drawerButton}').disabled`);
        await waitState(true, false);
        assert.equal(await cdp.evalJs(`document.querySelector('#st-codex-ed-title').value`), 'Unsaved native drawer fixture');
        await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click(); document.querySelector('[data-choice="discard"]').click();`);
        await waitForBrowser(cdp, '!document.querySelector(".st-codex-modal-backdrop")');
        const sections = server.books['Codex Test Book'].extensions.visual_lorebook.categories;
        const initialCollapsed = sections.find(category => category.id === 'rule').collapsed;
        const ruleHead = `.st-codex-section[data-cat="rule"] .st-codex-section-head`;
        await cdp.evalJs(`document.querySelector('${ruleHead}').click()`);
        assert.equal(await cdp.evalJs('window.visualLorebook.state.dirty'), true);
        await click(drawerButton);
        await waitState(false, true);
        assert.equal(server.books['Codex Test Book'].extensions.visual_lorebook.categories.find(category => category.id === 'rule').collapsed, !initialCollapsed);
        await click('#WIDrawerIcon');
        await waitState(false, false);
        await cdp.evalJs(`(async () => {
            await window.visualLorebook.open();
            document.querySelector('${ruleHead}').click();
            await window.visualLorebook.close();
        })()`);
        await waitState(false, false);
    } else {
        await click(drawerButton);
        await waitState(false, true);
        await click('#WIDrawerIcon');
        await waitState(false, false);
    }

    await setShortcut(false);
    assert.equal(await cdp.evalJs(`${icon}.getAttribute('title')`), originalTitle);
    assert.equal(await cdp.evalJs(`SillyTavern.getContext().extensionSettings.visual_lorebook.openDirectlyFromTopbar`), false);
    await click('#WIDrawerIcon');
    await waitState(false, true);
    await click('#WIDrawerIcon');
    await waitState(false, false);
    await setShortcut(originallyEnabled);
    console.log(server
        ? 'Top-bar shortcut, native drawer, and save-safe handoff checks passed.'
        : 'Live top-bar shortcut and native World Info drawer checks passed.');
}

async function runFloatingButtonToggleChecks(cdp) {
    const fabSel = '#st-codex-smart-fab';
    const extToggleSel = '#st-codex-ext-fab';
    const modalToggleSel = '#st-codex-sm-show-fab';

    const readFab = () => cdp.evalJs(`(() => {
        const fab = document.querySelector(${JSON.stringify(fabSel)});
        const ext = document.querySelector(${JSON.stringify(extToggleSel)});
        const modal = document.querySelector(${JSON.stringify(modalToggleSel)});
        const setting = SillyTavern.getContext().extensionSettings?.visual_lorebook?.smartLorebook?.showFloatingButton;
        return {
            fabHidden: fab.hidden,
            fabDisplay: getComputedStyle(fab).display,
            extChecked: ext.checked,
            modalChecked: modal ? modal.checked : null,
            setting,
            codexOpen: window.visualLorebook.isOpen(),
            bodyLocked: document.body.classList.contains('st-codex-body-lock'),
        };
    })()`);

    // 1. Default state: visible when Codex is closed
    const initial = await readFab();
    assert.equal(initial.extChecked, true);
    assert.equal(initial.fabHidden, false);
    assert.notEqual(initial.fabDisplay, 'none');

    // 2. Toggle off from Extensions Settings -> immediately hides #st-codex-smart-fab
    await cdp.evalJs(`document.querySelector(${JSON.stringify(extToggleSel)}).click()`);
    const afterExtOff = await readFab();
    assert.equal(afterExtOff.extChecked, false);
    assert.equal(afterExtOff.setting, false);
    assert.equal(afterExtOff.fabHidden, true);
    assert.equal(afterExtOff.fabDisplay, 'none');

    // 3. Open Smart Lorebook modal -> verify sync, toggle back ON -> immediately restores #st-codex-smart-fab
    await cdp.evalJs(`document.querySelector('#st-codex-ext-smart-btn').click()`);
    await waitForBrowser(cdp, `Boolean(document.querySelector(${JSON.stringify(modalToggleSel)}))`);
    assert.equal((await readFab()).modalChecked, false);

    await cdp.evalJs(`document.querySelector(${JSON.stringify(modalToggleSel)}).click()`);
    const afterModalOn = await readFab();
    assert.equal(afterModalOn.modalChecked, true);
    assert.equal(afterModalOn.extChecked, true);
    assert.equal(afterModalOn.setting, true);
    assert.equal(afterModalOn.fabHidden, false);
    assert.notEqual(afterModalOn.fabDisplay, 'none');

    await cdp.evalJs(`document.querySelector('#st-codex-sm-done').click()`);
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-smart-modal")');

    // 4. Respect body.st-codex-body-lock while Codex is open, and persist hidden state after Codex closes
    await cdp.evalJs(`window.visualLorebook.open()`);
    await waitForBrowser(cdp, 'window.visualLorebook.isOpen()');
    const whileCodexOpen = await readFab();
    assert.equal(whileCodexOpen.bodyLocked, true);
    assert.equal(whileCodexOpen.fabHidden, false);
    assert.equal(whileCodexOpen.fabDisplay, 'none');

    await cdp.evalJs(`document.querySelector('#st-codex-smart-configure').click()`);
    await waitForBrowser(cdp, `Boolean(document.querySelector(${JSON.stringify(modalToggleSel)}))`);
    await cdp.evalJs(`document.querySelector(${JSON.stringify(modalToggleSel)}).click()`);
    assert.equal((await readFab()).fabDisplay, 'none');
    await cdp.evalJs(`document.querySelector(${JSON.stringify(modalToggleSel)}).click()`);
    assert.equal((await readFab()).fabDisplay, 'none');
    await cdp.evalJs(`document.querySelector(${JSON.stringify(modalToggleSel)}).click()`);
    await cdp.evalJs(`document.querySelector('#st-codex-sm-done').click()`);
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-smart-modal")');

    await cdp.evalJs(`window.visualLorebook.close()`);
    await waitForBrowser(cdp, '!window.visualLorebook.isOpen()');
    const afterCodexClose = await readFab();
    assert.equal(afterCodexClose.bodyLocked, false);
    assert.equal(afterCodexClose.setting, false);
    assert.equal(afterCodexClose.fabHidden, true);
    assert.equal(afterCodexClose.fabDisplay, 'none');

    // 5. Restore default ON from Extensions Settings for downstream tests
    await cdp.evalJs(`document.querySelector(${JSON.stringify(extToggleSel)}).click()`);
    const restored = await readFab();
    assert.equal(restored.extChecked, true);
    assert.equal(restored.setting, true);
    assert.equal(restored.fabHidden, false);
    assert.notEqual(restored.fabDisplay, 'none');
    console.log('Floating Smart Lore button visibility toggle checks passed.');
}

async function assertNarrowDrawers(cdp) {
    const result = await cdp.evalJs(`(() => {
        const shell = document.querySelector('.st-codex-window').getBoundingClientRect();
        const rails = ['left', 'right'].map(side => document.querySelector('#st-codex-rail-' + side));
        const open = rail => !rail.classList.contains('is-collapsed');
        const toggle = rail => rail.querySelector('.st-codex-rail-toggle').click();
        const withinShell = rail => {
            const rect = rail.querySelector('.st-codex-rail-inner').getBoundingClientRect();
            return rect.width > 0 && rect.left >= shell.left && rect.right <= shell.right
                && rect.top >= shell.top && rect.bottom <= shell.bottom;
        };
        const initial = rails.map(open);
        toggle(rails[0]);
        const left = rails.map(open);
        const leftContained = withinShell(rails[0]);
        toggle(rails[1]);
        const right = rails.map(open);
        const rightContained = withinShell(rails[1]);
        toggle(rails[1]);
        return { initial, left, right, leftContained, rightContained };
    })()`);
    assert.deepEqual(result, { initial: [false, false], left: [true, false], right: [false, true], leftContained: true, rightContained: true });
}

async function runWindowBackdropChecks(cdp, server) {
    const backdrop = { x: 4, y: 4 };
    const isOpen = 'window.visualLorebook.isOpen()';
    const fab = `document.querySelector('#st-codex-smart-fab')`;
    const fabBounds = `(() => { const { left, top } = ${fab}.getBoundingClientRect(); return [left, top]; })()`;
    const outsideClick = () => mouseGesture(cdp, backdrop);
    assert.equal(await cdp.evalJs('document.elementFromPoint(4, 4).id'), 'st-codex-overlay');

    const railsCollapse = await cdp.evalJs(`['left', 'right'].every(side => {
        const rail = document.querySelector('#st-codex-rail-' + side);
        const button = rail.querySelector('.st-codex-rail-toggle');
        button.click();
        const collapsed = rail.classList.contains('is-collapsed') && button.getAttribute('aria-expanded') === 'false';
        button.click();
        return collapsed && !rail.classList.contains('is-collapsed') && button.getAttribute('aria-expanded') === 'true';
    })`);
    assert.equal(railsCollapse, true);

    const inside = await cdp.evalJs(`(() => {
        const rect = document.querySelector('#st-codex-search').getBoundingClientRect();
        return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`);
    await mouseGesture(cdp, inside, backdrop);
    assert.equal(await cdp.evalJs(isOpen), true, 'Releasing a gesture started inside Codex must leave it open');
    await mouseGesture(cdp, backdrop, inside);
    assert.equal(await cdp.evalJs(isOpen), true, 'Releasing over the window must leave it open');

    for (const selector of ['.st-codex-card[data-uid="0"]', '.st-codex-section-head']) {
        const target = `document.querySelector(${JSON.stringify(selector)})`;
        await cdp.evalJs(`${target}.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }))`);
        assert.equal(await cdp.evalJs(`${target}.classList.contains('st-codex-dragging')`), true);
        await outsideClick();
        assert.equal(await cdp.evalJs(isOpen), true, `Backdrop must leave Codex open during ${selector} drag`);
        await cdp.evalJs(`${target}.dispatchEvent(new DragEvent('dragend', { bubbles: true }))`);
    }

    for (const trigger of ['.st-codex-keys', '.st-codex-settings-preview']) {
        await cdp.evalJs(`document.querySelector('.st-codex-card[data-uid="0"] ${trigger}').click()`);
        assert.equal(await cdp.evalJs("document.querySelector('#st-codex-card-preview').hasAttribute('data-pinned')"), true);
        await outsideClick();
        assert.equal(await cdp.evalJs("document.querySelector('#st-codex-card-preview').hidden"), true);
        assert.equal(await cdp.evalJs(isOpen), true);
    }

    await cdp.evalJs(`document.querySelector('#st-codex-manage-categories').click()`);
    await waitForBrowser(cdp, 'Boolean(document.querySelector("#st-codex-cat-done"))');
    assert.equal(await cdp.evalJs("document.elementFromPoint(4, 4).classList.contains('st-codex-modal-backdrop')"), true);
    await outsideClick();
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-modal-backdrop")');
    assert.equal(await cdp.evalJs(isOpen), true);

    await cdp.evalJs(`(() => {
        document.querySelector('.st-codex-card[data-uid="0"]').click();
        const title = document.querySelector('#st-codex-ed-title');
        title.value = 'Unsaved backdrop fixture';
        title.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await outsideClick();
    await waitForBrowser(cdp, 'Boolean(document.querySelector("[data-choice=keep]"))');
    assert.equal(await cdp.evalJs(isOpen), true);
    await cdp.evalJs(`document.querySelector('[data-choice="discard"]').click()`);
    await waitForBrowser(cdp, '!document.querySelector(".st-codex-modal-backdrop")');
    assert.equal(await cdp.evalJs(isOpen), true);
    assert.notEqual(server.books['Codex Test Book'].entries[0].comment, 'Unsaved backdrop fixture');

    const reopen = async () => {
        await cdp.evalJs('window.visualLorebook.open()');
        await waitForBrowser(cdp, '!document.querySelector(".st-codex-window").getAnimations().length');
    };
    await cdp.evalJs('window.visualLorebook.close()');
    const fabCenter = await cdp.evalJs(`(() => {
        const rect = ${fab}.getBoundingClientRect();
        return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`);
    await mouseGesture(cdp, fabCenter, { x: 350, y: 450 });
    const savedBounds = await cdp.evalJs(fabBounds);
    assert.ok(savedBounds[0] < 350 && savedBounds[1] < 450, 'FAB must use its dragged position');
    await reopen();

    const ruleHead = `.st-codex-section[data-cat="rule"] .st-codex-section-head`;
    await cdp.evalJs(`document.querySelector('${ruleHead}').click()`);
    assert.equal(await cdp.evalJs('window.visualLorebook.state.dirty'), true);
    await outsideClick();
    await waitForBrowser(cdp, '!window.visualLorebook.isOpen()');
    assert.equal(server.books['Codex Test Book'].extensions.visual_lorebook.categories.find(category => category.id === 'rule').collapsed, true);
    assert.equal(await cdp.evalJs(`document.body.classList.contains('st-codex-body-lock')`), false);
    assert.notEqual(await cdp.evalJs(`getComputedStyle(${fab}).display`), 'none');
    const restoredBounds = await cdp.evalJs(fabBounds);
    assert.ok(restoredBounds.every((position, axis) => Math.abs(position - savedBounds[axis]) < 1), 'FAB must return to its saved position');
    await reopen();
    assert.equal(await cdp.evalJs(`(async () => {
        const { app } = await import('/src/ui.js');
        document.querySelector('${ruleHead}').click();
        return app.saveNow();
    })()`), true);

    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await cdp.evalJs("getComputedStyle(document.querySelector('.st-codex-window')).animationName"), 'none');
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });

    const resize = width => cdp.send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
    await resize(820);
    await waitForBrowser(cdp, 'innerWidth === 820 && document.querySelector("#st-codex-overlay").classList.contains("st-codex-narrow")');
    await assertWindowLayout(cdp, 820, HEIGHT);
    await assertNarrowDrawers(cdp);
    await resize(WIDTH);
    await waitForBrowser(cdp, `innerWidth === ${WIDTH} && !document.querySelector('#st-codex-overlay').classList.contains('st-codex-narrow')`);
    await waitForBrowser(cdp, `getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview')).opacity === '0'`);
    console.log('Codex window and backdrop dismissal checks passed on desktop and tablet.');
}

async function runFabDragChecks(cdp) {
    const button = '#st-codex-smart-fab';
    const modal = '.st-codex-smart-modal';
    const measure = () => cdp.evalJs(`(() => {
        const { left, top, right, bottom, width, height } = document.querySelector('${button}').getBoundingClientRect();
        const viewport = visualViewport;
        return { left, top, right, bottom, width, height, viewport: {
            left: viewport.offsetLeft, top: viewport.offsetTop, width: viewport.width, height: viewport.height,
        } };
    })()`);
    const assertInViewport = ({ left, top, right, bottom, viewport }) => {
        assert.ok(left >= viewport.left + 7 && top >= viewport.top + 7, JSON.stringify({ left, top, viewport }));
        assert.ok(right <= viewport.left + viewport.width - 7 && bottom <= viewport.top + viewport.height - 7,
            JSON.stringify({ right, bottom, viewport }));
    };
    const center = rect => ({ x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) });
    const touch = WIDTH <= 900;
    const pointer = (type, point) => {
        if (touch) {
            return cdp.send('Input.dispatchTouchEvent', {
                type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd', cancel: 'touchCancel' }[type],
                touchPoints: type === 'up' || type === 'cancel' ? [] : [{ ...point, id: 1 }],
            });
        }
        return cdp.send('Input.dispatchMouseEvent', {
            type: { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' }[type],
            ...point, button: 'left', buttons: type === 'up' ? 0 : 1, clickCount: type === 'move' ? 0 : 1,
        });
    };
    const start = await measure();
    assertInViewport(start);
    const startPoint = center(start);
    assert.equal(await cdp.evalJs(`Boolean(document.elementFromPoint(${startPoint.x}, ${startPoint.y})?.closest('${button}'))`), true);
    await pointer('down', startPoint);
    await pointer('move', { x: WIDTH - 2, y: 1 });
    await waitForBrowser(cdp, `document.querySelector('${button}').classList.contains('st-codex-fab-dragging')`);
    const moved = await measure();
    assertInViewport(moved);
    assert.ok(Math.abs(moved.top - start.top) > 100);
    assert.ok(Math.abs(moved.top - moved.viewport.top - 8) < 2);
    assert.ok(Math.abs(moved.right - moved.viewport.left - moved.viewport.width + 8) < 2);
    await pointer('up', { x: WIDTH - 2, y: 1 });
    await waitForBrowser(cdp, `!document.querySelector('${button}').classList.contains('st-codex-fab-dragging')`);
    assert.equal(await cdp.evalJs(`Boolean(document.querySelector('${modal}'))`), false);
    const dropped = await measure();
    const saved = await cdp.evalJs(`JSON.parse(localStorage.getItem('visual_lorebook.smart_fab_position'))`);
    assert.equal(saved.y, 0);
    assert.equal(saved.x, 1);

    if (touch) {
        await pointer('down', center(dropped));
        await pointer('move', { x: 20, y: HEIGHT - 40 });
        await waitForBrowser(cdp, `document.querySelector('${button}').classList.contains('st-codex-fab-dragging')`);
        await pointer('cancel');
        await waitForBrowser(cdp, `!document.querySelector('${button}').classList.contains('st-codex-fab-dragging')`);
        assert.deepEqual(center(await measure()), center(dropped));
        assert.equal(await cdp.evalJs(`Boolean(document.querySelector('${modal}'))`), false);
    }

    const nearCenter = center(dropped);
    await pointer('down', nearCenter);
    const tap = { x: nearCenter.x - 2, y: nearCenter.y + 1 };
    await pointer('move', tap);
    await pointer('up', tap);
    await waitForBrowser(cdp, `Boolean(document.querySelector('${modal}')) && !window.visualLorebook.isOpen()`);
    await cdp.evalJs(`document.querySelector('#st-codex-sm-done').click()`);

    for (const [key, code, keyCode, text] of [['Enter', 'Enter', 13, '\r'], [' ', 'Space', 32, ' ']]) {
        await cdp.evalJs(`document.querySelector('${button}').focus()`);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, windowsVirtualKeyCode: keyCode });
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
        await waitForBrowser(cdp, `Boolean(document.querySelector('${modal}'))`);
        await cdp.evalJs(`document.querySelector('#st-codex-sm-done').click()`);
    }

    const resize = (width, height) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
    await resize(Math.floor(WIDTH * 0.8), Math.floor(HEIGHT * 0.8));
    await waitForBrowser(cdp, `Math.abs(document.querySelector('${button}').getBoundingClientRect().right - visualViewport.width + 8) < 2`);
    assertInViewport(await measure());
    await resize(WIDTH, HEIGHT);
    await waitForBrowser(cdp, `Math.abs(document.querySelector('${button}').getBoundingClientRect().right - visualViewport.width + 8) < 2`);
    assertInViewport(await measure());
    if (touch) {
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.5 });
        await waitForBrowser(cdp, `visualViewport.scale > 1 && Math.abs(document.querySelector('${button}').getBoundingClientRect().right - visualViewport.offsetLeft - visualViewport.width + 8) < 2`);
        assertInViewport(await measure());
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    }

    const reloaded = new Promise(resolve => cdp.on('Page.loadEventFired', resolve));
    await cdp.send('Page.reload', { ignoreCache: true });
    await reloaded;
    await waitForBrowser(cdp, `Boolean(document.querySelector('${button}'))`);
    const restored = await measure();
    assertInViewport(restored);
    assert.ok(Math.abs(restored.right - dropped.right) < 1 && Math.abs(restored.top - dropped.top) < 1);
    console.log(`Smart Lore FAB ${touch ? 'touch' : 'mouse'} drag, clamp, activation, and reload checks passed.`);
}

async function runAuditEditorChecks(cdp, server, consoleErrors) {
    const book = () => server.books['Codex Test Book'];
    const card = '.st-codex-card[data-entry-key="0"]';
    const head = '.st-codex-section[data-cat="rule"] .st-codex-section-head';
    const keyboardResult = await cdp.evalJs(`(() => {
        const header = document.querySelector(${JSON.stringify(head)});
        header.focus();
        header.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
        const collapsed = header.closest('.st-codex-section').classList.contains('st-codex-collapsed');
        header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const entry = document.querySelector(${JSON.stringify(card)});
        entry.focus();
        entry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        return { collapsed, expanded: header.getAttribute('aria-label').startsWith('Collapse'),
            title: document.querySelector('#st-codex-ed-title')?.value };
    })()`);
    assert.deepEqual(keyboardResult, { collapsed: true, expanded: true, title: book().entries[0].comment });

    await cdp.evalJs(`document.querySelector('.st-codex-modal-close').click()`);
    await waitForBrowser(cdp, '!document.querySelector("#st-codex-ed-title")');
    const titleFromSpace = await cdp.evalJs(`(() => {
        const entry = document.querySelector(${JSON.stringify(card)});
        entry.focus();
        entry.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
        return document.querySelector('#st-codex-ed-title')?.value;
    })()`);
    assert.equal(titleFromSpace, book().entries[0].comment);

    const url = '/fixture-thumbnail.svg';
    await cdp.evalJs(`(() => {
        const image = document.querySelector('#st-codex-img-url');
        image.value = ${JSON.stringify(url)};
        image.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('[data-tab="settings"]').click();
        const position = document.querySelector('#st-codex-ed-position');
        position.value = '7';
        position.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#st-codex-ed-outlet').value = 'fixture-outlet';
        document.querySelector('#st-codex-ed-save').click();
    })()`);
    await waitForBrowser(cdp, '!document.querySelector("#st-codex-ed-save")');
    assert.equal(book().entries[0].extensions.visual_lorebook.image, url);
    assert.equal(book().entries[0].outletName, 'fixture-outlet');

    const thumbResult = await cdp.evalJs(`(() => {
        document.querySelector(${JSON.stringify(card)}).click();
        const field = document.querySelector('#st-codex-img-url');
        const previous = field.value;
        document.querySelector('#st-codex-img-remove').click();
        const result = { previous, removed: !field.value && !document.querySelector('#st-codex-img-preview img') };
        document.querySelector('#st-codex-ed-save').click();
        return result;
    })()`);
    assert.deepEqual(thumbResult, { previous: url, removed: true });
    await waitForBrowser(cdp, '!document.querySelector("#st-codex-ed-save")');
    assert.equal(book().entries[0].extensions.visual_lorebook.image, '');

    await cdp.evalJs(`(() => {
        document.querySelector(${JSON.stringify(card)}).click();
        document.querySelector('[data-right-mode="description"]').click();
        window.__holdSummary = new Promise(resolve => { window.__finishSummary = resolve; });
        document.querySelector('#st-codex-ed-summarize').click();
        const description = document.querySelector('#st-codex-ed-description');
        description.value = 'Manual description entered during the request.';
        description.dispatchEvent(new Event('input', { bubbles: true }));
        window.__finishSummary();
    })()`);
    await waitForBrowser(cdp, '!document.querySelector("#st-codex-ed-summarize").disabled');
    assert.equal(await cdp.evalJs('document.querySelector("#st-codex-ed-description").value'), 'Manual description entered during the request.');
    assert.match(await cdp.evalJs('document.querySelector("#st-codex-ed-desc-feedback").textContent'), /draft changed/);
    await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click(); document.querySelector('[data-choice="discard"]').click();`);

    book().entries['duplicate-uid-fixture'] = { ...structuredClone(book().entries[0]), comment: 'Duplicate UID fixture', content: 'Two words' };
    await cdp.evalJs(`(async () => { await window.visualLorebook.close(); await window.visualLorebook.open(); })()`);
    const duplicate = '.st-codex-card[data-entry-key="duplicate-uid-fixture"]';
    await waitForBrowser(cdp, 'document.querySelector(' + JSON.stringify(duplicate + ' .st-codex-token-count') + ')?.textContent === "4 tokens"');
    const duplicateStatus = await cdp.evalJs(`(() => {
        const a = document.querySelector(${JSON.stringify(card)});
        const b = document.querySelector(${JSON.stringify(duplicate)});
        window.__auditCards = [a, b];
        a.querySelector('.st-codex-switch').click();
        b.querySelector('.st-codex-switch').click();
        return { warning: document.querySelector('.st-codex-uid-warning').textContent, aTokens: a.querySelector('.st-codex-token-count').textContent };
    })()`);
    assert.match(duplicateStatus.warning, /duplicate entry UIDs/);
    assert.notEqual(duplicateStatus.aTokens, '4 tokens');
    await waitForBrowser(cdp, '!window.visualLorebook.state.dirty');
    assert.equal(await cdp.evalJs('window.__auditCards.every(card => card.isConnected)'), true);
    assert.equal(book().entries[0].disable, true);
    assert.equal(book().entries['duplicate-uid-fixture'].disable, true);
    await cdp.evalJs(`document.querySelector(${JSON.stringify(duplicate)}).click()`);
    assert.equal(await cdp.evalJs('document.querySelector("#st-codex-ed-title").value'), 'Duplicate UID fixture');
    await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click()`);

    const originalName = book().extensions.visual_lorebook.categories.find(category => category.id === 'rule').name;
    server.rejectNextEdit();
    await cdp.evalJs(`(() => {
        document.querySelector('#st-codex-manage-categories').click();
        const name = document.querySelector('.st-codex-cat-row[data-id="rule"] .st-codex-cat-name');
        name.value = 'Staged rules';
        name.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#st-codex-cat-done').click();
    })()`);
    await waitForBrowser(cdp, 'document.querySelector(".st-codex-toast")?.textContent.includes("HTTP 503")');
    assert.equal(book().extensions.visual_lorebook.categories.find(category => category.id === 'rule').name, originalName);
    assert.equal(await cdp.evalJs('window.visualLorebook.state.categories.find(category => category.id === "rule").name'), originalName);
    assert.equal(await cdp.evalJs('document.querySelector(".st-codex-cat-row[data-id=rule] .st-codex-cat-name").value'), 'Staged rules');
    const expectedError = consoleErrors.findIndex(error => error.includes('[VisualLorebook] Save failed') && error.includes('HTTP 503'));
    assert.notEqual(expectedError, -1, 'The deliberate 503 is the only allowed error for this fixture');
    consoleErrors.splice(expectedError, 1);
    await cdp.evalJs('document.querySelector("#st-codex-cat-done").click()');
    await waitForBrowser(cdp, '!document.querySelector("#st-codex-cat-done")');
    assert.equal(book().extensions.visual_lorebook.categories.find(category => category.id === 'rule').name, 'Staged rules');
}

async function runTests() {
    const watchdog = setTimeout(() => {
        console.error('Browser test timed out after 90s.');
        process.exit(1);
    }, 90000);
    watchdog.unref();
    const executable = findBrowserExecutable();
    const server = LIVE_URL ? null : startMockServer();
    const cdp = await launchBrowser(executable);
    const consoleErrors = [];
    const pageExceptions = [];

    try {
        await cdp.send('Runtime.enable');
        await cdp.send('Page.enable');
        await cdp.send('DOM.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: WIDTH,
            height: HEIGHT,
            deviceScaleFactor: 1,
            mobile: WIDTH <= 900,
        });
        if (WIDTH <= 900) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });

        cdp.on('Runtime.consoleAPICalled', params => {
            if (params.type === 'error') {
                consoleErrors.push(params.args.map(a => a.value ?? a.description ?? '').join(' '));
            }
        });
        cdp.on('Runtime.exceptionThrown', params => {
            pageExceptions.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
        });

        if (LIVE_URL) {
            await runLiveSmokeTest(cdp);
            const codexErrors = consoleErrors.filter(msg => /VisualLorebook|st-visual-lorebook|st-codex|world-info/i.test(msg));
            assert.deepEqual(codexErrors, [], `Codex console errors: ${codexErrors.join('; ')}`);
            assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
            console.log(`Live SillyTavern smoke test passed at ${WIDTH}x${HEIGHT}.`);
            return;
        }

        const baseUrl = await server.start();
        await cdp.send('Page.navigate', { url: baseUrl });
        await cdp.evalJs(`new Promise((resolve, reject) => {
            const deadline = Date.now() + 10000;
            const tick = () => {
                if (window.visualLorebook) return resolve(true);
                if (Date.now() > deadline) return reject(new Error('Extension did not initialize'));
                setTimeout(tick, 50);
            };
            tick();
        })`);
        await runExternalOpenChecks(cdp);
        await runExternalRouteCheck(cdp);
        await runTopbarShortcutChecks(cdp, server);
        await runFloatingButtonToggleChecks(cdp);
        await cdp.evalJs(`(async () => {
            await window.visualLorebook.open();
            await new Promise(r => setTimeout(r, 250));
        })()`);

        await assertWindowLayout(cdp);
        if (WIDTH > 900) await runWindowBackdropChecks(cdp, server);
        if (WIDTH <= 768) console.log('Codex window fills the mobile viewport edge-to-edge.');

        // 1. Header control group & removed UI checks
        const layoutChecks = await cdp.evalJs(`(() => {
            const worldGroup = document.querySelector('.st-codex-world-group');
            const select = worldGroup?.querySelector('#st-codex-world-select');
            const addBook = worldGroup?.querySelector('#st-codex-new-book');
            const cards = [...document.querySelectorAll('.st-codex-card')];
            const card0 = document.querySelector('.st-codex-card[data-uid="0"]');
            const card1 = document.querySelector('.st-codex-card[data-uid="1"]');
            const card2 = document.querySelector('.st-codex-card[data-uid="2"]');
            const card3 = document.querySelector('.st-codex-card[data-uid="3"]');
            const topTitle0 = card0.querySelector('.st-codex-card-top .st-codex-card-title');
            const switch0 = card0.querySelector('.st-codex-card-top .st-codex-switch');
            const keysBtn0 = card0.querySelector('.st-codex-keys');
            const slidersBtn0 = card0.querySelector('.st-codex-settings-preview');
            const dupBtn0 = card0.querySelector('.st-codex-duplicate');
            const catBar0 = card0.querySelector('.st-codex-cat-bar');
            const descChip2 = card2.querySelector('.st-codex-desc-chip');
            const sectionMeta = document.querySelector('.st-codex-section[data-cat="character"] .st-codex-section-meta');
            const fab = document.querySelector('#st-codex-smart-fab');
            return {
                hasWorldGroup: Boolean(select && addBook),
                noPillbar: !document.querySelector('#st-codex-pillbar') && !document.querySelector('.st-codex-pill'),
                noCardAdd: document.querySelectorAll('.st-codex-card-add').length === 0,
                noCardBadge: document.querySelectorAll('.st-codex-badge').length === 0,
                noSubtitle: document.querySelectorAll('.st-codex-card-subtitle').length === 0,
                noSortOrInfo: !document.querySelector('#st-codex-sort-title') && !document.querySelector('#st-codex-info'),
                noBulkHelperText: !document.querySelector('#st-codex-rail-right')?.textContent?.includes('Select cards, then use Move'),
                compactInToolbar: Boolean(document.querySelector('#st-codex-toolbar .st-codex-toolbar-compact #st-codex-compact')),
                hasSmartRail: Boolean(document.querySelector('#st-codex-rail-right #st-codex-smart-rail')),
                fabHiddenWhenOpen: Boolean(fab && getComputedStyle(fab).display === 'none'),
                card0LeftBorder: getComputedStyle(card0).borderLeftWidth,
                card0CatBarRounded: Boolean(catBar0 && getComputedStyle(catBar0).borderRadius === '999px'),
                card2DescChipText: descChip2?.textContent?.trim(),
                card0TitleTopRow: Boolean(topTitle0 && switch0 && Math.abs(topTitle0.getBoundingClientRect().top - switch0.getBoundingClientRect().top) <= 6),
                card1TitleEllipsisDiff: Math.abs(card1.querySelector('.st-codex-card-title').getBoundingClientRect().top - card1.querySelector('.st-codex-switch').getBoundingClientRect().top) <= 6,
                card0NoStatusBadge: !card0.querySelector('.st-codex-status'),
                card1ConstantBadge: card1.querySelector('.st-codex-status-constant')?.textContent?.trim(),
                card2VectorizedBadge: card2.querySelector('.st-codex-status-vectorized')?.textContent?.trim(),
                card3DisabledOpacity: getComputedStyle(card3).opacity,
                switchSize: [getComputedStyle(switch0).width, getComputedStyle(switch0).height],
                keysBorderTop: getComputedStyle(keysBtn0).borderTopWidth,
                slidersBorderTop: getComputedStyle(slidersBtn0).borderTopWidth,
                slidersRestingOpacity: getComputedStyle(slidersBtn0).opacity,
                dupRestingOpacity: getComputedStyle(dupBtn0).opacity,
                hasMetaDot: Boolean(card0.querySelector('.st-codex-card-meta .st-codex-meta-sep')),
                sectionMetaText: sectionMeta?.textContent?.replace(/\\s+/g, ' ')?.trim(),
                emptyRuleGridVisible: Boolean(document.querySelector('.st-codex-section[data-cat="rule"] .st-codex-grid-empty')),
                cardsWithinScroll: (() => {
                    const sr = document.querySelector('#st-codex-scroll').getBoundingClientRect();
                    return cards.every(c => c.getBoundingClientRect().right <= sr.right + 1);
                })(),
                noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
            };
        })()`);

        assert.equal(layoutChecks.cardsWithinScroll, true, 'All cards must stay within the scroll container width');
        assert.equal(layoutChecks.noPageOverflow, true, 'Page must not overflow horizontally');

        assert.equal(layoutChecks.hasWorldGroup, true);
        assert.equal(layoutChecks.noPillbar, true);
        assert.equal(layoutChecks.noCardAdd, true);
        assert.equal(layoutChecks.noCardBadge, true);
        assert.equal(layoutChecks.noSubtitle, true);
        assert.equal(layoutChecks.noSortOrInfo, true);
        assert.equal(layoutChecks.noBulkHelperText, true);
        assert.equal(layoutChecks.compactInToolbar, true);
        assert.equal(layoutChecks.hasSmartRail, true);
        assert.equal(layoutChecks.fabHiddenWhenOpen, true);
        assert.equal(layoutChecks.card0LeftBorder, '1px');
        assert.equal(layoutChecks.card0CatBarRounded, true);
        assert.equal(layoutChecks.card2DescChipText, 'AI Description');
        if (SCREENSHOT_DIR) await saveShot(cdp, WIDTH <= 900 ? 'mobile-dashboard' : 'desktop-dashboard');
        assert.equal(layoutChecks.card0TitleTopRow, true);
        assert.equal(layoutChecks.card1TitleEllipsisDiff, true);
        assert.equal(layoutChecks.card0NoStatusBadge, true);
        assert.equal(layoutChecks.card1ConstantBadge, 'Constant');
        assert.equal(layoutChecks.card2VectorizedBadge, 'Vectorized');
        assert.equal(Number(layoutChecks.card3DisabledOpacity).toFixed(2), '0.55');
        assert.deepEqual(layoutChecks.switchSize, ['28px', '16px']);
        assert.equal(layoutChecks.keysBorderTop, '0px');
        assert.equal(layoutChecks.slidersBorderTop, '0px');
        assert.equal(layoutChecks.hasMetaDot, true);
        assert.match(layoutChecks.sectionMetaText, /1 entry · \d+ tokens/);
        assert.equal(layoutChecks.emptyRuleGridVisible, true);
        if (WIDTH > 900) {
            assert.equal(layoutChecks.slidersRestingOpacity, '0');
            assert.equal(layoutChecks.dupRestingOpacity, '0');
        } else {
            assert.equal(layoutChecks.slidersRestingOpacity, '1');
            assert.equal(layoutChecks.dupRestingOpacity, '1');
        }

        // 2. Hover & focus reveal + pinned settings preview keeps icon visible
        await cdp.send('Page.bringToFront');
        if (WIDTH > 900) {
            const cardRect = await cdp.evalJs(`(() => {
                const r = document.querySelector('.st-codex-card[data-uid="0"]').getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            })()`);
            await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cardRect.x, y: cardRect.y });
            await cdp.evalJs(`new Promise(r => setTimeout(r, 180))`);
            const hoverReveal = await cdp.evalJs(`({
                slidersHoverOpacity: getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview')).opacity,
                dupHoverOpacity: getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-duplicate')).opacity,
            })`);
            assert.equal(hoverReveal.slidersHoverOpacity, '1');
            assert.equal(hoverReveal.dupHoverOpacity, '1');
            await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
            await cdp.evalJs(`new Promise(r => setTimeout(r, 180))`);
            assert.equal(await cdp.evalJs(`getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview')).opacity`), '0');
        }

        await cdp.evalJs(`(async () => {
            document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview').focus();
            await new Promise(r => setTimeout(r, 180));
        })()`);
        const focusReveal = await cdp.evalJs(`({
            slidersFocusOpacity: getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview')).opacity,
            dupFocusOpacity: getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-duplicate')).opacity,
        })`);
        assert.equal(focusReveal.slidersFocusOpacity, '1');
        assert.equal(focusReveal.dupFocusOpacity, '1');

        // Click to pin keys & settings popovers
        await cdp.evalJs(`document.querySelector('.st-codex-card[data-uid="0"] .st-codex-keys').click()`);
        const keysPopoverText = await cdp.evalJs(`document.querySelector('#st-codex-card-preview')?.textContent`);
        assert.match(keysPopoverText, /Trigger keys/);
        assert.match(keysPopoverText, /silverleaf/);

        await cdp.evalJs(`(async () => {
            document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview').click();
            await new Promise(r => setTimeout(r, 180));
        })()`);
        const settingsPinned = await cdp.evalJs(`({
            heading: document.querySelector('#st-codex-card-preview h3')?.textContent,
            pinned: document.querySelector('#st-codex-card-preview')?.hasAttribute('data-pinned'),
            slidersOpacityWhilePinned: getComputedStyle(document.querySelector('.st-codex-card[data-uid="0"] .st-codex-settings-preview')).opacity,
        })`);
        assert.equal(settingsPinned.heading, 'Entry settings');
        assert.equal(settingsPinned.pinned, true);
        assert.equal(settingsPinned.slidersOpacityWhilePinned, '1');
        await cdp.evalJs(`document.querySelector('.st-codex-preview-dismiss').click()`);

        // 3. Bulk Edit zero layout shift (on desktop) & right-rail sync
        const bulkShift = await cdp.evalJs(`(() => {
            const firstHead = document.querySelector('.st-codex-section-head');
            const beforeTop = firstHead.getBoundingClientRect().top;
            const bulkBtn = document.querySelector('#st-codex-bulk-edit');
            const railSwitch = document.querySelector('#st-codex-selection-mode');

            bulkBtn.click();
            const activeTop = document.querySelector('.st-codex-section-head').getBoundingClientRect().top;
            const activeSynced = railSwitch.checked && bulkBtn.getAttribute('aria-pressed') === 'true'
                && !document.querySelector('#st-codex-selbar').hidden
                && document.querySelector('#st-codex-bulk-hint').hidden;

            railSwitch.click();
            const restoredTop = document.querySelector('.st-codex-section-head').getBoundingClientRect().top;
            const inactiveSynced = !railSwitch.checked && bulkBtn.getAttribute('aria-pressed') === 'false'
                && document.querySelector('#st-codex-selbar').hidden
                && !document.querySelector('#st-codex-bulk-hint').hidden;

            return { beforeTop, activeTop, restoredTop, activeSynced, inactiveSynced };
        })()`);
        assert.equal(bulkShift.activeSynced, true);
        assert.equal(bulkShift.inactiveSynced, true);
        if (WIDTH > 900) {
            assert.equal(bulkShift.activeTop, bulkShift.beforeTop, `Expected 0px layout shift on desktop, got ${bulkShift.activeTop - bulkShift.beforeTop}px`);
            assert.equal(bulkShift.restoredTop, bulkShift.beforeTop);
        }

        if (PREVIEW === 'bulk') {
            await cdp.evalJs(`
                document.querySelector('#st-codex-bulk-edit').click();
                document.querySelector('.st-codex-card[data-uid="0"]').click();
                document.querySelector('.st-codex-card[data-uid="2"]').click();
            `);
            if (SCREENSHOT) {
                const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'));
            }
            assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
            assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
            return;
        }

        if (PREVIEW === 'library') {
            await cdp.evalJs(`
                if (document.querySelector('#st-codex-rail-left.is-collapsed')) {
                    document.querySelector('#st-codex-rail-left .st-codex-rail-toggle').click();
                }
            `);
            if (SCREENSHOT) {
                const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'));
            }
            assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
            assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
            return;
        }

        if (PREVIEW === 'options') {
            await cdp.evalJs(`
                if (document.querySelector('#st-codex-rail-right.is-collapsed')) {
                    document.querySelector('#st-codex-rail-right .st-codex-rail-toggle').click();
                }
            `);
            if (SCREENSHOT) {
                const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'));
            }
            assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
            assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
            return;
        }

        if (PREVIEW === 'dashboard') {
            if (SCREENSHOT) {
                const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'));
            }
            assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
            assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
            return;
        }

        // 3b. Narrow viewport drawer behavior (< 900px) & wrapping Bulk Edit check
        if (WIDTH <= 900) {
            await assertNarrowDrawers(cdp);
            assert.equal(await cdp.evalJs(`(() => {
                const bulkEdit = document.querySelector('#st-codex-bulk-edit');
                bulkEdit.click();
                const bulkNoOverflow = document.documentElement.scrollWidth <= window.innerWidth;
                bulkEdit.click();
                return bulkNoOverflow;
            })()`), true);
        }

        // 4. Compact mode test
        await cdp.evalJs(`document.querySelector('#st-codex-compact').click()`);
        const compactCheck = await cdp.evalJs(`(() => {
            const card0 = document.querySelector('.st-codex-card[data-uid="0"]');
            const title0 = card0.querySelector('.st-codex-card-title');
            const sw0 = card0.querySelector('.st-codex-switch');
            return {
                compact: document.querySelector('#st-codex-overlay').classList.contains('st-codex-compact'),
                topAligned: Math.abs(title0.getBoundingClientRect().top - sw0.getBoundingClientRect().top) <= 6,
            };
        })()`);
        assert.deepEqual(compactCheck, { compact: true, topAligned: true });
        await cdp.evalJs(`document.querySelector('#st-codex-compact').click()`);

        // 5. Drag & drop into an empty section ("rule") without placeholder card, plus intra-section reorder
        await cdp.evalJs(`(async () => {
            const card = document.querySelector('.st-codex-card[data-uid="0"]');
            const emptyGrid = document.querySelector('.st-codex-section[data-cat="rule"] .st-codex-grid-empty');
            const dt = new DataTransfer();
            card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
            emptyGrid.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
            emptyGrid.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
            card.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
            await new Promise(r => setTimeout(r, 150));
        })()`);
        const afterDrop = await cdp.evalJs(`({
            inRule: Boolean(document.querySelector('.st-codex-section[data-cat="rule"] .st-codex-card[data-uid="0"]')),
            characterEmpty: Boolean(document.querySelector('.st-codex-section[data-cat="character"] .st-codex-grid-empty')),
        })`);
        assert.deepEqual(afterDrop, { inRule: true, characterEmpty: true });
        assert.equal(booksPersistedCat(server.books['Codex Test Book'], '0'), 'rule');

        // Also drag card 1 into "rule" before card 0 to test intra-category ordering
        await cdp.evalJs(`(async () => {
            const card1 = document.querySelector('.st-codex-card[data-uid="1"]');
            const card0 = document.querySelector('.st-codex-card[data-uid="0"]');
            const dt = new DataTransfer();
            card1.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
            card0.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: card0.getBoundingClientRect().left + 2, clientY: card0.getBoundingClientRect().top + 2 }));
            card0.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
            card1.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
            await new Promise(r => setTimeout(r, 150));
        })()`);
        const ruleOrder = await cdp.evalJs(`[...document.querySelectorAll('.st-codex-section[data-cat="rule"] .st-codex-card')].map(c => c.dataset.uid)`);
        assert.deepEqual(ruleOrder, ['1', '0']);

        // 6. Bulk actions: Select all visible, Clear, Disable, Enable & Move back
        await cdp.evalJs(`(async () => {
            document.querySelector('#st-codex-bulk-edit').click();
            document.querySelector('#st-codex-select-all').click();
        })()`);
        assert.equal(await cdp.evalJs(`document.querySelector('#st-codex-selcount').textContent`), '4 selected');
        await cdp.evalJs(`document.querySelector('#st-codex-sel-clear').click()`);
        assert.equal(await cdp.evalJs(`document.querySelector('#st-codex-selcount').textContent`), '0 selected');

        await cdp.evalJs(`(async () => {
            document.querySelector('.st-codex-card[data-uid="0"]').click();
            document.querySelector('#st-codex-sel-disable').click();
            await new Promise(r => setTimeout(r, 150));
        })()`);
        assert.equal(server.books['Codex Test Book'].entries['0'].disable, true);

        await cdp.evalJs(`(async () => {
            document.querySelector('#st-codex-sel-enable').click();
            await new Promise(r => setTimeout(r, 150));
            const selCat = document.querySelector('#st-codex-sel-category');
            selCat.value = 'character';
            document.querySelector('#st-codex-sel-move').click();
            await new Promise(r => setTimeout(r, 150));
            document.querySelector('#st-codex-bulk-edit').click();
        })()`);
        assert.equal(server.books['Codex Test Book'].entries['0'].disable, false);
        assert.equal(booksPersistedCat(server.books['Codex Test Book'], '0'), 'character');

        // 7. Entry Editor: zero-resize toggle between Trigger Keys and Description, Summarize, non-destructive stashing, XSS safety, legacy preservation
        await cdp.evalJs(`document.querySelector('.st-codex-card[data-uid="0"]').click()`);
        if (SCREENSHOT_DIR) await saveShot(cdp, WIDTH <= 900 ? 'mobile-editor-keys' : 'desktop-editor-keys');
        const editorInit = await cdp.evalJs(`(() => {
            const modalRect = document.querySelector('.st-codex-modal').getBoundingClientRect();
            const panelRect = document.querySelector('.st-codex-entry-keywords').getBoundingClientRect();
            return {
                noImportance: !document.querySelector('#st-codex-ed-importance') && !document.querySelector('#st-codex-importance-list'),
                keysVisible: !document.querySelector('#st-codex-ed-keys-pane').hidden,
                descHidden: document.querySelector('#st-codex-ed-description-pane').hidden,
                primaryKeys: document.querySelector('#st-codex-ed-keys').value,
                filterKeys: document.querySelector('#st-codex-ed-secondary').value,
                logicVal: document.querySelector('#st-codex-ed-logic').value,
                selectiveChecked: document.querySelector('#st-codex-ed-selective').checked,
                modalW: Math.round(modalRect.width),
                modalH: Math.round(modalRect.height),
                panelW: Math.round(panelRect.width),
                panelH: Math.round(panelRect.height),
            };
        })()`);
        assert.equal(editorInit.noImportance, true);
        assert.equal(editorInit.keysVisible, true);
        assert.equal(editorInit.descHidden, true);
        assert.equal(editorInit.primaryKeys, 'elara, silverleaf, ranger');
        assert.equal(editorInit.filterKeys, 'moonwood');

        // Switch to Description mode -> zero modal/right-panel resize, hides keys & filter controls, shows Description & Summarize
        await cdp.evalJs(`document.querySelector('[data-right-mode="description"]').click()`);
        const inDescRects = await cdp.evalJs(`(() => {
            const modalRect = document.querySelector('.st-codex-modal').getBoundingClientRect();
            const panelRect = document.querySelector('.st-codex-entry-keywords').getBoundingClientRect();
            return {
                modalW: Math.round(modalRect.width),
                modalH: Math.round(modalRect.height),
                panelW: Math.round(panelRect.width),
                panelH: Math.round(panelRect.height),
            };
        })()`);
        assert.deepEqual(inDescRects, {
            modalW: editorInit.modalW,
            modalH: editorInit.modalH,
            panelW: editorInit.panelW,
            panelH: editorInit.panelH,
        }, 'Modal & right panel must maintain 0px resize across Trigger Keys <-> Description');

        // Test Summarize inline validation + AI generation
        await cdp.evalJs(`(async () => {
            const contentEl = document.querySelector('#st-codex-ed-content');
            const orig = contentEl.value;
            contentEl.value = '   ';
            document.querySelector('#st-codex-ed-summarize').click();
            await new Promise(r => setTimeout(r, 40));
            window.__emptySumFeedback = {
                hidden: document.querySelector('#st-codex-ed-desc-feedback').hidden,
                isErr: document.querySelector('#st-codex-ed-desc-feedback').classList.contains('is-error'),
            };
            contentEl.value = orig;
            document.querySelector('#st-codex-ed-summarize').click();
            await new Promise(r => setTimeout(r, 80));
            window.__sumResult = {
                desc: document.querySelector('#st-codex-ed-description').value,
                contentKept: contentEl.value === orig,
                isOk: document.querySelector('#st-codex-ed-desc-feedback').classList.contains('is-ok'),
            };
        })()`);
        const sumChecks = await cdp.evalJs(`({ empty: window.__emptySumFeedback, ok: window.__sumResult })`);
        assert.deepEqual(sumChecks.empty, { hidden: false, isErr: true });
        assert.equal(sumChecks.ok.desc, 'Triggers when characters visit Moonwood or investigate Elara.');
        assert.equal(sumChecks.ok.contentKept, true);
        assert.equal(sumChecks.ok.isOk, true);

        const xssPayload = 'Hero bio <img src=x onerror="window.__xssTriggered=true">';
        await cdp.evalJs(`
            document.querySelector('#st-codex-ed-description').value = ${JSON.stringify(xssPayload)};
            document.querySelector('#st-codex-ed-description').dispatchEvent(new Event('input', { bubbles: true }));
        `);
        if (SCREENSHOT_DIR) await saveShot(cdp, WIDTH <= 900 ? 'mobile-editor-desc' : 'desktop-editor-desc');
        const inDescMode = await cdp.evalJs(`({
            keysPaneHidden: document.querySelector('#st-codex-ed-keys-pane').hidden,
            descPaneHidden: document.querySelector('#st-codex-ed-description-pane').hidden,
            modePressed: document.querySelector('[data-right-mode="description"]').getAttribute('aria-pressed'),
            keysRectLen: document.querySelector('#st-codex-ed-keys').getClientRects().length,
            filterRectLen: document.querySelector('#st-codex-ed-selective').getClientRects().length,
        })`);
        assert.deepEqual(inDescMode, { keysPaneHidden: true, descPaneHidden: false, modePressed: 'true', keysRectLen: 0, filterRectLen: 0 });

        if (PREVIEW === 'editor') {
            await cdp.evalJs(`document.querySelector('.st-codex-toast')?.classList.remove('st-codex-toast-show')`);
            await cdp.evalJs(`new Promise(r => setTimeout(r, 80))`);
            if (SCREENSHOT) {
                const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'));
            }
            assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
            assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
            return;
        }

        // Switch back to Trigger Keys -> non-destructive check!
        await cdp.evalJs(`document.querySelector('[data-right-mode="keys"]').click()`);
        const restoredKeys = await cdp.evalJs(`({
            primaryKeys: document.querySelector('#st-codex-ed-keys').value,
            filterKeys: document.querySelector('#st-codex-ed-secondary').value,
            logicVal: document.querySelector('#st-codex-ed-logic').value,
            selectiveChecked: document.querySelector('#st-codex-ed-selective').checked,
        })`);
        assert.equal(restoredKeys.primaryKeys, 'elara, silverleaf, ranger');
        assert.equal(restoredKeys.filterKeys, 'moonwood');
        assert.equal(restoredKeys.logicVal, editorInit.logicVal);
        assert.equal(restoredKeys.selectiveChecked, true);

        // Switch back to Description -> verify draft persisted and triggers unsaved-changes dialog
        await cdp.evalJs(`document.querySelector('[data-right-mode="description"]').click()`);
        assert.equal(await cdp.evalJs(`document.querySelector('#st-codex-ed-description').value`), xssPayload);

        // Click Cancel -> unsaved-changes modal appears -> choose "Keep editing"
        await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click()`);
        const hasUnsavedPrompt = await cdp.evalJs(`Boolean(document.querySelector('[data-choice="keep"]'))`);
        assert.equal(hasUnsavedPrompt, true);
        await cdp.evalJs(`document.querySelector('[data-choice="keep"]').click()`);
        await cdp.evalJs(`new Promise(r => setTimeout(r, 60))`);

        // Save Entry -> verify saved JSON, XSS safety, legacy importanceLabel preserved, and reopen restores mode
        await cdp.evalJs(`(async () => {
            document.querySelector('#st-codex-ed-save').click();
            await new Promise(r => setTimeout(r, 150));
        })()`);
        const savedEntry0 = server.books['Codex Test Book'].entries['0'];
        assert.equal(savedEntry0.extensions.visual_lorebook.triggerMode, 'description');
        assert.equal(savedEntry0.extensions.visual_lorebook.description, xssPayload);
        assert.equal(savedEntry0.extensions.visual_lorebook.importanceLabel, 'Critical');
        assert.equal(savedEntry0.extensions.visual_lorebook.customLegacyTag, 'keep-me');
        assert.deepEqual(savedEntry0.key, []);
        assert.deepEqual(savedEntry0.keysecondary, []);
        assert.deepEqual(savedEntry0.extensions.visual_lorebook.stashedKey, ['elara', 'silverleaf', 'ranger']);
        assert.deepEqual(savedEntry0.extensions.visual_lorebook.stashedKeySecondary, ['moonwood']);
        assert.equal(await cdp.evalJs(`Boolean(window.__xssTriggered)`), false);

        // Reopen -> opens directly in Description mode with exact text & stashed keys visible in Trigger Keys pane, then test round-trip restore
        await cdp.evalJs(`document.querySelector('.st-codex-card[data-uid="0"]').click()`);
        assert.equal(await cdp.evalJs(`document.querySelector('#st-codex-ed-description').value`), xssPayload);
        assert.equal(await cdp.evalJs(`document.querySelector('#st-codex-ed-keys-pane').hidden`), true);
        await cdp.evalJs(`(async () => {
            document.querySelector('[data-right-mode="keys"]').click();
            document.querySelector('#st-codex-ed-save').click();
            await new Promise(r => setTimeout(r, 150));
        })()`);
        const restoredEntry0 = server.books['Codex Test Book'].entries['0'];
        assert.equal(restoredEntry0.extensions.visual_lorebook.triggerMode, 'keys');
        assert.deepEqual(restoredEntry0.key, ['elara', 'silverleaf', 'ranger']);
        assert.deepEqual(restoredEntry0.keysecondary, ['moonwood']);
        assert.equal('stashedKey' in restoredEntry0.extensions.visual_lorebook, false);

        // Put back in Description mode & check cancel discard prompt cleanly
        await cdp.evalJs(`document.querySelector('.st-codex-card[data-uid="0"]').click()`);
        await cdp.evalJs(`document.querySelector('[data-right-mode="description"]').click()`);
        await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click()`);
        assert.equal(await cdp.evalJs(`Boolean(document.querySelector('[data-choice="discard"]'))`), true);
        await cdp.evalJs(`document.querySelector('[data-choice="discard"]').click()`);
        await cdp.evalJs(`new Promise(r => setTimeout(r, 60))`);

        // 8. Duplicate preserves description + keys and does not write importanceLabel
        await cdp.evalJs(`document.querySelector('.st-codex-card[data-uid="2"] .st-codex-duplicate').click()`);
        const dupState = await cdp.evalJs(`({
            title: document.querySelector('#st-codex-ed-title').value,
            desc: document.querySelector('#st-codex-ed-description').value,
            keys: document.querySelector('#st-codex-ed-keys').value,
            mode: document.querySelector('[data-right-mode="description"]').getAttribute('aria-pressed'),
        })`);
        assert.equal(dupState.title, 'Sunspire Observatory (copy)');
        assert.equal(dupState.desc, 'Used when visiting the eastern cliffs.');
        assert.equal(dupState.keys, 'sunspire, observatory');
        assert.equal(dupState.mode, 'true');
        await cdp.evalJs(`document.querySelector('#st-codex-ed-cancel').click()`);

        // 9. New entry omits importanceLabel and stashes keys when created in Description mode
        await cdp.evalJs(`(async () => {
            document.querySelector('.st-codex-section[data-cat="rule"] .st-codex-section-add').click();
            document.querySelector('#st-codex-ed-title').value = 'New Rule';
            document.querySelector('[data-right-mode="description"]').click();
            document.querySelector('#st-codex-ed-description').value = 'Rule desc';
            document.querySelector('#st-codex-ed-save').click();
            await new Promise(r => setTimeout(r, 150));
        })()`);
        const newEntry = Object.values(server.books['Codex Test Book'].entries).find(e => e.comment === 'New Rule');
        assert.ok(newEntry);
        assert.equal('importanceLabel' in newEntry.extensions.visual_lorebook, false);
        assert.equal(newEntry.extensions.visual_lorebook.triggerMode, 'description');
        assert.equal(newEntry.extensions.visual_lorebook.description, 'Rule desc');

        await runAuditEditorChecks(cdp, server, consoleErrors);

        // 10. Right-rail Smart Lorebook sync + Standalone Smart Lorebook Modal + Floating Button
        await cdp.evalJs(`(async () => {
            document.querySelector('#st-codex-smart-enable').click();
            const swipeSel = document.querySelector('#st-codex-smart-swipe');
            swipeSel.value = 'reevaluate';
            swipeSel.dispatchEvent(new Event('change', { bubbles: true }));
            document.querySelector('#st-codex-smart-configure').click();
            await new Promise(r => setTimeout(r, 80));
        })()`);
        const modalOverCodex = await cdp.evalJs(`({
            modalOpen: Boolean(document.querySelector('.st-codex-smart-modal')),
            codexStillOpen: window.visualLorebook.isOpen(),
            enabledSynced: document.querySelector('#st-codex-sm-enabled').checked,
            swipeSynced: document.querySelector('#st-codex-sm-swipe').value,
            railPill: document.querySelector('#st-codex-smart-pill').textContent.trim(),
        })`);
        assert.deepEqual(modalOverCodex, {
            modalOpen: true,
            codexStillOpen: true,
            enabledSynced: true,
            swipeSynced: 'reevaluate',
            railPill: 'On',
        });
        assert.equal(await cdp.evalJs('document.activeElement?.id'), 'st-codex-sm-tab-general');
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
        assert.equal(await cdp.evalJs('document.activeElement?.id'), 'st-codex-sm-tab-connection');

        await cdp.evalJs(`(async () => {
            document.querySelector('[data-sm-tab="connection"]').click();
            const modeSel = document.querySelector('#st-codex-sm-conn-mode');
            modeSel.value = 'profile';
            modeSel.dispatchEvent(new Event('change', { bubbles: true }));
            const profSel = document.querySelector('#st-codex-sm-profile');
            profSel.value = 'prof-fast';
            profSel.dispatchEvent(new Event('change', { bubbles: true }));
            document.querySelector('#st-codex-sm-test-conn').click();
            await new Promise(r => setTimeout(r, 80));
        })()`);
        if (SCREENSHOT_DIR) await saveShot(cdp, WIDTH <= 900 ? 'mobile-smart-modal' : 'desktop-smart-modal');
        const testConnRes = await cdp.evalJs(`({
            isOk: document.querySelector('#st-codex-sm-test-status').classList.contains('is-ok'),
            text: document.querySelector('#st-codex-sm-test-status').textContent,
        })`);
        assert.equal(testConnRes.isOk, true);
        assert.match(testConnRes.text, /Fast Router/);

        await cdp.evalJs(`window.__failConnection = true; document.querySelector('#st-codex-sm-test-conn').click()`);
        await waitForBrowser(cdp, 'document.querySelector("#st-codex-sm-test-status").classList.contains("is-error")');
        const diagnosticText = await cdp.evalJs(`[
            document.querySelector('#st-codex-sm-test-status').textContent,
            document.querySelector('#st-codex-sm-diagnostics').textContent,
        ]`);
        for (const message of diagnosticText) {
            assert.match(message, /Unsupported temperature.*\[redacted\]/);
            assert.doesNotMatch(message, /privatefixture/);
        }
        await cdp.evalJs('window.__failConnection = false');

        await cdp.evalJs(`(() => {
            window.__holdConnection = new Promise(resolve => { window.__finishConnection = resolve; });
            document.querySelector('#st-codex-sm-test-conn').click();
            const mode = document.querySelector('#st-codex-sm-conn-mode');
            mode.value = 'active';
            mode.dispatchEvent(new Event('change', { bubbles: true }));
            window.__finishConnection();
        })()`);
        await waitForBrowser(cdp, '!document.querySelector("#st-codex-sm-test-conn").disabled');
        assert.equal(await cdp.evalJs('document.querySelector("#st-codex-sm-test-status").hidden'), true);

        // Escape must close ONLY the Smart Lorebook modal, keeping Codex open!
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await cdp.evalJs(`new Promise(r => setTimeout(r, 60))`);
        const afterEscape = await cdp.evalJs(`({
            smartModalGone: !document.querySelector('.st-codex-smart-modal'),
            codexStillOpen: window.visualLorebook.isOpen(),
        })`);
        assert.deepEqual(afterEscape, { smartModalGone: true, codexStillOpen: true });

        // Close Codex -> Floating button appears cleanly and opens standalone Smart Modal on main page
        await cdp.evalJs(`document.querySelector('#st-codex-close').click()`);
        await cdp.evalJs(`new Promise(r => setTimeout(r, 80))`);
        const fabOutside = await cdp.evalJs(`(() => {
            const fab = document.querySelector('#st-codex-smart-fab');
            return {
                codexClosed: !window.visualLorebook.isOpen(),
                visible: getComputedStyle(fab).display !== 'none',
                isEnabled: fab.classList.contains('is-enabled'),
            };
        })()`);
        assert.deepEqual(fabOutside, { codexClosed: true, visible: true, isEnabled: true });
        if (SCREENSHOT_DIR) await saveShot(cdp, WIDTH <= 900 ? 'mobile-chat-fab' : 'desktop-chat-fab');
        await runFabDragChecks(cdp);

        if (SCREENSHOT) {
            const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'));
        }

        assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join('; ')}`);
        assert.deepEqual(pageExceptions, [], `Uncaught page exceptions: ${pageExceptions.join('; ')}`);
        console.log(`Browser regression tests passed at ${WIDTH}x${HEIGHT}${PREVIEW ? ` (preview=${PREVIEW})` : ''}.`);
    } finally {
        await cdp.close();
        if (server) await server.stop();
    }
}

function booksPersistedCat(book, key) {
    return book?.entries?.[key]?.extensions?.visual_lorebook?.categoryId;
}

runTests().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
