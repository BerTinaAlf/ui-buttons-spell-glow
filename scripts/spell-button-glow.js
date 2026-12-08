const SPELL_BUTTON_SELECTOR = [
  "button:not(#heartbeat-button):not(#hotbar button):not(#bg3-hotbar-container button):not(.dnd5e2.sheet.actor button:is(.inspiration, .death-save, .pip)):not(.radio-button)",
  ".button",
  ".control-tool",
  ".scene-control",
  ".playlist-control",
  ".directory .action-buttons button",
  ".sheet-footer button",
  ".dialog-buttons button",
  ".form-footer button",
  ".tabs .item"
].join(",");

const MODULE_ID = "ui-buttons-spell-glow";
const UNSTYLED_SHEET_CLASS = "spell-glow-unstyled-sheet";
const UNSTYLED_SHEET_SELECTOR = `.${UNSTYLED_SHEET_CLASS}, `
  + '#simple-quest, [id^="simple-quest-"], #sq-timeline, .simple-quest-journal-page, .simple-quest-dialog, '
  + ".simple-quest-welcome-screen, .simple-quest-map-image, .simple-quest-modal, .chat-message:has(.simple-quest-message), "
  + ".spell-glow-character-sheets .sheet.actor.character:not(.spell-glow-character-sheet)";
const PLAYER_SIDEBAR_TABS_SETTING = "playerSidebarTabs";
const PLAYER_SIDEBAR_REPORTS_SETTING = "playerSidebarReports";
const PLAYER_SIDEBAR_SOCKET = `module.${MODULE_ID}`;
const HIDDEN_PLAYER_SIDEBAR_TAB_CLASS = "ui-buttons-spell-glow-hidden-player-sidebar-tab";
const HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS = "ui-buttons-spell-glow-hidden-player-sidebar-panel";
const FONT_AWESOME_PREFIXES = ["fa", "fas", "far", "fab", "fa-solid", "fa-regular", "fa-brands"];
let sidebarReportScope;
let lastSidebarReport;
let observedSidebarRail;
let sidebarTabsConfig;

function getPlayerSidebarTabsSetting() {
  return game.settings.get(MODULE_ID, PLAYER_SIDEBAR_TABS_SETTING) ?? {};
}

function isPlayerSidebarTabVisible(tabId, visibleTabs = getPlayerSidebarTabsSetting()) {
  return visibleTabs[tabId] !== false;
}

function getFontAwesomeClasses(element) {
  if (!element) return [];

  return Array.from(element.classList).filter((className) => (
    FONT_AWESOME_PREFIXES.includes(className) || className.startsWith("fa-")
  ));
}

function getSidebarTabIcon(tabButton) {
  const iconClasses = getFontAwesomeClasses(tabButton?.querySelector("i"));
  if (iconClasses.length) return iconClasses.join(" ");

  const buttonClasses = getFontAwesomeClasses(tabButton);
  return buttonClasses.length ? buttonClasses.join(" ") : "fas fa-circle";
}

function getSidebarTabLabel(tabId, tabButton) {
  const labelKey = tabButton?.dataset?.tooltip
    || tabButton?.getAttribute("aria-label")
    || tabButton?.getAttribute("title")
    || tabButton?.textContent?.trim()
    || tabId;

  return game.i18n?.localize ? game.i18n.localize(labelKey) : labelKey;
}

function getSidebarTabButtons() {
  const seenTabs = new Set();

  return Array.from(document.querySelectorAll("#sidebar-tabs [data-tab]")).filter((tabButton) => {
    const tabId = tabButton.dataset.tab;

    if (!tabId || seenTabs.has(tabId)) return false;
    if (tabButton.dataset.action === "toggleState") return false;
    if (tabButton.classList.contains("collapse")) return false;

    seenTabs.add(tabId);
    return true;
  });
}

function describeSidebarTab(button) {
  const id = button.dataset.tab;
  return { id, label: getSidebarTabLabel(id, button), icon: getSidebarTabIcon(button) };
}

