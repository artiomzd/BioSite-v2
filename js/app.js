(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const button = (label, action) => {
    const b = el("button", "", label);
    b.type = "button";
    b.addEventListener("click", action);
    return b;
  };
  const external = (label, url) => {
    const a = el("a", "", label);
    if (/^https?:\/\//i.test(url)) a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  };

  async function loadSettings() {
    if (location.protocol === "file:") return window.siteSnapshot;
    async function read(path, fallback) {
      try {
        const response = await fetch(path, {cache: "no-cache"});
        if (!response.ok) throw new Error(response.statusText);
        return await response.json();
      } catch (error) {
        console.warn("Using offline copy for " + path, error);
        return fallback;
      }
    }
    const [config, playlist] = await Promise.all([
      read("config/site-config.json", window.siteSnapshot.config),
      read("assets/playlists/zvezdochkincore.json", window.siteSnapshot.playlist)
    ]);
    return {config, playlist};
  }


  function wallpaperManager(config, shell) {
    const folder = config.wallpapers_folder.replace(/\/?$/, "/");
    const names = config.wallpapers;
    const list = $("paper-list");
    const layers = [...$("wallpaper").children];
    let index = -1;
    let current = null;
    let pending = 0;
    let rotation;
    let rotating = true;

    for (const [i, name] of names.entries()) {
      list.add(new Option(name.replace(/\.[^.]+$/, "").replace(/^./, c => c.toUpperCase()), String(i)));
    }
    function preview() {
      if (list.value !== "") $("preview").src = folder + names[Number(list.value)];
    }
    function updateDialog() {
      list.value = String(index);
      $("rotate").checked = rotating;
      preview();
    }

    async function change(nextIndex, attempts = 0) {
      const request = ++pending;
      const next = layers.find(layer => layer !== current);
      if (current) current.className = "current";
      next.className = "";
      if (nextIndex === index || !names.length || attempts >= names.length) return;
      next.src = folder + names[nextIndex];
      try {
        await next.decode();
      } catch {
        if (request === pending) {
          list.options[nextIndex].disabled = true;
          return change((nextIndex + 1) % names.length, attempts + 1);
        }
        return;
      }
      if (request !== pending) return;
      const last = current;
      current = next;
      index = nextIndex;
      if ($("display").hidden || !last) {
        list.value = String(index);
        if (!$("display").hidden) preview();
      }
      // Keep the old image opaque under the incoming image for the whole fade.
      $("wallpaper").append(next);
      if (last && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        next.getBoundingClientRect();
        next.className = "incoming";
        setTimeout(() => {
          if (current !== next || request !== pending) return;
          next.className = "current";
          last.className = "";
        }, 1050);
      } else {
        next.className = "current";
        if (last) last.className = "";
      }
    }
    function randomNext() {
      if (index < 0) return change(Math.floor(Math.random() * names.length));
      if (names.length > 1) return change((index + 1 + Math.floor(Math.random() * (names.length - 1))) % names.length);
    }
    function resetTimer() {
      clearInterval(rotation);
      if (rotating) rotation = setInterval(randomNext, 5 * 60 * 1000);
    }
    function apply() {
      rotating = $("rotate").checked;
      if (list.value !== "") change(Number(list.value));
      resetTimer();
    }
    $("display").addEventListener("windowopen", updateDialog);
    $("next-paper").disabled = names.length < 2;
    $("next-paper").addEventListener("click", () => { randomNext(); resetTimer(); });
    list.addEventListener("change", preview);
    list.addEventListener("dblclick", apply);
    $("apply-paper").addEventListener("click", apply);
    $("save-paper").addEventListener("click", () => { apply(); shell.close("display"); });
    randomNext();
    resetTimer();
  }

  function setupSound(config) {
    const audio = new Audio("assets/OSSounds/" + encodeURIComponent(config.startup_sound));
    const volume = $("system-volume"), mute = $("mute");
    let player;
    function setVolume() {
      const percent = mute.checked ? 0 : Number(volume.value);
      audio.volume = percent / 100;
      player?.setVolume(percent);
      $("volume-icon").classList.toggle("muted", percent === 0);
      volume.setAttribute("aria-valuetext", percent + "%");
    }
    function playStartup() {
      if (!audio.paused) audio.currentTime = 0;
      return audio.play().catch(() => {});
    }
    volume.addEventListener("input", () => { mute.checked = false; setVolume(); });
    mute.addEventListener("change", setVolume);
    setVolume();
    return {
      attach(instance) { player = instance; setVolume(); },
      playStartup,
      stop() { audio.pause(); audio.currentTime = 0; }
    };
  }

  function setupEntryScreen(config, sound) {
    const screen = $("entry-screen");
    const container = $("desktop-container");
    if (!screen) return;
    container.inert = true;
    let entered = false;
    const user = $("logon-user");
    const password = $("logon-password");
    function enter() {
      if (entered) return;
      entered = true;
      password.value = "";
      sound.playStartup();
      container.inert = false;
      if (screen.contains(document.activeElement)) document.activeElement.blur();
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        screen.hidden = true;
      } else {
        screen.classList.add("leaving");
        setTimeout(() => { screen.hidden = true; }, 360);
      }
    }
    $("logon-dialog").addEventListener("submit", e => {
      e.preventDefault();
      enter();
    });
    for (const id of ["logon-cancel", "logon-close"]) $(id).addEventListener("click", enter);
    $("logon-help").addEventListener("click", () => {
      $("logon-message").textContent = "Press Enter, OK, or Cancel to continue to Windows.";
      user.focus({preventScroll: true});
    });
    document.addEventListener("keydown", e => {
      if (entered || e.isComposing || e.key !== "Enter" || screen.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      enter();
    });
    screen.addEventListener("keydown", e => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        enter();
      } else if (e.key === "Tab") {
        const focusable = [...screen.querySelectorAll("button, input")].filter(n => !n.disabled);
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus();
        }
      }
    });
    user.focus({preventScroll: true});
  }

  function setupDesktopDragging() {
    const icons = $("shortcuts");
    const area = $("work-area");
    const desktop = $("desktop");
    const storageKey = "zvezdochkin.desktop-icons.v1";
    const buttons = [...icons.querySelectorAll("[data-shortcut]")];
    let preferred = {};
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        for (const b of buttons) {
          const id = b.dataset.shortcut, pos = saved[id];
          if (pos && Number.isInteger(pos.col) && Number.isInteger(pos.row) && pos.col >= 0 && pos.row >= 0) {
            preferred[id] = {col: pos.col, row: pos.row};
          }
        }
      }
    } catch { /* Storage may be unavailable; dragging still works for this visit. */ }

    let grid;
    let positions = new Map();
    let drag = null;
    let suppressClick = false;
    let suppressDouble = false;

    const key = p => p.col + "," + p.row;
    const limit = (n, max) => Math.max(0, Math.min(max, n));

    function metrics() {
      const width = area.clientWidth, height = area.clientHeight;
      const compact = desktop.clientWidth < 740;
      const tiny = desktop.clientWidth < 520;
      let left = compact ? 3 : 7;
      let top = compact ? 8 : 16;
      const iconWidth = Math.max(1, ...buttons.map(b => b.offsetWidth));
      const iconHeight = Math.max(1, ...buttons.map(b => b.offsetHeight));
      let cellWidth = compact ? 87 : 97;
      let cellHeight = compact ? (tiny ? 72 : 76) : 89;

      function counts() {
        return {
          cols: Math.max(1, Math.floor((width - left - iconWidth) / cellWidth) + 1),
          rows: Math.max(1, Math.floor((height - top - iconHeight) / cellHeight) + 1)
        };
      }
      let c = counts();
      if (c.cols * c.rows < buttons.length) {
        left = 2; top = 2;
        // On very short screens reduce spacing, while keeping every icon visible.
        iconFit: for (let h = cellHeight; h >= 40; h--) {
          cellHeight = h;
          c = counts();
          if (c.cols * c.rows >= buttons.length) break iconFit;
        }
        if (c.cols * c.rows < buttons.length) {
          for (let w = cellWidth; w >= 48 && c.cols * c.rows < buttons.length; w--) {
            cellWidth = w;
            c = counts();
          }
        }
      }
      return {width, height, left, top, cellWidth, cellHeight, cols: c.cols, rows: c.rows};
    }

    function nearestFree(target, occupied) {
      let best = null, distance = Infinity;
      for (let col = 0; col < grid.cols; col++) {
        for (let row = 0; row < grid.rows; row++) {
          if (occupied.has(col + "," + row)) continue;
          const d = ((col - target.col) * grid.cellWidth) ** 2 +
                    ((row - target.row) * grid.cellHeight) ** 2;
          if (d < distance) {
            distance = d;
            best = {col, row};
          }
        }
      }
      return best || {col: 0, row: 0};
    }

    function coords(p) {
      return {
        x: grid.left + p.col * grid.cellWidth,
        y: grid.top + p.row * grid.cellHeight
      };
    }

    function place(b, x, y) {
      b.style.left = Math.round(limit(x, Math.max(0, grid.width - b.offsetWidth))) + "px";
      b.style.top = Math.round(limit(y, Math.max(0, grid.height - b.offsetHeight))) + "px";
    }

    function render() {
      for (const b of buttons) {
        const p = coords(positions.get(b.dataset.shortcut));
        place(b, p.x, p.y);
      }
    }

    function save() {
      preferred = {};
      for (const [id, p] of positions) preferred[id] = {col: p.col, row: p.row};
      try { localStorage.setItem(storageKey, JSON.stringify(preferred)); } catch { }
    }

    function layout() {
      if (drag) cancelDrag();
      grid = metrics();
      positions = new Map();
      const occupied = new Set();
      const displaced = [];

      // Keep visible saved cells first, then resolve icons pushed out by a resize.
      buttons.forEach((b, i) => {
        const id = b.dataset.shortcut;
        const desired = preferred[id] || {col: Math.floor(i / grid.rows), row: i % grid.rows};
        const p = {col: limit(desired.col, grid.cols - 1), row: limit(desired.row, grid.rows - 1)};
        displaced.push({id, p, exact: p.col === desired.col && p.row === desired.row});
      });
      const ordered = [...displaced.filter(d => d.exact), ...displaced.filter(d => !d.exact)];
      for (const d of ordered) {
        const p = occupied.has(key(d.p)) ? nearestFree(d.p, occupied) : d.p;
        positions.set(d.id, p);
        occupied.add(key(p));
      }
      render();
    }

    function scale() {
      const r = area.getBoundingClientRect();
      return r.width / area.offsetWidth || 1;
    }

    function cancelDrag() {
      if (!drag) return;
      const d = drag;
      drag = null;
      d.button.classList.remove("dragging");
      try {
        if (d.button.hasPointerCapture(d.pointer)) d.button.releasePointerCapture(d.pointer);
      } catch { }
      if (d.moved) {
        suppressClick = true;
        suppressDouble = true;
      }
      if (grid && positions.size) render();
    }

    function moveDrag(e) {
      if (!drag || e.pointerId !== drag.pointer) return;
      const dx = (e.clientX - drag.startX) / drag.scale;
      const dy = (e.clientY - drag.startY) / drag.scale;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.button.classList.add("dragging");
      }
      drag.x = limit(drag.originX + dx, Math.max(0, grid.width - drag.button.offsetWidth));
      drag.y = limit(drag.originY + dy, Math.max(0, grid.height - drag.button.offsetHeight));
      place(drag.button, drag.x, drag.y);
    }

    for (const b of buttons) {
      const id = b.dataset.shortcut;
      b.draggable = false;
      b.addEventListener("dragstart", e => e.preventDefault());
      b.addEventListener("pointerdown", e => {
        if (!e.isPrimary || e.button !== 0 || drag) return;
        suppressClick = false;
        suppressDouble = false;
        const origin = coords(positions.get(id));
        drag = {
          button: b, id, pointer: e.pointerId,
          startX: e.clientX, startY: e.clientY,
          originX: origin.x, originY: origin.y,
          x: origin.x, y: origin.y,
          scale: scale(), moved: false
        };
        b.focus({preventScroll: true});
        try { b.setPointerCapture(e.pointerId); } catch { }
      });
      b.addEventListener("pointermove", moveDrag);
      b.addEventListener("pointerup", e => {
        if (!drag || e.pointerId !== drag.pointer) return;
        moveDrag(e);
        const d = drag;
        drag = null;
        b.classList.remove("dragging");
        if (b.hasPointerCapture(e.pointerId)) b.releasePointerCapture(e.pointerId);
        if (!d.moved) return;
        suppressClick = true;
        suppressDouble = true;
        const target = {
          col: limit(Math.round((d.x - grid.left) / grid.cellWidth), grid.cols - 1),
          row: limit(Math.round((d.y - grid.top) / grid.cellHeight), grid.rows - 1)
        };
        const previous = positions.get(id);
        for (const [other, p] of positions) {
          if (other !== id && key(p) === key(target)) {
            positions.set(other, {...previous});
            break;
          }
        }
        positions.set(id, target);
        render();
        save();
      });
      b.addEventListener("pointercancel", e => {
        if (drag?.pointer === e.pointerId) cancelDrag();
      });
      b.addEventListener("lostpointercapture", e => {
        if (drag?.pointer === e.pointerId) cancelDrag();
      });
    }

    icons.addEventListener("click", e => {
      if (suppressClick && e.detail !== 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        suppressClick = false;
      }
    }, true);
    icons.addEventListener("dblclick", e => {
      if (suppressDouble) {
        e.preventDefault();
        e.stopImmediatePropagation();
        suppressDouble = false;
      }
    }, true);
    area.addEventListener("pointerdown", e => {
      if (e.target === area || e.target === icons) {
        if (icons.contains(document.activeElement)) document.activeElement.blur();
      }
    });
    window.addEventListener("blur", () => { if (drag) cancelDrag(); });

    layout();
    let size = "";
    const relayout = () => {
      const next = [area.clientWidth, area.clientHeight, desktop.clientWidth,
        ...buttons.map(b => b.offsetWidth + "x" + b.offsetHeight)].join(":");
      if (next === size) return;
      size = next;
      layout();
    };
    size = [area.clientWidth, area.clientHeight, desktop.clientWidth,
      ...buttons.map(b => b.offsetWidth + "x" + b.offsetHeight)].join(":");
    window.addEventListener("resize", relayout);
    const observer = new ResizeObserver(relayout);
    observer.observe(area);
    observer.observe(desktop);
    for (const b of buttons) observer.observe(b);
    document.fonts?.ready.then(relayout);
  }

  function shortcuts(shell, config) {
    const icons = $("shortcuts");
    const start = $("start-items");
    const items = [
      ["system", "computer", "My Computer"],
      ["explorer", "explorer", "Internet Explorer", true],
      ["winamp", "winamp", "Winamp", true],
      ["music", "folder", "My Music"],
      ["telegram", "telegram", "Telegram", true],
      ["display", "display", "Wallpapers"],
      ["bin", "recycle", "Recycle Bin"]
    ];
    let musicUrl = config.soundcloud_profile_url || config.profile.soundcloud;
    try {
      const playlist = new URL(config.soundcloud_playlist_url);
      const user = playlist.pathname.split("/").filter(Boolean)[0];
      if (playlist.protocol === "https:" && /(^|\.)soundcloud\.com$/i.test(playlist.hostname) && user) {
        musicUrl = "https://soundcloud.com/" + user;
      }
    } catch { }
    function launch(id) {
      if (id === "telegram") {
        external("Telegram", config.profile.telegram).click();
      } else if (id === "music") {
        if (/^https?:\/\//i.test(musicUrl || "")) {
          const opened = window.open(musicUrl, "_blank", "noopener,noreferrer");
          if (opened) opened.opener = null;
        }
      } else shell.open(id);
    }
    for (const [id, file, label, link] of items) {
      const b = el("button");
      b.type = "button";
      b.title = label;
      b.dataset.shortcut = id;
      const artwork = el("span", link ? "icon shortcut" : "icon");
      artwork.append(shell.icon(file));
      b.append(artwork, el("span", "label", label));
      let touch = false;
      b.addEventListener("pointerdown", e => { touch = e.pointerType !== "mouse"; });
      b.addEventListener("click", e => {
        if (e.detail === 0 || touch) launch(id);
      });
      b.addEventListener("dblclick", () => { if (!touch) launch(id); });
      icons.append(b);
    }
    function menuItem(id, file, label) {
      const b = id === "telegram" ? external("", config.profile.telegram) : button("", () => launch(id));
      b.append(shell.icon(file), label);
      start.append(b);
    }
    for (const item of items.slice(0, -1)) menuItem(...item);
    start.append(el("hr"));
    menuItem("shutdown", "shutdown", "Shut Down…");
    setupDesktopDragging();
  }

  function bindMenus(shell) {
    const start = $("start"), volume = $("volume-icon");
    const deskMenu = $("desktop-menu");
    const menus = [[start, $("start-menu")], [volume, $("volume-pop")]];
    let last = null;
    function close() {
      const existed = Boolean(last);
      for (const [toggle, popup] of menus) {
        toggle.setAttribute("aria-expanded", "false");
        popup.hidden = true;
      }
      last = null;
      return existed;
    }
    function show(item) {
      const [toggle, popup] = item;
      const hidden = popup.hidden;
      close();
      if (!hidden) return;
      last = toggle;
      popup.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      popup.querySelector("button,input")?.focus({preventScroll: true});
    }
    for (const pair of menus) {
      pair[0].addEventListener("click", () => show(pair));
    }
    $("start-menu").addEventListener("click", e => { if (e.target.closest("button,a")) close(); });
    $("work-area").addEventListener("contextmenu", e => {
      if (!e.target.matches("#work-area, #shortcuts")) return;
      e.preventDefault();
      close();
      const bounds = $("work-area").getBoundingClientRect();
      const scale = $("work-area").offsetWidth / bounds.width;
      deskMenu.hidden = false;
      deskMenu.style.left = Math.floor(Math.min((e.clientX - bounds.left) * scale,
        $("work-area").clientWidth - deskMenu.offsetWidth)) + "px";
      deskMenu.style.top = Math.floor(Math.min((e.clientY - bounds.top) * scale,
        $("work-area").clientHeight - deskMenu.offsetHeight)) + "px";
      deskMenu.querySelector("button:enabled").focus({preventScroll: true});
    });
    deskMenu.addEventListener("click", e => {
      if (e.target.closest("button")) deskMenu.hidden = true;
    });
    window.addEventListener("resize", () => { deskMenu.hidden = true; });
    const outside = e => {
      if (!e.target.closest("#desktop-menu")) deskMenu.hidden = true;
      if (!e.target.closest("#start,#start-menu,#volume-icon,#volume-pop")) close();
      if (!e.target.closest("#favorites-menu,[data-nav=favorites]")) $("favorites-menu").hidden = true;
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", e => {
      if (!$("power-screen").hidden || ($("entry-screen") && !$("entry-screen").hidden)) return;
      if (e.key === "Escape") {
        if (!deskMenu.hidden) {
          deskMenu.hidden = true;
        } else if ($("webamp-context-menu")) {
          // Webamp dismisses its native popups on an outside click.
          document.body.click();
        } else if (last) {
          const toggle = last;
          close();
          toggle.focus();
        } else if (!$("favorites-menu").hidden) {
          $("favorites-menu").hidden = true;
          $("explorer").focus();
        } else shell.closeActive();
      }
      if (e.altKey && e.code === "KeyD" && shell.active === "explorer") {
        e.preventDefault();
        $("address").select();
      }
      if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
      const list = e.target.closest(".menu, #shortcuts");
      if (!list) return;
      e.preventDefault();
      const links = [...list.querySelectorAll("button:enabled,a")];
      const index = links.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1);
      links[(index + links.length) % links.length].focus();
    });
  }

  function setupBrowser(shell, config) {
    const root = $("profile-root");
    const page = window.mountProfile(root, config);
    const address = $("address");
    const base = "zvezda.chan/@" + config.profile.username;
    const fav = $("favorites-menu");
    const search = root.querySelector(".zv-query");
    const filters = [...root.querySelectorAll(".zv-filter")];
    const command = name => $("explorer").querySelector('[data-nav="' + name + '"]');
    const history = [{tab: 0, q: ""}];
    let index = 0;
    let restoring = false;

    function updateBar() {
      const current = history[index];
      const route = ["", "/friends", "/favorites"][current.tab];
      address.value = base + route + (current.q ? "?q=" + encodeURIComponent(current.q) : "");
      command("back").disabled = index === 0;
      command("forward").disabled = index === history.length - 1;
    }
    function record() {
      if (restoring) return;
      const tab = filters.findIndex(b => b.getAttribute("aria-pressed") === "true");
      const q = search.value;
      const old = history[index];
      if (tab === old.tab && old.q === q) return;
      history.splice(index + 1);
      if (old.tab === tab && old.q && q) history[index].q = q;
      else {
        index++;
        history.push({tab, q});
      }
      updateBar();
    }
    function visit(i) {
      if (i < 0 || !history[i]) return;
      restoring = true;
      index = i;
      const {tab, q} = history[i];
      if (tab) filters[tab].click();
      else page.home();
      if (q) {
        search.value = q;
        search.dispatchEvent(new Event("input"));
      }
      restoring = false;
      updateBar();
    }
    function goHome() { page.home(); record(); }
    filters.forEach(b => b.addEventListener("click", record));
    root.querySelector(".zv-home").addEventListener("click", record);
    root.querySelector(".zv-reset").addEventListener("click", record);
    search.addEventListener("input", record);
    address.addEventListener("click", () => address.select());
    address.addEventListener("keydown", e => { if (e.key === "Enter") goHome(); });
    const main = button("", goHome);
    main.append(shell.icon("explorer", true), base);
    fav.append(main);
    for (const [label, url, img] of [
      ["SoundCloud", config.profile.soundcloud, "winamp"],
      ["Telegram", config.profile.telegram, "telegram"],
      ["Telegram Channel", config.profile.channel, "mail"]
    ]) {
      const a = external("", url);
      a.append(shell.icon(img, true), label);
      fav.append(a);
    }
    fav.addEventListener("click", () => { fav.hidden = true; });
    $("explorer").querySelectorAll("[data-nav]").forEach(b => {
      b.setAttribute("aria-label", b.title || "Go");
      b.addEventListener("click", () => {
        switch (b.dataset.nav) {
          case "home": goHome(); break;
          case "refresh": visit(index); break;
          case "back": visit(index - 1); break;
          case "forward": visit(index + 1); break;
          case "search": search.focus(); search.select(); break;
          case "favorites":
            fav.hidden = !fav.hidden;
            if (!fav.hidden) main.focus();
            break;
        }
      });
    });
    root.addEventListener("pointerover", e => { $("ie-status").textContent = e.target.closest("a")?.href || "Done"; });
    root.addEventListener("pointerleave", () => { $("ie-status").textContent = "Done"; });
    $("explorer").addEventListener("windowopen", () => {
      history.length = 1;
      visit(0);
    });
    updateBar();
  }

  function clock() {
    const time = $("clock"), dates = $("dates");
    let month;
    function calendar() {
      const now = new Date();
      const year = month.getFullYear(), m = month.getMonth();
      $("month").textContent = month.toLocaleDateString("en-US", {month:"long", year:"numeric"});
      dates.replaceChildren(...["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(n => el("b", "", n)));
      for (let d = 1 - month.getDay(); d <= new Date(year, m + 1, 0).getDate(); d++) {
        const today = now.getFullYear() === year && now.getMonth() === m && now.getDate() === d;
        dates.append(el("span", today ? "today" : "", d > 0 ? String(d) : ""));
      }
    }
    function today() {
      const now = new Date();
      month = new Date(now.getFullYear(), now.getMonth(), 1);
      calendar();
    }
    function tick() {
      const now = new Date();
      const hhmm = now.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
      if (time.textContent !== hhmm) {
        time.textContent = hhmm;
        time.title = now.toLocaleDateString("en-US", {dateStyle:"full"});
          if (month) calendar();
      }
      if (!$("calendar").hidden) $("full-time").textContent = now.toLocaleTimeString("en-US");
    }
    $("prev-month").onclick = () => { month.setMonth(month.getMonth() - 1); calendar(); };
    $("next-month").onclick = () => { month.setMonth(month.getMonth() + 1); calendar(); };
    $("today").onclick = today;
    $("calendar").addEventListener("windowopen", () => { today(); tick(); });
    tick();
    setInterval(tick, 1000);
  }

  function properties() {
    const tabs = [...$("system").querySelectorAll("[role=tab]")];
    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        for (const t of tabs) {
          const selected = t === tab;
          t.setAttribute("aria-selected", String(selected));
          $(t.getAttribute("aria-controls")).hidden = !selected;
        }
      });
      tab.addEventListener("keydown", e => {
        if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
          const other = tabs.find(t => t !== tab);
          other.click();
          other.focus();
        }
      });
    }
  }

  async function boot() {
    const {config, playlist} = await loadSettings();
    const shell = window.createDesktop();
    document.querySelector(".registered-name").textContent = config.profile.username;
    const sound = setupSound(config);
    wallpaperManager(config, shell);
    shortcuts(shell, config);
    clock();
    properties();
    bindMenus(shell);
    setupBrowser(shell, config);

    shell.open("winamp", false);
    if (shell.compact) shell.minimize("winamp");
    setupEntryScreen(config, sound);
    $("desktop").classList.add("ready");

    $("power-off").onclick = () => {
      shell.close("winamp");
      shell.close("music");
      sound.stop();
      for (const id of ["work-area", "taskbar"]) $(id).inert = true;
      $("power-screen").hidden = false;
      $("restart").focus();
    };
    $("restart").onclick = () => location.reload();
    try {
      const player = await window.mountWebamp({config, playlist, shell, external});
      sound.attach(player);
    } catch (error) {
      console.warn("Using browser audio controls", error);
      sound.attach(window.mountNativeAudio(shell, playlist.tracks));
    }
  }

  // All deferred scripts, including the locally vendored player, are ready here.
  document.addEventListener("DOMContentLoaded", boot, {once: true});
})();
