# The Kardashev Project — dev guide

A 3D management sim about the AI boom, for desktop (Windows, macOS, Linux; Steam is the goal). Design doc: `SPEC.md`
(pillars, acts, decisions log).
**One game, one platform (v0.12.0 "All In", SPEC §30):** the pixel-art edition, the web game, the installable web app
(PWA) and the Android app were removed on 2026-11-11. Don't bring them back, and don't add phone or browser support:
the game is the 3D one, shipped as the desktop app.
**No pixel art, no retro options (v0.13.0 "New Faces", SPEC §31):** the logo, the app icon, every portrait and icon,
the end card and the site previews are 3D renders or vector drawings (`art3d/INTERFACE.md` is the direction); the
Classic interface look, the Pixel text font, the CRT filter and the Chiptune soundtrack are gone. Don't add pixel
art or `image-rendering: pixelated` anywhere.
Current build: **v1.1.0 "Small Talk"** (the advisors and Bit speak their campus lines, in the accent of the home city:
see "Voices" under Conventions; and the WebGPU renderer of the 2026-12-02 handoff, its first release) on top of
**v1.0.0 "One Point Oh"** (the final pass: the whole campaign played on one save, in the sim and through the
interface with real clicks, and what that found fixed: the ending's credits could not be clicked past, the tutorial's own
recipe ended in a brownout, saves and stored data that could break the game: SPEC §40) on top of **v0.15.4 "Five Ages"** (a new soundtrack that grows with the civilisation like the interface: garage
funk, city pop, bossa nova, interlocking mallets, a cosmic waltz, on new modelled instruments: SPEC §39) on top of **v0.15.3 "Fine Print"** (the interface combed for 1.0 by three surveyors: no bar down the title
screen's side in any look and the menu fits any window and interface size, a card's choices pinned at its foot,
readable colour on paper and on bright fills, a small-window layout under 1200 px, the finale trackers out of the way,
a bar on the orbit and solar-system views, menu windows that hold still and take the keyboard: SPEC §38)
on top of **v0.15.2 "Way In"** (SPEC §36's last four done: cut walls with a top, Aurora's far trees, the
reactor and the fab seen on a real plot, the gas plant's hut gone; and found there: staff vanished at the edge of
every Act II plant's plot, every view-only place's and at the gas plant's gate, so every building people work in names
its door and they walk round and on what it is built of: SPEC §37)
on top of **v0.15.1 "Loose Ends"** (what the realism pass saw and left, finished: wheels that turn, buildings that go up at the pace of the work, expansions that rise through the old building, the Act II plants, the suppliers' sites and the later places gone over at close range: SPEC §36) on top of **v0.15.0 "True to Life"** (the realism pass on the 3D world: glass and paint on the cars, a real turning circle, trees rebuilt, doors that open, the facility pieces and the later places gone over one by one: SPEC §35) on top of **v0.14.2 "Clear View"** (the globe's strobing square fixed at its cause, see "Shaders must stay defined" below, and a polish pass: shortcuts, skip-ahead, double clicks, settings that do what they say) on top of **v0.14.1 "Distinct"** (colour-blind safe colours reach every look, the Charter's sticky notes included, and they still win with high contrast on) on top of **v0.14.0 "Mission Control"** (the interface grows with the acts: five looks on one layout, from
plywood and paper in the garage to nothing but light at Type I, the title and loading screens included: SPEC §34;
on the first pass of the overhaul: a display typeface, panels that lead with tiles, a build menu with pictures:
SPEC §33) on top of v0.13.3 "Steady Hand" (the Linux app no longer crashes at the first click on the stronger
graphics card: the system engine's GStreamer found no plugins) on top of v0.13.2 "Solid Ground" (the visual bug sweep: feet and cars on their surfaces, car parks, paths,
skies, the globe, the menu film, no emoji in the interface: SPEC §32) on top of v0.13.1 "Strong Suit" (the stronger
graphics card made fast in the Linux app: SPEC §31) on top of
v0.13.0 "New Faces" on top of v0.12.0 "All In" on top of v0.11.0 "Golden Hour" (the grand polish pass on the 3D edition: sky, light and atmosphere on the
campuses, the globe rebuilt, cinematic space views and ending, a 3D interface theme, new sound, photo mode: SPEC §29)
on top of v0.10.1 "Lived In" (the 3D polish pass: globe, roads, grass, farmland, traffic, people with a
working day, far-north daylight: SPEC §28) on top of v0.10.0 "Third Dimension" (the 3D edition in beta, opt-in via
Settings → Display → Edition: SPEC §28) on top of v0.9.4 "Fast Lane" (desktop updates download in pieces over six connections: SPEC §26b) on top of
v0.9.3 "Clear Signs" (new 15×15 dock icons drawn in whole device pixels, the dock badge fix, the desktop
updater's retry on a stalled download: SPEC §26) on top of v0.9.2 "Pocket Size" (the phone pass: tutorial bubbles that fit, a two-column phone menu, no double
cutout gap in the Android app, a top bar that fits, toasts over the ticker: SPEC §25) on top of v0.9.1 "Skip Ahead"
(Coming up + skip-ahead, Act I side goals, Stats, campus moments: SPEC §24) and
v0.9.0 "Easy Start" (the modern HUD layer, How to Play, a 20-step tutorial, advisor tips: SPEC §23), v0.8.1 (the Linux AppImage sound fix) and v0.8.0 "Stakes & Polish" (a whole-game audit for fun, bugs and speed: SPEC §22) and v0.7.0 "Sandbox &
Soundtrack" (M5 steps 1–7) and v0.6 "Type I" (M4.5): the whole v1 campaign is playable end to end — Acts I (The Garage), II (The
Scale-Up), III (The Charter), IV (Planetary) and V (Type I, ending on Kardashev 1.0000) — on top of v0.2 "The Front Door" (website, main menu, tutorial, settings, save slots, PWA and
desktop builds). v0.6.1 "Signs of Life" redrew the diorama people (people.ts, life.ts), lighting and depth, decluttered the world map
and cleaned up the off-world dither. v0.4.2 "Easy Reading" added the readable font (Atkinson Hyperlegible Next), phone fullscreen and the
Android app; v0.5.1 added in-app updates (an Update toast in the game). Release names before 0.12 mention editions, phones and
the Android app: history only.
The website is live at https://thekardashevproject.netlify.app (Netlify auto-deploys `main`, the website only).

## The renderer (SPEC §28, §29)

`play/index.html` → `src/main.ts` builds `Game` with `render3d/stage3d.ts` (three.js `WebGPURenderer` + TSL, automatic
WebGL 2 fallback) and the scenes behind `SceneFactory`. `Game` only knows the `GameStage`/`GameScene` contract
(render/stage.ts); keys and the frame loop are `game/shell.ts`. main.ts adds `html.edition-3d` before the UI renders
(the interface theme is scoped to it). 3D detail = `render3d/quality.ts`
(shadows, AO at half resolution, resolution, MSAA on high only / FXAA below, plants, bevel segments; since v0.11 also
the blur's quality, the ground bump and the globe's extras: high only where it costs). Auto = high only when
`probeGpuInfo()` detects a discrete GPU (plus a 4×4 WebGPU canvas-present probe that automatically falls back to
WebGL 2 if a driver composites blank frames), else medium, plus adaptive resolution in `stage3d.ts` (one frame timed
every 0.7 s via WebGPU `resolveTimestampsAsync` / backend timestamp queries).
Measured on the dev laptop's Intel iGPU on battery, ~1.1 MP: scene ~18 ms, full-res AO +24, 4× MSAA +11, bloom +3.5.
- **The picture (v0.11, SPEC §29; WebGPU + TSL 2026-12-02):** `post.ts` = `THREE.RenderPipeline` (HDR `scenePass` +
  depth) → gated half-res GTAO (`GTAONode` + `DenoiseNode`) → separable depth-of-field blur → bloom → TSL film pass
  (exposure, neutral or ACES `tone`, sharpen, era grade, contrast, vignette, fade) → FXAA below high. A scene asks
  through its `look` (`tone`, `exposure`, `dof`, `contrast`, `sharpen`, `saturation`; defaults = neutral, as the globe
  and space use). `atmosphere.ts` implements campus atmosphere natively in TSL via `scene.fogNode`
  (`createCampusFogNode`) and `CampusStandardNodeMaterial` / `CampusPhysicalNodeMaterial` (registered on
  `renderer.library.materialNodes` via `installCampusMaterials`): aerial haze, the lamp field (light pools drawn from
  above into a `HalfFloatType` `RenderTarget`: `lightPool` in kit.ts puts them on `LAMP_LAYER`), sky reflections under
  roughness 0.6, wet ground, and drifting cloud shadows (`hasClouds`); scenes without `scene.fogNode` compile all
  atmosphere code out, so pieces need nothing. `campus/sky.ts` = the TSL dome (sun, moon, clouds, stars, aurora) and
  the light keys by sun altitude (`KEYS`: colours, intensities, haze, exposure). Tune the look there, not per piece.
