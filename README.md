# Visual Lorebook / Codex

**Visual Lorebook / Codex** gives SillyTavern World Info a clean, windowed card dashboard with color-coded categories, drag-and-drop ordering, bulk editing, and thumbnail cropping. It also includes an optional AI-powered **Smart Lorebook** router and entry **Summarize** tool so lorebook entries can trigger by scene relevance instead of brittle keywords alone.

![Visual Lorebook / Codex dashboard](docs/screenshots/dashboard.png)

### Works with your existing lorebooks

Codex reads and writes SillyTavern's native World Info JSON directly — no conversion, separate database, or migration step required. Every category, thumbnail, custom sort order, and Smart Lorebook description is stored inside each book's standard `extensions.visual_lorebook` metadata, which SillyTavern preserves automatically on import and export.

You can switch freely between Codex and SillyTavern's built-in World Info drawer at any time. Codex runs snapshot and cache conflict checks before saving, and entries left in default **Trigger Keys** mode behave identically to native World Info.

---

## Install

1. In SillyTavern, open **Extensions** (plug icon in the top bar) → **Install Extension**.
2. Paste this repository URL and click **Install**:

   ```text
   https://github.com/Bekajoiy/st-visual-lorebook
   ```

3. Hard-refresh SillyTavern (`Ctrl+F5`). Future releases can be updated directly through SillyTavern's extension updater.

**Opening Codex:** Expand the **World Info** drawer and click the blue **Codex** button, select **Visual Lorebook** from the Extensions menu, run `/codex`, or press `Ctrl+Shift+L`. You can also enable **Open Codex directly from the top-bar Lorebooks icon** in **Extensions Settings → Visual Lorebook / Codex** (`Shift+Click` still opens native World Info).

<details>
<summary>Manual installation (if you prefer cloning locally)</summary>

1. Clone or extract this repository into `SillyTavern/public/scripts/extensions/third-party/st-visual-lorebook/`.
2. Ensure `manifest.json`, `index.js`, `style.css`, and `src/` sit directly inside that folder — no `npm install` or build step is required.
3. Hard-refresh SillyTavern (`Ctrl+F5`).

</details>

---

## What you can do

- **Windowed desktop workspace & full-screen mobile view:** Opens in a centered window with a dimmed backdrop on desktop and tablet (click outside to close safely through unsaved-change checks), and fills the screen cleanly at `768 px` and below with collapsible side drawers.
- **Color-coded categories & drag-and-drop:** Group entries into custom color-accented sections (`Character`, `Location`, `Faction`, `Rule`, or your own), drag cards to reorder or re-categorize them, and drop directly into empty sections.
- **Bulk edit & compact cards:** Filter by status (`All` / `Enabled` / `Disabled`), search across titles, lore text, descriptions, and trigger keys, toggle **Compact cards** from the toolbar, or select multiple entries to move, enable, disable, or delete in one save.
- **Side-by-side Entry Editor & thumbnail cropper:** Edit lore content alongside either **Trigger Keys** (primary keys, filter keys, logic, and text/tag pills) or **Description** mode, plus paste, link, or upload-and-crop square `250×250` WebP thumbnails.
- **Optional Smart Lorebook & Summarize:** Let a fast router model decide which `Description`-mode entries belong in the current scene, and generate concise trigger descriptions from entry content in one click.

---

## How Smart Lorebook works

Smart Lorebook is **optional and off by default**. Turning it on only affects entries you explicitly switch to **Description** mode — entries in **Trigger Keys** mode continue using SillyTavern's native keyword scanner as usual, and switching an entry to Description mode safely stashes its old keywords so they can be restored anytime without triggering stale keyword matches.

**How a turn works:**

1. **Describe when an entry applies:** Switch an entry's right-hand pane to **Description** and write a brief factual summary (*who, what, where, and when*), or click **Summarize** to draft one automatically from the entry's title and content.
2. **Fast, isolated scene routing:** Before your RP reply generates, the Smart Lorebook router sends **only** recent visible RP chat messages and the short descriptions of eligible entries — never full lore bodies, hidden/system messages, or prompts from other extensions.
3. **Native World Info takes over:** The router returns only matching entry IDs and hands them to SillyTavern's native World Info scanner, so your entries' native `sticky`, `cooldown`, `delay`, `probability`, `position`, `depth`, and token budget rules still govern final prompt injection.

**Practical tips & safeguards:**

- **Use a dedicated Saved Connection Profile (recommended):** Under **Smart Lorebook → AI Connection**, pick a fast, inexpensive model profile created in SillyTavern's Connection Manager so routing and **Summarize** never touch your main RP model or preset.
- **Zero-latency Swipe Reuse:** By default, **Swipe Behavior** is set to *Reuse last selection on Swipe*, avoiding duplicate router calls while you swipe replies unless the chat window or descriptions change.
- **Fail-safe timeouts:** Routing errors or timeouts never block your roleplay reply — you can inspect every run in **Prompt & Diagnostics**.
- **Floating `Smart Lore` button:** Drag the quick-access chat button anywhere on screen (its position is saved across reloads), or turn off **Show floating Smart Lore button on chat** in **Extensions Settings** or the Smart Lorebook **General** tab to hide it immediately.

