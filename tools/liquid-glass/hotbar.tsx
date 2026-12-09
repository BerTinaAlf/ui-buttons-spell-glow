// Foundry integration only. Components in scripts/vendor/liquid-glass are unmodified upstream files.
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { GlassButton } from "../../scripts/vendor/liquid-glass/glass-button";

const mounts = new Map<HTMLButtonElement, { root: Root; host: HTMLElement }>();

function mountButton(original: HTMLButtonElement) {
  const host = document.createElement("span");
  host.className = "spell-hotbar-button-root";
  original.replaceWith(host);
  const root = createRoot(host);
  const props: Record<string, unknown> = {};
  for (const { name, value } of original.attributes) {
    if (["class", "style"].includes(name)) continue;
    props[name === "tabindex" ? "tabIndex" : name] = value;
  }
  props.disabled = original.disabled;
  props.className = original.className;
  // asChild retains a native button, Foundry's data-action delegation and Font Awesome icons.
  flushSync(() => root.render(
    <GlassButton asChild material="tinted" size="sm">
      {createElement("button", props)}
    </GlassButton>
  ));
  const button = host.querySelector("button")!;
  mounts.set(button, { root, host });
}

export function refreshHotbar(hotbar: HTMLElement | null) {
  for (const [element, mount] of mounts) {
    if (hotbar?.contains(element)) continue;
    mount.root.unmount();
    mount.host.remove();
    mounts.delete(element);
  }
  if (!hotbar) return;
  hotbar.classList.add("spell-hotbar-glass");
  for (const button of hotbar.querySelectorAll<HTMLButtonElement>(".hotbar-controls button")) {
    if (!mounts.has(button)) mountButton(button);
  }
}