function getCachedSidebarReports() {
  const cache = game.settings.get(MODULE_ID, PLAYER_SIDEBAR_REPORTS_SETTING);
  const reports = cache.scope === sidebarReportScope ? (cache.players ?? {}) : {};
  return Object.fromEntries(Object.entries(reports).filter(([id, report]) => {
    const user = game.users.get(id);
    return user && !user.isGM && user.role === report.role;
  }));
}

function getSidebarTabsForConfig(reports = getCachedSidebarReports()) {
  const tabs = new Map(Object.values(reports).flatMap(report => report.tabs ?? []).map(tab => [tab.id, tab]));
  const hasPlayerTabs = tabs.size > 0;
  const registered = ui.sidebar?.constructor.TABS ?? {};
  const rail = document.getElementById("sidebar-tabs");
  const players = game.users.filter(user => !user.isGM);
  const hasPlayerPacks = !players.length || game.packs.some(pack => (
    players.some(player => pack.testUserPermission(player, "OBSERVER"))
  ));
  const ordered = [];
  for (const button of getSidebarTabButtons()) {
    const id = button.dataset.tab;
    if (registered[id]?.gmOnly) {
      tabs.delete(id);
      continue;
    }
    const availableByDefault = !hasPlayerTabs && isSidebarTabAvailable(button, rail)
      && (id !== "compendium" || hasPlayerPacks);
    if (tabs.delete(id) || availableByDefault) ordered.push(describeSidebarTab(button));
  }

  return [...ordered, ...Array.from(tabs.values()).filter(tab => !registered[tab.id]?.gmOnly)];
}

function receiveSidebarReport(message) {
  if (message?.type === "request" && !game.user.isGM) {
    applyPlayerSidebarTabVisibility(true);
    return;
  }
  if (message?.type !== "report" || !game.user.isGM || !Array.isArray(message.tabs)) return;
  const player = game.users.get(message.playerId);
  if (!player || player.isGM) return;

  const tabs = message.tabs.slice(0, 200).filter(tab => (
    typeof tab?.id === "string" && tab.id.length > 0 && tab.id.length <= 128
    && typeof tab.label === "string" && typeof tab.icon === "string"
  )).map(({ id, label, icon }) => ({
    id, label: label.slice(0, 200), icon: /^[\w -]{1,150}$/.test(icon) ? icon : "fas fa-circle"
  }));
  const reports = getCachedSidebarReports();
  const report = { ...reports[player.id], role: player.role, tabs };
  if (JSON.stringify(reports[player.id]) === JSON.stringify(report)) return;

  const before = getSidebarTabsForConfig(reports);
  reports[player.id] = report;
  void game.settings.set(MODULE_ID, PLAYER_SIDEBAR_REPORTS_SETTING, { scope: sidebarReportScope, players: reports });
  if (sidebarTabsConfig?.rendered && JSON.stringify(before) !== JSON.stringify(getSidebarTabsForConfig(reports))) {
    sidebarTabsConfig.refreshTabs();
  }
}

function getSidebarTabContainer(tabButton) {
  return tabButton.closest("li") || tabButton;
}

function clearPlayerSidebarTabVisibility() {
  document.querySelectorAll(`.${HIDDEN_PLAYER_SIDEBAR_TAB_CLASS}`).forEach((element) => {
    element.classList.remove(HIDDEN_PLAYER_SIDEBAR_TAB_CLASS);
  });

  document.querySelectorAll(`.${HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS}`).forEach((element) => {
    element.classList.remove(HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS);
  });
}

function isSidebarTabAvailable(button, rail) {
  for (let node = button; node && node !== rail; node = node.parentElement) {
    if (node.hidden || node.getAttribute("aria-hidden") === "true") return false;
    const { display, visibility } = getComputedStyle(node);
    if (display === "none" || visibility === "hidden" || visibility === "collapse") return false;
  }
  return true;
}

const sidebarRailObserver = new MutationObserver(() => applyPlayerSidebarTabVisibility());

