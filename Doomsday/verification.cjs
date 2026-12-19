const { createHash, createHmac, timingSafeEqual } = require("node:crypto");
const { extractPhotoMetadata } = require("./photo-metadata.cjs");

const apiUrl = "https://integrate.api.nvidia.com/v1/chat/completions";
const model = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
const maxOutputTokens = 1800;
const reasoningBudget = 256;
const maxStudyDurationMinutes = 16 * 60;
const evidenceStatuses = new Set(["verified", "not verified", "needs review"]);

function validImage(dataUrl, maxLength = 8_000_000) {
  return typeof dataUrl === "string"
    && dataUrl.length <= maxLength
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl);
}

function photoFileDetails(value, orientation) {
  if (!value || typeof value !== "object" || Array.isArray(value)) value = {};
  const fileName = typeof value.fileName === "string" ? value.fileName.trim().slice(0, 255) : "";
  const lastModifiedDate = validTaskDate(value.lastModifiedDate) ? value.lastModifiedDate : null;
  const sizeBytes = Number.isSafeInteger(value.sizeBytes) && value.sizeBytes >= 0 && value.sizeBytes <= 10_000_000
    ? value.sizeBytes
    : null;
  const lastModified = Number.isSafeInteger(value.lastModified)
    && value.lastModified >= 0
    && value.lastModified <= 8_640_000_000_000_000
    ? new Date(value.lastModified).toISOString()
    : null;
  const width = Number.isSafeInteger(value.width) && value.width > 0 && value.width <= 100_000
    ? value.width
    : null;
  const height = Number.isSafeInteger(value.height) && value.height > 0 && value.height <= 100_000
    ? value.height
    : null;
  const normalizedOrientation = Number.isSafeInteger(orientation) && orientation >= 1 && orientation <= 8
    ? orientation
    : null;
  return fileName || sizeBytes !== null || lastModified || lastModifiedDate || width || height || normalizedOrientation
    ? { fileName, sizeBytes, lastModified, lastModifiedDate, width, height, orientation: normalizedOrientation }
    : null;
}

function validTaskDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseModelResult(content) {
  if (typeof content !== "string") return null;
  const cleaned = content.replace(/```(?:json)?\s*([\s\S]*?)```/gi, "$1").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    if (start < 0) return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < cleaned.length; index += 1) {
      const character = cleaned[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(cleaned.slice(start, index + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }
}

function modelContentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (
    typeof part === "string" ? part : typeof part?.text === "string" ? part.text : ""
  )).join("\n");
}

