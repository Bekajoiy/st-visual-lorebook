import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractCssSelectors(css) {
    // Strip CSS comments first, then walk top-level blocks outside @keyframes.
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [];
    let i = 0;
    let depth = 0;
    let atRuleDepthStack = [];
    let buf = '';

    while (i < clean.length) {
        const ch = clean[i];
        if (ch === '{') {
            const header = buf.trim();
            buf = '';
            if (header.startsWith('@')) {
                atRuleDepthStack.push({ depth, isKeyframes: /^@keyframes\b/i.test(header) });
            } else {
                const insideKeyframes = atRuleDepthStack.some(rule => rule.isKeyframes);
                if (!insideKeyframes) {
                    selectors.push(...header.split(',').map(s => s.trim()).filter(Boolean));
                }
            }
            depth++;
        } else if (ch === '}') {
            buf = '';
            depth--;
            while (atRuleDepthStack.length && atRuleDepthStack.at(-1).depth >= depth) {
                atRuleDepthStack.pop();
            }
        } else if (ch === ';') {
            buf = '';
        } else {
            buf += ch;
        }
        i++;
    }
    return selectors;
}

test('manifest.json points to existing extension files and its interceptor', () => {
    const manifest = JSON.parse(read('manifest.json'));
    assert.equal(manifest.version, '1.11.0');
    assert.equal(manifest.display_name, 'Visual Lorebook / Codex');
    assert.equal(manifest.author, 'Bekajoiy');
    assert.equal(manifest.homePage, 'https://github.com/Bekajoiy/st-visual-lorebook');
    assert.equal(manifest.auto_update, true);
    assert.equal(typeof manifest.loading_order, 'number');
    assert.equal(Array.isArray(manifest.requires), true);
    assert.equal(Array.isArray(manifest.optional), true);
    const readme = read('README.md');
    assert.ok(readme.startsWith('# Visual Lorebook / Codex\n'));
    assert.ok(readme.includes('## Changelog'));
    assert.ok(readme.includes(`### ${manifest.version}`));
    assert.ok(readme.includes(manifest.homePage));
    const shots = [...readme.matchAll(/docs\/screenshots\/[\w.-]+\.png/g)].map(match => match[0]);
    assert.equal(shots.length, 8, 'Expected all 8 screenshot references in README.md');
    for (const rel of shots) {
        const full = path.join(ROOT, rel);
        assert.equal(fs.existsSync(full), true, `Missing screenshot ${rel}`);
        assert.ok(fs.statSync(full).size > 0, `Empty screenshot ${rel}`);
    }
    assert.equal(manifest.generate_interceptor, 'visualLorebookSmartInterceptor');
    assert.equal(manifest.js, 'index.js');
    assert.equal(manifest.css, 'style.css');
    for (const file of [
        'index.js', 'style.css', 'README.md', 'LICENSE', '.gitignore', 'docs/HANDOFF.md',
        'src/store.js', 'src/ui.js', 'src/editor.js', 'src/dragdrop.js',
        'src/previews.js', 'src/native-cache.js', 'src/thumbnail-crop.js',
        'src/smart-settings.js', 'src/smart-ai.js', 'src/smart-lorebook.js', 'src/smart-modal.js',
    ]) {
        assert.equal(fs.existsSync(path.join(ROOT, file)), true, `Missing ${file}`);
    }
    assert.equal(fs.existsSync(path.join(ROOT, 'SMART_LOREBOOK_HANDOFF.md')), false, 'Legacy root handoff file should be relocated to docs/HANDOFF.md');
});

