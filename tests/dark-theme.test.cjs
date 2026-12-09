const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load() {
  const initializers = new Map();
  const listeners = new Map();
  const saved = { colorScheme: { interface: "light", applications: "" }, uiScale: 0.9, fontScale: 4,
    fade: { opacity: 0.3, speed: 200 }, chatBackground: true };
  const settingDoc = { value: saved };
  const other = { colorScheme: { interface: "light" } };
  const calls = [];
  class Element { matches() { return false; } querySelectorAll() { return []; } }
  const context = vm.createContext({
    Element, FormApplication: class {}, MutationObserver: class { observe() {} },
    Hooks: { once(name, fn) { initializers.set(name, fn); }, on(name, fn) { listeners.set(name, fn); } },
    document: { body: new Element(), documentElement: { classList: { add() {}, toggle() {} } },
      createElement() { return {}; } },
    game: {
      settings: {
        settings: new Map(), register() {}, registerMenu() {},
        get(namespace, key, options) {
          assert.equal(this, context.game.settings);
          if (namespace === "core" && key === "uiConfig") return options?.document ? settingDoc : saved;
          if (key === "styleFeatures") return {};
          return other;
        }
      },
      configureUI(config) { calls.push(config); assert.equal(this, context.game); return "configured"; }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../scripts/style-features.js"), "utf8"), context);
  initializers.get("init")();
  // Foundry makes this setting available after init; setup runs before initializeUI.
  context.game.settings.settings.set("core.uiConfig", {});
  initializers.get("setup")();
  return { context, saved, settingDoc, other, calls, render: listeners.get("renderUIConfig") };
}

test("all clients read dark interface and applications without changing saved preferences", () => {
  const { context, saved } = load();
  const config = context.game.settings.get("core", "uiConfig");
  assert.deepEqual({ ...config.colorScheme }, { interface: "dark", applications: "dark" });
  assert.deepEqual(saved.colorScheme, { interface: "light", applications: "" });
  assert.equal(config.uiScale, saved.uiScale);
  assert.equal(config.fontScale, saved.fontScale);
});

test("other settings and raw setting documents retain their normal values", () => {
  const { context, other, settingDoc } = load();
  assert.equal(context.game.settings.get("other-module", "uiConfig"), other);
  assert.equal(context.game.settings.get("core", "another-setting"), other);
  assert.equal(context.game.settings.get("core", "uiConfig", { document: true }), settingDoc);
});

test("live preview and reset drafts render dark while keeping scale and fade values", () => {
  const { context, calls } = load();
  const draft = { colorScheme: { interface: "light", applications: "light" }, uiScale: 1.2,
    fontScale: 7, fade: { opacity: 0.7, speed: 500 } };
  assert.equal(context.game.configureUI(draft), "configured");
  assert.deepEqual({ ...calls[0].colorScheme }, { interface: "dark", applications: "dark" });
  assert.equal(calls[0].uiScale, 1.2);
  assert.equal(calls[0].fontScale, 7);
  assert.equal(calls[0].fade, draft.fade);
  assert.deepEqual(draft.colorScheme, { interface: "light", applications: "light" });
});

test("theme selects lock dark and submit each saved preference once, including after partial renders", () => {
  const { render } = load();
  const hiddenFields = [];
  const inputs = Object.fromEntries(["interface", "applications"].map(key => [key, {
    name: `core.uiConfig.colorScheme.${key}`, dataset: {},
    removeAttribute(name) { delete this[name]; },
    after(hidden) { hidden.isConnected = true; hiddenFields.push(hidden); }
  }]));
  const form = { querySelector(selector) {
    const key = selector.includes("interface") ? "interface" : "applications";
    if (selector.startsWith("select")) return inputs[key];
    return hiddenFields.find(input => input.name.endsWith(`.${key}`));
  } };
  render({ form });
  render({ form });
  assert.equal(hiddenFields.length, 2);
  for (const input of Object.values(inputs)) {
    assert.equal(input.disabled, true);
    assert.equal(input.value, "dark");
    assert.equal(input.name, undefined);
  }
  assert.deepEqual(hiddenFields.map(({ value }) => value), ["light", ""]);
});
