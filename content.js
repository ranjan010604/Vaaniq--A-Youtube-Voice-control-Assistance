// content.js - injected into www.youtube.com (Chrome + Edge)
// Pure local voice control - no backend, no WebSocket.
// Mic listens ALWAYS once Start Listening is clicked.
// Commands fire INSTANTLY when a known phrase appears in the transcript.
//
// IDLE MODE:
//   - Overlay auto-hides to a floating pill after 30s of no interaction ON the overlay.
//   - Voice recognition + command execution continue in the background.
//   - Click the pill to restore the full panel.
//
// MINIMIZE MODE:
//   - Click "—" to collapse the panel down to just the logo.
//   - Click the logo to expand it back.

(function () {
  "use strict";

  const DEFAULT_SETTINGS = {
    wakeWord: "hey vaaniq",
    seekSeconds: 10,
    language: "en-IN"
  };

  // ---- Tunables ----
  const DEDUPE_MS = 1200;
  const SAME_COMMAND_COOLDOWN = 800;
  const INSTANT_MIN_LEN = 2;
  const SCROLL_STEP = 600;

  // Idle auto-hide (30 seconds)
  const IDLE_HIDE_MS = 20 * 1000;
  const IDLE_CHECK_INTERVAL = 1000;

  // Ad handling
  const AD_HANDLE_COOLDOWN = 1500;

  let settings = { ...DEFAULT_SETTINGS };

  let recognition = null;
  let recognitionRunning = false;
  let micToggledOn = false;

  let lastPhrase = "";
  let lastPhraseAt = 0;

  const actionLastRunAt = {};

  // Mini-player state
  let miniActive = false;
  let miniObserver = null;

  // Continuous ("keep") action state
  let keepScrollTimer = null;
  let keepVolumeTimer = null;
  let lastVideoRef = null;

  // Idle state
  let lastOverlayActivityAt = Date.now();
  let idleTimer = null;
  let overlayHidden = false;

  // Ad state
  let adObserver = null;
  let lastAdHandledAt = 0;

  // ---------------- Boot ----------------
  chrome.storage.local.get(["vaaniqSettings"], (res) => {
    if (res.vaaniqSettings) settings = { ...DEFAULT_SETTINGS, ...res.vaaniqSettings };
    init();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "SETTINGS_UPDATED") {
      settings = { ...DEFAULT_SETTINGS, ...msg.settings };
      if (recognition) { try { recognition.lang = settings.language; } catch (e) {} }
      showTranscript("Settings updated");
    }
  });

  function init() {
    injectOverlay();
    setupRecognition();
    startAdWatcher();
    startPopupDestroyer(); // <-- Added this
    startIdleWatcher();
  }

  // ============================================================
  // IDLE AUTO-HIDE  (only counts activity ON the overlay)
  // ============================================================
  function markOverlayActivity() {
    lastOverlayActivityAt = Date.now();
  }

  function startIdleWatcher() {
    if (idleTimer) clearInterval(idleTimer);
    idleTimer = setInterval(() => {
      if (overlayHidden) return;
      const idleFor = Date.now() - lastOverlayActivityAt;
      if (idleFor >= IDLE_HIDE_MS) {
        hideOverlayToPill();
      }
    }, IDLE_CHECK_INTERVAL);
  }

  function hideOverlayToPill() {
    const box = document.getElementById("vaaniq-overlay");
    const pill = document.getElementById("vaaniq-pill");
    if (!box || !pill) return;
    overlayHidden = true;
    box.classList.add("vaaniq-hidden");
    pill.classList.add("vaaniq-pill-visible");
  }

  function restoreOverlayFromPill() {
    const box = document.getElementById("vaaniq-overlay");
    const pill = document.getElementById("vaaniq-pill");
    if (!box || !pill) return;
    overlayHidden = false;
    box.classList.remove("vaaniq-hidden");
    pill.classList.remove("vaaniq-pill-visible");
    lastOverlayActivityAt = Date.now();
  }

  // ============================================================
  // SPEECH RECOGNITION
  // ============================================================
  function setupRecognition() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      showTranscript("Speech recognition not supported in this browser");
      console.warn("Vaaniq: SpeechRecognition not supported");
      return;
    }

    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = settings.language;

    recognition.onstart = () => {
      recognitionRunning = true;
      flashMic(true);
      showTranscript("Listening...");
    };

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const raw = event.results[i][0].transcript.trim().toLowerCase();
        if (!raw || raw.length < INSTANT_MIN_LEN) continue;

        showTranscript("Heard: " + raw);

        const now = Date.now();
        if (raw === lastPhrase && now - lastPhraseAt < DEDUPE_MS) continue;
        lastPhrase = raw;
        lastPhraseAt = now;

        tryExecute(raw);
      }
    };

    recognition.onerror = (e) => {
      console.warn("Vaaniq recognition error", e.error);
      showTranscript("Mic error: " + e.error);
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        showTranscript("Mic blocked - allow Microphone for this site");
      }
      if (micToggledOn && e.error !== "not-allowed" && e.error !== "service-not-allowed") {
        try { recognition.start(); } catch (err) {}
      }
    };

    recognition.onend = () => {
      recognitionRunning = false;
      flashMic(false);
      if (micToggledOn) {
        try { recognition.start(); } catch (e) {
          console.warn("Vaaniq: restart failed", e);
        }
      }
    };
  }

  function tryExecute(raw) {
    const commands = window.VAANIQ_COMMANDS || [];
    const text = raw.trim().toLowerCase();
    if (!text) return;

    if (commands.length > 0) {
      const command = commands.find((item) =>
        item.phrases.some((pattern) => pattern.test(text))
      );
      if (!command) return;

      const now = Date.now();
      if (actionLastRunAt[command.id] && now - actionLastRunAt[command.id] < SAME_COMMAND_COOLDOWN) {
        return;
      }
      actionLastRunAt[command.id] = now;

      const parameter = command.getParameter
        ? command.getParameter(text, settings)
        : null;

      if (command.id === "SEARCH" && (!parameter || !parameter.length)) return;

      if (command.id === "PLAY_BY_NAME") {
        const p = (parameter || "").trim().toLowerCase();
        if (p.length < 2) return;
        if (["pause", "resume", "stop", "cancel", "mute", "unmute"].includes(p)) {
          return;
        }
      }

      executeAction(command.id, parameter);
      showTranscript(
        "Executed: " + command.id +
        (parameter != null && parameter !== "" ? " (" + parameter + ")" : "")
      );
      return;
    }

    // Fallback matcher
    if (/\bstop\b/.test(text)) return executeAction("STOP_ACTION");
    if (/\bpause\b/.test(text)) return executeAction("PAUSE");
    if (/\bunmute\b/.test(text)) return executeAction("UNMUTE");
    if (/\bmute\b/.test(text)) return executeAction("MUTE");
    if (/\bnext\b/.test(text)) return executeAction("NEXT_VIDEO");
    if (/\bprevious\b/.test(text)) return executeAction("PREVIOUS_VIDEO");
    if (/\bplay\b/.test(text)) return executeAction("PLAY");
    if (/\bfull\s*-?\s*screen\b/.test(text)) return executeAction("FULLSCREEN");
  }

  function toggleMic() {
    if (!recognition) return;
    micToggledOn = !micToggledOn;
    if (micToggledOn) {
      try { recognition.start(); } catch (e) {
        console.warn("Vaaniq: could not start recognition", e);
        showTranscript("Could not start mic: " + e.message);
      }
    } else {
      recognition.stop();
    }
    updateMicButton();
    markOverlayActivity();
  }

  function updateMicButton() {
    const btn = document.getElementById("vaaniq-mic-toggle");
    if (btn) {
      btn.textContent = micToggledOn ? "🎙 Stop Listening" : "🎙 Start Listening";
      btn.classList.toggle("vaaniq-mic-on", micToggledOn);
    }
  }

  // ============================================================
  // YOUTUBE PLAYER HELPERS
  // ============================================================
  function getVideo() {
    const v = document.querySelector("video");
    if (v && v !== lastVideoRef) lastVideoRef = v;
    return v;
  }

  function robustClick(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const opts = {
      bubbles: true, cancelable: true, view: window,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2
    };
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new MouseEvent("mousedown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
      el.dispatchEvent(new MouseEvent("mouseup", opts));
      el.dispatchEvent(new MouseEvent("click", opts));
      if (typeof el.click === "function") el.click();
      return true;
    } catch (e) {
      console.warn("Vaaniq: robustClick failed", e);
      return false;
    }
  }

  function clickSelector(selector) {
    const el = document.querySelector(selector);
    if (el) robustClick(el);
  }

  function isAdShowing() {
    const player = document.querySelector("#movie_player");
    return !!(player && player.classList && player.classList.contains("ad-showing"));
  }

  // ============================================================
  // MINI PLAYER / THEATER / DEFAULT
  // ============================================================
  function isTheaterMode() {
    const player = document.querySelector("#movie_player");
    return !!(player && player.getAttribute("theater") === "true");
  }

  function enterMiniPlayer() {
    const btn = document.querySelector(".ytp-miniplayer-button");
    if (btn) {
      robustClick(btn);
      miniActive = true;
      showTranscript("Mini player");
      watchMiniPlayer();
      return;
    }
    window.scrollTo({ top: window.innerHeight * 1.5, behavior: "smooth" });
    miniActive = true;
    showTranscript("Mini player (via scroll)");
    watchMiniPlayer();
  }

  function exitMiniPlayer() {
    const mini = document.querySelector(
      ".ytp-miniplayer, .html5-video-player.ytp-player-minimized"
    );
    if (mini) {
      robustClick(mini);
      miniActive = false;
      showTranscript("Restored player");
      return;
    }
    if (location.pathname !== "/watch") return;
    window.scrollTo({ top: 0, behavior: "smooth" });
    miniActive = false;
    showTranscript("Restored player");
  }

  function watchMiniPlayer() {
    if (miniObserver) miniObserver.disconnect();
    miniObserver = new MutationObserver(() => {
      const mini = document.querySelector(
        ".ytp-miniplayer, .html5-video-player.ytp-player-minimized"
      );
      if (!mini && miniActive) {
        miniActive = false;
      }
    });
    miniObserver.observe(document.body, { childList: true, subtree: true });
  }

  function setTheaterMode(on) {
    const btn = document.querySelector(".ytp-size-button");
    if (!btn) return;
    const current = isTheaterMode();
    if (current !== on) robustClick(btn);
    showTranscript(on ? "Theater mode" : "Default mode");
  }

  // ============================================================
  // SCROLLING
  // ============================================================
  function scrollBy(delta) {
    window.scrollBy({ top: delta, behavior: "smooth" });
  }
  function scrollTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function scrollBottom() {
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  }

  // ============================================================
  // CONTINUOUS ("KEEP") ACTIONS
  // ============================================================
  function stopKeepScroll() {
    if (keepScrollTimer) { clearInterval(keepScrollTimer); keepScrollTimer = null; }
  }
  function stopKeepVolume() {
    if (keepVolumeTimer) { clearInterval(keepVolumeTimer); keepVolumeTimer = null; }
  }
  function stopAllKeep() { stopKeepScroll(); stopKeepVolume(); }

  function startKeepScroll(dir) {
    stopKeepScroll();
    stopKeepVolume();
    const step = dir === "up" ? -60 : 60;
    keepScrollTimer = setInterval(() => {
      window.scrollBy({ top: step, behavior: "auto" });
      const atTop = window.scrollY <= 0;
      const atBottom =
        window.scrollY + window.innerHeight >=
        document.documentElement.scrollHeight - 2;
      if ((dir === "up" && atTop) || (dir === "down" && atBottom)) {
        stopKeepScroll();
        showTranscript("Keep-scroll finished (" + dir + " edge)");
      }
    }, 100);
    showTranscript("Keep scrolling " + dir + " — say stop to end");
  }

  function startKeepVolume(dir) {
    stopKeepVolume();
    stopKeepScroll();
    const delta = dir === "up" ? 0.05 : -0.05;
    keepVolumeTimer = setInterval(() => {
      const v = getVideo();
      if (!v) return;
      v.muted = false;
      const next = Math.min(1, Math.max(0, v.volume + delta));
      v.volume = next;
      if ((dir === "up" && next >= 1) || (dir === "down" && next <= 0)) {
        stopKeepVolume();
        showTranscript("Keep-volume finished (" + dir + " limit)");
      }
    }, 150);
    showTranscript("Keep volume " + dir + " — say stop to end");
  }

  // ============================================================
  // SEARCH
  // ============================================================
  function searchYouTube(query) {
    if (!query) return;
    const clean = String(query)
      .replace(/^[\s"'“”]+|[\s"'“”]+$/g, "")
      .replace(/[.,!?]+$/g, "")
      .trim();
    if (!clean) { showTranscript("Search query was empty"); return; }
    const url =
      "https://www.youtube.com/results?search_query=" +
      encodeURIComponent(clean);
    showTranscript("Searching: " + clean);
    window.location.href = url;
  }

  // ============================================================
  // PLAY VIDEO BY NAME
  // ============================================================
  function collectVisibleVideos() {
    const selectors = [
      "a#video-title",
      "a#video-title-link",
      "a.yt-simple-endpoint.style-scope.ytd-rich-grid-media",
      "a.yt-simple-endpoint.style-scope.ytd-video-renderer",
      "a#thumbnail"
    ];
    const seen = new Set();
    const items = [];
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach((a) => {
        const href = a.getAttribute("href") || "";
        if (!href.includes("/watch")) return;
        const title =
          (a.getAttribute("title") || a.textContent || "").trim();
        if (!title || title.length < 3) return;
        const key = href.split("&")[0];
        if (seen.has(key)) return;
        seen.add(key);
        items.push({ el: a, href, title, text: title.toLowerCase() });
      });
    }
    return items;
  }

  function scoreTitle(query, title) {
    const qTokens = query.split(/\s+/).filter((w) => w.length > 1);
    if (qTokens.length === 0) return 0;
    let hits = 0;
    for (const tok of qTokens) {
      if (title.includes(tok)) hits++;
    }
    const ratio = hits / qTokens.length;
    const exact = title.includes(query) ? 0.5 : 0;
    return ratio + exact;
  }

  function playVideoByName(query) {
    const q = query.trim().toLowerCase();
    if (!q) { showTranscript("No video name given"); return; }

    const videos = collectVisibleVideos();
    if (videos.length === 0) {
      showTranscript("No videos visible on this page");
      return;
    }

    let best = null;
    let bestScore = 0;
    for (const v of videos) {
      const s = scoreTitle(q, v.text);
      if (s > bestScore) { bestScore = s; best = v; }
    }

    if (!best || bestScore < 0.5) {
      showTranscript('Not on page, searching "' + query + '"');
      searchYouTube(query);
      return;
    }

    showTranscript("Playing: " + best.title);
    window.location.href = best.href;
    lastVideoRef = null;
  }

  // ============================================================
  // ACTIONS
  // ============================================================
  function executeAction(action, parameter) {
    const video = getVideo();
    switch (action) {
      case "STOP_ACTION":
        stopAllKeep();
        if (video && !video.paused) video.pause();
        showTranscript("Stopped");
        break;
      case "SEEK_FORWARD":
        if (video) video.currentTime += Number(parameter) || settings.seekSeconds;
        break;
      case "SEEK_BACKWARD":
        if (video) video.currentTime -= Number(parameter) || settings.seekSeconds;
        break;
      case "SET_SPEED":
        if (video) video.playbackRate = Number(parameter) || 1.0;
        break;
      case "PLAY":
        if (video) {
          if (video.paused || video.ended) {
            video.play().catch(() => {});
          }
        }
        break;
      case "PAUSE":
        if (video) video.pause();
        break;
      case "TOGGLE_PLAY":
        if (video) (video.paused ? video.play().catch(() => {}) : video.pause());
        break;
      case "MUTE":
        stopKeepVolume();
        if (video) video.muted = true;
        break;
      case "UNMUTE":
        if (video) video.muted = false;
        break;
      case "VOLUME_UP":
        stopKeepVolume();
        if (video) { video.muted = false; video.volume = Math.min(1, video.volume + 0.1); }
        break;
      case "VOLUME_DOWN":
        stopKeepVolume();
        if (video) { video.muted = false; video.volume = Math.max(0, video.volume - 0.1); }
        break;
      case "KEEP_VOLUME_UP":   startKeepVolume("up");   break;
      case "KEEP_VOLUME_DOWN": startKeepVolume("down"); break;
      case "KEEP_SCROLL_UP":   startKeepScroll("up");   break;
      case "KEEP_SCROLL_DOWN": startKeepScroll("down"); break;
      case "REPLAY":
      case "SEEK_START":
        if (video) { video.currentTime = 0; video.play().catch(() => {}); }
        break;
      case "SEEK_END":
        if (video && Number.isFinite(video.duration)) {
          video.currentTime = Math.max(0, video.duration - 1);
        }
        break;
      case "NEXT_VIDEO":     clickSelector(".ytp-next-button");     break;
      case "PREVIOUS_VIDEO": window.history.back();                break;
      case "SKIP_AD":        handleAdNow(true);                    break;
      case "FULLSCREEN":     clickSelector(".ytp-fullscreen-button"); break;
      case "MINI_PLAYER":    miniActive ? exitMiniPlayer() : enterMiniPlayer(); break;
      case "THEATER_MODE":   setTheaterMode(true);                 break;
      case "DEFAULT_MODE":   setTheaterMode(false);                break;
      case "SCROLL_DOWN":
        stopKeepScroll(); scrollBy(SCROLL_STEP); showTranscript("Scrolled down");
        break;
      case "SCROLL_UP":
        stopKeepScroll(); scrollBy(-SCROLL_STEP); showTranscript("Scrolled up");
        break;
      case "SCROLL_TOP":
        stopKeepScroll(); scrollTop(); showTranscript("Top of page");
        break;
      case "SCROLL_BOTTOM":
        stopKeepScroll(); scrollBottom(); showTranscript("Bottom of page");
        break;
      case "SEARCH":
        searchYouTube(parameter);
        break;
      case "PLAY_BY_NAME":
        playVideoByName(parameter);
        break;
      default:
        console.warn("Vaaniq: unknown action", action);
    }
    flashOverlayButton(action);
  }

  // ============================================================
  // AD HANDLING — "Speed + Mute" Strategy
  // ============================================================
  // Instead of instantly skipping (which YouTube flags), we play the ad
  // at 16x speed with no volume. It finishes in less than a second, but
  // the player state looks completely normal to YouTube.
  // ============================================================
  function startAdWatcher() {
    const tryAttach = () => {
      const player = document.querySelector("#movie_player");
      if (!player) { setTimeout(tryAttach, 1000); return; }

      if (adObserver) adObserver.disconnect();
      adObserver = new MutationObserver(() => {
        if (!isAdShowing()) return;
        const now = Date.now();
        if (now - lastAdHandledAt < AD_HANDLE_COOLDOWN) return;
        lastAdHandledAt = now;
        handleAdQuietly();
      });
      adObserver.observe(player, { attributes: true, attributeFilter: ["class"] });
    };
    tryAttach();
  }

  function handleAdQuietly() {
    const player = document.querySelector("#movie_player");
    if (!player) return;

    // 1) Try clicking the real skip button first.
    const skipBtn = player.querySelector(
      ".ytp-ad-skip-button-modern, .ytp-ad-skip-button, .ytp-skip-ad-button"
    );
    if (skipBtn && skipBtn.offsetParent !== null) {
      try { skipBtn.click(); } catch (e) {}
      return;
    }

    // 2) Unskippable ad: Speed it up to 16x and mute.
    const video = getVideo();
    if (video && isFinite(video.duration) && video.duration > 0.5) {
      try {
        video.muted = true;
        video.playbackRate = 16;
        
        // Restore normal playback once the ad ends
        const restore = () => {
          video.playbackRate = 1;
          video.muted = false;
          video.removeEventListener('ended', restore);
        };
        video.addEventListener('ended', restore, { once: true });
        
        // Fallback safety in case 'ended' event doesn't fire
        setTimeout(() => {
          if (!isAdShowing()) restore();
        }, 4000);
        
      } catch (e) {}
    }
  }

  function handleAdNow(announce) {
    if (!isAdShowing()) {
      if (announce) showTranscript("No ad currently playing");
      return;
    }
    let attempts = 6;
    const tick = () => {
      if (!isAdShowing()) {
        if (announce) showTranscript("Ad skipped");
        return;
      }
      handleAdQuietly();
      if (--attempts > 0) setTimeout(tick, 400);
      else if (announce) showTranscript("Could not skip this ad");
    };
    tick();
  }

  // ============================================================
  // POPUP DESTROYER — Removes YouTube's Anti-Adblock Warning
  // ============================================================
  function startPopupDestroyer() {
    setInterval(() => {
      // Find the anti-adblock popup dialog
      const popup = document.querySelector('ytd-enforcement-message-view-model');
      if (popup) {
        popup.remove();
        
        // Unpause the video if the popup had paused it
        const video = getVideo();
        if (video && video.paused) {
          video.play().catch(() => {});
        }
      }
    }, 1000);
  }

  // ============================================================
  // OVERLAY UI
  // ============================================================
  const COMMANDS = [
    { action: "SEEK_BACKWARD",  label: "⏪ -10s",        param: 10 },
    { action: "TOGGLE_PLAY",    label: "⏯ Play/Pause" },
    { action: "SEEK_FORWARD",   label: "⏩ +20s",        param: 20 },
    { action: "PREVIOUS_VIDEO", label: "⏮ Previous" },
    { action: "NEXT_VIDEO",     label: "⏭ Next" },
    { action: "SET_SPEED",      label: "1.5x Speed",     param: 1.5 },
    { action: "SET_SPEED",      label: "1x Speed",       param: 1.0 },
    { action: "MUTE",           label: "🔇 Mute" },
    { action: "UNMUTE",         label: "🔊 Unmute" },
    { action: "VOLUME_UP",      label: "🔊 Vol +",      param: null },
    { action: "VOLUME_DOWN",    label: "🔉 Vol −",      param: null },
    { action: "KEEP_VOLUME_UP",   label: "🔊 Keep Vol ↑" },
    { action: "KEEP_VOLUME_DOWN", label: "🔉 Keep Vol ↓" },
    { action: "SCROLL_DOWN",    label: "⬇ Scroll Down" },
    { action: "SCROLL_UP",      label: "⬆ Scroll Up" },
    { action: "SCROLL_TOP",     label: "⏫ Top" },
    { action: "SCROLL_BOTTOM",  label: "⏬ Bottom" },
    { action: "KEEP_SCROLL_UP",   label: "⬆ Keep Scroll ↑" },
    { action: "KEEP_SCROLL_DOWN", label: "⬇ Keep Scroll ↓" },
    { action: "SKIP_AD",        label: "⏭ Skip Ad" },
    { action: "FULLSCREEN",     label: "⛶ Fullscreen" },
    { action: "MINI_PLAYER",    label: "🪟 Mini Player" },
    { action: "THEATER_MODE",   label: "🖥 Theater" },
    { action: "DEFAULT_MODE",   label: "🖥 Default" },
    { action: "STOP_ACTION",    label: "⏹ Stop" }
  ];

  function injectOverlay() {
    if (document.getElementById("vaaniq-overlay")) return;

    const box = document.createElement("div");
    box.id = "vaaniq-overlay";
    box.innerHTML = `
      <div id="vaaniq-header">
        <div id="vaaniq-brand">
          <svg id="vaaniq-logo" viewBox="0 0 100 70" xmlns="http://www.w3.org/2000/svg" aria-label="Vaaniq logo">
            <defs>
              <linearGradient id="vaaniqLogoGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#c56cff"/>
                <stop offset="50%" stop-color="#8b5cf6"/>
                <stop offset="100%" stop-color="#38bdf8"/>
              </linearGradient>
            </defs>
            <path d="M8 10 L28 10 L50 50 L72 10 L92 10 L60 62 L40 62 Z" fill="url(#vaaniqLogoGradient)"/>
            <rect x="70" y="28" width="5" height="14" rx="2.5" fill="#8b5cf6"/>
            <rect x="79" y="21" width="5" height="28" rx="2.5" fill="#a78bfa"/>
            <rect x="88" y="27" width="5" height="16" rx="2.5" fill="#38bdf8"/>
          </svg>
          <span id="vaaniq-title">Vaaniq</span>
        </div>
        <span id="vaaniq-status" class="ready">ready</span>
        <span id="vaaniq-toggle" title="Minimize / expand">—</span>
      </div>
      <button id="vaaniq-mic-toggle">🎙 Start Listening</button>
      <div id="vaaniq-transcript"></div>
      <div id="vaaniq-buttons"></div>
    `;
    document.body.appendChild(box);

    // Floating pill (shown after 30s idle)
    const pill = document.createElement("div");
    pill.id = "vaaniq-pill";
    pill.title = "Vaaniq — click to open";
    pill.innerHTML = `
      <svg viewBox="0 0 100 70" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="vaaniqPillGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#c56cff"/>
            <stop offset="50%" stop-color="#8b5cf6"/>
            <stop offset="100%" stop-color="#38bdf8"/>
          </linearGradient>
        </defs>
        <path d="M8 10 L28 10 L50 50 L72 10 L92 10 L60 62 L40 62 Z" fill="url(#vaaniqPillGradient)"/>
        <rect x="70" y="28" width="5" height="14" rx="2.5" fill="#8b5cf6"/>
        <rect x="79" y="21" width="5" height="28" rx="2.5" fill="#a78bfa"/>
        <rect x="88" y="27" width="5" height="16" rx="2.5" fill="#38bdf8"/>
      </svg>
      <span class="vaaniq-pill-dot"></span>
    `;
    document.body.appendChild(pill);

    // Mic button
    box.querySelector("#vaaniq-mic-toggle").addEventListener("click", toggleMic);

    // Command buttons
    const btnContainer = box.querySelector("#vaaniq-buttons");
    COMMANDS.forEach((cmd) => {
      const btn = document.createElement("button");
      btn.className = "vaaniq-btn";
      btn.dataset.action = cmd.action;
      btn.textContent = cmd.label;
      btn.addEventListener("click", () => {
        markOverlayActivity();
        executeAction(cmd.action, cmd.param);
      });
      btnContainer.appendChild(btn);
    });

    // Minimize toggle (—)
    box.querySelector("#vaaniq-toggle").addEventListener("click", (e) => {
      e.stopPropagation();
      markOverlayActivity();
      box.classList.toggle("vaaniq-collapsed");
    });

    // When collapsed, clicking the logo/brand expands the panel again
    box.querySelector("#vaaniq-brand").addEventListener("click", () => {
      if (box.classList.contains("vaaniq-collapsed")) {
        box.classList.remove("vaaniq-collapsed");
        markOverlayActivity();
      }
    });

    // Activity on the overlay resets the 30s idle timer
    ["pointerdown", "mousemove", "wheel", "keydown", "touchstart"].forEach((ev) => {
      box.addEventListener(ev, markOverlayActivity, { passive: true });
    });

    // Click the pill → restore full panel
    pill.addEventListener("click", () => restoreOverlayFromPill());

    makeDraggable(box, box.querySelector("#vaaniq-header"));
  }

  function makeDraggable(box, handle) {
    let startX = 0, startY = 0, originLeft = 0, originTop = 0, dragging = false;

    function onDown(e) {
      const pt = e.touches ? e.touches[0] : e;
      dragging = true;
      startX = pt.clientX;
      startY = pt.clientY;
      const rect = box.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
      box.style.left = originLeft + "px";
      box.style.top = originTop + "px";
      box.style.right = "auto";
      markOverlayActivity();
      e.preventDefault();
    }

    function onMove(e) {
      if (!dragging) return;
      const pt = e.touches ? e.touches[0] : e;
      const dx = pt.clientX - startX;
      const dy = pt.clientY - startY;
      const maxLeft = window.innerWidth - box.offsetWidth - 4;
      const maxTop = window.innerHeight - box.offsetHeight - 4;
      box.style.left = Math.max(4, Math.min(maxLeft, originLeft + dx)) + "px";
      box.style.top = Math.max(4, Math.min(maxTop, originTop + dy)) + "px";
      markOverlayActivity();
    }

    function onUp() { dragging = false; }

    handle.addEventListener("mousedown", onDown);
    handle.addEventListener("touchstart", onDown, { passive: false });
    document.addEventListener("mousemove", onMove);
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("mouseup", onUp);
    document.addEventListener("touchend", onUp);
  }

  function showTranscript(text) {
    const el = document.getElementById("vaaniq-transcript");
    if (el) el.textContent = text;
  }

  function flashMic(active) {
    const el = document.getElementById("vaaniq-logo");
    if (el) el.classList.toggle("active", active);
    const status = document.getElementById("vaaniq-status");
    if (status) {
      status.classList.toggle("listening", !!active);
      status.classList.toggle("ready", !active);
    }
    const pill = document.getElementById("vaaniq-pill");
    if (pill) pill.classList.toggle("vaaniq-pill-listening", !!active);
  }

  function flashOverlayButton(action) {
    const btns = document.querySelectorAll(`.vaaniq-btn[data-action="${action}"]`);
    btns.forEach((btn) => {
      btn.classList.add("vaaniq-flash");
      setTimeout(() => btn.classList.remove("vaaniq-flash"), 300);
    });
  }
})();