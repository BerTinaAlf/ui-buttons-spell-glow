(() => {
  const reportsSetting = "playerSidebarReports";
  const socket = `module.${MODULE_ID}`;
  const reportHandlers = new Map();
  let reportScope;

  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, reportsSetting, {
      scope: "client", config: false, type: Object, default: {}
    });
  });

  function getCachedToolbarReports() {
    const cache = game.settings.get(MODULE_ID, reportsSetting);
    if (cache.scope !== reportScope) return {};
    return Object.fromEntries(Object.entries(cache.players ?? {}).filter(([id, report]) => {
      const user = game.users.get(id);
      return user && !user.isGM && user.role === report.role;
    }));
  }

  function parseToolbarEntries(entries, label, limit, includeTools = false) {
    if (!Array.isArray(entries)) return [];
    const fallbackIcon = label === "title" ? "fa-solid fa-circle" : "fas fa-circle";
    return entries.slice(0, limit).filter(entry => (
      typeof entry?.id === "string" && entry.id.length > 0 && entry.id.length <= 128
      && typeof entry[label] === "string" && typeof entry.icon === "string"
    )).map(entry => ({
      id: entry.id,
      [label]: entry[label].slice(0, 200),
      icon: /^[\w -]{1,150}$/.test(entry.icon) ? entry.icon : fallbackIcon,
      ...(includeTools ? { tools: parseToolbarEntries(entry.tools, label, limit) } : {})
    }));
  }

  function createToolbarReport({ type, field, parse, getEntries, getConfig }) {
    let lastSent;
    reportHandlers.set(type, message => {
      if (!Array.isArray(message[field])) return;
      const player = game.users.get(message.playerId);
      if (!player || player.isGM) return;

      const entries = parse(message[field]);
      const reports = getCachedToolbarReports();
      const previous = reports[player.id];
      if (JSON.stringify(entries) === JSON.stringify(previous?.[field])) return;

      const config = getConfig();
      const before = config?.rendered ? JSON.stringify(getEntries(reports)) : null;
      reports[player.id] = { ...previous, role: player.role, [field]: entries };
      void game.settings.set(MODULE_ID, reportsSetting, { scope: reportScope, players: reports });
      if (before !== null && before !== JSON.stringify(getEntries(reports))) config.refreshFromReport();
    });

    return {
      send(entries, force) {
        const serialized = JSON.stringify(entries);
        if (!force && serialized === lastSent) return;
        lastSent = serialized;
        game.socket.emit(socket, { type, playerId: game.user.id, [field]: entries });
      }
    };
  }

  function requestToolbarReports() {
    game.socket.emit(socket, { type: "request" });
  }

  function getToolbarButtonContainer(button) {
    return button.closest("li") ?? button;
  }

  const applySidebarVisibility = (() => {
    const PLAYER_SIDEBAR_TABS_SETTING = "playerSidebarTabs";
    const HIDDEN_PLAYER_SIDEBAR_TAB_CLASS = "ui-buttons-spell-glow-hidden-player-sidebar-tab";
    const HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS = "ui-buttons-spell-glow-hidden-player-sidebar-panel";
    const FONT_AWESOME_PREFIXES = ["fa", "fas", "far", "fab"];
    let observedSidebarRail;
    let sidebarTabsConfig;

    function getPlayerSidebarTabsSetting() {
      return game.settings.get(MODULE_ID, PLAYER_SIDEBAR_TABS_SETTING) ?? {};
    }

    function isPlayerSidebarTabVisible(tabId, visibleTabs) {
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

    function getSidebarTabsForConfig(reports = getCachedToolbarReports()) {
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

    const report = createToolbarReport({
      type: "report",
      field: "tabs",
      parse: tabs => parseToolbarEntries(tabs, "label", 200),
      getEntries: getSidebarTabsForConfig,
      getConfig: () => sidebarTabsConfig
    });

    function clearPlayerSidebarTabVisibility() {
      const hidden = `.${HIDDEN_PLAYER_SIDEBAR_TAB_CLASS}, .${HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS}`;
      for (const element of document.querySelectorAll(hidden)) {
        element.classList.remove(HIDDEN_PLAYER_SIDEBAR_TAB_CLASS, HIDDEN_PLAYER_SIDEBAR_PANEL_CLASS);
      }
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
      report.send(available.map(describeSidebarTab), forceReport === true);

      const visibleTabs = { ...getPlayerSidebarTabsSetting() };
      const firstVisible = available.find(button => isPlayerSidebarTabVisible(button.dataset.tab, visibleTabs));
      const fallback = firstVisible ?? available.find(button => button.dataset.tab === "chat") ?? available[0];
      if (fallback) visibleTabs[fallback.dataset.tab] = true;

      for (const button of buttons) {
        if (!isPlayerSidebarTabVisible(button.dataset.tab, visibleTabs)) {
          getToolbarButtonContainer(button).classList.add(HIDDEN_PLAYER_SIDEBAR_TAB_CLASS);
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
          id: `${MODULE_ID}-player-sidebar-tabs-config`,
          title: "法术 UI：玩家右侧栏可见项",
          template: `modules/${MODULE_ID}/templates/player-sidebar-tabs-config.hbs`,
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
        if (sidebarTabsConfig !== this) requestToolbarReports();
        sidebarTabsConfig = this;

        html.find('[data-action="select-all"], [data-action="select-none"]').on("click", event => {
          html.find("[data-sidebar-tab-id]").prop("checked", event.currentTarget.dataset.action === "select-all");
        });
      }

      refreshFromReport() {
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

      game.settings.registerMenu(MODULE_ID, "playerSidebarTabsConfig", {
        name: "玩家右侧栏可见项",
        label: "配置",
        hint: "选择非 GM 玩家能看到哪些右侧边栏标签。GM 不受影响。",
        icon: "fas fa-columns",
        type: PlayerSidebarTabsConfig,
        restricted: true
      });
    });

    Hooks.on("renderSidebar", applyPlayerSidebarTabVisibility);
    Hooks.on("collapseSidebar", applyPlayerSidebarTabVisibility);

    return applyPlayerSidebarTabVisibility;
  })();

  const sceneControls = (() => {
    const setting = "playerSceneControls";
    const hiddenClass = "spell-glow-hidden-scene-control";
    const gmControls = new Set(["tiles", "walls", "lighting", "sounds"]);
    const controlPermissions = { drawings: "DRAWING_CREATE", regions: "REGION_CREATE", templates: "TEMPLATE_CREATE" };
    const toolPermissions = { notes: { journal: "NOTE_CREATE" } };
    let config;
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

    function getConfigGroups(reports = getCachedToolbarReports()) {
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

    const report = createToolbarReport({
      type: "scene-controls",
      field: "controls",
      parse: controls => parseToolbarEntries(controls, "title", 100, true),
      getEntries: getConfigGroups,
      getConfig: () => config
    });

    function reportControls(force = false) {
      if (!game.ready || game.user.isGM || !ui.controls?.controls) return;
      report.send(describeControls(ui.controls.controls), force);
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
        getToolbarButtonContainer(button).classList.toggle(hiddenClass, !allowed.has(button.dataset.control));
      }
      for (const button of app.element.querySelectorAll("[data-action='tool'][data-tool]")) {
        const hide = !allowed.has(active) || settings[active]?.tools?.[button.dataset.tool] === false;
        getToolbarButtonContainer(button).classList.toggle(hiddenClass, hide);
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
        if (config !== this) requestToolbarReports();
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

      refreshFromReport() {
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

    Hooks.on("renderSceneControls", () => {
      reportControls();
      applyVisibility();
    });
    Hooks.on("activateSceneControls", applyVisibility);
    Hooks.on("canvasReady", applyVisibility);

    return { reportControls, applyVisibility };
  })();

  Hooks.once("ready", () => {
    const activeModules = Array.from(game.modules.values()).filter(module => module.active)
      .map(module => `${module.id}@${module.version}`).sort();
    reportScope = JSON.stringify([game.world.id, game.version, game.system.version, activeModules]);
    game.socket.on(socket, message => {
      if (game.user.isGM) reportHandlers.get(message?.type)?.(message);
      else if (message?.type === "request") {
        applySidebarVisibility(true);
        sceneControls.reportControls(true);
      }
    });
    if (game.user.isGM) requestToolbarReports();
    else {
      applySidebarVisibility();
      sceneControls.reportControls();
      sceneControls.applyVisibility();
    }
  });
})();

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
Hooks.on("renderActorSheetV2", (_sheet, html) => {
  if (!html.matches(".dnd5e2.sheet.actor") || !SpellGlowStyles.isStyled(html)) return;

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

    if (!button || !SpellGlowStyles.isStyled(button)) return;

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
