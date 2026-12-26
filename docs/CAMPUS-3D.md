# 3D office

The floor's **3D office** button opens it, and the app remembers the choice. The flat office stays for computers without 3D graphics.

What it shows comes only from recorded facts: board tasks, agent states, running sessions, permission requests, delegated work and published results.

- **Desks** follow the team relations set on the board. Each team has its own carpet; agents without relations share one. Twelve desks fit on a floor ("wing").
- **Screens** show the agent's current task and the last thing it wrote. Free people turn their chair to the room.
- **A raised hand** means a step waits for permission. Clicking it, or "needs you", moves to the desk and to the request at the top of the page.
- **Rooms** fill up while a meeting, planning reply or debate runs. The meeting room and boardroom seat 10, the strategy room 6; the rest stand.
- **Night** and the **Graphics** level are saved. Full: always gently moving while the window is in front. Calm: the same picture, drawn only while something happens. Simple: no cast shadows. If the computer cannot keep up with Full, the office switches to Calm and says so.
- **Only the floor is shown**, on a plain backdrop. A meadow and a city around it were tried and dropped: they added weight and said nothing about the work.
- **People** are figures with adult proportions built in code, each one skinned mesh and one draw. Skin, hair and face come from the agent's id, so an agent always looks the same; clothes come from the job (suit and tie, hoodie and headphones, lanyard, scarf). Every joint eases towards its pose, so nobody snaps or shakes. Scanned, realistic figures were tried and dropped.

- **Kept light on purpose.** Plain colours are baked into the shapes, so all painted furniture is one draw; shading near the floor is painted in, not computed; shadows are redrawn only when someone moves. A 12-person floor went from about 2,130 draws and 1.58 million triangles a picture to about 80 and 70 thousand. Use `paint()` for new furniture and avoid screen-wide effects.

## Marketing studio

A second place, offered at the top of the office when the team has marketing people: everyone who reports up to a marketing lead, plus marketing roles without relations. Eight work places fit; larger teams page like the office.

- **Campaign wall**: every task of the crew is a card in Ideas, Planned, Making, Checking or Ready. A goal has a card only while it waits for the owner; otherwise its parts stand for it.
- **People stand where their recorded work is**: a lead planning or closing a goal at the wall, a checker or a running session in the review corner, a task whose title names pictures or film at the set, someone waiting for the owner beside the ready shelf, everyone else at the bench.
- **Ready shelf**: the three finished pieces that matter most, unapproved first, as text. A click opens the piece. Approve stores `approved` on the task; Send back stores the note as an Owner comment and runs the task again. Running it again always clears the approval.
- A click on an area's name moves the camera there.

Adding a place for another team: return a `Place` from a builder like `campus3dStudio.ts` and choose it in `createOfficeEngine`.

Files: `campus3dDesks.ts` (what a desk shows, teams, floors; tested), `campusStudio.ts` (crew, stages, who stands where; tested), `campus3dNavigation.ts` and `campus3dTraffic.ts` (walking; tested), `renderer/lib/campus3dWorld.ts` (building and desks), `campus3dStudio.ts` (the studio), `campus3dPeople.ts` (characters and poses), `campus3dScreens.ts` (screens and gallery cards), `campus3dAtmosphere.ts` (steam, confetti, machine lights), `campus3dEngine.ts` (scene, light, camera, movement), `renderer/components/Campus3D.tsx` (data and controls).

Walking and camera moves are drawn at full speed. Otherwise Full draws about 31 pictures a second while the window has focus; Calm and Simple draw 14 and 10 while someone types or waves, and none when nothing moves.

Not built: the wall board and folders carried between agents, first-person walking, other places.

The notes below describe the earlier campus and are kept for history.

## Latest checkpoint — blocked traffic, 2026-12-25

Real Electron runs with 12 agents (full-room meeting, meeting plus debate crossing, and a room swap mid-walk) showed that two agents meeting in a one-person passage could block each other permanently. A walker now waits and replans as before, but after 3 seconds of accumulated blocking it passes through whoever is in the way, then resumes normal spacing. This bounds blocked-traffic work; the cost is a brief visual overlap. Every scenario now ends with everyone in place, with no agent walking through furniture. Overflow stands: the research library has 3 usable seats for 12 participants. The chair approach still snaps about 1.1 units. Rendering stops once everyone has arrived. This supersedes the traffic items under NEXT below.

## Handoff — seating/traffic checkpoint, 2026-10-30

Usage reached100%five-hour; no reset used. Save this checkpoint before further work. Existing12-agent wings remain paged copies of the same campus layout:30agents produce12/12/6. They are not physically connected buildings. Wing screenshots are in docs/images/wing-1.png through wing-3.png.

Implemented articulated knees and seated work pose, unique actual-chair assignment for active room sessions, approach points, standing overflow, return-to-home after session, reserved standing anchors, swept agent spacing checks, and once-per-second replanning around other characters. Fixed planner/movement clearance mismatch discovered by full-arrival Electron test. Waiting is shown explicitly; no claim of guaranteed crowd deadlock resolution. Seat approach-to-chair and stand-up transitions currently snap locally. Reduced-motion skips walking as before. Static unreachable-route direct placement remains.