test('style.css strictly scopes every selector under .st-codex-* or #st-codex-*', () => {
    const css = read('style.css');
    const selectors = extractCssSelectors(css);
    assert.ok(selectors.length > 50, 'Expected parsed CSS selectors');
    for (const selector of selectors) {
        assert.match(selector, /(?:\.st-codex-|#st-codex-)/, `Unscoped CSS selector found: ${selector}`);
    }
});

test('style.css contains a CSS image glyph escape and no stray control characters', () => {
    const style = read('style.css');
    assert.doesNotMatch(style, /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/);
    assert.match(style, /\.st-codex-thumb-broken::after\s*\{\s*content:\s*"\\f03e"/);
});

test('dead selectors and orphaned legacy references are absent', () => {
    const style = read('style.css');
    const code = [
        'index.js', 'src/store.js', 'src/ui.js', 'src/editor.js', 'src/dragdrop.js',
        'src/previews.js', 'src/native-cache.js', 'src/thumbnail-crop.js',
        'src/smart-settings.js', 'src/smart-ai.js', 'src/smart-lorebook.js', 'src/smart-modal.js',
    ]
        .map(read)
        .join('\n');

    const forbiddenInAll = [
        'IMPORTANCE_LABELS',
        'entrySubtitle',
        'st-codex-pillbar',
        'st-codex-pill',
        'st-codex-card-add',
        'st-codex-badge',
        'st-codex-card-subtitle',
        'st-codex-imp-',
        'st-codex-status-keyword',
        'st-codex-status-disabled',
        'st-codex-main-tools',
        'st-codex-sort-heading',
        'st-codex-rail-info',
        'st-codex-sort-title',
        'st-codex-sort-tokens',
        'sortEntries',
        'renderInfo',
        'activeCategory',
    ];
    for (const token of forbiddenInAll) {
        assert.equal(style.includes(token), false, `Dead selector/token in style.css: ${token}`);
        assert.equal(code.includes(token), false, `Orphaned reference in JS: ${token}`);
    }
    assert.equal(code.includes('importanceLabel'), false, 'importanceLabel must not be referenced in JS');
});

test('layout, switch, and disabled-card invariants remain intact', () => {
    const style = read('style.css');
    assert.match(style, /height:\s*100dvh;/);
    assert.match(style, /\.st-codex-sections\s*\{\s*max-width:\s*1120px;/);
    assert.match(style, /\.st-codex-card\.st-codex-disabled\s*\{\s*opacity:\s*0\.55;/);
    assert.match(style, /\.st-codex-switch\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*16px;/);
    assert.match(style, /\.st-codex-switch\.is-on span\s*\{[\s\S]*?background:\s*#34d399;/);

    const ui = read('src/ui.js');
    assert.match(ui, /window\.matchMedia\('\(max-width: 900px\)'\)/);
});

function findSillyTavernRoot(startDir) {
    let dir = startDir;
    for (let i = 0; i < 6; i++) {
        if (fs.existsSync(path.join(dir, 'public', 'scripts', 'world-info.js'))) return dir;
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    return null;
}

test('SillyTavern host source contract matches verified APIs', t => {
    const stRoot = process.env.TEST_ST_ROOT || findSillyTavernRoot(ROOT);
    if (!stRoot) {
        t.skip('Skipped: standalone extension directory outside a SillyTavern source tree.');
        return;
    }
    const wiSource = fs.readFileSync(path.join(stRoot, 'public', 'scripts', 'world-info.js'), 'utf8');
    assert.match(wiSource, /export\s+(?:let|const|var)\s+worldInfoCache\b/);
    assert.match(wiSource, /export\s+(?:async\s+)?function\s+createWorldInfoEntry\b/);
    assert.match(wiSource, /export\s+(?:async\s+)?function\s+splitKeywordsAndRegexes\b/);
    assert.match(wiSource, /WORLDINFO_ENTRIES_LOADED, \{ globalLore, characterLore, chatLore, personaLore \}/);
    assert.match(wiSource, /WORLDINFO_SCAN_DONE, args/);
    assert.match(wiSource, /WORLD_INFO_ACTIVATED, arg/);
    assert.match(wiSource, /\$\('#WIDrawerIcon'\)\.trigger\('click'\)/);
    const html = fs.readFileSync(path.join(stRoot, 'public', 'index.html'), 'utf8');
    assert.match(html, /<div id="WI-SP-button" class="drawer">\s*<div class="drawer-toggle drawer-header">\s*<div id="WIDrawerIcon"[^>]*><\/div>\s*<\/div>\s*<div id="WorldInfo" class="drawer-content closedDrawer">/);
    const script = fs.readFileSync(path.join(stRoot, 'public', 'script.js'), 'utf8');
    assert.match(script, /\$\('\.drawer-toggle'\)\.on\('click', doNavbarIconClick\)/);
    assert.match(script, /drawerWasOpenAlready = \$\(this\)\.parent\(\)\.find\('\.drawer-content'\)\.hasClass\('openDrawer'\)/);
    assert.match(script, /setExtensionPrompt\(inject_ids\.QUIET_PROMPT,[^\n]*true\);\s*const chatForWI/);
});

test('SillyTavern 1.19.0 saved-profile transport preserves its argument and payload contracts', t => {
    const stRoot = process.env.TEST_ST_ROOT || findSillyTavernRoot(ROOT);
    if (!stRoot) return t.skip('Set TEST_ST_ROOT to the SillyTavern installation.');
    const readHost = file => fs.readFileSync(path.join(stRoot, file), 'utf8');
    assert.equal(JSON.parse(readHost('package.json')).version, '1.19.0');
    const shared = readHost('public/scripts/extensions/shared.js');
    const custom = readHost('public/scripts/custom-request.js');
    const backend = readHost('src/endpoints/backends/chat-completions.js');
    assert.match(shared, /sendRequest\(profileId, prompt, maxTokens, custom = this\.defaultSendRequestParams, overridePayload = \{\}\)/);
    assert.match(shared, /ChatCompletionService\.processRequest\(\{\s*stream,\s*messages,\s*max_tokens: maxTokens,\s*model: profile\.model,[\s\S]*?\.\.\.overridePayload,[\s\S]*?\}, extractData, signal\)/);
    assert.match(shared, /TextCompletionService\.processRequest\(\{\s*stream,\s*prompt,\s*max_tokens: maxTokens,[\s\S]*?instructName: includeInstruct \? profile\.instruct : undefined/);
    assert.match(shared, /new Error\('API request failed', \{ cause: error \}\)/);
    assert.match(custom, /if \(Array\.isArray\(prompt\)\)[\s\S]*?this\.constructPrompt\(prompt, instructPreset, options\.instructSettings\)[\s\S]*?prompt\.map\(x => x\.content\)\.join\('\\n\\n'\)/);
    assert.match(custom, /max_new_tokens: max_tokens/);
    assert.match(custom, /delete payload\[key\]/);
    assert.match(custom, /String\(json\.error\?\.message \|\| 'Response not OK'\)/);
    assert.match(backend, /model: request\.body\.model|'model': request\.body\.model/);
    assert.match(backend, /response\.send\(\{ error: \{ message \}, quota_error: quota_error \}\)/);
});
