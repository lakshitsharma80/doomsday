DOOMSDAY — STUDY GAME

Open the project:
1. Install Node.js and add an active NVIDIA API Catalog key to NVIDIA_API_KEY in the root .env file.
2. Open a terminal in the project folder and run: node server.cjs
3. Open http://127.0.0.1:3000 in a modern browser. Do not open the HTML file directly
   or use a static preview such as VS Code Live Server; photo verification needs the API.
   Restart the server after changing .env. For a Netlify deployment, set NVIDIA_API_KEY
   in the site's environment variables; the local .env file is not deployed.
4. Use Register to enter a name, class, and ten tasks for each of seven days. New
   tasks are automatically assigned today's date.
5. Start the level, then use Checklist to check off tasks and earn XP.
6. For verification, submit a start photo and later a finish photo for the same task.
   The verifier reads relevant visible text and values from both photos, compares the
   work with the reported task, and shows a step-by-step checklist marked verified,
   not verified, or needs review. AI reads the visible clock in each photo; study
   duration is calculated only from those two clock readings. Photo metadata and the
   server session timer are not used for duration. A readable, unambiguous clock pair
   is required, including for overnight sessions; reversed, unclear, or over-16-hour
   times require review. Blurry or incomplete evidence asks for clearer photos and
   does not start the quiz. A task mismatch also ends without a quiz. The selected
   file's name, size, dimensions, and modified time are displayed separately from
   embedded EXIF/XMP capture dates. File properties are not treated as proof of
   capture time; if a messaging-app copy removed embedded metadata, the capture
   date is reported as unavailable.

The first visit plays all of Intro.mp4 before the animated story and rules.
back.mp3 starts after the intro video, then loops on the intro, dashboard, and
task-list pages only. If the browser blocks autoplay, use the sound toggle to
start it. Replay Intro in the navigation
plays the whole video again. Game data is stored in this browser's localStorage, so it remains
after a refresh or closing the browser. Clearing browser site data removes it.
The Google Fonts import needs an internet connection; system fonts are used if
the font cannot be loaded.

FILES
intro.html       First-visit video intro, animated story, soundtrack, and How to Play rules.
Intro.mp4        Block-world game intro video, played on the first visit.
back.mp3         Background soundtrack for the animated intro story.
index.html       Player registration and the seven-day, 70-task plan.
dashboard.html   Player details, level, XP, day count, and progress bar.
tasks.html       Task plan grouped by day; editable before a level starts.
checklist.html   Today's checklist, task XP, day celebration, and restart.
map.html         Five-sector campaign map and live level status.
levels.html      Completed-level animation and level history.
css/style.css    Shared Minecraft-inspired theme, layouts, and animations.
js/audio.js      Game effects, the sound toggle, and intro soundtrack playback.
js/storage.js    JSON.stringify / JSON.parse localStorage save and load helpers.
js/game.js       Registration, task management, XP, date checks, campaign map, and level rules.
js/intro.js      Video-to-story transition, animated scenes, story slides, and rules demo.
js/particles.js  Floating background particles shared by each page.
