# Reminder Buddy: build specification

Status: research complete, no application code written. Date: 2026-12-25.

**How to read the tags**

- **[V]** Verified: read in a primary source (linked), in the installed package's own source or typings, or by opening the actual file.
- **[R]** Reported: from a secondary source or a search summary. Plausible, not checked at the origin.
- **[I]** Inference or design decision by the researcher. Change it if you find better.
- **[U]** Unknown or untested. Must be tested before anyone claims it works.

Nothing in this document was tested in a running overlay. No Mac was available.

---

## 1. What the user asked for

1. A desktop app for **Windows and macOS** with a 3D character that walks in from the side of the screen and reminds the user to: sit back and rest the eyes (every 20 minutes), drink water, wash face, eat, stretch, and so on.
2. Speech bubble with Yes, No and Snooze. **Yes**: a satisfying reward. **No**: the character gets visibly angry, stronger on each repeat, playful and never insulting. It can always be dismissed.
3. **Main feature:** the user can add or swap in **any valid 3D character**, and it must show proper expressions.
4. It must look **premium, not cheap**. This is judged from screenshots, and it is a main requirement.
5. Clicks pass through everywhere except the character and bubble. The app never steals keyboard focus.
6. Everything is editable in a settings window that is as polished as the overlay.
7. Tray or menu bar icon, idle detection, no pop-up over fullscreen apps, autostart available but **OFF by default**, local storage only, no telemetry, **no network calls at run time**.

