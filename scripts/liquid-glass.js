// Radial refraction adapted from bilalgursen/liquid-glass (MIT).
// https://github.com/bilalgursen/liquid-glass/tree/6dedc5d0e7f54b04740bf250d82dab23f9f0a72e/src/components/liquid-glass
(() => {
  const hotbarCardSelector = "#hotbar #action-bar > .slot";
  const panelSelector = ":is(.app, .application, .window-app, .dialog, .sheet, .sidebar-popout)"
    + ":not(.menu-dialog):has(> .window-content),"
    + " #sidebar-content, #players, #navigation,"
    + ` #scene-navigation .scene-navigation-menu .scene, #scene-navigation-expand, ${hotbarCardSelector}`;
  const svgNamespace = "http://www.w3.org/2000/svg";
  const filterProperty = "--spell-card-filter";
  const statGlassWidth = 68;
  const statGlassHeight = statGlassWidth * 54.354 / 122.52;
  const statGlassPath = "M18.7 0H49.3Q51 0 52.27 1.13L66.73 13.95Q68 15.083 66.73 16.22L52.27 29.03Q51 30.166 49.3 30.166H18.7Q17 30.166 15.73 29.03L1.27 16.22Q0 15.083 1.27 13.95L15.73 1.13Q17 0 18.7 0Z";
  const inactiveInput = ":disabled, [readonly]";
  const clampUnit = value => Math.max(0, Math.min(1, value));
  const hotbarStylesheet = new URL("../styles/liquid-glass-hotbar.css", document.currentScript.src).href;
  let controlRenderer;

  function enableHotbar() {
    if (!SpellGlowStyles.enabled("ui")) return;
    const stylesheet = new Promise((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = hotbarStylesheet;
      link.onload = resolve;
      link.onerror = reject;
      document.head.append(link);
    });
    void Promise.all([stylesheet, import("./vendor/liquid-glass-hotbar.mjs")])
      .then(([, api]) => {
        const refresh = () => api.refreshHotbar(document.getElementById("hotbar"));
        Hooks.on("renderHotbar", refresh);
        Hooks.on("closeHotbar", () => api.refreshHotbar(null));
        refresh();
      })
      .catch(error => {
        console.error(`${UI_BUTTONS_SPELL_GLOW_MODULE_ID} | Could not initialize upstream Liquid Glass hotbar`, error);
      });
  }

  function getControlRenderer() {
    return controlRenderer ??= import("./vendor/liquid-glass-slider.mjs").then(async api => ({
      api,
      runtime: await api.getGlassRuntime()
    })).catch(() => null);
  }

  function onPointerRelease(release) {
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("blur", release);
  }

  async function enableCheckboxes(fillColor) {
    const engine = await getControlRenderer();
    if (!engine) return;

    const { api, runtime } = engine;
    // Checkbox.tsx from bilalgursen/liquid-glass (MIT), adapted to a native Foundry input.
    const BOX = 100;
    const box = 22;
    const unit = box / BOX;
    const margin = { x: 40, top: 40, bottom: 120 };
    const width = (BOX + 2 * margin.x) * unit;
    const height = (BOX + margin.top + margin.bottom) * unit;
    const radius = 30;
    const cap = BOX * 1.2;
    const swell = 1.18;
    const heldCap = cap * swell;
    const scaled = api.scaleOptics(api.sliderOptics, heldCap / 120);
    const optics = { ...scaled, restRefraction: scaled.refraction * 0.55, cornerRadius: radius * 1.2 * swell };
    const selector = 'input[type="checkbox"]:not([role="switch"], [hidden], .sr-only, .visually-hidden)';
    const frameProperty = "--spell-checkbox-frame";

    const holder = document.createElement("div");
    holder.inert = true;
    Object.assign(holder.style, { position: "fixed", inset: "0 auto auto 0", opacity: "0", pointerEvents: "none" });
    document.body.append(holder);

    function addCanvas(theme) {
      const canvas = document.createElement("canvas");
      canvas.dataset.theme = theme;
      Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", width: width + "px", height: height + "px" });
      holder.append(canvas);
      return canvas;
    }

    function drawMark(context, progress, cx, cy, mixed) {
      if (progress <= 0.02) return;
      const points = (mixed ? [[-0.24, 0], [0.24, 0]] : [[-0.27, 0.02], [-0.08, 0.2], [0.29, -0.2]])
        .map(([x, y]) => [cx + x * box, cy + y * box]);
      let length = 0;
      for (let i = 1; i < points.length; i++) {
        length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      }
      context.save();
      context.strokeStyle = "#ffffff";
      context.lineWidth = box * 0.13;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.setLineDash([length, length]);
      context.lineDashOffset = length * (1 - progress);
      context.beginPath();
      context.moveTo(...points[0]);
      for (const point of points.slice(1)) context.lineTo(...point);
      context.stroke();
      context.restore();
    }

    function draw(context, tokens, fill, press, mixed) {
      const x = margin.x * unit;
      const y = margin.top * unit;
      api.roundRect(context, x, y, box, box, radius * unit);
      context.fillStyle = tokens.well;
      context.fill();
      const progress = clampUnit(fill);
      if (progress > 0) {
        context.save();
        context.globalAlpha = progress;
        api.roundRect(context, x, y, box, box, radius * unit);
        context.fillStyle = fillColor;
        context.fill();
        drawMark(context, progress, x + box / 2, y + box / 2, mixed);
        context.restore();
      }

      const lens = api.pressedLens(press, { w: cap, h: cap }, { w: heldCap, h: heldCap }, 0, optics);
      return {
        ...lens, radius: radius * lens.hy / (BOX / 2), x: margin.x + BOX / 2, y: margin.top + BOX / 2,
        stretchX: 1, stretchY: 1, shiftX: 0
      };
    }

    const frames = [];
    const root = document.documentElement;
    const image = canvas => 'url("' + canvas.toDataURL() + '")';
    let ready = false;
    try {
      for (const theme of ["light", "dark"]) {
        for (const state of ["off", "on", "mixed"]) {
          const canvas = addCanvas(theme);
          const view = await runtime.createView(canvas, () => ({
            width, height, unit,
            draw(context, _foreground, tokens) {
              return draw(context, tokens, Number(state !== "off"), 0, state === "mixed");
            }
          }));
          frames.push({ canvas, view, theme, state });
        }
      }
      // Resting inputs share textures. A single view animates the active input.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      ready = frames.every(({ view }) => view.stats().renders);
      if (!ready) return;
      for (const { canvas, theme, state } of frames) {
        root.style.setProperty("--spell-checkbox-" + theme + "-" + state, image(canvas));
      }
    } finally {
      for (const { view, canvas } of frames) {
        view.dispose();
        canvas.remove();
      }
      if (!ready) holder.remove();
    }

    const canvas = addCanvas("light");
    const forcedColors = matchMedia("(forced-colors: active)");
    let active;
    function clearFrame() {
      active?.input.style.removeProperty(frameProperty);
      active = null;
    }

    const view = await runtime.createView(canvas, () => ({
      width, height, unit, cursorLight: Boolean(active),
      step(dt, reduced) {
        if (!active) return false;
        if (!active.input.isConnected || forcedColors.matches || active.input.matches(inactiveInput)) {
          clearFrame();
          return false;
        }
        const { input, fill, press, pressed } = active;
        const checked = Number(input.checked || input.indeterminate);
        if (reduced) {
          fill.x = checked;
          press.x = Number(pressed);
        } else {
          const filling = api.stepSpring(fill, checked, 18, 1, dt);
          const pressing = api.stepSpring(press, Number(pressed), api.PRESS.omega, api.PRESS.zeta, dt);
          if (filling || pressing) return true;
        }
        if (!pressed) clearFrame();
        return false;
      },
      draw(context, _foreground, tokens) {
        return draw(context, tokens, active?.fill.x ?? 0, active?.press.x ?? 0, active?.input.indeterminate);
      }
    }), () => {
      if (active) active.input.style.setProperty(frameProperty, image(canvas));
    });

    function start(input, pressed, initialFill) {
      if (active?.input !== input) {
        clearFrame();
        active = { input, fill: { x: initialFill, v: 0 }, press: { x: 0, v: 0 }, pressed: false };
        const center = (margin.x + BOX / 2) * unit;
        const bounds = input.getBoundingClientRect();
        holder.style.left = (bounds.left + bounds.width / 2 - center) + "px";
        holder.style.top = (bounds.top + bounds.height / 2 - center) + "px";
      }
      const theme = input.closest(".theme-dark, .theme-light")?.classList.contains("theme-dark") ? "dark" : "light";
      const emptyTheme = getComputedStyle(input).getPropertyValue("--spell-checkbox-empty-theme").trim();
      const checkboxTheme = !input.checked && !input.indeterminate && emptyTheme ? emptyTheme : theme;
      if (canvas.dataset.theme !== checkboxTheme) canvas.dataset.theme = checkboxTheme;
      active.pressed ||= pressed;
      view.invalidate();
    }

    function isEnabled(input) {
      return !forcedColors.matches && input.matches?.(selector) && SpellGlowStyles.isStyled(input)
        && !input.matches(inactiveInput);
    }

    document.addEventListener("pointerdown", ({ target, button, isPrimary }) => {
      if (isPrimary && button === 0 && isEnabled(target)) start(target, true, Number(target.checked || target.indeterminate));
    }, true);

    function release() {
      if (!active?.pressed) return;
      active.pressed = false;
      view.invalidate();
    }

    onPointerRelease(release);
    document.addEventListener("pointerout", event => {
      if (event.target === active?.input) release();
    }, true);

    document.addEventListener("input", ({ target }) => {
      if (isEnabled(target)) start(target, false, Number(!target.checked));
    }, true);

    root.classList.add("spell-glass-checkboxes");
  }

  function enableModeSwitch() {
    const selector = ".dnd5e2.sheet > .window-header > slide-toggle.mode-slider";
    const disabledSwitch = "[disabled], :disabled";
    const progressProperty = "--spell-switch-progress";
    const stopWindowDrag = event => event.stopPropagation();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const switches = new Map();
    const targetChecked = toggle => switches.get(toggle)?.pending?.checked ?? toggle.checked;
    let drag;
    let suppressClick;

    document.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      suppressClick = null;
      const toggle = event.target.closest?.(selector);
      if (drag || !SpellGlowStyles.isStyled(toggle) || toggle.matches(disabledSwitch)) return;

      const track = toggle.querySelector(".slide-toggle-track");
      const thumb = track?.querySelector(".slide-toggle-thumb");
      if (!thumb || !track.offsetWidth) return;
      const { paddingLeft, paddingRight } = getComputedStyle(track);
      const travel = (track.clientWidth - thumb.offsetWidth - parseFloat(paddingLeft) - parseFloat(paddingRight))
        * track.getBoundingClientRect().width / track.offsetWidth;
      if (travel <= 0) return;

      switches.get(toggle)?.cancelTail?.();
      drag = { toggle, start: event.clientX, checked: targetChecked(toggle), pointerId: event.pointerId, travel, moved: false };
      toggle.classList.add("spell-switch-pressed");
      switches.get(toggle)?.view?.invalidate();
      // Older sheets start dragging the window when pointerdown bubbles to its header.
      toggle.addEventListener("pointerdown", stopWindowDrag, { once: true });
      toggle.setPointerCapture(event.pointerId);
    }, true);

    function dragProgress(event) {
      return clampUnit(Number(drag.checked) + (event.clientX - drag.start) / drag.travel);
    }

    document.addEventListener("pointermove", event => {
      if (event.pointerId !== drag?.pointerId) return;
      if (!drag.moved && Math.abs(event.clientX - drag.start) < 3) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.toggle.classList.add("spell-switch-dragging");
      }
      drag.toggle.style.setProperty(progressProperty, dragProgress(event));
      switches.get(drag.toggle)?.view?.invalidate();
    }, true);

    function endDrag(event) {
      if (event.pointerId !== drag?.pointerId) return;
      const { toggle, moved } = drag;
      const checked = event.type === "pointerup" && dragProgress(event) >= 0.5;
      drag = null;
      toggle.classList.remove("spell-switch-pressed");
      switches.get(toggle)?.view?.invalidate();
      if (!moved) return;
      toggle.classList.remove("spell-switch-dragging");
      toggle.style.removeProperty(progressProperty);
      if (event.type !== "pointerup") return;

      // A drag commits through the native click. Ignore the browser's ensuing pointer click.
      suppressClick = toggle;
      if (checked !== targetChecked(toggle) && toggle.isConnected && !toggle.matches(disabledSwitch)) toggle.click();
    }

    document.addEventListener("pointerup", endDrag, true);
    document.addEventListener("pointercancel", endDrag, true);
    document.addEventListener("lostpointercapture", endDrag, true);

    function cancelModeChange(state) {
      if (!state.pending) return;
      if (state.pending.frame) window.cancelAnimationFrame(state.pending.frame);
      state.pending = null;
    }

    function commitModeChange(toggle, state) {
      const { checked } = state.pending;
      cancelModeChange(state);
      if (!toggle.isConnected || !SpellGlowStyles.isStyled(toggle) || toggle.matches(disabledSwitch) || toggle.checked === checked) {
        state.view.invalidate();
        return;
      }

      state.replaying = true;
      try {
        toggle.click();
      } finally {
        state.replaying = false;
        state.view.invalidate();
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) return;
      for (const [toggle, state] of switches) {
        if (state.pending) commitModeChange(toggle, state);
      }
    });

    document.addEventListener("click", event => {
      if (event.isTrusted && event.detail && suppressClick?.contains(event.target)) {
        suppressClick = null;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      if (event.button !== 0 || event.defaultPrevented || document.hidden || reducedMotion.matches) return;
      const toggle = event.target.closest?.(selector);
      const state = switches.get(toggle);
      if (!state?.view || state.replaying || !toggle.closest(".sheet").matches(".actor")
        || !SpellGlowStyles.isStyled(toggle) || toggle.matches(disabledSwitch)) return;

      state.cancelTail?.();
      event.preventDefault();
      event.stopImmediatePropagation();
      const checked = !targetChecked(toggle);
      cancelModeChange(state);
      if (checked !== toggle.checked) {
        // The canvas can draw the switch before the native click starts submitting and rendering the sheet.
        state.pending = { checked, frame: 0 };
      }
      state.view.invalidate();
    }, true);

    function renderSwitch(toggle) {
      if (switches.has(toggle) || !SpellGlowStyles.isStyled(toggle)) return;
      const state = {};
      switches.set(toggle, state);
      void getControlRenderer().then(async engine => {
        if (!engine || !toggle.isConnected) return;
        const { api, runtime } = engine;
        const unit = 1 / 3;
        const track = { w: 120, h: 60 };
        // Retain the circular wrench badge while using the upstream press lens and optics.
        const knob = { w: 57, h: 57 };
        const lensScale = 1.55;
        const margin = { x: 60, top: 50, bottom: 130 };
        const travel = 51;
        const centerY = margin.top + track.h / 2;
        const width = (track.w + 2 * margin.x) * unit;
        const height = (track.h + margin.top + margin.bottom) * unit;
        const position = { x: Number(toggle.checked), v: 0 };
        const press = { x: 0, v: 0 };
        let lastFrame;
        let snapshot;
        let readyForTail = false;
        const optics = { ...api.scaleOptics(api.sliderOptics, knob.h * lensScale / 120), refraction: 26, cornerRadius: 999 };
        const style = getComputedStyle(toggle);
        const trackColor = style.getPropertyValue("--spell-switch-track-off").trim();
        const accent = style.getPropertyValue("--spell-switch-track-on").trim();
        const canvas = document.createElement("canvas");
        canvas.className = "spell-switch-canvas";
        canvas.dataset.theme = "dark";
        canvas.setAttribute("aria-hidden", "true");
        Object.assign(canvas.style, { left: `${-margin.x * unit}px`, top: `calc(50% - ${centerY * unit}px)`, width: `${width}px`, height: `${height}px` });
        toggle.append(canvas);

        function commitAfterFrame() {
          const pending = state.pending;
          if (!pending || pending.frame || drag?.toggle === toggle) return false;
          pending.frame = window.requestAnimationFrame(() => {
            if (state.pending !== pending) return;
            pending.frame = 0;
            if (drag?.toggle !== toggle) commitModeChange(toggle, state);
          });
          return true;
        }

        function stepSwitch(position, press, target, pressed, dragging, elapsed) {
          const moving = dragging ? api.stepSpring(position, target, 40, 1, elapsed) : api.stepSpring(position, target, 15, 0.7, elapsed);
          const travelling = !dragging && Math.abs(position.x - target) > 0.08;
          const pressing = api.stepSpring(press, Number(pressed || travelling), api.PRESS.omega, api.PRESS.zeta, elapsed);
          return moving || pressing;
        }

        const isAtRest = (position, press, target) => Math.abs(position.x - target) < 0.05 && Math.abs(press.x) < 0.18;

        function playReleaseTail() {
          const pending = state.pending;
          if (!pending || pending.frame || drag?.toggle === toggle || !view.paint || !Element.prototype.animate) return;
          const thumb = toggle.querySelector(".slide-toggle-thumb");
          const rect = canvas.getBoundingClientRect();
          if (!thumb || !rect.width || !rect.height) return;
          const glyph = getComputedStyle(thumb, "::before");
          if (!glyph.content.startsWith('"')) return;
          const bounds = thumb.getBoundingClientRect();
          const scale = canvas.width / rect.width;
          const centerX = (bounds.left + bounds.width / 2 - rect.left) * scale;
          const centerY = (bounds.top + bounds.height / 2 - rect.top) * canvas.height / rect.height;
          const restingColor = getComputedStyle(thumb).color;
          const frameMs = 1000 / 120;
          const positionCopy = { ...position };
          const pressCopy = { ...press };
          const frames = [{ x: position.x, press: press.x }];
          for (let i = 0; i < 30; i++) {
            stepSwitch(positionCopy, pressCopy, 1, false, false, frameMs / 1000);
            if (isAtRest(positionCopy, pressCopy, 1)) {
              frames.push({ x: 1, press: 0 });
              break;
            }
            frames.push({ x: positionCopy.x, press: pressCopy.x });
          }
          if (frames.at(-1).x !== 1 || frames.at(-1).press !== 0) return;

          // Paint the original lens, track and wrench into a strip that the compositor can advance on its own.
          const strip = document.createElement("canvas");
          const frameWidth = canvas.width;
          strip.width = frameWidth * frames.length;
          strip.height = canvas.height;
          const context = strip.getContext("2d");
          if (!context) return;
          context.font = `${glyph.fontWeight} ${parseFloat(glyph.fontSize) * canvas.width / width}px ${glyph.fontFamily}`;
          context.textAlign = "center";
          context.textBaseline = "middle";
          const wrench = glyph.content.slice(1, -1);
          try {
            for (const [index, frame] of frames.entries()) {
              if (index) {
                snapshot = frame;
                view.paint();
              }
              const left = index * frameWidth;
              context.drawImage(canvas, left, 0);
              context.save();
              context.fillStyle = frame.press > 0.5 ? "#eef1ff" : restingColor;
              if (frame.press > 0.5) {
                context.shadowColor = "#201736";
                context.shadowBlur = 3 * (canvas.width / width);
                context.shadowOffsetY = canvas.width / width;
              }
              const offset = (frame.x - position.x) * travel * unit * canvas.width / width;
              context.fillText(wrench, left + centerX + offset, centerY);
              context.restore();
            }
          } catch {
            return;
          } finally {
            snapshot = undefined;
            view.paint();
          }

          const overlay = document.createElement("span");
          overlay.className = "spell-switch-release";
          overlay.setAttribute("aria-hidden", "true");
          Object.assign(overlay.style, { left: canvas.style.left, top: canvas.style.top, width: `${width}px`, height: `${height}px` });
          Object.assign(strip.style, { width: `${width * frames.length}px`, height: `${height}px` });
          overlay.append(strip);
          toggle.append(overlay);
          const steps = frames.length - 1;
          const animation = strip.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-width * steps}px)` }],
            { duration: steps * frameMs, easing: `steps(${steps}, end)`, fill: "forwards" });
          toggle.classList.add("spell-switch-releasing");
          state.cancelTail = () => {
            state.cancelTail = undefined;
            animation.cancel();
            overlay.remove();
            toggle.classList.remove("spell-switch-releasing");
          };
          animation.onfinish = () => {
            state.cancelTail?.();
            if (!toggle.checked || !toggle.isConnected) return;
            position.x = 1;
            position.v = press.x = press.v = 0;
            lastFrame = undefined;
            view.paint();
          };
          commitAfterFrame();
        }

        const view = await runtime.createView(canvas, () => ({
          width, height, unit, cursorLight: true,
          step(dt, reduced) {
            const now = performance.now();
            const elapsed = lastFrame === undefined ? dt : Math.max(dt, (now - lastFrame) / 1000);
            const dragging = drag?.toggle === toggle && drag.moved;
            const target = dragging ? Number(toggle.style.getPropertyValue(progressProperty)) : Number(targetChecked(toggle));
            const pressed = toggle.classList.contains("spell-switch-pressed");
            const oldPosition = position.x;
            const oldPress = press.x;
            if (reduced) {
              position.x = target;
              position.v = 0;
              press.x = Number(pressed);
              press.v = 0;
              lastFrame = undefined;
              commitAfterFrame();
              return position.x !== oldPosition || press.x !== oldPress;
            }
            const moving = stepSwitch(position, press, target, pressed, dragging, elapsed);
            if (isAtRest(position, press, target) && commitAfterFrame()) {
              // Paint the resting thumb before the next frame can start the sheet work.
              position.x = target;
              position.v = press.x = press.v = 0;
              lastFrame = undefined;
              return true;
            }
            readyForTail = !!state.pending && !state.pending.frame && target === 1 && position.x >= target && !pressed;
            lastFrame = moving ? now : undefined;
            return moving || position.x !== oldPosition || press.x !== oldPress;
          },
          draw(context) {
            const x = snapshot?.x ?? position.x;
            const pressure = snapshot?.press ?? press.x;
            const progress = clampUnit(x);
            api.drawTrack(context, {
              x: margin.x * unit, y: centerY * unit, length: track.w * unit, height: track.h * unit,
              fillEnd: (margin.x + track.w) * unit, track: trackColor, accent, fillOpacity: progress
            });
            if (!snapshot) {
              toggle.style.setProperty("--spell-switch-rendered-offset", `${x * travel * unit}px`);
              toggle.classList.toggle("spell-switch-clear", pressure > 0.5);
            }
            return {
              ...api.pressedLens(pressure, knob, { w: knob.w * lensScale, h: knob.h * lensScale }, 1, optics),
              x: margin.x + 6 + knob.w / 2 + x * travel, y: centerY,
              stretchX: 1, stretchY: 1, shiftX: 0, frostCenter: "#ffffff", frostEdge: "#e9ebef"
            };
          }
        }), () => {
          if (!readyForTail) return;
          readyForTail = false;
          playReleaseTail();
        });
        if (switches.get(toggle) !== state || !toggle.isConnected) {
          view.dispose();
          canvas.remove();
          return;
        }
        state.view = view;
        toggle.classList.add("spell-switch-rendered");
      }).catch(() => toggle.querySelector(".spell-switch-canvas")?.remove());
    }

    for (const toggle of document.querySelectorAll(selector)) renderSwitch(toggle);
    new MutationObserver(records => {
      for (const { target, type, addedNodes } of records) {
        if (type === "attributes") {
          switches.get(target)?.view?.invalidate();
          continue;
        }
        for (const node of addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          visitSpellGlowElements(node, selector, renderSwitch);
        }
      }
      if (!records.some(record => record.removedNodes.length)) return;
      for (const [toggle, state] of switches) {
        if (toggle.isConnected) continue;
        if (drag?.toggle === toggle) drag = null;
        cancelModeChange(state);
        state.cancelTail?.();
        state.view?.dispose();
        switches.delete(toggle);
      }
    }).observe(document.body, { childList: true, attributes: true, attributeFilter: ["checked"], subtree: true });
  }

  function svgElement(name, attributes) {
    const element = document.createElementNS(svgNamespace, name);
    for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, value);
    return element;
  }

  function enableRangeSliders(fillColor) {
    const selector = 'input[type="range"]';
    const sliders = new Map();
    const unit = 6 / 32;
    const margin = 80 * unit;
    const height = (80 + 220) * unit;
    const rest = { w: 132, h: 68 };
    const held = { w: 245, h: 120 };

    const resizeObserver = new ResizeObserver(() => {
      for (const [input, slider] of sliders) updateGeometry(input, slider);
    });

    function getFraction(input) {
      const min = Number(input.min || 0);
      const span = Number(input.max || 100) - min;
      return span > 0 ? clampUnit((input.valueAsNumber - min) / span) : 0;
    }

    function setProgress(input, slider) {
      const fraction = getFraction(input);
      slider.fraction = fraction;
      input.style.setProperty("--spell-volume-progress", fraction);
      slider.visual.style.setProperty("--spell-volume-progress", fraction);
      slider.view?.invalidate();
    }

    function updateGeometry(input, slider) {
      const { visual } = slider;
      slider.width = Math.max(1, input.clientWidth);
      Object.assign(visual.style, {
        left: `${input.offsetLeft + input.clientLeft}px`, top: `${input.offsetTop + input.clientTop}px`,
        width: `${input.clientWidth}px`, height: `${input.clientHeight}px`,
        display: input.getClientRects().length ? "" : "none"
      });
      const reversed = getComputedStyle(input).direction === "rtl";
      visual.classList.toggle("spell-range-reversed", reversed);
      visual.classList.toggle("spell-range-disabled", input.matches(inactiveInput));
      setProgress(input, slider);
    }

    function renderSlider(input, slider) {
      const { visual } = slider;
      const canvas = document.createElement("canvas");
      canvas.className = "spell-volume-canvas";
      canvas.dataset.theme = "dark";
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.setProperty("--spell-volume-canvas-margin", `${margin}px`);
      canvas.style.height = `${height}px`;
      visual.append(canvas);
      void getControlRenderer().then(async engine => {
        if (!engine || sliders.get(input) !== slider) {
          canvas.remove();
          return;
        }
        const { api, runtime } = engine;
        const { position, press } = slider;
        const view = await runtime.createView(canvas, () => ({
          width: slider.width + margin * 2,
          height,
          unit,
          cursorLight: true,
          step(dt, reduced) {
            const pressTarget = Number(slider.pressed);
            if (reduced) {
              position.x = slider.fraction;
              position.v = 0;
              press.x = pressTarget;
              press.v = 0;
              slider.stretch = 0;
              return false;
            }
            const oldPosition = position.x;
            const oldPress = press.x;
            const moving = api.stepSpring(position, slider.fraction, 30, 1, dt);
            const pressing = api.stepSpring(press, pressTarget, api.PRESS.omega, api.PRESS.zeta, dt);
            const stretch = Math.max(-0.04, Math.min(0.04, position.v * slider.width / unit * 9e-5));
            slider.stretch += (stretch - slider.stretch) * Math.min(1, dt * 18);
            return moving || pressing || position.x !== oldPosition || press.x !== oldPress || Math.abs(slider.stretch) > 1e-4;
          },
          draw(context, _foreground, tokens) {
            const lens = api.pressedLens(press.x, rest, held, 1, api.sliderOptics);
            const length = slider.width / unit;
            const amount = clampUnit(press.x);
            const inset = Math.min(length / 2, lens.hx * (1 - 0.44 * amount));
            const center = Math.min(length - inset, Math.max(inset, position.x * length - 22 * amount));
            api.drawTrack(context, {
              x: margin, y: margin, length: slider.width, height: 32 * unit,
              fillEnd: margin + center * unit, track: tokens.track, accent: fillColor
            });
            return {
              ...lens, x: 80 + center, y: 80,
              stretchX: 1 + Math.abs(slider.stretch), stretchY: 1 - Math.abs(slider.stretch) * 0.45,
              shiftX: slider.stretch * -60, frostCenter: "#ffffff", frostEdge: "#e9ebef"
            };
          }
        }));
        if (sliders.get(input) !== slider) {
          view.dispose();
          return;
        }
        slider.view = view;
        input.classList.add("spell-range-rendered");
        visual.classList.add("spell-range-rendered");
      }).catch(() => canvas.remove());
    }

    function isHorizontalSlider(input) {
      return SpellGlowStyles.isStyled(input) && input.getAttribute("orient") !== "vertical"
        && getComputedStyle(input).writingMode.startsWith("horizontal");
    }

    function attachSlider(input, slider) {
      const parent = input.parentElement;
      if (getComputedStyle(parent).position === "static") parent.classList.add("spell-range-anchor");
      // Keep native inputs directly inside range-picker and forms, including their number fields and listeners.
      parent.append(slider.visual);
      input.classList.add("spell-glass-range");
      if (slider.view) input.classList.add("spell-range-rendered");
      slider.parent = parent;
      sliders.set(input, slider);
      resizeObserver.observe(input);
      resizeObserver.observe(parent);
      updateGeometry(input, slider);
    }

    function styleSlider(input) {
      if (!input.parentElement || !isHorizontalSlider(input)) return;
      const visual = document.createElement("span");
      visual.className = "spell-range-visual";
      visual.setAttribute("aria-hidden", "true");
      const volumeName = input.closest(".global-volume-slider[name]")?.getAttribute("name");
      const playlist = volumeName && input.closest(".playlists-sidebar, #playlists, #playlists-popout");
      const fraction = getFraction(input);
      const slider = {
        visual, playlist, volumeName, fraction, width: 1, position: { x: fraction, v: 0 },
        press: { x: 0, v: 0 }, stretch: 0, pressed: false
      };
      const lens = document.createElement("span");
      lens.className = "spell-volume-lens";
      lens.setAttribute("aria-hidden", "true");
      visual.append(lens);
      attachSlider(input, slider);
      renderSlider(input, slider);
    }

    function replacementVolumeInput(input, { playlist, volumeName, view }) {
      if (input.isConnected || !view || !playlist?.isConnected) return null;
      const control = playlist.querySelector(`.global-volume-slider[name="${CSS.escape(volumeName)}"]`);
      const replacement = control?.matches(selector) ? control : control?.querySelector(selector);
      return replacement && !sliders.has(replacement) && isHorizontalSlider(replacement) ? replacement : null;
    }

    function refreshSliders() {
      for (const [input, slider] of sliders) {
        if (input.isConnected && input.matches(selector) && input.parentElement === slider.parent
          && slider.visual.isConnected && isHorizontalSlider(input)) {
          updateGeometry(input, slider);
          continue;
        }
        resizeObserver.unobserve(input);
        input.classList.remove("spell-glass-range", "spell-range-rendered");
        input.style.removeProperty("--spell-volume-progress");
        sliders.delete(input);
        if (![...sliders.values()].some(other => other.parent === slider.parent)) {
          resizeObserver.unobserve(slider.parent);
          slider.parent.classList.remove("spell-range-anchor");
        }
        // Foundry replaces the global volume controls while their release animation is running.
        const replacement = replacementVolumeInput(input, slider);
        if (replacement) attachSlider(replacement, slider);
        else {
          slider.view?.dispose();
          slider.visual.remove();
        }
      }
      for (const input of document.querySelectorAll(selector)) {
        if (!sliders.has(input)) styleSlider(input);
      }
    }

    let frame;
    function scheduleRefresh() {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        refreshSliders();
      });
    }

    // Native pointer and keyboard events retain each system/module's preview, snapping and save behavior.
    document.addEventListener("pointerdown", event => {
      const slider = sliders.get(event.target);
      if (!slider || !event.isPrimary || event.button !== 0 || event.target.matches(inactiveInput)) return;
      slider.pressed = true;
      slider.pointerId = event.pointerId;
      slider.visual.classList.add("spell-volume-pressed");
      slider.view?.invalidate();
    }, true);
    function release(event) {
      for (const slider of sliders.values()) {
        if (!slider.pressed || (event.type !== "blur" && slider.pointerId !== event.pointerId)) continue;
        slider.pressed = false;
        slider.visual.classList.remove("spell-volume-pressed");
        slider.view?.invalidate();
      }
    }
    onPointerRelease(release);
    for (const type of ["input", "change"]) {
      document.addEventListener(type, event => {
        const slider = sliders.get(event.target);
        if (slider) setProgress(event.target, slider);
        // range-picker refreshes its range after dispatching changes from its number field.
        if (event.target.closest?.("range-picker")) scheduleRefresh();
      }, true);
    }
    document.addEventListener("reset", scheduleRefresh, true);
    new MutationObserver(scheduleRefresh).observe(document.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["class", "type", "min", "max", "step", "value", "disabled", "readonly", "dir", "orient"]
    });
    refreshSliders();
  }

  function enableCharacterStatCutouts() {
    const svgImage = (viewBox, content) => {
      const svg = `<svg xmlns="${svgNamespace}" viewBox="${viewBox}" preserveAspectRatio="none">${content}</svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    };
    document.documentElement.style.setProperty("--spell-stat-shape",
      svgImage("0 0 68 30.166", `<path d="${statGlassPath}"/>`));

    const sheets = new WeakMap();

    function trackSheet(app, sheet) {
      if (!(sheet instanceof HTMLElement) || !sheet.matches(".spell-glow-character-sheet") || !SpellGlowStyles.isStyled(sheet)) return;
      const content = sheet.querySelector(":scope > .window-content");
      const body = content?.querySelector(".sheet-body");
      const scroller = body?.querySelector(".main-content");
      const sidebar = scroller?.querySelector(".sidebar");
      const badges = [...sidebar?.querySelectorAll(".stats .lozenges > .lozenge") ?? []];
      const previous = sheets.get(app);
      if (previous?.sheet === sheet && previous.body === body && previous.badges.every((badge, index) => badge === badges[index])) {
        previous.schedule();
        return;
      }
      previous?.dispose();
      if (badges.length !== 3) return;

      const background = document.createElement("span");
      background.className = "spell-character-content-background";
      background.setAttribute("aria-hidden", "true");
      // The sheet body's fade mask blocks refraction of the map behind it.
      const glass = document.createElement("span");
      glass.className = "spell-character-stat-glass";
      glass.setAttribute("aria-hidden", "true");
      const lenses = badges.map(() => glass.appendChild(document.createElement("span")));
      content.prepend(background, glass);
      let frame;
      let lastMask;

      function update() {
        frame = undefined;
        const bounds = sheet.getBoundingClientRect();
        if (!sheet.clientWidth || !sheet.clientHeight || !bounds.width || !bounds.height) return;
        const scaleX = bounds.width / sheet.offsetWidth;
        const scaleY = bounds.height / sheet.offsetHeight;
        const x = bounds.left + sheet.clientLeft * scaleX;
        const y = bounds.top + sheet.clientTop * scaleY;
        const width = sheet.clientWidth;
        const height = sheet.clientHeight;
        const round = value => Math.round(value * 100) / 100;
        const rect = element => {
          const box = element.getBoundingClientRect();
          return [round((box.left - x) / scaleX), round((box.top - y) / scaleY),
            round(box.width / scaleX), round(box.height / scaleY)];
        };
        const [scrollX, scrollY, scrollWidth, scrollHeight] = rect(scroller);
        const badgeRects = badges.map(rect);
        const holes = badgeRects.map(([left, top, w]) => {
          return `<path d="${statGlassPath}" transform="translate(${left} ${top}) scale(${w / statGlassWidth})"/>`;
        }).join("");
        const mask = svgImage(`0 0 ${width} ${height}`, [
          `<clipPath id="visible"><rect x="${scrollX}" y="${scrollY}" width="${scrollWidth}" height="${scrollHeight}"/></clipPath>`,
          '<rect width="100%" height="100%" fill="white"/>',
          `<g fill="#4d4d4d" clip-path="url(#visible)">${holes}</g>`
        ].join(""));
        if (mask !== lastMask) {
          lastMask = mask;
          sheet.style.setProperty("--spell-stat-cutouts", mask);
          sheet.style.setProperty("--spell-stat-mask-size", `${width}px ${height}px`);
          for (const layer of [content, body]) {
            const [left, top] = rect(layer);
            layer.style.setProperty("--spell-stat-mask-position", `${-left}px ${-top}px`);
          }
          const [contentX, contentY] = rect(content);
          Object.assign(glass.style, {
            left: `${scrollX - contentX}px`, top: `${scrollY - contentY}px`,
            width: `${scrollWidth}px`, height: `${scrollHeight}px`
          });
          for (const [index, [left, top, width]] of badgeRects.entries()) {
            Object.assign(lenses[index].style, {
              left: `${left - scrollX}px`, top: `${top - scrollY}px`, width: `${width}px`
            });
          }
          sheet.classList.add("spell-glow-stat-cutouts");
        }
        if (sidebar.getAnimations().some(animation => animation.transitionProperty === "margin-left"
          && animation.playState === "running")) schedule();
      }

      function schedule() {
        frame ??= requestAnimationFrame(update);
      }

      const resize = new ResizeObserver(schedule);
      for (const element of [sheet, content, body, scroller, sidebar, ...badges]) resize.observe(element);
      scroller.addEventListener("scroll", schedule, { passive: true });
      sidebar.addEventListener("transitionrun", schedule);
      const dispose = () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        scroller.removeEventListener("scroll", schedule);
        sidebar.removeEventListener("transitionrun", schedule);
        background.remove();
        glass.remove();
        sheet.classList.remove("spell-glow-stat-cutouts");
        sheet.style.removeProperty("--spell-stat-cutouts");
        sheet.style.removeProperty("--spell-stat-mask-size");
        for (const layer of [content, body]) layer.style.removeProperty("--spell-stat-mask-position");
        sheets.delete(app);
      };
      sheets.set(app, { sheet, body, badges, schedule, dispose });
      schedule();
    }

    Hooks.on("renderApplicationV2", trackSheet);
    Hooks.on("closeApplicationV2", app => sheets.get(app)?.dispose());
    for (const app of foundry.applications.instances?.values() ?? []) trackSheet(app, app.element);
  }

  // Translate the upstream rounded-box distance and 12th-power rim bend to an SVG displacement map.
  function createRefractionMap(context, width, height, radii, bendX, bendY, { edgeDistance, rimDepth, rimPower = 12 } = {}) {
    const { canvas } = context;
    const resolution = Math.min(1, 480 / Math.max(width, height));
    const mapWidth = Math.max(1, Math.round(width * resolution));
    const mapHeight = Math.max(1, Math.round(height * resolution));
    if (canvas.width !== mapWidth) canvas.width = mapWidth;
    if (canvas.height !== mapHeight) canvas.height = mapHeight;

    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const halfSize = Math.min(halfWidth, halfHeight);
    const [topLeft, topRight, bottomRight, bottomLeft] = radii.map(radius => Math.min(radius, halfSize));
    const depth = rimDepth ?? halfSize * 0.7;
    const scale = Math.max(1, 2 * Math.max(bendX, bendY));
    const redScale = 255 * bendX / scale;
    const greenScale = 255 * bendY / scale;
    const image = context.createImageData(mapWidth, mapHeight);
    for (let y = 0; y < mapHeight; y++) {
      const py = (y + 0.5) * height / mapHeight - halfHeight;
      const leftRadius = py < 0 ? topLeft : bottomLeft;
      const rightRadius = py < 0 ? topRight : bottomRight;
      for (let x = 0; x < mapWidth; x++) {
        const px = (x + 0.5) * width / mapWidth - halfWidth;
        const radius = px < 0 ? leftRadius : rightRadius;
        const qx = Math.abs(px) - halfWidth + radius;
        const qy = Math.abs(py) - halfHeight + radius;
        const distance = edgeDistance
          ? edgeDistance(px, py)
          : (qx > 0 && qy > 0 ? Math.sqrt(qx * qx + qy * qy) : Math.max(qx, qy)) - radius;
        const ratio = Math.max(0, 1 - Math.abs(distance) / depth);
        const coverage = Math.min(1, Math.max(0, (1.5 - distance) / 2));
        const strength = ratio ** rimPower * coverage ** 2 * (3 - 2 * coverage);
        const length = Math.max(Math.sqrt(px * px + py * py), 0.0001);
        const index = (y * mapWidth + x) * 4;
        image.data[index] = 127.5 - px / length * strength * redScale;
        image.data[index + 1] = 127.5 - py / length * strength * greenScale;
        image.data[index + 2] = 128;
        image.data[index + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    // Chromium resolves the scalar displacement against the filter's bounding-box width.
    return { href: canvas.toDataURL(), scale: scale / width };
  }

  function enablePanelRefraction() {
    // SVG backdrop displacement is available in Chromium. CSS supplies the frost on other engines.
    if (!/Chrom(?:e|ium)\//.test(navigator.userAgent) || !CSS.supports("backdrop-filter", 'url("#spell-card")')) return;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;

    const svg = svgElement("svg", { width: 0, height: 0, "aria-hidden": "true" });
    svg.style.position = "absolute";
    svg.style.pointerEvents = "none";
    const defs = svgElement("defs", {});
    svg.append(defs);
    document.body.append(svg);

    let nextId = 0;
    const panels = new Map();
    const hotbarFilters = new Map();

    function createMapImage(result, href) {
      return svgElement("feImage", { width: "100%", height: "100%", result, preserveAspectRatio: "none", href });
    }

    function createFilter(map) {
      const id = `spell-glass-card-${++nextId}`;
      const filter = svgElement("filter", { id, x: 0, y: 0, width: "100%", height: "100%", primitiveUnits: "objectBoundingBox", "color-interpolation-filters": "sRGB" });
      const image = createMapImage("map", map.href);
      const displacement = svgElement("feDisplacementMap", { in: "SourceGraphic", in2: "map", xChannelSelector: "R", yChannelSelector: "G", scale: map.scale });
      filter.append(image, displacement);
      defs.append(filter);
      return { filter, image, displacement, value: `url("#${id}") blur(3px) saturate(1.5)` };
    }

    if (SpellGlowStyles.enabled("character")) {
      // The three stats use the same flat-top hexagon and share one static refraction map.
      const width = statGlassWidth;
      const height = statGlassHeight;
      const run = width / 4;
      const rise = height / 2;
      const sideLength = Math.hypot(run, rise);
      const edgeDistance = (x, y) => Math.max(
        Math.abs(y) - rise,
        ((Math.abs(x) - width / 2) * rise + Math.abs(y) * run) / sideLength
      );
      const map = createRefractionMap(context, width, height, [0, 0, 0, 0], width * 0.44, height * 0.44, {
        edgeDistance,
        rimDepth: height,
        rimPower: 5
      });
      const { filter } = createFilter(map);
      filter.append(svgElement("feGaussianBlur", { stdDeviation: `${0.65 / width} ${0.65 / height}` }));
      document.documentElement.style.setProperty("--spell-lozenge-refraction", `url("#${filter.id}")`);
    }

    function releaseHotbarFilter(card) {
      const shared = card.sharedFilter;
      if (!shared) return;
      shared.users -= 1;
      if (shared.users > 0) return;
      shared.filter.remove();
      hotbarFilters.delete(card.geometry);
    }

    async function transitionMap(panel, card, map, geometry) {
      card.transitioning = true;
      const preload = new Image();
      preload.src = map.href;
      try {
        await preload.decode();
      } catch {
        card.transitioning = false;
        return;
      }
      if (panels.get(panel) !== card || !panel.isConnected || panel.ownerDocument !== document) {
        card.transitioning = false;
        return;
      }

      const next = createMapImage("next-map", map.href);
      const blend = svgElement("feComposite", {
        in: "map", in2: "next-map", operator: "arithmetic", k2: 1, k3: 0, result: "blended-map"
      });
      card.displacement.before(next, blend);
      const startScale = Number(card.displacement.getAttribute("scale"));
      let started;
      const duration = 320;

      function animate(now) {
        if (started === undefined) started = now;
        const progress = Math.min(1, (now - started) / duration);
        if (progress === 1) {
          card.image.remove();
          blend.remove();
          next.setAttribute("result", "map");
          card.displacement.setAttribute("in2", "map");
          card.displacement.setAttribute("scale", map.scale);
          card.image = next;
          card.geometry = geometry;
          card.transitioning = false;
          return;
        }

        // Interpolate the offsets in one displacement pass, including each map's own strength.
        const amount = progress * progress * (3 - 2 * progress);
        const oldWeight = (1 - amount) * startScale;
        const newWeight = amount * map.scale;
        const scale = oldWeight + newWeight;
        blend.setAttribute("k2", oldWeight / scale);
        blend.setAttribute("k3", newWeight / scale);
        card.displacement.setAttribute("scale", scale);
        card.displacement.setAttribute("in2", "blended-map");
        card.frame = window.requestAnimationFrame(animate);
      }

      card.frame = window.requestAnimationFrame(animate);
    }

    function refresh(panel, card) {
      if (!panel.isConnected || panel.ownerDocument !== document || !SpellGlowStyles.isStyled(panel)) return;
      if (card.transitioning) {
        scheduleRefresh(panel, card);
        return;
      }
      const { offsetWidth: width, offsetHeight: height } = panel;
      if (!width || !height) return;

      const style = getComputedStyle(panel);
      const radii = [style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius].map(radius => Number.parseFloat(radius) || 0);
      const bendX = Math.min(window.innerWidth * 0.065, width * 0.35, 44);
      const bendY = Math.min(window.innerHeight * 0.065, height * 0.35, 44);
      const geometry = `${width}/${height}/${radii.join(",")}/${bendX}/${bendY}`;
      if (geometry === card.geometry) return;

      if (panel.matches(hotbarCardSelector)) {
        // The slots share the same displacement map. Chromium composites each live backdrop.
        releaseHotbarFilter(card);
        let shared = hotbarFilters.get(geometry);
        if (!shared) {
          shared = { ...createFilter(createRefractionMap(context, width, height, radii, bendX, bendY)), users: 0 };
          hotbarFilters.set(geometry, shared);
        }
        shared.users++;
        card.sharedFilter = shared;
        card.geometry = geometry;
        panel.style.setProperty(filterProperty, shared.value);
        return;
      }

      const map = createRefractionMap(context, width, height, radii, bendX, bendY);

      if (card.filter) {
        void transitionMap(panel, card, map, geometry);
        return;
      }

      // The normalized map stretches with the window until its rim is recalibrated.
      Object.assign(card, createFilter(map));
      panel.style.setProperty(filterProperty, card.value);
      card.geometry = geometry;
    }

    function scheduleRefresh(panel, card) {
      window.clearTimeout(card.timer);
      card.timer = window.setTimeout(() => refresh(panel, card), card.filter ? 120 : 0);
    }

    const resizeObserver = new ResizeObserver(entries => {
      for (const { target } of entries) {
        const card = panels.get(target);
        if (card) scheduleRefresh(target, card);
      }
    });

    function observe(panel) {
      if (panels.has(panel) || !SpellGlowStyles.isStyled(panel)) return;
      panels.set(panel, {});
      resizeObserver.observe(panel, { box: "border-box" });
    }

    // In v13 a window can enter the DOM before the render hook classifies its style.
    function observeRenderedApplication(_app, html) {
      const panel = html instanceof HTMLElement ? html : html?.[0];
      if (panel instanceof HTMLElement && panel.isConnected && panel.ownerDocument === document
        && panel.matches(panelSelector)) observe(panel);
    }

    Hooks.on("renderApplication", observeRenderedApplication);
    Hooks.on("renderApplicationV2", observeRenderedApplication);

    for (const panel of document.querySelectorAll(panelSelector)) observe(panel);
    new MutationObserver(records => {
      for (const { addedNodes, target } of records) {
        for (const node of addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          visitSpellGlowElements(node, panelSelector, observe);
          if (node.matches(".window-content") && target instanceof HTMLElement && target.matches(panelSelector)) observe(target);
        }
      }
      for (const [panel, card] of panels) {
        if (panel.isConnected && panel.ownerDocument === document) continue;
        window.clearTimeout(card.timer);
        window.cancelAnimationFrame(card.frame);
        resizeObserver.unobserve(panel);
        card.filter?.remove();
        releaseHotbarFilter(card);
        panel.style.removeProperty(filterProperty);
        panels.delete(panel);
      }
    }).observe(document.body, { childList: true, subtree: true });

    window.addEventListener("resize", () => {
      for (const [panel, card] of panels) scheduleRefresh(panel, card);
    });
  }

  Hooks.once("ready", () => {
    if (!document.documentElement.classList.contains("spell-glow-any-enabled")) return;
    const fillColor = getComputedStyle(document.documentElement).getPropertyValue("--spell-volume-fill").trim() || "#929dc2";
    void enableCheckboxes(fillColor).catch(() => {});
    enableModeSwitch();
    enableRangeSliders(fillColor);
    enableHotbar();
    if (SpellGlowStyles.enabled("character")) enableCharacterStatCutouts();
    enablePanelRefraction();
  });
})();