Verified: desktop build/typecheck;272unit tests; actual Electron walk-to-chair/sit/return, mid-walk retarget, reduced motion,12/30roster wings and camera/fallback. Zero paid calls in fixtures. Cheap gpt-6-luna produced pose patch; main corrected limb proportions before applying. Local test scripts in D:/Projects/Trading agent/delegation: campus3d-seated-test.mjs, campus3d-motion-test.mjs, campus-wings-demo.mjs. Existing portable image smoke test remains in scripts.

NEXT: test simultaneous moving agents/head-on traffic and room seat overflow; bound blocked-traffic animation work (currently retries while blocked); verify seat approach does not cut through furniture during the short local snap; smooth sit/stand transition if needed. Do not call crowd behavior fully complete. Current request also asks for a visual wing example; screenshots show real current paging, not a proposed campus map. Prior checkpoints below are historical.
## Latest checkpoint — flooring, 2026-10-30

Replaced broad ivory foundation/corridor surfaces with warm sandstone paving and flush tile joints, a darker outer slab, garden strips and dark edging. Existing room floors/walls are unchanged. New surface details stay below the navigation obstacle height; existing walking passages remain open. Desktop build passes. Actual Electron walking/retargeting/reduced-motion, camera/12-and30-agent wings/inspector/fallback, image gallery/preview/isolation checks pass with zero paid calls. Screenshot: docs/images/campus-flooring.png. Existing limits remain: no agent-agent collision avoidance or seated poses; unavailable routes use explicitly reported direct placement. This checkpoint does not claim those behaviors were added.
## Latest checkpoint — image gallery, 2026-10-30

Local PNG, JPEG and WebP artifacts now render as actual image textures on the three gallery wall panels. Title cards remain for other kinds or unreadable images. Click opens an isolated image preview; browser mode opens the validated local file. Thumbnails fit512px; input limit8MiB and decoded dimensions8192px. Larger app previews fit1600px and use bounded JPEG encoding to stay within Electron URL limits. Async completion is guarded against project changes, refreshes and unmount. Existing artifact validation owns project boundaries. SVG, animated imagery and live HTML/chart thumbnails remain future work.

Validation: full build and270tests pass; real Electron image textures, corrupt-image fallback, foreign-project rejection, image preview, and existing report gallery regression pass. Economical gpt-6-luna reviewed the supplied diff with no concrete findings. Zero paid-provider calls in tests. Portable regression: after npm run build, run node scripts/campus-image-smoke.mjs (Electron-capable desktop/display required; use a virtual display on headless Linux). Temporary fixture profile and screenshot are written under OS temp; CAMPUS_TEST_OUTPUT overrides output directory. Screenshot: docs/images/campus-gallery-images.png.

Previous campus work is committed in308aa2e and pushed to origin/feat/shared-harness. Older mentions of uncommitted work below describe historical checkpoints. This image slice is the next checkpoint. Next priorities: visual/model fidelity, seated work poses, and richer dashboard thumbnails. Avoid new orchestration architecture.
# Separate 3D campus — 2026-10-29

User explicitly chose true 3D with camera rotation and depth. The generated living-campus image is the visual target; the current 2D office remains available. The image-backed campus exploration is not the final 3D implementation.

Implementation: isolated Three.js scene inside existing React/Electron app. Modeled rooms, furniture and characters; real project roster and session destinations; orbit/pan/zoom and keyboard-accessible roster/room actions; existing agent inspector and results view reused. No separate orchestration engine or fake progress. Initial layout uses five connected room zones, warm oak/ivory/sage materials and cutaway walls. Large rosters use bounded wings. WebGL failure must show a clear fallback to original office. Lifecycle cleanup must dispose GPU resources and listeners; hidden views pause rendering; reduced motion disables animated repositioning.

Verification: build, actual Electron WebGL render, rotate/zoom/reset, agent picking and roster selection, project switch, 12/30-agent coverage, room navigation/results and unsupported-WebGL fallback. Compare real screenshot with visual target; do not claim photorealistic parity or full furniture-aware 3D routing without evidence.

## Implemented checkpoint

Separate lazy-loaded `Campus3D.tsx` + CSS, backed by `lib/campus3dWorld.ts` and Three.js. Open Floor > 3D campus; toggle again for original office. Existing inspector/results reused. Scene has true mesh rooms, furniture, modeled characters, real orbit/pan/zoom, per-project roster, 12-agent wings, selectable roster, room actions, and explicit graphics-context-loss fallback. No model calls for scene rendering. Render-on-change avoids a permanent animation loop. Per-scene resources are isolated and disposed on unmount.

Electron verification: WebGL initialized normally, camera orbit changed rendered pixels, rosters12/30, wing pagination, existing inspector, results action, reopen after disposal and simulated graphics-context-loss fallback passed; zero page errors and zero paid calls. Script delegation/campus3d-desktop-test.mjs; screenshots delegation/campus3d-0.png and campus3d-1.png. Original office regression also passed. Model geometry implemented by an economical gpt-6-luna worker, main integrated and corrected room mappings/resource ownership.