House rules: no emoji in the UI (use SVG icons) and none in Python code. Do not change system settings during development or testing (this includes not enabling autostart on the user's machine). Do not commit or push unless asked.

---

## 2. State of the project folder

The project folder contains (state at the time of research):

| Item | Notes |
|---|---|
| `package.json`, `package-lock.json` | Metadata only. `"type": "module"`, `main` is `src/main/main.js` (does not exist yet). No `scripts` and no `build` section yet. |
| `node_modules/` | Installed, including the Electron 45.8.2 Windows binary (version confirmed from `dist/version`). |
| `docs/SPEC.md` | This file. |

Downloaded test models were kept outside the project. Every file can be fetched again from the URLs in section 7.

**npm audit [V]:** 8 advisories (7 moderate, 1 high) in `tar`, `minimatch` and `semver`. The ones listed come in through `electron-builder`, a build-time dependency that does not ship in the app. `npm audit` offers a fix only with `--force`.

**Electron install note [V]:** this Electron version did not download its binary during `npm install`. It needed `node node_modules/electron/install.js` (also exposed as the `install-electron` command). Mention this in the README and run it in CI.

---

## 3. Stack

| Package | Version | License | Role |
|---|---|---|---|
| electron | 45.8.2 | MIT | Shell. Needs Node >= 22.12 to install [V]. |
| three | 0.188.0 | MIT | Rendering |
| @pixiv/three-vrm | 3.7.0 | MIT | VRM 0.x and 1.0. Peer dependency `three >= 0.137` [V]. |
| koffi | 3.5.1 | MIT | Calls the OS for fullscreen detection. Prebuilt binaries exist for win32 x64, ia32, arm64 and darwin x64, arm64 [V]. |
| esbuild | 0.28.2 | MIT | Bundles renderer code |
| electron-builder | 26.18.0 | MIT | Packaging |
| @fontsource-variable/figtree, /bricolage-grotesque | 5.3.1, 5.3.2 | OFL-1.1 [V] | Bundled fonts, so nothing loads from the network. Ship the license text |

**Why Electron and three.js [I]:** the hard part here is loading arbitrary GLB, VRM and FBX files with morph targets. three.js plus three-vrm covers that. Electron gives the same Chromium renderer on both systems, plus overlay, tray, idle and login-item APIs. Tauri would be a smaller download, but it uses a different web engine on each system and would need native plugins for the overlay behaviour. Unity or Godot would make run-time import of user models and the settings UI more work.

**OS support:** macOS 13 Ventura or later, Intel and Apple Silicon [V: README of the installed Electron]. Windows 10 and 11 x64 [I]; Windows on ARM is possible as a separate target [U].

**three.js r188 notes [V, installed source]**

- `PCFSoftShadowMap` was removed. It warns and falls back to `PCFShadowMap`.
- `ACESFilmicToneMapping`, `AgXToneMapping` and `NeutralToneMapping` are available.
- Draco, Basis (KTX2) and Meshopt decoders ship in `examples/jsm/libs`. Bundle them locally.
- `FBXLoader` accepts binary FBX >= 6400 and ASCII FBX >= 7.0. Anything else throws.
- Bone names are sanitised: whitespace becomes `_`, and the characters `[ ] . : /` are deleted. `upperarm.l` becomes `upperarml`. The original name is kept in `node.userData.name` (GLTFLoader). **Match bone names on the original name first.**

---

## 4. Overlay behaviour on each system

### 4.1 Recommended window

```js
new BrowserWindow({
  width, height, x, y,            // a stage at the bottom corner, about 1000x720 DIP
  frame: false, transparent: true, resizable: false, hasShadow: false,
  focusable: false, skipTaskbar: true, show: false,
  fullscreenable: false, minimizable: false, maximizable: false,
  type: process.platform === 'darwin' ? 'panel' : undefined,
  acceptFirstMouse: true,         // macOS: the first click must reach the buttons
  webPreferences: { preload, contextIsolation: true, sandbox: true,
                    nodeIntegration: false, spellcheck: false, backgroundThrottling: false }
});
win.setAlwaysOnTop(true, 'screen-saver');
win.setIgnoreMouseEvents(true, { forward: true });
win.showInactive();               // never show() or focus()
```

A corner stage is better than a full-screen window [I]: less perspective distortion as the character walks, less GPU work, smaller risk of eating clicks. Hide the window and stop the render loop when no visit is active.

### 4.2 Facts

| Topic | Windows | macOS |
|---|---|---|
| Transparent window | Must be frameless [V, [options](https://www.electronjs.org/docs/latest/api/structures/base-window-options)] | Native window shadow is not drawn [V, [styles](https://www.electronjs.org/docs/latest/tutorial/custom-window-styles)] |
| Any system | Not resizable. Not transparent while DevTools is open. CSS blur cannot blur the desktop behind the window [V, same page] | Same |
| Click-through | `setIgnoreMouseEvents(true, {forward:true})` is supported [V, typings] | Same [V, typings] |
| `forward` failure | Stops while an elevated window (Task Manager, installers) has focus, because of UIPI [V, typings] | Older reports of problems [R]. Must be tested [U] |
| No focus stealing | `focusable:false` also implies `skipTaskbar:true` [V] | `setFocusable` "does not remove the focus from the window" [V, typings]. `type:'panel'` adds the non-activating panel style and floats above fullscreen apps [V, options page] |
| Workspaces | API does nothing [V] | `setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true, skipTransformProcessType:true})`. Without the skip flag, window and Dock icon flash on each call. The flag is for apps that are already UIElement type [V, typings] |
| Dock icon | n/a | `app.setActivationPolicy('accessory')` [V] plus `LSUIElement: true` in Info.plist through `mac.extendInfo` [I] |
| Occlusion bug | n/a | A transparent click-through overlay used to make windows beneath it count as hidden and throttled. Fixed in 42.8.0, 43.2.0 and 44.0.0-alpha.5 ([PR 52365](https://releases.electronjs.org/pr/52365)) [V], so 45.8.2 should contain it [I] |
| Menu bar overlap | n/a | A window cannot be positioned over the menu bar, even at `screen-saver` level [R, electron issue 42104]. Harmless for a bottom-corner stage |

### 4.3 Click-through design [I]

Do not rely only on `forward`. While a visit is active, the main process polls `screen.getCursorScreenPoint()` (returns DIP coordinates [V]) at about 30 Hz and sends the position to the renderer. The renderer hit-tests bubble rectangles and a character shape, then asks main to switch `setIgnoreMouseEvents`. This avoids the UIPI failure and also lets the character's eyes follow the cursor. Add a small hysteresis margin so buttons do not flicker, and stop polling when hidden.

### 4.4 Fullscreen detection

**Windows [V: [Microsoft docs](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/ne-shellapi-query_user_notification_state)]:** `SHQueryUserNotificationState` in shell32, called through koffi.

| Value | Meaning | Action |
|---|---|---|
| 1 | Screen saver, locked, or inactive session | Treat as away |
| 2 | Fullscreen app or Presentation Settings | Hold |
| 3 | Exclusive-mode Direct3D fullscreen | Hold |
| 4 | Presentation mode | Hold |
| 5 | Accepts notifications | OK to show |
| 6 | Quiet time (first hour of a new account) | OK to show [I] |
| 7 | A Windows Store app is running | OK to show, but add the bounds check [I] |

Add a second check [I]: the foreground window rectangle equals its monitor's full bounds and is not the desktop or shell. Borderless-fullscreen games need a real test [U]. If the call fails, treat it as not fullscreen and log it.

**macOS:** no documented API was found for another app's fullscreen state. Best available approach [R]: `CGWindowListCopyWindowInfo` through koffi, comparing window bounds at layer 0 with each display's bounds. Bounds, PID and layer are reported to work without Screen Recording permission, while window names need it. Apple does not document this and it can change. **Never request Screen Recording permission.** If detection is uncertain, show the reminder and rely on the in-app Do Not Disturb. [U] on a real Mac.

**System Focus modes:** reading macOS Focus needs user authorization and reportedly an extra entitlement [R]. Skip it and offer the app's own Do Not Disturb.

### 4.5 Displays, idle, autostart, tray

- **Displays [I]:** setting for "display with the cursor" or "primary". Place the stage inside `display.workArea`, so feet stand on top of the taskbar or Dock. Recompute on `display-added`, `display-removed` and `display-metrics-changed`. Test mixed DPI.
- **Idle [V]:** `powerMonitor.getSystemIdleTime()` returns seconds. Events present in 45.8.2: `suspend`, `resume`, `lock-screen`, `unlock-screen`, `user-did-become-active`, `user-did-resign-active`.
- **Autostart:** `app.setLoginItemSettings({openAtLogin})`, from a user toggle only. On macOS it works reliably only in a signed app [V, [Electron signing docs](https://www.electronjs.org/docs/latest/tutorial/code-signing)]. For the Windows portable exe, pass `path: process.env.PORTABLE_EXECUTABLE_FILE`, because the running exe is a temporary extraction. That variable is set by electron-builder's portable launcher [V, `portable.nsi`].
- **Tray:** Windows needs an `.ico`. macOS needs a monochrome template image (`setTemplateImage(true)`) with an @2x version. Menu: test now, pause (30 min, 1 h, until tomorrow), Do Not Disturb, settings, quit. Keep a reference to the Tray object so it is not garbage collected.
- **Single instance:** use `app.requestSingleInstanceLock()`. A second launch opens settings.

---

## 5. Packaging and signing

### 5.1 What this Windows PC can and cannot do

| Task | On this PC |
|---|---|
| Windows portable `.exe` and NSIS installer | Yes |
| Any macOS build with electron-builder | **No.** It throws "Build for macOS is supported only on macOS" [V, `app-builder-lib/out/packager.js` line 376] |
| macOS signing | **No**, macOS only [V, [docs](https://www.electron.build/docs/features/multi-platform-build)] |
| Testing any macOS behaviour | **No** |

**Say this plainly to the user:** the code can be written for both systems here, but a Mac app cannot be produced or tested from this PC. Options:

1. **GitHub Actions macOS runner (recommended [I]).** `macos-latest` currently means macOS 26 on Apple Silicon; Intel labels are `macos-15-intel` and `macos-26-intel` [R]. This needs a GitHub repository, so uploading the project is the **user's decision**. CI proves that it builds and starts, not that the overlay feels right.
2. **Any Mac:** `npm ci && node node_modules/electron/install.js && npm run dist:mac`.

Install dependencies on the target system. npm fetches only the host's koffi binary, so a `node_modules` folder copied from Windows will not work on a Mac [I]. Build separate x64 and arm64 DMGs; a universal build needs both koffi binaries [I].

### 5.2 Config keys for the installed version

The online docs describe electron-builder **27**, where signing keys moved under `mac.sign`. The installed **26.18.0** uses `mac.identity`, `mac.hardenedRuntime` and `mac.entitlements` directly, and `mac.sign` is a custom signing function [V, `scheme.json`]. Do not copy v27 snippets.

```yaml
appId: app.reminderbuddy.desktop
asar: true
asarUnpack: ["**/node_modules/koffi/**", "**/node_modules/@koromix/**"]
files: ["dist/**", "src/main/**", "src/preload/**", "assets/**", "package.json"]
win:  { target: [portable, nsis], icon: build/icon.ico }
mac:  { target: [dmg, zip], category: public.app-category.healthcare-fitness,
        hardenedRuntime: true, extendInfo: { LSUIElement: true } }
```

Everything that belongs only to the renderer should be bundled into `dist` and stay in `devDependencies`. Only koffi is a run-time dependency.

### 5.3 Signing

**Windows.** Unsigned apps trigger warnings. Options [V, [Electron docs](https://www.electronjs.org/docs/latest/tutorial/code-signing)]: Azure Artifact Signing (described there as the cheapest, and it removes SmartScreen warnings) or a purchased certificate. Azure Public Trust is open to **individuals only in the United States and Canada**, and to organizations in a longer country list [V, [Microsoft quickstart](https://learn.microsoft.com/azure/artifact-signing/quickstart)]. For personal use, ship unsigned and explain the warning.

**macOS.** Distribution needs Apple Developer Program membership (annual fee), a "Developer ID Application" certificate, hardened runtime and notarization [V, Electron docs and [electron-builder notarization](https://www.electron.build/docs/features/code-signing/notarization)]. Credentials come from `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`, or the Apple ID variables.

Without it, a user must try to open the app, then go to System Settings > Privacy & Security > Open Anyway. That button stays for about an hour [V, [Apple](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac)]. The old Control-click bypass is gone since Sequoia [R]. Apple Silicon needs at least an ad-hoc signature [R]: set `mac.identity: "-"`. With hardened runtime this also needs the `disable-library-validation` entitlement [V for v27 docs, confirm on v26].

---

## 6. Default character

### 6.1 Recommendation

**Build an original character in code, and also bundle CC0 characters as alternatives [I].**

The free animated GLBs that were found are flat-shaded game assets or have weak faces. An original character with physically based materials and a shader-drawn face gives the most premium result, full control of expressions, and no license risk.

**Concept: "Pip"** (a pip is a seed). A small, rounded companion:

- **Body:** cream ceramic shell with clearcoat, large squircle head at roughly 1:1 head to body, pear-shaped body, short arms with mitten hands, soft rubber boots.
- **Face:** dark domed glass panel with glowing eyes and mouth drawn by a signed-distance shader. Crisp at any size, and every expression can be blended.
- **Scarf:** a fabric scarf (sheen material) hides the neck joint and adds a second texture. Its tails swing with secondary motion.
- **Sprout on the head:** perks up when happy, droops when sad, shakes when angry, and **grows with the daily streak** (two leaves, bud, flower). This ties the reward to the character.
- **Props by reminder:** glass of water, towel, bowl, sleep mask, small dumbbell.

Avoid an all-white robot with a black visor and blue eyes, because that reads as existing game and film robots. Keep the palette warm.

**No foot sliding by design:** plan footsteps in world space, plant each foot until its swing phase, solve the legs with IK, and move the body over the planted feet with eased start and stop.

### 6.2 Bundling candidates, licenses checked

| Character | License | Contents | Notes |
|---|---|---|---|
| **RobotExpressive.glb** (464 KB) | CC0 1.0 [V, [README](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive)] | 14 clips including Walking, Idle, Wave, Dance, ThumbsUp, No, Jump. Morphs Angry, Surprised, Sad [V, file] | Friendly low-poly robot. Safe to bundle |
| **KayKit Mage.glb** (3.6 MB) | CC0 [V, [LICENSE.txt](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0)] | 76 clips including Walking_A, Idle, Cheer. **No morphs** [V, file] | Charming, clean style. Safe to bundle |
| **Sendagaya_Shino.vrm** (15 MB) | CC0 in the file's own metadata (`licenseName: CC0`) [V, file] | VRM 0.x, about 31,000 triangles, presets Joy, Angry, Sorrow, Fun, Blink; Surprised as a custom group; no clips [V, file] | High-quality anime look with full facial expressions. Safe to bundle, mind the size |
| **100Avatars R1 to R3** | CC0 per the registry's `projects.json` [V, [registry](https://github.com/ToxSam/open-source-avatars)] | 300 stylised VRMs | Check each file's embedded metadata, and skip any that resemble known characters |

**Do not bundle:** `AvatarSample_A/B` (license field says "Other"), `Seed-san` (a company's own character, credit required), three.js `facecap.glb` (no license found), "Business Bull" (terms not visible, Gumroad checkout).

Add `CREDITS.md` with source URL, author, license and SHA-256 for every shipped asset.

---

## 7. Test models

Base URLs: `RB = https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets`, `KH = https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models`

| # | Purpose | File and URL | License [V] | SHA-256 (first 16) |
|---|---|---|---|---|
| 1 | Default | Pip | own work | |
| 2 | VRM 0.x with expressions, no clips | `https://raw.githubusercontent.com/madjin/vrm-samples/master/vroid/beta/Sendagaya_Shino.vrm` | CC0 | `1e177c1a7b14f783` |
| 3 | VRM 1.0 with expressions | `https://raw.githubusercontent.com/pixiv/three-vrm/dev/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm` | VRM Public License 1.0; metadata allows redistribution, credit unnecessary | `12c2b97e95e70078` |
| 4 | ARKit blendshapes, FBX, external TGA textures | `RB/Avatars/Adults/Female_Adult_01/Export/Female_Adult_01_facial.fbx` plus `../Textures/f001_*.tga` | MIT | `2e6ba71fb83a6899` |
| 5 | Clips but no morphs | `https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/main/addons/kaykit_character_pack_adventures/Characters/gltf/Mage.glb` | CC0 | `cf898585da33fab5` |
| 6 | Clips and a few morphs | `https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/RobotExpressive/RobotExpressive.glb` | CC0 | `047f5e5fb3bb6d37` |
| 7 | Static, unrigged, tiny | `KH/Avocado/glTF-Binary/Avocado.glb` | CC0 | `ccc9c3ce56423720` |
| 8 | Rigged animal, not humanoid | `KH/Fox/glTF-Binary/Fox.glb` | CC0 model, CC BY 4.0 rig and animation (credit if used) | `d97044e701822bac` |
| 9 | Broken files | Generate: truncated GLB, text renamed to `.glb`, wrong length header, `.gltf` with missing `.bin`, `.gltf` with an `https://` URI, `../` path, oversized file, empty scene | own work | |

**File facts worth knowing [V]**

- Rocketbox facial FBX: 175 morphs, exactly 52 of them ARKit, named like `blendShape1.AK_25_JawOpen`. The others are 15 visemes (`AA_VI_`), 48 `AU_`, 42 `SR_`, 17 `HB_` and one unprefixed. It has 81 `Bip01_*` bones, is about 174 units tall (centimetres), stands in an **A-pose**, and has only a 0.03 s dummy clip. That dummy clip must not be taken for an animation.
- Its textures are 12 to 16 MB TGA files in a **sibling** folder, `../Textures`.
- Avocado is 0.063 units tall, so auto-scale must handle about four orders of magnitude.
- VRoid files store Surprised as a custom group with preset `unknown`, so search custom expressions by name too.

---

## 8. Any-character system

### 8.1 Import and safety

Imported files are untrusted data. Only ever read them as data.

1. **Main process** receives a path from the file dialog or a drop. Accept `.glb`, `.gltf`, `.vrm` and `.fbx`.
2. **Header checks before any parser:** size limits (suggest a 150 MB warning and 400 MB maximum [I]), GLB magic, version 2, declared length equal to file length, chunk bounds, JSON parses, `asset.version` is 2.x. Check the FBX magic and version. Compute texture dimensions and triangle count from the JSON and refuse absurd values.
3. **URIs:** allow embedded buffer views, `data:` URIs, and plain relative names that resolve **inside** the source folder. Reject `http(s):`, `file:`, absolute paths and `..`. Exception for FBX: look for textures by **base name only** in the same folder, `textures/` and `../Textures/`.
4. **Required extensions:** compare `extensionsRequired` with a supported list and name the unsupported one in the error.
5. **Copy** the model and its resources to `userData/characters/<uuid>/` with a `character.json`. Copy to a temporary folder first, then rename, so a crash leaves no half import.
6. **Trial load** in a hidden sandboxed renderer with a timeout (suggest 20 s [I]). Only a successful trial adds the character. A renderer crash (`render-process-gone`) is reported as a failed import.
7. **Serve** files through a custom protocol, for example `buddy://character/<uuid>/<file>`, that maps to that folder only. Use three's `LoadingManager.setURLModifier` to route or block every URL. Register `TGALoader` as a handler for `.tga`.
8. **Network lock:** cancel every non-local request with `session.webRequest.onBeforeRequest`, and set a strict Content-Security-Policy.
9. **Never without a character:** if the active one fails to load at any time, fall back to Pip, tell the user in settings, and keep the reminder working. Pip cannot be deleted.

**Error copy, examples:** "This file is not a 3D model we can read. It looks like a text file renamed to .glb." / "The model needs a file that is missing: body.bin. Select the whole folder, or export it as a single .glb." / "This model links to files on the internet. For your safety, only self-contained models can be added."

### 8.2 Library

Cards with a rendered thumbnail, name, format and badges. Actions: add (picker or drag and drop), preview, set active, replace file (keep the mapping where names still match), rename, delete with confirmation, restore default.

### 8.3 Fit: scale, ground, facing

- **Scale:** compute the skinned bounding box in the idle pose, not in the raw T-pose. Normalise to a standard height and limit by width for wide models.
- **Ground:** lowest point of the idle pose sits at y = 0.
- **Facing:** if left and right shoulder or hip bones are known, `forward = left x up`, where `left` points from the right side to the left. A character facing +Z has its left at +X. Otherwise assume +Z, the glTF convention. For VRM 0.x call `VRMUtils.rotateVRM0`, which turns the scene 180 degrees [V, typings].
- **Manual override** for all three, saved per character, with a reset to automatic.

### 8.4 Skeleton detection

Map to VRM humanoid names. Order: VRM humanoid data, then known patterns, then hierarchy and position guesses.

| Rig | Example names |
|---|---|
| VRoid [V] | `J_Bip_L_UpperArm`, `J_Bip_C_Hips` |
| 3ds Max Biped, Rocketbox [V] | `Bip01_L_UpperArm`, `Bip01_L_Forearm`, `Bip01_L_Thigh`, `Bip01_Pelvis` |
| KayKit [V] | `upperarm.l`, `lowerarm.l`, `upperleg.l`, `hips` |
| RobotExpressive [V] | `UpperArm.L`, `LowerArm.L`, `UpperLeg.L`, plus an extra `Arm.L`. Several names are duplicated |
| Mixamo [I] | `mixamorig:LeftArm` is the **upper** arm, `LeftForeArm`, `LeftUpLeg` |
| Unreal [I] | `upperarm_l`, `lowerarm_l`, `thigh_l`, `calf_l` |

Require hips, head, both upper arms and forearms, and both upper and lower legs before calling a rig humanoid. IK helper bones such as `handIK.l` and `kneeIK.l` must be ignored.

### 8.5 Expressions

Emotions: `idle, greet, happy, angry1, angry2, angry3, sad, surprised`.

**Detection order:** VRM expression presets, ARKit names, morphs with other names, clip names, then simulated.

Normalise names before matching: drop everything before the last `.`, drop prefixes such as `AK_25_` and `Fcl_ALL_`, split camelCase, lowercase, and unify `_L`, `.L` and `Left`.

**VRM [V, [spec](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md)]:** 1.0 presets are happy, angry, sad, relaxed, surprised, blink variants, look directions, five mouth shapes and neutral. VRM 0.x `joy`, `sorrow` and `fun` became `happy`, `sad` and `relaxed`. Respect `overrideBlink`, `overrideLookAt` and `overrideMouth`: do not force a blink while an expression blocks it.

**ARKit recipes [I, starting values to tune by eye]**

| Emotion | Weights |
|---|---|
| happy | mouthSmile L/R 0.85, cheekSquint L/R 0.5, eyeSquint L/R 0.3, browInnerUp 0.2, jawOpen 0.15 |
| angry1 | browDown L/R 0.7, mouthPress L/R 0.4, mouthFrown L/R 0.3 |
| angry2 | browDown 1, noseSneer 0.5, eyeSquint 0.4, mouthFrown 0.5, jawForward 0.2 |
| angry3 | browDown 1, noseSneer 0.9, eyeWide 0.3, jawOpen 0.35, mouthStretch 0.5, mouthUpperUp 0.4 |
| sad | browInnerUp 1, mouthFrown 0.8, mouthShrugLower 0.4, eyeLookDown 0.3 |
| surprised | browInnerUp 0.9, browOuterUp 0.9, eyeWide 0.9, jawOpen 0.5 |

**Keywords for other morphs and clips**

| Emotion | Prefer | Avoid |
|---|---|---|
| happy | happy, joy, smile, fun, cheer, victory, dance, yes, thumbsup | |
| angry | angry, anger, mad, rage, furious, no, stomp | attack, melee, shoot, hit, death |
| sad | sad, sorrow, cry, defeat, disappointed | death |
| surprised | surprise, shock, wow | |
| greet | wave, hello, hi, greet, bow | |
| idle | idle, breathing, stand | sit, lie, 2H, aim |
| walk | walk, walking | backward, strafe, injured, jump |

Match whole tokens, not substrings: `no` must not match `Neutral`, and `hi` must not match `Hit`. Ignore clips shorter than about 0.2 s. Also support common Japanese MMD morph names such as 笑い (laugh), 怒り (anger) and 困る (troubled) [I]. For VRoid prefer `Fcl_ALL_*` over the partial `BRW`, `EYE` and `MTH` sets.

### 8.6 Movement when clips are missing

| Model | Behaviour |
|---|---|
| Humanoid without clips | Retargeted motion-capture clips plus procedural layers (head shake, stomp, hop, look at cursor) |
| Rigged, not humanoid | Its own clips where present; whole-body language for the rest |
| Static mesh | Hop walk with squash and stretch. Forward motion only while airborne, so it cannot slide |

**Retargeting source:** Microsoft Rocketbox, **MIT** [V, [license](https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE.md)], 471 animation FBX files in the repository tree [V]. Keep the copyright notice in `CREDITS.md`. **Do not redistribute Mixamo clips.**

Suggested set. Walks are in `RB/Animations/all_animations_max_motextr_xy/`, the rest in `RB/Animations/all_animations_max_motextr_static/`. Every filename ends in `.max.fbx`.

| Use | Files |
|---|---|
| walk | `f_walk_neutral`, `m_walk_neutral`, `f_walk_self-assured` |
| idle | `f_idle_neutral_01`, `m_idle_neutral_01` |
| greet | `f_wave_01`, `m_wave_01` |
| happy | `f_cheer_01`, `f_cheer_03`, `m_cheer_03` |
| angry | `m_idle_angry_01`, `m_idle_angry_02`, `f_gestic_talk_angry_01` |
| sad, shrug, stretch | `f_gestic_listen_sad_01`, `f_gestic_shrug_01`, `f_idle_stretch_arms_01` |

Convert them offline with a script to one compact file of normalised rotations. Do not ship the FBX files.

**Retargeting method [I]**

1. Define a canonical T-pose. For source and target, compute the correction that takes each limb from its rest direction to the canonical direction. This is needed because Rocketbox is in A-pose and VRM is in T-pose. **Take the source rest pose from the avatar FBX, not from the animation FBX**, whose bones already stand in the first animation frame [V: upper-arm positions differ between the two].
2. Store each bone as a world rotation relative to the canonical pose.
3. Apply to the target through its own correction, then convert to local rotations from the root down.
4. Scale hip translation by the ratio of hip heights. Drop horizontal root motion and keep the vertical bounce.
5. For VRM, write to `humanoid.getNormalizedBoneNode(name)`, call `vrm.update(delta)` each frame, and free with `VRMUtils.deepDispose` [V: names exist in 3.7.0].

**No foot sliding for any rig [I]:** sample the walk clip at about 40 points, find when each foot is near its lowest height, and take the median backward speed of the planted foot. That is the natural walking speed; set playback rate and travel speed from it.

### 8.7 Designed effects

Used by every character, and carrying the emotion when a model has no face: anger mark, steam puffs, red rim light, stomp shockwave and dust ring, storm cloud at level 3, hearts, sparkles, confetti, a tear for sad, an exclamation mark for surprised. Attach them to the head bone, or to the top of the bounding box. Unlit materials ignore rim light, so add a soft red glow behind the character for those.

### 8.8 Mapping screen

Live 3D preview on the left, controls on the right. Per emotion: clip dropdown, morph targets with weight sliders, effects switch, **Test** button. A Fit tab has scale, ground and facing. Save per character, with "Detect again" and "Reset".

**Be honest in the UI:** each emotion shows one label: *Native face*, *Native animation*, *Borrowed animation*, or *Simulated with body language and effects*. Add a summary line such as "This model has no face shapes. Emotions use movement and effects."

---

## 9. Premium visual recipe [I]

**Rendering**

- `MeshPhysicalMaterial`: clearcoat for ceramic and glass, sheen for fabric, higher roughness for rubber.
- Build the environment map in code: a small studio scene with large softboxes run through `PMREMGenerator.fromScene`. No HDRI file and no license question.
- ACES filmic or AgX tone mapping, sRGB output. Compare both in screenshots; AgX desaturates bright colours.
- Warm key light with soft shadows, cool fill, strong rim light so the silhouette separates from any wallpaper. The rim colour carries mood.
- **Contact shadow:** depth render from below, two blur passes, drawn on the ground plane as black with alpha. Hard or missing shadows are what make overlays look cheap.
- Narrow field of view, about 15 to 20 degrees, slightly above eye level.
- Supersample to at least 2x with antialiasing. Drop the pixel ratio if frames take longer than about 20 ms.
- Leave out bloom at first: it is awkward with a transparent canvas. Draw glow in the face shader.
- Test on white, black and busy wallpapers.

**Motion**

- Crossfade clips over 0.2 to 0.35 s. Ease every start and stop. Use anticipation, overshoot and settle.
- Idle is never still: breathing, blinking at random intervals, small weight shifts, eyes following the cursor.
- Stagger the entrance: arrive, turn, short pause, wave, then the bubble.
- Respect the reduced-motion setting.

**Bubble**

- The desktop behind the window cannot be blurred with CSS (section 4.2). Make the glass look from a mostly opaque surface (about 90%), a soft gradient, a bright inner top edge and a layered shadow. Text must be readable on any background.
- Content: icon, short title, one friendly line, primary Yes, quiet No and Snooze, small close button. Tail points at the character.
- Real hover, pressed and focus states. Hit areas of at least 40 px.

**Yes:** jump or cheer, confetti with real gravity and drag, a points counter that rolls up, streak chip, warm light, short major arpeggio. For timed breaks, follow with a calm 20-second countdown ring.

**No, three levels:** (1) pout, crossed arms, head shake, slight red rim. (2) Stomp with shockwave, steam, anger mark, bubble shakes. (3) Full tantrum: storm cloud, red glow, stage-only shake. It then walks off and says when it will be back. Example lines: "Fine. Your water bottle and I are both disappointed." / "I will be back in 10 minutes. With reinforcements." Never comment on the user's body, weight or worth, especially in meal reminders.

**Sound:** Web Audio synthesis only, with volume and mute, behind a limiter. `voices.js` holds a voice and footsteps per
character (by style for imported ones), `soundbank.js` the six anger sounds and a theme per activity (arrive, doing, yes).
Sounds are fired by the animation clock (`cue` events), sent ahead by the delay of the audio device so that they are heard
when the pose is seen. `npm run sounds` renders all of them offline and checks for clipping, level and difference.

**Settings window:** same type and colour system. Sections: Reminders, Character, Behaviour, Progress.

**Acceptance:** capture screenshots on three wallpapers, look at them critically, and iterate until you would not call them cheap.

---

## 10. Scheduler

Pure module with no timers, no Electron and time passed in, so it can be fully tested: `tick({now, idleMs, locked, blocked})` returns a reminder to show, or null.

### 10.1 Default reminders

| Reminder | When | After being away | Timed break |
|---|---|---|---|
| Rest your eyes, sit back | every 20 min | reset | 20 s |
| Drink water | every 100 min (goal spread over 08:00-21:00) | keep | none |
| Stretch | every 50 min | reset | 60 s |
| Wash your face | every 3 h | keep | none |
| Breakfast, lunch, dinner | 08:30, 13:00, 20:00 | skip if more than 60 min late | none |

Evidence note: a 2022 study of 29 people found that 20-20-20 reminders reduced eye-strain symptoms, with no control group and no lasting effect once stopped [R, [PubMed](https://pubmed.ncbi.nlm.nih.gov/35963776/)]. Make no medical claims in the app.

Guided routines, timers and cards after a Yes: `src/shared/guides.js`; poses: `src/renderer/three/guidePlayer.js`. Water goal and daily count: `src/shared/water.js`. A reached goal, or an hour outside the drinking day, holds water reminders; a No then, or with a fluid limit, never raises the anger level.

### 10.2 Rules [I]

1. One visit at a time, with a minimum gap between visits (default 3 minutes).
2. A reminder that comes due several times while blocked counts **once**.
3. If several are due, fixed-time ones go first, then the most overdue.
4. **Away** means idle for 5 minutes, screen locked, or a gap between ticks longer than that (sleep). Nothing shows while away. On return, apply the policy in the table and wait for the minimum gap.
5. Yes: next due = now + interval, refusals reset to 0, points and streak updated.
6. No: ask again after 10 minutes, refusal level +1, maximum 3.
7. Snooze (5, 10 or 15 min): no penalty. Dismiss: full interval, no anger. No answer for 2 minutes (30 to 600 s in Settings): the character leaves quietly and asks again in 10 minutes.
8. Fullscreen, pause and Do Not Disturb hold reminders and never drop them. Optional active hours.
9. Editing an interval reschedules from now. Disabling removes it from the queue.
10. Clock changes: if time jumps backward, or a due time is further ahead than one interval, recompute.

**Progress:** 10 points per Yes with a small streak bonus. The day streak grows on the first Yes of a local calendar day and breaks after a full day with none.

**Storage:** JSON in `app.getPath('userData')`, written to a temporary file and renamed, with a schema version. A corrupt file is backed up and replaced by defaults. Tests must use a separate data folder.

### 10.3 Required test cases

1. An interval reminder fires at the right time, not early, and only once.
2. Two due together: one shows, the other waits for the gap.
3. Blocked by fullscreen for an hour: exactly one visit per reminder afterwards, spaced by the gap.
4. Away for 5 minutes: eyes reset, water keeps its time, nothing shows while away.
5. Sleep for 3 hours: no burst of visits on wake.
6. No three times: levels 1, 2, 3, then stays at 3. Yes resets it.
7. Snooze, dismiss and timeout each set the right next time and leave the refusal level unchanged.
8. Lunch at 13:00 is shown at 13:20 after an away period and skipped at 14:30.
9. Midnight rollover, end of month, daylight saving changes in both directions.
10. Clock moved backward by a day does not freeze reminders.
11. Streak: same day twice, next day, missed day.
12. Pause expiry, Do Not Disturb on and off, active hours that cross midnight.
13. Interval edited, reminder disabled or deleted while queued or while showing.
14. Corrupt or older state file loads safely.

Add unit tests for name matching (section 8.5) using the real name lists from the test models, and for import validation using every broken file in section 7.

---

## 11. Verification before reporting done

- Unit tests pass (`node --test`).
- Run the real app with a test data folder. Trigger a reminder with `--test-reminder` or the tray item.
- Capture and **look at**: walk-in, bubble, Yes, No at levels 1 to 3, settings, mapping screen.
- For each test model 1 to 8: idle, happy and angry screenshots. For each broken file: the error shown, and the app still running with a character.
- Focus test on Windows: the foreground window is the same before, during and after a visit, including after a click on Yes. Clicks beside the character reach the window underneath.
- Run with the network blocked, and confirm that no requests are attempted.
- Build the portable `.exe` and start it once.
- Stop only processes you started, by process id.
- Report every macOS item as untested unless it ran on a real Mac.

---

## 12. Open questions for the user

1. **Mac builds:** is a Mac available, or may the project go to a private GitHub repository so a macOS runner can build it?
2. **Sharing:** is this for personal use, or will it be given to others? Sharing on macOS without warnings needs a paid Apple Developer membership.
3. **Default style:** is the original "Pip" character right, or should an anime-style human such as the CC0 Shino model be the default?

## 13. Main risks

| Risk | Mitigation |
|---|---|
| macOS overlay, focus and fullscreen behaviour is unproven | Test early on a real Mac; keep OS code behind one small platform module |
| "Any valid character" is open-ended | The fallback ladder in section 8 guarantees a readable result; labels say what is simulated |
| Retargeting looks wrong on unusual proportions | Automatic checks (feet near ground, no extreme joint angles), then fall back to body language |
| Borderless fullscreen games are not detected | Second bounds check, Do Not Disturb in the tray |
| Large imported models slow the overlay | Limits at import, a warning with triangle and texture size, adaptive resolution |
