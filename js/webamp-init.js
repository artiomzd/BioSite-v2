/* Integration for the locally pinned version of Webamp with live SoundCloud
   playlist fetching and playback via the official SoundCloud Widget API.
   Works on static hosting with no backend or API keys, while preserving
   local file playback and offline JSON fallback. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const duration = seconds => {
    const s = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const audioFiles = files => Array.from(files)
    .filter(f => f.type.startsWith("audio/") || /\.(wav|mp3|ogg|m4a|flac|opus|aac)$/i.test(f.name));

  function safeFile(path) {
    if (!path || /^(?:[a-z]+:|[\\/])|(?:^|\/)\.\.(?:\/|$)/i.test(path)) return null;
    const url = new URL(path, location.href);
    const base = new URL(".", location.href);
    return url.href.startsWith(base.href) ? url.href : null;
  }

  let scApiPromise = null;
  function loadSoundCloudApi() {
    if (window.SC?.Widget) return Promise.resolve(window.SC);
    if (scApiPromise) return scApiPromise;
    scApiPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://w.soundcloud.com/player/api.js";
      script.async = true;
      script.onload = () => {
        if (window.SC?.Widget) resolve(window.SC);
        else reject(new Error("SoundCloud Widget API unavailable"));
      };
      script.onerror = () => reject(new Error("Failed to load SoundCloud Widget API"));
      document.head.append(script);
    });
    return scApiPromise;
  }

  function createSoundCloudBridge(playlistUrl, fallbackById, handlers) {
    if (!/^https:\/\/soundcloud\.com\//i.test(playlistUrl)) {
      return Promise.reject(new Error("Invalid SoundCloud playlist URL"));
    }
    const iframe = document.createElement("iframe");
    iframe.id = "soundcloud-bridge";
    iframe.allow = "autoplay; encrypted-media";
    iframe.title = "SoundCloud audio player";
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;border:0;opacity:0;pointer-events:none;";
    iframe.src = "https://w.soundcloud.com/player/?url=" + encodeURIComponent(playlistUrl) +
      "&auto_play=false&buying=false&sharing=false&download=false&show_artwork=false&show_playcount=false&show_user=false";
    document.body.append(iframe);

    return loadSoundCloudApi().then(SC => new Promise((resolve, reject) => {
      const widget = SC.Widget(iframe);
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("SoundCloud Widget timed out"));
        }
      }, 15000);

      widget.bind(SC.Widget.Events.PLAY, e => handlers.onPlay?.(e, widget));
      widget.bind(SC.Widget.Events.PAUSE, e => handlers.onPause?.(e, widget));
      widget.bind(SC.Widget.Events.PLAY_PROGRESS, e => handlers.onProgress?.(e, widget));
      widget.bind(SC.Widget.Events.FINISH, e => handlers.onFinish?.(e, widget));
      widget.bind(SC.Widget.Events.ERROR, e => handlers.onError?.(e, widget));

      widget.bind(SC.Widget.Events.READY, () => {
        widget.getSounds(sounds => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const tracks = (Array.isArray(sounds) ? sounds : []).map((s, i) => {
            const id = String(s.id ?? i);
            const prior = fallbackById.get(id);
            const title = s.title || prior?.title || ("Track " + (i + 1));
            const artist = s.user?.username || prior?.artist || "SoundCloud";
            const durSec = typeof s.duration === "number" && s.duration > 0
              ? s.duration / 1000
              : (prior?.duration || 0);
            const permalink = s.permalink_url || prior?.permalink || playlistUrl;
            return {
              id,
              scIndex: i,
              title,
              artist,
              duration: durSec,
              permalink,
              streamable: s.streamable !== false,
              policy: s.policy || "",
              stub: !s.title
            };
          });
          resolve({widget, tracks, iframe});
        });
      });
    }));
  }

  // Some browser builds play media files but omit the Web Audio API needed
  // for Webamp's mixer. Keep the same playlist and local file picker usable.
  window.mountNativeAudio = function (shell, entries = []) {
    const dialog = $("music"), picker = $("file-picker");
    const audio = new Audio();
    const list = document.createElement("select");
    const message = $("music-message");
    list.setAttribute("aria-label", "Local playlist");
    list.id = "local-list";
    audio.controls = true;
    audio.preload = "metadata";
    list.hidden = audio.hidden = true;
    message.textContent = "Web Audio is unavailable. Use Add files to play local audio here.";
    message.before(list, audio);

    function select(index, play = true) {
      if (!list.options[index]) return;
      list.selectedIndex = index;
      list.hidden = audio.hidden = false;
      audio.src = list.value;
      message.textContent = "Use the browser controls to play your local tracks.";
      if (play) {
        audio.play().catch(error => {
          if (error.name === "NotAllowedError") message.textContent = "Press Play to start the selected file.";
        });
        audio.scrollIntoView({block: "nearest"});
      }
    }

    for (const track of entries) {
      const path = safeFile(track.file);
      if (path) list.add(new Option(track.title, path));
    }
    if (list.length) select(0, false);
    list.onchange = () => select(list.selectedIndex);
    audio.onended = () => select(list.selectedIndex + 1);
    audio.onerror = () => {
      message.textContent = "This browser couldn’t play the selected file. Try a supported audio format or open this desktop in Chrome or Firefox.";
    };
    for (const b of document.querySelectorAll("[data-add-files]")) b.onclick = () => picker.click();
    picker.onchange = () => {
      const first = list.length;
      for (const file of audioFiles(picker.files)) {
        list.add(new Option(file.name, URL.createObjectURL(file)));
      }
      picker.value = "";
      select(first);
    };
    shell.close("winamp");
    $("winamp").addEventListener("windowopen", () => {
      queueMicrotask(() => { shell.close("winamp"); shell.open("music"); });
    });
    dialog.addEventListener("windowclose", () => audio.pause());
    return {setVolume(value) { audio.volume = value / 100; audio.muted = value === 0; }};
  };

  // Webamp mounts its popups on document.body. Constrain them to the screen
  // without moving the DOM nodes managed by React.
  function containMenus() {
    const area = $("work-area");
    function fit(menu) {
      const bounds = area.getBoundingClientRect();
      menu.style.translate = "";
      menu.style.left = "";
      menu.style.right = "";
      if (menu.parentElement.matches("li") && menu.getBoundingClientRect().right > bounds.right) {
        menu.style.left = "auto";
        menu.style.right = "98%";
      }
      const box = menu.getBoundingClientRect();
      const x = Math.max(bounds.left - box.left, Math.min(0, bounds.right - box.right));
      const y = Math.max(bounds.top - box.top, Math.min(0, bounds.bottom - box.bottom));
      menu.style.translate = x + "px " + y + "px";
    }
    new MutationObserver(records => {
      for (const record of records) for (const popup of record.addedNodes) {
        if (popup.id !== "webamp-context-menu") continue;
        const menu = popup.querySelector(".context-menu");
        if (!menu) continue;
        const height = area.getBoundingClientRect().height;
        if (menu.offsetHeight > height) menu.style.zoom = height / menu.offsetHeight;
        fit(menu);
        for (const sub of menu.querySelectorAll("li.parent > ul")) {
          sub.parentElement.addEventListener("mouseenter", () => fit(sub));
        }
        for (const a of menu.querySelectorAll("a[href]")) {
          a.rel = "noopener noreferrer";
          a.target = "_blank";
        }
      }
    }).observe(document.body, {childList: true});
    window.addEventListener("resize", () => {
      if ($("webamp-context-menu")) document.body.click();
    });
  }

  function configurePanels(amp) {
    const host = $("player");
    const frame = $("winamp");
    const area = $("work-area");
    const controls = "#option,#minimize,#shade,#close,#equalizer-button,#playlist-button," +
      "#previous,#play,#pause,#stop,#next,#eject,#shuffle,#repeat,#button-d";

    function size() {
      if (frame.hidden) return;
      const natural = [...host.querySelectorAll(".window")].reduce((h, n) => h + n.offsetHeight, 0);
      const scale = host.querySelector(".doubled") && natural
        ? Math.max(1, Math.min(2, (area.clientHeight - 30) / natural, area.clientWidth / 275))
        : 1;
      host.style.zoom = scale;
      frame.style.width = 275 * scale + "px";
    }

    function enhance() {
      for (const input of host.querySelectorAll("input[title]")) {
        input.setAttribute("aria-label", input.title);
      }
      for (const control of host.querySelectorAll(controls + ",.playlist-track-titles .track-cell")) {
        control.tabIndex = 0;
        control.setAttribute("role", "button");
        if (control.title) control.setAttribute("aria-label", control.title);
      }
      for (const a of host.querySelectorAll("a[href]")) {
        a.rel = "noopener noreferrer";
        a.target = "_blank";
      }
      size();
    }

    host.addEventListener("keydown", e => {
      if (!["Enter", " "].includes(e.key) || !e.target.matches("[role=button]")) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.target.matches(".track-cell")) {
        e.target.dispatchEvent(new MouseEvent("dblclick", {bubbles: true}));
      } else if (e.target.id === "button-d") {
        e.target.dispatchEvent(new PointerEvent("pointerup", {bubbles: true}));
      } else e.target.click();
    });
    frame.addEventListener("windowshow", () => {
      if (!amp.store.getState().windows.genWindows.main.open) {
        amp.store.dispatch({type: "TOGGLE_WINDOW", windowId: "main"});
      }
      size();
    });
    const changes = new MutationObserver(records => {
      if (records.some(r => r.target.matches?.(".window,.playlist-track-titles") ||
          [...r.addedNodes, ...r.removedNodes].some(n => n.querySelector?.(".window") || n.matches?.(".window,.track-cell")))) {
        enhance();
      }
    });
    changes.observe(host, {subtree: true, childList: true, attributes: true, attributeFilter: ["class"]});
    new ResizeObserver(size).observe(area);
    enhance();
  }

  window.mountWebamp = async function ({config, playlist, shell, external}) {
    const source = config.soundcloud_playlist_url;
    const fallbackEntries = playlist.source === source ? playlist.tracks : [];
    const fallbackById = new Map(fallbackEntries.map(t => [String(t.id), t]));
    const links = new Map();
    const scTracks = new Map();
    const browser = $("music");
    const player = $("winamp");
    const picker = $("file-picker");
    const playlistLink = $("playlist-link");
    if (/^https:\/\/soundcloud\.com\//i.test(source)) playlistLink.href = source;

    function buildPlaylistItems(entries, isLive) {
      links.clear();
      $("tracks").replaceChildren();
      $("playlist-name").textContent = entries.length ? (playlist.title || "SoundCloud") : "SoundCloud";
      $("tracks").hidden = !entries.length;
      if (!entries.length) {
        $("music-message").textContent = "Visit this playlist on SoundCloud or add audio from this computer.";
      } else if (isLive) {
        $("music-message").textContent = "Tracks stream directly in Winamp from SoundCloud. Click any row above to open it on SoundCloud, or add local audio files.";
      } else {
        $("music-message").textContent = "Connecting to SoundCloud… You can also open a track on SoundCloud or add local audio files.";
      }

      return entries.map((track, i) => {
        const row = external(String(i + 1) + ".", track.permalink || source);
        const title = document.createElement("span");
        const by = document.createElement("small");
        title.textContent = track.title;
        by.textContent = track.artist + " · SoundCloud ↗";
        title.append(by);
        row.append(title, duration(track.duration));
        $("tracks").append(row);

        const file = location.protocol === "file:" ? null : safeFile(track.file);
        const key = isLive
          ? "soundcloud-track:" + track.scIndex + ":" + track.id
          : (file || ("soundcloud-track:pending:" + track.id));
        links.set(key, row);
        if (!file || isLive) {
          scTracks.set(key, {
            url: key,
            id: String(track.id),
            scIndex: isLive ? track.scIndex : i,
            title: track.title,
            artist: track.artist,
            duration: track.duration || 0,
            permalink: track.permalink || source,
            pending: !isLive
          });
        }
        return {
          url: key,
          duration: track.duration,
          metaData: {artist: track.artist, title: track.title}
        };
      });
    }

    let items = buildPlaylistItems(fallbackEntries, false);

    if (!window.Webamp?.browserIsSupported()) return window.mountNativeAudio(shell, fallbackEntries);
    const amp = new Webamp({
      enableHotkeys: false,
      enableMediaSession: false,
      zIndex: 1,
      windowLayout: {
        main: {position: {left: 0, top: 0}},
        equalizer: {position: {left: 0, top: 116}, closed: shell.compact},
        playlist: {position: {left: 0, top: 232}}
      },
      handleAddUrlEvent() { shell.open("music"); return null; },
      handleLoadListEvent() { return items; },
      handleSaveListEvent(tracks) {
        const queue = amp.getPlaylistTracks();
        const lines = tracks.map(({url, metaData: track}, index) => {
          const label = [track?.artist, track?.title].filter(Boolean).join(" - ");
          const path = links.get(url)?.href || "";
          const name = label || queue[index]?.defaultName || "Local file";
          return [index + 1 + ". " + name, path].filter(Boolean).join("\r\n");
        });
        const link = document.createElement("a");
        link.download = "playlist.txt";
        link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], {type: "text/plain;charset=utf-8"}));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        return null;
      }
    });

    function showLink(row) {
      if (!row) { shell.open("music"); return; }
      for (const link of links.values()) link.classList.toggle("selected", link === row);
      shell.open("music");
      row.focus({preventScroll: true});
      row.scrollIntoView({block: "nearest"});
    }
    browser.addEventListener("windowclose", () => {
      for (const row of links.values()) row.classList.remove("selected");
    });
    let touchFromList = false;
    document.addEventListener("pointerdown", e => {
      touchFromList = e.pointerType === "touch" && !!e.target.closest("#playlist-window");
    }, true);
    browser.addEventListener("click", e => {
      if (touchFromList && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    containMenus();
    const media = amp.media;
    const origSetVolume = media.setVolume.bind(media);
    const origPlay = media.play.bind(media);
    const origPause = media.pause.bind(media);
    const origStop = media.stop.bind(media);
    const origLoadFromUrl = media.loadFromUrl.bind(media);
    const origSeekToTime = media.seekToTime.bind(media);
    const origDuration = media.duration.bind(media);
    const origTimeElapsed = media.timeElapsed.bind(media);

    let master = 100;
    let scBridge = null;
    let scFailed = false;
    let activeSc = null;
    let currentWidgetIndex = 0;
    let scSwitching = false;
    let switchTimeout = null;
    let userAddedLocal = false;

    function effectiveVolume() {
      const appVol = amp.store.getState().media.volume;
      return Math.round(Math.max(0, Math.min(100, appVol * master / 100)));
    }

    function clearSwitchGuard() {
      scSwitching = false;
      if (switchTimeout) { clearTimeout(switchTimeout); switchTimeout = null; }
    }

    function pauseSc() {
      clearSwitchGuard();
      if (scBridge) {
        try { scBridge.widget.pause(); } catch {}
      }
      if (activeSc) activeSc.playing = false;
    }

    const bridgePromise = createSoundCloudBridge(source, fallbackById, {
      onPlay(e, widget) {
        if (!activeSc) return;
        if (e && typeof e.soundId === "number" && String(e.soundId) !== activeSc.id) {
          // SoundCloud may emit a brief PLAY for a previous index right before skip settles.
          return;
        }
        clearSwitchGuard();
        activeSc.playing = true;
        media._emitter.trigger("stopWaiting");
        media._emitter.trigger("playing");
        if (activeSc.stub || !activeSc.durationSec) {
          widget.getCurrentSound(sound => {
            if (!sound || !activeSc || String(sound.id) !== activeSc.id) return;
            if (typeof sound.duration === "number" && sound.duration > 0) {
              activeSc.durationSec = sound.duration / 1000;
              media._emitter.trigger("fileLoaded");
            }
            activeSc.stub = false;
          });
        }
      },
      onPause() {
        if (!activeSc || scSwitching) return;
        activeSc.playing = false;
      },
      onProgress(e) {
        if (!activeSc || scSwitching) return;
        if (e && typeof e.soundId === "number" && String(e.soundId) !== activeSc.id) return;
        const posSec = (e?.currentPosition || 0) / 1000;
        activeSc.elapsedSec = posSec;
        if (!activeSc.durationSec && e?.relativePosition > 0 && posSec > 0) {
          activeSc.durationSec = posSec / e.relativePosition;
          media._emitter.trigger("fileLoaded");
        }
        media._emitter.trigger("timeupdate");
      },
      onFinish(e, widget) {
        if (!activeSc || scSwitching) return;
        if (e && typeof e.soundId === "number" && String(e.soundId) !== activeSc.id) return;
        activeSc.playing = false;
        // Pause the widget so Webamp controls next/repeat/shuffle cleanly.
        try { widget.pause(); } catch {}
        currentWidgetIndex = -1;
        media._emitter.trigger("ended");
      },
      onError() {
        if (!activeSc) return;
        clearSwitchGuard();
        media._emitter.trigger("stopWaiting");
        const row = links.get(activeSc.url);
        activeSc.playing = false;
        $("music-message").textContent = "This SoundCloud track could not be streamed here (it may be Go+ or region-restricted). Open it on SoundCloud instead.";
        amp.stop();
        if (row) showLink(row);
      }
    }).then(bridge => {
      scBridge = bridge;
      bridge.widget.setVolume(effectiveVolume());
      if (bridge.tracks.length) {
        scTracks.clear();
        const freshItems = buildPlaylistItems(bridge.tracks, true);
        // Also map pending fallback keys to their live scIndex in case a track was selected before READY.
        for (const t of bridge.tracks) {
          const liveKey = "soundcloud-track:" + t.scIndex + ":" + t.id;
          const liveMeta = scTracks.get(liveKey);
          if (liveMeta) scTracks.set("soundcloud-track:pending:" + t.id, liveMeta);
        }
        items = freshItems;
        const playingNow = amp.getMediaStatus() === "PLAYING";
        if (!playingNow && !userAddedLocal) {
          amp.store.dispatch({type: "REMOVE_ALL_TRACKS"});
          amp.appendTracks(freshItems);
          const first = amp.getPlaylistTracks()[0];
          if (first) amp.setCurrentTrack(first.id);
        }
      }
      return bridge;
    }).catch(error => {
      scFailed = true;
      console.warn("SoundCloud live playback unavailable, using offline fallback:", error);
      $("music-message").textContent = "Could not connect to SoundCloud. Open a track on SoundCloud or add local audio files.";
      return null;
    });

    function resolveScTrack(url) {
      const meta = scTracks.get(url);
      if (!meta) return null;
      if (meta.pending && scBridge) {
        const live = scBridge.tracks.find(t => t.id === meta.id);
        if (live) return {...live, url};
      }
      return meta;
    }

    async function startScPlayback(track, restart) {
      if (!scBridge && !scFailed) {
        media._emitter.trigger("waiting");
        await bridgePromise;
      }
      if (!scBridge) {
        media._emitter.trigger("stopWaiting");
        amp.stop();
        showLink(links.get(track.url));
        return;
      }
      const liveTrack = resolveScTrack(track.url) || track;
      activeSc.scIndex = liveTrack.scIndex;
      activeSc.id = liveTrack.id;
      if (liveTrack.duration && !activeSc.durationSec) activeSc.durationSec = liveTrack.duration;

      scBridge.widget.setVolume(effectiveVolume());
      scSwitching = true;
      if (switchTimeout) clearTimeout(switchTimeout);
      switchTimeout = setTimeout(() => {
        scSwitching = false;
        media._emitter.trigger("stopWaiting");
      }, 6000);
      media._emitter.trigger("waiting");

      if (currentWidgetIndex !== activeSc.scIndex) {
        currentWidgetIndex = activeSc.scIndex;
        scBridge.widget.skip(activeSc.scIndex);
      } else {
        if (restart) scBridge.widget.seekTo(0);
        scBridge.widget.play();
      }
    }

    media.setVolume = value => {
      const eff = Math.round(Math.max(0, Math.min(100, value * master / 100)));
      origSetVolume(eff);
      if (scBridge) scBridge.widget.setVolume(eff);
    };
    media.duration = () => activeSc ? activeSc.durationSec : origDuration();
    media.timeElapsed = () => activeSc ? activeSc.elapsedSec : origTimeElapsed();
    media.seekToTime = seconds => {
      if (activeSc && scBridge) {
        const clamped = Math.max(0, Math.min(activeSc.durationSec || seconds, seconds));
        activeSc.elapsedSec = clamped;
        scBridge.widget.seekTo(clamped * 1000);
        media._emitter.trigger("timeupdate");
        return;
      }
      origSeekToTime(seconds);
    };
    media.pause = () => {
      if (activeSc) {
        pauseSc();
        return;
      }
      origPause();
    };
    media.stop = () => {
      if (activeSc) {
        pauseSc();
        activeSc.elapsedSec = 0;
        if (scBridge && currentWidgetIndex === activeSc.scIndex) {
          try { scBridge.widget.seekTo(0); } catch {}
        }
        media._emitter.trigger("timeupdate");
        return;
      }
      origStop();
    };
    media.loadFromUrl = async (url, autoPlay) => {
      const track = resolveScTrack(url);
      if (track) {
        origStop();
        activeSc = {
          url,
          id: track.id,
          scIndex: track.scIndex,
          durationSec: track.duration || 0,
          elapsedSec: 0,
          playing: false,
          stub: Boolean(track.stub)
        };
        media._emitter.trigger("fileLoaded");
        media._emitter.trigger("timeupdate");
        if (autoPlay) await startScPlayback(activeSc, true);
        return;
      }
      pauseSc();
      activeSc = null;
      return origLoadFromUrl(url, autoPlay);
    };
    media.play = async () => {
      if (amp.store.getState().playlist.currentTrack == null) {
        const first = amp.getPlaylistTracks()[0];
        if (first) amp.setCurrentTrack(first.id);
        else amp.stop();
        return;
      }
      if (activeSc) {
        await startScPlayback(activeSc, false);
        return;
      }
      return origPlay();
    };

    amp.appendTracks(items);
    const initial = amp.getPlaylistTracks()[0];
    if (initial) amp.setCurrentTrack(initial.id);

    function addFiles(files) {
      const tracks = audioFiles(files)
        .map(blob => ({blob, defaultName: blob.name.replace(/\.[^.]+$/, "")}));
      if (!tracks.length) return;
      userAddedLocal = true;
      shell.close("music");
      shell.open("winamp");
      amp.stop();
      const index = amp.getPlaylistTracks().length;
      amp.appendTracks(tracks);
      amp.setCurrentTrack(amp.getPlaylistTracks()[index].id);
      amp.play();
    }
    await amp.renderInto($("player"));
    configurePanels(amp);
    for (const b of document.querySelectorAll("[data-add-files]")) {
      b.addEventListener("click", () => picker.click());
    }
    picker.addEventListener("change", () => {
      addFiles(picker.files);
      picker.value = "";
    });
    amp.onMinimize(() => shell.minimize("winamp"));
    amp.onWillClose(cancel => {
      cancel();
      shell.close("winamp");
    });
    player.addEventListener("windowclose", () => amp.stop());
    player.addEventListener("keydown", e => {
      if (e.target.closest("button,input")) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (amp.getMediaStatus() === "PLAYING") amp.pause();
        else amp.play();
      }
    });
    return {
      setVolume(value) {
        master = value;
        media.setVolume(amp.store.getState().media.volume);
      }
    };
  };
})();
