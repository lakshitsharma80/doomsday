// Lightweight game effects and page-scoped background music.
(function () {
  "use strict";

  const AudioContext = window.AudioContext || window.webkitAudioContext;

  let context = null;
  let musicTrack = null;
  let musicPlaybackBlocked = false;
  let musicPlaybackFailed = false;
  let soundButton = null;
  let lastTypeSound = 0;
  const isIntroPage = document.body.dataset.page === "intro";
  let musicReady = !isIntroPage;
  let enabled = window.localStorage.getItem("doomsday-audio") !== "off";

  function getContext() {
    if (!AudioContext) return null;
    if (!context) context = new AudioContext();
    if (context.state === "suspended") context.resume();
    return context;
  }

  function tone(frequency, duration, type, volume, delay) {
    if (!enabled) return;
    const audio = getContext();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = audio.currentTime + (delay || 0);
    oscillator.type = type || "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume || 0.04, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function startMusic() {
    if (!musicTrack) return;
    musicReady = true;
    if (!enabled) return;
    let playback;
    try {
      playback = musicTrack.play();
    } catch (error) {
      musicPlaybackBlocked = error.name === "NotAllowedError";
      musicPlaybackFailed = !musicPlaybackBlocked;
      updateButton(soundButton);
      if (musicPlaybackFailed) console.error("Background music could not be played.", error);
      return;
    }
    return Promise.resolve(playback).then(() => {
      musicPlaybackBlocked = false;
      musicPlaybackFailed = false;
      updateButton(soundButton);
    }).catch((error) => {
      musicPlaybackBlocked = error.name === "NotAllowedError";
      musicPlaybackFailed = !musicPlaybackBlocked;
      updateButton(soundButton);
      if (musicPlaybackFailed) console.error("Background music could not be played.", error);
    });
  }

  function stopMusic() {
    if (musicTrack) {
      musicTrack.pause();
      musicTrack.currentTime = 0;
    }
  }

  function play(name) {
    if (!enabled) return;
    if (name === "xp") {
      tone(659.25, 0.18, "sine", 0.055);
      tone(880, 0.28, "triangle", 0.04, 0.09);
      tone(1174.66, 0.38, "sine", 0.03, 0.18);
    } else if (name === "level") {
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        tone(frequency, 0.65, "triangle", 0.045, index * 0.14);
      });
    } else {
      tone(440, 0.07, "square", 0.018);
    }
  }

  function updateButton(button) {
    if (!button) return;
    const label = !enabled
      ? "Sound: Off"
      : musicPlaybackBlocked
        ? "Music: Start"
        : musicPlaybackFailed
          ? "Music: Error"
          : "Sound: On";
    button.textContent = `♫ ${label}`;
    button.setAttribute("aria-pressed", String(
      enabled && !musicPlaybackBlocked && !musicPlaybackFailed
    ));
    button.setAttribute("aria-label", musicPlaybackBlocked
      ? "Start background music"
      : musicPlaybackFailed
        ? "Background music could not be played"
        : `Game sounds ${enabled ? "on" : "off"}`);
  }

  function ensureAudio() {
    getContext();
    if (enabled && musicTrack && musicReady) startMusic();
  }

  const header = document.querySelector(".site-header");
  if (header) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "audio-toggle";
    soundButton = button;
    updateButton(button);
    button.addEventListener("click", () => {
      if (enabled && musicTrack && (musicPlaybackBlocked || musicPlaybackFailed)) {
        ensureAudio();
        return;
      }
      enabled = !enabled;
      window.localStorage.setItem("doomsday-audio", enabled ? "on" : "off");
      if (enabled) {
        ensureAudio();
        play("click");
      } else {
        stopMusic();
      }
      updateButton(button);
    });
    header.appendChild(button);
  }

  if (["intro", "dashboard", "tasks"].includes(document.body.dataset.page)) {
    musicTrack = document.getElementById("background-music") || new Audio("back.mp3");
    musicTrack.loop = true;
    musicTrack.preload = "auto";
    updateButton(soundButton);
    if (musicReady) startMusic();
  }

  document.addEventListener("pointerdown", ensureAudio, { once: true });
  document.addEventListener("keydown", ensureAudio, { once: true });
  document.addEventListener("click", (event) => {
    if (event.target.closest("button, a") && !event.target.closest(".audio-toggle")) play("click");
  });
  document.addEventListener("keydown", (event) => {
    if (!event.key || event.key.length !== 1 || !event.target.matches("input, textarea")) return;
    const now = Date.now();
    if (now - lastTypeSound < 75) return;
    lastTypeSound = now;
    tone(740 + Math.random() * 180, 0.035, "square", 0.009);
  });

  window.DoomAudio = { play, startMusic, stopMusic };
}());
