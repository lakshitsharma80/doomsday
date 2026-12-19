// Small glowing squares drift upward behind the game pages.
(function () {
  "use strict";

  const layer = document.querySelector(".particle-layer");
  if (!layer) return;

  for (let index = 0; index < 24; index += 1) {
    const particle = document.createElement("span");
    particle.className = "particle";
    particle.style.left = `${Math.random() * 100}%`;
    particle.style.animationDuration = `${8 + Math.random() * 12}s`;
    particle.style.animationDelay = `${Math.random() * -18}s`;
    particle.style.opacity = `${0.2 + Math.random() * 0.55}`;
    layer.appendChild(particle);
  }
}());
