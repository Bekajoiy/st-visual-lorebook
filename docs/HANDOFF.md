# Smart Lorebook 1.6.0 handoff

Visual Lorebook / Codex includes a native World Info editor, optional Smart Lorebook routing, and a shared AI connection for the entry summarizer. The compatibility target for the native scan handoff is SillyTavern **1.19.0**.

## Generation lifecycle

1. SillyTavern invokes the interceptor registered in `manifest.json`. Codex accepts normal, continue, regenerate and swipe. It allocates a generation controller and deadline before loading active books. Stop, a new generation, a chat change, or turning Smart off cancels the pending operation. A late AI result cannot register a new selection.
2. The host gives interceptors processed `coreChat` messages. Codex uses their indices and identity fields to find original messages. It excludes system, hidden, ignored, and blank text and preserves the host's swipe boundary, including an empty chat. Timed prefilters count the host scan array length before filtering for visible RP.
3. The catalog contains every eligible Description and temporary numeric IDs. Chat text and descriptions are escaped as data. The router parser handles common reasoning wrappers and JSON around prose, then accepts integers and integer strings within the catalog. Full-message and candidate fingerprints govern swipe reuse. Diagnostics shows a character-based catalog token estimate and a nonblocking warning for large inputs.
4. The 1.19.0 handoff is local to the generation and expires with the routing deadline. The scan updates the host's `QUIET_PROMPT` registry record immediately before loading World Info. After that marker changes, the first loaded scan consumes the selection. Codex adds `@@activate` only to unchanged selected entry copies. It neither sends those objects through `WORLDINFO_FORCE_ACTIVATE` nor stores them in the host-wide force map.
5. Native World Info owns filtering, group competition, probability, budget, injection positions, recursion and sorting. It uses its own scan entry identity. Codex restores the native hash at `WORLDINFO_SCAN_DONE` before effects are persisted and uses `WORLD_INFO_ACTIVATED` to distinguish native acceptance from router selection. That event precedes final provider prompt assembly.
6. The host has no generation ID on the entries-loaded event. The handoff relies on the verified 1.19.0 marker and scan hooks. Recheck that boundary when upgrading SillyTavern, particularly if another extension loads World Info during generation. A stalled host listener can still affect the host's own scan. Codex's timeout bounds its awaited preparation and AI steps.

## Native behavior and compatibility fallback

- Saving a Description entry stores its keys in the Visual Lorebook metadata and clears the native arrays. The scan also clears native keyword arrays on detached copies of unmigrated books. Where an entry has both stashed and nonempty native keys, the editor warns and merges them. An empty native array carries no explicit intent to clear the stash, so use the Codex Trigger Keys editor for removal.
- Global Off disables the AI route and leaves key isolation in place. Constant, existing native Sticky effects, content decorators, and Vectors can independently activate a Description entry. A native scored group can prefer a keyword entry because a routed Description entry has an empty key array.
- Codex runs a single AI decision per eligible turn. Native recursive scanning can still use the selected lore body. The entry's recursion flags and native WI settings govern that behavior.
- Hosts without the verified scan hooks use `setExtensionPrompt()` if available. The fallback applies a probability roll, supports in-chat depth and role, preserves zero in its sort, and saves sticky metadata when written. It approximates the other positions and does not participate in the native World Info budget, inclusion groups, outlets, or exact timed-effect lifecycle. Prompt entries are cleared when a new generation starts, on quiet and impersonate calls, on Stop, on chat change, and when Smart is turned off.

## AI transports and user feedback

| Connection | Request behavior |
|---|---|
| Active ST Chat Completion | Builds parameters from a copy of the active settings and uses the abortable 1.19.0 completion service. The provider can restrict sampling parameters. |
| Active ST Text Completion | Builds parameters from a copy of the active settings and submits a plain combined prompt through the abortable text completion service. |
| Other Active ST backends | Uses legacy `generateRaw` without a response-length override. The backend inherits active length and temperature and can keep running after the caller stops waiting. Host prompt hooks still run. |
| Saved Connection Profile | Resolves the profile's API through `CONNECT_API_MAP`, builds provider-specific fields with SillyTavern's preset and generation builders, and passes an abort signal to `ConnectionManagerRequestService`. A missing chat model inherits the configured same-provider model. Text profiles with an instruct preset pass messages for the host to format. |

Test Connection requests a short expected reply and ties its status to the tested connection. Connection status and Diagnostics show sanitized error details available in the host's error chain. Some backend routes reduce provider failures to a generic status and log the details in the SillyTavern server console. The entry summarizer supplies the full content, current title and description to the chosen connection, cleans common reasoning markup and preambles, and preserves newer user edits. Both system prompts can be edited and reset in the Smart modal. The suggested summary length is guidance for the model.

## Editor and persistence

- Thumbnail URL changes cancel a pending crop, show the existing external URL, and support removal. Outlet entries have an explicit name field. The dashboard identifies entries by storage key for editing and token counts, and warns when the book has duplicate native UIDs.
- A successful rapid switch save patches the card and stats without re-rendering the grid. Category manager edits stay local until **Save categories** succeeds. Failed optimistic changes roll back, and the write queue serializes each later snapshot after earlier rollback.
- The native-cache guard tracks pending and acknowledged writes, clears a recoverable uncertainty fence after a successful native retry, and discards state for deleted or cleared cache entries. SillyTavern's endpoint still replaces whole books. Client safeguards only cover conflicts observable to this browser.
- Keyboard activation is available on cards and section headers. Modals receive and trap focus, with arrow-key navigation for the Smart tabs. Desktop Bulk Edit geometry and card switch styling are stable. The narrow toolbar wraps intentionally.

## Verification

Run the unit and static host-contract suites described in the README, followed by the browser suite at 1280 × 800 and 390 × 844 and the live 1.19.0 smoke test. Set `TEST_ST_ROOT` when the extension is outside the SillyTavern source tree. The live browser probe uses a temporary in-memory lorebook, the installed native scanner and a local AI response fixture. It checks actual World Info acceptance, selected entry identity, timing hash continuity and isolated active completion parameters without requesting a provider response or persisting fixture changes.
