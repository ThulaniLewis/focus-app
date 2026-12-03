# Claude Code brief 5: the full build (2 Dec 2026)

Paste this into Claude Code in the Focus folder. It pulls every open brief into one build, in stages. Every rule in `docs/FOCUS_BIG_BUILD.md` still applies (section 0, Claude is the brain; section 1, rules that never bend). Nothing personal goes in code.

**What "full rebuild" means here:** rebuild the **screens** fresh to the new mockups. Keep the **engine** (store, sync, Supabase, `claude.ts`, location and geo, away mode, grab lists, live traffic, timers, notifications) and fix it where this brief says. Don't throw away working logic to start from nothing.

**Stage rules:** at the end of every stage: tests pass, commit on a branch, stop and report (format at the bottom). Don't start the next stage until Thulani says go. Never merge to `main` until she has tested on her phone. Batch anything native into **one** EAS build and say up front which stage needs it.

---

## Stage 0: Safe start

1. Report where things stand: current branch, what's on `wip-1b-brief4` that isn't on `main`, the OTA update group live on `preview`, and the build installed on her phone (runtime version). On 29 Nov a new APK failed with "App not installed". Find out whether that was a signing or version code clash, and make sure her phone is on the latest runtime **without uninstalling** (uninstalling wipes the phone only data).
2. Put the new design files in the repo: `docs/design/v3/` (Today v3 light and dark, Spaces D light and dark, Tablet Dash D light and dark, Tonight's dinner, `focus-tokens-v3.json`). Replace `docs/design/focus-tokens.json` with `focus-tokens-v3.json`. (Corrected 2 Dec: the v2 file first sent was the old rose palette; delete it.)
3. Add a **location trace** to the dev report (phone only): every fence event and background fix with time, accuracy, which place it matched (or none), and, when Focus didn't act, **why** (no place of that type, list empty, change not held long enough, accuracy too poor, tracking not running, notifications blocked, away mode). Stage 1 needs this to prove the fix.

---

## Stage 1: Location that actually fires (top priority)

**The problem:** On 2 Dec she went to Sainsbury's in Sydenham and got nothing: no shopping list, no "you're at the shops". This has been asked for since 23 Nov. It has to work.

**Read the trace for that trip first** (if anything was logged) and report the real cause. Then check each of these, because the code as it stands makes a quick shop easy to miss:

- **Too slow to believe an arrival.** Food shop radius is 120 m, a change has to hold for 2 minutes (`HOLD_MS`), and background fixes come every 5 minutes at Balanced accuracy. So Focus may only believe she's arrived 5 to 10 minutes after she walks in, or after she's left. A geofence enter on its own doesn't seem to count until a later fix confirms it.
- **The pin and the car park.** A supermarket's pin can be 100 m or more from where she parks or walks in.
- **Only one shopping space counts.** `shoppingSpaceId` takes the first space of kind `shopping`. Anything to buy that a dump put elsewhere is never offered.
- **Tracking not running.** Samsung battery rules, "Allow all the time" lost, the foreground notification gone, or the OTA not on her installed build.
- **Notification channel** muted or set to silent.

**Fix it so:**
1. **Leaving home speeds things up.** When she leaves home, switch to fixes every 60 seconds at High accuracy until she's settled somewhere (still for 10 minutes) or back home, then drop back to low power. Report the battery cost.
2. **Arriving at a food shop counts fast.** A geofence enter, or one good fix (accuracy under 50 m) inside the place, is enough for a food shop. No 2 minute wait. Keep the wait for home, where flicker matters.
3. **Bigger circles where it makes sense.** Food shop default 200 m. On the place screen, show the circle on the map and let her drag its size.
4. **One shopping list from everywhere.** "Things to buy" from any space count, not just the Shopping space. The arrival card groups them.
5. **Once per visit.** One card per arrival, never repeated while she's still there.
6. **Health check.** If tracking stops, the Today alert strip says "Location stopped. Fix" and the fix walks her through the Samsung settings (Allow all the time, battery Unrestricted, never sleeping apps).
7. **A test button** (dev report only): "Pretend I've arrived at…" a chosen place, which runs the real notification path end to end, so she can test without driving.

**Test:** the real trip to Sainsbury's Sydenham, plus the test button for every place type. The card must come within 1 minute of walking in. Report the trace for the real trip.

Brief 1b decisions still stand: no shopping list on leaving home, live traffic leave-by times, place reminders, Google key only in Supabase secrets.

---

## Stage 2: The new look, every screen

Build to the mockups in `docs/design/v3/`, light and dark, phone and tablet. Read each `.dc.html` for layout, order and wording. Tokens from `focus-tokens-v3.json` only (palette D: warm neutral base, a pastel per space, dusty rose used rarely). Lexend for headings and clocks, Atkinson Hyperlegible Next for everything else, weights 400 and 500 only.

**Look rules (her feedback, 26 Nov):**
- **Outlined cards, no fill.** Cards and tiles are a 1px `line` border on the background, like the Claude app. No filled colour blocks anywhere.
- **Today is a dashboard of fixed size tiles** (the Today v3 artboard). Long text is cut off and opens on tap. No "expand" label.
- **Important tile at the top**: hard deadlines and fixed times only (bins by 22:00, a job application due, an appointment). Flexible jobs never go here.
- **Now tile**: the one thing to do now, with its Start button fully visible (it was cut off in an earlier mockup).
- Next, Focus's bubble, Tomorrow, This week and Shopping tiles as in the artboard. Something's come up is a small outlined pill.
- **Rose is rare**: mic button, the one main button on a screen, the active tab, Focus's avatar.
- **Focus's questions look like Focus talking**: small rose avatar plus a speech bubble, one or two sentences, at most two buttons.
- Sentence case labels, no ALL CAPS. One line per item. Alerts are a slim one line strip ending in "Fix". How-to tips show once.
- **Every space has its pastel** (stored on the space, changeable): Sav sky, Home rose, Shopping sage, Job search butter, Allotment mint, Kitten peach, Home admin sand, People lilac. New spaces take the next unused one. These names come from her data, not code.
- **Spaces as tiles**: two columns on the phone, four on the tablet Dash. Phone only spaces show as sunken rows with a lock.
- **Tablet**: same rules, big clock, weather with high and low, "Day ends".
- Add a test that fails if a hex colour appears outside `src/theme`.

**Native extras for the one EAS build:** the rose sunset icon, adaptive icon, splash and notification colour (see `docs/next-eas-build.md`), and "Exit to Samsung home" on the tablet.

Stop after the phone Today and Spaces screens and send screenshots, so she can say yes before the rest is restyled.

---

## Stage 3: Recipes she can find when it's time to cook

**The problem:** She asked Focus for a recipe (chicken goujons) and got one. When it was time to cook, she didn't know where to find it. There is no recipe feature in the code at all, so the recipe was lost in whatever the dump turned it into.

**What to build:**
1. **Recipes live in a Meals space** (a space kind from the library, switchable on and off). Each recipe: title, who it's for, how long, ingredients with amounts, steps (each with an optional timer), notes (for example "cut Sav's small"), where it came from (Focus suggested, hers, a link), last cooked.
2. **New Claude actions** (section 0 of the big build): `save_recipe`, `plan_meal` (a day and meal), `add_ingredients_to_shopping`. Asking for a recipe in a dump, talk or wind down gives a recipe card in Focus's bubble: **Save**, **Cook it on…** (Tonight, Tomorrow, pick a day), **Add what I need to Shopping**.
3. **Four ways to find it, all the same recipe:**
   - **Today**: on the day it's planned, the Cook dinner tile shows the recipe name; tap opens it.
   - **Meals space tile**: "Tonight: chicken goujons", then saved recipes with search.
   - **Tablet Kitchen**: tonight's recipe sits beside the timers.
   - **By voice**: "what's for dinner?" or "open the goujons recipe" opens it.
4. **Cook mode** (phone and tablet): ingredients as a checklist first, then one step per screen in big text, tap for next, one tap starts that step's timer (existing timers), screen stays awake. Built to the Tonight's dinner mockup, restyled to the Stage 2 rules.
5. **Ingredients check**: "Have you got these?" tick have or need. Needed items go to Shopping with the recipe name as the detail, so they show at the shop in Stage 1.
6. **Prep ahead**: if a recipe needs it (defrost, marinate), Focus offers one prep task at the right time ("Take the chicken out by 10:00"). Only on her yes.
7. **Health goals** stay phone only. They can shape suggestions; recipes and shopping show on the tablet.
8. **Find the lost one**: search her existing notes, tasks and dump history for recipe-like content (the goujons one) and offer to move each into Meals.

**Test:** "Can you give me a recipe for chicken goujons for me and Sav?" makes one recipe card. Save it and plan it for tomorrow. Tomorrow, the Cook dinner tile shows it, the tablet Kitchen shows it, and "what's for dinner?" opens it. Missing ingredients reach the shop card. Report what Focus did against what Claude would have done.

---

## Stage 4: Finish brief 4 and add the parking lot

1. Test and fix anything left from brief 4 Parts 2 and 5 (grab lists, away mode) with the 27 Nov dump word for word.
2. **Out today and the parking lot** (27 Nov): when she's been away from home for a while in the day, or the diary says she's out, Focus asks once, "Are you out today?" On yes, home jobs (kitchen reset and so on) go into a **parking lot**, not missed or skipped, and come back when she gets home: "You're back. 3 home jobs parked from earlier. Pick them up?" Same pause rules as away mode.
3. Notification wording: one plain line, never two labels stacked.

---

## Stage 5: Outlook diary (brief 1c)

Build `docs/focus-cc-brief-1c-outlook-diary.md` as written. Her real diary is Outlook/Hotmail, including invites from other people. Keys and tokens in Supabase only.

## Stage 6: Appointment prep, real alarms, learning from lateness (brief 1d)

Build `docs/brief-1d.md` as written. Alarms must also set a real phone Clock alarm, because Focus's own alarms don't go off.

---

## Not in this build
- Brief 2 (the shareable Spaces version) stays separate, but nothing in this build may hard code her life, so it can reuse all of it.
- No wake word, no bank connection, nothing sent or paid by Focus.

## Stage report (every stage, then stop)
1. What changed, in plain English.
2. Screens touched and the mockup each matches, with screenshots light and dark.
3. "Doesn't match yet" list.
4. Tests passing, and new ones.
5. OTA or EAS build needed.
6. Anything Thulani has to do (settings, permissions, sign-ins).
7. Commit hash and branch.
8. For any AI step: one real dump or message, what Focus did, and what Claude would have done.
9. For Stage 1: the location trace of one real trip.