function applyPlayerSidebarTabVisibility(forceReport = false) {
  if (!game.ready || game.user?.isGM) return;

  const rail = document.getElementById("sidebar-tabs");
  if (!rail) return;
  if (observedSidebarRail !== rail) {
    sidebarRailObserver.disconnect();
    sidebarRailObserver.observe(rail, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["class", "hidden", "style", "aria-hidden", "aria-label", "data-tab"]
    });
    observedSidebarRail = rail;
  }

  // Read the player's own sidebar before applying this module's visibility rules.
  clearPlayerSidebarTabVisibility();
  const buttons = getSidebarTabButtons();
  const available = buttons.filter(button => isSidebarTabAvailable(button, rail));
  const tabs = available.map(describeSidebarTab);
  const report = JSON.stringify(tabs);
  if (forceReport === true || report !== lastSidebarReport) {
    lastSidebarReport = report;
    game.socket.emit(PLAYER_SIDEBAR_SOCKET, { type: "report", playerId: game.user.id, tabs });
  }

  const visibleTabs = { ...getPlayerSidebarTabsSetting() };
  const firstVisible = available.find(button => isPlayerSidebarTabVisible(button.dataset.tab, visibleTabs));
  const fallback = firstVisible ?? available.find(button => button.dataset.tab === "chat") ?? available[0];
  if (fallback) visibleTabs[fallback.dataset.tab] = true;

  for (const button of buttons) {
    if (!isPlayerSidebarTabVisible(button.dataset.tab, visibleTabs)) {
      getSidebarTabContainer(button).classList.add(HIDDEN_PLAYER_SIDEBAR_TAB_CLASS);
    }
  }

  for (const panel of document.querySelectorAll("#sidebar [data-tab], #sidebar-content [data-tab]")) {
    if (!panel.closest("#sidebar-tabs") && !isPlayerSidebarTabVisible(panel.dataset.tab, visibleTabs)) {
      panel.classList.add(HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS);
    }
  }

  // Ignore the class mutations made above so the observer only reacts to outside changes.
  sidebarRailObserver.takeRecords();
  const activeTab = ui.sidebar?.tabGroups?.primary ?? ui.sidebar?.activeTab
    ?? rail.querySelector("[data-tab].active, [data-tab][aria-selected='true']")?.dataset.tab;
  if (fallback && activeTab && !isPlayerSidebarTabVisible(activeTab, visibleTabs)) {
    if (ui.sidebar?.changeTab && ui[fallback.dataset.tab]) ui.sidebar.changeTab(fallback.dataset.tab, "primary");
    else fallback.click();
  }
}

class PlayerSidebarTabsConfig extends FormApplication {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "ui-buttons-spell-glow-player-sidebar-tabs-config",
      title: "法术 UI：玩家右侧栏可见项",
      template: "modules/ui-buttons-spell-glow/templates/player-sidebar-tabs-config.hbs",
      width: 420
    });
  }

  getData() {
    const visibleTabs = getPlayerSidebarTabsSetting();
    const drafts = this.drafts ?? {};
    this.drafts = null;

    return {
      tabs: getSidebarTabsForConfig().map((tab) => ({
        ...tab,
        checked: drafts[tab.id] ?? isPlayerSidebarTabVisible(tab.id, visibleTabs)
      }))
    };
  }

  activateListeners(html) {
    super.activateListeners(html);
    if (sidebarTabsConfig !== this) game.socket.emit(PLAYER_SIDEBAR_SOCKET, { type: "request" });
    sidebarTabsConfig = this;

    html.find("[data-action='select-all']").on("click", () => {
      html.find("input[type='checkbox']").prop("checked", true);
    });

    html.find("[data-action='select-none']").on("click", () => {
      html.find("input[type='checkbox']").prop("checked", false);
    });
  }

  refreshTabs() {
    this.drafts = Object.fromEntries(Array.from(this.form?.querySelectorAll("[data-sidebar-tab-id]") ?? [],
      input => [input.dataset.sidebarTabId, input.checked]));
    this.render();
  }

  async _updateObject(event) {
    const fields = event.currentTarget.querySelectorAll("[data-sidebar-tab-id]");
    if (!fields.length) return;
    const visibleTabs = Object.fromEntries(Array.from(fields, input => [input.dataset.sidebarTabId, input.checked]));

    if (!Object.values(visibleTabs).some(Boolean)) {
      const fallbackTab = visibleTabs.chat !== undefined ? "chat" : Object.keys(visibleTabs)[0];
      if (fallbackTab) visibleTabs[fallbackTab] = true;
      ui.notifications?.warn("至少需要保留一个玩家可见的右侧栏。已自动保留一个栏目。");
    }

    await game.settings.set(MODULE_ID, PLAYER_SIDEBAR_TABS_SETTING, { ...getPlayerSidebarTabsSetting(), ...visibleTabs });
    applyPlayerSidebarTabVisibility();
  }
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, PLAYER_SIDEBAR_TABS_SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: applyPlayerSidebarTabVisibility
  });

  game.settings.register(MODULE_ID, PLAYER_SIDEBAR_REPORTS_SETTING, {
    scope: "client", config: false, type: Object, default: {}
  });

  game.settings.registerMenu(MODULE_ID, "playerSidebarTabsConfig", {
    name: "玩家右侧栏可见项",
    label: "配置",
    hint: "选择非 GM 玩家能看到哪些右侧边栏标签。GM 不受影响。",
    icon: "fas fa-columns",
    type: PlayerSidebarTabsConfig,
    restricted: true
  });
});

