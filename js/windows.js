/* Basic, bounded window manager shared by system dialogs and Webamp. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const clamp = (n, max) => Math.round(Math.max(0, Math.min(n, max)));

  function icon(name, small = false) {
    const img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.src = "assets/WebSite/icons/" + name + (small ? "-16" : "") + ".png";
    return img;
  }

  window.createDesktop = function () {
    const container = byId("desktop-container");
    const desktop = byId("desktop");
    const area = byId("work-area");
    const tray = byId("tasks");
    const windows = new Map();
    const stack = [];
    let dragged = null;
    let previous = [];
    let active = null;
    let zoom = 1;

    function adjustScale() {
      const w = container.clientWidth;
      // Preserve a useful size for the fixed 275px player and for short screens.
      zoom = w >= 1200 ? Math.min(2, Math.floor(w / 250) / 4) :
        w >= 640 && w < 850 ? w / 850 : Math.min(1, w / 340);
      desktop.style.setProperty("--scale", zoom);
      desktop.classList.toggle("compact", w / zoom < 740);
    }
    adjustScale();

    function move(win, x, y) {
      const box = win.node;
      box.style.left = clamp(x, area.clientWidth - box.offsetWidth) + "px";
      box.style.top = clamp(y, area.clientHeight - box.offsetHeight) + "px";
    }

    function position(win) {
      const node = win.node;
      if (node.hidden || win.maximized) return;
      const w = area.clientWidth, h = area.clientHeight;
      const dx = w - node.offsetWidth, dy = h - node.offsetHeight;
      if (win.moved) move(win, node.offsetLeft, node.offsetTop);
      else if (node.id === "winamp") {
        move(win, dx - Math.max(12, w * .032), h * .052);
      } else if (node.id === "calendar") {
        move(win, dx - 5, dy - 4);
      } else {
        move(win, dx / 2, dy / 2);
      }
    }

    function activate(win, focus = false) {
      if (active !== win && active) {
        active.node.classList.remove("active");
        active.task.setAttribute("aria-pressed", "false");
      }
      active = win;
      if (!win) return;
      const index = stack.indexOf(win);
      if (index >= 0) stack.splice(index, 1);
      stack.push(win);
      stack.forEach((item, i) => { item.node.style.zIndex = i + 2; });
      win.node.classList.add("active");
      win.task.setAttribute("aria-pressed", "true");
      if (focus) win.node.focus({preventScroll: true});
    }

    function open(id, focus = true) {
      const win = windows.get(id);
      if (!win) return;
      if (!win.task.isConnected) tray.append(win.task);
      const wasClosed = win.closed;
      win.closed = false;
      win.node.hidden = false;
      if (wasClosed) win.node.dispatchEvent(new Event("windowopen"));
      win.node.dispatchEvent(new Event("windowshow"));
      position(win);
      activate(win, focus);
    }

    function hide(win, close = false) {
      if (!win) return;
      win.node.hidden = true;
      if (close) {
        win.closed = true;
        win.task.remove();
        win.node.dispatchEvent(new Event("windowclose"));
      }
      if (active === win) {
        const next = stack.slice().reverse().find(item => !item.node.hidden);
        activate(next, true);
        if (!next) (win.closed ? byId("start") : win.task).focus({preventScroll: true});
      }
    }

    function maximize(win) {
      if (!win.maxButton) return;
      win.maximized = !win.maximized;
      win.node.classList.toggle("maximized", win.maximized);
      win.maxButton.classList.toggle("restore", win.maximized);
      win.maxButton.title = win.maximized ? "Restore" : "Maximize";
      win.maxButton.setAttribute("aria-label", win.maxButton.title);
      position(win);
    }

    function beginDrag(e, win) {
      if (!e.isPrimary || e.button !== 0 || win.maximized || dragged) return;
      const { node } = win;
      dragged = { win, pointer: e.pointerId, x: e.clientX, y: e.clientY,
        left: node.offsetLeft, top: node.offsetTop };
      // Capture on the actual title-bar element to keep double click working.
      e.target.setPointerCapture(e.pointerId);
      e.preventDefault();
    }

    area.addEventListener("pointermove", e => {
      if (!dragged || dragged.pointer !== e.pointerId) return;
      const { win, x, y, left, top } = dragged;
      win.moved = true;
      move(win, left + (e.clientX - x) / zoom, top + (e.clientY - y) / zoom);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      area.addEventListener(type, e => {
        if (dragged?.pointer === e.pointerId) dragged = null;
      });
    }
    window.addEventListener("blur", () => { dragged = null; });

    function buildTitleBar(win) {
      const { node } = win;
      const bar = document.createElement("header");
      bar.className = "caption";
      const title = document.createElement("span");
      title.textContent = node.dataset.title;
      bar.append(icon(node.dataset.icon, true), title);
      function control(action, label) {
        const button = document.createElement("button");
        button.className = "caption-control raised " + action;
        button.dataset.action = action;
        button.title = label;
        button.setAttribute("aria-label", label);
        bar.append(button);
        return button;
      }
      control("minimize", "Minimize");
      if (node.hasAttribute("data-maximize")) win.maxButton = control("maximize", "Maximize");
      control("close", "Close");
      bar.addEventListener("pointerdown", e => {
        if (!e.target.closest("button")) beginDrag(e, win);
      });
      bar.addEventListener("dblclick", e => {
        if (!e.target.closest("button")) maximize(win);
      });
      node.prepend(bar);
    }

    const observer = new ResizeObserver(entries => {
      for (const {target} of entries) position(windows.get(target.id));
    });
    for (const node of area.querySelectorAll("section[data-title]")) {
      const task = document.createElement("button");
      const win = { node, task, closed: true, maximized: false, moved: false };
      windows.set(node.id, win);
      node.hidden = true;
      node.tabIndex = -1;
      node.setAttribute("role", "dialog");
      node.setAttribute("aria-label", node.dataset.title);
      node.classList.add("os-window");
      if (!node.hasAttribute("data-player")) {
        node.classList.add("classic");
        buildTitleBar(win);
      } else {
        node.addEventListener("pointerdown", e => {
          if (e.target.matches(".draggable")) beginDrag(e, win);
        }, true);
        // Keep the three original player panels docked to the same window.
        for (const event of ["mousedown", "touchstart"]) {
          node.addEventListener(event, e => {
            if (e.target.matches(".draggable")) e.stopPropagation();
          }, {capture: true, passive: true});
        }
      }
      const label = document.createElement("span");
      label.textContent = node.id === "explorer" ? "Internet Explorer" : node.dataset.title;
      task.append(icon(node.dataset.icon, true), label);
      task.className = "task raised";
      task.title = node.dataset.title;
      task.setAttribute("aria-controls", node.id);
      task.setAttribute("aria-pressed", "false");
      task.addEventListener("click", () => {
        if (win === active) hide(win);
        else open(node.id);
      });
      node.addEventListener("pointerdown", () => activate(win), true);
      node.addEventListener("focusin", () => activate(win));
      node.addEventListener("click", e => {
        const control = e.target.closest("[data-action]");
        if (!control) return;
        const action = control.dataset.action;
        if (action === "close") hide(win, true);
        if (action === "minimize") hide(win);
        if (action === "maximize") maximize(win);
      });
      observer.observe(node);
    }

    desktop.addEventListener("click", e => {
      const item = e.target.closest("[data-open]");
      if (item) open(item.dataset.open);
    });
    byId("show-desktop").addEventListener("click", () => {
      const visible = stack.filter(win => !win.node.hidden);
      if (visible.length) {
        previous = visible;
        for (const win of visible) hide(win);
      } else {
        for (const win of previous) if (!win.closed) open(win.node.id);
        previous = [];
      }
    });

    new ResizeObserver(() => {
      adjustScale();
      for (const win of windows.values()) position(win);
    }).observe(container);

    return {
      icon, open,
      close: id => hide(windows.get(id), true),
      minimize: id => hide(windows.get(id)),
      closeActive: () => hide(active, true),
      get active() { return active?.node.id; },
      get compact() { return desktop.classList.contains("compact"); }
    };
  };
})();
