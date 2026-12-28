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

  // Use the saved diff, not the button: a form submission may change several fields.
  // These parts and the listener selectors below are specific to dnd5e 6.1.
  const supportsParts = game.release?.generation === 14 && game.system.version?.startsWith("6.1.");
  const partialRenders = new WeakSet();
  const tooltipFrames = new WeakSet();
  const controlQueries = new Set([
    ".level-selector",
    'input[type="text"]:is([data-dtype="Number"], [inputmode="numeric"])',
    '.meter > [role="meter"]:has(> input)'
  ]);

  // Never patch a shared prototype or undo another module's change during await.
  function temporarilyBind(frame, name, method) {
    const previous = Object.getOwnPropertyDescriptor(frame, name);
    Object.defineProperty(frame, name, { configurable: true, writable: true, value: method });
    return () => {
      if (frame[name] !== method) return;
      if (previous) Object.defineProperty(frame, name, previous);
      else delete frame[name];
    };
  }

  function changedParts(actor, { renderContext, renderData }) {
    const itemUpdate = renderContext === "updateitems";
    if (!itemUpdate && renderContext !== "updateActor") return;
    if (itemUpdate && (!Array.isArray(renderData) || renderData.length !== 1)) return;
    const change = itemUpdate ? renderData[0] : renderData;
    if (!change?.system || !change._id) return;
    const { _id, _stats, ...diff } = change;
    const fields = Object.keys(foundry.utils.flattenObject(diff));
    if (fields.length !== 1) return;
    const [field] = fields;

    if (!itemUpdate) {
      if (_id !== actor.id) return;
      if (/^system\.(skills\.\w+\.value|abilities\.\w+\.proficient)$/.test(field)) {
        return ["sidebar", "details", "warnings"];
      }
      // Physical tools also display their proficiency bonus in the inventory.
      if (/^system\.tools\.\w+\.value$/.test(field)) return ["sidebar", "details", "inventory", "warnings"];
      return;
    }

    const item = actor.items.get(_id);
    if (!item || item.system.container || item.effects.size || item.flags.dnd5e?.cachedFor) return;
    if (field === "system.prepared" && item.type === "spell" && item.system.canPrepare
        && [0, 1].includes(change.system.prepared) && item.system.prepared === change.system.prepared) {
      return ["sidebar", "spells", "warnings"];
    }
    if (field === "system.equipped" && ["weapon", "equipment", "tool", "consumable"].includes(item.type)
        && typeof change.system.equipped === "boolean" && item.system.equipped === change.system.equipped) {
      // Include movement, AC, stealth and warnings for armor and shields.
      return ["header", "sidebar", "details", "inventory", "effects", "abilityScores", "warnings"];
    }
  }

  class SpellCharacterSheet extends CharacterActorSheet {
    static DEFAULT_OPTIONS = sheetOptions("character", "spell-glow-character-sheet");

    #pendingPartStates;

    _configureRenderOptions(options) {
      if (supportsParts && !options.isFirstRender && !options.force && !options.parts && options.mode === undefined
          && SpellGlowStyles.enabled("character") && this.isEditable && !this.actor.limited
          && !this.actor.isPolymorphed && this.element?.isConnected
          && !Object.hasOwn(this.element, "querySelectorAll") && Object.isExtensible(this.element)) {
        const parts = changedParts(this.actor, options);
        if (parts?.every(id => this.element.querySelector(`[data-application-part="${id}"]`))) {
          options.parts = parts;
          partialRenders.add(options);
        }
      }
      return super._configureRenderOptions(options);
    }

    // The system appends these controls on every render. Retained tabs already
    // have them, including the editable form's single attunement.max input.
    _renderAttunement(context, options) {
      if (!partialRenders.has(options) || options.parts.includes("inventory")) super._renderAttunement(context, options);
    }

    _renderSpellbook(context, options) {
      if (!partialRenders.has(options) || options.parts.includes("spells")) super._renderSpellbook(context, options);
    }

    async _onRender(context, options) {
      const frame = this.element;
      const partial = partialRenders.has(options);
      const guardTooltip = supportsParts && SpellGlowStyles.enabled("character") && Object.isExtensible(frame)
        && !Object.hasOwn(frame, "addEventListener");
      if (!partial && !guardTooltip) return super._onRender(context, options);

      // dnd5e binds fresh callbacks to every matching input, even on unchanged tabs.
      // Scope just these three queries on this frame until native setup finishes.
      let restoreQueries, restoreListeners;
      try {
        if (partial) {
          const query = frame.querySelectorAll;
          const scope = `:is(${options.parts.map(id => `[data-application-part="${id}"]`).join(",")})`;
          restoreQueries = temporarilyBind(frame, "querySelectorAll", function(selector) {
            return query.call(this, controlQueries.has(selector) ? `${scope} ${selector}` : selector);
          });
        }
        // The anonymous middle-click tooltip guard is also added on full renders.
        // Leave other pointer handlers and listeners with options untouched.
        if (guardTooltip) {
          const add = frame.addEventListener;
          restoreListeners = temporarilyBind(frame, "addEventListener", function(type, fn, opts) {
            if (type === "pointerdown" && opts === undefined && typeof fn === "function") {
              const source = Function.prototype.toString.call(fn);
              if (source.includes('getElementById("tooltip")') && source.includes("event.button === 1")) {
                if (tooltipFrames.has(this)) return;
                tooltipFrames.add(this);
              }
            }
            return add.call(this, type, fn, opts);
          });
        }
        await super._onRender(context, options);
      } finally {
        restoreListeners?.();
        restoreQueries?.();
        partialRenders.delete(options);
      }
    }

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