Hooks.once("setup", () => {
  if (game.system.id !== "dnd5e") return;

  const { actor: actorApplications, item: itemApplications } = game.dnd5e?.applications ?? {};
  const { CharacterActorSheet, NPCActorSheet } = actorApplications ?? {};
  const { ItemSheet5e, ContainerSheet } = itemApplications ?? {};
  if (!CharacterActorSheet || !NPCActorSheet || !ItemSheet5e || !ContainerSheet) return;

  const glassTheme = { classes: ["themed", "theme-dark"] };
  class SpellCharacterSheet extends CharacterActorSheet {
    static DEFAULT_OPTIONS = { classes: [...glassTheme.classes, "spell-glow-character-sheet"] };
  }
  class SpellNPCSheet extends NPCActorSheet {
    static DEFAULT_OPTIONS = glassTheme;
  }
  class SpellItemSheet extends ItemSheet5e {
    static DEFAULT_OPTIONS = glassTheme;
  }
  class SpellContainerSheet extends ContainerSheet {
    static DEFAULT_OPTIONS = glassTheme;
  }

  const { DocumentSheetConfig } = foundry.applications.apps;
  const nonContainerTypes = game.documentTypes.Item.filter(type => type !== "container");
  const sheets = [
    { document: Actor, sheet: SpellCharacterSheet, types: ["character"], label: "法术角色卡" },
    { document: Actor, sheet: SpellNPCSheet, types: ["npc"], label: "法术NPC卡" },
    { document: Item, sheet: SpellItemSheet, types: nonContainerTypes, label: "法术物品卡" },
    { document: Item, sheet: SpellContainerSheet, types: ["container"], label: "法术物品卡" }
  ];
  for (const { document, sheet, types, label } of sheets) {
    DocumentSheetConfig.registerSheet(document, MODULE_ID, sheet, { types, label, themes: null, makeDefault: true });
  }
  document.documentElement.classList.add("spell-glow-character-sheets");

  const styledSheets = new Set(sheets.map(({ sheet }) => sheet));
  const systemActorSheets = new Set(Object.values(actorApplications));

  Hooks.on("renderDocumentSheetConfig", (app, _html, _context, options) => {
    const { form, document: { documentName, type } } = app;
    const entries = CONFIG[documentName].sheetClasses?.[type] ?? {};
    if (!options.isFirstRender || !Object.values(entries).some(entry => styledSheets.has(entry.cls))) return;

    const themeFields = ["theme", "defaultTheme"];
    let selectedThemes;
    form.addEventListener("change", () => {
      selectedThemes = themeFields.map(name => form.elements[name].value);
    }, true);

    // Foundry rebuilds the options from the sheet types that were selected when the form opened.
    form.addEventListener("change", () => {
      const { sheetClass, defaultClass } = form.elements;
      const choices = [sheetClass.value || defaultClass.value, defaultClass.value];
      for (const [index, name] of themeFields.entries()) {
        const input = form.elements[name];
        const field = new foundry.data.fields.StringField({ choices: entries[choices[index]]?.themes ?? {} });
        input.replaceChildren(...field.toInput({ localize: true, blank: "Default" }).children);
        input.value = selectedThemes[index];
        if (input.selectedIndex < 0) input.value = "";
      }
    });
  });

  function keepsOwnStyles(sheet) {
    const { documentName, type } = sheet.document ?? {};
    if (documentName !== "Actor" && documentName !== "Item") return false;
    if (styledSheets.has(sheet.constructor)) return false;
    if (documentName === "Actor" && type !== "character" && type !== "npc" && systemActorSheets.has(sheet.constructor)) {
      return false;
    }

    // Modules can register under the dnd5e namespace, so compare the actual sheet classes.
    const entries = Object.values(CONFIG[documentName].sheetClasses?.[type] ?? {});
    return entries.some(entry => entry.cls === sheet.constructor);
  }

  Hooks.on("preRenderDocumentSheetV2", (sheet, _context, options) => {
    if (!options.isFirstRender || !keepsOwnStyles(sheet)) return;
    const classes = sheet.options.classes;
    if (!classes.includes(UNSTYLED_SHEET_CLASS)) classes.push(UNSTYLED_SHEET_CLASS);
  });

  function markSheet(sheet) {
    if (!keepsOwnStyles(sheet)) return;
    const element = sheet.element?.[0] ?? sheet.element;
    element?.classList.add(UNSTYLED_SHEET_CLASS);
  }

  Hooks.on("renderDocumentSheetV2", markSheet);
  Hooks.on("renderActorSheet", markSheet);
  Hooks.on("renderItemSheet", markSheet);
});