- **Scenes:** `globe/` (globeScene: Earth from `earth.ts` + `bake.ts` (climate, lights) + `space.ts` (stars, Sun,
  aurora) + `markers.ts`: biome/land/relief/region textures + shader with real-time sun, city lights, weather, region
  tints, heat haze; `layerData.ts` = what the layers read from the game (site visibility, cables, lanes, the Charter's
  map view, the orbit); `layers2/3/45.ts` = Act II cables/fiber/lanes · Act III megaproject
  patches, HVDC, satellite, liftoff · Act IV–V supergrid, fusion/rectenna glows, banners, garden/forge), `campus/`
  (campusScene: every site — build sites on plots (`layout.ts`), view-only places (`viewOnly.ts`: Act II set pieces via
  `setPiecesFor`, Act III–V via the planner `act3Plan` + `act3Key` rebuilds in `plan.ts` / `plan5.ts`, with `planKit.ts`
  for builder colours, bloc banners and yard flags; `tests/site-plan.test.ts`), sceneries: campus, geneva (lake),
  offshore, launch coast, moon, space (no ground), habitat (`habitatShell.ts`), asteroid (curved ground); `ground.ts` =
  ten backdrops to the horizon, `sky.ts` (real sun at the site, weather, lunar/space/habitat modes), `weather.ts`,
  `water.ts` (lakes and seas cut from the ground grid), `life.ts` (rigged people, advisors, Bit, traffic)),
  `orbit/orbitScene.ts` (Act IV–V), `system/systemScene.ts` + `swarm.ts` + `cinematic.ts` (Act V + the Type I
  pull-back), `space/` (their shared kit: backdrop, Sun, bodies, ribbon lines), the TourDirector (every shot;
  each campus shot has a `light` and a camera `move`: `CampusScene.direct`). Photo mode: `ui/PhotoMode.tsx`,
  `game.photo`, `Stage3D.capture`, the campus's `setHour` / `setWeather` / `setLens` / `blur`. The 3D interface theme is
  CSS only, scoped to `html.edition-3d`: `render3d/edition.css` imports `render3d/ui/*.css` (tokens, art, menu, hud,
  cards, acts); the loading screen is in `play/index.html`. Scenes free their GPU memory in `destroy()` via
  `disposeObject` (kit.ts: skips anything with `userData.shared`, e.g. model materials, cached kit textures, the
  Earth's textures); a campus rebuild frees the old world too.
- **Pieces:** `campus/registry.ts` maps facility types (`act1.ts` + `act1/*.ts`, `plants2.ts`) and set pieces (`industry.ts`,
  `act3sets.ts` → `sets/*.ts`; footprints in `act3sizes.ts`) to builders returning `Piece` (pieces.ts). Conventions
  and the lab: `art3d/PIECES.md`; lab page `/play/lab.html?piece=…|set=…` (dev). Art direction: `art3d/DIRECTION.md`.
- **Meshy:** `tools/meshy.mjs` (concept image first with one style brief; `--char` = rigged people), `tools/glb-tex.mjs`
  shrinks textures into `public/3d/models/` (people: the `_walk.glb`, `--size 1024`); models load on demand
  (`models.ts`: PEOPLE at boot, advisors/astronaut/TOWNSFOLK when a scene needs them; the lab's `?people=1|town`
  lines them up). The app carries them in its bundle (`dist/3d/models/`).
- **Heights on a plot (v0.13.2):** the plot's pad tops out at 0.12 (`pad()` in pieces.ts), so a piece lays its
  slabs, asphalt and aprons with their tops at 0.14–0.15 (lower is buried) and markings a centimetre above. People
  stand on `walkH` (campusScene: ground, pads and pavements, a building model's low decks: `deckOf` in models.ts);
  parked cars are stood on whatever is under them by `settleCars` (life.ts). Paved paths: routed round car parks on
  their own map, or laid by the piece itself (`Piece.walks`). **Doors (v0.15.2):** a piece names where people go in
  (`Piece.doors`; without it, the middle of its footprint's front edge, where staff vanished on open ground at every
  Act II plant); a busy piece reads what people walk round and the floor underfoot off its own geometry
  (`walkBlockers`, `walkFloor` in pieces.ts: the Act II plants, whose paving tops out at 0.18–0.22, so `walkH`
  stands people on it). View-only places' set pieces do the same, read by the scene, and a set piece that names no
  door has no staff (a yard, a field, a build site): v0.15.2, SPEC §37.
- **Plants (v0.15):** every tree, bush, cactus and tuft is built in code in `campus/trees.ts`, as a model-maker
  builds them: a trunk and limbs (`tube`), a dark heart of foliage (`blob`), a shell of leaf sprays (`card`: quads
  cut out by one painted leaf sheet's alpha, drawn in `leafTexture`, lit by the whole crown's roundness, not the
  card's). Kinds come in variants and two levels of detail; `plantField(kind, placements, { far, shadow })` mixes
  the variants (one instanced mesh each, one shared material that sways the foliage in the wind:
  `treeUniforms.uTreeSway`, 0 with Reduce motion). `ground.ts` plants the land: the full trees within `NEAR_R` of
  the campus, the plain ones beyond (v0.15.1 added `blossom`, `cypress` and `flower`, a flower head planted in its own colour:
  `Placement.c`), sagebrush instead of leafy bushes in dry country, and no tall kind in the
  meadow south of the highway (the low views of a campus are taken from there). A piece that wants a plant calls
  `plantField` (the older `treeField(kind, at)` still works). A place the camera roams (Aurora) plants with
  `plantPatches(kind, at, reach)` (v0.15.2): 40 m patches, each a THREE.LOD, full plants within `reach`, the plain
  ones beyond. The Meshy trees are gone; rocks and cows are still models. Measured on the Intel card at Medium: 3.5 ms a frame for the plants, against 4.7 for the old ones.
- **Vehicles (v0.15):** `models.ts` gives everything on wheels its own material (`carMaterial`): glass (the
  texture's dark, cool texels above the wheels, never a level roof: thresholds per model in `CAR_GLASS`) goes
  smooth and near-black so it mirrors the sky, and `paintCar(obj, pick)` turns the body colour to one of
  `CAR_PAINTS` in the shader (the body's own hue is read off the texture when the model loads; a white body is
  tinted instead). `parkedCars` never parks two of one colour side by side. A new model must be drawn with dark
  blue-grey glass (say so in the concept) and gets a row in `CAR_GLASS`. Lamps (`vehicles.ts lampsFor`) are set
  on the bodywork by a ray from ahead and behind, once per model. Vehicles on the campus roads wait for anyone
  on foot in their way (`Traffic.walkers`).
  Wheels turn and the front ones steer (v0.15.1): `findWheels` finds them from the mesh when a model loads (the clumps of vertices on the
  ground are the contact patches, a circle fitted to each one's underside gives axle and radius) and marks their
  vertices with `aAxle`; the vehicle's shader turns them by `uCarSpin`. Parked cars share materials (spin 0); a
  vehicle that drives gets its own through `drivenCar(obj)` (its TSL `positionNode` applies to shadows too, so the
  shadow's wheels turn without a separate depth material) and Traffic sets its `spin.value` (x: turned, y: steered,
  from the turn being made and the wheelbase). `CAR_GLASS`'s
  `cab` limits the paint to the front share of the length (the flatbed: its deck and straps are its cab's colour).
- **How a piece goes up (v0.15.1):** `builtHeight(piece, p)` (pieces.ts) is the height to clip at: it follows how
  much wall there is at each height (a curve made once per piece from its triangles; floors and roofs count a
  quarter), so the low buildings take most of the build and the stack follows. `clipAbove(obj, y, below)`:
  anything with `userData.plant` or `userData.late` (parked cars: `parkedCars` sets it) is hidden while a clip is
  on; `below` cuts away what is under y. An expansion (`f.upgrade`) keeps the old tier's piece (`Entry.old`) and
  cuts it away from the ground up as the new one rises through it; solar, battery and wind add rows through
  their own `progress` (0.55 → 1). The reactor restart is never clipped (an old plant, cold until it opens).
  The lab page's `progress=` does the same. The cut is drawn as one (v0.15.2, now `withCutPlane` in `tsl/clip.ts`,
  called by `clipAbove` in `pieces.ts` via `maskNode`/`maskShadowNode` + `diffuseColorHook`, since `WebGPURenderer`
  ignores legacy `material.clippingPlanes`): where the view ray crosses the cut within a wall's thickness
  (0.35) of the surface a pixel shows, the pixel is the wall's top, lit level; the rest of the inside is bare. A part
  a piece rebuilds round a model is taken out of the model copy with `cutOutOfModel` (models.ts: the gas plant's hut).
- **The road's end, doors, the yard (v0.15):** the frontage road ends in a turning circle (`roads.ts`: `bulbAt`,
  `bulbMesh`, `bulbHalf`; the island, the barrier and its planting in `buildRoads`); deliveries drive round the
  island (`RoadNet.turn`). Doors open: `campusScene.buildDoorways` puts a leaf (the wall's own colour, read
  where a ray from the step meets it) over a dark doorway at every door people use, `people.doorBusy` swings it,
  and `Door.in` is how far in they walk to be out of sight. The grid substation has a fenced gravel yard
  (`dressStatic`). Lamp posts, poles and street trees are on the walk map (`placesNow` extra).
  Since v0.15.1 doors open inwards (out, a leaf swept through whoever was arriving), a launch site on plains or
  desert has no sea (`inland()`), `streetLamp` is a tapered column with a swept arm, the deck grid under
  people's feet (`DECK_CELLS`) is 192 a side, and `Crowd.add(…, { lope })` is the Moon's low-gravity stride.
- **Helpers' parts worth knowing (v0.15.1):** `litSign()` (plants2/parts.ts: a painted sign lit at night),
  `xfmr()` and `parkVehicle()` (industry/common.ts: the Act II transformer; a lorry or van at a dock that
  `settleCars` stands and that is away at night), `modelWindows()` (act1/lab.ts: lit panes laid on a Meshy
  model's own windows; `ortho.mjs` in that session's scratchpad measured them), `basinWater()` (Geneva and
  Aurora: the scene's `waterMaterial` in a built basin), `Hab.walk` goes there and back unless `loop: true`,
  `spacewalker().tie()`, and the megaprojects' build pieces take the design (`sets/mega/build.ts`; pumped hydro
  builds as `pumpedHydro` with `variant: 'build'`).
- **Shaders must stay defined (the globe's "strobing square", fixed in v0.14.2):** WebKitGTK's GL path turns
  undefined GLSL into NaN where Chrome's happens not to, and the bloom spreads one NaN pixel into a large flashing
  square (one injected NaN blacked out a whole frame). So: never `pow()` a base that can be negative, including
  `1.0 - dot(unitA, unitB)` (it rounds below 0: clamp with `max(…, 0.0)`) and squares written `pow(x, 2.0)` (write
  `x * x`); no `normalize()` of a vector that can vanish; no derivatives or implicit-LOD lookups after a `discard`
  (take `dFdx` first, then `textureGrad`); `centroid` varyings on geometry seen edge-on under MSAA (the aurora). The
  bloom's high-pass and the blur pass sanitize non-finite pixels in TSL (`isNaN`/finite guard), so a NaN shows as a
  black dot: still find its cause. Under WebGPU/WGSL also keep `smoothstep(lo, hi, x)` ascending (`lo < hi`), hoist
  `fwidth`/`dFdx`/`dFdy` and mipmapped `texture()` outside non-uniform branches (or use explicit `.level(0)`), and
  guard `acos`/`atan(0, 0)` and `pow(max(x, 0), p)`. Never store Three.js nodes or textures in `material.userData`
  (`NodeMaterial.copy()` runs `JSON.parse(JSON.stringify(userData))`); register owned textures via `trackTextures()`
  in `kit.ts`. Check in WebKit/WebGPU if debugging driver-specific NaNs.
- **Automatic visual checks** (`tools/qa/`, with the dev server and the headless Chrome below running; `PLAYWRIGHT=`
  as for gen:assets, `CDP=` / `BASE=` to point elsewhere): `feetcheck.mjs <sites> [hour]` (feet and wheels on the
  surface), `bumpcheck.mjs <sites>` (nobody inside something solid), `floorcheck.mjs [filter]` (no floor buried
  under a pad, no car off its surface, across every facility tier and set piece), `doorcheck.mjs <sites>` (v0.15.2:
  every door people use has a wall behind it and a way in from the gate; set pieces too, those that name no door are
  listed as unstaffed). All read zero: run them after touching
  people, paths, pads, doors or a piece's ground-level parts. The menu's world has few of the buildings: `SETUP=<file.js>`
  (feet, bump and door checks) runs an async function body in the page first, say `game.startNew({ act2: true, … })`
  and facilities pushed onto sites with `status: 'online'` and a `tier`, and the campuses are then that company's.
  The tools close their page when done; a script that only disconnects leaves a running game in Chrome (thirty of
  them stopped it answering).
- **The interface, played** (v1.0, `tools/qa/ui/`): `page.mjs` keeps one game page in the QA Chrome and runs a script
  from stdin against it (`page`, `ev`, `shot`, `sleep`, `days`, `SCAN`; `PLAYWRIGHT=`, `CDP=`, `BASE=`, `OUT=`);
  `fullplay.js` plays the whole campaign on one save with real clicks (every card, act card, briefing, plan screen,
  time-lapse, report, the ending to the end card and back: ~12 minutes; `SIZE=1280x800 DIFF=relaxed TAG=deck`);
  `survey.js` opens every panel and tab of every act at three sizes; `scan.js` is what both read the screen with (bad
  figures, emoji, cut text, parts off the window, tooltips nobody can reach, broken pictures). Run `fullplay.js`
  before a release: it is how the credits that could not be clicked past were found. A `.ts` edit does not reach an
  open page's modules: `--fresh` after editing. To run it while editing, serve a frozen clone on another port
  (`git clone --local . <dir>`, link `node_modules`, `npx vite --port 5321`) and point `BASE=` at it.
- **QA:** headless Chrome on the dev laptop's RTX is far faster than SwiftShader and shows the high preset as players see
  it: `__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json
  google-chrome-stable --headless=new --remote-debugging-port=9222 --use-angle=gl-egl --ignore-gpu-blocklist` and
  Playwright's `connectOverCDP`. Campus hooks: `setLight('dawn'|'morning'|'noon'|'golden'|'sunset'|'dusk'|'night')`,
  `setHour(h)`, `setWeather('rain'|…|null)`, `aim(...)`; freeze a tour shot with `tour.index = i - 1; tour.nextShot(false);
  tour.running = false`. Otherwise: headless Chrome + `--use-angle=swiftshader`; stub Vite's `@vite/client` with a working `updateStyle` (else no
  CSS) when other edits would hot-reload the page; campus `aim(x, z, dist, yaw, pitch)`; `game.updateSettings({ dayNight:
  false })` pins local noon; `tests/render3d-layout.test.ts` checks every place's layout. Adaptive resolution is off
  under automation (`navigator.webdriver`). Real-GPU timing: Chrome with `--use-angle=gl-egl` (the Intel iGPU), or the
  desktop app (`npx tauri build --debug --no-bundle --config '{"identifier":"…test3d","build":{"beforeBuildCommand":""}}'`
  after `npm run build`, scratch XDG dirs + the WebKit inspector, see the update test below; WebKit's Runtime.evaluate
  doesn't await promises). `window.quality3d` is the live detail level. The game page in dev is
  http://127.0.0.1:5317/play/ (the browser is a development tool only: players get the desktop app).

## Commands

```bash
npm run dev           # Vite dev server → http://127.0.0.1:5317 (the game at /play/, the website at /)
npm run build         # typecheck (tsc 7) + the game → dist/ (play/index.html; what the desktop app bundles)
npm run build:site    # typecheck + the website → dist-site/ (index.html; what Netlify serves: no game in it)
                      # (vite.config.ts: KP_TARGET=site picks the website; each build drops the other's public/ files)
BALANCE=1 npx vitest run tests/balance.test.ts   # the balance report: every act's bot × Relaxed/Standard/Hard × seeds
                      # (BALANCE_ACTS=4,5 BALANCE_SEEDS=21,7 BALANCE_DIR=…; Act I searches 24 plans per run)
npm test              # vitest: sim determinism, Act I bot, Act II bot (preset → IPO), Act III bot (preset → renewal),
                      # Act IV bot (preset → jumps → the Heat Wall), Act V bot (preset → eras → Solar Maximum → Type I),
                      # the whole campaign on one save (garage → Type I, and a save/load every 97 days changes nothing),
                      # every random card shown and answered in six states, damaged saves and stored data,
                      # offline, saves, routing, the site planner and the 3D layouts
CAMPAIGN=1 npx vitest run tests/campaign.test.ts   # the campaign matrix: difficulty × seed, founders, home sites, how
                      # cards are answered (first / last / random), event rates, rival paces, reloads: 54 campaigns,
                      # ~15 min; CAMPAIGN_DIR=… for campaign-matrix.md
node tools/voice/voice.mjs [--only juno,bit] [--dry-run]   # speak every voiced line that is missing or changed
                      # (ElevenLabs, at build time) → public/audio/voice/ + its index.json; prunes lines no longer in
                      # the game. Each take is transcribed and retried if misread. `--dry-run` first: it prints the cost
node tools/voice/cast.mjs audition|pick|remix|page   # the cast: design voices, keep one, give an advisor another
                      # region's accent; listen at audio-src/voice/casting/index.html (gitignored)
npm run gen:map       # rebuild src/content/generated/worldmap.bin from Natural Earth (tools/raw/)
PLAYWRIGHT=<playwright's index.mjs> npm run gen:assets [-- logo|icons|og]
                      # re-render the 3D logo (public/logo.png; letter outlines in tools/brand/glyphs.json), the app
  #icons (public/icons, favicon, electron/icons incl. ICO/ICNS) and the social card. Needs
                      # Playwright + Chrome: it starts its own Vite and a software-rendered Chrome (about a minute);
                      # CDP=http://127.0.0.1:<port> / BASE=<dev server> reuse running ones. The website's still globe:
                      # node tools/og3d.mjs globe
node tools/thumbs.mjs [type…]   # the build menu's pictures (src/assets/build/*.webp): every facility type shot in
                      # the piece lab. Needs the dev server, the headless Chrome below (CDP= / BASE=) and ImageMagick.
                      # Run it after changing a facility's 3D piece.
npm run desktop:dev         # Electron desktop window on top of the dev server
npm run desktop:build       # local Electron desktop build → dist-desktop/
npm run desktop:build:steam # Steam desktop build (KP_STEAM=1: GitHub self-updater disabled)
PREVIEW_DIR=/some/dir npx vitest run tests/dock-icons.test.ts   # writes icon-sheet.svg (every icon, dock icon, medal)
                      # Contact sheets in the dev server: /play/icons.html (?group=…&sizes=…&mag=6&bg=hud|gold|light)
                      # and /play/portraits.html?set=advisors|ages|ceos|governors|bit|ais|moods; the piece lab is
                      # /play/lab.html. None of the three is in the build.
```

In the browser console, `window.game` is the live `Game` (state, actions, `setEraOverride(0..3)`, `enterDiorama(siteId)`,
`showMenu()`, `tutorialRestart()`, `replayBriefings()`, `startNew({ ..., act3: true })`). To fast-forward in QA, import
`/src/sim/tick.ts` in the console and call `tick(game.state, game.ctx)` in a loop (then `refreshStats` + `game.notify()`):
an automated or off-screen Chrome window throttles requestAnimationFrame to ~1 fps, which also throttles the game clock.
The test bots import fine in the console too (`await import('/tests/helpers/act3bot.ts')` → `botDay3(game.state)` before
each tick) to play an act forward on autopilot.
Screenshots for the website: in dev, the page can POST a PNG to `/__screenshot?name=<name>` (Content-Type `image/png`, same origin only) and it lands in `public/screenshots/`.

## Architecture

```
index.html          the website (landing page) → src/landing/   (built by `npm run build:site`)
play/index.html     the game → src/main.ts (+ play/lab.html, the dev piece lab)   (built by `npm run build`)
src/
  sim/        PURE game logic — no DOM, no Pixi. Deterministic (seeded RNG in state).
    types.ts      GameState and friends (everything serialisable); GameMeta = difficulty, founder, custom start
    state.ts      newGame(opts) + SAVE_VERSION
    tick.ts       one game day: construction → supply → stack → power → compute → economy → capital/politics/rivals
                  → license → rivals' models → stats → jobs → finale → objectives → act phases → events
    model.ts      shared formulas (costs, tiers, plots, chip pools, materials, capability, K, crisisCost) — UI previews use these too
    actions.ts    player actions; validate → spend → mutate → Result {ok | reason} (Act II actions at the bottom)
    power.ts / supply.ts / ai.ts / economy.ts / events.ts / offline.ts   (see SPEC §11)
    act2.ts       Act II framework: beginAct2, phases (1 Gigawatts · 2 The Stack · 3 The Race · 4 The Crunch · 5 done),
                  Series B / race / finale triggers, the "Start at Act II" preset (newAct2Game)
    act3.ts       Act III framework: beginAct3, Charter phases (1 Founding · 2 Build-Out · 3 Frontier · 4 Threshold ·
                  5 Renewal · 6 done, kept in s.charter.phase), the Mandate trigger, the "Start at Act III" preset
    charter.ts    the Kardashev Project: treasury + dues, partners, tenders/bids/projects (trouble, completion effects),
                  missions, compute access, Legitimacy / political capital, conflict of interest, the blind trust
    charterInit.ts / charterView.ts   the Charter's starting state · read-only views for the map, dioramas and UI
    world.ts      Act III world energy: per-bloc TW + clean share, growth from Charter spillovers, the carbon budget
    council.ts    resolutions, forecasts, sessions every 90 days, whips/favours, factions, walkouts, the Concord
    frontier.ts   the safety regime: world alignment vs the frontier (world safety margin), the compute cap and
                  your own run licences, rival incidents and licence requests
    trustee.ts / desk.ts   the blind trust's autopilot · the Charter desk (Mira, Juno, Sol, Penny, Kip, Bit)
    threshold.ts  The Threshold (grid · frontier · council fronts), the renewal vote and the ending
    act4.ts       Act IV framework: beginAct4, stages in `s.planet.stage` (0 Mandate · 1 Supergrid · 2 Fusion Age ·
                  3 High Frontier · 4 Heat Wall · 5 done), stage gates, `planetChecklist` (live); act4preset.ts =
                  "Start at Act IV" (the Act III preset fast-forwarded to 2045)
    sandbox.ts    sandbox mode: `meta.sandbox` switches (unlimited money, research fast/all, overnight builds) and
                  scenario sliders (politics, climate, shocks, chips) read by the sim's formulas; `tickSandbox` daily
    plans.ts      five-year plans and time jumps (real daily ticks with `flags.offline = 'jump'`), the planner that
                  posts/awards contracts by priority, autopilot for events (first enabled choice), the report + Bit's diary
    supergrid.ts / provinces.ts / climate.ts / fusion.ts / orbit.ts (+ the Moon) / airegions.ts / heatwall.ts
                  the Act IV systems; planetInit.ts (starting state), planetView.ts (read-only views for map, orbit,
                  dioramas), planetPreview.ts (a ready-made ~2062 world for previews and tests)
    act5.ts       Act V framework: beginAct5, stages in `s.system.stage` (0 Thermal Line · 1 Foundries · 2 Swarm ·
                  3 Last Climb · 4 Solar Maximum · 5 Type I), stage gates (big decisions queued at each gate),
                  `typeIChecklist` (live); act5preset.ts = "Start at Act V" (the Act IV preset compressed to 2068, due dates
                  moved along with the calendar)
    eras.ts       era plans and jumps (like plans.ts; `eraStep`, the Act V planner incl. claims, `setLevers`), the last
                  climb (a jump that stops on K 1.0000 → `reachTypeI`), the era report + Bit's diary
    foundries.ts / asteroids.ts / swarm.ts (+ the Thermal Line, the dividend) / longevity.ts / earth.ts (garden ↔ forge)
                  / minds.ts / solarmax.ts / ending.ts (epilogue picks, campaign stats)   the Act V systems;
                  systemInit.ts, systemView.ts (read-only views for the solar-system view, orbit extras, map, dioramas,
                  portraits: castAge, bitForm, deskHolder), systemPreview.ts (a ready-made ~2084 world)
    upcoming.ts   read-only "Coming up": builds, upgrades, chips (whole orders, estimated), grid, the run, research, Act III
                  projects/bids/Council, soonest first; Acts IV–V return [] (they jump). `game.skipTo(day)` skips ahead
    network.ts    regional inference markets: private graph (fiber, leased/own cables), serve efficiency, contracts first
    stack.ts / politics.ts / capital.ts / rivals.ts / jobs.ts / finale.ts   (see SPEC §17)
  content/    data: regions, sites, facilities (with tiers), techs, companies, events (+ events2.ts for Act II), objectives,
              advisors, cities, difficulty.ts, fieldGuide.ts, changelog.ts (parses CHANGELOG.md), campusLines.ts (what the
              advisors say when you click them on campus)
              Act II: network.ts (cables), stack.ts (deals, mines, materials), politics.ts (export rules, treaties,
              sovereign deals), capital.ts (customers, Series B, board, finance), rivals.ts (rival prefs, startups), jobs.ts
              Act III: charter.ts (partners, contract kinds, HVDC routes, missions, bloc economics, factions, access,
              CHARTER numbers), council.ts (resolutions), events3.ts; sites.ts adds the Charter HQ, 12 megaproject
              sites (kind 'mega') and 5 launch candidates (kind 'launch')
              Act IV: planet.ts (PLANET numbers, provinces, the AIs, fusion designs, supergrid routes, priorities, the
              cast), events4.ts; the 12 Act IV contract kinds live in charter.ts (ACT4_KINDS); MOON_SITE (kind 'moon')
              is in SITE_BY_ID but not in SITES (no map marker, no sea route)
              Act V: system.ts (SYSTEM numbers, asteroids, seed places, era priorities, Solar Maximum fronts, CAST5 and
              successors), decisions.ts (the big decisions: EventDefs with `big: true`), events5.ts, epilogues.ts; the 9 Act V
              contract kinds live in charter.ts (ACT5_KINDS, `vstage`); SPACE_SITES (yards, ring, habitat, asteroids) are
              in SITE_BY_ID but not in SITES, like the Moon
  world/      map raster decode + sea router (A* over 0.5° ocean, carved canals, closable chokepoints) + sun position
  render/     Three leftovers with a historical folder name (nothing here draws pixels any more):
    stage.ts      `GameStage` / `GameScene` / `PixelPointer`: all `Game` knows about what draws it (Stage3D implements it)
    palette.ts    master palette + era grading (Smog & Silicon → Grid Rush → Solarpunk Bloom → Orbital Dawn → Swarmlight);
                  the 3D post pass reads the era; pieces, plans, icons and portrait looks name colours by palette key
    endcard.ts    the Type I end card: a 1920×1080 2D canvas over a capture of the ending's solar-system scene
                  (`SystemScene3D.atCardPose`), the run's numbers in the interface typeface, the logo small
  render3d/   the renderer (three.js `WebGPURenderer` + TSL, automatic WebGL 2 fallback): see "The renderer" above
    tsl/          shared TSL helpers: `clip.ts` (plane clipping + `withCutPlane` cap), `math.ts` (safe WGSL helpers),
                  `sprites.ts` (instanced billboard quad fields replacing `THREE.Points` >1 px for WebGPU point-size parity)
    portraits/    every face in the interface, rendered live from 3D busts: looks.ts (the look data per advisor, CEO,
                  delegate, governor; ages; `bitModel(gen)`; no three.js, safe for the sim and tests), portraits.ts (the
                  API panels call: `portraitUrl(id, mood, bitGen, age)`, `ceoPortraitUrl`, `governorPortraitUrl`; returns a
                  URL at once, a cached JPEG or, past 16 ms of new faces in one render pass, a stand-in that is swapped
                  when the bust is ready; `warmPortraits()` runs behind the loading screen), studio.ts (one extra 240 px
                  `WebGPURenderer` sharing `probeGpuInfo()`, rendering 480×480 HDR into a `RenderTarget` and developing via
                  a TSL `QuadMesh` pass onto a non-MSAA canvas for synchronous `toDataURL`), head / hair / dress / backdrop /
                  bust (people: five moods, four ages, 30 hair styles, the extras), bit.ts (Bit's generations 0–11),
                  avatars.ts (Apex, Weft, Sapling, Chorus)
  game/
    game.ts       orchestrator: state, clock, scenes, slots, settings, tutorial, menu/tour, UI subscriptions, sound
    tutorial.ts   Bit's guided steps (20 since v0.9: the loop, the dock, a typical day, How to play): text, target (`data-tut`
                  attribute or `site:<id>`), done(g) check
    tips.ts       advisor tips: one-off nudges after the tutorial (slow clock, idle lab, empty hall, brownout, rentals, margin,
                  runway, the long Bit-2 wait) when a condition holds N game days; `meta.tipsSeen`; never stop the clock
    moments.ts    campus moments: a "take a look" card (the tip card, `kind: 'moment'`) when a big build or a megaproject
                  stage finishes; Acts I–III, one per 45 days, memo seeded from what exists so loads/skips don't replay
    chart.ts      the Stats panel's history: `sampleChart` writes one point a month to `meta.chart` (after ticks, skips, jump
                  and era steps, loads); old saves back-filled from the finance history
    briefings.ts  Act II (`b-*`), Act III (`c-*`), Act IV (`d-*`) and Act V (`e-*`) unlock briefings: the owning advisor's 1–3 step
                  spotlight, shown once (each act's briefings only fire in that act)
    showcase.ts   the fake "day 900" world the menu tour flies over
    tour.ts       TourDirector: globe glides + campus cuts behind the main menu; Act III–V shots borrow the preview
                  worlds (`act4PreviewState`, `act5PreviewState`) and the orbit and solar-system scenes
    playtest.ts   the playtest report (real time per act from `meta.log`, the notes) that Settings → Data → Log saves
  ui/         Preact DOM overlay (crisp text). components.tsx has useGame()/Icon/Portrait/Bar/Panel/Toggle/Choice/Window
    icons.ts      the interface icons (123, SVG on a 24 grid, a few lines each, drawn with iconKit.ts: shapes and
                  three-tone lighting from palette keys; `iconUrl(name)` = a cached data URL); dockIcons.ts = the dock's
                  richer icons on a 32 grid (DockIcon.tsx: dock + How to Play's panel list); medals.ts = achievement
                  medals; logo.ts = the 3D logo's URL (public/logo.png); sitePreview.ts = the home sites' relief maps,
                  drawn in 2D from the globe's baked textures while the title screen idles
    panels/Act2Panels.tsx  Team (advisor jobs), Deals (supply · customers · companies), Blocs, Board & debt, Crunch tracker
    panels/Act3Panels.tsx  Charter (overview · contracts · missions · partners · world), Council, Charter desk,
                           own-run licence box, Threshold tracker, Charter HQ / megaproject / launch inspectors
    panels/Act4Panels.tsx  the Planet panel (overview · provinces · grid · fusion · space · climate), the plan screen,
                           the jump time-lapse overlay and report, the Heat Wall tracker, Act IV complete
    panels/Act5Panels.tsx  the System panel (overview · Earth · foundries · asteroids · swarm · minds · people), the era
                           plan, the era overlay and report, the Solar Maximum tracker, the Type I ending (cinematic,
                           epilogues, credits, stats, end card); game.ending drives it
    base.css      fonts, palette vars, frames, buttons — shared by the game and the website (`.frame` reads --frame-bg/-edge/-shadow)
    Foot.tsx      the strip along the foot: the latest news, what is coming (click to skip to it); Juno's kept note
    WorldNotes.tsx  notes pinned to a campus's buildings (remarks, the ring and card for the one under the pointer):
                  placed each frame from `CampusScene.plotAnchors()`; drawn per look in `render3d/ui/looks/notes.css`
    styles.css    the HUD (its `max-height: 520px` / narrow-window rules date from the phone days: harmless, never hit in
                  the app's 960×540 minimum window; leave or prune, don't extend)
    modern.css    the modern HUD layer (v0.9): softer frames, accent rules, hairlines, motion. Its rules are scoped
                  `:where(html:not(.ui-classic))` and the theme's `html.edition-3d:not(.ui-classic)`: always true since
                  v0.13 (nothing sets ui-classic). Leave the selectors: stripping them changes which rules win
    menu/         MainMenu, NewCompany, SettingsScreen (tabs; used in menu and in game), FieldGuide, InfoScreens,
                  HowToPlay (the handbook: content/howToPlay.ts; menu item, dock ? button, ? / F1, `game.openHowTo(topic)`)
    Tutorial.tsx  spotlight + Bit bubble; Overlays.tsx: FPS, update toast, decision pill, confirm, the graphics-card
                  dialog (`GpuNotice`: the restart question, the 20-second trial, a trial that was undone)
  landing/    the website (v1.0 redesign for Steam, 2026-11-22; its own CSS, not the game's base.css): a hero reel
              recorded from the game (public/media/reel.mp4 + reel-720.mp4 for small screens, captions cued in
              main.ts `REEL`; the poster public/screenshots/hero.webp; a still with reduced motion or data saver), the
              pitch, a bento, the five acts (each with its era's colour: the nav's K read-out climbs 0.7290 → 1.0000
              and `body[data-era]` moves the accent as they scroll past; a rail beside them from 1500 px), the five
              interface looks in tabs, a gallery (two 2×2 shots + seven: keep the count so the grid has no holes), the
              K scale with the game's own globe (`globe3d.ts`, `WebGPURenderer` + WebGL 2 fallback baked when the section
              is near; without GPU public/globe.png), extras, the three latest CHANGELOG releases, the closer. **Steam only, no downloads**
              (the user, 2026-11-22): every button reads `STEAM_APP_ID` in `landing/steam.ts`: empty = "Coming soon
              to Steam" badges; set = "Wishlist on Steam" links and Steam's widget in the closer. Every picture is a
              still from `tools/trailer/capture.mjs all --still` (4K PNGs) saved as 1920 + 960 (`-sm`) WebP; the reel
              is the same tool's clips (`--fps 30`) cut with ffmpeg xfades and two-pass encoded to ~6.7 / 3.2 MB.
              public/media/ is kept out of the app's build (`NOT_IN_APP` in vite.config.ts). The OG card:
              `tools/og3d.mjs` (from art3d/site/og-source.png); the still globe was taken on the GPU Chrome (og3d's
              software-rendered `globe` mode came out blank). public/sw.js + the redirects in netlify.toml retire the
              old web game for browsers that had it installed: keep both for a good while
  platform/   platform.ts: the desktop shell (quit, fullscreen, in-app updates, opening links, saving files); a plain
              browser tab in dev falls through to downloads and document fullscreen. Files (`saveImage`,
              `saveTextFile` → a `Saved` path, `savedNote` for the message): the desktop app writes them itself
              (electron/savefile.mjs, the `kp:save-file` IPC handler: pictures → Pictures/The Kardashev Project,
              the rest → Documents/The Kardashev Project, no overwrites)
  save/       save.ts (5 slots + index, migrate(), export/import), settings.ts (+ applyCssSettings), guide.ts (Field Guide unlocks),
              achievements.ts (per-device achievement store: unlocked, advisors met, places visited)
  audio/      Synthesised in WebAudio (v0.11: SPEC §29), except the spoken lines (voice.ts, below). engine.ts (the
              mix: sfx / music / ambience / voice buses, each
              with a dry path and two shared sends (a generated hall, a tempo-synced echo), then sub filter → glue
              compressor → limiter → ceiling; one look-ahead timer for every sequencer; devicechange + clock-stall
              auto-rebuild so Bluetooth/USB output switches recover live; `renderOffline` for measurements),
              music.ts (which track plays; `setMusicMood`; the menu's theme.mp3 override; `musicKey` hands the stings
              a minor piece's relative major), the score = score.ts (sequencer, voice-leading) +
              synth.ts (the old instruments and the helpers) + voices/ (since v0.15.4 the modelled instruments:
              keys, mallets, plucked, drums, winds, synths, pads; buffers.ts, fx.ts; offthread.ts + audioWorker.ts =
              the worker that makes their notes off the main thread, warmed while the game loads: `prewarmMusic`;
              a new buffer-made voice belongs there) + cinematic.ts + theme.ts (the
              theme, `roman()`) + arrange.ts + tracks.ts (the index of tracks/*.ts: menu, era0–4, ending; one genre
              per act), sfx.ts (layered effects in the
              music's key) + ui.ts (clicks and hover ticks on every button), ambience.ts (a living bed per place: map,
              campus, night, rain, coast, lake, Moon, space, habitat; the 3D campus says which through `ambience()`),
              voice.ts (the spoken lines: `game.speak(who, text)` plays a line if `public/audio/voice/index.json`
              lists it and is silent otherwise; one at a time, the music ducked under it, Bit given more hall from
              generation 6) + voiceKey.ts (a line's file = speaker + a hash of its exact text; the home-site → accent
              map; shared with the generator in Node, so no other imports). See "Voices" under Conventions.
              Nobody can listen in QA: measure instead (the harness and rendered WAVs lived in the session's scratchpad;
              `renderOffline` + ffmpeg `ebur128` reproduce it: music −16 LUFS at full sliders, peaks under −1.5 dBFS).
electron/     Electron (Chromium) desktop shell (`main.mjs`, `preload.cjs`, `savefile.mjs`, `gpu.mjs`, `dev.mjs`,
              `icons/*`, packaged via `electron-builder.json` into `dist-desktop/`). Serves `dist/` over an isolated
              `app://localhost` origin with `--autoplay-policy=no-user-gesture-required` (title music plays on launch)
              and `--ignore-gpu-blocklist`. `gpu.mjs` manages Settings → Display → Graphics card (`<userData>/gpu.json`,
              25 s trial + auto-revert, real hardware GPU counting across Windows/Linux/macOS) and, on Linux, pairs
              X11/XWayland (`--ozone-platform=x11` when `DISPLAY` is present) with Vulkan (`--use-angle=vulkan` + `Vulkan`
              feature) for hardware WebGPU so Wayland doesn't hit `wayland_surface_factory.cc` transparent-window
              incompatibility (opt out via `KP_WAYLAND=1` or `KP_NO_VULKAN=1`; pure Wayland without `DISPLAY` skips Vulkan
              for WebGL 2), while leaving Windows (D3D12) and macOS (Metal) on their defaults. In-app updates use
              `electron-updater` (`latest.yml` / `latest-mac.yml` / `latest-linux.yml` on GitHub Releases) and are
              automatically disabled when `KP_STEAM=1` or Steam's runtime (`SteamAppId` / `steam_appid.txt`) is active.
tools/gen-worldmap.mjs   Natural Earth → region/biome rasters (two LODs, RLE)
tools/gen-assets.ts      brand assets + desktop icons (ICO/ICNS writers in-file), all drawn natively per size
.github/workflows/desktop.yml   tag v* → Windows/macOS/Linux Electron installers + updater manifests on a draft GitHub release
```

## Conventions

- **No emoji on screen (v0.13.2):** the sim and the content still write emoji markers into headlines and card text
  (the sim sorts by them); the interface draws them as its own icons through `rich(text)` / `emojiIcon()` in
  `ui/emoji.tsx`. A new marker needs a row there (`tests/emoji.test.ts` fails without one); never type an emoji into
  JSX.
- **Interface art:** smooth and resolution-independent (`art3d/INTERFACE.md`): icons are SVG drawn with
  `ui/iconKit.ts` from palette keys, portraits are live 3D busts, the logo and the app icon are renders from
  `npm run gen:assets`. Sizes are plain CSS (`render3d/ui/art-portraits.css`, `art-icons.css`, `art-logo.css`). Check
  new art at 16–20 px (icons) and 40 px (portraits) on the contact-sheet pages. The world: `art3d/DIRECTION.md`,
  `art3d/PIECES.md`.
- **Who takes the pointer (v1.0):** `:where(#ui) > * { pointer-events: none }` lets the pointer through the
  interface's layer, and it must weigh nothing: as `#ui > *` it outweighed every class that asked for the pointer, so
  the ending's "click to continue", the finale trackers' and the goal card's tooltips never worked. A new part that
  stands directly in `#ui` and wants clicks sets `pointer-events: auto` in its own class (or carries `interactive`);
  check it with `scan.js` (TIP lines).
- **Sim/render split:** the sim must stay runnable in Node (tests). UI reads `game.state` (or `game.view`, which is
  the showcase world during the menu tour); mutations go through `game.*` action wrappers (they refresh stats,
  play sounds, toast errors and honour the confirm-spend setting).
- **Platform split:** game code never touches Tauri/Electron APIs directly — only `src/platform/platform.ts`.
- **Fonts (v0.14):** `--font-display` (Saira: titles, small-capital labels at `font-stretch: 88%`, buttons, every
  figure) and `--font` (Atkinson Hyperlegible Next: running text; it starts with `KP Figures`, the same Saira
  file limited to the ten digits, so figures in a sentence match the ones in a table). `--font-label` and
  `--font-pixel` (old names) are the display face in the game, `var(--font)` on the website. Settings →
  Accessibility → Text font switches `html.font-system` (everything in the system face). The logo's letters are
  Inter, baked into the image. The loading screen declares both faces itself (play/index.html).
- **Panels (v0.14):** a panel says its first thing in a row of `Tile`s, then `Card`s (`ui/kit.tsx`: Tiles, Tile,
  SplitBar, Meter, Gauge, Spark, Card, Cols, `lrow`; tones `t-gold` / `t-cyan` / `t-violet` / `t-yellow` /
  `t-blue` / `t-good` / `t-warn` / `t-bad`; styles in `render3d/ui/kit.css`). Every panel but News does (v0.14); Compute, Finance and Research are
  the examples. An older `.row.wrap > .grow` block that opens with an `h4` is drawn as a card by CSS alone.
  A tooltip's first line is its title; `data-key="C"` draws the shortcut as a key; `data-tip-at="right"` stands
  the tip beside its element (the dock). An event card's colour comes from `data-cat`; an act-complete card is
  `modal milestone`.
- **Looks (v0.14, SPEC §34):** the interface has five looks on one layout, chosen by `<html data-look>`
  (`Game.applyLook`: the act's, the title screen's from the save Continue opens, or `settings.interfaceLook`).
  A look is CSS only: `render3d/ui/looks/` (`layout.css` = where everything stands, shared; `paper.css` = looks
  1–2; `light.css` = looks 4–5; `lookN.css`; `menus.css` = title screen and decision card; the loading screen's
  are in `play/index.html`). New interface parts get their place in `layout.css` and are then checked in all
  five: a fresh company per act (`startNew({ act3: true })` …) or `game.updateSettings({ interfaceLook: n })`.
  Paper looks invert the tokens (dark ink on light): never hard-code a light text colour in a component. Running
  text stays Atkinson in every look. Float things by `--e-top` / `--e-left` / `--e-foot`, never literal pixels.
- **Small windows (v0.15.3):** under 1200 px wide an open wide panel takes the width and the inspector steps aside, the
  finale tracker joins the goal column, Coming up shows three (`layout.css`, the 821–1199 block). A card's `.choices`
  is sticky at its body's foot on `--card-bg` (a look whose card has its own surface sets it). The title menu fits by
  window-height steps plus `--menu-fit` (MainMenu). Check a new HUD part at 960×540 and 1280×800 too.
- **Windows, not phones:** the app's window is at least 960×540; the HUD also has to hold up on big and high-DPI
  screens and on a Steam Deck (1280×800, touch). **Zoomed HUD boxes** (the `zoom: …--ui-zoom…` list in styles.css):
  size them in % of the screen, never `vh`/`vw` (zoom multiplies those; divide by `--z` if you must). Spotlight bubbles
  go through `SpotBubble`/`placeBubble` (Tutorial.tsx), which measure and keep them on screen.
- **Content first:** new facilities/techs/events/sites/objectives are data in `src/content/`. Events are
  `EventDef`s with `weight`/`setup`/`choices[].apply` — keep choices to real trade-offs, give 2 advisor lines, and
  price crises with `cc(s, n)` so difficulty scales them.
- **Tutorial targets:** UI elements Bit (and the Act II briefings) point at carry `data-tut="..."`; keep them when refactoring panels.
- **Teaching the game (v0.9):** three layers. Bit's tutorial (first 10 minutes), How to Play (`content/howToPlay.ts`: topics
  by act, the core loop, a typical day + each act's rhythm, every panel, tips; text with `- ` bullets, `1. ` steps, `> ` tips,
  `**bold**`, `[Key]`) and advisor tips (`game/tips.ts`). A new panel gets a row in `PANEL_GUIDE`; a new act a topic and an
  `ACT_RHYTHM` entry. Keep tips one-off and fixable with one click.
- **Act gating:** Act II content carries `act: 2` and/or `phase: n` (facilities, techs, events, objectives, sites, jobs,
  deals). Gate new behaviour on `s.act >= 2`. M5's balance pass retuned Act I on purpose (first hall 10 months,
  Standard $450M / Hard $380M seed): the Act I bot finishes on day 686 (v0.8.0); later changes should still be deliberate.
  (v1.0 changed which cards the pool draws, not the economy: the bots' exact days moved a little, their ranges hold.)
- **Act II prices:** Act I events use `cc(s, n)`, which scales up in Act II; Act II events (events2.ts) use `c2(s, n)`,
  written at Act II scale.
- **Act III gating:** `s.charter` exists only from Act III (null before). Act III phases live in `s.charter.phase`;
  `s.phase` stays 5 so every Act II gate stays open. Act III content uses `act: 3` and `cphase` (events, techs, sites,
  resolutions, missions, desks). Charter money is separate from company cash: `chSpend`/`chEarn` and the Charter ledger;
  Act III events price the Charter side with `ch3(s, n)` and the company side with `c2(s, n)`. New formula hooks
  (`grid:price`, `grid:carbon`, `market:hbm`, `market:pkg`, `charter:build`, `world:growth`) are modifiers that only
  exist in Act III, so Acts I–II stay byte-identical (v0.8.0 bots: Act I day 686; Act II IPO Jan 2033, 3.8 years).
- **Act IV gating:** `s.planet` exists only from Act IV (null before); `s.charter.phase` stays 6. Act IV content uses
  `act: 4` and `stage` (contract kinds, techs, resolutions, events, objectives). New hooks (`charter:space`,
  `orbit:debris`, `grid:faults`, `prov:<region>`, `heatwall:<front>`, the Act IV growth parts, gridYield in siteYield)
  only act when `s.planet` exists, so Acts I–III stay byte-identical (v0.8.0 Act III bot: renewal Jan 2043). Act IV
  partners carry `act: 4` and join the Charter at beginAct4. Act IV events price the Charter side with `ch4(s, n)`
  (2045 scale). **Autopilot takes the first enabled choice during jumps**, so put the sensible default first.
  Checklist objectives are `live` (never ticked off; shown from `o.done(s)`).
- **Act V gating:** `s.system` exists only from Act V (null before); `s.planet.stage` stays 5. Act V content uses `act: 5`
  and `vstage` (contract kinds, techs, random events) or `phase` = the system stage (objectives). New hooks
  (`foundry:growth`, `foundry:drift`, `minds:mood`, `longevity:rate`, `solarmax:<front>`, the Act V growth parts and
  wellbeing parts, waste-heat warming, the space power in K) only act when `s.system` exists, so Acts I–IV stay
  byte-identical (v0.8.0 Act IV bot: 16–18 years; Act V bot: Type I Nov 2094). Act V partners carry `act: 5`. Act V events price the Charter side with
  `ch5(s, n)` (2068 scale) and voice retired advisors through `desk(s, id)` (their successor). Big decisions go in
  `content/decisions.ts` with `big: true`; the first enabled choice is the autopilot default.
- **Company vs Charter:** while the blind trust is on, `game.*` company wrappers refuse with a toast (`locked()`); the
  sim actions stay open so advisors and the trustee can act. A company panel is `<Panel company …>`: it then says
  why its controls are someone else's (`game.companyLock`) and greys them. Tips and campus moments about the
  company stop while the player doesn't run it (`runsCompany`).
- **Orders and power (v1.0):** `poweredRoom(s, site, kw)` (power.ts) is how many more chips a site's power will
  carry once what is building is built; the Orders panel opens on the least of the hall's room, that and what the
  cash buys. The tutorial depends on it: one solar farm and one battery carry about three quarters of a hall.
- **Cards, since v1.0:** a paid choice is offered only when something of the player's is at stake (ships headed for
  the strait, chips on order, grid in the storm's reach: else it is disabled with the reason and the free choice
  reads "Noted"); `events.shown` counts how often each card has come up and the pool divides its weight by
  (1 + 0.75 n); no random card after Type I. `tests/events.test.ts` shows every card of the random pool in six
  states and takes every choice: it wants clean text, whole chips and all the compute assigned afterwards.
  Write names into sentences with `midName`, `an`, `count`, `poss`, `signed` (sim/core.ts) and `atWhere`
  (content/charter.ts); bloc stances by `STANCE_WORD` / `STANCE_LABEL`, never the raw key.
- **Event cards (v0.8.0, `sim/events.ts`):** no random card while a finale runs (`finaleRunning`: the Crunch, Charter
  phases 4–5, the Heat Wall, Solar Maximum) or during Bit's Act I tutorial. Company cards are an explicit list
  (`COMPANY_EVENT_IDS` = Act I + Act II defs, never `big`): from Act III they only roll while you run the company
  (`runsCompany`), and queued ones are answered by the trustee / new owners (first enabled choice, a "🗂" news line).
  Act V's pool is its `vstage` cards plus `ACT5_EXTRA`, rolled half as often; earlier acts' leftovers carry `actOnly`.
  A card must touch something the player owns (or say "Noted" and cost nothing); the highlighted choice is the first
  enabled one; a card with every choice disabled gets a Continue button (`dismissEvent`) — never strand the player.
- **Skip-ahead (v0.9.1):** `game.skip` runs ticks in ~12 ms slices per frame until the target day; a card, a block,
  game over or any speed button ends it and the player's speed comes back. Acts I–III only, never in the tutorial.
- **Clock & time away:** anything that blocks the clock pauses it with `autoPaused` and it resumes by itself when the
  block goes away; `setSpeed` is the player's choice. Skips run in ~14 ms slices (`stepBudgeted`); jumps advance per
  1/60 s of real time. Offline catch-up (time away with the app closed) only in Acts I–III, only if the clock was running (`meta.pausedAtSave`) and
  nothing is waiting (`offlineAllowed`); research picks the cheapest project while away. Toasts: errors only during
  the tutorial (achievements held to its end).
- **Goals:** numeric objectives carry `progress(s) → { frac, text }`: the goal card shows a bar (hint in the tooltip),
  the Goals panels show it under the hint. Acts II–III list the phase's headline goals first.
- **Input & frames:** scenes implement `pointerCancel` (a cancelled press is never a tap) and `busy()` (camera
  moving). Switch scenes with `stage.setScene(scene, zoom)` (zoom 1 for the wide views, 2 for campuses: it only sizes
  the interface's `--px` hairlines). Frame pacing lives in `game/shell.ts` (1:1 native display vsync up to ~240 Hz,
  30 fps with Battery saver or when calm; `F11` toggles fullscreen). Adaptive resolution in `stage3d.ts` uses
  non-blocking `WebGPURenderer` timestamp queries (`resolveTimestampsAsync`, guarded by `hasTimestamp`) with wall-clock
  fallback when unavailable.
- **Settings:** add the field + default in `save/settings.ts`, the control in `ui/menu/SettingsScreen.tsx`, and apply
  it in `game.updateSettings` (CSS-level ones in `applyCssSettings`).
- **Save compatibility:** adding optional fields → default them in `save/save.ts#migrate`. Breaking changes →
  bump `SAVE_VERSION` in `sim/state.ts` and migrate. Since v1.0 `migrate` holds a save against a new company's shape
  (every top-level part present and the kind of thing it is, a home site that exists, an act with its world) and
  refuses what isn't one: **a new top-level field of GameState that older saves lack goes in `ADDED_LATER`** (and
  gets its default), or every older save is refused (`tests/sim.test.ts` and the migration tests catch it). The
  per-device stores (settings, Field Guide, achievements, the slot list) are read for what is whole in them
  (`tests/stores.test.ts`): nothing on disk may stop the game starting.
- **Numbers:** real units underneath (MW, FLOP, $), icons/short values up front, detail in `data-tip` tooltips.
- **Voices (2026-12-06):** the advisors and Bit speak with voices designed in ElevenLabs Voice Design from written
  briefs (`tools/voice/cast.json`: never a clone of a real person), made at build time; nothing in the game calls an
  AI service. The key is in `~/.config/elevenlabs/key` (never in the repo: this repo's `.env` is committed). **Accents
  follow where the company is based** (the user's rule: "we can't have the chief engineer sounding ... British ... if
  your company is based in the US"): Juno, Penny, Mira, Iris and Kip have a voice per home region (American: Bay Area,
  Northern Virginia · British: London · Indian English: Bengaluru), the same person with only the accent changed
  (Voice Remix); Sol (the diplomat), Lena (French, by her story) and Bit (an AI, neither male nor female: its voice
  was picked by measured pitch, ~150 Hz) have one voice everywhere. A new home site needs a row in `REGION_OF_SITE`.
  Speech is `eleven_v3`: v4 lost Bit's pitch (151 → 230 Hz) and misread "evals". Genders come from the game's own
  text, never from names. The creator plan's 30 voice slots are nearly full (29, with Train Sim's): Act V's
  successors need more. Nobody can listen here: the tools measure (Scribe transcripts, pitch, loudness) and the user
  listens. Steam's AI disclosure draft (`steam/STORE_PAGE.md`) must name the voices.
- Run `npm test` after sim changes — the Act I bot test catches balance regressions (Act I should finish in ~2–4 game years).

## Releasing

1. Bump `version` in `package.json` (the game, the website and the desktop builds all read it) and add a
   `## x.y.z — Title (date)` section to `CHANGELOG.md` (it feeds What's New in game and on the website).
2. Commit and push `main` → Netlify deploys the website (`npm run build:site`). The game itself reaches players only
   through a release.
3. `git tag vx.y.z && git push origin vx.y.z` → GitHub Actions builds the Electron installers (`nsis`, universal `dmg` + `zip`, `AppImage` + `deb`) into a **draft** release. Publish
   the draft and the website's download cards pick it up.
4. Publishing the draft also updates direct GitHub installs via `electron-updater` (`latest.yml`, `latest-mac.yml`,
   `latest-linux.yml`). Steam builds (`npm run desktop:build:steam`, `KP_STEAM=1`, or launched with `SteamAppId`)
   automatically disable the GitHub updater so SteamPipe handles updates.

The theme song: drop an MP3 at `public/audio/theme.mp3` and the main menu plays it (the game's own menu theme is the fallback).

## Adding things (cheat sheet)

| Want | Edit |
|---|---|
| New facility type | `FacilityType` in `sim/types.ts`, `content/facilities.ts`, power/compute effect in `sim/power.ts`/`sim/ai.ts`, a builder in `render3d/campus/registry.ts` (`art3d/PIECES.md`; a plant in it: `plantOn(kit, kind, placement)` from `campus/trees.ts`), its globe marker in `render3d/globe/markers.ts`; UI icon in `ui/icons.ts`, `FAC_ICON` in `ui/Inspector.tsx`; its build-menu picture: add it to `ALL` in `tools/thumbs.mjs` and run it |
| An interface look | `render3d/ui/looks/lookN.css` (tokens first, then overrides); shared paper / light rules in `paper.css` / `light.css`; the layout in `layout.css`; SPEC §34's table says what each look is made of |
| A panel's layout | `ui/kit.tsx` parts (Tiles first, then Cards); `ComputePanel.tsx` is the model |
| Loading-screen tip | `TIPS` in `play/index.html` |
| New site | `content/sites.ts` (port must reach the world ocean — `npm test` checks every supplier→site route) |
| New tech | `content/techs.ts` (+ a `TechKey` if it needs a new multiplier, read via `techMult`) |
| New event | `content/events.ts` |
| New objective / act goal | `content/objectives.ts` |
| New Field Guide entry | `content/fieldGuide.ts` (body, in-game note, unlock rule) |
| Advisor's campus line | `content/campusLines.ts` (act range per line) |
| Achievement | `content/achievements.ts` (`done(s)` check, or `done: null` + `game.achieve(id)`; ids are for Steam later) |
| Sandbox switch or slider | `SandboxOpts` in `sim/types.ts`, read it in the sim formula, add the control in `ui/menu/SandboxControls.tsx` |
| Province governor | `GOVERNORS` in `content/planet.ts` + a look in `GOVERNOR_LOOKS` (`render3d/portraits/looks.ts`) |
| A person's portrait (hair style, extra, backdrop) | the look in `render3d/portraits/looks.ts`; a new hair style or extra in `hair.ts` / `dress.ts` / `backdrop.ts`; check `/play/portraits.html`; `tests/portraits.test.ts` wants every look distinct |
| Interface icon | a few lines in `ui/icons.ts` (shapes from `ui/iconKit.ts`, palette keys only); check `/play/icons.html` at 16 px |
| Era music / place ambience | the score: `audio/tracks.ts` (a `TrackDef` per piece: key, tempo, sections, instruments) · beds: `audio/ambience.ts` |
| Sound effect | a `SoundId` + its recipe in `audio/sfx.ts` (layers: transient, body, tail), then `sfx(id)` where it happens |
| A voiced line / more of the game voiced | a source in `SOURCES` (`tools/voice/voice.mjs`), `game.speak(who, text)` where the text is shown, then run the tool (`--dry-run` first); a misread word gets a respelling in `SAY`; `tests/voice.test.ts` |
| A new voice | a brief in `tools/voice/cast.json`, `cast.mjs audition <id>`, listen, `pick <id> <n>`; a company advisor also needs `remix <id> <regions>` + picks and a place in `LOCAL_SPEAKERS` (`audio/voiceKey.ts`) |
| People (models, clips, a working day) | `render3d/models.ts` (PEOPLE, TOWNSFOLK), `render3d/campus/people.ts` + `paths.ts`; `tests/render3d-people.test.ts` |
| Campus behaviour, traffic | `render3d/campus/life.ts`, `vehicles.ts` |
| A tree, bush or cactus kind | a builder in `render3d/campus/trees.ts` (`treeGeometry`: near and far, `VARIANTS`); where it grows: `BACKDROPS` in `ground.ts` |
| A vehicle model | `tools/meshy.mjs` (ask for dark blue-grey glass), `models.ts` (`ModelName`, `VEHICLES`, a `CAR_GLASS` row), lengths in `life.ts` / `vehicles.ts` |
| New difficulty / founder perk | `content/difficulty.ts` (founder mods feed `techMult`) |
| Tutorial step | `game/tutorial.ts` (+ a `data-tut` attribute on the target) |
| Dock icon | `ui/dockIcons.ts` (32 grid, same name as the panel's icon in `icons.ts`); check `/play/icons.html?group=dock` |
| Menu tour shot | `game/tour.ts` (`SHOTS`; a campus shot has a `light` and a camera `move`) and, for a new campus, `game/showcase.ts` |
| A time of day's look | `KEYS` in `render3d/campus/sky.ts` (by sun altitude: sky, key, fill, haze, exposure) |
| A lamp that lights its surroundings | `lightPool(parent, x, y, z, r, poolMat(colour))` (kit.ts): it joins the lamp field |
| Re-tune the economy | `sim/model.ts` constants, `content/facilities.ts`, `content/companies.ts` |
| Facility tier / new Act II facility | `content/facilities.ts` (`tiers`, `act`, `phase`, `needs`, `slots`); art in `render3d/campus/` (`act1/`, `plants2/`, `registry.ts`) |
| Supply deal, mine | `content/stack.ts` |
| Cable system / landing station | `content/network.ts` + a `landing(...)` row in `content/sites.ts` |
| Export rule, treaty, sovereign deal | `content/politics.ts` |
| Contract customer, board/finance numbers | `content/capital.ts` |
| Startup for sale, rival build habits | `content/rivals.ts` |
| Advisor job | `content/jobs.ts` + its logic in `sim/jobs.ts` |
| Act II event / chain | `content/events2.ts` (chain with `schedule(s, id, days)`) |
| Act II briefing | `game/briefings.ts` (+ `data-tut` targets) |
| Re-tune Act II pacing | `tests/act2.test.ts` + `tests/helpers/act2bot.ts`; `ACT2_ALLOCATION`, `inferPriceTrend`, `MODEL_PLAN` in `sim/model.ts`; rival pace in `sim/ai.ts#tickRivals` |
| Partner company | `PARTNERS` in `content/charter.ts` (traits, quirk, CEO, colour, pitches) + a CEO look in `render3d/portraits/looks.ts` |
| Contract kind | `CONTRACT_KINDS` in `content/charter.ts` (+ its completion effect in `sim/charter.ts#completeProject`, access gain, its pieces in `render3d/campus/plan.ts` + `sets/`) |
| Megaproject site / HVDC route / launch site | `megaSite(...)` / `launchSite(...)` in `content/sites.ts`; `HVDC_ROUTES` in `content/charter.ts` |
| Mission | `MISSIONS` (+ `MISSION_MODS`) in `content/charter.ts`, its reward in `sim/charter.ts#completeMission` |
| Council resolution | `content/council.ts` (+ its effect in `sim/council.ts#applyResolution`) |
| Charter desk job | `DESKS` + its logic in `sim/desk.ts` |
| Act III event / chain | `content/events3.ts` |
| Act III briefing | `game/briefings.ts` (`c-*`, + `data-tut` targets) |
| Re-tune Act III pacing | `tests/act3.test.ts` + `tests/helpers/act3bot.ts`; `CHARTER` numbers, contract `value`/`days`, world growth in `sim/world.ts`, world alignment drift in `sim/frontier.ts` |
| Fusion design | `FUSION_DESIGNS` in `content/planet.ts` (+ a partner in `PARTNERS` with `act: 4`, a CEO look, `DESIGN_BUILDER` in `render3d/campus/planKit.ts`, plant art in `render3d/campus/sets/fusion/`) |
| Supergrid route | `SUPERGRID_ROUTES` in `content/planet.ts` |
| AI that can run provinces | `AIS` in `content/planet.ts` + an `AiId`, an avatar in `render3d/portraits/avatars.ts` |
| Act IV event / chain | `content/events4.ts` (first choice = the autopilot default) |
| Act IV contract kind | `CONTRACT_KINDS` (+ `ACT4_KINDS`) in `content/charter.ts`, rules in `sim/charter.ts` (canPost, contractValue, completeProject), a planner wish in `sim/plans.ts`, a Planet tab poster |
| Re-tune Act IV pacing | `tests/act4.test.ts` + `tests/helpers/act4bot.ts`; `PLANET` numbers (growth cap, tritium, goals, stageMaxDays), planner limits in `sim/plans.ts` |
| Big decision (Act V) | `content/decisions.ts` (`big: true`, the default first; set a field in `s.system` and read it in the sim + epilogues) |
| Asteroid / seed place | `ASTEROIDS` / `SEED_PLACES` in `content/system.ts` (asteroids get a diorama site automatically) |
| Epilogue card | `EPILOGUES` in `content/epilogues.ts` (one card per topic: the first variant whose `when` holds) |
| Act V contract kind | `CONTRACT_KINDS` (+ `ACT5_KINDS`, `vstage`) in `content/charter.ts`, rules in `sim/charter.ts`, a wish in `sim/eras.ts`, a System tab poster |
| Re-tune Act V pacing | `tests/act5.test.ts` + `tests/helpers/act5bot.ts`; `SYSTEM` numbers (doubling by dial, seed size, segments, dividend, eraStopK), the reach slowdown in `sim/foundries.ts#growthMult`, planner limits in `sim/eras.ts` |

## Known gaps / next (see SPEC §12, §16, §17, §18, §19, §20)

**Handoff (2026-12-02 — Completed): WebGPURenderer + TSL migration.**
Migrated the entire 3D renderer from legacy `WebGLRenderer` + raw GLSL to Three.js `WebGPURenderer` + TSL (`three/webgpu`, `three/tsl`, with automatic WebGL 2 fallback) on local `main` (unpushed):
- **Core renderer, post & atmosphere:** Migrated `Stage3D`, `Post` (`THREE.RenderPipeline`, gated half-res `GTAONode` + `DenoiseNode`, separable DoF blur, `BloomNode`, TSL film/era grading, `FXAANode`), `atmosphere.ts` (`CampusStandardNodeMaterial`/`CampusPhysicalNodeMaterial` + `scene.fogNode` + `LampField`), `kit.ts` (`trackTextures`), `lab.ts`, and shared `src/render3d/tsl/` (`clip.ts`, `math.ts`, `sprites.ts`). Replaced `EXT_disjoint_timer_query_webgl2` with `resolveTimestampsAsync` + fallback timing.
- **Complete shader, sprite, clipping & tool migration:** Migrated all 47 custom shader files across `campus/`, `campus/sets/`, `globe/`, `orbit/`, `space/`, `system/`, `models.ts`, `pieces.ts`, `portraits/`, `landing/globe3d.ts`, `render/endcard.ts`, and `tools/brand/` (`icon.ts`, `logo.ts`), plus all 16 particle systems (instanced billboard sprites) and TSL plane/cut clipping (`withCutPlane`). Zero legacy WebGL/GLSL API calls (`ShaderMaterial`, `onBeforeCompile`, `WebGLRenderer`, `clippingPlanes`, `PointsMaterial`, etc.) remain in `src/` or `tools/`.
- **Electron, safety probes & capture fixes:** Added Linux Vulkan Electron switches in `electron/gpu.mjs` (`--ozone-platform=x11` when `DISPLAY` is present + `--use-angle=vulkan` + `Vulkan` feature so Wayland doesn't hit `wayland_surface_factory.cc` transparent-window incompatibility; opt-outs via `KP_WAYLAND=1` / `KP_NO_VULKAN=1` and pure-Wayland fallback, plus discrete-GPU unit tests); added a 4×4 WebGPU canvas-present probe + compatibility-adapter retry in `quality.ts` (`probeGpuInfo()`, shared by `Stage3D`, `portraits/studio.ts`, and `landing/globe3d.ts`) so drivers with blank WebGPU canvas compositing automatically fall back to hardware WebGL 2; fixed same-frame `Stage3D.capture()` (`Post.render()` advances `nodeFrame.frameId` on duplicate-frame renders so Photo Mode and End Card captures never read empty freshly-resized targets).
- **Verification:** `tsc --noEmit` (0 errors), `vitest run` (27 passed | 1 skipped, 156 passed | 7 skipped incl. `tests/desktop-shell.test.ts` and `tests/gpu-probe.test.ts`), both `vite build` + `KP_TARGET=site vite build` (0 warnings), full visual parity vs WebGL2 baselines across Acts I–V + portraits + landing globe on hardware WebGPU (AMD RADV) and WebGL 2 fallback (RTX 5070 Ti), Electron 45.3.4 app smoke (RADV WebGPU + `KP_NO_VULKAN=1` WebGL 2), all QA suites (`floorcheck`, `doorcheck`, `feetcheck`, `bumpcheck`, full 5-act `fullplay.js` with 0 issues, `/play/lab.html`, brand tools, multi-scene disposal stress test), and live 3-mode verification of the canvas-present probe + same-frame `Stage3D.capture()`.
- **Checked on a real desktop (2026-12-06, before v1.1.0):** the packaged AppImage on the desktop machine (RTX 5070 Ti, Hyprland/Wayland, `DISPLAY=:0` present) draws with WebGPU on the NVIDIA card (High preset), and the window, captured from the compositor (`grim -T <stableId>` from `hyprctl clients`), is solid and complete. Note: the window still opened as a native Wayland window (`xwayland: 0`) and the log still prints "'--ozone-platform=wayland' is not compatible with Vulkan": `gpu.mjs`'s switch to X11 does not take effect in the packaged app (Ozone is chosen before `main.mjs` runs; the `ELECTRON_OZONE_PLATFORM_HINT` env or a command-line flag would be needed). Harmless on this machine; on others the WebGPU canvas-present probe is the safety net. Also fixed then: the updater offered any *different* version, so a build newer than GitHub's latest was offered the older one (`electron/version.mjs`).

**SPEC §27 = the Steam ideas list** (ten proposals from 2026-11-08, not agreed yet): the reference for Steam planning.

**Handoff (2026-11-18), v1.0.0 "One Point Oh" (SPEC §40):** the user asked for the final pass ("we are going now ... to
version 1.0.0 ... what is going to be going out to the users when my Steam page is ready ... it has to be perfect. I
have not been able to do a full playthrough, so I want you to do that for me ... virtually"; not the sound). Built and tested, then shipped the same day at the user's word ("it's time to ship it"):
`main` pushed (the website), `v1.0.0` tagged; the first build was cancelled and its unpublished draft deleted so the
audio fix below went into 1.0.0 itself. The desktop machine (ApexForgeDesktop: RTX 3050 + AMD Radeon 610M, Omarchy,
the repo synced there by VibeForge/Syncthing, no updater key) now has Rust (rustup in `~/.cargo`, stable 1.100, no
sudo) and builds the app: `npx tauri build --no-bundle` needs no extra system packages. **It has no
`gst-plugins-good`**: the system's WebKit then has no `autoaudiosink` and every audio start is refused. That is how
the no-sound message (engine.ts `onAudioFailure`) was found: an AppImage on the stronger card runs the system's
WebKit, and on such a system was silent; the message names the package. The user was asked to install it there. The
app was run headless: a `cage` of its own (`~/.cache/kardashev-qa/wk/app/run.sh <binary>`: scratch XDG dirs, the
WebKit inspector on 9340; `WK=ws://127.0.0.1:9340/socket/1/1/WebPage node ~/.cache/kardashev-qa/wk/wk.mjs eval '…'`).
Stop it by pid (`pgrep -x kardashev-proje`): a `pkill -f` with the path in it matches its own shell.
What a next session should know:
- The rig the session used is outside the repo and survives: `~/.cache/kardashev-qa/` on the desktop machine
  (Playwright in `pw/`, a WebKitGTK rig in `wk/`: `start.sh` runs `cage` headless with MiniBrowser and the inspector on
  9339, `wk.mjs` talks to it; `lead/` has the session's scripts). `tools/qa/ui/` in the repo is the part worth keeping.
- **Helpers cost the session:** seven look-only helpers at once used the whole five-hour allowance in twenty
  minutes and were cut off mid-work. Their notes were worth having; next time one or two at a time, or none.
- `.claude/worktrees/` holds six old helper worktrees (~85 MB each) that the sync copied without their git metadata:
  dead folders, the user's to delete.
- `steam/STORE_PAGE.md` (the user's, untracked) was written at v0.13.2: its version line, "balance pass still
  planned" and the screenshots' notes are out of date; its updater blocker (the in-app updater must be off in a Steam
  build) still stands.
- Ask how the tutorial's new order (sized to the site's power) feels to them: it is the one change a player meets
  in the first ten minutes.

**Handoff (2026-11-17), the marketing kit made again:** two passes, both asked for by the user and both committed
on `main` **locally only, not pushed** (the user said a later session pushes; pushing `main` redeploys the website
only, and neither commit touches a website or game file). (1) 2026-11-16, "the marketing kit's second score": friends
and beta testers all said "change the music", so the kit's music was written again from v0.15.4's soundtrack.
(2) 2026-11-17, "the marketing kit's third cut": the user watched it and said "it could definitely be better ... the
speed of the stuff that's going on on the screen, the tempo of the cuts ... this is the final trailer ... blow me
away", so everything was recorded again from v0.15.4 and cut again: `tools/trailer/README.md`, "The third cut", says
what changed and the rules the cut follows. `~/Videos/The Kardashev Project - Marketing/` now holds only the new
pieces (trailer 1:28, teaser, three shorts, 38 stills, key art, music); the older ones went to the desktop's trash
with the user's leave. The user's verdict the same day: "so much better ... blown away ... the timing, the tempo, the cuts, everything
is literally just perfect". They come back to the trailer once the Steam page is approved, to refine it if needed:
until then leave the kit alone. The end card's words ("WISHLIST ON STEAM", no web address, "free while it's in
development" dropped) were my call and they did not object: check them against the Steam page when it exists. The
post texts in the kit's `POSTS.md` still say the old thing.
`steam/` is the user's own untracked folder: leave it out of commits unless they say.

**Next (2026-11-18, after shipping 1.0.0):** the user plays the whole campaign themselves while Steam reviews the page
("I'm going to do a full playthrough myself while I wait for steam"). Their notes come back through Settings →
Gameplay → Playtest notes (J) and Data → Log: read those first in the next session. Windows (the user, dual boot)
and macOS (a friend) wait for Steam's approval; so does switching off the GitHub updater for the Steam build.
Then their Steam page. Before it: v0.15.3 "Fine Print" (SPEC §38), asked for on 2026-11-15 ("fix everything ... comb through the game to make
sure it's ready to be played by users that are paying"): built and checked, waiting for the user's word to ship. §38
ends with the low items left. Before it, v0.15.2 "Way In" (SPEC §37), asked for on 2026-11-14 ("time to finish SPEC §36", then "Keep going, we only
push when everything is done!"): pushed and tagged when done; publishing the draft is the user's step. Then ask how it
looks in their app. Before it, v0.15.1 "Loose Ends" (SPEC §36) finishes what v0.15.0's realism pass saw and left, in three rounds on 2026-11-14 ("finish up everything that was left", then "finish those up first before we ship everything in one go"). v0.15.0's draft was never published, so v0.15.1 is the one release carrying both; publishing its draft is the user's step. Then ask how it looks in their app (the cars, the trees, the doors, upgrades), and pick from §36's "Still open after it" when they ask for more. v0.15.0 "True to Life" (SPEC §35) was the realism pass itself, asked for on 2026-11-14 and shipped as a draft while they slept. Before it: v0.14.0 "Mission Control" is the interface overhaul the user asked for on 2026-11-13 ("this isn't
triple A yet ... I want people to pay for it"). Its first pass (SPEC §33) they called "barely noticeable"; after
rounds of concept pictures they chose an interface that grows with the acts (SPEC §34: their own idea, with "one
clear change per act", the sticky note kept to the end, a setting to stay on an earlier look, the menu and
loading screens included). Shipped on 2026-11-13. Ask how it looks to them before going further.
SPEC §33 and §34 each end with what a next pass would take. Before it, v0.13.2 "Solid Ground"
(SPEC §32) was the visual sweep asked for on 2026-11-11 ("get onto perfecting everything"). They had still not said how v0.13's new art looks in their app (the logo, the busts, the
icons), nor tried the graphics-card switch on Windows: ask. SPEC §32 ends with what the helpers saw and left: the
next things to pick from when they ask for more polish.
**Versions (the user, 2026-11-11):** keep bumping small versions while the game is being perfected; v1.0.0 only when
they start the Steam page. Nobody else has the game, so there are no other players' saves or installs to protect.
They test Windows themselves (dual boot), and a friend has run it there (2026-12-06); there is no Mac, so macOS stays unverified.
Then, when they are fully happy with the game: their playthrough (Settings → Gameplay → Playtest notes, J to note;
Data → Log), the retune from the log and v1.0.0 (SPEC §21–22), and Steam prep (SPEC §27: controller and Steam Deck, a demo, the store page, an
Electron/Steamworks wrapper if Tauri can't do the overlay). Later: Type II as an Act VI that continues a finished save
(SPEC §20 hooks), the real theme song, code signing (Windows/macOS).

**Still open:**
- The graphics-card switch is tested on one Linux laptop (Intel + RTX 4050, NVIDIA's driver, Wayland), in v0.13.1
  also the way the AppImage starts (its bundled engine, then the system's): not on Windows, not with Mesa-only
  hybrids (AMD + Intel), and never in a locally built AppImage (CI builds it; the trial's measurement and the
  crash-undo are the safety net). A distro whose own WebKitGTK is as old as the bundled one stays slow on the
  stronger card: the trial says so. Test builds must match what ships: v0.13.0's switch was only tried in a debug
  build on the system's engine, and the user found it slower in the real app.
- The website's pictures and hero reel were all re-shot from v1.0.0 on 2026-11-22 (the older ones predated the feet
  fix and the realism pass). The marketing kit (`~/Videos/The Kardashev Project - Marketing`: trailer, teaser, vertical cuts, shorts,
  stills, key art, post copy) was first made from v0.13.2 on 2026-11-11; `tools/trailer/` re-makes it (README there).
  Its music was written again on 2026-11-16 from the v0.15.4 soundtrack (the Type I medley cut to the picture, a
  genre per act: `tools/trailer/score/pieces.ts`), and on 2026-11-17 the whole kit was recorded again from v0.15.4
  and cut again (the README's "The third cut"). Checked by loudness, spectrogram and sheets of frames only: nobody
  has listened to it or watched it move here.
- From SPEC §29: Act III's satellite, beam and liftoff on the globe were not
  exercised; power beams in the ending only show with beam capacity; the cinematic is capped at 16 s by `tickEnding`;
  the 4K-at-150% interface survey was partial.
- M5 (SPEC §21): steps 1–7 shipped in v0.7.0; v0.8.0 (SPEC §22) is the whole-game audit and its fixes. Waiting for the
  user's full playthrough, then the retune and v1.0.0. Known numbers to watch in the retune: Act I's long wait for
  Bit-2 (~415 days with nothing to research), Act II now 3.8–5 years (the bot stopped falling into the export trap),
  Act IV's bot reaches its Heat Wall on the stage-3 limit rather than the full checklist.
- Windows: a friend of the user's ran the game on Windows and it worked fine (the user, 2026-12-06); in-app updates
  and saving files there have not been tried on purpose. macOS: the installer builds in CI but has never been launched
  on a real machine (there is no Mac). CI also signs the .deb, untested. The Linux AppImage runs on the dev machine (Omarchy/Arch,
  installed to ~/Applications with a launcher entry).
- Leftovers from the phone days that still work and were left alone: the HUD's compact CSS for short or narrow
  windows, touch input, the safe-area variables. Prune only with a look at the Steam Deck.
- AppImages up to 0.8.0 crash on non-Ubuntu distros at the first click (no GStreamer plugins), so they can't update
  themselves: those users reinstall by hand. The app checks ~6 s after launch, then every 6 h (the user is happy with
  that); a launch in the first minute after publishing can miss a release (GitHub's latest/download lags), so relaunch
  to test. `check()` errors are swallowed in platform.ts. To debug the desktop page:
  `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9339` + the WebKit inspector protocol over
  ws://127.0.0.1:9339/socket/1/1/WebPage (Target.sendMessageToTarget → Runtime.evaluate, Page.snapshotRect).
- Desktop update test (v0.9.4): `cd src-tauri && cargo test --lib fastdl` (fake slow/stalled/broken servers on
  127.0.0.x), `-- --ignored --nocapture` fetches the real latest release and checks its signature. End to end: `npx tauri
  build --debug --no-bundle --config '{"version":"0.9.2","identifier":"com.lonefox.kardashevproject.updatetest"}'`, copy
  the binary to a scratch dir as `kp-test.AppImage` (an unbundled build installs over its own file), run it with
  scratch `XDG_DATA_HOME`/`XDG_CONFIG_HOME`/`XDG_CACHE_HOME` (the restarted real AppImage inherits them, so the real saves
  stay untouched) and the inspector env var, then `game.installAppUpdate()`. 2026-11-08: 93 MB in 5.4 s, restarted as 0.9.3.

**Balance is deliberately deferred** to a pre-launch beta (full playthrough + beta testers, then a rebalancing pass
across all acts). Until then, balance bots are guard rails only: every act must be completable with no stalls or NaNs,
and Act I must stay unchanged. Don't spend milestone time tuning numbers.
