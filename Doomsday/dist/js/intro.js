(function () {
  "use strict";

  const save = window.DoomStorage.load();
  const params = new URLSearchParams(window.location.search);
  if (save.introSeen && params.get("replay") !== "1") {
    window.location.replace("index.html");
    return;
  }

  const video = document.getElementById("intro-video");
  const videoScreen = document.getElementById("video-screen");
  const videoStatus = document.getElementById("intro-video-status");
  const storyPanel = document.getElementById("story-panel");
  const rulesPanel = document.getElementById("rules-panel");
  const storyText = document.getElementById("story-text");
  const storyChapter = document.getElementById("story-chapter");
  const scene = document.getElementById("story-scene");
  const dots = document.getElementById("story-dots");
  const nextButton = document.getElementById("next-slide");
  const skipButton = document.getElementById("skip-intro");
  const continueButton = document.getElementById("start-adventure");
  const beginButton = document.getElementById("begin-game");
  const slides = [
    { scene: "sunrise", chapter: "01 / THE SILENCE", label: "A quiet village at sunrise", text: "One morning, the Blocklands woke beneath a dimming sky. The great beacon had gone dark, and color began to drain from every biome." },
    { scene: "mining", chapter: "02 / THE MAP", label: "A map discovered in the deep mine", text: "Beneath the old village, a builder found a living map. Five fading lands shimmered on its surface, waiting for someone brave enough to begin." },
    { scene: "castle", chapter: "03 / THE FIRST BLOCK", label: "A builder approaches the mountain keep", text: "The map revealed a secret: the beacon could only be rebuilt one small piece at a time. Every finished quest would restore a block of light." },
    { scene: "night", chapter: "04 / THE LONG NIGHT", label: "A campfire beneath a starry sky", text: "Some nights brought storms, and the road felt long. The builder made a steady plan, returned at dawn, and kept the campfire burning." },
    { scene: "crystal", chapter: "05 / THE BEACON", label: "A bright crystal beacon restored", text: "Day by day, the crystal beacon blazed again. Now the map is yours: choose your quests, build your streak, and bring the Blocklands back to life." }
  ];
  let demoTimer = null;
  let storyTimer = null;
  let slideIndex = 0;
  let typingToken = 0;

  function makeScene(type) {
    scene.className = `scene ${type}`;
    scene.replaceChildren();
    const slide = slides[slideIndex];
    scene.setAttribute("aria-label", slide.label);
    const blocks = type === "sunrise"
      ? ["sun", "cloud c1", "cloud c2", "hill one", "hill two", "ground", "builder", "portal", "spark s1", "spark s2"]
      : type === "mining"
        ? ["star s1", "star s2", "star s3", "block b1", "block b2", "block b3", "ground", "builder", "crystal-shape", "spark s1"]
        : type === "castle"
          ? ["sun", "cloud c1", "hill one", "hill two", "gate", "ground", "builder", "spark s1"]
          : type === "night"
            ? ["star s1", "star s2", "star s3", "moon", "ground", "builder", "campfire", "spark s1"]
            : ["star s1", "star s2", "star s3", "crystal-shape", "ground", "builder", "portal", "spark s1", "spark s2"];
    blocks.forEach((className) => {
      const item = document.createElement("span");
      item.className = className;
      scene.appendChild(item);
    });
  }

  function typeText(text) {
    window.clearInterval(storyTimer);
    const token = ++typingToken;
    storyText.textContent = "";
    let position = 0;
    storyTimer = window.setInterval(() => {
      if (token !== typingToken) return;
      storyText.textContent += text.charAt(position);
      position += 1;
      if (position >= text.length) window.clearInterval(storyTimer);
    }, 24);
  }

  function renderSlide() {
    const slide = slides[slideIndex];
    storyPanel.classList.remove("celebrate");
    void storyPanel.offsetWidth;
    storyPanel.classList.add("celebrate");
    makeScene(slide.scene);
    typeText(slide.text);
    storyChapter.textContent = slide.chapter;
    dots.replaceChildren();
    slides.forEach((item, index) => {
      const dot = document.createElement("span");
      dot.className = `story-dot${index === slideIndex ? " active" : ""}`;
      dot.setAttribute("aria-label", `Story slide ${index + 1}`);
      dots.appendChild(dot);
    });
    nextButton.classList.toggle("hidden", slideIndex === slides.length - 1);
    continueButton.classList.toggle("hidden", slideIndex !== slides.length - 1);
  }

  function showStory() {
    video.pause();
    videoScreen.classList.add("hidden");
    document.body.classList.remove("video-mode");
    document.body.classList.add("story-mode");
    storyPanel.classList.remove("hidden");
    window.DoomAudio.startMusic();
    renderSlide();
  }

  function showRules() {
    window.clearInterval(storyTimer);
    typingToken += 1;
    storyPanel.classList.add("hidden");
    document.body.classList.remove("story-mode");
    rulesPanel.classList.remove("hidden");
    rulesPanel.scrollIntoView({ behavior: "smooth", block: "center" });
    const demoXp = document.getElementById("demo-xp");
    const demoBar = document.getElementById("demo-bar");
    window.clearInterval(demoTimer);
    demoXp.textContent = "0";
    demoBar.style.width = "0%";
    let amount = 0;
    demoTimer = window.setInterval(() => {
      amount += 5;
      demoXp.textContent = String(amount);
      demoBar.style.width = `${Math.min(100, (amount / 60) * 100)}%`;
      if (amount >= 60) window.clearInterval(demoTimer);
    }, 45);
  }

  function beginGame() {
    window.DoomAudio.stopMusic();
    window.DoomStorage.update((data) => { data.introSeen = true; });
    window.location.href = "index.html";
  }

  video.addEventListener("ended", showStory);
  video.addEventListener("error", () => {
    videoStatus.textContent = "The intro video could not be played. Reload this page and try again.";
  });
  nextButton.addEventListener("click", () => {
    if (slideIndex < slides.length - 1) {
      slideIndex += 1;
      renderSlide();
    }
  });
  skipButton.addEventListener("click", showRules);
  continueButton.addEventListener("click", showRules);
  beginButton.addEventListener("click", beginGame);

}());