Hooks.once("ready", () => {
  const activeModules = Array.from(game.modules.values()).filter(module => module.active)
    .map(module => `${module.id}@${module.version}`).sort();
  sidebarReportScope = JSON.stringify([game.world.id, game.version, game.system.version, activeModules]);
  game.socket.on(PLAYER_SIDEBAR_SOCKET, receiveSidebarReport);
  if (game.user.isGM) game.socket.emit(PLAYER_SIDEBAR_SOCKET, { type: "request" });
  else applyPlayerSidebarTabVisibility();
});
Hooks.on("renderSidebar", applyPlayerSidebarTabVisibility);
Hooks.on("collapseSidebar", applyPlayerSidebarTabVisibility);
Hooks.on("preRenderApplicationV2", (app, _context, options) => {
  if (!options.isFirstRender || !game.modules.get("simple-quest")?.active) return;

  const templateRoot = "modules/simple-quest/";
  const usesQuestTemplate = Object.values(app.constructor.PARTS ?? {}).some(({ template }) => (
    typeof template === "string" && template.startsWith(templateRoot)
  ));
  const title = app.options.window?.title;
  const usesQuestTitle = typeof title === "string" && title.startsWith("simple-quest.");
  const classes = app.options.classes;
  if ((usesQuestTemplate || usesQuestTitle) && !classes.includes(UNSTYLED_SHEET_CLASS)) classes.push(UNSTYLED_SHEET_CLASS);
});
Hooks.on("renderTabConfig", (app, html) => {
  const template = app.options.template;
  if (typeof template === "string" && template.startsWith("modules/simple-quest/")) html.addClass(UNSTYLED_SHEET_CLASS);
});
Hooks.on("updateSetting", (setting) => {
  const key = setting?.key || setting?.id;
  if (key === `${MODULE_ID}.${PLAYER_SIDEBAR_TABS_SETTING}`) applyPlayerSidebarTabVisibility();
});

