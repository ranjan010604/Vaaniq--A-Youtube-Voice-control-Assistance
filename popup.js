// popup.js - Vaaniq Settings Popup

"use strict";

const FIELDS = ["wakeWord", "seekSeconds", "language"];

const DEFAULTS = {
  wakeWord: "hey vaaniq",
  seekSeconds: 10,
  language: "en-IN"
};

const COMMAND_CHEATSHEET = [
  { title: "🔍 Search YouTube", phrases: ["search lofi beats", "search cooking pasta", "find react tutorial"] },
  { title: "▶️ Play by Name", phrases: ["play lo-fi study mix", "play mrbeast latest", "play interstellar trailer"] },
  { title: "🪟 Mini Player", phrases: ["mini player", "minimize", "shrink the video"] },
  { title: "🖥 Theater Mode", phrases: ["theater", "wide mode", "cinema mode"] },
  { title: "🖥 Default Mode", phrases: ["default mode", "normal view"] },
  { title: "⬇ Scroll Down", phrases: ["scroll down", "page down", "go down"] },
  { title: "⬆ Scroll Up", phrases: ["scroll up", "page up", "go up"] },
  { title: "⬆ Top of Page", phrases: ["scroll to top", "go to top", "back to top"] },
  { title: "⬇ Bottom of Page", phrases: ["scroll to bottom", "go to bottom"] },
  { title: "⏪ Seek Backward", phrases: ["back", "rewind", "back 15", "rewind 30"] },
  { title: "⏩ Seek Forward", phrases: ["forward", "fast forward", "forward 20"] },
  { title: "⏯ Play / Pause", phrases: ["play", "resume", "pause", "stop"] },
  { title: "⏮ Previous Video", phrases: ["previous", "prev"] },
  { title: "⏭ Next Video", phrases: ["next", "skip"] },
  { title: "⚡ Playback Speed", phrases: ["speed 1.5", "speed 2", "speed 0.5"] },
  { title: "🔇 Mute / Unmute", phrases: ["mute", "unmute"] },
  { title: "🔊 Volume", phrases: ["volume up", "louder", "volume down", "quieter"] },
  { title: "🔄 Replay", phrases: ["replay", "start over", "from the beginning"] },
  { title: "⏭ End of Video", phrases: ["skip to the end", "go to the end"] },
  { title: "📺 Fullscreen", phrases: ["fullscreen", "full screen"] },
  { title: "🚫 Skip Ad", phrases: ["skip ad", "skip the ad"] }
];


/* -------------------------------------------------------
   Utility
------------------------------------------------------- */

function getElement(id) {
  return document.getElementById(id);
}

function setButtonState(button, { text, disabled, ok }) {
  if (!button) return;
  if (text !== undefined) button.textContent = text;
  if (disabled !== undefined) button.disabled = disabled;
  button.classList.toggle("ok", Boolean(ok));
}

function resetButtonLater(button, delay = 1200) {
  setTimeout(() => {
    setButtonState(button, { text: "Save Settings", disabled: false, ok: false });
  }, delay);
}


/* -------------------------------------------------------
   Command Cheatsheet
------------------------------------------------------- */

function renderCheatsheet() {
  const list = getElement("cmdList");
  if (!list) {
    console.warn("Vaaniq: #cmdList not found in popup.html");
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const group of COMMAND_CHEATSHEET) {
    const wrap = document.createElement("div");
    wrap.className = "cmd-group";

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = group.title;

    const phrases = document.createElement("div");
    phrases.className = "phrases";

    group.phrases.forEach((phrase, index) => {
      const code = document.createElement("code");
      code.textContent = phrase;
      phrases.appendChild(code);

      if (index < group.phrases.length - 1) {
        phrases.appendChild(document.createTextNode("  ·  "));
      }
    });

    wrap.appendChild(title);
    wrap.appendChild(phrases);
    fragment.appendChild(wrap);
  }

  list.replaceChildren(fragment);

  // Update the command count badge
  const countBadge = getElement("commandCount");
  if (countBadge) {
    const total = COMMAND_CHEATSHEET.reduce((sum, g) => sum + g.phrases.length, 0);
    countBadge.textContent = `${total} phrases`;
  }
}


/* -------------------------------------------------------
   Load Settings
------------------------------------------------------- */

function loadSettings() {
  chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (settings) => {
    if (chrome.runtime.lastError) {
      console.warn("Vaaniq: Unable to load settings:", chrome.runtime.lastError.message);
      applyDefaults();
      return;
    }

    if (!settings || typeof settings !== "object") {
      console.warn("Vaaniq: No settings received, applying defaults.");
      applyDefaults();
      return;
    }

    for (const key of FIELDS) {
      const element = getElement(key);
      if (!element) {
        console.warn(`Vaaniq: #${key} not found in popup.html`);
        continue;
      }

      const value = settings[key];
      element.value = value !== undefined && value !== null ? value : DEFAULTS[key];
    }
  });
}

function applyDefaults() {
  for (const key of FIELDS) {
    const element = getElement(key);
    if (element) element.value = DEFAULTS[key];
  }
}


/* -------------------------------------------------------
   Collect Settings
------------------------------------------------------- */

function collectSettings() {
  const settings = {};

  for (const key of FIELDS) {
    const element = getElement(key);
    if (!element) {
      console.warn(`Vaaniq: #${key} not found in popup.html`);
      continue;
    }

    if (key === "seekSeconds") {
      let seconds = Number(element.value);
      if (!Number.isFinite(seconds)) seconds = DEFAULTS.seekSeconds;
      settings[key] = Math.min(600, Math.max(1, Math.round(seconds)));
    } else if (key === "wakeWord") {
      settings[key] = element.value.trim() || DEFAULTS.wakeWord;
    } else if (key === "language") {
      settings[key] = element.value || DEFAULTS.language;
    } else {
      settings[key] = element.value.trim();
    }
  }

  return settings;
}


/* -------------------------------------------------------
   Save Settings
------------------------------------------------------- */

function saveSettings() {
  const button = getElement("save");
  if (!button) {
    console.error("Vaaniq: #save button not found in popup.html");
    return;
  }

  const settings = collectSettings();

  setButtonState(button, { text: "Saving…", disabled: true, ok: false });

  chrome.runtime.sendMessage({ type: "SAVE_SETTINGS", settings }, (response) => {
    if (chrome.runtime.lastError) {
      console.error("Vaaniq: Save failed:", chrome.runtime.lastError.message);
      setButtonState(button, { text: "Save failed", disabled: false, ok: false });
      resetButtonLater(button);
      return;
    }

    if (!response || response.ok !== true) {
      console.error("Vaaniq: Background script rejected settings.");
      setButtonState(button, { text: "Save failed", disabled: false, ok: false });
      resetButtonLater(button);
      return;
    }

    setButtonState(button, { text: "Saved ✓", disabled: false, ok: true });
    resetButtonLater(button);
  });
}


/* -------------------------------------------------------
   Initialize Popup
------------------------------------------------------- */

document.addEventListener("DOMContentLoaded", () => {
  const saveButton = getElement("save");

  if (!saveButton) {
    console.error("Vaaniq: Save button (#save) is missing.");
    return;
  }

  renderCheatsheet();
  loadSettings();

  saveButton.addEventListener("click", saveSettings);

  // Enter key saves from any input field
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.target.matches("button")) {
      e.preventDefault();
      saveSettings();
    }
  });
});