const UI_BUTTONS_SPELL_GLOW_MODULE_ID = "ui-buttons-spell-glow";
const UNSTYLED_SHEET_CLASS = "spell-glow-unstyled-sheet";
const UNSTYLED_SHEET_SELECTOR = `.${UNSTYLED_SHEET_CLASS}, .spell-glow-external-application, .spell-glow-feature-disabled, `
  + '#simple-quest, [id^="simple-quest-"], #sq-timeline, .simple-quest-journal-page, .simple-quest-dialog, '
  + ".simple-quest-welcome-screen, .simple-quest-map-image, .simple-quest-modal, .spell-glow-quest-message, "
  + ".spell-glow-journal-paper, .metamorphic-custom-buttons, [data-metamorphic-chatable], "
  + ".spell-glow-character-sheets .sheet.actor.character:not(.spell-glow-character-sheet)";

function visitSpellGlowElements(root, selector, visit) {
  if (!(root instanceof Element)) return;
  if (root.matches(selector)) visit(root);
  if (!root.firstElementChild) return;
  for (const element of root.querySelectorAll(selector)) visit(element);
}

// One world setting controls the six independent surfaces. Shared controls follow their owning surface.
const SpellGlowStyles = (() => {
  const setting = "styleFeatures";
  const customFontSetting = "useCustomFont";
  const features = [
    { id: "ui", label: "桌面 UI", hint: "左右工具栏、场景导航、玩家列表、聊天、宏快捷栏等。" },
    { id: "character", label: "法术角色卡" },
    { id: "npc", label: "法术 NPC 卡" },
    { id: "item", label: "法术物品卡" },
    { id: "journal", label: "日志窗口" },
    { id: "windows", label: "其他窗口玻璃底", hint: "设置、宏、确认弹窗、队伍卡等其他窗口的玻璃底、字体和控件。" }
  ];
  const defaults = Object.fromEntries(features.map(({ id }) => [id, true]));
  const disabled = Object.fromEntries(features.map(({ id }) => [id, false]));
  const presets = [
    { id: "full", label: "完整法术风格", values: defaults },
    { id: "character", label: "仅法术角色卡", values: { ...disabled, character: true } },
    { id: "ui", label: "仅桌面 UI", values: { ...disabled, ui: true } }
  ];
  const uiSelector = "#ui-left, #ui-right, #ui-top, #ui-bottom, #hotbar, #bg3-hotbar-container, #players, #navigation, "
    + "#scene-navigation, #sidebar, #sidebar-content, #sidebar-tabs, #controls, #scene-controls, #notifications, "
    + "#pause, #tooltip, #context-menu, #chat-notifications, #hud, #tokenbar, #ib-hud-layer, #ib-action-root, "
    + "#ib-sub-menu-container, .visual-active-effects.panel, .dice-tray";
  const framedWindowSelector = ":is(.app, .application, .window-app, .dialog, .sheet, .sidebar-popout):has(> .window-content)";
  const integratedWindowSelector = ".item-piles-app, .item-piles-item-app, .item-piles-trading-sheet, .item-pile-vault";
  const surfaceSelector = `${uiSelector}, ${integratedWindowSelector}`;
  let scanSelector = `${surfaceSelector}, .simple-quest-message`;
  const sheetClasses = new Set();
  let active = { ...defaults };

  function normalize(value) {
    return Object.fromEntries(features.map(({ id }) => [id, value?.[id] !== false]));
  }

  function getPreset(value) {
    return presets.find(preset => features.every(({ id }) => value[id] === preset.values[id]))?.id ?? "custom";
  }

  function featureForSurface(element) {
    if (element.matches(".sheet.actor.character, .spell-glow-feature-character")) return "character";
    if (element.matches(".sheet.actor.npc, .spell-glow-feature-npc")) return "npc";
    if (element.matches(".sheet.item, .spell-glow-feature-item")) return "item";
    if (element.matches(".journal-entry, .journal-entry-page, .spell-glow-feature-journal")) return "journal";
    if (element.matches(`${uiSelector}, .sidebar-popout`)) return "ui";
    return "windows";
  }

  function featureForApp(app) {
    const doc = app.document ?? app.object;
    if (doc?.documentName === "Actor" && doc.type === "character") return "character";
    if (doc?.documentName === "Actor" && doc.type === "npc") return "npc";
    if (doc?.documentName === "Item") return "item";
    if (["JournalEntry", "JournalEntryPage"].includes(doc?.documentName)) return "journal";
    return null;
  }

  function markSurface(element, framed = element.matches(framedWindowSelector)) {
    const feature = featureForSurface(element);
    element.classList.add("spell-glow-surface");
    element.classList.toggle("spell-glow-framed-window", framed);
    element.classList.toggle("spell-glow-feature-disabled", !active[feature]);
    if (feature === "journal") {
      if (!framed || !isStyled(element)) return;
      // Keep the dark default for ordinary journals, but respect an explicit sheet theme.
      if (!element.matches(".themed, .theme-light, .theme-dark")) element.classList.add("themed", "theme-dark");
      scheduleJournalStyles(element);
      return;
    }
    if (framed || element.matches("dialog.menu-dialog")) {
      if (!isStyled(element)) return;
      element.classList.remove("theme-light");
      element.classList.add("themed", "theme-dark");
    }
  }

  // Adventure books often use a stock sheet with a separately styled reading pane.
  // Only inspect the pane and page boundaries, never individual text or callouts.
  const pendingJournals = new WeakSet();
  const readingSurfaces = [
    ".journal-entry-content", ".journal-entry-pages", "article.journal-entry-page",
    ".journal-page-content", ".journal-page-content > :is(div, section):only-child"
  ].join(", ");

  function lightColor(value) {
    const rgb = value.trim().match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
    if (!rgb || Number(rgb[4] ?? 1) < 0.5) return null;
    return 0.299 * rgb[1] + 0.587 * rgb[2] + 0.114 * rgb[3] > 150;
  }

  // Embedded pages may refresh without a render of the containing journal.
  Hooks.on("renderJournalEntryPageSheet", (_app, html) => {
    if (!active.journal) return;
    const page = html instanceof Element ? html : html?.[0];
    const sheet = page?.closest(".journal-entry.spell-glow-framed-window");
    if (sheet) scheduleJournalStyles(sheet);
  });

  function scheduleJournalStyles(sheet) {
    if (pendingJournals.has(sheet)) return;
    pendingJournals.add(sheet);
    requestAnimationFrame(() => {
      pendingJournals.delete(sheet);
      if (!sheet.isConnected || !isStyled(sheet)) return;
      const updates = [];
      for (const node of sheet.querySelectorAll(readingSurfaces)) {
        const style = getComputedStyle(node);
        const ink = lightColor(style.getPropertyValue("--spell-journal-ink"));
        const light = lightColor(style.backgroundColor);
        // A texture alone is ambiguous. Stock D&D journals also use a dark fabric image.
        const paper = light === true || (ink === false && style.backgroundImage !== "none");
        updates.push({ node, paper, fallback: paper && ink !== false });
      }
      for (const { node, paper, fallback } of updates) {
        node.classList.toggle("spell-glow-journal-paper", paper);
        node.classList.toggle("spell-glow-journal-contrast", fallback);
      }
    });
  }

  // Some adventures reuse core templates and style them with their own namespace.
  // Index only active content packs, once. Do not inspect computed styles on rolls.
  const importers = new Set();
  const bookClasses = new Set();
  let bookSelector = "";

  function indexBookStyles() {
    const books = new Map();
    for (const pkg of [game.world, ...(game.modules?.values() ?? [])]) {
      if (!pkg?.id || !(pkg.styles?.length || pkg.styles?.size)) continue;
      if (pkg !== game.world && !pkg.active) continue;
      const packs = Array.from(pkg.packs ?? []);
      const adventure = pkg === game.world || packs.some(pack => pack.type === "Adventure");
      if (!adventure && !packs.some(pack => pack.type === "JournalEntry")) continue;
      const slug = pkg.id.replace(/^(?:pf2e|dnd5e?)[-_]/i, "");
      // E.g. pf2e-season-of-ghosts uses .seasonofghosts, pbso-adventures uses .pbso.
      const names = new Set([pkg.id, slug, slug.replace(/[-_]/g, "")]);
      const initials = slug.split(/[-_]+/).map(word => word[0]).join("").toLowerCase();
      for (const pack of packs) {
        const prefix = pack.type === "Adventure" && pack.name?.match(/^([\w-]+)-adventures?$/i);
        if (prefix) names.add(prefix[1]);
      }
      books.set(pkg.id, { names, initials, eligible: adventure, roots: new Set() });
    }
    if (!books.size) return;

    const visited = new Set();
    function inspect(sheet) {
      if (!sheet || visited.has(sheet) || sheet.disabled) return;
      visited.add(sheet);
      const id = sheet.href?.match(/\/(?:modules|worlds)\/([^/]+)\//)?.[1];
      if (sheet.href && !books.has(id)) return;
      let rules;
      try { rules = sheet.cssRules; } catch { return; } // Cross-origin stylesheet.
      for (const rule of rules) {
        // Foundry 14 imports module styles into a shared inline stylesheet.
        if (rule.styleSheet) inspect(rule.styleSheet);
        else if (id) collect(rule, id);
      }
    }
    function collect(rule, id) {
      // An exclusion in another module's selector is not a skin for the excluded node.
      const selector = rule.selectorText?.replace(/:not\([^)]*\)/g, "");
      if (selector) {
        const book = books.get(id);
        // A utility module can ship its manual as a journal without styling any books.
        if (/\.journal-(?:sheet|entry|page)\b/.test(selector)) {
          book.eligible = true;
          // Some books identify their pages only by an ID, e.g. :has(div#tft).
          const page = selector.match(/:has\((?:div|section|article)?(#[a-z][\w-]{2,})\)/i);
          if (page) book.names.add(page[1].slice(1));
        }
        if (/\.adventure-importer\b/.test(selector) && /\.window-(?:content|header)\b|\.adventure-importer$/.test(selector)) {
          importers.add(id);
        }
        if (selector.includes("data-compendium-id") && selector.includes(id)) {
          book.eligible = true;
          book.roots.add(`[data-compendium-id^="${CSS.escape(id)}."]`);
        }
        const tokens = selector.replace(/\[[^\]]*\]/g, "").matchAll(/([.#])([a-z][\w-]{2,})/gi);
        for (const [, kind, name] of tokens) {
          if (/^(?:app|application|sheet|item|actor|journal|chat|dialog|message|card|window|sidebar|form|theme|dnd5e2?|pf2e)$/i.test(name)) continue;
          if (/^(?:window|message|editor|dialog|journal-page)-content$|^(?:chat-message|journal-entry|theme-dark|theme-light|adventure-importer)$/.test(name)) continue;
          if (book.names.has(name) || book.names.has(name.replace(/-wrapper$/, ""))
            || (id.includes("-") && name.startsWith(`${id}-`))
            || (book.initials.length >= 4 && name.endsWith(`-${book.initials}`))) book.roots.add(kind + name);
        }
      }
      for (const child of rule.cssRules ?? []) collect(child, id);
    }
    for (const sheet of document.styleSheets) inspect(sheet);
    const roots = new Set();
    for (const book of books.values()) {
      if (!book.eligible) continue;
      for (const root of book.roots) {
        roots.add(root);
        if (root.startsWith(".")) bookClasses.add(root.slice(1));
      }
    }
    bookSelector = [...roots].join(", ");
    if (bookSelector) scanSelector += `, ${bookSelector}`;
  }

  function hasBookSkin(app, element) {
    const doc = app.document ?? app.object ?? app.adventure;
    // Keep sheet and journal frames. Only their embedded content can opt out.
    if (["Actor", "Item", "JournalEntry", "JournalEntryPage"].includes(doc?.documentName)
      || element?.matches(".sheet.actor, .sheet.item, .journal-entry, .journal-entry-page")) return false;
    const classes = app.options?.classes ?? [];
    if (classes.includes("adventure-importer") || element?.classList.contains("adventure-importer")) {
      const owner = doc?.pack?.split(".")[0] ?? doc?.compendium?.metadata?.packageName;
      if (importers.has(owner)) return true;
    }
    if (!bookSelector) return false;
    if (classes.some(cls => bookClasses.has(cls)) || element?.matches(bookSelector)) return true;
    return element?.querySelector(":scope > .window-content")?.matches(bookSelector);
  }

  // Classify surfaces first, then discover controls and glass panels in the
  // same tree walk. Attribute-only changes stay local to each feature.
  const watchers = [];
  let combinedSelector;
  function watchElements(selector, add, prune) {
    watchers.push({ selector, add, prune });
    combinedSelector += `, ${selector}`;
    for (const element of document.querySelectorAll(selector)) add(element);
  }

  function markSurfaces(root) {
    // A :has() scope boundary on every chat message makes even a timestamp
    // text update invalidate its entire card. Mark only actual quest messages.
    visitSpellGlowElements(root, combinedSelector, element => {
      if (element.classList.contains("simple-quest-message")) {
        element.closest(".chat-message")?.classList.add("spell-glow-quest-message");
      } else if (element.matches(surfaceSelector)) {
        markSurface(element);
      } else if (bookSelector && element.matches(bookSelector)) {
        // Keep the enclosing card, message header, and unrelated controls styled.
        if (element.parentElement?.closest(".editor-content, .chat-message, .journal-page-content, .dialog-content, "
          + ".adventure-overview, .sheet.actor, .sheet.item") && !element.closest("[contenteditable], .ProseMirror")) {
          element.classList.add(UNSTYLED_SHEET_CLASS);
        }
      }
      for (const watcher of watchers) {
        if (element.matches(watcher.selector)) watcher.add(element);
      }
    });
  }

  function isSupportedTemplate(template) {
    const path = template.replace(/^\/+/, "");
    return path.startsWith("templates/")
      || path.startsWith("systems/dnd5e/")
      || path.startsWith(`modules/${UI_BUTTONS_SPELL_GLOW_MODULE_ID}/`)
      || path.startsWith("modules/always-hp/templates/");
  }

  function applicationTemplates(app) {
    return [
      app.template ?? app.options?.template,
      ...Object.values(app.constructor.PARTS ?? {}).map(part => part.template)
    ].filter(template => typeof template === "string");
  }

  function supportsApplication(app, templates, element) {
    if (sheetClasses.has(app.constructor)) return true;
    const title = app.options?.window?.title;
    if (typeof title === "string" && title.startsWith("simple-quest.")) return false;
    const supported = templates.length
      ? templates.every(isSupportedTemplate)
      : app.constructor === foundry.applications.api?.DialogV2;
    return supported && (!(bookSelector || importers.size) || !hasBookSkin(app, element));
  }

  function markApplication(app, html) {
    const element = html instanceof Element ? html : html?.[0];
    if (!element) return;
    if (element.matches(surfaceSelector)) {
      markSurface(element);
      return;
    }
    const framed = element.matches(framedWindowSelector);
    const window = framed || element.matches("dialog.menu-dialog");
    const templates = applicationTemplates(app);
    const supported = supportsApplication(app, templates, element);
    element.classList.toggle("spell-glow-external-application", !supported && (window || templates.length > 0));
    if (supported) {
      if (window) markSurface(element, framed);
    } else if (window || templates.length) {
      element.classList.remove("spell-glow-surface", "spell-glow-framed-window");
    }
  }

  function isStyled(element) {
    if (!(element instanceof Element) || element.closest(UNSTYLED_SHEET_SELECTOR)) return false;
    const surface = element.closest(".spell-glow-surface");
    return !!surface && active[featureForSurface(surface)];
  }

  function lockInterfaceTheme() {
    if (!active.ui || !game.settings.settings?.has("core.uiConfig") || typeof game.configureUI !== "function") return;
    const darkConfig = config => ({
      ...config, colorScheme: { ...config?.colorScheme, interface: "dark" }
    });
    const getSetting = game.settings.get;
    // Core reads the interface preference for popout sidebars and HUDs as well as for the page.
    // Override its effective value for this session without changing the user's saved preference.
    game.settings.get = function(namespace, key, options) {
      const value = Reflect.apply(getSetting, this, arguments);
      if (namespace !== "core" || key !== "uiConfig" || options?.document) return value;
      return darkConfig(value);
    };
    const configureUI = game.configureUI;
    // UIConfig previews and its Reset action pass drafts directly, bypassing settings.get.
    game.configureUI = function(config, ...args) {
      return configureUI.call(this, darkConfig(config), ...args);
    };
    Hooks.on("renderUIConfig", app => {
      const form = app.form;
      if (!form) return;
      const name = "core.uiConfig.colorScheme.interface";
      const input = form.querySelector('select[name="core.uiConfig.colorScheme.interface"], select[data-spell-glow-theme="interface"]');
      if (!input) return;
      const saved = getSetting.call(game.settings, "core", "uiConfig");
      input.value = "dark";
      input.disabled = true;
      input.title = "法术风格 UI 的桌面 UI 启用期间固定使用深色界面。";
      input.dataset.spellGlowTheme = "interface";
      input.removeAttribute("name");
      // Disabled controls are omitted from FormData. Preserve the saved preference when other UI settings are saved.
      const hidden = form.querySelector('input[type="hidden"][name="core.uiConfig.colorScheme.interface"]') ?? document.createElement("input");
      hidden.type = "hidden";
      hidden.name = name;
      hidden.value = saved.colorScheme?.interface ?? "";
      if (!hidden.isConnected) input.after(hidden);
    });
  }

  class StyleFeaturesConfig extends FormApplication {
    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, {
        id: `${UI_BUTTONS_SPELL_GLOW_MODULE_ID}-style-features`, title: "法术 UI：模块化",
        template: `modules/${UI_BUTTONS_SPELL_GLOW_MODULE_ID}/templates/style-features-config.hbs`,
        classes: active.windows ? ["themed", "theme-dark"] : [],
        width: 540, height: "auto", closeOnSubmit: true
      });
    }

    getData() {
      const values = normalize(game.settings.get(UI_BUTTONS_SPELL_GLOW_MODULE_ID, setting));
      const selected = getPreset(values);
      return {
        presets: [...presets, { id: "custom", label: "自定义" }].map(preset => ({
          ...preset, selected: preset.id === selected
        })),
        features: features.map(feature => ({ ...feature, checked: values[feature.id] }))
      };
    }

    activateListeners(html) {
      super.activateListeners(html);
      const form = this.form;
      const presetField = form.elements.namedItem("preset");
      presetField.addEventListener("change", () => {
        const preset = presets.find(preset => preset.id === presetField.value);
        if (!preset) return;
        for (const { id } of features) form.elements.namedItem(id).checked = preset.values[id];
      });
      for (const { id } of features) form.elements.namedItem(id).addEventListener("change", () => {
        presetField.value = getPreset(Object.fromEntries(features.map(({ id }) => [id, form.elements.namedItem(id).checked])));
      });
    }

    async _updateObject(_event, formData) {
      if (!game.user.isGM) return;
      const values = Object.fromEntries(features.map(({ id }) => [id, formData[id] === true]));
      const previous = normalize(game.settings.get(UI_BUTTONS_SPELL_GLOW_MODULE_ID, setting));
      if (features.every(({ id }) => values[id] === previous[id])) return;
      await game.settings.set(UI_BUTTONS_SPELL_GLOW_MODULE_ID, setting, values);
      await foundry.applications.settings.SettingsConfig.reloadConfirm({ world: true });
    }
  }

  function applyFontPreference(enabled) {
    document.documentElement.classList.toggle("spell-glow-custom-font", enabled);
  }

  // Use the measured height of each history entry. Guessed heights break Foundry's
  // scroll-to-bottom and the scroll anchor when loading older messages.
  const chatLogs = new WeakMap();
  function watchChatLog(app) {
    if (!app || !active.ui || !CSS.supports("content-visibility", "auto") ||
      !CSS.supports("contain-intrinsic-block-size", "auto 1px")) return;
    const root = app.element instanceof Element ? app.element : app.element?.[0];
    const log = root?.querySelector(".chat-scroll > .chat-log");
    const previous = chatLogs.get(app);
    if (previous?.log === log) return;
    previous?.disconnect();
    if (!log || !isStyled(log)) return;

    // Only measure once, when a card leaves the vicinity of the viewport.
    // contentRect is in unscaled CSS pixels and excludes padding and borders.
    const sizes = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        if (contentRect.height <= 0) continue;
        sizes.unobserve(target);
        if (target.parentElement !== log || !isStyled(target)) continue;
        target.style.setProperty("--spell-chat-height", `${contentRect.height}px`);
        target.classList.add("spell-glow-offscreen");
      }
    });
    function restore(message) {
      sizes.unobserve(message);
      if (!message.classList.contains("spell-glow-offscreen")) return;
      message.classList.remove("spell-glow-offscreen");
      message.style.removeProperty("--spell-chat-height");
    }

    // Restore the ordinary layout before a card, its controls or its menus enter view.
    const visibility = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (target.parentElement !== log) continue;
        if (isIntersecting) restore(target);
        else sizes.observe(target);
      }
    }, { root: log.parentElement, rootMargin: "600px 0px" });

    function watch(message) {
      if (!message.matches?.(".chat-message")) return;
      restore(message);
      visibility.observe(message);
    }
    const changes = new MutationObserver(records => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of removedNodes) {
          if (!(node instanceof Element)) continue;
          visibility.unobserve(node);
          restore(node);
        }
        for (const node of addedNodes) watch(node);
      }
    });
    changes.observe(log, { childList: true });
    for (const message of log.children) watch(message);
    function disconnect() {
      changes.disconnect();
      sizes.disconnect();
      visibility.disconnect();
      for (const message of log.children) restore(message);
      chatLogs.delete(app);
    }
    chatLogs.set(app, { log, disconnect });
  }

  // Wait for the application render hooks to classify sidebar popouts.
  Hooks.on("renderChatLog", app => queueMicrotask(() => watchChatLog(app)));
  Hooks.on("closeChatLog", app => chatLogs.get(app)?.disconnect());

  Hooks.once("init", () => {
    game.settings.register(UI_BUTTONS_SPELL_GLOW_MODULE_ID, customFontSetting, {
      name: "使用风格化字体",
      hint: "关闭后使用 Foundry 和游戏系统的原生字体。",
      scope: "client", config: true, type: Boolean, default: true,
      onChange: applyFontPreference
    });
    game.settings.register(UI_BUTTONS_SPELL_GLOW_MODULE_ID, setting, {
      scope: "world", config: false, type: Object, default: { ...defaults }, requiresReload: true
    });
    game.settings.registerMenu(UI_BUTTONS_SPELL_GLOW_MODULE_ID, "styleFeaturesConfig", {
      name: "模块化", label: "选择启用的外观", icon: "fas fa-puzzle-piece", restricted: true,
      hint: "你想要什么样的外观？",
      type: StyleFeaturesConfig
    });
    active = normalize(game.settings.get(UI_BUTTONS_SPELL_GLOW_MODULE_ID, setting));
    const root = document.documentElement;
    root.classList.toggle("spell-glow-any-enabled", Object.values(active).some(Boolean));
    applyFontPreference(game.settings.get(UI_BUTTONS_SPELL_GLOW_MODULE_ID, customFontSetting));
    indexBookStyles();
    combinedSelector = scanSelector;
    markSurfaces(document.body);
    // Classify newly opened windows before their controls or refraction effects are initialized.
    new MutationObserver(records => {
      let removed = false;
      for (const { addedNodes, removedNodes, target } of records) {
        for (const node of addedNodes) {
          if (node instanceof Element && node.isConnected) markSurfaces(node);
        }
        if (!removedNodes.length) continue;
        if (!removed) removed = Array.from(removedNodes).some(node => node instanceof Element);
        const quest = target.closest?.(".spell-glow-quest-message");
        if (quest && !quest.querySelector(".simple-quest-message")) quest.classList.remove("spell-glow-quest-message");
      }
      if (removed) for (const watcher of watchers) watcher.prune();
    }).observe(document.body, { childList: true, subtree: true });
  });

  // Foundry registers core.uiConfig after init, before setup and the first UI render.
  Hooks.once("setup", lockInterfaceTheme);
  Hooks.on("renderApplication", markApplication);
  Hooks.on("renderApplicationV2", markApplication);

  Hooks.on("preRenderApplicationV2", (app, _context, options) => {
    if (!options.isFirstRender) return;
    const classes = app.options.classes;
    const supported = app.hasFrame && supportsApplication(app, applicationTemplates(app));
    if (supported) {
      classes.push("spell-glow-surface", "spell-glow-framed-window");
    }
    const feature = featureForApp(app);
    if (feature) classes.push(`spell-glow-feature-${feature}`);
    const effectiveFeature = feature ?? (supported && !classes.includes("sidebar-popout") ? "windows" : null);
    if (effectiveFeature && !active[effectiveFeature] && !classes.includes("spell-glow-feature-disabled")) {
      classes.push("spell-glow-feature-disabled");
    }
  });
  Hooks.once("ready", () => {
    markSurfaces(document.body);
    watchChatLog(ui.chat);
  });

  return Object.freeze({ enabled: feature => active[feature] === true, isStyled, sheetClasses, watchElements });
})();