Hooks.on("renderActorSheetV2", (sheet, html) => {
  if (!html.matches(".dnd5e2.sheet.actor")) return;
  const { CharacterActorSheet, NPCActorSheet } = game.dnd5e?.applications?.actor ?? {};
  if (html.matches(UNSTYLED_SHEET_SELECTOR) && sheet.constructor !== CharacterActorSheet && sheet.constructor !== NPCActorSheet) return;

  // The D&D 5e 6.1.1 template uses the wrong context for the icon but sets the button state correctly.
  for (const button of html.querySelectorAll('.effect-controls > .effect-control[data-action="toggle"]')) {
    const icon = button.querySelector(":scope > i:is(.fa-toggle-on, .fa-toggle-off)");
    if (!icon) continue;

    const enabled = button.classList.contains("active");
    icon.classList.toggle("fa-toggle-on", enabled);
    icon.classList.toggle("fa-toggle-off", !enabled);
  }
});

function createSpellMistBurst(button) {
  const rect = button.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const burst = document.createElement("span");
  burst.className = "spell-cast-mist-burst";

  const left = Math.min(Math.max(rect.left + (rect.width / 2), 24), window.innerWidth - 24);
  const top = Math.min(Math.max(rect.top + (rect.height / 2), 24), window.innerHeight - 24);

  burst.style.left = `${left}px`;
  burst.style.top = `${top}px`;
  document.body.append(burst);

  window.setTimeout(() => burst.remove(), 760);
}

document.addEventListener(
  "click",
  (event) => {
    const button = event.target.closest(SPELL_BUTTON_SELECTOR);

    if (!button || button.closest(UNSTYLED_SHEET_SELECTOR)) return;

    button.classList.remove("spell-casting");
    void button.offsetWidth;
    button.classList.add("spell-casting");
    createSpellMistBurst(button);

    window.setTimeout(() => {
      button.classList.remove("spell-casting");
    }, 680);
  },
  true
);

