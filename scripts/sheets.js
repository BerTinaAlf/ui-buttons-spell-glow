// Independent dnd5e sheet registrations; user-selected native and third-party sheets retain their styles.
Hooks.once("setup", () => {
  const { sheetClasses } = SpellGlowStyles;
  Hooks.on("renderDocumentSheetConfig", refreshThemes);
  if (game.system.id !== "dnd5e") return;

  const { actor: actorApplications, item: itemApplications } = game.dnd5e?.applications ?? {};
  const { CharacterActorSheet, NPCActorSheet } = actorApplications ?? {};
  const { ItemSheet5e, ContainerSheet } = itemApplications ?? {};
  if (!CharacterActorSheet || !NPCActorSheet || !ItemSheet5e || !ContainerSheet) return;

  function sheetOptions(feature, ...classes) {
    if (SpellGlowStyles.enabled(feature)) classes.unshift("themed", "theme-dark");
    return classes.length ? { classes } : {};
  }

  class SpellCharacterSheet extends CharacterActorSheet {
    static DEFAULT_OPTIONS = sheetOptions("character", "spell-glow-character-sheet");

    #pendingPartStates;

    _replaceHTML(result, content, options) {
      if (!SpellGlowStyles.enabled("character")) return super._replaceHTML(result, content, options);

      // dnd5e reads these hidden configuration labels as each list control connects.
      const listOptions = Object.values(result).flatMap(part => [
        ...part.querySelectorAll("item-list-controls datalist[data-list] > option")
      ]);
      for (const option of listOptions) {
        Object.defineProperty(option, "innerText", {
          configurable: true,
          get() { return this.textContent; }
        });
      }

      // Restore state after all parts are in place so each insertion does not force a layout.
      const pending = this.#pendingPartStates = [];
      try {
        const replacement = super._replaceHTML(result, content, options);
        for (const partState of pending) super._syncPartState(...partState);
        return replacement;
      } finally {
        this.#pendingPartStates = undefined;
        for (const option of listOptions) delete option.innerText;
      }
    }

    _syncPartState(...args) {
      if (this.#pendingPartStates) this.#pendingPartStates.push(args);
      else return super._syncPartState(...args);
    }
  }
  class SpellNPCSheet extends NPCActorSheet {
    static DEFAULT_OPTIONS = sheetOptions("npc");
  }
  class SpellItemSheet extends ItemSheet5e {
    static DEFAULT_OPTIONS = sheetOptions("item");
  }
  class SpellContainerSheet extends ContainerSheet {
    static DEFAULT_OPTIONS = sheetOptions("item");
  }

  const { DocumentSheetConfig } = foundry.applications.apps;
  const nonContainerTypes = game.documentTypes.Item.filter(type => type !== "container");
  const sheets = [
    { document: Actor, sheet: SpellCharacterSheet, feature: "character", types: ["character"], label: "法术角色卡" },
    { document: Actor, sheet: SpellNPCSheet, feature: "npc", types: ["npc"], label: "法术NPC卡" },
    { document: Item, sheet: SpellItemSheet, feature: "item", types: nonContainerTypes, label: "法术物品卡" },
    { document: Item, sheet: SpellContainerSheet, feature: "item", types: ["container"], label: "法术物品卡" }
  ];
  for (const { document, sheet, types, label, feature } of sheets) {
    DocumentSheetConfig.registerSheet(document, UI_BUTTONS_SPELL_GLOW_MODULE_ID, sheet, { types, label, themes: null, makeDefault: SpellGlowStyles.enabled(feature) });
    sheetClasses.add(sheet);
  }
  document.documentElement.classList.add("spell-glow-character-sheets");

  const systemActorSheets = new Set(Object.values(actorApplications));

  function refreshThemes(app, _html, _context, options) {
    if (!options.isFirstRender) return;
    const { form, document: { documentName, type } } = app;
    const journal = documentName === "JournalEntry" || documentName === "JournalEntryPage";
    if (journal ? !SpellGlowStyles.enabled("journal") : !sheetClasses.size) return;
    const entries = CONFIG[documentName]?.sheetClasses?.[type ?? CONST.BASE_DOCUMENT_TYPE] ?? {};
    if (!journal && !Object.values(entries).some(entry => sheetClasses.has(entry.cls))) return;
    if (!form?.elements?.sheetClass || !form.elements.defaultClass || !form.elements.theme || !form.elements.defaultTheme) return;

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
  }

  function keepsOwnStyles(sheet) {
    const { documentName, type } = sheet.document ?? {};
    if (documentName !== "Actor" && documentName !== "Item") return false;
    if (sheetClasses.has(sheet.constructor)) return false;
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

