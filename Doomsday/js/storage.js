// This file is the only place that reads or writes the game's saved data.
(function () {
  "use strict";

  const STORAGE_KEY = "doomsday-save-v1";

  function makeEmptySave() {
    return {
      taskPlanVersion: 2,
      introSeen: false,
      player: null,
      level: 1,
      totalXP: 0,
      levelXP: 0,
      gameComplete: false,
      started: false,
      gameOver: false,
      levelComplete: false,
      days: [],
      history: []
    };
  }

  // Step 1: look up the one saved string in the browser's localStorage.
  // Step 2: JSON.parse turns that string back into a JavaScript object.
  // Step 3: if there is no save yet, start with a clean game object.
  function load() {
    const savedText = window.localStorage.getItem(STORAGE_KEY);
    if (!savedText) return makeEmptySave();

    try {
      const saved = JSON.parse(savedText);
      const data = Object.assign(makeEmptySave(), saved);
      if (saved.taskPlanVersion !== 2) {
        const requiredTasks = data.level + 3;
        const completedDays = [];
        let currentDay = null;
        (Array.isArray(data.days) ? data.days : []).forEach((day) => {
          const tasks = Array.isArray(day.tasks) ? day.tasks.slice(0, requiredTasks) : [];
          const migratedDay = Object.assign({}, day, { tasks });
          if (currentDay) return;
          if (tasks.length === requiredTasks && tasks.every((task) => task.done)) {
            completedDays.push(migratedDay);
          } else {
            currentDay = migratedDay;
          }
        });
        data.days = currentDay ? completedDays.concat(currentDay) : completedDays;
        data.taskPlanVersion = 2;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      }
      return data;
    } catch (error) {
      console.error("Could not read the Doomsday save.", error);
      return makeEmptySave();
    }
  }

  // Step 1: JSON.stringify changes the object into text because localStorage
  // can store strings, not JavaScript objects.
  // Step 2: setItem stores that text under our fixed key. The browser keeps it
  // after refreshes and after it is closed, until the user clears site data.
  function save(data) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return data;
  }

  function update(callback) {
    const data = load();
    callback(data);
    return save(data);
  }

  function clear() {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }

  window.DoomStorage = { load, save, update, clear, makeEmptySave };

  const navigation = document.querySelector(".site-nav");
  if (navigation) {
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "site-reset-btn";
    deleteButton.textContent = "Delete all data";
    deleteButton.addEventListener("click", () => {
      const confirmed = window.confirm("Delete all Doomsday data saved in this browser? This cannot be undone.");
      if (!confirmed) return;
      clear();
      window.location.replace("intro.html");
    });
    navigation.appendChild(deleteButton);
  }
}());
