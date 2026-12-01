/**
 * Visual Lorebook / Codex — SillyTavern third-party extension entry point.
 *
 * Adds the Codex dashboard on top of the native World Info system.
 * Codex edits native World Info JSON. Smart Lorebook can also propose entries
 * for the native prompt scan using the transient generation hooks.
 */

import { open, close, toggle, isOpen, mount, state, app, openWorldEntry } from './src/ui.js';
import { confirmNativeBookUpdate, initializeNativeCacheProtection, invalidateBook, isOwnBookUpdate } from './src/store.js';
import { installSmartLorebookHooks, onExternalSmartLoreRoute, smartLorebookInterceptor } from './src/smart-lorebook.js';
import { installFloatingSmartButton, openSmartLorebookModal } from './src/smart-modal.js';
import {
    getOpenDirectlyFromTopbar, getSmartSettings, getSmartRuntimeState, setOpenDirectlyFromTopbar, subscribeSmartState, updateSmartSettings,
} from './src/smart-settings.js';

void initializeNativeCacheProtection();

const MENU_ITEM_ID = 'st-codex-menu-item';
const TOPBAR_ID = 'st-codex-open-button';
let externalOpenInProgress = false;

async function onExternalOpenEntry(event) {
    try {
        const detail = event.detail;
        if (!detail || typeof detail !== 'object') return;
        const { world } = detail;
        if (typeof world !== 'string' || !world.trim()) return;

        event.preventDefault();
        if (Object.isExtensible(detail)) Reflect.set(detail, 'handled', true);
        if (externalOpenInProgress) return;

        externalOpenInProgress = true;
        try {
            const { storageKey, uid, openEditor } = detail;
            await openWorldEntry({ world, storageKey, uid, openEditor });
        } finally {
            externalOpenInProgress = false;
        }
    } catch (error) {
        console.warn('[VisualLorebook] Could not handle st-codex:open-entry.', error);
    }
}

function buildMenuItem() {
    const item = document.createElement('div');
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.id = MENU_ITEM_ID;
    item.tabIndex = 0;
    item.title = 'Open the visual Codex';
    item.innerHTML = `
        <div class="fa-solid fa-book-atlas extensionsMenuExtensionButton"></div>
        <span>Visual Lorebook</span>`;
    const activate = event => {
        event?.preventDefault();
        event?.stopPropagation();
        toggle();
    };
    item.addEventListener('click', activate);
    item.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') activate(event);
    });
    return item;
}

function installMenuEntry() {
    if (document.getElementById(MENU_ITEM_ID)) return true;
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return false;
    menu.appendChild(buildMenuItem());
    return true;
}

/**
 * Blue Codex button inside the Worlds/Lorebooks drawer, on the same row as the
 * panel title — visible as soon as the lorebook panel is expanded.
 */
function installDrawerButton() {
    if (document.getElementById(TOPBAR_ID)) return true;

    const drawer = document.getElementById('WorldInfo');
    if (!drawer) return false;

    const header = drawer.querySelector(':scope > .flex-container')
        || drawer.querySelector('h3')?.parentElement;
    if (!header) return false;

    const button = document.createElement('button');
    button.type = 'button';
    button.id = TOPBAR_ID;
    button.className = 'st-codex-open-btn';
    button.title = 'Open the Visual Lorebook / Codex (Ctrl+Shift+L)';
    button.innerHTML = '<span class="st-codex-open-icon" aria-hidden="true"><i class="fa-solid fa-book-open"></i></span><span>Codex</span>';
    button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        toggle();
    });

    header.appendChild(button);
    return true;
}

function installTopbarShortcut() {
    const button = document.getElementById('st-codex-native-drawer');
    if (!button) return false;
    if (!button.hidden) return true;

    const icon = document.getElementById('WIDrawerIcon');
    const drawerToggle = icon?.closest('.drawer-toggle');
    const drawer = document.getElementById('WorldInfo');
    if (!drawerToggle || !drawer) return false;

    const drawerIsOpen = () => drawer.classList.contains('openDrawer');
    drawerToggle.addEventListener('click', event => {
        if (!event.isTrusted || event.shiftKey || drawerIsOpen() || !getOpenDirectlyFromTopbar()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        void open();
    }, { capture: true });

    syncTopbarTooltip(icon, getOpenDirectlyFromTopbar());
    button.hidden = false;
    button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        try {
            await close();
            if (!isOpen() && !drawerIsOpen()) icon.click();
        } finally {
            button.disabled = false;
        }
    });
    return true;
}

const originalTopbarTitles = new WeakMap();

function syncTopbarTooltip(icon, enabled) {
    if (!icon) return;
    if (enabled) {
        if (!originalTopbarTitles.has(icon)) originalTopbarTitles.set(icon, icon.getAttribute('title'));
        icon.title = 'Open Codex (Shift+Click for native World Info)';
    } else if (originalTopbarTitles.has(icon)) {
        const originalTitle = originalTopbarTitles.get(icon);
        if (originalTitle === null) icon.removeAttribute('title');
        else icon.setAttribute('title', originalTitle);
        originalTopbarTitles.delete(icon);
    }
}

function waitForChrome(attempt = 0) {
    const menuReady = installMenuEntry();
    const drawerButtonReady = installDrawerButton();
    const topbarReady = installTopbarShortcut();
    if (menuReady && drawerButtonReady && topbarReady) return;
    if (attempt > 60) return;
    setTimeout(() => waitForChrome(attempt + 1), 250);
}