function parseDurationMinutes(value) {
  if (typeof value !== "string") return null;
  const parts = [...value.matchAll(/(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|h)\b/gi)];
  if (parts.length) {
    const minutes = parts.reduce((total, part) => {
      const amount = Number(part[1]);
      return total + amount * (/^(?:h|hr|hrs|hour|hours)$/i.test(part[2]) ? 60 : 1);
    }, 0);
    return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
  }
  const bareNumber = value.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  const minutes = bareNumber ? Number(bareNumber[1]) : NaN;
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

function clockDifferenceMinutes(startClock, finishClock) {
  if (typeof startClock !== "string" || typeof finishClock !== "string") return null;
  const parseClock = (value) => {
    const match = value.match(/(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?\s*(AM|PM)?/i);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    if (Number(match[3] || 0) > 59 || minute > 59) return null;
    const period = match[4]?.toUpperCase();
    if (period) {
      if (hour < 1 || hour > 12) return null;
      if (period === "PM" && hour !== 12) hour += 12;
      if (period === "AM" && hour === 12) hour = 0;
    } else if ((hour > 0 && hour <= 12) || hour > 23) {
      return null;
    }
    return hour * 60 + minute;
  };
  const startMinutes = parseClock(startClock);
  const finishMinutes = parseClock(finishClock);
  if (startMinutes === null || finishMinutes === null) return null;
  let elapsed = finishMinutes - startMinutes;
  if (elapsed < 0) elapsed += 24 * 60;
  return elapsed <= maxStudyDurationMinutes ? elapsed : null;
}

function cleanText(value, maxLength = 500) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function normalizeImageReview(value) {
  const summary = cleanText(value?.summary, 500);
  const evidence = cleanText(value?.evidence, 500);
  const clarity = ["clear", "unclear"].includes(value?.clarity)
    && summary && evidence && Array.isArray(value?.details)
    ? value.clarity
    : "unclear";
  const clockStatus = ["visible", "not_visible", "unclear"].includes(value?.clockStatus)
    ? value.clockStatus
    : "unclear";
  const details = Array.isArray(value?.details)
    ? value.details.slice(0, 30).map((detail) => ({
      label: cleanText(detail?.label, 100),
      value: cleanText(detail?.value, 500)
    })).filter((detail) => detail.label || detail.value)
    : [];
  return {
    clarity,
    summary,
    evidence,
    clockStatus,
    clockText: typeof value?.clockText === "string" ? cleanText(value.clockText, 50) : null,
    details
  };
}

function normalizeEvidenceCheck(value, label) {
  const status = evidenceStatuses.has(value?.status) ? value.status : "needs review";
  return {
    label,
    status,
    explanation: cleanText(value?.explanation, 400) || "The image evidence did not include a clear explanation."
  };
}

function parseStudyQuestions(value) {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const questions = value.map((question) => ({
    difficulty: typeof question?.difficulty === "string" ? question.difficulty.toLowerCase() : "",
    question: typeof question?.question === "string" ? question.question.trim().slice(0, 300) : ""
  }));
  const asksAboutImageDetails = /\b(?:photo|image|picture|clock|watch|brand|logo|label|visible|shown|pictured|see|seen)\b/i;
  const valid = questions[0].difficulty === "easy"
    && questions[1].difficulty === "easy"
    && ["medium", "hard"].includes(questions[2].difficulty)
    && questions.every((question) => question.question && !asksAboutImageDetails.test(question.question));
  return valid ? questions : null;
}

function isAffirmative(value) {
  return value === true || (typeof value === "string" && value.trim().toLowerCase() === "yes");
}

function normalizedApiKey(value) {
  return typeof value === "string" ? value.trim().replace(/^Bearer\s+/i, "").trim() : "";
}

function imageHash(image) {
  return createHash("sha256").update(image).digest("hex");
}

function sessionSigningKey(apiKey) {
  return createHash("sha256").update(`doomsday-study-session:${apiKey}`).digest();
}

function signSessionToken(session, apiKey) {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  const signature = createHmac("sha256", sessionSigningKey(apiKey)).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function readSessionToken(token, apiKey) {
  if (typeof token !== "string") return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", sessionSigningKey(apiKey)).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function captureDateMatchesTask(captureDate, taskDate) {
  return typeof captureDate === "string" && captureDate === taskDate;
}

function photoFileDate(details) {
  return details?.lastModifiedDate || null;
}

function startStudySession(input, apiKey) {
  const plannedMinutes = parseDurationMinutes(input.taskDuration);
  if (
    typeof input.taskTitle !== "string" || !input.taskTitle.trim()
    || plannedMinutes === null || !validTaskDate(input.taskDate)
    || !validImage(input.startImage)
    || !validImage(input.originalImage, 16_000_000)
  ) {
    return { status: 400, body: { error: "A task, assigned date, planned duration, and supported start photo are required." } };
  }
  const startMetadata = extractPhotoMetadata(input.originalImage);
  const startPhotoFileDetails = photoFileDetails(input.photoFileDetails, startMetadata?.orientation);
  const startCaptureDate = photoFileDate(startPhotoFileDetails);
  const startedAt = Date.now();
  if (!captureDateMatchesTask(startCaptureDate, input.taskDate)) {
    return failedStudySession(
      startCaptureDate
        ? `Photo-date mismatch: the start photo date is ${startCaptureDate}, but the assigned task date is ${input.taskDate}. This study session has ended.`
        : "Photo-date verification failed: the selected start photo file has no valid last-modified date matching the assigned task date. This study session has ended.",
      startedAt,
      null,
      null,
      {
        photoCaptureDates: { start: startCaptureDate },
        photoFileDetails: { start: startPhotoFileDetails }
      }
    );
  }
  const sessionToken = signSessionToken({
    version: 2,
    stage: "start",
    taskTitle: input.taskTitle.trim().slice(0, 300),
    taskDate: input.taskDate,
    plannedMinutes,
    startedAt,
    startImageHash: imageHash(input.startImage),
    startCaptureDate,
    startPhotoFileDetails
  }, apiKey);
  return {
    status: 200,
    body: {
      startedAt: new Date(startedAt).toISOString(),
      sessionToken,
      photoCaptureDates: { start: startCaptureDate },
      photoFileDetails: { start: startPhotoFileDetails }
    }
  };
}

function finishStudySession(input, apiKey) {
  const plannedMinutes = parseDurationMinutes(input.taskDuration);
  if (
    typeof input.taskTitle !== "string" || !input.taskTitle.trim()
    || plannedMinutes === null || !validTaskDate(input.taskDate)
    || !validImage(input.finishImage)
    || !validImage(input.originalImage, 16_000_000)
  ) {
    return { status: 400, body: { error: "A task, assigned date, planned duration, and supported finish photo are required." } };
  }
  const session = readSessionToken(input.sessionToken, apiKey);
  if (
    !session || session.version !== 2 || session.stage !== "start"
    || session.taskTitle !== input.taskTitle.trim().slice(0, 300)
    || session.taskDate !== input.taskDate
    || session.plannedMinutes !== plannedMinutes
    || !Number.isFinite(session.startedAt)
  ) {
    return failedStudySession(
      "The study session could not be confirmed. This session has ended; start a new one.",
      NaN,
      NaN,
      null
    );
  }
  const finishMetadata = extractPhotoMetadata(input.originalImage);
  const finishPhotoFileDetails = photoFileDetails(input.photoFileDetails, finishMetadata?.orientation);
  const finishCaptureDate = photoFileDate(finishPhotoFileDetails);
  const finishedAt = Date.now();
  const photoCaptureDates = {
    start: session.startCaptureDate ?? null,
    finish: finishCaptureDate
  };
  if (
    !captureDateMatchesTask(photoCaptureDates.start, input.taskDate)
    || !captureDateMatchesTask(photoCaptureDates.finish, input.taskDate)
  ) {
    return failedStudySession(
      `Photo-date mismatch: the last-modified dates of both selected photo files must match assigned task date ${input.taskDate}; start file: ${photoCaptureDates.start || "unavailable"}, finish file: ${photoCaptureDates.finish || "unavailable"}. This study session has ended.`,
      session.startedAt,
      finishedAt,
      null,
      {
        photoCaptureDates,
        photoFileDetails: {
          start: session.startPhotoFileDetails ?? null,
          finish: finishPhotoFileDetails
        }
      }
    );
  }
  const finishToken = signSessionToken({
    ...session,
    stage: "finish",
    finishedAt,
    finishImageHash: imageHash(input.finishImage),
    finishCaptureDate,
    finishPhotoFileDetails
  }, apiKey);
  return {
    status: 200,
    body: {
      finishedAt: new Date(finishedAt).toISOString(),
      sessionToken: finishToken,
      photoCaptureDates: {
        start: session.startCaptureDate ?? null,
        finish: finishCaptureDate
      },
      photoFileDetails: {
        start: session.startPhotoFileDetails ?? null,
        finish: finishPhotoFileDetails
      }
    }
  };
}

async function postNvidia(payload, apiKey) {
  let upstream;
  try {
    upstream = await fetch(apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify(payload)
    });
  } catch {
    return { error: { status: 502, body: { error: "Could not reach the NVIDIA API. Please try again." } } };
  }

  let result;
  try {
    result = await upstream.json();
  } catch {
    if (!upstream.ok) {
      return { error: { status: 502, body: { error: `NVIDIA API returned HTTP ${upstream.status}.` } } };
    }
    return { error: { status: 502, body: { error: "NVIDIA returned an invalid response." } } };
  }
  if (!upstream.ok) {
    const detail = typeof result?.error?.message === "string"
      ? result.error.message
      : typeof result?.detail === "string"
        ? result.detail
        : "";
    if (upstream.status === 401 || upstream.status === 403) {
      return {
        error: {
          status: 502,
          body: {
            error: `NVIDIA rejected the API key (HTTP ${upstream.status}). Check that NVIDIA_API_KEY is an active NVIDIA API key, then restart the server.${detail ? ` ${detail}` : ""}`
          }
        }
      };
    }
    return {
      error: {
        status: 502,
        body: { error: `NVIDIA API returned HTTP ${upstream.status}.${detail ? ` ${detail}` : ""}` }
      }
    };
  }
  return { result };
}

async function askNvidia(prompt, images, apiKey) {
  const normalizedKey = normalizedApiKey(apiKey);
  if (!normalizedKey) {
    return { error: { status: 503, body: { error: "NVIDIA_API_KEY is not configured for this deployment." } } };
  }

  const response = await postNvidia({
    model,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt },
        ...images.map((image) => ({
          type: "image_url",
          image_url: { url: image }
        }))
      ]
    }],
    max_tokens: maxOutputTokens,
    reasoning_budget: reasoningBudget,
    temperature: 0.6,
    top_p: 0.95,
    chat_template_kwargs: { enable_thinking: true },
    stream: false
  }, normalizedKey);
  if (response.error) return response;
  const content = modelContentText(response.result?.choices?.[0]?.message?.content).trim();
  if (!content) {
    return { error: { status: 502, body: { error: "NVIDIA returned an empty completion." } } };
  }
  return { content };
}

