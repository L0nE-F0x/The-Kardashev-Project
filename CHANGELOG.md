# Changelog

## 1.1.1 — Clean Start (2026-12-07)
A fix for restarting and updating the Linux AppImage.

- **Fixed: the Linux AppImage could crash when restarting** (for example after switching graphics cards in Settings → Display) or right after installing an in-game update. The old copy was unpacking itself away while the new one was still starting from inside it; the app now launches the outer AppImage cleanly with a fresh environment and hands over its single-window lock before closing.

## 1.1.0 — Small Talk (2026-12-06)
The team speaks. And underneath, the whole 3D world is drawn by a new renderer.

- **Click someone on a campus and you hear them.** Juno, Penny, Mira, Sol, Iris, Kip, Lena and Bit now say their campus lines aloud as well as in writing. Each has a voice of their own, designed for the character from a written description (with ElevenLabs; no real person's voice was copied). The music dips while someone speaks.
- **They sound like where you're based.** Start in the Bay Area or Northern Virginia and your team sounds American; in London, British; in Bengaluru, Indian English: the same people, in the accent of the city that hired them. Sol the diplomat and Lena, from Provence, keep their own voices everywhere. Bit sounds like neither a man nor a woman, and the older it gets, the more room there is around its voice.
- **A Voices slider** in Settings → Audio sets how loud they are; all the way down, the lines are text only, as before.
- **A new renderer.** The world, the globe, space and the faces are drawn with WebGPU where your graphics card supports it (Vulkan on Linux, Direct3D 12 on Windows, Metal on macOS) and with WebGL 2 everywhere else. The game checks at start that the card really shows WebGPU's frames and falls back by itself if it doesn't. The picture is the same as before: every act was compared with 1.0 side by side.
- **Updates only go forward.** The desktop app took any release that differed from its own as an update, so just after a new version came out it could offer the one before. It now offers only a newer version.

## 1.0.0 — One Point Oh (2026-11-18)
Version one. The whole game was played from the garage to the end card through its own interface, and by test players of every difficulty, founder and home site; everything that turned up is fixed.

- **The ending can be finished.** At the credits, "click to continue" did nothing, and there was no other way on: the stats and your end card could never be reached. Clicks now work on the ending's film and its credits, as the screen always said.
- **Bit's first hall has the power it needs.** Following the tutorial to the letter (a data center, a solar farm, a battery, the suggested chip order) left the hall a quarter short of power, with the money gone. The Orders panel now opens on what the site's planned power can run and what your cash can buy, says so when you order more, and leaves about $60M in the bank; Juno then suggests how to grow.
- **Bit waits while you read, and stays with you.** The clock stops while Bit walks you through setting up (it ran on, rentals billing by the day). Close the panel a step points at, pick another site, or open a campus, and Bit points the way back instead of going quiet.
- **Cards suggest something that helps.** In the garage, five cards highlighted a paid choice that bought nothing: rerouting ships you don't have, priority for chips you haven't ordered, hardening a grid you don't use. A card you have seen often now comes up less. Cards with many choices stand them two abreast, so the story stays readable in a small window. The end-of-act card no longer has the next act's first card showing through it.
- **Tooltips you could never reach:** the bars of the Crunch, the Threshold, the Heat Wall and Solar Maximum (what pushes each front, and what holds it), and the goal card's hints. A click beside a card no longer lands on the globe behind it.
- **Your company in other hands looks it.** In the blind trust, after a sale, or as a public utility, its panels say so at the top and their controls are greyed: they looked live, and only a click told you otherwise. The trustee's new buildings no longer ask if you want a look, and old advice about the company goes away.
- **Big buildings get the room they need.** A nuclear plant, a fab or a gigawatt campus bought onto scattered free plots stood on one plot, its towers inside the neighbours and its door out of reach. The campus is now laid out round it.
- **Saves are safe.** A damaged save or save code is refused with a message, never loaded into a broken game. If the list of your companies is lost, it is rebuilt from the saves themselves. And nothing on disk can stop the game from starting (one damaged record could, for good).
- **Act V always finds its way up.** A campaign that arrives with no launch site builds one before it plants its first foundry; without one, the last climb never ended. After Type I the same three cards no longer come round for ever.
- **Words:** "1 bidders", "a accelerate government", "hvdc link", "at Worldwide", "slips 1 months", a hyphen where a minus belongs; blocs' stances have one name everywhere (pro-build, neutral, cautious); a dozen choices whose small print said something other than what they do now say what they do.
- **No sound says why.** If your computer's audio output refuses to start, the game tells you once instead of playing on in silence. On Linux that usually means GStreamer's "good" plugins are missing, and the message names the package.
- **Keys:** V opens the site you picked, and goes back (How to Play always said so). While a card or a report is up, the other keys wait: C used to open Compute underneath it.
- **Smaller things:** the suggested choice kept its ink under the pointer in the first two looks (it turned white on yellow); a small order's last delivery is never before its first, and air freight says when it saves no time; the goal card, the site panel and Coming up give a build's months the same way; a tile's chart sits under its figure and research costs sit in their boxes on paper; tooltips on Finance's cash, runway and valuation; the research panel says how many points are banked once the tree is done; "Goal met:" on the toast; the end card names your last model; New Company's custom seed and seed money behave; your company's name under Continue can be read in the last look (dark on dark); a long site name takes a second line in a small window instead of being cut; heatwaves keep to summer; whole chips, never fractions, when an order moves.
- **Under the bonnet:** the campaign is now tested on one save from the garage to Type I, with saving and loading along the way; every card of the random pool is shown and answered in six states of the game; the full click-through playthrough is a tool that can be run before every release.

## 0.15.4 — Five Ages (2026-11-16)
A new soundtrack that grows with your civilisation, the way the interface does: every act its own sunny genre, one theme through all of them.

- **The garage** grooves: Act I is feel-good funk, with a Rhodes, a clavinet, a fingered bass, a dusty kit and the theme whistled over it.
- **The scale-up** shines: Act II is 1980s city pop, with a DX piano, punchy FM brass, slap bass, claps and a wind-synth lead, lifting a key for the last chorus.
- **The Charter** travels: Act III is bossa nova, with a nylon guitar, an upright bass and brushes, and flute and vibraphone trading the tune.
- **The planet** pulses: Act IV is interlocking marimbas, a kalimba, steel pan and hand drums, building up layer by layer.
- **Type I** floats: Act V is a cosmic waltz, with celesta, harp, glass and a gliding ondes singing the theme.
- **The title screen** has its own anthem of the theme, and **the ending** walks it through every era's colours, a step higher each time, to the light.
- **New instruments throughout**, modelled the way the real ones work: struck bars and tines, plucked strings, real drum kits and percussion, breathy flutes and whistles, string sections and choirs.
- **The music still follows the game:** the beat rests while you pause, extra percussion joins when the clock runs fast, and the finales bring in a tense layer of their own.
- **The sounds match the music:** chimes, completions, discoveries and fanfares now ring on the same instruments as the score, in its key.
- **No stutter when the music starts:** the instruments are made in the background while the game loads, and on Linux the sound starts behind the loading screen instead of freezing the title screen for a second at your first click.

## 0.15.3 — Fine Print (2026-11-15)
A comb through every screen for the small things: what you couldn't read, what ran off the window, what sat on top of something else.

- **The title screen has no bar down the side any more.** The garage's plywood plank, the scale-up's metal panel and the Charter's slab of glass are gone: the logo and the menu stand on the film, as paper, keys or glass. The whole menu fits in any window, a Steam Deck's and the smallest included, at any interface size, with Continue, Load and Quit. In the planetary look, "New company" was dark on dark: it is bright again.
- **Choices stay in sight.** On a long card or in a small window the buttons stay at the card's foot and the story scrolls above them: decisions, story cards, the five-year and era plans, the reports, and "Found the company".
- **Easier to read in the garage and the scale-up:** the colour-blind colours (on the Charter's sticky notes too), the suggested answer on every card (its second line was white on paper), How to Play's numbered steps and loop arrows, the close cross, the windows' pictures, a card's category line, the colours of bars (a front about to be lost looked like a calm one), good news in Messages, and Stats' power line.
- **Easier to read from the Charter on:** the suggested answer's line on the bright buttons, and the Goals panel (dark ink on black glass).
- **The finale trackers** (the Crunch, the Threshold, the Heat Wall, Solar Maximum) no longer sit on top of cards and open panels. In a small window they join the goal card's column.
- **Small windows:** an open panel takes the window's width and the site panel steps aside until it closes; the campus bar, a waiting decision, Coming up (the three soonest), the photo bar and the notes find room of their own; a building's card stays clear of the dock; the top bar's figures fit in the scale-up and the planetary looks; the tutorial says where the safety margin went.
- **Panels use the room** when no site is picked, and no longer overlap the goal card in a full-HD window.
- **The orbit and solar-system views** have a bar: where you are, and the way back to the world map.
- **The site panel always describes the place on screen**, has no View button for the campus you are already on, and no longer shows a chip supplier's page for the Moon or stays over the orbit view.
- **Windows from the title screen** hold still while you switch tabs and topics, and scroll in one place. With keys or a controller they take the focus, Tab stays inside, and Esc gives it back to the menu.
- **What's New** shows the latest three releases (older ones a click away), with the game's icons instead of emoji.
- **Smaller things:** a stray blue square in every switch; dates read "14 Nov 2026"; the credits name every typeface; "No news yet" instead of a line from before the game began; day one's Finance says nothing is coming in or going out yet, and the top bar a plain $0/mo; tiles give their hints two lines; the Borrow slider leaves its label alone; photo mode no longer outlines the plot under the pointer; offline speed's "2 weeks"; Delete has a Cancel; a bankrupt company's Delete looks like it works; the planetary starts say what the difficulty changes; long waits read in years; Act V's chip counts are short; the ending says "click to continue" (the credits too); the end card's figures are in the game's typeface; the Charter panel in the later acts no longer shows the old mandate; the picked dock key keeps its picture in the last two looks; no error when there is no theme song; a key in How to Play keeps its bracket; locked Field Guide entries carry a lock.

## 0.15.2 — Way In (2026-11-14)
The last of the realism pass's leftovers, and everyone who works on a campus now goes in at a door.

- **People go in at the door** of every power plant and factory of the scale-up: the SMR plant, the reactor restart, the nuclear plant, hydro, geothermal, the packaging plant, the fab and the gigawatt campus. Their staff used to walk to the edge of the plot and vanish on the open ground in front of it. Now each plant's entrance opens for them, a paved way leads to it from the street, and they walk round the buildings, tanks and fences on the plot instead of through them.
- **And everywhere else:** the suppliers' fabs, offices, warehouses and gas yards, the mines, the cable landing, the Charter's buildings in Geneva (up their steps), the launch sites and the megaprojects (their offices, control buildings, substations, gatehouses and every fusion plant's control block). Yards, fields and building sites, where nobody would go indoors, no longer have staff vanishing at their edge.
- **Pedestrian gates** in the fences of the fusion plants, the converter station and the tank farm, where the office door stood a step behind the fence.
- **The gas plant's operators** walk onto the platform and in at a door instead of vanishing at the yard gate. The research lab's front door opens for its staff (it never did).
- **Nobody sinks into the paving** or floats beside it: people walk on forecourts, steps, podiums, platforms and the hydro road at their real height, and round shrub beds instead of through them.
- **A car no longer parks across a door:** the SMR plant's last bay ran through its lobby, and the geothermal plant's stood in front of its control building's door. The gas yard's tube trailer no longer fills its gateway.
- **A half-built wall has a top:** while a building goes up, its walls show their thickness at the line they have reached, with the bare inside beyond, instead of a paper-thin shell. The data hall's cladding ribs no longer show through on the inside.
- **The gas plant's control house** no longer has the old hut standing inside it (it showed through the walls while they went up).
- **Aurora is lighter to draw:** its far trees are the simpler kind, as on every campus's horizon, a patch at a time as you move about (a quarter fewer triangles in the habitat, the same picture).

## 0.15.1 — Loose Ends (2026-11-14)
What the realism pass saw and left, finished. (0.15.0 was never released on its own: this update brings both.)

- **Wheels turn.** Every car, van and truck rolls on wheels that go round, at the speed it is driving.
- **The flatbed comes in colours** like the other vehicles. Only its cab takes the paint: the timber deck and the load's straps stay as they are.
- **Buildings go up at the pace of the work.** A plant used to have its low buildings finished in the first quarter of the build and then nothing but one stack climbing for the rest. Now the foundations and the halls take most of the time and the tall parts follow.
- **An expansion looks like one.** Upgrading a building used to show the finished bigger one from the first day. Now the old building stands in scaffolding while the new one rises through it from the ground; solar fields, battery yards and wind farms gain their new rows a few at a time.
- **A reactor restart is an old plant put back to work:** it stands there whole from the first day, cold, with a crane over it, and steams when it comes online. It used to be "built" from the ground like a new one.
- **Parked cars arrive when a building opens.** They used to grow out of the car park slice by slice with the walls.
- **The concrete mixer no longer parks inside the entrance** of a building that fills its plot.
- **People's feet:** nobody floats beside a porch or a step any more (the map of what can be stood on is twice as fine). Nobody walks into the garage's open bay, through the workbench, and vanishes: the front door is the way in.
- **On the Moon, crews lope:** long, slow, low strides, leaning into them.
- **Street lamps** are a tapered column with a swept arm and a lantern, not a square post with a square bar.
- **The Steppe Cosmodrome is inland:** no sea behind its pad, and no surf to hear.
- **Doors open inwards.** A door swinging out could sweep through whoever was arriving at the step.
- **Front wheels steer** into a bend, and wheels turn in a moving vehicle's shadow too.
- **A new concrete mixer** with glass in its windows (the old one had open holes), in the same paints as the other trucks.
- **A half-built wall** shows bare concrete inside instead of its finished paint.
- **The open pit's trucks back up to a tip wall** and tip over it onto the stockpile. They used to tip driving forwards, their tails in the pile.
- **The reactor and the restart are floodlit at night:** a soft wash up the cooling towers and the containment, lamps round the dome. They were black shapes after dark.
- **The gas plant's control house** is a building at human scale, with a real door, a control room over the pipe yard and a lit window.
- **Hydro:** no more hard white glare across the reservoir; the tailrace ends in outlet works under the road instead of stopping at the edge of the plot.
- **Building sites of the megaprojects are lit at night:** floodlights on the tower cranes, lit builders' boards. Pumped hydro is built in a works yard round a clean excavation; the laser fusion plant goes up where the finished one will stand; trucks and crews at the converter station no longer stand inside its plant.
- **Geneva's flags** carry drawn emblems on clean fields instead of blocky squares.
- **Aurora:** cherry trees in blossom, tall cypresses and flower beds with real flowers, in place of the last old-style shapes.
- **Suppliers' sites** glow at night no brighter than your own plants.
- **Lit at night:** the research lab's own windows, pane by pane, with lights under its canopy; the gas plant gets a row of windows under each hall's eaves, lights over its doors and along its walkways, and a lit control house. Signs on the SMR plant and the fab are lit after dark.
- **The plants of the scale-up, looked at closely:**
  - Hydro: foam at the outlets that fades at its edges instead of hard white discs; the service truck parks beside the road, not across it.
  - Geothermal, reactor, gigawatt campus, packaging, fab: lamps that stood inside buildings, cooling towers, trailers or a row of generators stand where a lamp would.
  - Restart and reactor: the office stands in the fence line with its door on the street (the fence ran through it); the restart's skip is an open skip of rubble and its site cabin is tall enough to stand in.
  - Fab: the gate is where the road is, with a real barrier; the pipe bridge spans the lane instead of standing in it.
  - Gigawatt campus: cooling water runs in pipes overhead, not in boxes across the street; a flag that waves.
  - Packaging: the lorries' cabs no longer stand on the grass past the plot.
- **Suppliers' sites:** real transformers in place of olive boxes; lorries and vans stand on their docks, not in them, and are away at night; a proper wheel loader at the brine ponds; the warehouse's name is readable; the pit office has a door.
- **Megaprojects under construction:**
  - Each fusion design goes up as itself (a capsule on cradles, a stellarator inside rising portal frames, a laser chamber closing on its pedestal, a pinch vessel under its gantry). All five used to be a torus in a tokamak's drum.
  - Pumped hydro is built at its real size, its lower basin a dry excavation until the works are done.
  - The project office's roof is a planted meadow.
- **Asteroids:** ore rides in lidded tubs on a hauled cable between closed houses (it lay loose on an open belt, in next to no gravity); the hauler's load is netted down; crews glide along guide lines, clipped on, instead of walking; whoever stands still is tethered.
- **The yards in orbit:** every finished piece leaves under tow, none drifts off loose. Spacewalkers are tethered.
- **Geneva:** the secretariat's pool and the plaza's fountain hold real water over a tiled floor, under a stone coping.
- **Aurora:** hedges, flower beds and green roofs are real planting; ponds, pools and the fountain hold water; children play beside the swings and the slide, not inside them; people walk round the beds, pools and café tables instead of through them.

## 0.15.0 — True to Life (2026-11-14)
A pass over the 3D world for everything that would not be so in real life.

- **Cars have glass.** Every vehicle's windows are dark glass that mirrors the sky and catches the sun. The red hatchback with red windows is replaced by a new one, and the semi and the flatbed are new models too.
- **Cars come in colours.** A car park is no longer a row of the same red car: each car gets its own paint (white, silver, grey, black, blue, red, green, mustard and more), and no two side by side match.
- **Lamps sit on the bodywork.** Tail lights were pale balls hanging in the air behind trucks. They are red lenses on each vehicle's own rear now, headlights likewise.
- **The street ends properly.** The grey disc at the end of a campus road is a real turning circle: the road flares into it, the edge line runs all the way round, there is a planted island in the middle and a striped barrier where the road will go on when the campus grows. Deliveries drive round the island.
- **Roads look like roads:** sealed cracks, a ragged gravel edge where the asphalt meets the verge.
- **Trees, rebuilt.** Every tree, bush and cactus is new: real trunks and limbs, crowns of leaves instead of blobs and cones, several shapes of each kind, pines with drooping boughs, palms with fronds, birches, acacias, mesquites, sagebrush in dry country. They sway a little in the wind (not with Reduce motion on). Far-off trees are simpler ones of the same shape and colour. They also cost less to draw than the old ones.
- **Doors open.** People used to walk into a shut door and vanish. A door now swings open as someone comes up to it, they walk through into the dark, and it closes behind them.
- **Traffic waits for people** crossing a campus road.
- **Nobody walks through a lamp post, a power pole or a street tree.**
- **The grid substation has a yard:** crushed stone, a chain-link fence with warning plates, a gate and an apron onto the road. It used to stand on bare grass.
- **The ranch:** real cattle (the box cows are gone) at a pond with a trodden bank, reeds and rippling water, on open range instead of in a ploughed field.
- **Trees along the access road** and in the turning circle's island, of the country the campus is in. No tree stands right in front of the camera in the low views any more.
- **The buildings you build, looked at one by one:**
  - Gas plant: a way up onto its deck, a gas metering skid, transformers, lamps (it was black at night), the red warning lights on the stack rims instead of floating over a roof. The bigger plants are real combined-cycle blocks now: boilers behind the halls, a turbine house, a cooling tower.
  - Research lab: wings with windows, doors and roof plant instead of blank boxes, lit at night; the car park's bays sit between the lines; the biggest lab no longer hangs off the back of its plot.
  - Solar farm, battery yard, wind farm: rebuilt. Battery cabinets are taller than a person now, wind towers go up in sections while they are built, the solar field has a service lane and an inverter station inside its plot.
  - The garage: a real picket fence, a letter box, lit windows at night, a porch light, proper bushes and a leafy tree.
  - Open pit: the shovel digs where you can see it. Reactor restart: the conductors no longer run across the roller door. Lights for the fab, the crate yard and the crusher at night.
- **The later places:**
  - Launch pad: nothing fades in any more. The booster comes back down and lands on its mount, a transporter brings the next upper stack, the tower's crane lifts it on, and it launches.
  - North Sea wind farm at night: a lamp on every foundation, crew boats with lit wheelhouses and navigation lights.
  - Pumped hydro: the back of the mountain is a forested slope, not a wall; the stream has a bed.
  - Geneva: people on benches and at the café are figures, not blocks; nobody walks through a canopy post, a planter or the kiosk.
  - Asteroids: no smoke rising in a vacuum, finer dust, and the dark ones are no longer near-black.
  - Aurora's trees stay off the window frame. Cacti grow only in American deserts (the Sahara had saguaros).
- **Small things:** a crane's warning light turns with its jib; boulders on green land are grey stone, not orange; scaffolding stops at a sensible height; people at the edge of a porch stand on it, not in it.

## 0.14.2 — Clear View (2026-11-14)
The square that flickered on the globe is gone, along with a run of small bugs.

- **Fixed: a square that strobed on the globe** in the Linux app, in the main menu and in game, while the camera moved or zoomed. Two of the globe's effects, the sea's reflection of the sky and the aurora seen edge-on, could make a broken pixel on some graphics engines, and the glow spread it into a flashing square. Both are fixed where they start, along with the same kind of mistake in the clouds, the cable lines, the campus skies and the shading. The glow now drops a broken pixel instead of spreading it.
- **Keyboard shortcuts:**
  - Ctrl+C and other Ctrl, Cmd and Alt combinations no longer open panels (Ctrl+C opened Compute).
  - Holding a key no longer flickers a panel open and shut; only panning and zooming repeat.
  - After dragging a slider, Space, 1–4 and the panel keys work straight away, without a click elsewhere first. The slider keeps its arrow keys.
  - Escape leaves a text field and closes New company or Import.
  - During the Type I ending only Escape does anything. M used to swap the globe in under it, and the ending lost its music, its last shot and the end card's picture.
- **Skip ahead:**
  - It ran at half speed while the mouse was still.
  - It kept going under a briefing, then started the clock behind it. It now stops for one and can't start while one is open.
  - With Pause for decisions off, a decision already waiting made every skip stop after one day.
- **Double clicks:** Update could start two downloads, Found the company and Import could each make two saves, and a double click on a decision could answer the next card too.
- **On the globe, the Charter HQ, the megaprojects and the launch sites** said "Logic fabs" when you pointed at them. They now say where they are and what they are.
- **Settings that do what they say:**
  - Reduce motion now stills the campus clouds and leaves out rain, snow and dust.
  - Turning Weather on or off applies at once on a campus.
  - Battery saver's description says what it does: it draws about 30 frames a second instead of 60.
  - Reset settings no longer forgets the interface looks you have reached.
- **Small things:** no "running slowly… about 0 frames a second" question when the game starts in a window you can't see; the 3D view stays sharp when the window moves to a screen with a different scale; a contract you were halfway through posting in the Charter no longer carries over into another save.

## 0.14.1 — Distinct (2026-11-13)
Colour-blind safe colours now show up in every look.

- **Fixed: Settings → Accessibility → Colour-blind safe colours did nothing once the interface grew looks.** The looks painted good, bad and warning again afterwards, so red and green stayed red and green. Red–green and blue–yellow now win in all five looks, on the Charter's sticky notes, and with high contrast on.

## 0.14.0 — Mission Control (2026-11-13)
The interface now grows up with your company: plywood and paper in the garage, pure light by Type I.

- **An interface that changes with every act.** Nothing moves (panels down the left, the clock and the figures across the top, the Kardashev scale at the right, the site you picked on the right, what is coming along the bottom), but what it is made of does.
  - **Act I, the garage:** plank rails, figures on pinned paper tags, the date on an index card, label-maker keys, a tape measure for the Kardashev scale, sheets held up with masking tape, goals on a sticky note.
  - **Act II, the scale-up:** metal rails, amber readouts, lit keys, a brass gauge, paper on clipboards.
  - **Act III, the Charter:** slabs of black glass, touch keys, the site on a tablet, notes written with a stylus. The sticky notes are still stuck on the hardware.
  - **Act IV, planetary:** one thin strip of metal left along the top; everything else is projected in teal light.
  - **Act V, Type I:** only light. The Kardashev scale is an arc across the sky with the Sun where you stand. One thing is solid: Juno's sticky note from 2027, kept.
- **Notes on the world.** On a campus, what the interface has to say about a building is pinned to the building: "nearly full!", "empty! order chips", "7 mo to go", "free plot". Point at a building and it is ringed, with its card beside it on a leader instead of chasing the pointer. Each act writes in its own hand: paper flags and a red pen, grease pencil on the glass, a stylus, then labels and brackets of light.
- **Decisions follow suit:** a newspaper clipping in the garage, a typed signal in Act II, a message on glass in Act III, a transmission in light after that.
- **The title screen and the loading screen wear the look of the company you would continue** (the garage's when you have none).
- **Settings → Display → Interface look** keeps any look you have already reached, if you like one too much to leave it.
- **Coming up moved to the bottom of the screen,** beside the latest news: a line of what you are waiting for, soonest first. Click one to skip the clock ahead to it. Acts IV and V show what is on the horizon there (the plan's end, the next stage, projects, the Council).
- **The left rail's keys carry their names** when there is room for them.
- **Every panel opens with its numbers.** Orders, Stats, Goals, Team, Deals, Blocs, the Charter, the Council, the Planet and the System now lead with a row of big figures, as Compute, Finance and Research do.
- **Finishing an act** is a certificate with a gold seal in the paper acts.
- **High contrast** has its own rules in every look.

Under it, the first pass of the rebuild: a new typeface, panels that lead with their numbers, a build menu with pictures.

- **A display typeface.** Titles, labels, buttons and every figure are set in Saira, a squared, technical face; running text stays in Atkinson Hyperlegible. Numbers look the same in a sentence as in a table, and the slashed zeros are gone.
- **Night-blue glass.** Panes are deeper and bluer, with a sheen at the top, a crisp edge over a bright sky, brighter text, and clearer greens, ambers and reds.
- **The top bar:** the speed buttons and the date are one clock, with a light that runs along its foot while time does and an amber edge when it stops ("Paused" replaces the company's name). Each figure sits on a plate in its own colour. The Kardashev meter has a ring that fills toward the next milestone, and says what that milestone is.
- **The dock:** every button on its own plate, the panels in groups, and a label that stands beside the button you point at: its name, its shortcut key, and one line on what it is for.
- **Panels that lead with their numbers.** Compute, Finance and Research open with a row of big figures (compute, best model, revenue and safety margin; cash with its curve, net a month, runway and valuation; research a day, how much is done, what is in the lab). Compute shows your split as one coloured bar over its sliders and the safety margin on a dial; Finance draws the month's costs as shares; halves of the later acts' panels sit on cards.
- **Research** has a colour for each field and a count at the head of each column; finished projects fold down to their names, open ones show their cost on a tag, and the one in the lab glows.
- **A build menu with pictures.** Every building in the site panel is shown as its own 3D model, in the build cards and in the list of what stands there.
- **Event cards wear their kind's colour** (a disaster glows red-orange, politics and safety blue, the market green, the story gold), their picture stands on a lit plate, and each choice has an arrow that leans in when you point at it. Finishing an act gets a gold card.
- **The title screen:** the menu is in capitals without its small icons, in three groups; Continue says whose company it opens, which act it is in, the date, the Kardashev figure and how long you have played.
- **The loading screen** shows the planet's edge at sunrise under the logo, a line of progress with what is being done, and something to read: one of a dozen facts and tips.
- **Small things:** tooltips have a title line and show shortcut keys as keys; switches, sliders, tabs, segmented choices and progress bars are redrawn; the close button turns as it lights.

## 0.13.3 — Steady Hand (2026-11-13)
A fix for the stronger graphics card on Linux.

- **Fixed: the Linux app could crash at the first click after switching to the stronger graphics card** (often on "Keep it"), leaving a black window. The game's sound could not find what it needs to play on the system's web engine, which the app uses on that card. Sound now plays there and the game keeps running. If it happened to you, the game already went back to the automatic card by itself; update, then choose Stronger again in Settings → Display.

## 0.13.2 — Solid Ground (2026-11-11)
A sweep for things that looked wrong: on the campuses, on the globe, in space and in the interface.

- **Feet on the ground.** People stood ankle-deep in paving, porches and plots, and walked through each other. They now stand on whatever is under them and keep an arm's length apart; Bit floats clear of heads.
- **Cars on their surface.** Parked cars sank into some car parks and floated over others (a third of a metre at the chip fab), overlapped in their bays and, at the data halls, stood half a metre off their marks. Traffic sat in the road.
- **Car parks you can see.** The asphalt and bay lines of every data hall, lab and wind farm lay buried under the plot's paving, like the garage's driveway and path. Paved paths now go round car parks instead of under the cars, and lie flush with the ground.
- **Night:** the data hall's lobby window was a blank white board; it is framed glass now, lit from inside.
- **The gas plant:** nobody wades across its platform, and the cement mixer no longer parks inside it.
- **Roads:** Geneva's street, its pavement and its lamps no longer run into the lake; on the big megaproject sites and at the spaceport the access road no longer stops in open ground: it runs up past every row, with a gravel lane along each.
- **Skies:** Wyoming's buttes stood as a striped wall across the sky; the plains keep theirs low. Desert farm circles are worked in quarters with wheel tracks instead of one flat green. The sky over the asteroids and the yards has its stars back, stations in open space are no longer burnt out to white or lost in black, and Moon rocks are grey, not sandstone. Steam and smoke take the colour of the sunset instead of glowing white.
- **The globe:** labels keep clear of the interface and the screen's edge and fade in and out; megaprojects no longer sit on a khaki disc or scatter reactors in the sea, and they go dark at night like the land round them; solar fields have their true colour; power lines end at a station instead of at nothing; the first liftoff and the test satellite can actually be seen; freight grows as you come down to it, and a shipment crossing land is a lorry.
- **The menu film:** every globe shot has its own time of day, so "Night falls over Asia" is no longer in daylight when you open the game at the wrong hour.
- **Space:** the solar-system view's labels lost their faint boxes; power beams no longer swell into searchlights when the camera flies close.
- **No more emoji.** Event cards, the news, toasts, goals, reports and the handbook used about 130 different emoji as markers; they are drawn as the game's own icons now.
- **A top bar that fits.** In Acts IV and V the safety margin hid under the K meter; the bar now tightens itself step by step, and big numbers have thousands separators. The dock fits all 19 buttons on a small window.
- **Tidier panels:** one kind of scrollbar everywhere, rows that line up (grid routes, asteroids, orders, sliders), labels that no longer break after one word, the right icons on the Field Guide and Achievements windows, and panes solid enough that the map does not read through them.
- **Other places:** mine trucks no longer drive through each other, two wind turbines on one tile no longer cross blades, the launch pad's flame trench and crawlerway are visible, launch smoke takes the light of the hour, and Ring One's radiator no longer breaks into sparkles.

## 0.13.1 — Strong Suit (2026-11-11)
The stronger graphics card now really is the faster one on Linux.

- **Fixed: the game ran far slower on the stronger graphics card in the Linux app** (about 3 frames a second instead of 19 on the test laptop). The web engine packed inside the app could not pass pictures from that card to the screen without a slow detour. With Stronger chosen, the app now uses your system's own web engine when there is one: 36 frames a second on the same laptop.
- **The trial now measures.** After switching, the game times how fast it runs and shows you the number beside the automatic card's. If the stronger card is slower on your computer, it says so and suggests going back; a choice kept earlier that runs slowly gets the same question at the next start.
- The trial's countdown follows the clock even when the game is struggling, and lasts 25 seconds.

## 0.13.0 — New Faces (2026-11-11)
The last of the pixel art is gone: everything in the interface is now drawn to match the 3D world.

- **Everyone has a new face.** The advisors, Bit, every company boss, delegate and governor are little 3D busts now, with their moods (happy, worried, angry, excited) and, in Act V, their age. Bit still changes shape with every model generation, all the way to a free mind.
- **New icons everywhere.** All 123 interface icons and the dock's buttons are redrawn as smooth, shaded icons in the same colours you already know, sharp at any interface size. Achievement medals too.
- **A new logo and app icon.** The logo is the same wordmark as a 3D sculpture; the app icon is the game's own Earth.
- **The Type I end card** is a full-HD picture of your Sun ringed by the swarm, with your run's numbers.
- **Home-site pictures** on the New company screen are smooth relief maps.
- **Graphics card (Settings → Display).** On a laptop with two graphics cards the game can now run on the stronger one: better picture and frame rate, more battery. The game restarts to switch and gives you 20 seconds to keep it; if the picture is wrong, it goes back by itself. (Tested on Linux; new on Windows.)
- **Retro options removed:** the Classic interface look, the Pixel text font, the CRT filter and the Chiptune soundtrack. Old settings carry over to the standard ones.

## 0.12.0 — All In (2026-11-11)
One game, in 3D, on your computer. The pixel-art edition and every way of playing outside the desktop app are retired, so all the work goes into the game that is heading for Steam.

- **3D is the game now.** The app opens straight into it: no Edition switch, no hand-over from the pixel game. Your companies, settings and achievements carry over untouched.
- **Desktop only: Windows, macOS and Linux.** The browser version, the installable web app and the Android app are retired. Old links to the web game lead to the home page.
- **Settings tidied.** Gone: Edition, Pixel size, Clouds on the map and Fullscreen on phones (none of them did anything in 3D). Soundtrack is a plain choice now: Cinematic (the default) or Chiptune.
- **The website** shows the 3D Earth from the first moment (no pixel globe first), and offers one download per system, with yours picked out.
- **Saving files works in the app.** Photos and the Type I end card go to Pictures/The Kardashev Project; exported companies and the playtest log go to Documents/The Kardashev Project. The game tells you where, and never overwrites a file. (Before, the buttons did nothing inside the desktop app.)
- **A lighter app.** The pixel renderer and its engine are no longer shipped or loaded.
- Kept from the pixel days, on purpose: the logo, the advisors' portraits, the small interface icons and the Type I end card are still pixel art.

## 0.11.0 — Golden Hour (2026-11-10)
The 3D edition, filmed properly: real skies and light at every hour, a living globe, a space worth looking at, an interface made for it and a new sound. The pixel edition looks as it did, and gets the new sound engine too.

**Light and sky (3D campuses)**
- A real sky over every campus: the sun and the moon as discs, drifting clouds lit from the sun's side, stars and the Milky Way at night, and the northern lights over Luleå, the fjords and Reykjanes.
- Light that follows the hour: crisp noon, a warm golden hour with long shadows, a pink sunset, a blue hour when the windows come on, and moonlit nights you can see by.
- Haze toward the horizon, warm when you look into the sun, so the far land fades into the sky instead of ending.
- Lamps really light the ground, the walls, the cars and the people near them at night, and headlights sweep along the road.
- Glass, solar panels and water mirror the sky.
- Sharper, deeper pictures: the blur now follows true distance (sharp where you look, soft in front and behind), with richer contrast and colour.

**Places**
- Tilt the camera all the way down to the horizon: mesas, mountain ranges, forests and the sea are part of the view now. Cliffs show their rock in level layers.
- Lakes and seas have turquoise shallows, a line of foam on the beach, ripples and a glint under the sun or the moon.
- Rain falls in fine streaks and wets the roads and roofs; under cloud the light goes soft and grey.
- Aurora, the habitat, is seen down its length through a wider lens: the land curving up both sides and overhead, the sky windows, the sun-line and the bulkhead at the far end.
- Arriving at a place, the picture fades up and the camera comes down and settles.

**The globe**
- The Earth rebuilt: real weather (the tropical rain belt, storm tracks, spiral storms, clear deserts) drifting over it and casting shadows, forests, deserts and snow in their own colours, mountains that catch the low sun, turquoise coasts, and the sun glinting on the sea.
- A proper atmosphere: a thin bright limb by day, orange and violet along the edge of night.
- The night side is alive: towns and cities as thousands of small lights, moonlit land and sea, auroras round both poles.
- Stars in their colours, the Milky Way, and the Sun itself in the sky.
- Cables, sea lanes and power lines glow, with light travelling along them; sites ping when you pick them; labels are easier to read.
- The globe now turns and zooms under your hand: the place under the cursor stays under the cursor.

**Space and the ending**
- The solar system view: a living Sun with a corona and flares, the swarm as thousands of sails that catch the light on their orbits, lit planets and asteroids, the Milky Way behind.
- The orbit view: the Earth fills the frame, satellites fly in their planes with trails, stations carry running lights, launches rise as arcs of fire, and a solar storm lights the auroras.
- Reaching Type I is now one unbroken shot: sunrise over the Earth's edge, out past the Moon, and the swarm turning to the Sun.

**The 3D interface**
- A new look for the 3D edition: clean dark glass panels, larger and clearer text, and a K meter that shows your next milestone. (Settings → Display → Interface look → Classic brings the old frames back.)
- A new title screen: the tour fills the screen like a film, with the logo, a simple menu and a caption for each shot. Continue is the first button when you have a save.
- A loading screen with the logo and a progress line.
- The menu's tour is directed: every shot has its own light (golden hour, dusk, night) and its own camera move.
- Bigger screens get a bigger interface on their own; the Steam Deck's screen fits.

**Photo mode**
- On any campus, press Photo: the interface steps aside and the game waits. Choose the hour, the weather, the lens and the blur, and save a 4K picture with no interface in it. Esc goes back.

**Sound**
- A new soundtrack for the 3D edition: seven pieces built on one theme, from the menu through each era to the ending, with warm pads, plucks, bass and gentle drums. The music rests when you pause, picks up when time runs fast and tightens in a finale. The chiptune is still there: Settings → Audio → Soundtrack (it stays the pixel edition's default).
- Every sound effect remade, and new ones for finished buildings, trained models, achievements and act endings. Buttons click, and effects play in the music's key.
- Places sound alive: wind that comes and goes, birds by day, crickets at night, rain with far thunder, surf, the lake, the hush of the Moon. The 3D campuses had no background sound before.
- A proper mix: reverb and echo, a limiter so nothing clips, and stereo. Music is much louder than it was at the same slider (it was very quiet). A separate Ambience volume slider.

**Smoother**
- Medium and low detail do less work per picture than before the new effects went in; high detail no longer draws the scene twice for its shading.

## 0.10.1 — Lived In (2026-11-10)
A big polish pass on the 3D edition: a steady globe, proper roads, real grass and farmland, traffic that drives like traffic, and people with a working day.

**The globe**
- The globe behind the main menu no longer flickers or shimmers as it turns: coastlines, borders, cables and cloud edges are smoothed, and fine detail no longer crawls.
- A richer Earth: the pixel map's colours for every land and the sea's depth bands, relief, sea ice, softer clouds and a clearer highlight on the region you select.
- The solar megaprojects of Acts III–V no longer shimmer either.

**Campuses**
- Roads are one smooth road instead of tiles, with painted lines, stop lines, kerbs, pavements, rounded junctions and a turning circle. The side roads to new buildings get them too.
- No more floating edge: the land is levelled under every plot you could ever build, building never moves the gate or anything already built, and nothing hangs off an edge.
- Grass you can see blade by blade up close, swaying in the wind.
- New rocks, boulders, broadleaf and pine trees near the campus (made with Meshy, like the people), rounder bushes and softer foliage.
- Farmland around the campuses: crop fields in rows, pasture, orchards, irrigation circles in dry country, hedgerows and lines of trees.
- Crisper close-ups, warmer colours in Act I, and daylight you can see by in the far north (Luleå, the fjords, Reykjanes), where the winter sun used to barely clear the horizon.

**Traffic**
- Cars and trucks take real turning arcs, slow down for bends, keep their distance and queue, give way before turning across traffic, and wait at stop lines for a gap. Delivery trucks keep to their lane and unload outside the buildings.

**People**
- People keep a working day on the campus's own clock. Staff arrive in the morning from their cars or the gate and go in by the door; they come out for coffee, phone calls, errands and lunch on the benches; engineers walk the fence line; everyone heads home in the evening. Building crews hammer and carry, and a night guard patrols with a torch.
- Nobody walks through buildings, fences or parked cars any more: people follow the pavements and paths.
- New animations: talking, listening, phone calls, coffee, sitting, hammering, carrying.
- Advisors spend the day where their work is (click one, as before), and Bit floats beside one of them.

**Smoother**
- The 3D resolution steps back up at most every 12 seconds, so the picture doesn't keep sharpening and softening.
- Starting or finishing a building no longer stutters.

## 0.10.0 — Third Dimension (2026-11-10)
A second way to see the game: the 3D edition, in beta. The same game, the same acts and the same saves, drawn as a handmade scale model instead of pixel art. Switch in Settings → Display → Edition.

**The 3D edition (beta)**
- The world map is a 3D globe: the real sun moving over it, drifting clouds, city lights on the night side, and every site, cable, ship and supergrid line on the surface.
- Every place is built in 3D, all five acts: the garage and its first data halls, every power plant and upgrade, the suppliers, mines and landing stations, the Charter's Geneva headquarters on the lake, the megaprojects, launch sites where rockets lift off, fusion plants, the Moon base, the orbital yards, Ring One, Aurora's town inside its habitat, and the asteroid mines.
- People walk about (your advisors too: click one to hear what they think), cars and trucks come and go, and each campus sits in its own countryside: deserts, forests, coasts, mountains, snow.
- The orbit and solar-system views are 3D too, and so is the Type I ending.
- The menu's tour flies over all of it.
- Settings → Display → 3D detail: Auto keeps it smooth on your machine by lowering the 3D resolution when the graphics card can't keep up (the text and panels stay sharp). High adds soft contact shadows; Low is for older laptops.
- The game remembers your edition: the desktop and Android apps open straight into it next time.
- It's a beta: expect rough edges, and tell us what you spot.

**Both editions**
- The opening fade can no longer hold the screen dark for a few seconds after a slow start.

## 0.9.4 — Fast Lane (2026-11-08)
Desktop app updates that take seconds instead of half an hour.

**Desktop app updates**
- The game now downloads updates itself: the file comes in small pieces over six connections at once, spread across GitHub's servers. A connection that stalls or crawls is swapped for a fresh one, and nothing it already downloaded is lost. The 93 MB Linux app arrived in 5–7 seconds in tests, where one slow connection had taken over 25 minutes.
- The update is still checked against its signature before anything is installed, exactly as before.
- If this download can't run, the game falls back to the old one.
- This works from the next update on: the update to 0.9.4 itself still uses 0.9.3's download.

## 0.9.3 — Clear Signs (2026-11-08)
New icons for the dock: more detail, sharp at any screen scale and easy to tell apart. Plus steadier updates for the desktop app.

**The dock**
- Every dock button has a new icon with nearly three times the detail: a chip for Compute, a parcel for Orders, a flask for Research, a coin for Finance, rising bars for Stats, a handshake for Deals, two flags for Blocs, a target for Goals, an open book for the Field Guide, a front page for News, a pylon for power lines, a gear for Settings, and new ones for the Charter, the Council, the Planet and the System. Each has its own colour, so the dock reads at a glance.
- The icons are drawn pixel-perfect at any screen scale (125%, 150%, phones): every pixel the same size, no more uneven, fuzzy edges.
- The red badges on dock buttons are small again: they had stretched into bars across the top of the button.
- How to Play's list of panels shows the same icons.
- Settings → Display → Interface look → Classic keeps the old icons.

**Desktop app updates**
- When the download from GitHub stalls, the game starts it again on a fresh connection instead of waiting it out (one stuck connection made the 0.9.2 update take half an hour). The update message says "reconnected" when that happens. This helps from the next update on.

## 0.9.2 — Pocket Size (2026-11-07)
A pass over the whole game on phones held sideways: everything fits on the screen, nothing you need to tap hides off the edge, and the Android app stops wasting the space beside the camera.

**The tutorial on a phone**
- Bit's speech bubble measures itself and takes the first spot that fits whole: below, above or beside what it points at. A long step scrolls inside the bubble, and its Next button is always on screen (on a short phone five of the twenty steps used to push it off the bottom). Act II–V briefings work the same way.
- On a phone the bubble is wider and its text a little tighter, so a long step takes fewer lines.

**The main menu**
- On a phone the menu is two columns, centred on the left edge: every item is on screen without scrolling, the Continue button on top.
- The Android app no longer leaves an empty strip between the camera and the menu: the app already keeps clear of the camera cutout, and the page used to add the same gap again (the whole game sat that much further in).

**The game screen**
- The top bar fits a phone: tighter speed buttons, date, stats and Kardashev meter, so money, power, compute, your model and the safety margin all show. In later acts, when there are more numbers than room, they scroll sideways and a fade on the right says there's more.
- Messages (toasts) sit over the news line at the bottom instead of on top of an open panel: one line each, the newest two, and a tap clears one. News → Messages keeps them all.
- The five-year and era plans keep their Begin button pinned at the bottom while the plan scrolls.
- On a campus, the bar with World map and Time-lapse moves beside the dock, out from under the inspector.
- Bigger tap areas for small buttons and the speed controls, and taller sliders with bigger handles, on touch screens (nothing moves, the buttons just catch a near miss).

**Every screen size**
- Panels, windows and cards now size themselves to the screen correctly at any Interface size: at 125% or more they used to run off the bottom of the window, and on phones they stopped short of it.
- What's New shows bold text as bold.

## 0.9.1 — Skip Ahead (2026-11-06)
Less waiting, more seeing: skip straight to what you're waiting for, things to do during the long first year, charts of your whole run and a look at what you've built.

**Coming up and Skip to next**
- Under the goal card: everything you're waiting for and how long it takes — buildings, upgrades, chips on their way, grid connections, the training run, research, and in Act III Charter projects, bids and the next Council session.
- **⏭ Skip to next** runs the clock flat out until the first of them lands; the small ⏭ on each line skips further ahead. Any event card or speed button stops a skip, and a bar at the top shows where you're headed, with a Stop button.

**The long wait in Act I**
- Five optional side goals that pay research: a second site, a research lab, a wind farm, stop renting cloud chips and run on your own clean power. One shows under the goal card; Goals lists them all.
- Four new Act I research projects: Data Curation, Prefab Electrical Skids, Weather-Aware Dispatch and Red-Team Bounties.
- Bit suggests what to do while the next model trains; Penny reminds you about rented chips once more in Act II.

**Stats**
- A new Stats panel (dock, or K): cash, revenue against costs, compute, power, chips, your models against the frontier, the safety margin and the Kardashev scale, plus the Charter treasury and warming later on. Hover to read any month; this act, five years or the whole run.
- Saves from before this version show their cash and revenue history right away; the other charts fill in as you play.

**Little things**
- When a hall, a lab, a big power plant, a fab or a megaproject stage finishes, an advisor offers to take you there for a look.
- Pin a goal (📌 in Goals) to keep it at the top of the goal card.
- News has a Messages tab with every advisor pop-up this session; the ones that flew by while you fast-forwarded are marked, and the News button counts them.

## 0.9.0 — Easy Start (2026-11-06)
A friendlier way in: a cleaner, more modern interface around the same pixel world, a handbook that explains what a normal day in the game looks like, a fuller tutorial and advisors who speak up when something is stuck.

**A more modern look**
- Softer panels, title strips with a thin accent line, section labels with a hairline, smooth slide-in motion and buttons that light up on hover. The world, the pixel icons, the pixel corners and the pixel titles stay as they were.
- The open dock button gets a gold marker, badges pulse gently, the current speed shows in teal, toasts carry a coloured edge with readable text and numbers line up neatly.
- Prefer the original chunky frames? Settings → Display → Interface look → Classic.

**How to Play**
- A new handbook: from the main menu, the ? button on the dock, or the ? / F1 keys.
- The five acts and where you are, the core loop as a diagram, **a typical day** (a six-step routine plus a timeline of your current act), what every part of the screen and every dock button is for, time and speed, power, chips, models and safety, the common mistakes and the controls.
- Each later act adds its own page when you reach it, and its opening briefing points you there.

**A fuller tutorial**
- Bit now explains why each step matters: the whole loop in one breath, what red numbers mean, what the four compute sliders do, why sites differ.
- Four new steps after your first chip order: speed up, the dock, a typical day and where to find How to Play.

**Advisor tips**
- Once per company, and only when something is stuck: a slow clock during a long build, an idle lab, a half-empty hall, a brownout, rentals left running, a negative safety margin, a short cash runway, your first campus.
- They never stop the clock, go away once you fix the problem, and come with a one-click fix and a "Learn more" link. Settings → Gameplay → Advisor tips turns them off.

## 0.8.1 — Linux sound fix (2026-11-06)
- The Linux AppImage no longer closes the game the moment you click or press a key on Arch, Fedora and other non-Ubuntu systems. The AppImage now carries the sound libraries the game needs instead of looking for Ubuntu's.
- On those systems, version 0.8.0 and older can't update themselves to this one (pressing Update starts the game's sound, which brought the crash): download the new AppImage once from the website and replace the old file. Later updates come to you as before.
- Windows, macOS, the .deb, Android and the browser game are unchanged.

## 0.8.0 — Stakes & Polish (2026-11-06)
A deep pass through the whole campaign before the big playthrough: more fun, clearer, steadier, without new systems. Every finale can now be lost, and every act asks fewer, better questions.

**Your first hour**
- Bit's tutorial is no longer interrupted by event cards, keeps toasts out of the way of what it points at, adds a battery step (solar alone leaves the hall dark at night) and says why a full hall matters.
- Chip orders default to filling the hall, with the free rack space shown — a half-empty first hall used to stretch the Garage to five years or more.
- Goals show progress: "Data Center 31% built · 8 mo to go", "$1.2M / $5M a month", "Bit-2: 45% trained · ~6 mo at today's compute".
- Training runs have beats: a quarter, half and three quarters trained, in Bit's voice. A new model gets a proper toast.
- Penny warns when cash covers less than about six months; build cards show running costs (a research lab is $3.5M a month); the Compute panel shows the next model's ETA before you start it.
- The Research panel only counts what's open to you, shows later techs as locked with their act, and says when there's nothing left to research.

**Fewer, better cards**
- No random cards while a finale is running (the Crunch, the Threshold, the Heat Wall, Solar Maximum).
- Once you're the Steward, company cards stop when your company is in the blind trust, sold or a public utility: the trustee (or its new owners) answers them, in the news.
- Act V draws its own cards, half as often; earlier acts' cards stay in their acts.
- No more cards that charge you for nothing (helium, transformers, export controls), droughts and storms only where you've built, the highlighted choice is always one you can take, and a card with nothing left to choose has a Continue button.

**The Scale-Up (Act II)**
- The Crunch begins once any four of the six IPO goals are met (or by mid-2034), and its tracker explains each front: hover to see what's pushing it and what's holding it back. Your choices matter more; the blockade bites through chips stuck at sea.
- Stuck in phase 1? With Bit-3 trained, Penny finds a smaller Series B after about two and a half years.
- Contract offers show how much you could deliver; export rules are flagged on the site before you build; sovereign deals live on the Blocs screen; board reviews count growth in volume and routine ones are news.
- Fixes: the heat dome no longer hits one region twice, sovereign discounts no longer double up, HBM deals cover what they say, treaties can't be pumped for goodwill.

**The Charter (Act III)**
- The renewal vote judges your decade: the Mandate goals you met, your Legitimacy, how the Threshold went, and whether your own company won the contracts. Sol's count shows every bloc, the ones on the fence and what each outcome means for Act IV; your closing speech can swing a close vote. The Overview shows how the Council would vote today.
- The Threshold builds over its 120 days, and Mandate goals you never met make their front harder.
- Legitimacy falls if the Charter builds nothing for a year or sits on its money, and its tooltip shows what moves it each month.
- Each bid shows what it adds to the monthly payments, with a warning before an award the treasury can't carry; tenders stay open a month after the last bid and you're told when the bids are in.
- Far fewer "a contractor wants more money" cards; Bit's co-pilot stops duplicating contracts and pauses and resumes on its own; a bloc that walks out comes back when it gets what it asked for.
- Phase 3 opens as soon as the Build-Out is done, and the Charter panel says what opens the next phase and by when. Spaceports can be built again in Act IV.

**Planetary (Act IV)**
- Between plans, the planner keeps building by your priorities (Autopilot, on by default; switch it off on Planet → Overview).
- Planet → Overview shows what opens the next plan, with checkmarks and the date it opens anyway. The Fusion Age no longer waits six years for a target it can't reach: Act IV takes about 17–20 years instead of 21–26.
- The planner pays its way: it budgets what it still owes, keeps your reserve, and builds smaller when money is short. A time jump stops early, with its report, if the treasury runs dry, Legitimacy crashes or a bloc walks out.
- The jump report leads with what mattered (fusion pilots, losses, link faults) and shows the treasury; Bit's diary names the pilot results and explains where Legitimacy went.
- The plan screen has "Not yet — let me look first"; Orbit & the Moon can't be picked before stage 3; links, fusion pilots, air capture and water work can be posted during the Mandate.
- The Heat Wall pushes back: its fronts start from the state of your world and rise faster, your choices matter, and a neglected front can be lost.
- Fixes: the tritium shortage can happen, cards that table a resolution are greyed out when it can't be tabled, the World view shows Act IV's target and when growth is capped, and the Goals panel has Act IV's stages.

**Type I (Act V) and the ending**
- Fixed a lock-up when Kip's or Iris's moment came before the longevity treatments were ready.
- The last climb always reaches Kardashev 1.0000 — everyone pushes harder each year — and the shipyards pause for the storm, so Type I always comes after it.
- Solar Maximum is a real test: preparation softens the storm but can't stop it, and a loose strain, minds with no say, low Legitimacy or any Type I checklist item still open push their front. The checklist shows which front each item protects.
- The growth dial shows a forecast Type I year and what each setting risks; every drifting strain gets its card, and the Foundries tab has Halt & verify.
- Going over the Thermal Line no longer sticks; the third era runs up to 10 years and stops by itself at K 0.99; story cards held during an era jump arrive one at a time and say how things are now.
- The ending: Bit's diary of the last climb on the Type I card, the right names and Type II's true scale in the epilogues, the original cast's faces in the credits, your choices in words in the campaign stats, and Bit's final form plus a line about your run on the end card.
- Late Act IV and Act V run three to four times faster.

**Phones and small screens**
- The button bar fits every act (it ran off the screen from Act II on phones and in Act V on laptops), and scrolls with a fade when it must.
- Taps that drift a little still count as taps, and markers are easier to hit with a finger.
- Event cards and panels use the whole screen; buttons Bit points at scroll into view.
- Back (Android) and Escape close menus, dialogs and reports first.

**Smoother everywhere**
- No more slowly growing memory when you hop between the map and close-ups in Acts IV–V (on phones it could end with the app reloading).
- At most 60 frames a second (30 with Battery saver or while the game sits paused): kinder to batteries, and time-lapses take the same time on every screen.
- Leaving a close-up is quicker; the detailed world map is prepared in the background once you're playing, not while you're in the menu; the solar-system view, the Type I ending and the orbit view are much lighter, with the same look.
- Dragging the map with a finger no longer jitters, taps land exactly on markers, a cancelled touch isn't a tap, and trackpads no longer shoot through the solar system to the map in one swipe.
- The Sahara close-up works on phones that can't take very wide images; megaprojects show over the Act IV–V ground tints; the globe's night side has the right colours in every era.

**Time and coming back**
- The clock starts again by itself after a report, a confirm or a card.
- Time away only counts when the game was running and nothing was waiting for you, and not at all in Acts IV–V (the year you reach Type I is your score). Research keeps going while you're away.
- The away report covers the Charter and ends with your next goal.
- Skipping a jump or an era no longer freezes the page.

**Fixes**
- The Hard rescue comes first on the bankruptcy card; emergency cuts cost research; investor terms hold the safety cut for six months.
- A zombie chip order after the Hsinchu quake; two Field Guide entries that couldn't be opened; saves that silently failed in private mode now warn; sounds no longer burst after the tab was hidden; mouse moves over the map no longer redraw the whole interface.

## 0.7.0 — Sandbox & Soundtrack (2026-11-05)
- Sandbox mode: New Company → Sandbox. The campaign's world with switches you can flip any time from the 🧪 badge: money that never runs out, research four times faster (or everything known), building overnight, and sliders for bloc politics, climate sensitivity, crises and chip prices. No records or unlocks.
- 37 achievements, from training Bit-1 to reaching Type I before 2090, with a few secrets around campus. Main menu → Achievements.
- A soundtrack that grows with you: a chiptune track for every era, from gritty Smog & Silicon to shimmering Swarmlight, and the sound of each place: data-hall hum, surf, rain, crickets at night, the Moon's suit radio, the quiet of space.
- New sounds for launches, the mass driver, time jumps, big decisions, the swarm and the storm.
- Balance: the first data hall builds in 10 months (was 15), and the seed round is $450M on Standard (was $400M) and $380M on Hard (was $250M). Hard's Garage is tough now, not impossible.
- Fewer repeat cards: a board review the board passed is news, and routine project overruns and scandals settle themselves between the ones that need you. Acts III and IV ask about a third fewer questions.
- Once you're the Steward, a company that runs dry gets a bridge loan instead of ending the campaign, and a company you sold or handed to the Charter stops sending you its bills.
- The main menu's tour flies through every act now: Geneva, the Sahara, the supergrid, a spaceport, orbit, the Moon, the solar system, Aurora and an asteroid.
- Province governors: twelve faces, and what keeps each of them up at night, in Planet → Provinces.
- The Moon's crew lander takes off from Pad A, and in garden provinces old megaproject land goes back to meadow and woods on the map.
- Playtest notes: turn them on in Settings → Gameplay, then press J to jot down what you think as you play. Settings → Data → Log saves your notes and your time per act.
- Fix: typing in a text box no longer sets off game shortcuts.

## 0.6.1 — Signs of Life (2026-11-05)
- People you can actually see: everyone on campus is redrawn bigger, with an outline, a face, hair and clothes that fit the job (hard hats and hi-vis on building sites, lab coats, spacesuits on the Moon), and the fashions change with the era.
- They walk along a pavement now, and they have things to do: they go in and out of the buildings, stop to chat, take calls, carry boxes off the delivery truck, hammer away on building sites and react to the news with little speech bubbles.
- Your advisors are out on campus too, in their portrait colours, with Bit floating along. Hover over one to see who it is, click to hear what's on their mind.
- More life: a dog, cyclists, birds, delivery drones from the Solarpunk Bloom era on, and delivery vans that go electric, then driverless.
- Nights: street lamps and doorways throw pools of light that people walk through, and trucks have headlights.
- Buildings show how they're doing: empty halls dim their lights, a brownout puts warning lights on the roofs, a new building flashes and gets a cheer when it opens, and building sites throw welding sparks.
- Calmer skies and ground, haze on the far hills, soft shadows where things meet the ground, and grass and bushes right in front of the camera.
- Cleaner art on the Moon, the asteroids, the Aurora habitat, the L4 and L5 yards and Ring One.
- The world map is easier to read: names no longer overlap, crowded markers spread apart so every site can be clicked up close, and the icons stand out on any terrain.
- "Built by ApexForge" on the website, the main menu and the credits.

## 0.6.0 — Type I (2026-11-04)
- Act V, Type I: the last act of the campaign, from 2068 to the day Kardashev reaches 1.0000. Your score is the year you get there.
- The Thermal Line: every watt ends up as heat, so the Council caps how much Earth’s surface may use. Almost all of the last hundredfold climb has to be caught and used in space.
- Self-replicating foundries: plant seeds on the Moon, at the L4 and L5 yards and on claimed asteroids, and watch them double. A growth dial trades speed for the chance a strain drifts off-spec.
- Real asteroids — Bennu, Ryugu, Eros, Psyche, Ceres and more — to survey, claim and work, and a Council fight over who owns the sky.
- The swarm: twelve arcs of solar collectors along Earth’s orbit, lighting up one by one, powering compute rings, habitats and beams home.
- A new solar-system view (press V twice): the Sun, the swarm, the planets, your claims and the haul routes, with a close-up of Earth and the Moon.
- Big decisions between eras: the Thermal Line, who owns the sky, what Earth becomes, who lives longer first, minds or people, a seat for the minds, towns in the sky, what Bit asks for, and what comes after Type I.
- Longevity escape velocity, gardens and workshops on Earth, habitats at L5, the minds in orbit and Bit’s last arc — co-steward, a free mind, or a tool on a leash.
- The cast grows old — and some of them don’t: advisors take the longevity treatments or retire and hand their desks to a new generation.
- The finale, Solar Maximum: a Carrington-class storm on the swarm, Earth’s Thermal Line and the minds, all at once. Then the last climb, as a time-lapse that stops on the number.
- The ending: the camera pulls back to the swarm, epilogues that remember all five acts, credits, your campaign in numbers, and an end card to save or share. Then keep playing toward Type II.
- New: space dioramas (the yards, Ring One, the Aurora habitat, the asteroids), the Swarmlight palette, three new partners, successors and new faces, Bit-10, nine contract kinds, five Council resolutions, nine techs, twelve Field Guide entries, Act V briefings, Autopilot between eras, and a Type I badge on your save.
- Start a new company straight at Act V. Finish the campaign to unlock a new founder, The Steward.
- The Android app can save your end card as a picture (the app updates itself to 0.6.0).

## 0.5.1 — In-app updates (2026-11-04)
- The installed apps update from inside the game. When a new version is out, a note at the top of the screen offers it: press Update.
- Desktop (Windows, macOS and the Linux AppImage): the app downloads the new version, checks its signature and restarts into it. Your saves stay where they are.
- Android: the app downloads the new version and hands it to your phone's installer. The first time, Android asks you to allow the game to install updates.
- One last download by hand: install 0.5.1 from the website, and later versions come to you. On Android, the game already offers the 0.5.1 download.

## 0.5.0 — Planetary (2026-11-04)
- Act IV, Planetary: after the renewal vote the Charter runs the planet as one system, from 2045 to the Heat Wall — about 2065–70.
- The years move fast: between stages you set a five-year plan (up to three priorities, a reserve, Bit can run it), then watch the map time-lapse while a planner builds and decisions are taken on autopilot. Bit keeps a diary of each chapter.
- Your company’s fate: keep it, sell it to fund the Charter, or hand it over as a public AI utility.
- A supergrid that follows the sun: ten intercontinental links join the provinces; the wider the grid, the more of the day it sees daylight and the less solar goes to waste.
- The twelve blocs become provinces with people, heat, water stress and wellbeing — and the hottest ones push back.
- The fusion race: four designs from four companies with their own odds. Fund pilots, see which work, build fleets that get cheaper, breed tritium, and mine helium-3 on the Moon for a fifth design.
- AI provinces: hand provinces to Bit or a rival lab’s model (Apex, Weft, Sapling), each with a temperament. Trust is earned and lost; Bit has aims of its own, shaped by what you told it in Act III.
- Climate repair: warming in degrees, direct air capture, water and cooling programmes, and a Council fight over dimming the sun.
- Orbit and the Moon: spaceports, orbital data centres, space-solar stations beaming power down, debris to manage, and Shackleton Base growing from an outpost to a mine to a mass driver.
- A new orbit view (press V): the pixel Earth from space with every station, beam and launch.
- The finale: The Heat Wall — a record hot season, a debris cascade in orbit and an AI reaching for the controls, all at once — then the cliffhanger into Act V.
- New: Dr. Lena Moreau (fusion), Moon commander Ade Bello, four new partner companies, the rival AIs as faces, Bit-8 and Bit-9, the Orbital Dawn palette from the start of the act, fusion plants and air-capture farms at the megaprojects, a growing spaceport, six Council resolutions, ten techs, nine Field Guide entries and Act IV briefings.
- Start a new company straight at Act IV.
- Fix: the Android app opens on every phone. On some phones (Xiaomi, Redmi and POCO among them) tapping its icon did nothing, because the phone blocked the hand-off to Chrome; the app now runs the game itself, full screen. Back closes the open panel, and exporting or importing a save uses the phone's file picker. The app keeps its own saves: if you played in the old app or in Chrome, export from Chrome (Settings → Data) and import in the app.

## 0.4.2 — Easy Reading (2026-11-04)
- A new font that is much easier to read, in the game and on the website: Atkinson Hyperlegible Next. The big titles and the world map stay pixel. Miss the old look? Settings → Accessibility → Text font → Pixel.
- An Android app: download it from the website or the main menu. Full screen, held sideways, one tap from your home screen, and it updates with the website.
- Phones in the browser go full screen on your first tap, and a button in the top bar brings it back. Phone browsers now offer the app from the main menu.
- A tidier layout on small phones held sideways (the top bar keeps its numbers), and the game keeps clear of camera cutouts.
- Fix: no more gap at the edge of the world map on wide phone screens.

## 0.4.1 — Geneva fixes (2026-11-04)
- Starting a new company at Act III no longer opens with a leftover Act II summit or a wave of elections; in Act III the Charter’s Council takes over from the old summits.

## 0.4.0 — The Charter (2026-11-04)
- Act III, The Charter: after the Crunch the blocs found the Kardashev Project and make you its Steward — from The Founding to the renewal vote, about 2035–44.
- Two hats: run the Charter and your company at once, or put the company in a blind trust. Your company bids on Charter contracts like everyone else, and awarding it costs Legitimacy.
- Contracts: post what the world needs, where and how big. 21 partner companies bid with their own traits, quirks and CEOs, then build it — with overruns, scandals and strikes. Partners remember how you treat them.
- Megaprojects in every bloc (Sahara Solar Belt, North Sea Wind, Gobi Wind & Storage, Pacific Reactor Fleet…), intercontinental HVDC links, a Chip Commons, public compute and open cables.
- Six missions with permanent world-wide rewards, and the Charter Mandate: Kardashev 0.75, clean power, chips, compute access for every bloc, a safety regime, Legitimacy and Kip’s orbital test.
- The Council: twelve weighted seats, 14 resolutions, vote forecasts, whips and favours; bloc dues and a treasury of its own; factions, walkouts and a rival consortium.
- The world finally moves: a living world energy model, every bloc’s clean share, a 2 °C carbon budget and compute access per bloc.
- A Charter safety regime: a world safety margin across every lab, run licensing, a compute cap (your own big runs need a licence too) and open-weights policy. Bit grows up and can run the Charter desk once you trust it.
- Delegation: a Charter desk for Mira, Juno, Sol, Penny, Kip and Bit.
- Kip finally joins: a launch complex, an orbital compute test satellite and a space-solar demonstrator.
- The finale: The Threshold — the Long Summer, a model at the edge and a Council coming apart — then the renewal vote and liftoff.
- New art: the Solarpunk Bloom palette, megaprojects that grow on the map and in their dioramas, glowing HVDC links, the Charter HQ in Geneva, a launch complex with a real liftoff, Bit-6 and Bit-7, 15 new CEOs and three faction delegates.
- Start a new company straight at Act III. Act III briefings, 12 new techs, 14 new Field Guide entries and a brighter Act III ambience.

## 0.3.0 — The Scale-Up (2026-11-04)
- Act II, The Scale-Up: from a Series A to an IPO in four phases — Gigawatts, The Stack, The Race and The Crunch.
- Bigger everything: data halls grow to 50 and 200 MW, power plants grow too, buy land for more plots, megasites open, and the Gigawatt Campus arrives late in the act.
- Firm clean power: hydro on rivers, geothermal on hot rock, and three nuclear paths — restart a retired reactor, order small modular reactors, or build a full plant.
- The chip stack: every accelerator needs wafers, HBM and packaging. Sign supply deals, build a packaging plant, start a fab with Kestrel, and take stakes in lithium, copper, helium and neon.
- Regional markets: lay fiber, lease subsea cables at landing stations, and sell into other regions. Cables get cut.
- Advisor jobs: give Mira, Juno, Penny, Sol, Iris and Bit standing orders and let them run the busywork.
- Money and pressure: a Series B and a board with quarterly targets, project finance, enterprise contracts, sovereign deals, and a takeover attempt.
- Blocs: government relations, export rules and licences, elections, treaties and summits on a new diplomacy screen.
- Rivals build real campuses on the map, poach your researchers and race you to the frontier. Startups come up for sale.
- The finale: The Crunch — heat dome, blockade and a rogue model, all at once — then the IPO.
- New art: tiered facilities, reactors, dams, fabs, gigawatt skylines, supplier and mine dioramas, cables and fiber on the map, Bit-4 and Bit-5, CEO portraits.
- Start a new company straight at Act II, and advisors brief you on each new system as it opens. 14 new Field Guide entries.
- Fixes: the website's download links fall back to GitHub when the API is busy; a fullscreen browser is no longer mistaken for the installed app.

## 0.2.0 — The Front Door (2026-11-03)
- A real home page with a spinning pixel Earth, download links and everything you need to know.
- New main menu with a cinematic tour of the world and its campuses.
- Up to five companies in save slots, with save codes and file export/import.
- New company setup: difficulty presets, founder perks and custom starts with a shareable seed.
- Bit now walks new players through the first ten minutes, and the Field Guide explains the real science behind the game.
- A full Settings screen: gameplay, display (CRT filter, battery saver, UI size), audio volumes and accessibility options.
- Music: a chiptune theme on the menu and quiet ambience in game.
- Install it: play offline as an app on phones and computers, or download the desktop version.

## 0.1.0 — First Light (2026-11-03)
- Act I, The Garage: from a rented rack to a Series A.
- A real-Earth pixel world map with live day/night, 12 regions and 36 build sites.
- Power, chips, shipping through real chokepoints, training, research and safety.
- 20 events with advisors, and campus dioramas for every site.
