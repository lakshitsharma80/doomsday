// Shared game rules and page behavior for registration, tasks, checklist,
// dashboard, and level history.
(function () {
  "use strict";

  const STORE = window.DoomStorage;
  const FINAL_LEVEL = 5;
  const FINAL_REWARD_CREDITS = 250;
  const daysPerLevel = 7;
  const tasksPerDay = (level) => level + 3;
  const localDateKey = (date) => {
    const localDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, "0")}-${String(localDate.getDate()).padStart(2, "0")}`;
  };
  const todayKey = () => localDateKey(new Date());
  const makeId = () => window.crypto && window.crypto.randomUUID
    ? window.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const page = document.body.dataset.page;

  if (page !== "intro") {
    const save = STORE.load();
    const completedFinalLevel = save.history.some((entry) => entry.level >= FINAL_LEVEL);
    if (save.level > FINAL_LEVEL || completedFinalLevel) {
      save.level = FINAL_LEVEL;
      save.gameComplete = true;
      save.levelComplete = true;
      const finalEntry = save.history.find((entry) => entry.level === FINAL_LEVEL);
      if (finalEntry) finalEntry.rewardCredits = FINAL_REWARD_CREDITS;
      STORE.save(save);
    }
    if (!save.introSeen) {
      window.location.replace("intro.html");
      return;
    }
  }

  function dayDeadline(day) {
    const dates = (day.tasks || []).map((task) => task.date).filter(Boolean).sort();
    return dates.length ? dates[dates.length - 1] : "";
  }

  async function readApiJson(response, action) {
    const body = await response.text();
    let result;
    try {
      result = JSON.parse(body);
    } catch {
      if (response.status === 403 || /^forbidden\.?$/i.test(body.trim())) {
        throw new Error("The verification API returned Forbidden. Run `node server.cjs` from the project folder, then open http://127.0.0.1:3000.");
      }
      throw new Error(`The verification API returned a non-JSON response (HTTP ${response.status}). Run \`node server.cjs\` from the project folder and open http://127.0.0.1:3000.`);
    }
    if (!response.ok) throw new Error(result.error || `${action} failed.`);
    return result;
  }

  // On each page load, compare today's local calendar date with the saved
  // deadline (the latest task date in that day) for each unfinished day. If a browser was closed and reopened
  // later, this check still runs: a missed deadline becomes Game Over. A day
  // is complete only when all tasks for the current level are marked done.
  function checkDayDates(data) {
    if (!data.started || data.gameOver) return false;
    const today = todayKey();
    const missed = data.days.some((day) => {
      const deadline = dayDeadline(day);
      const allDone = isDayComplete(day, data.level);
      return deadline && deadline < today && !allDone;
    });
    data.lastCheckedDate = today;
    if (missed) data.gameOver = true;
    return missed;
  }

  function isDayComplete(day, level) {
    return day.tasks.length === tasksPerDay(level) && day.tasks.every((task) => task.done);
  }

  function finishLevel(data) {
    if (data.days.length !== daysPerLevel
      || !data.days.every((day) => isDayComplete(day, data.level))
      || data.levelComplete) return;
    data.history.push({
      level: data.level,
      xp: data.levelXP,
      completedAt: todayKey(),
      rewardCredits: data.level === FINAL_LEVEL ? FINAL_REWARD_CREDITS : 0
    });
    data.gameComplete = data.level === FINAL_LEVEL;
    if (!data.gameComplete) data.level += 1;
    data.levelXP = 0;
    data.days = [];
    data.started = false;
    data.levelComplete = true;
  }

  function findCurrentDay(data) {
    return data.days.findIndex((day) => !isDayComplete(day, data.level));
  }

  function pageLink(name, label) {
    const link = document.createElement("a");
    link.href = name;
    link.textContent = label;
    if (window.location.pathname.toLowerCase().endsWith(name)) link.setAttribute("aria-current", "page");
    return link;
  }

  function button(label, className, handler) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className || "pixel-btn";
    element.textContent = label;
    if (handler) element.addEventListener("click", handler);
    return element;
  }

  function taskRow(task, dayIndex, taskIndex, editable) {
    const row = document.createElement("div");
    row.className = "task-row";
    row.dataset.day = String(dayIndex);
    row.dataset.task = String(taskIndex);
    const assignedDate = editable ? todayKey() : task.date || todayKey();
    row.innerHTML = `<div class="task-name-field"><label>Task title</label><input data-field="title" maxlength="80" placeholder="e.g. Review chapter 1" value="${escapeAttribute(task.title || "")}" ${editable ? "" : "disabled"}></div>
      <div><label>Assigned date</label><input data-field="date" type="date" value="${escapeAttribute(assignedDate)}" disabled></div>
      <div><label>Duration</label><input data-field="duration" maxlength="30" placeholder="30 minutes" value="${escapeAttribute(task.duration || "")}" ${editable ? "" : "disabled"}></div>
      ${editable ? '<button type="button" class="pixel-btn danger remove-task" aria-label="Remove task">Remove</button>' : ""}`;
    return row;
  }

  function escapeAttribute(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function createDayBlock(day, dayIndex, editable, taskLimit) {
    const section = document.createElement("section");
    section.className = "day-block";
    section.dataset.day = String(dayIndex);
    const heading = document.createElement("div");
    heading.className = "day-heading";
    const title = document.createElement("h3");
    title.textContent = `DAY ${dayIndex + 1}`;
    const count = document.createElement("p");
    count.className = "task-count";
    count.textContent = `${day.tasks.length}/${taskLimit} tasks`;
    heading.append(title, count);
    section.appendChild(heading);
    const list = document.createElement("div");
    list.className = "day-tasks";
    day.tasks.forEach((task, taskIndex) => list.appendChild(taskRow(task, dayIndex, taskIndex, editable)));
    section.appendChild(list);
    if (editable) {
      section.appendChild(button("Add task", "pixel-btn secondary add-task"));
      section.querySelector(".add-task").dataset.day = String(dayIndex);
    }
    return section;
  }

  function saveRowsFromForm(container, data) {
    const section = container.querySelector(".day-block");
    if (!section) return;
    const dayIndex = Number(section.dataset.day);
    const oldTasks = data.days[dayIndex].tasks;
    const rows = Array.from(section.querySelectorAll(".task-row"));
    data.days[dayIndex].tasks = rows.map((row) => {
      const old = oldTasks[Number(row.dataset.task)] || {};
      return {
        id: old.id || makeId(),
        title: row.querySelector('[data-field="title"]').value.trim(),
        date: todayKey(),
        duration: row.querySelector('[data-field="duration"]').value.trim(),
        done: Boolean(old.done)
      };
    });
  }

  function createDay(level) {
    return {
      tasks: Array.from({ length: tasksPerDay(level) }, () => ({
        id: makeId(), title: "", date: todayKey(), duration: "", done: false
      }))
    };
  }

  function renderRegister() {
    const data = STORE.load();
    const form = document.getElementById("register-form");
    const daysHost = document.getElementById("register-days");
    if (data.gameComplete) {
      document.getElementById("registration-lock").classList.remove("hidden");
      document.getElementById("registration-lock").querySelector("h2").textContent = "Adventure complete!";
      document.getElementById("registration-lock").querySelector("p").textContent = "You conquered all 5 levels and earned 250 credits. Thank you for playing!";
      form.classList.add("hidden");
      return;
    }
    if (data.started) {
      document.getElementById("registration-lock").classList.remove("hidden");
      form.classList.add("hidden");
      return;
    }
    let dayIndex = findCurrentDay(data);
    if (dayIndex < 0) dayIndex = data.days.length;
    if (!data.days[dayIndex]) {
      data.days.push(createDay(data.level));
      STORE.save(data);
    }
    document.getElementById("register-level").textContent = String(data.level);
    document.getElementById("player-name").value = data.player ? data.player.name : "";
    document.getElementById("player-class").value = data.player ? data.player.className : "";
    document.getElementById("register-day").textContent = `Tasks for Day ${dayIndex + 1} of ${daysPerLevel}`;
    document.getElementById("register-progress").textContent = `Register today's ${tasksPerDay(data.level)} tasks for Day ${dayIndex + 1}. After you complete them, you can register the next day.`;
    daysHost.replaceChildren();
    daysHost.appendChild(createDayBlock(data.days[dayIndex], dayIndex, true, tasksPerDay(data.level)));

    if (!daysHost.dataset.editBound) {
      daysHost.addEventListener("input", () => {
        const latest = STORE.load();
        saveRowsFromForm(daysHost, latest);
        STORE.save(latest);
        updateCounts(daysHost, tasksPerDay(latest.level));
      });
      daysHost.addEventListener("click", (event) => {
        const remove = event.target.closest(".remove-task");
        const add = event.target.closest(".add-task");
        if (!remove && !add) return;
        const control = remove || add;
        const dayBlock = control.closest(".day-block");
        const dayIndex = Number(dayBlock.dataset.day);
        const latest = STORE.load();
        saveRowsFromForm(daysHost, latest);
        if (remove) {
          latest.days[dayIndex].tasks.splice(Number(remove.closest(".task-row").dataset.task), 1);
        } else if (latest.days[dayIndex].tasks.length < tasksPerDay(latest.level)) {
          latest.days[dayIndex].tasks.push({ id: makeId(), title: "", date: todayKey(), duration: "", done: false });
        }
        STORE.save(latest);
        renderRegister();
      });
      daysHost.dataset.editBound = "true";
    }
    if (!form.dataset.submitBound) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const latest = STORE.load();
        saveRowsFromForm(daysHost, latest);
        const name = document.getElementById("player-name").value.trim();
        const className = document.getElementById("player-class").value.trim();
        const dayIndex = Number(daysHost.querySelector(".day-block").dataset.day);
        const day = latest.days[dayIndex];
        const tasksValid = day.tasks.length === tasksPerDay(latest.level)
          && day.tasks.every((task) => task.title && task.date && task.duration);
        const message = document.getElementById("register-message");
        if (!name || !className) {
          message.textContent = "Enter your name and class before starting.";
          message.className = "error";
          return;
        }
        if (!tasksValid) {
          message.textContent = `Day ${dayIndex + 1} needs exactly ${tasksPerDay(latest.level)} tasks with a title, date, and duration.`;
          message.className = "error";
          STORE.save(latest);
          updateCounts(daysHost, tasksPerDay(latest.level));
          return;
        }
        latest.player = { name, className };
        latest.started = true;
        latest.gameOver = false;
        latest.levelComplete = false;
        latest.levelXP = 0;
        latest.lastCheckedDate = todayKey();
        day.tasks.forEach((task) => {
          task.done = false;
          task.xpAwarded = false;
        });
        STORE.save(latest);
        window.location.href = "dashboard.html";
      });
      form.dataset.submitBound = "true";
    }
    updateCounts(daysHost, tasksPerDay(data.level));
  }

  function updateCounts(container, taskLimit) {
    container.querySelectorAll(".day-block").forEach((section) => {
      const count = section.querySelector(".task-count");
      count.textContent = `${section.querySelectorAll(".task-row").length}/${taskLimit} tasks`;
    });
  }

  function renderTasks() {
    let data = STORE.load();
    checkDayDates(data);
    STORE.save(data);
    const host = document.getElementById("all-days");
    if (!data.days.length) {
      document.getElementById("tasks-message").textContent = data.gameComplete
        ? "You completed all 5 levels. Visit Level History to claim your 250-credit reward."
        : "Register today's tasks to begin your level.";
      return;
    }
    if (data.started) {
      document.getElementById("tasks-message").textContent = data.gameOver
        ? "This run is over. Restart from the Checklist page to edit your plan."
        : "Your plan is locked while the level is in progress.";
    } else {
      document.getElementById("tasks-message").textContent = "Your registered days are shown below. Register the next day from the Register page.";
    }
    host.replaceChildren();
    data.days.forEach((day, index) => {
      const block = createDayBlock(day, index, false, tasksPerDay(data.level));
      host.appendChild(block);
    });
  }

  function renderDashboard() {
    let data = STORE.load();
    checkDayDates(data);
    STORE.save(data);
    const name = data.player ? data.player.name : "New explorer";
    const completeDays = data.days.filter((day) => isDayComplete(day, data.level)).length;
    const currentDay = Math.min(daysPerLevel, Math.max(1, findCurrentDay(data) + 1));
    const doneCount = data.days.reduce((total, day) => total + day.tasks.filter((task) => task.done).length, 0);
    const totalTasks = daysPerLevel * tasksPerDay(data.level);
    document.getElementById("dashboard-name").textContent = name;
    document.getElementById("dashboard-class").textContent = data.player ? data.player.className : "Not registered";
    document.getElementById("dashboard-level").textContent = String(data.level);
    document.getElementById("dashboard-level-stat").textContent = String(data.level);
    document.getElementById("dashboard-xp").textContent = String(data.totalXP);
    document.getElementById("dashboard-days").textContent = `${completeDays} / ${daysPerLevel}`;
    document.getElementById("dashboard-current-day").textContent = data.started ? `${currentDay} / ${daysPerLevel}` : "Not started";
    document.getElementById("level-xp").textContent = `${data.levelXP} XP`;
    const percent = totalTasks ? Math.round((doneCount / totalTasks) * 100) : 0;
    document.getElementById("level-progress").style.width = `${percent}%`;
    document.getElementById("level-progress").setAttribute("aria-valuenow", String(percent));
    document.getElementById("progress-caption").textContent = `${percent}% of this level's tasks complete`;
    const message = document.getElementById("dashboard-status");
    if (data.gameComplete) message.textContent = "You completed all 5 levels! Your 250-credit reward is waiting in Level History.";
    else if (data.gameOver) message.textContent = "Game over: a day deadline passed with unfinished tasks. Restart from Checklist to try again.";
    else if (data.levelComplete) message.textContent = `Level ${data.level - 1} cleared! Register again to start Level ${data.level}.`;
    else if (!data.started) message.textContent = `Register tasks for Day ${currentDay} of ${daysPerLevel} to continue.`;
    else message.textContent = "Keep your daily streak alive. Every task is worth 15 XP.";

  }

  function renderChecklist() {
    let data = STORE.load();
    checkDayDates(data);
    STORE.save(data);
    const checklistDialog = document.getElementById("checklist-dialog");
    const dialogTitle = document.getElementById("checklist-dialog-title");
    const dialogMessage = document.getElementById("checklist-dialog-message");
    const showChecklistError = (message, title = "Mission alert") => {
      if (!checklistDialog || !dialogTitle || !dialogMessage || !message) return;
      dialogTitle.textContent = title;
      dialogMessage.textContent = message;
      if (!checklistDialog.open) checklistDialog.showModal();
    };
    document.getElementById("checklist-dialog-close")?.addEventListener("click", () => checklistDialog?.close());
    const gameOver = document.getElementById("game-over");
    const checklist = document.getElementById("checklist-content");
    if (data.gameOver) {
      gameOver.classList.remove("hidden");
      checklist.classList.add("hidden");
      document.getElementById("restart-game").addEventListener("click", () => {
        const latest = STORE.load();
        latest.started = false;
        latest.gameOver = false;
        latest.levelComplete = false;
        latest.levelXP = 0;
        latest.lastCheckedDate = null;
        latest.days.forEach((day) => day.tasks.forEach((task) => {
          task.done = false;
          task.xpAwarded = false;
        }));
        STORE.save(latest);
        window.location.href = "index.html";
      });
      return;
    }
    if (data.gameComplete) {
      document.getElementById("checklist-message").textContent = "You completed all 5 levels. Visit Level History to claim your 250-credit reward.";
      checklist.classList.add("hidden");
      return;
    }
    if (!data.started) {
      document.getElementById("checklist-message").textContent = "Start a registered level before using today's checklist.";
      checklist.classList.add("hidden");
      return;
    }
    if (data.levelComplete) {
      document.getElementById("checklist-message").textContent = "This level is complete. Visit Level History, then register for your next level.";
      checklist.classList.add("hidden");
      return;
    }
    const dayIndex = findCurrentDay(data);
    if (dayIndex < 0) {
      finishLevel(data);
      STORE.save(data);
      window.location.reload();
      return;
    }
    const day = data.days[dayIndex];
    document.getElementById("checklist-day").textContent = `DAY ${dayIndex + 1}`;
    document.getElementById("checklist-date").textContent = `Today's date: ${todayKey()} · Scheduled day ends: ${dayDeadline(day) || "not set"}`;
    document.getElementById("today-tasks").replaceChildren();
    const imageAsDataUrl = (file) => new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("Choose an image file."));
        return;
      }
      if (file.size > 10_000_000) {
        reject(new Error("Choose a photo smaller than 10 MB."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("The selected image could not be read."));
      reader.onload = () => {
        const originalImage = reader.result;
        const image = new Image();
        image.onerror = () => reject(new Error("The selected image could not be processed."));
        image.onload = () => {
          const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve({
            image: canvas.toDataURL("image/jpeg", 0.78),
            originalImage,
            photoFileDetails: {
              fileName: file.name,
              sizeBytes: file.size,
              lastModified: file.lastModified,
              lastModifiedDate: localDateKey(new Date(file.lastModified)),
              width: image.naturalWidth,
              height: image.naturalHeight
            }
          });
        };
        image.src = originalImage;
      };
      reader.readAsDataURL(file);
    });
    day.tasks.forEach((task, index) => {
      const item = document.createElement("li");
      item.className = `task-item${task.done ? " done" : ""}`;
      const evidence = document.createElement("div");
      evidence.className = "task-evidence";
      const evidenceStatus = document.createElement("p");
      evidenceStatus.className = "task-evidence-status";
      evidenceStatus.setAttribute("role", "status");
      const evidenceHint = document.createElement("p");
      evidenceHint.className = "task-evidence-status";
      evidenceHint.textContent = "AI reads the clock in each photo for duration. Each selected file's modified date must match the assigned task date.";
      const studyClock = document.createElement("div");
      studyClock.className = "study-clock";
      const clockLabel = document.createElement("span");
      clockLabel.className = "study-clock-label";
      const clockTime = document.createElement("strong");
      clockTime.className = "study-clock-time";
      const studyTimeSummary = document.createElement("span");
      studyTimeSummary.className = "study-time-summary";
      studyClock.append(clockLabel, clockTime, studyTimeSummary);
      const verificationReport = document.createElement("section");
      verificationReport.className = "verification-report";
      verificationReport.hidden = true;
      const verificationDetails = document.createElement("details");
      verificationDetails.className = "verification-details";
      verificationDetails.hidden = true;
      const verificationSummary = document.createElement("summary");
      const verificationSummaryTitle = document.createElement("strong");
      verificationSummaryTitle.className = "verification-summary-title";
      verificationSummaryTitle.textContent = "AI photo & clock review";
      const verificationSummaryStatus = document.createElement("span");
      verificationSummaryStatus.className = "verification-summary-status";
      verificationSummary.append(verificationSummaryTitle, verificationSummaryStatus);
      verificationDetails.append(verificationSummary, verificationReport);
      const startInput = document.createElement("input");
      startInput.type = "file";
      startInput.accept = "image/png,image/jpeg,image/webp";
      startInput.setAttribute("aria-label", `Start photo showing the beginning of ${task.title}`);
      const finishInput = document.createElement("input");
      finishInput.type = "file";
      finishInput.accept = "image/png,image/jpeg,image/webp";
      finishInput.setAttribute("aria-label", `Finish photo showing completed work for ${task.title}`);
      const startLabel = document.createElement("label");
      startLabel.append("Start photo (show the task beginning and a readable clock): ", startInput);
      const finishLabel = document.createElement("label");
      finishLabel.append("Finish photo (show completed work and a readable clock): ", finishInput);
      const verifyButton = document.createElement("button");
      verifyButton.type = "button";
      verifyButton.className = "pixel-btn";
      verifyButton.textContent = "Verify finish photo";
      const studyQuiz = document.createElement("div");
      studyQuiz.className = "task-quiz";
      studyQuiz.hidden = true;
      const quizHeading = document.createElement("h4");
      quizHeading.textContent = "STUDY CHECK";
      const quizQuestionsContainer = document.createElement("div");
      quizQuestionsContainer.className = "task-quiz-questions";
      const quizStatus = document.createElement("p");
      quizStatus.className = "task-evidence-status";
      quizStatus.setAttribute("role", "status");
      const quizSubmitButton = document.createElement("button");
      quizSubmitButton.type = "button";
      quizSubmitButton.className = "pixel-btn";
      quizSubmitButton.textContent = "Submit answers";
      studyQuiz.append(quizHeading, quizQuestionsContainer, quizStatus, quizSubmitButton);
      const startPhotoKey = `task-start-photo-${task.id}`;
      const startTimeKey = `task-start-time-${task.id}`;
      const startTokenKey = `task-start-token-${task.id}`;
      let startImage = sessionStorage.getItem(startPhotoKey);
      let startSessionToken = sessionStorage.getItem(startTokenKey);
      let finishSessionToken = null;
      if (!startImage || !startSessionToken) {
        startImage = null;
        sessionStorage.removeItem(startPhotoKey);
        sessionStorage.removeItem(startTokenKey);
      }
      let finishImage = null;
      let finishOriginalImage = null;
      let finishPhotoFileDetails = null;
      let quizQuestions = [];
      const verification = task.verification || {};
      let isVerified = Boolean(verification.verified);
      let isDone = Boolean(task.done);
      const displayVerificationReport = (result) => {
        const analysis = result.imageAnalysis;
        const checks = Array.isArray(result.checklist) ? result.checklist : [];
        const captureDates = result.photoCaptureDates;
        const fileDetails = result.photoFileDetails;
        if (!analysis && !checks.length && !captureDates && !fileDetails) return;
        const hasUnverifiedCheck = checks.some((check) => check.status === "not verified");
        const hasReviewCheck = checks.some((check) => check.status === "needs review");
        const summaryStatus = result.terminated || hasUnverifiedCheck
          ? "ACTION REQUIRED"
          : hasReviewCheck
            ? "REVIEW NEEDED"
            : result.studyQuizRequired
              ? "EVIDENCE CLEARED"
              : result.verified
                ? "VERIFIED"
                : "REPORT READY";
        verificationSummaryStatus.textContent = summaryStatus;
        verificationDetails.classList.toggle("verification-attention", summaryStatus === "ACTION REQUIRED" || summaryStatus === "REVIEW NEEDED");
        verificationDetails.hidden = false;
        verificationDetails.open = false;
        verificationReport.replaceChildren();
        const heading = document.createElement("h4");
        heading.textContent = "PHOTO & CLOCK VERIFICATION";
        const list = document.createElement("ul");
        list.className = "verification-checks";
        checks.forEach((check) => {
          const entry = document.createElement("li");
          entry.className = `verification-check verification-${check.status.replace(/\s+/g, "-")}`;
          const title = document.createElement("strong");
          title.textContent = `${check.label}: ${check.status}`;
          const explanation = document.createElement("p");
          explanation.textContent = check.explanation;
          entry.append(title, explanation);
          list.append(entry);
        });
        verificationReport.append(heading, list);
        if (fileDetails) {
          const fileSection = document.createElement("div");
          fileSection.className = "verification-image";
          const fileHeading = document.createElement("h5");
          fileHeading.textContent = "Photo file details";
          fileSection.append(fileHeading);
          [["Start photo", fileDetails.start], ["Finish photo", fileDetails.finish]].forEach(([label, details]) => {
            if (!details) return;
            const entry = document.createElement("p");
            const parts = [];
            if (details.fileName) parts.push(`File: ${details.fileName}`);
            if (Number.isSafeInteger(details.sizeBytes)) parts.push(`Size: ${(details.sizeBytes / 1024).toFixed(1)} KB`);
            if (details.width && details.height) parts.push(`Dimensions: ${details.width} × ${details.height}`);
            if (details.lastModified) parts.push(`File modified: ${new Date(details.lastModified).toLocaleString()}`);
            if (details.orientation) parts.push(`EXIF orientation: ${details.orientation}`);
            entry.textContent = `${label}: ${parts.join(" · ") || "No file details available."}`;
            fileSection.append(entry);
          });
          const note = document.createElement("p");
          note.textContent = "The selected file's last-modified date is used for the assigned-task date check; it does not prove when the photo was taken.";
          fileSection.append(note);
          verificationReport.append(fileSection);
        }
        if (captureDates) {
          const captureDateSection = document.createElement("div");
          captureDateSection.className = "verification-image";
          const captureDateHeading = document.createElement("h5");
          captureDateHeading.textContent = "Dates from selected photo file details";
          captureDateSection.append(captureDateHeading);
          const fileDate = (details) => {
            if (details?.lastModifiedDate) return details.lastModifiedDate;
            const timestamp = typeof details?.lastModified === "number"
              ? details.lastModified
              : typeof details?.lastModified === "string"
                ? Date.parse(details.lastModified)
                : NaN;
            return Number.isFinite(timestamp) ? localDateKey(new Date(timestamp)) : null;
          };
          const appendCaptureDate = (label, date) => {
            const entry = document.createElement("p");
            entry.textContent = `${label}: ${date || "Unavailable; the selected file does not have a usable last-modified date."}`;
            captureDateSection.append(entry);
          };
          appendCaptureDate("Start photo", captureDates.start || fileDate(fileDetails?.start));
          if ("finish" in captureDates) {
            appendCaptureDate("Finish photo", captureDates.finish || fileDate(fileDetails?.finish));
          }
          verificationReport.append(captureDateSection);
        }
        [["Start photo", analysis?.start], ["Finish photo", analysis?.finish]].forEach(([titleText, image]) => {
          if (!image) return;
          const section = document.createElement("div");
          section.className = "verification-image";
          const title = document.createElement("h5");
          title.textContent = titleText;
          const summary = document.createElement("p");
          summary.textContent = `Clarity: ${image.clarity}. ${image.summary || "No summary available."}`;
          const evidenceText = document.createElement("p");
          evidenceText.textContent = `Task evidence: ${image.evidence || "No task evidence described."}`;
          section.append(title, summary, evidenceText);
          if (image.clockStatus === "visible" && image.clockText) {
            const clock = document.createElement("p");
            clock.textContent = `Clock reading: ${image.clockText}`;
            section.append(clock);
          }
          if (image.details?.length) {
            const details = document.createElement("ul");
            image.details.forEach((detail) => {
              const row = document.createElement("li");
              row.textContent = detail.label ? `${detail.label}: ${detail.value}` : detail.value;
              details.append(row);
            });
            section.append(details);
          }
          verificationReport.append(section);
        });
        verificationReport.hidden = false;
        const latest = STORE.load();
        const target = latest.days[dayIndex]?.tasks[index];
        if (target) {
          target.verification = {
            ...target.verification,
            ...result,
            verified: Boolean(target.verification?.verified && result.verified)
          };
          STORE.save(latest);
        }
      };
      if (!verification.dateVerification && (verification.imageAnalysis || verification.checklist?.length || verification.photoCaptureDates || verification.photoFileDetails)) {
        displayVerificationReport(verification);
      }
      const initialPhotoDuration = verification.dateVerification ? "" : verification.studiedDuration;
      const updateStudyClock = (duration = initialPhotoDuration) => {
        clockLabel.textContent = "PHOTO CLOCK DURATION";
        clockTime.textContent = duration || "--";
        studyTimeSummary.textContent = "AI calculates duration only from the clocks visible in both photos.";
      };
      updateStudyClock();
      startLabel.hidden = Boolean(startImage);
      finishLabel.hidden = !startImage;
      verifyButton.hidden = true;
      evidenceStatus.textContent = startImage
        ? "Start photo ready. Upload a finish photo when the task work is complete."
        : typeof verification.reason === "string" && verification.reason.trim()
          ? `Previous photo check: ${verification.reason} Upload a new start photo to try again.`
          : "Upload a start photo to begin the study session.";
      if (verification.verified) {
        startLabel.hidden = true;
        finishLabel.hidden = true;
        verifyButton.hidden = true;
        evidenceStatus.textContent = "AI verified both photos. You can now check off this task.";
      }
      if (task.done && !verification.verified) evidence.hidden = true;
      startInput.addEventListener("change", async () => {
        try {
          const preparedPhoto = await imageAsDataUrl(startInput.files[0]);
          startImage = preparedPhoto.image;
          const response = await fetch("/api/verify-task", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "start",
              taskTitle: task.title,
              taskDate: task.date,
              taskDuration: task.duration,
              startImage,
              originalImage: preparedPhoto.originalImage,
              photoFileDetails: preparedPhoto.photoFileDetails
            })
          });
          const session = await readApiJson(response, "Study session");
          if (session.terminated) {
            displayVerificationReport(session);
            if (/^Photo-date (?:mismatch|verification failed):/i.test(session.reason || "")) {
              startImage = null;
              startSessionToken = null;
              sessionStorage.removeItem(startPhotoKey);
              sessionStorage.removeItem(startTimeKey);
              sessionStorage.removeItem(startTokenKey);
              startLabel.hidden = false;
              finishLabel.hidden = true;
              evidenceStatus.textContent = session.reason;
              showChecklistError(session.reason, "Photo date does not match");
              updateStudyClock("--");
              return;
            }
            terminateStudySession(session.reason || "The start photo could not be accepted. Start a new photo session.");
            return;
          }
          startSessionToken = session.sessionToken;
          let sessionStorageWarning = false;
          try {
            sessionStorage.setItem(startPhotoKey, startImage);
            sessionStorage.setItem(startTokenKey, startSessionToken);
          } catch {
            sessionStorageWarning = true;
            try {
              sessionStorage.removeItem(startPhotoKey);
              sessionStorage.removeItem(startTokenKey);
            } catch {
              sessionStorageWarning = true;
            }
          }
          finishImage = null;
          finishSessionToken = null;
          const latest = STORE.load();
          const target = latest.days[dayIndex]?.tasks[index];
          if (target) {
            target.verification = null;
            STORE.save(latest);
          }
          finishInput.value = "";
          finishOriginalImage = null;
          finishPhotoFileDetails = null;
          startLabel.hidden = true;
          finishLabel.hidden = false;
          verifyButton.hidden = true;
          evidenceStatus.textContent = sessionStorageWarning
            ? "Start photo ready. Upload the finish photo without refreshing this page; browser storage is full."
            : "Start photo ready. Upload a finish photo with a readable clock.";
          updateStudyClock("--");
          displayVerificationReport({
            photoCaptureDates: session.photoCaptureDates,
            photoFileDetails: session.photoFileDetails
          });
        } catch (error) {
          startImage = null;
          startSessionToken = null;
          sessionStorage.removeItem(startPhotoKey);
          sessionStorage.removeItem(startTimeKey);
          sessionStorage.removeItem(startTokenKey);
          startLabel.hidden = false;
          finishLabel.hidden = true;
          evidenceStatus.textContent = error.message;
          showChecklistError(error.message, "Start photo could not be processed");
        }
      });
      finishInput.addEventListener("change", async () => {
        verifyButton.hidden = true;
        verifyButton.disabled = true;
        finishSessionToken = null;
        evidenceStatus.textContent = "Finish photo ready. Click Verify finish photo to read its clock and check the evidence.";
        try {
          const preparedPhoto = await imageAsDataUrl(finishInput.files[0]);
          finishImage = preparedPhoto.image;
          finishOriginalImage = preparedPhoto.originalImage;
          finishPhotoFileDetails = preparedPhoto.photoFileDetails;
          studyQuiz.hidden = true;
          quizQuestions = [];
          verifyButton.hidden = false;
          verifyButton.disabled = false;
          updateStudyClock("--");
        } catch (error) {
          finishImage = null;
          finishOriginalImage = null;
          finishPhotoFileDetails = null;
          finishSessionToken = null;
          verifyButton.hidden = true;
          evidenceStatus.textContent = error.message;
          showChecklistError(error.message, "Finish photo could not be processed");
        } finally {
          verifyButton.disabled = false;
        }
      });
      const markVerified = (result) => {
        const latest = STORE.load();
        const target = latest.days[dayIndex].tasks[index];
        if (!target) throw new Error("This task is no longer available. Reload the checklist and try again.");
        target.verification = {
          ...result,
          verified: true,
          verifiedAt: new Date().toISOString()
        };
        STORE.save(latest);
        isVerified = true;
        displayVerificationReport(result);
        updateStudyClock(result.studiedDuration);
        checkbox.disabled = false;
        finishLabel.hidden = true;
        verifyButton.hidden = true;
        studyQuiz.hidden = true;
        finishOriginalImage = null;
        finishPhotoFileDetails = null;
        evidenceStatus.textContent = "AI verified the evidence. You can now check off this task.";
        sessionStorage.removeItem(startPhotoKey);
        sessionStorage.removeItem(startTimeKey);
        sessionStorage.removeItem(startTokenKey);
      };
      const terminateStudySession = (message) => {
        sessionStorage.removeItem(startPhotoKey);
        sessionStorage.removeItem(startTimeKey);
        sessionStorage.removeItem(startTokenKey);
        startImage = null;
        startSessionToken = null;
        finishImage = null;
        finishOriginalImage = null;
        finishPhotoFileDetails = null;
        finishSessionToken = null;
        quizQuestions = [];
        startInput.value = "";
        finishInput.value = "";
        startLabel.hidden = false;
        finishLabel.hidden = true;
        verifyButton.hidden = true;
        studyQuiz.hidden = true;
        evidenceStatus.textContent = message;
        showChecklistError(message, "Verification stopped");
        updateStudyClock("--");
      };
      const displayStudyQuiz = (questions) => {
        quizQuestions = questions;
        quizQuestionsContainer.replaceChildren();
        questions.forEach((question, questionIndex) => {
          const label = document.createElement("label");
          label.className = "task-quiz-question";
          label.append(`${questionIndex + 1}. ${question.difficulty.toUpperCase()} — ${question.question}`);
          const answer = document.createElement("input");
          answer.type = "text";
          answer.maxLength = 500;
          answer.autocomplete = "off";
          answer.placeholder = "Type your answer here";
          answer.setAttribute("aria-label", `Answer to question ${questionIndex + 1}`);
          label.append(answer);
          quizQuestionsContainer.append(label);
        });
        quizStatus.textContent = "Answer all three conceptual questions. You need two correct, including the medium/hard question.";
        studyQuiz.hidden = false;
      };
      verifyButton.addEventListener("click", async () => {
        if (!startImage || !startSessionToken || !finishImage) {
          evidenceStatus.textContent = !startImage || !startSessionToken
            ? "The start photo session is missing. Upload the start photo again."
            : "Upload a finish photo before verifying.";
          showChecklistError(evidenceStatus.textContent, "Photos required");
          return;
        }
        verifyButton.disabled = true;
        evidenceStatus.textContent = "Checking study duration and task evidence…";
        try {
          const latest = STORE.load();
          const target = latest.days[dayIndex].tasks[index];
          const finishResponse = await fetch("/api/verify-task", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "finish",
              taskTitle: task.title,
              taskDate: task.date,
              taskDuration: task.duration,
              sessionToken: startSessionToken,
              finishImage,
              originalImage: finishOriginalImage,
              photoFileDetails: finishPhotoFileDetails
            })
          });
          const finishSession = await readApiJson(finishResponse, "Study session");
          if (finishSession.terminated) {
            if (/^Photo-date mismatch:/i.test(finishSession.reason || "")) {
              finishImage = null;
              finishOriginalImage = null;
              finishPhotoFileDetails = null;
              finishSessionToken = null;
              displayVerificationReport(finishSession);
              finishLabel.hidden = false;
              verifyButton.hidden = true;
              evidenceStatus.textContent = finishSession.reason;
              showChecklistError(finishSession.reason, "Photo date does not match");
              return;
            }
            terminateStudySession(finishSession.reason || "This study session has ended. Start a new session to try again.");
            return;
          }
          finishSessionToken = finishSession.sessionToken;
          displayVerificationReport(finishSession);
          const response = await fetch("/api/verify-task", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              taskTitle: task.title,
              taskDate: task.date,
              taskDuration: task.duration,
              taskClass: data.player?.className || "",
              sessionToken: finishSessionToken,
              startImage,
              finishImage
            })
          });
          const result = await readApiJson(response, "AI verification");
          updateStudyClock(result.studiedDuration);
          if (result.terminated) {
            displayVerificationReport(result);
            terminateStudySession(result.reason || "This study session has ended. Start a new session to try again.");
            return;
          }
          displayVerificationReport(result);
          if (result.studyQuizRequired && Array.isArray(result.questions) && result.questions.length === 3) {
            finishLabel.hidden = true;
            verifyButton.hidden = true;
            displayStudyQuiz(result.questions);
            evidenceStatus.textContent = "The photos match the assigned task. Answer the conceptual questions below to confirm your understanding.";
            const photoTime = result.startClock && result.finishClock
              ? `Photo times: ${result.startClock}–${result.finishClock}. `
              : "";
            studyTimeSummary.textContent = `${photoTime}Time studied: ${result.studiedDuration || "confirmed"}.`;
            studyQuiz.scrollIntoView({ behavior: "smooth", block: "nearest" });
            quizQuestionsContainer.querySelector("input")?.focus({ preventScroll: true });
            return;
          }
          if (!result.verified) {
            evidenceStatus.textContent = `Evidence could not be verified: ${result.reason || "the photos did not pass the check"}.`;
            showChecklistError(evidenceStatus.textContent, "Evidence needs attention");
            return;
          }
          markVerified(result);
        } catch (error) {
          evidenceStatus.textContent = error.message;
          showChecklistError(error.message, "Verification unavailable");
        } finally {
          verifyButton.disabled = false;
        }
      });
      quizSubmitButton.addEventListener("click", async () => {
        const answers = [...quizQuestionsContainer.querySelectorAll("input")].map((input) => input.value.trim());
        if (answers.length !== 3 || answers.some((answer) => !answer)) {
          quizStatus.textContent = "Please answer all three questions.";
          showChecklistError(quizStatus.textContent, "Answers required");
          return;
        }
        quizSubmitButton.disabled = true;
        quizStatus.textContent = "Checking your conceptual understanding and reasoning…";
        try {
          const latest = STORE.load();
          const target = latest.days[dayIndex].tasks[index];
          const response = await fetch("/api/verify-task", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "quiz",
              taskTitle: task.title,
              taskDate: task.date,
              taskDuration: task.duration,
              taskClass: data.player?.className || "",
              questions: quizQuestions,
              answers,
              sessionToken: finishSessionToken,
              startImage,
              finishImage
            })
          });
          const result = await readApiJson(response, "Study check");
          if (result.terminated) {
            displayVerificationReport(result);
            terminateStudySession(result.reason || "This study session has ended. Start a new session to try again.");
            return;
          }
          if (!result.verified) {
            displayVerificationReport(result);
            quizStatus.textContent = `Not verified yet: ${result.reason || "review the material and try again."}`;
            showChecklistError(quizStatus.textContent, "Study check not passed");
            return;
          }
          markVerified(result);
        } catch (error) {
          quizStatus.textContent = error.message;
          showChecklistError(error.message, "Study check unavailable");
        } finally {
          quizSubmitButton.disabled = false;
        }
      });
      evidence.append(verificationDetails, evidenceStatus, evidenceHint, studyClock, startLabel, finishLabel, verifyButton, studyQuiz);
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = Boolean(task.done);
      checkbox.disabled = !task.done && !verification.verified;
      checkbox.setAttribute("aria-label", `Complete ${task.title}`);
      checkbox.addEventListener("change", () => {
        if (!isDone && !isVerified) {
          checkbox.checked = false;
          evidenceStatus.textContent = "AI verification is required before completing this task.";
          showChecklistError(evidenceStatus.textContent, "Verification required");
          return;
        }
        if (window.DoomAudio) window.DoomAudio.play(checkbox.checked ? "xp" : "click");
        const latest = STORE.load();
        const target = latest.days[dayIndex].tasks[index];
        if (!target || isDayComplete(latest.days[dayIndex], latest.level)) return;
        target.done = checkbox.checked;
        isDone = target.done;
        checkbox.disabled = !isDone && !isVerified;
        if (!isDone && !isVerified) {
          evidence.hidden = false;
          evidenceStatus.textContent = "AI verification is required before completing this task.";
        }
        if (target.done) {
          target.xpAwarded = true;
          latest.totalXP += 15;
          latest.levelXP += 15;
        } else if (target.xpAwarded) {
          target.xpAwarded = false;
          latest.totalXP = Math.max(0, latest.totalXP - 15);
          latest.levelXP = Math.max(0, latest.levelXP - 15);
        }
        const dayComplete = isDayComplete(latest.days[dayIndex], latest.level);
        if (dayComplete) {
          latest.days[dayIndex].completedAt = todayKey();
          latest.dayCelebration = dayIndex + 1;
        }
        finishLevel(latest);
        if (!latest.levelComplete && dayComplete) latest.started = false;
        STORE.save(latest);
        item.classList.toggle("done", target.done);
        xp.textContent = target.done ? "+15 XP" : "15 XP";
        if (target.done) {
          const coin = document.createElement("span");
          coin.className = "xp-coin";
          coin.setAttribute("aria-label", "15 XP earned");
          coin.textContent = "+15 XP";
          item.appendChild(coin);
          window.setTimeout(() => coin.remove(), 1200);
        }
        updateChecklistProgress(latest);
        if (dayComplete || latest.levelComplete) {
          if (latest.levelComplete && window.DoomAudio) window.DoomAudio.play("level");
          document.getElementById("day-celebration").classList.remove("hidden");
          document.getElementById("day-celebration").classList.add("celebrate");
          document.querySelector("#day-celebration h2").textContent = latest.levelComplete
            ? `Level ${latest.history[latest.history.length - 1].level} Complete!`
            : "Day cleared! ✨";
          document.querySelector("#day-celebration p").textContent = latest.levelComplete
            ? "Your level victory is saved! Opening your celebration..."
            : "All tasks cleared! Your XP is saved. Opening the next day's plan...";
          window.setTimeout(() => {
            window.location.href = latest.levelComplete ? "levels.html" : "index.html";
          }, 1250);
        }
      });
      const copy = document.createElement("div");
      copy.className = "task-copy";
      copy.textContent = task.title;
      const meta = document.createElement("span");
      meta.className = "task-meta";
      meta.textContent = `${task.duration} · planned ${task.date}`;
      copy.appendChild(meta);
      const xp = document.createElement("span");
      xp.className = "xp-pill";
      xp.textContent = task.done ? "+15 XP" : "15 XP";
      item.append(evidence, checkbox, copy, xp);
      document.getElementById("today-tasks").appendChild(item);
    });
    updateChecklistProgress(data);
    if (data.dayCelebration === dayIndex) {
      document.getElementById("day-celebration").classList.remove("hidden");
      document.getElementById("day-celebration").classList.add("celebrate");
    }
  }

  function updateChecklistProgress(data) {
    const doneCount = data.days.reduce((total, day) => total + day.tasks.filter((task) => task.done).length, 0);
    const totalTasks = daysPerLevel * tasksPerDay(data.level);
    const complete = data.levelComplete || data.gameComplete;
    const percent = complete ? 100 : (totalTasks ? Math.round((doneCount / totalTasks) * 100) : 0);
    const bar = document.getElementById("checklist-progress");
    const label = document.getElementById("checklist-xp");
    if (!bar || !label) return;
    bar.style.width = `${percent}%`;
    bar.setAttribute("aria-valuenow", String(percent));
    const xp = complete ? data.history[data.history.length - 1].xp : data.levelXP;
    label.textContent = `${xp} XP · ${percent}%`;
  }

  function renderLevels() {
    const data = STORE.load();
    const history = data.history.filter((entry) => entry.level <= FINAL_LEVEL);
    const latest = history[history.length - 1];
    if (latest && latest.level >= FINAL_LEVEL) {
      data.gameComplete = true;
      latest.rewardCredits = latest.rewardCredits || FINAL_REWARD_CREDITS;
      STORE.save(data);
    }
    if (data.levelComplete && latest) {
      document.getElementById("level-complete").classList.remove("hidden");
      document.getElementById("completed-level-number").textContent = String(latest.level);
      document.getElementById("completed-level-xp").textContent = String(latest.xp);
      document.getElementById("completed-level-date").textContent = latest.completedAt;
      if (data.gameComplete) {
        document.getElementById("level-complete").classList.add("game-victory");
        document.getElementById("level-complete-copy").classList.add("hidden");
        document.getElementById("game-victory-message").classList.remove("hidden");
        document.getElementById("diamond-reward").textContent = `${latest.rewardCredits} credits`;
      } else {
        document.getElementById("next-level-number").textContent = String(latest.level + 1);
      }
    }
    const body = document.getElementById("history-rows");
    if (!history.length) {
      const row = document.createElement("tr");
      row.innerHTML = '<td colspan="3" class="muted">No completed levels yet. Your first victory will appear here.</td>';
      body.appendChild(row);
      return;
    }
    history.slice().reverse().forEach((entry) => {
      const row = document.createElement("tr");
      row.innerHTML = `<td>${entry.level}</td><td>${entry.xp}</td><td>${escapeAttribute(entry.completedAt)}</td>`;
      body.appendChild(row);
    });
  }

  function renderMap() {
    const data = STORE.load();
    const clearedLevels = new Set(data.history.map((entry) => entry.level));
    const currentLevel = Math.min(FINAL_LEVEL, Math.max(1, data.level));
    document.getElementById("map-player").textContent = data.player ? data.player.name : "Unregistered explorer";
    document.getElementById("map-level").textContent = data.gameComplete ? "Campaign cleared" : `Level ${currentLevel}`;
    document.getElementById("map-xp").textContent = String(data.totalXP);
    document.getElementById("map-cleared").textContent = `${clearedLevels.size} / ${FINAL_LEVEL}`;
    document.querySelectorAll(".realm-card").forEach((realm) => {
      const level = Number(realm.dataset.level);
      const status = realm.querySelector(".realm-status");
      realm.classList.toggle("realm-cleared", clearedLevels.has(level));
      realm.classList.toggle("realm-active", !data.gameComplete && level === currentLevel);
      if (clearedLevels.has(level)) status.textContent = "Biome explored";
      else if (!data.gameComplete && level === currentLevel) status.textContent = data.started ? "Quest in progress" : "Ready to explore";
      else status.textContent = "Biome locked";
    });
    document.getElementById("map-status").textContent = data.gameComplete
      ? "Every biome explored. Your adventure is complete—your level record is ready."
      : data.started
        ? `Your Level ${currentLevel} quest is underway. Finish today's tasks to explore this biome.`
        : data.player
          ? `Level ${currentLevel} is ready. Register today's plan to start exploring.`
          : "Create your explorer profile and choose your first set of quests.";
  }

  if (page === "register") renderRegister();
  if (page === "tasks") renderTasks();
  if (page === "dashboard") renderDashboard();
  if (page === "checklist") renderChecklist();
  if (page === "levels") renderLevels();
  if (page === "map") renderMap();
}());