Current limits: stylized procedural furniture/characters are not an exact match to the photorealistic concept. Concurrent sessions of the same kind share the same visible room. Gallery panels show actual artifact titles/kinds and open previews; chart/design thumbnails or animated artifact contents are not yet textured onto the walls. Camera/wing preferences are not persisted. No claim of graphics performance on other devices.

Next: improve detailed models/materials and camera framing against reference; adapt existing subagent presence; render real artifacts on gallery screens. Keep work in the new renderer; do not replace tested 2D routing with pretend motion.

## Delegation checkpoint — 2026-10-30

Observed running and unobserved delegated agents now appear as distinct smaller 3D characters near visible roster parents. Scene click or the Delegated work drawer opens the exact task in the existing parent inspector. Completed/failed/stopped tasks leave the scene and remain in historical inspector details. Project and visible-parent filters prevent foreign/orphan records. Twelve tasks per page bound scene population; helper uses one-based pages, explicitly converted at UI boundary. Children route independently to nearby free anchors when their parent destination changes; no agent-agent avoidance is claimed. Missing terminal events remain Status unavailable.

Added campus3dDelegation.ts and five tests via economical gpt-6-luna worker. Main integrated/reviewed and fixed page-index contract mismatch. Twelve focused delegation/navigation tests pass, desktop build passes. Actual Electron protocol fixtures cover Codex/Cursor child creation, selection, completion/failure removal, project isolation; 30-task variant checks three pages and six children on last page. Existing 3D 12/30-roster and motion/reduced-motion regressions pass. Zero paid provider calls. Evidence: delegation/campus3d-subagents-test.mjs, campus3d-many-test.mjs, campus3d-codex-subagent.png. Changes remain uncommitted; preserve earlier unrelated edits.

Next priority: visual fidelity and live artifact surfaces. Delegation is now integrated; do not redo it based on older handoffs.

## Live gallery checkpoint — 2026-10-30

Three actual gallery wall planes now display newest artifact metadata using generated canvas text textures (no untrusted HTML execution). Surface picking opens the existing isolated app preview. Accessible Gallery drawer lists latest20, provides refresh, and links to all project results. Refresh every10seconds while visible, with visibility refresh, project/unmount guards and GPU texture disposal. Empty/loading/error states are explicit; stale panels clear after failed refresh. Scope guards prevent a late open error from updating another project's UI.

Desktop build passes. Real Electron tests create real ArtifactStore records, click the actual 3D surface and accessible list, verify preview content, publish/refresh, corrupt/restore metadata for failure recovery, and switch projects to verify isolation. Motion/reduced-motion and30delegated-task regression tests remain green; zero paid calls. Evidence: delegation/campus3d-gallery-test.mjs, screenshot delegation/campus3d-gallery.png. Changes remain uncommitted. This is live metadata + preview navigation, not embedded live chart imagery. Next strongest gap is visual fidelity and actual artifact thumbnail rendering.

## Walking checkpoint

Session changes now walk existing agents from their actual current position, including retargeting when a session finishes mid-walk. Bounded four-neighbor routing uses expanded XZ footprints derived from actual world meshes, with conservative line-segment checks and exact endpoints. Named arms/legs animate only during walking. First placement, reduced motion and hidden views place immediately. No path means direct placement with a visible route-unavailable explanation, never an invented obstacle-crossing path. Agent-agent avoidance, dynamic furniture and seated working poses are not implemented.

Source: src/desktop/campus3dNavigation.ts + tests; Campus3D integration. Economical gpt-6-luna worker implemented pure navigation and seven meaningful tests (all pass); main integrated renderer animation. Desktop build passes. Real Electron local-provider fixture verifies changed rendered pixels during walking, completion mid-walk returning home, reduced motion, no page errors, two local mock calls/zero paid. Script delegation/campus3d-motion-test.mjs; screenshot delegation/campus3d-walking.png. Existing 3D camera/roster/results/reopen/graphics-loss tests still pass. No commit or push.

Preserve unrelated user edits in MeetingRoom.tsx/store.ts and untracked original office assets. No commit/push performed.
## Compact campus checkpoint — 2026-10-30
Rooms now sit closer together (x -9/0/9, z -5/+5); corridor width reduced from4.45 to2.4, foundation inset reduced, central gap contains a planted bench courtyard. Default/reset camera moved closer. Session anchors and gallery planes derive actual room coordinates; navigation uses new furniture geometry. Gallery plane sits0.02 ahead of frame backing to prevent depth overlap and intercepted clicks (found by real Electron regression).
Validation: desktop build/typecheck, walking/retargeting/reduced-motion, camera/12-and30-roster/inspector/wings/fallback, and gallery surface click/preview/refresh/error recovery/project isolation all pass. Zero paid calls. Screenshot: delegation/campus3d-gallery.png. Layout is more compact but remains stylized; real chart thumbnails, detailed model fidelity and seated poses remain future work. No commit/push; preserve unrelated changes.