function formatStudyDuration(elapsedMinutes) {
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  return `${hours ? `${hours} hr${hours === 1 ? "" : "s"} ` : ""}${minutes} min`.trim();
}

function failedStudySession(reason, startedAt, finishedAt, elapsedMinutes, review = {}) {
  return {
    status: 200,
    body: {
      verified: false,
      evidenceVerified: false,
      studyQuizRequired: false,
      terminated: true,
      startedAt: Number.isFinite(startedAt) ? new Date(startedAt).toISOString() : null,
      finishedAt: Number.isFinite(finishedAt) ? new Date(finishedAt).toISOString() : null,
      studiedMinutes: Number.isFinite(elapsedMinutes) ? elapsedMinutes : null,
      studiedDuration: Number.isFinite(elapsedMinutes) ? formatStudyDuration(elapsedMinutes) : "Not confirmed",
      imageAnalysis: review.imageAnalysis || null,
      photoCaptureDates: review.photoCaptureDates || null,
      photoFileDetails: review.photoFileDetails || null,
      checklist: review.checklist || [],
      questions: [],
      reason
    }
  };
}

async function legacyAssessTaskImages(input, apiKey) {
  const taskTitle = input.taskTitle.slice(0, 300);
  const taskClass = typeof input.taskClass === "string" ? input.taskClass.trim().slice(0, 100) : "";
  const prompt = `Compare these start and finish photos with the assigned task "${taskTitle}"${taskClass ? ` for class "${taskClass}"` : ""}.
Decide whether the work in both photos genuinely belongs to this task, the start photo shows its initial state, and the finish photo shows task-specific progress or completed work. Reject unrelated or reused evidence. Read any clock times solely to calculate elapsed study duration; do not ask the student about time. Ignore brand names, logos, and labels when assessing task relevance. This is evidence validation only: do not generate or ask student questions.
Return JSON only: {"verified":"YES" or "NO","taskRelevant":"YES" or "NO","startShowsBeginning":"YES" or "NO","finishShowsCompletedWork":"YES" or "NO","startClock":"clock text or null","finishClock":"clock text or null"}.`;
  const response = await askNvidia(prompt, [input.startImage, input.finishImage], apiKey);
  if (response.error) return response;

  const assessment = parseModelResult(response.content);
  const checks = [
    assessment?.taskRelevant,
    assessment?.startShowsBeginning,
    assessment?.finishShowsCompletedWork
  ];
  const explicitMismatch = checks.some((check) => check !== undefined && !isAffirmative(check));
  let verified = isAffirmative(assessment?.verified) && checks.every(isAffirmative);
  let startClock = typeof assessment?.startClock === "string" ? assessment.startClock : null;
  let finishClock = typeof assessment?.finishClock === "string" ? assessment.finishClock : null;
  if (isAffirmative(assessment?.verified) && !verified && !explicitMismatch) {
    const auditPrompt = `Independently verify that these two photos match the assigned task "${taskTitle}"${taskClass ? ` for class "${taskClass}"` : ""}.
Return YES only if the task-specific initial state and task-specific completed work are both clear. Reject unrelated or reused evidence. Read clock times only for elapsed-duration validation; ignore brands, logos, and labels. Do not generate or ask student questions.
Return JSON only: {"taskRelevant":"YES" or "NO","startShowsBeginning":"YES" or "NO","finishShowsCompletedWork":"YES" or "NO","startClock":"clock text or null","finishClock":"clock text or null"}.`;
    const auditResponse = await askNvidia(auditPrompt, [input.startImage, input.finishImage], apiKey);
    if (auditResponse.error) return auditResponse;
    const audit = parseModelResult(auditResponse.content);
    if (!startClock && typeof audit?.startClock === "string") startClock = audit.startClock;
    if (!finishClock && typeof audit?.finishClock === "string") finishClock = audit.finishClock;
    verified = [
      audit?.taskRelevant,
      audit?.startShowsBeginning,
      audit?.finishShowsCompletedWork
    ].every(isAffirmative);
  }
  return {
    verified,
    explicitMismatch,
    startClock,
    finishClock
  };
}

