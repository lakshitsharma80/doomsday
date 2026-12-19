# 🎮 Doomsday

Doomsday is a browser-based study adventure that turns a real study plan into a five-level block-world campaign. Players register tasks, complete a daily checklist, upload evidence photos, and earn XP while progressing through five themed biomes.

## Creator

Created by **Lakshit Sharma**.

## How the Game Works

1. Watch the first-visit intro and follow the short story and rules.
2. Enter your name and class/grade.
3. Register tasks for the current day. Each level has seven days, and every task needs a title, planned date, and estimated duration.
4. Open the Daily Checklist and complete the tasks for the active day.
5. Upload start and finish photos for a task. The app verifies the evidence and study duration before allowing completion.
6. Earn 15 XP for every completed task.
7. Complete all seven days to clear the level and unlock the next one.
8. Clear all five levels to finish the campaign and receive an in-game reward of 250 credits.

## Campaign and Task Rules

- The campaign contains **5 levels**:
  1. Meadowstead
  2. Mosswood Forest
  3. Redstone Depths
  4. Snowcap Peaks
  5. Sunstone Citadel
- Each level contains **7 days**.
- Tasks per day increase with the level:
  - Level 1: 4 tasks
  - Level 2: 5 tasks
  - Level 3: 6 tasks
  - Level 4: 7 tasks
  - Level 5: 8 tasks
- A task contributes XP only once.
- Unchecking a completed task removes its 15 XP.
- A day is considered complete only when every task in that day is done.
- If the latest planned date for an unfinished day passes, the run becomes **Game Over**.
- Restarting after Game Over resets the current level's task progress while keeping the player's information and task plan.

## Photo and Study Verification

The checklist uses a local server and NVIDIA AI for evidence verification.

Before a task can be checked off:

1. Upload a clear start photo.
2. Upload a clear finish photo containing a readable clock.
3. The selected photo files must have a last-modified date matching the task date.
4. The AI compares the two images with the task title and reported duration.
5. The AI reads both visible clocks and calculates the study duration from them.

The system will reject or request review when:

- The photos are blurry or incomplete.
- A clock is missing or unreadable.
- The times are reversed or unclear.
- The calculated duration exceeds 16 hours.
- The evidence does not match the assigned task.
- The photo date does not match the planned task date.

A matching task may ask three study questions: two easy conceptual questions and one medium or hard question. The player must answer them correctly before the task is marked as verified.

Photo file properties are shown for context, but embedded metadata and file properties are not treated as proof of capture time. The readable clocks in the start and finish photos are the source used to calculate elapsed study time.

## Pages

| Page | Purpose |
|---|---|
| `intro.html` | First-visit video, story slides, How to Play instructions, and replay option |
| `index.html` | Player registration and task planning |
| `dashboard.html` | Player details, XP, current day, and level progress |
| `tasks.html` | Mission plan grouped by day |
| `checklist.html` | Today's tasks, evidence uploads, verification, and XP |
| `map.html` | Five-sector campaign map and live level status |
| `levels.html` | Completed-level history and final reward |

## Core Game Logic

The main state is stored in one browser-local save object:

- `player`: name and class/grade
- `level`: current campaign level
- `totalXP`: lifetime XP
- `levelXP`: XP earned in the current level
- `started`, `gameOver`, `levelComplete`, and `gameComplete`: run state
- `days`: registered days and tasks
- `history`: completed levels

The state is serialized with `JSON.stringify`, stored in `localStorage` under `doomsday-save-v1`, and restored with `JSON.parse`.

XP changes immediately when a task checkbox is checked or unchecked. A level finishes when all 28, 35, 42, 49, or 56 tasks for its level are completed. The app then adds the level to history, advances to the next level, and clears the active day plan.

The map and level history derive their display state from completed entries in the save history. Clearing browser site data deletes the entire save.

## Running Locally

### Requirements

- Node.js
- A modern browser
- An active NVIDIA API key for photo verification

### Start the app

1. Open a terminal in the project folder.
2. Create or update `.env` and set:

   ```env
   NVIDIA_API_KEY=your_api_key_here
   ```

3. Start the local server:

   ```bash
   node server.cjs
   ```

4. Open `http://127.0.0.1:3000`.

Do not open the HTML files directly or use a static-only preview server: photo verification requires the `/api/verify-task` server endpoint.

Restart the server after changing `.env`.

## Build and Tests

Create the static build:

```bash
node scripts/build.cjs
```

The build copies the HTML, CSS, JavaScript, images, and audio used by the site into `dist/`.

Run the test suite:

```bash
node --test test/*.cjs
```

## Netlify Deployment

The `dist/` directory is the published static site. Set `NVIDIA_API_KEY` in the Netlify site's environment variables and deploy the repository. The local `.env` file is not deployed.

The Netlify function forwards verification requests to `verification.cjs`, and `netlify.toml` redirects `/api/verify-task` to that function.

## Project Structure

```text
css/                    Shared Minecraft-inspired styles
js/
  storage.js            localStorage save/load helpers
  game.js               Registration, campaign, XP, deadlines, and verification UI
  intro.js              Intro video and animated story
  audio.js              Sound effects and background music
  particles.js          Page particle effects
netlify/functions/      Netlify verification endpoint
test/                   Node.js test suite
scripts/build.cjs       Static build script
server.cjs              Local HTTP server and verification API
verification.cjs        AI photo, clock, date, and quiz verification logic
photo-metadata.cjs      Image metadata extraction
dist/                   Generated static build
```