---

## Screenshots

### Entry Editor

| Trigger Keys | Description & Summarize |
|---|---|
| ![Entry Editor in Trigger Keys mode](docs/screenshots/editor-keys.png) | ![Entry Editor in Description mode with Summarize](docs/screenshots/editor-description.png) |

### Smart Lorebook

| General settings | AI Connection |
|---|---|
| ![Smart Lorebook General settings modal](docs/screenshots/smart-lorebook.png) | ![Smart Lorebook AI Connection tab](docs/screenshots/smart-connection.png) |

### Card Previews

| Keyword preview | Entry settings preview |
|---|---|
| ![Pinned card keyword preview popover](docs/screenshots/preview-keys.png) | ![Pinned card entry settings preview popover](docs/screenshots/preview-settings.png) |

### Thumbnail cropping

![Thumbnail cropper modal over the Entry Editor](docs/screenshots/thumbnail-crop.png)

---

## Changelog

### 1.11.0

- Add a **Show floating Smart Lore button on chat** toggle (`showFloatingButton`, default `true`) in **Extensions Settings → Visual Lorebook / Codex** and the Smart Lorebook modal's **General** tab to hide or show `#st-codex-smart-fab` immediately without a page reload.
- Update `manifest.json` (`homePage`, `author`, `auto_update: true`, version `1.11.0`) for seamless 1-click installation and updates in SillyTavern.
- Add `MIT` `LICENSE`, `.gitignore`, refreshed `v1.11.0` screenshots under `docs/screenshots/`, and relocate contributor lifecycle notes to [docs/HANDOFF.md](docs/HANDOFF.md).

<details>
<summary>Previous releases (1.7.0 – 1.10.0)</summary>

#### 1.10.0

- Add the `st-codex:route-smart-lore` event so companion extensions can route their own conversation windows through Smart Lorebook and receive the selected entries.

#### 1.9.0

- Add the `st-codex:open-entry` event so other extensions can open a lorebook and entry editor through Codex's normal save checks.

#### 1.8.0

- Add an opt-in Extensions Settings switch to open Codex from SillyTavern's top-bar Lorebooks icon (`Shift+Click` still opens native World Info).
- Add a Codex header button that respects pending saves and unsaved changes before opening native World Info.

#### 1.7.0

- Open Codex in a centered window with a dimmed SillyTavern backdrop on desktop and tablet (`<= 768 px` fills the viewport), with backdrop dismissal through normal save checks and reduced-motion support.

</details>

---

## Compatibility & Technical Reference

<details>
<summary>Compatibility (SillyTavern 1.19.0 &amp; graceful fallbacks)</summary>

- **Verified host:** SillyTavern **1.19.0** (ES module extension loader, `generate_interceptor`, `WORLDINFO_ENTRIES_LOADED`, `WORLDINFO_SCAN_DONE`, `WORLD_INFO_ACTIVATED`, and `ConnectionManagerRequestService`).
- **Graceful degradation:** On slightly older builds without `WORLDINFO_SCAN_DONE` / `WORLD_INFO_ACTIVATED`, Smart Lorebook falls back to transient `setExtensionPrompt()` injection; when `ConnectionManagerRequestService` or `getWorldInfoNames` are unavailable, Codex falls back cleanly without startup errors.

</details>

<details>
<summary>Architecture &amp; Native SillyTavern API mapping</summary>

| Concern | Native SillyTavern API | Notes |
|---|---|---|
| List books | `getWorldInfoNames()` | Uses the host context method, with `world_names` as the module fallback. |
| Read book | `/api/worldinfo/get` | Reads the selected book from disk. An exact empty response also checks `/api/worldinfo/list` because the host returns the same JSON for missing books. |
| Write book | `/api/worldinfo/edit` | Codex queues writes per book, serializes each snapshot when its turn starts, and verifies the acknowledgement before publishing cache and `WORLDINFO_UPDATED`. |
| New book | Filename validation, checked write, `updateWorldInfoList()` | Rejects naming collisions and refreshes native selectors. |
| New entry | Detached draft using native field defaults | Allocates a free ID at save time and can also invoke `createWorldInfoEntry` against a detached entries map. |
| Delete entry | Resolve storage key, then save | Strips dangling `linkedEntryUids` only when no surviving entry shares that UID. |
| Smart Lorebook activation | `generate_interceptor`, `WORLDINFO_ENTRIES_LOADED`, `WORLDINFO_SCAN_DONE`, `WORLD_INFO_ACTIVATED` | Uses a one-turn handoff to the native 1.19.0 scanner, with a `setExtensionPrompt()` fallback on older hosts. |
| Shared AI requests &amp; config | Native completion services, `ConnectionManagerRequestService`, legacy `generateRaw` | Settings live under `extensionSettings.visual_lorebook.smartLorebook` and flush via `saveSettingsDebounced()`. |

</details>

<details>
<summary>JSON Schema &amp; Key Isolation</summary>