(() => {
  const setting = "playerSceneControls";
  const hiddenClass = "spell-glow-hidden-scene-control";
  const gmControls = new Set(["tiles", "walls", "lighting", "sounds"]);
  const controlPermissions = { drawings: "DRAWING_CREATE", regions: "REGION_CREATE", templates: "TEMPLATE_CREATE" };
  const toolPermissions = { notes: { journal: "NOTE_CREATE" } };
  let config;
  let lastReport;
  let switching = false;

  function getSettings() {
    return game.settings.get(MODULE_ID, setting);
  }

  function orderedControls(controls) {
    return Object.entries(controls ?? {}).filter(([, control]) => control && control.visible !== false)
      .sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0));
  }

  function describe(id, entry) {
    return { id, title: entry.title || id, icon: entry.icon || "fa-solid fa-circle" };
  }

  function describeControls(controls, canSeeControl = () => true, canSeeTool = () => true) {
    return orderedControls(controls).filter(([id, control]) => canSeeControl(id, control)).map(([id, control]) => ({
      ...describe(id, control),
      tools: orderedControls(control.tools).filter(([toolId, tool]) => canSeeTool(id, toolId, tool))
        .map(([toolId, tool]) => describe(toolId, tool))
    }));
  }

  function getConfigGroups(reports = getCachedSidebarReports()) {
    const reportedGroups = Object.values(reports).flatMap(report => report.controls ?? []);
    const players = game.users.filter(user => !user.isGM && !user.isBanned);
    const canUse = permission => !permission || (permission in CONST.USER_PERMISSIONS && (players.length
      ? players.some(player => player.hasPermission(permission))
      : game.permissions[permission]?.includes(CONST.USER_ROLES.PLAYER)));
    const canSeeGroup = (id, group) => !gmControls.has(id) && !group.gmOnly && canUse(controlPermissions[id]);
    const canSeeTool = (group, id, tool) => !tool.gmOnly && !(group === "tokens" && id === "unconstrainedMovement")
      && canUse(toolPermissions[group]?.[id]);
    const local = describeControls(ui.controls?.controls, canSeeGroup, canSeeTool);
    if (!reportedGroups.length) return local;

    const available = new Map();
    for (const group of reportedGroups) {
      if (!canSeeGroup(group.id, ui.controls?.controls?.[group.id] ?? {})) continue;
      if (!available.has(group.id)) available.set(group.id, { ...group, tools: new Map() });
      const entry = available.get(group.id);
      for (const tool of group.tools) {
        if (canSeeTool(group.id, tool.id, ui.controls?.controls?.[group.id]?.tools?.[tool.id] ?? {})) {
          entry.tools.set(tool.id, tool);
        }
      }
    }

    const ordered = new Map(local.filter(group => available.has(group.id)).map(group => [group.id, group]));
    for (const [id, group] of available) {
      const known = ordered.get(id);
      const tools = new Map(known?.tools.filter(tool => group.tools.has(tool.id)).map(tool => [tool.id, tool]));
      for (const [toolId, tool] of group.tools) if (!tools.has(toolId)) tools.set(toolId, tool);
      ordered.set(id, { ...(known ?? group), tools: [...tools.values()] });
    }
    return [...ordered.values()];
  }

  function receiveReport(message) {
    if (!game.user.isGM && message?.type === "request") {
      reportControls(true);
      return;
    }
    if (!game.user.isGM || message?.type !== "scene-controls" || !Array.isArray(message.controls)) return;
    const player = game.users.get(message.playerId);
    if (!player || player.isGM) return;

    const valid = entry => typeof entry?.id === "string" && entry.id.length > 0 && entry.id.length <= 128
      && typeof entry.title === "string" && typeof entry.icon === "string";
    const sanitize = ({ id, title, icon }) => ({
      id, title: title.slice(0, 200), icon: /^[\w -]{1,150}$/.test(icon) ? icon : "fa-solid fa-circle"
    });
    const controls = message.controls.slice(0, 100).filter(valid).map(group => ({
      ...sanitize(group), tools: Array.isArray(group.tools) ? group.tools.slice(0, 100).filter(valid).map(sanitize) : []
    }));
    const reports = getCachedSidebarReports();
    if (JSON.stringify(controls) === JSON.stringify(reports[player.id]?.controls)) return;
    const before = getConfigGroups(reports);
    reports[player.id] = { ...reports[player.id], role: player.role, controls };
    void game.settings.set(MODULE_ID, PLAYER_SIDEBAR_REPORTS_SETTING, { scope: sidebarReportScope, players: reports });
    if (config?.rendered && JSON.stringify(before) !== JSON.stringify(getConfigGroups(reports))) config.refresh();
  }

  function reportControls(force = false) {
    if (!game.ready || game.user.isGM || !ui.controls?.controls) return;
    const controls = describeControls(ui.controls.controls);
    const report = JSON.stringify(controls);
    if (!force && report === lastReport) return;
    lastReport = report;
    game.socket.emit(PLAYER_SIDEBAR_SOCKET, { type: "scene-controls", playerId: game.user.id, controls });
  }

  function applyVisibility() {
    if (!game.ready || game.user.isGM || !ui.controls?.element) return;
    const app = ui.controls;
    const controls = orderedControls(app.controls);
    if (!controls.length) return;
    const settings = getSettings();
    const visible = controls.filter(([id]) => settings[id]?.visible !== false);
    const fallback = visible[0] ?? controls.find(([id]) => id === "tokens") ?? controls[0];
    const allowed = new Set(visible.length ? visible.map(([id]) => id) : [fallback[0]]);
    const active = app.control?.name;

    for (const button of app.element.querySelectorAll("[data-action='control'][data-control]")) {
      getSidebarTabContainer(button).classList.toggle(hiddenClass, !allowed.has(button.dataset.control));
    }
    for (const button of app.element.querySelectorAll("[data-action='tool'][data-tool]")) {
      const hide = !allowed.has(active) || settings[active]?.tools?.[button.dataset.tool] === false;
      getSidebarTabContainer(button).classList.toggle(hiddenClass, hide);
    }

    if (!active || switching || !canvas.ready) return;
    const group = allowed.has(active) ? controls.find(([id]) => id === active) : fallback;
    const [control, entry] = group;
    const preferredTool = control === active ? app.tool?.name : entry.activeTool;
    const tools = orderedControls(entry.tools).filter(([id, tool]) => (
      !tool.button && !tool.toggle && settings[control]?.tools?.[id] !== false
    ));
    const tool = tools.find(([id]) => id === preferredTool)?.[0] ?? tools[0]?.[0];
    if (control === active && (!tool || !preferredTool || tool === preferredTool)) return;

    switching = true;
    void app.activate({ control, tool }).finally(() => {
      switching = false;
    }).catch(error => console.error(`${MODULE_ID} | Failed to select a visible scene control`, error));
  }

  class PlayerSceneControlsConfig extends FormApplication {
    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, {
        id: `${MODULE_ID}-player-scene-controls-config`,
        title: "法术 UI：玩家左侧栏可见项",
        template: `modules/${MODULE_ID}/templates/player-scene-controls-config.hbs`,
        width: 460,
        scrollY: [".spell-glow-scene-control-list"]
      });
    }

    getData() {
      const settings = this.draft?.settings ?? getSettings();
      const expanded = this.draft?.expanded;
      this.draft = null;
      return { groups: getConfigGroups().map((group, index) => ({
        ...group,
        title: game.i18n.localize(group.title),
        expanded: expanded ? expanded.has(group.id) : index === 0,
        checked: settings[group.id]?.visible !== false,
        tools: group.tools.map(tool => ({
          ...tool, title: game.i18n.localize(tool.title), checked: settings[group.id]?.tools?.[tool.id] !== false
        }))
      })) };
    }

    activateListeners(html) {
      super.activateListeners(html);
      if (config !== this) game.socket.emit(PLAYER_SIDEBAR_SOCKET, { type: "request" });
      config = this;

      html.find("input[data-control-group]").on("change", event => {
        const field = event.currentTarget;
        field.closest("[data-control-id]").querySelector("fieldset").disabled = !field.checked;
      });
    }

    readSettings() {
      return Object.fromEntries(Array.from(this.form.querySelectorAll("[data-control-id]"), group => {
        const tools = Object.fromEntries(Array.from(group.querySelectorAll("input[data-control-tool]"),
          input => [input.dataset.controlTool, input.checked]));
        return [group.dataset.controlId, { visible: group.querySelector("input[data-control-group]").checked, tools }];
      }));
    }

    refresh() {
      if (!this.form?.isConnected) return;
      const expanded = new Set(Array.from(this.form.querySelectorAll("[data-control-id]:has(details[open])"),
        group => group.dataset.controlId));
      this.draft = { settings: this.readSettings(), expanded };
      this.render();
    }

    async _updateObject() {
      const configured = this.readSettings();
      const ids = Object.keys(configured);
      if (!ids.length) return;
      if (!Object.values(configured).some(group => group.visible)) {
        configured[ids.includes("tokens") ? "tokens" : ids[0]].visible = true;
        ui.notifications.warn("至少需要保留一个玩家可见的左侧栏目。已自动保留一个栏目。");
      }
      const settings = { ...getSettings() };
      for (const [id, group] of Object.entries(configured)) {
        settings[id] = { visible: group.visible, tools: { ...settings[id]?.tools, ...group.tools } };
      }
      await game.settings.set(MODULE_ID, setting, settings);
    }
  }

  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, setting, {
      scope: "world", config: false, type: Object, default: {}, onChange: applyVisibility
    });
    game.settings.registerMenu(MODULE_ID, "playerSceneControlsConfig", {
      name: "玩家左侧栏可见项", label: "配置", hint: "设置玩家可见的左侧栏目和子工具。",
      icon: "fa-solid fa-screwdriver-wrench", type: PlayerSceneControlsConfig, restricted: true
    });
  });

  Hooks.once("ready", () => {
    game.socket.on(PLAYER_SIDEBAR_SOCKET, receiveReport);
    reportControls();
    applyVisibility();
  });

  Hooks.on("renderSceneControls", () => {
    reportControls();
    applyVisibility();
  });
  Hooks.on("activateSceneControls", applyVisibility);
  Hooks.on("canvasReady", applyVisibility);
})();
