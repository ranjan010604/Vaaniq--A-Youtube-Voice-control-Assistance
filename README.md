<!--
  README.md — Vaaniq Voice Control for YouTube
  Replace the image paths in /docs/screenshots/ with your own captures.
  Recommended screenshot size: 1280×800 (16:10) or 1600×900 (16:9).
-->

<div align="center">

<img src="docs/screenshots/vaaniq-logo.svg" alt="Vaaniq logo" width="120" height="84" />

# Vaaniq

**Voice control for YouTube — pure local, no backend, no cloud.**

Say it. Watch it. That's it.

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Extension-4285F4?logo=googlechrome&logoColor=white)](#installation)
[![Edge Add-ons](https://img.shields.io/badge/Edge-Add--on-0078D7?logo=microsoftedge&logoColor=white)](#installation)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-5A4BC0)](https://developer.chrome.com/docs/extensions/mv3/)
[![License: MIT](https://img.shields.io/badge/License-MIT-34C759.svg)](LICENSE)
[![No Telemetry](https://img.shields.io/badge/Telemetry-None-E8432F)](#privacy)

[Features](#features) · [Screenshots](#screenshots) · [Installation](#installation) · [Voice Commands](#voice-commands) · [Architecture](#architecture) · [Privacy](#privacy) · [License](#license)

</div>

---

## Overview

**Vaaniq** is a lightweight Chrome/Edge extension that lets you control YouTube entirely by voice. It listens continuously (once you click *Start Listening*), matches spoken phrases against a local command registry, and executes actions — play, pause, seek, mute, scroll, skip ads, switch layouts, and more — **without sending a single byte to any server**.

The voice engine uses the browser's built-in `SpeechRecognition` API. All command matching, all player control, and all UI rendering happen **locally in your tab**. There is no WebSocket, no analytics, no account, no sign-in.

> Built for people who watch YouTube while cooking, coding, driving (passenger 😄), or with accessibility needs — and want their hands free.

---

## Screenshots

> Drop your own captures into `docs/screenshots/` using the filenames below.

### 1. Full overlay on YouTube

<img src="docs/screenshots/overlay-full.png" alt="Vaaniq full overlay docked top-right on a YouTube video page" width="900" />

*The glass-morphism panel docked in the top-right corner. Drag it anywhere by the header.*

### 2. Listening state — live transcript

<img src="docs/screenshots/overlay-listening.png" alt="Vaaniq overlay showing a live voice transcript and glowing logo" width="900" />

*The logo pulses while the mic is live. The transcript shows exactly what Vaaniq heard.*

### 3. Minimized — logo only

<img src="docs/screenshots/overlay-minimized.png" alt="Vaaniq minimized to a single logo pill" width="900" />

*Click **—** to collapse to just the logo. Click the logo to expand again.*

### 4. Idle auto-hide — floating pill

<img src="docs/screenshots/overlay-pill.png" alt="Vaaniq floating pill after 30 seconds of inactivity" width="900" />

*After 30 seconds of no interaction, the panel fades into a floating pill. Voice commands keep working — the green dot means the mic is still live.*

### 5. Dark mode

<img src="docs/screenshots/overlay-dark.png" alt="Vaaniq overlay in dark mode" width="900" />

*Automatically follows your system theme, or force it with the `vaaniq-dark` class.*

### 6. Command flash feedback

<img src="docs/screenshots/overlay-flash.png" alt="Command button flashing purple after a voice command fires" width="900" />

*Every executed command flashes purple so you get instant visual confirmation.*

---

## Features

| | Feature | Description |
|---|---|---|
| 🎙️ | **Always-on listening** | One click starts continuous recognition. It auto-restarts if the browser cuts it off. |
| ⚡ | **Instant execution** | Commands fire the moment a known phrase appears — no wake word required after start. |
| 🧠 | **Smart parameters** | "Play lo-fi beats", "go to 3 minutes 20", "set speed 1.5" — parsed locally. |
| 🪟 | **Mini player / Theater / Default** | Switch YouTube layouts by voice. |
| ⏭️ | **Auto ad skip** | Detects `ad-showing` state and skips instantly, no waiting for the 5s button. |
| 🎨 | **Apple-style glass UI** | 40% translucent, backdrop-blur, soft reflections, responsive 6-button scroll grid. |
| 🌗 | **Auto dark mode** | Follows `prefers-color-scheme`, with manual `vaaniq-dark` override. |
| 📌 | **Draggable & collapsible** | Drag by the header. Collapse to just the logo. |
| 😴 | **30s idle auto-hide** | Panel fades into a floating pill after 30s of no interaction — voice keeps working. |
| 🔒 | **100% local** | No backend, no telemetry, no network calls. |

---

## Installation

### Option A — Load unpacked (developer)

1. Clone this repo:
   ```bash
   git clone https://github.com/your-org/vaaniq.git
   cd vaaniq