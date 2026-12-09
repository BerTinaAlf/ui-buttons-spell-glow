const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ids = ["ui", "character", "npc", "item", "journal", "windows"];
const full = Object.fromEntries(ids.map(id => [id, true]));
const only = feature => Object.fromEntries(ids.map(id => [id, id === feature]));
const plain = value => JSON.parse(JSON.stringify(value));

function load(saved, isGM = true) {
  const callbacks = new Map();
  const registrations = new Map();
  const menus = new Map();
  const writes = [];
  const reloads = [];
  const sheets = [];
  class Element {
    constructor(featureWindow = false) { this.featureWindow = featureWindow; }
    matches(selector) { return this.featureWindow && selector.includes(".window-app"); }
    closest(selector) { return this.matches(selector) ? this : null; }
    querySelectorAll() { return []; }
  }
  class FormApplication {
    static get defaultOptions() { return {}; }
    activateListeners() {}
  }
  class CharacterActorSheet {}
  class NPCActorSheet {}
  class ItemSheet5e {}
  class ContainerSheet {}
  const rootClasses = new Set();
  const context = vm.createContext({
    Element, FormApplication, Actor: class Actor {}, Item: class Item {},
    MutationObserver: class { observe() {} },
    Hooks: {
      once(name, fn) { callbacks.set(name, fn); },
      on() {}
    },
    document: {
      body: new Element(),
      documentElement: { classList: {
        add(...names) { names.forEach(name => rootClasses.add(name)); },
        toggle(name, on) { if (on) rootClasses.add(name); else rootClasses.delete(name); }
      } }
    },
    game: {
      user: { isGM }, system: { id: "dnd5e" }, documentTypes: { Item: ["spell", "equipment", "container"] },
      dnd5e: { applications: { actor: { CharacterActorSheet, NPCActorSheet }, item: { ItemSheet5e, ContainerSheet } } },
      settings: {
        register(_module, key, options) { registrations.set(key, options); },
        registerMenu(_module, key, options) { menus.set(key, options); },
        get(_module, key) { return saved === undefined ? registrations.get(key).default : saved; },
        async set(_module, key, value) { writes.push(plain(value)); saved = value; }
      }
    },
    foundry: { utils: { mergeObject: (base, options) => ({ ...base, ...options }) }, applications: {
      settings: { SettingsConfig: { async reloadConfirm(options) { reloads.push(plain(options)); } } },
      apps: { DocumentSheetConfig: { registerSheet(document, module, sheet, options) { sheets.push({ sheet, ...plain(options) }); } } }
    } }
  });
  for (const file of ["scripts/style-features.js", "scripts/sheets.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, { filename: file });
  }
  callbacks.get("init")();
  callbacks.get("setup")();
  return { registrations, menus, writes, reloads, sheets, rootClasses, Element,
    styles: vm.runInContext("SpellGlowStyles", context) };
}

test("first enable uses all six features without overwriting world settings", () => {
  const app = load();
  const setting = app.registrations.get("styleFeatures");
  assert.equal(setting.scope, "world");
  assert.deepEqual(plain(setting.default), full);
  assert.deepEqual(app.writes, []);
  assert.equal(app.menus.get("styleFeaturesConfig").restricted, true);
  assert.ok(app.sheets.every(sheet => sheet.makeDefault));
});

test("existing choices survive startup; newly added feature keys default on", () => {
  const app = load({ ui: false, npc: false });
  assert.equal(app.rootClasses.has("spell-glow-enable-ui"), false);
  assert.equal(app.rootClasses.has("spell-glow-enable-npc"), false);
  assert.equal(app.rootClasses.has("spell-glow-enable-character"), true);
  assert.equal(app.rootClasses.has("spell-glow-enable-journal"), true);
  assert.deepEqual(app.writes, []);
});

test("disabled sheet features retain native defaults and do not force a dark theme", () => {
  const app = load(only("ui"));
  assert.equal(app.sheets.length, 4);
  for (const sheet of app.sheets) {
    assert.equal(sheet.makeDefault, false);
    assert.equal(sheet.sheet.DEFAULT_OPTIONS.classes?.includes("theme-dark") ?? false, false);
  }
  const none = load(Object.fromEntries(ids.map(id => [id, false])));
  assert.equal(none.rootClasses.has("spell-glow-any-enabled"), false);
});

test("presets update all six fields, including the input named item", () => {
  const app = load();
  const menu = new (app.menus.get("styleFeaturesConfig").type)();
  const fields = Object.fromEntries(["preset", ...ids].map(id => [id, {
    checked: true, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }
  }]));
  // HTMLFormControlsCollection.item is a method; namedItem must resolve the checkbox.
  menu.form = { elements: { item() {}, namedItem(name) { return fields[name]; } } };
  menu.activateListeners();
  for (const preset of ["character", "ui"]) {
    fields.preset.value = preset;
    fields.preset.listeners.change();
    assert.deepEqual(Object.fromEntries(ids.map(id => [id, fields[id].checked])), only(preset));
  }
  fields.item.checked = true;
  fields.item.listeners.change();
  assert.equal(fields.preset.value, "custom");
});

test("saving commits one world setting and offers a reload for all clients", async () => {
  const app = load();
  const menu = new (app.menus.get("styleFeaturesConfig").type)();
  await menu._updateObject(null, only("character"));
  assert.deepEqual(app.writes, [only("character")]);
  assert.deepEqual(app.reloads, [{ world: true }]);
  await menu._updateObject(null, only("character"));
  assert.equal(app.writes.length, 1);
});

test("players cannot save the GM-only appearance menu", async () => {
  const app = load(undefined, false);
  const menu = new (app.menus.get("styleFeaturesConfig").type)();
  await menu._updateObject(null, only("ui"));
  assert.deepEqual(app.writes, []);
  assert.deepEqual(app.reloads, []);
});

test("the modularity window follows other windows independently of desktop UI", () => {
  for (const feature of ["ui", "windows"]) {
    const app = load(only(feature));
    const menu = app.menus.get("styleFeaturesConfig").type;
    const enabled = feature === "windows";
    assert.equal(app.styles.isStyled(new app.Element(true)), enabled);
    assert.equal(menu.defaultOptions.classes.includes("theme-dark"), enabled);
    assert.equal(menu.defaultOptions.classes.includes("spell-glow-unstyled-sheet"), false);
    assert.equal(menu.defaultOptions.height, "auto");
  }
});