async function assessTaskImages(input, apiKey) {
  const taskTitle = input.taskTitle.slice(0, 300);
  const taskClass = typeof input.taskClass === "string" ? input.taskClass.trim().slice(0, 100) : "";
  const prompt = `Inspect both supplied photos carefully. The student's reported task is "${taskTitle}"${taskClass ? ` for class "${taskClass}"` : ""}. Compare the actual work visible in the photos with that reported task; do not rely only on a clock, a claim, or matching keywords.
For EACH photo, transcribe all relevant visible text, numbers, labels, and values, including a clock reading if present. Include every task-relevant detail you can read, not only a selected example. Do not invent text. State whether the photo is clear enough to assess, summarize what it shows, and describe the task evidence. Use clockStatus "visible" only when a clock is present, "not_visible" when none is present, and "unclear" when a clock may be present but cannot be read. Copy a readable clock exactly into clockText; otherwise use null.
Compare the start photo with the reported task's beginning and the finish photo with actual task-specific completed work. "not verified" means clearly inconsistent or absent; "needs review" means blurry, incomplete, obscured, or uncertain. Never guess. Do not ask the student to supply values visible in these photos and do not generate questions.
Return JSON only with this exact shape: {"startImage":{"clarity":"clear|unclear","summary":"...","evidence":"...","clockStatus":"visible|not_visible|unclear","clockText":"... or null","details":[{"label":"...","value":"..."}]},"finishImage":{"clarity":"clear|unclear","summary":"...","evidence":"...","clockStatus":"visible|not_visible|unclear","clockText":"... or null","details":[{"label":"...","value":"..."}]},"taskMatch":{"status":"verified|not verified|needs review","explanation":"..."},"startProgress":{"status":"verified|not verified|needs review","explanation":"..."},"finishCompletion":{"status":"verified|not verified|needs review","explanation":"..."}}.`;
  const response = await askNvidia(prompt, [input.startImage, input.finishImage], apiKey);
  if (response.error) return response;

  const assessment = parseModelResult(response.content);
  const isImageReview = (value) => value
    && typeof value === "object"
    && ["clear", "unclear"].includes(value.clarity)
    && typeof value.summary === "string"
    && typeof value.evidence === "string"
    && ["visible", "not_visible", "unclear"].includes(value.clockStatus)
    && Array.isArray(value.details);
  const isEvidenceCheck = (value) => value
    && evidenceStatuses.has(value.status)
    && typeof value.explanation === "string";
  if (
    !isImageReview(assessment?.startImage)
    || !isImageReview(assessment?.finishImage)
    || !isEvidenceCheck(assessment?.taskMatch)
    || !isEvidenceCheck(assessment?.startProgress)
    || !isEvidenceCheck(assessment?.finishCompletion)
  ) {
    return {
      error: {
        status: 502,
        body: { error: "NVIDIA returned an incomplete image analysis. Please retry; if it keeps happening, check the configured AI model and API response." }
      }
    };
  }
  const startImage = normalizeImageReview(assessment?.startImage);
  const finishImage = normalizeImageReview(assessment?.finishImage);
  const checklist = [
    normalizeEvidenceCheck({
      status: startImage.clarity === "clear" ? "verified" : "needs review",
      explanation: startImage.summary || "The start photo could not be assessed clearly."
    }, "Start photo is clear enough to read"),
    normalizeEvidenceCheck({
      status: finishImage.clarity === "clear" ? "verified" : "needs review",
      explanation: finishImage.summary || "The finish photo could not be assessed clearly."
    }, "Finish photo is clear enough to read"),
    normalizeEvidenceCheck(assessment?.taskMatch, "Photo work matches the reported task"),
    normalizeEvidenceCheck(assessment?.startProgress, "Start photo shows the task beginning"),
    normalizeEvidenceCheck(assessment?.finishCompletion, "Finish photo shows completed task work")
  ];
  const explicitMismatch = checklist.some((check) => check.status === "not verified");
  const needsReview = [startImage, finishImage].some((image) => image.clarity !== "clear")
    || checklist.some((check) => check.status === "needs review")
    || startImage.clockStatus === "unclear"
    || finishImage.clockStatus === "unclear"
    || (startImage.clockStatus !== finishImage.clockStatus
      && (startImage.clockStatus === "visible" || finishImage.clockStatus === "visible"))
    || (startImage.clockStatus === "visible" && !startImage.clockText)
    || (finishImage.clockStatus === "visible" && !finishImage.clockText)
    || (startImage.clockStatus === "visible" && finishImage.clockStatus === "visible"
      && clockDifferenceMinutes(startImage.clockText, finishImage.clockText) === null);
  return {
    verified: !explicitMismatch && !needsReview && checklist.every((check) => check.status === "verified"),
    explicitMismatch,
    needsReview,
    startClock: startImage.clockText,
    finishClock: finishImage.clockText,
    imageAnalysis: { start: startImage, finish: finishImage },
    checklist
  };
}