function registerShortcut() {
    document.addEventListener('keydown', event => {
        if (!event.ctrlKey || !event.shiftKey) return;
        if (String(event.key).toLowerCase() !== 'l') return;
        event.preventDefault();
        toggle();
    });
}

function installSettingsPanel() {
    const container = document.getElementById('extensions_settings');
    if (!container || document.getElementById('st-codex-extension-settings')) return;

    const panel = document.createElement('div');
    panel.id = 'st-codex-extension-settings';
    panel.className = 'inline-drawer';
    panel.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>Visual Lorebook / Codex</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content st-codex-settings-actions">
            <button type="button" class="menu_button menu_button_icon" id="st-codex-ext-open-btn">
                <i class="fa-solid fa-book-open" aria-hidden="true"></i>
                <span>Open Codex</span>
            </button>
            <button type="button" class="menu_button menu_button_icon" id="st-codex-ext-smart-btn">
                <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
                <span>Smart Lorebook</span>
            </button>
            <div class="st-codex-topbar-setting">
                <label class="checkbox_label">
                    <input type="checkbox" role="switch" id="st-codex-ext-topbar" aria-describedby="st-codex-ext-topbar-hint">
                    <span>Open Codex directly from the top-bar Lorebooks icon</span>
                </label>
                <small id="st-codex-ext-topbar-hint">Shift+Click opens the native World Info drawer.</small>
            </div>
            <div class="st-codex-topbar-setting">
                <label class="checkbox_label">
                    <input type="checkbox" role="switch" id="st-codex-ext-fab" aria-describedby="st-codex-ext-fab-hint">
                    <span>Show floating Smart Lore button on chat</span>
                </label>
                <small id="st-codex-ext-fab-hint">Quick-access button for Smart Lorebook settings. Also available in Codex and Extensions Settings.</small>
            </div>
        </div>`;
    panel.querySelector('#st-codex-ext-open-btn').addEventListener('click', () => open());
    panel.querySelector('#st-codex-ext-smart-btn').addEventListener('click', () => openSmartLorebookModal());
    const topbarSetting = panel.querySelector('#st-codex-ext-topbar');
    topbarSetting.checked = getOpenDirectlyFromTopbar();
    topbarSetting.addEventListener('change', () => {
        const enabled = setOpenDirectlyFromTopbar(topbarSetting.checked);
        syncTopbarTooltip(document.getElementById('WIDrawerIcon'), enabled);
    });
    const fabSetting = panel.querySelector('#st-codex-ext-fab');
    fabSetting.checked = getSmartSettings().showFloatingButton;
    fabSetting.addEventListener('change', () => {
        updateSmartSettings({ showFloatingButton: fabSetting.checked });
    });
    subscribeSmartState(({ settings }) => {
        if (fabSetting.isConnected) fabSetting.checked = settings.showFloatingButton;
    });
    container.appendChild(panel);
}

function registerSlashCommand() {
    try {
        const context = SillyTavern.getContext();
        const parser = context.SlashCommandParser;
        const SlashCommand = context.SlashCommand;
        if (!parser || !SlashCommand || typeof parser.addCommandObject !== 'function') return;

        parser.addCommandObject(SlashCommand.fromProps({
            name: 'codex',
            callback: () => {
                open();
                return '';
            },
            helpString: 'Open the Visual Lorebook / Codex dashboard.',
        }));
    } catch (error) {
        console.warn('[VisualLorebook] Slash command registration skipped.', error);
    }
}

function registerEventHooks() {
    try {
        const context = SillyTavern.getContext();
        const eventSource = context.eventSource;
        const eventTypes = context.event_types || context.eventTypes;
        if (!eventSource || !eventTypes) return;

        const refresh = () => {
            if (isOpen() && state.worldName) app.reload();
        };

        // `saveWorldInfo()` echoes back the very object we just wrote. Reloading
        // on that echo is both pointless and dangerous (it would swap state.data
        // under an open modal), so only react to *foreign* changes.
        if (eventTypes.WORLDINFO_UPDATED) {
            eventSource.on(eventTypes.WORLDINFO_UPDATED, (name, data) => {
                if (isOwnBookUpdate(data)) return;
                confirmNativeBookUpdate(name, data);
                if (!state.worldName) return;
                if (name !== state.worldName) return;
                if (data === state.data) return;
                invalidateBook(state.data);
                if (isOpen()) app.reload();
            });
        }
        if (eventTypes.WORLDINFO_SETTINGS_UPDATED) eventSource.on(eventTypes.WORLDINFO_SETTINGS_UPDATED, refresh);
        if (eventTypes.CHAT_CHANGED) eventSource.on(eventTypes.CHAT_CHANGED, refresh);
    } catch (error) {
        console.warn('[VisualLorebook] Event hooks skipped.', error);
    }
}

jQuery(async () => {
    if (window.visualLorebook) return;
    mount();
    waitForChrome();
    registerShortcut();
    registerSlashCommand();
    registerEventHooks();
    installSmartLorebookHooks();
    installFloatingSmartButton();
    installSettingsPanel();

    // Public handle for power users and other extensions.
    window.visualLorebook = {
        open,
        close,
        toggle,
        isOpen,
        mount,
        state,
        openSmartLorebookModal,
        smartLorebook: {
            getSettings: getSmartSettings,
            updateSettings: updateSmartSettings,
            getRuntimeState: getSmartRuntimeState,
            interceptor: smartLorebookInterceptor,
        },
    };

    window.addEventListener('st-codex:open-entry', onExternalOpenEntry);
    window.addEventListener('st-codex:route-smart-lore', onExternalSmartLoreRoute);
    console.log('[VisualLorebook] Codex extension ready.');
});