Book level (`worldInfo.extensions.visual_lorebook`):

```json
{
  "version": 1,
  "categories": [
    { "id": "character", "name": "Character", "color": "#5b8def", "order": 1, "collapsed": false }
  ]
}
```

Entry level (`entry.extensions.visual_lorebook`):

```json
{
  "categoryId": "character",
  "image": "data:image/webp;base64,…",
  "description": "Use when the party visits the northern outpost.",
  "triggerMode": "description",
  "stashedKey": ["outpost", "watchtower"],
  "stashedKeySecondary": ["north gate"],
  "linkedEntryUids": ["4", "9"],
  "sortOrder": 3
}
```

Switching an entry to **`Description`** stashes `entry.key` and `entry.keysecondary` into `stashedKey` / `stashedKeySecondary` and clears the native arrays so SillyTavern's keyword scanner never triggers on stale keywords. Switching back to **`Trigger Keys`** restores them and cleans the stash fields. Unmigrated books also have keywords stripped from transient scan copies on `WORLDINFO_ENTRIES_LOADED`. Legacy `importanceLabel` and unrelated extension metadata are preserved intact, and edits/deletions synchronize to `originalData` when exposed by the host.

</details>

<details>
<summary>Companion Extension Events (<code>st-codex:open-entry</code> &amp; <code>st-codex:route-smart-lore</code>)</summary>

#### Open an entry (`st-codex:open-entry`)

```js
const detail = { world: 'My Lorebook', uid: 42 };
const request = new CustomEvent('st-codex:open-entry', { detail, cancelable: true });
const accepted = !window.dispatchEvent(request) || detail.handled === true;
```

- `world` (required) matches the exact World Info name. `storageKey` (optional string) takes precedence over `uid`; omit both or pass `openEditor: false` to open only the book.
- Codex synchronously prevents default and sets `detail.handled = true`, then runs navigation asynchronously through its normal unsaved-draft guards.

#### Route a custom conversation window (`st-codex:route-smart-lore`)

```js
const controller = new AbortController();
const detail = {
    messages: [{ role: 'user', name: 'Alice', text: 'Meet me at the harbor.' }],
    worldNames: ['My Lorebook'],
    excludeEntries: [{ world: 'My Lorebook', storageKey: '42' }],
    signal: controller.signal,
};
const event = new CustomEvent('st-codex:route-smart-lore', { detail, cancelable: true });
window.dispatchEvent(event);
if (event.defaultPrevented && detail.handled === true) {
    const result = await detail.promise;
    // Use result.entries in the companion conversation.
}
```

| Request field | Meaning |
|---|---|
| `messages` | Required non-empty array of `{ role: 'user' \| 'assistant', name, text }` or `{ is_user, name, mes }`. Strips `<think>` tags, skips hidden/system/blank messages, and escapes text as data. |
| `worldNames` | Optional exact World Info names; omit or pass `[]` to use active global, character, chat, and persona books. |
| `excludeEntries` | Optional array of `{ world, uid }` or `{ world, storageKey }`. |
| `signal` | Optional `AbortSignal` sharing the configured routing deadline. |
| `respectEnabled` | Optional boolean (`true` by default); pass `false` to route even when Smart Lorebook is globally off. |
| `recordDiagnostics` | Optional boolean (`false` by default); pass `true` to update Codex's last-run diagnostics. |

`detail.promise` resolves to `{ ok, skippedReason, error, entries, candidateCount, durationMs }`, where each entry contains `{ world, uid, storageKey, comment, content, description, position, depth, order, role, probability, constant }`. Leaves main-chat scanner handoff, swipe cache, extension prompts, and timed effects untouched.

</details>

<details>
<summary>Smart Lorebook Engine, Security &amp; Architecture Notes</summary>

- **Security:** Imported text is HTML-escaped or written via DOM text properties; category colors normalize to 6-digit hex; external thumbnails load with referrer suppression; all CSS is strictly scoped under `.st-codex-*` or `#st-codex-*`.
- **Save safety:** Per-book writes serialize in `src/store.js`, verify `/api/worldinfo/edit` acknowledgements, compare snapshots against `worldInfoCache`, and guard against stale writes.
- **Contributor notes:** See [docs/HANDOFF.md](docs/HANDOFF.md) for full lifecycle and native-contract notes.

</details>

<details>
<summary>Development &amp; Automated Verification</summary>

Run from the repository root:

```bash
# 1. Unit & host-contract tests (set TEST_ST_ROOT to your SillyTavern checkout for host source checks)
node --test tests/store.test.mjs tests/native-contract.test.mjs tests/smart-lorebook.test.mjs

# 2. Headless Chrome/Edge browser E2E suite (desktop 1280x800 & mobile 390x844)
node tests/editor.test.mjs
TEST_WIDTH=390 TEST_HEIGHT=844 node tests/editor.test.mjs

# 3. Live SillyTavern read-only smoke test (server running at http://127.0.0.1:8000/)
TEST_LIVE_URL=http://127.0.0.1:8000/ node tests/editor.test.mjs
```

</details>

---

## License

[MIT](LICENSE)