async function verifyTask(input, configuredApiKey) {
  const apiKey = normalizedApiKey(configuredApiKey);
  if (!apiKey) {
    return {
      status: 503,
      body: { error: "NVIDIA_API_KEY is not configured for this deployment." }
    };
  }
  if (input?.mode === "start") return startStudySession(input, apiKey);
  if (input?.mode === "finish") return finishStudySession(input, apiKey);
  if (
    typeof input?.taskTitle !== "string" || !input.taskTitle.trim()
    || !validTaskDate(input.taskDate)
    || parseDurationMinutes(input.taskDuration) === null
    || !validImage(input.startImage) || !validImage(input.finishImage)
  ) {
    return {
      status: 400,
      body: { error: "A task title, assigned date, planned duration, and two supported photos are required." }
    };
  }

  const plannedMinutes = parseDurationMinutes(input.taskDuration);
  const taskClass = typeof input.taskClass === "string" ? input.taskClass.trim().slice(0, 100) : "";
  const session = readSessionToken(input.sessionToken, apiKey);
  if (
    !session || session.version !== 2 || session.stage !== "finish"
    || session.taskTitle !== input.taskTitle.trim().slice(0, 300)
    || session.taskDate !== input.taskDate
    || session.plannedMinutes !== plannedMinutes
    || !Number.isFinite(session.startedAt) || !Number.isFinite(session.finishedAt)
  ) {
    return failedStudySession(
      "The study session could not be confirmed. This session has ended; start a new one.",
      NaN,
      NaN,
      null
    );
  }
  const startedAt = session.startedAt;
  const finishedAt = session.finishedAt;
  const photoCaptureDates = {
    start: session.startCaptureDate ?? null,
    finish: session.finishCaptureDate ?? null
  };
  const photoDetails = {
    start: session.startPhotoFileDetails ?? null,
    finish: session.finishPhotoFileDetails ?? null
  };
  const captureDatesVerified = captureDateMatchesTask(photoCaptureDates.start, input.taskDate)
    && captureDateMatchesTask(photoCaptureDates.finish, input.taskDate);
  if (!captureDatesVerified) {
    return failedStudySession(
      `Photo-date mismatch: the last-modified dates of both selected photo files must match assigned task date ${input.taskDate}; start file: ${photoCaptureDates.start || "unavailable"}, finish file: ${photoCaptureDates.finish || "unavailable"}. This study session has ended.`,
      startedAt,
      finishedAt,
      null,
      {
        photoCaptureDates,
        photoFileDetails: photoDetails
      }
    );
  }
  if (
    session.startImageHash !== imageHash(input.startImage)
    || session.finishImageHash !== imageHash(input.finishImage)
  ) {
    return failedStudySession(
      "Task-image mismatch: the submitted photos changed during this study session. This session has ended.",
      startedAt,
      finishedAt,
      null
    );
  }
  const imageAssessment = await assessTaskImages(input, apiKey);
  if (imageAssessment.error) return imageAssessment.error;
  const photoElapsedMinutes = clockDifferenceMinutes(imageAssessment.startClock, imageAssessment.finishClock);
  const hasPhotoClockPair = imageAssessment.imageAnalysis.start.clockStatus === "visible"
    && imageAssessment.imageAnalysis.finish.clockStatus === "visible";
  const photoClockNeedsReview = hasPhotoClockPair && photoElapsedMinutes === null;
  const timingNeedsReview = photoClockNeedsReview;
  const elapsedMinutes = photoElapsedMinutes;
  const durationConfirmed = !timingNeedsReview
    && hasPhotoClockPair
    && elapsedMinutes !== null
    && elapsedMinutes >= plannedMinutes;
  const checklist = [
    ...imageAssessment.checklist,
    {
      label: "Study duration",
      status: timingNeedsReview ? "needs review" : durationConfirmed ? "verified" : elapsedMinutes === null ? "needs review" : "not verified",
      explanation: photoClockNeedsReview
        ? `The photo clocks do not establish an unambiguous elapsed time or exceed the ${maxStudyDurationMinutes / 60}-hour limit. Check the photo order and clock readings.`
        : hasPhotoClockPair && elapsedMinutes !== null
          ? `AI-read photo clocks: ${imageAssessment.startClock} to ${imageAssessment.finishClock} = ${formatStudyDuration(elapsedMinutes)}. ${input.taskDuration} planned.`
          : `A readable clock is required in both photos. No server timer or photo metadata is used for duration. ${input.taskDuration} planned.`
    },
    {
      label: "Assigned task date",
      status: "verified",
      explanation: `Both selected photo file dates match the assigned task date: ${input.taskDate}.`
    }
  ];
  const review = { imageAnalysis: imageAssessment.imageAnalysis, checklist };
  if (!imageAssessment.verified) {
    const reason = imageAssessment.explicitMismatch
      ? "Task-image mismatch: the photos do not match the assigned task. This session has ended."
      : photoClockNeedsReview
        ? `The photo clocks may be reversed or exceed the ${maxStudyDurationMinutes / 60}-hour limit. Check the photo order and start a new session with the correct evidence.`
      : "The photos need review. Upload clearer photos showing the task details and completed work; no quiz was started. This session has ended.";
    return failedStudySession(reason, startedAt, finishedAt, elapsedMinutes, {
      ...review,
      photoCaptureDates,
      photoFileDetails: photoDetails
    });
  }
  if (!durationConfirmed) {
    const reason = timingNeedsReview
      ? "The photo clocks do not establish an unambiguous elapsed time. Check the clock readings and start a new session."
      : elapsedMinutes === null
        ? "Study duration could not be read from both photo clocks. Use clear photos with a readable clock in each; no timer or metadata fallback is used."
        : `Required study time could not be confirmed: ${formatStudyDuration(elapsedMinutes)} logged, but ${input.taskDuration} is required. This study session has ended.`;
    return failedStudySession(reason, startedAt, finishedAt, elapsedMinutes, {
      ...review,
      photoCaptureDates,
      photoFileDetails: photoDetails
    });
  }

  if (input.mode === "quiz") {
    const questions = parseStudyQuestions(input.questions);
    const answers = input.answers;
    if (
      !questions
      || !Array.isArray(answers) || answers.length !== 3
      || answers.some((answer) => typeof answer !== "string" || !answer.trim())
    ) {
      return { status: 400, body: { error: "Answer all three conceptual study-check questions before submitting." } };
    }
    const prompt = `Assess the student's answers to conceptual questions about the assigned task "${input.taskTitle.slice(0, 300)}"${taskClass ? ` for class "${taskClass}"` : ""}.
Judge each answer for accurate reasoning, relevant understanding, and a coherent reflection on problem-solving. Do not assess descriptions of images, clocks, times, brands, or labels. Return one true/false result per answer in order. A pass requires at least two correct answers, including the third question.
Questions and answers: ${JSON.stringify(questions.map((question, index) => ({
      difficulty: question.difficulty,
      question: question.question,
      answer: answers[index]
    })))}
Reply with JSON only: {"correct":[true,false,true],"reason":"brief feedback"}.`;
    const response = await askNvidia(prompt, [], apiKey);
    if (response.error) return response.error;
    const assessment = parseModelResult(response.content);
    const correct = Array.isArray(assessment?.correct) && assessment.correct.length === 3
      ? assessment.correct.map((answer) => answer === true)
      : null;
    const verified = Boolean(correct && correct.filter(Boolean).length >= 2 && correct[2]);
    return {
      status: 200,
      body: {
        verified,
        evidenceVerified: true,
        studyQuizRequired: false,
        terminated: false,
        startedAt: new Date(startedAt).toISOString(),
        finishedAt: new Date(finishedAt).toISOString(),
        studiedMinutes: elapsedMinutes,
        studiedDuration: formatStudyDuration(elapsedMinutes),
        photoCaptureDates,
        photoFileDetails: photoDetails,
        startClock: imageAssessment.startClock,
        finishClock: imageAssessment.finishClock,
        imageAnalysis: imageAssessment.imageAnalysis,
        checklist,
        reason: typeof assessment?.reason === "string"
          ? assessment.reason.slice(0, 400)
          : "The AI response did not contain a valid study-check result."
      }
    };
  }

  const questionPrompt = `Create exactly three short, distinct questions to verify understanding of the assigned task "${input.taskTitle.slice(0, 300)}"${taskClass ? ` for class "${taskClass}"` : ""}.
Use the images only to understand the broad subject context. Ask about concepts, reasoning, transfer to a new example, or a brief reflection on the student's problem-solving strategy. Do not ask what is pictured, shown, visible, written, or named in the images. Never ask about time, clocks, watches, brands, logos, or labels. Do not ask personal or sensitive psychological questions.
Make the first two questions easy and the third medium or hard. Questions must be answerable and gradeable using accurate subject knowledge and the task context, without quoting image details.
Return JSON only: {"questions":[{"difficulty":"easy","question":"..."},{"difficulty":"easy","question":"..."},{"difficulty":"medium","question":"..."}]}.`;
  const questionResponse = await askNvidia(questionPrompt, [input.startImage, input.finishImage], apiKey);
  if (questionResponse.error) return questionResponse.error;
  const generated = parseModelResult(questionResponse.content);
  const questions = parseStudyQuestions(generated?.questions);
  if (!questions) {
    return { status: 502, body: { error: "NVIDIA did not generate valid conceptual study questions. Please try again." } };
  }
  return {
    status: 200,
    body: {
      verified: false,
      evidenceVerified: true,
      studyQuizRequired: true,
      terminated: false,
      startedAt: new Date(startedAt).toISOString(),
      finishedAt: new Date(finishedAt).toISOString(),
      studiedMinutes: elapsedMinutes,
      studiedHours: Number((elapsedMinutes / 60).toFixed(2)),
      studiedDuration: formatStudyDuration(elapsedMinutes),
      photoCaptureDates,
      photoFileDetails: photoDetails,
      startClock: imageAssessment.startClock,
      finishClock: imageAssessment.finishClock,
      imageAnalysis: imageAssessment.imageAnalysis,
      checklist,
      questions,
      reason: "The photos match the assigned task. Answer the conceptual study questions to confirm your understanding."
    }
  };
}

async function consultTopic(input, configuredApiKey) {
  const topic = typeof input?.topic === "string" ? input.topic.trim().slice(0, 120) : "";
  const question = typeof input?.question === "string" ? input.question.trim().slice(0, 2000) : "";
  const studentClass = typeof input?.studentClass === "string" ? input.studentClass.trim().slice(0, 100) : "";
  if (!question) return { status: 400, body: { error: "Enter a question before asking AI." } };
  const prompt = `Answer this student's study question clearly and accurately.${studentClass ? ` The student's class/grade is "${studentClass}".` : ""}
${topic ? `Topic: ${topic}\n` : ""}Question: ${question}
Use a concise explanation, define important terms, and include a short example or step-by-step method when useful. If the question is unclear or cannot be answered reliably, say what is missing or what to verify.`;
  const response = await askNvidia(prompt, [], configuredApiKey);
  if (response.error) return response.error;
  const answer = typeof response.content === "string" ? response.content.trim() : "";
  if (!answer) return { status: 502, body: { error: "The AI returned an empty answer. Please try again." } };
  return { status: 200, body: { answer: answer.slice(0, 6000) } };
}

module.exports = { verifyTask, consultTopic };
