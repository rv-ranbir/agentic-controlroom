# Video studio: research and proposed design

Researched 29 December 2026. Nothing here is built yet. "Official" means read on the platform's own page; "README" means the project's own claim, not tested by us.

## How "Claude makes videos" works

Claude does not generate video. It writes scenes as code (HTML or React), and a renderer turns them into an MP4. Skills are instruction files that teach it the steps. Voice comes from a speech model, sound and final assembly from ffmpeg. Realistic footage always needs another service, usually paid per clip.

## Projects worth learning from

| Project | What it does | What to take |
| --- | --- | --- |
| [OpenMontage](https://github.com/calesthio/OpenMontage) (91k stars, AGPL-3.0) | Research, script, scene plan, assets, edit, render, with approval stops and spending caps | Approval at each creative step, cost shown first. Ideas only: AGPL terms do not suit copying into our MIT app |
| [Shadowcast](https://github.com/generalizingai/shadowcast) (16 stars, MIT) | Closest to the request: style guide, script approval, episodes, schedule on a release calendar | Style guide per channel and a release calendar. Needs paid ElevenLabs and a Gemini key |
| [ReelForge](https://github.com/dan2756/ReelForge) (15 stars, MIT) | Faceless shorts with local voice and fact checks, then view counts per video | Channel brief, number checking, results after posting. The owner presses Post by default |
| [video-agent-skills](https://github.com/Melvynx/video-agent-skills) (374 stars, MIT) | A week of scripts in the owner's voice, then edited shorts | Three opening lines per script to choose from |
| [Postiz content skills](https://github.com/gitroomhq/postiz-content-skills) (104 stars, MIT) | Article to scheduled short with avatar and AI clips | Three approval stops. AI clips alone cost about $16 per short |
| [MTP clone](https://github.com/simply-Rahul8/MTP-clone-YT-Automation-pipeline) (0 stars, MIT) | Script to short with a recurring cartoon character, free and local, posts daily | `auto_publish` starts off and is turned on once trusted |
| [awesome-claude-video-skills](https://github.com/zhuyansen/awesome-claude-video-skills) (4.4k stars) | Directory and a side-by-side test | See below |

In that directory's test, 16 skills and Claude with no skill made the same 15-second promo. All passed the basic checks. Claude alone took 4.4 minutes; the skills took 2 to 23.5 minutes. So a skill mainly adds a look and a workflow. HyperFrames was the slowest at 23.5 minutes.

No project we read combines a team, a multi-day plan, approvals and posting in one desktop app. That is the gap our app can fill.

## Posting rules

| Platform | What is possible | Catch |
| --- | --- | --- |
| YouTube | Upload now with a publish time; YouTube releases it even if the computer is off ([official](https://developers.google.com/youtube/v3/docs/videos)). 100 uploads a day by default ([official](https://developers.google.com/youtube/v3/determine_quota_cost)). Since 2 November 2026 unverified projects are no longer forced to private ([official](https://developers.google.com/youtube/v3/revision_history)) | Owner creates a free Google Cloud project once. Left in "Testing", its sign-in expires every 7 days ([official](https://developers.google.com/identity/protocols/oauth2)) |
| Instagram | Reels from a file on the computer ([official](https://developers.facebook.com/docs/instagram-platform/content-publishing/resumable-uploads/)). 100 posts per 24 hours ([official](https://developers.facebook.com/docs/instagram-platform/content-publishing/)). Apps used only for the owner's own account are meant to work without App Review ([official](https://developers.facebook.com/docs/instagram-platform/overview/)) | Business or Creator account, and Facebook Login for Business for local files. We found no publish time in the API, so the app must be open when the post is due |
| TikTok | Direct posting | Private-only until TikTok audits the app ([official](https://developers.tiktok.com/doc/content-sharing-guidelines)). Leave for later |

**AI labels.** YouTube requires disclosure for realistic AI content, not for clearly animated videos ([official](https://support.google.com/youtube/answer/14328491)). Both upload APIs have a setting for it. Third-party reports say Instagram stopped recommending unlabelled realistic AI content on 2 December 2026, and that realistic AI voices count. We should label by default.

**Mass production.** YouTube does not allow monetising videos that look template-made or interchangeable ([official](https://support.google.com/youtube/answer/1311392)). This is the main risk of full automation. A steady look is fine; every video needs its own idea, script and scenes.

## Tools

- **Renderer: reuse before adding one.** The owner already has a private video maker (plan, parallel shots, review, Electron and ffmpeg render). Try it first, as a separate program, because this repository is public and that code is not. It has no sound step yet.
- **Otherwise HyperFrames.** Apache-2.0, and its skill is already installed on this computer. Remotion is free for individuals and teams of up to 3; above that, automation starts at $100 a month ([official](https://www.remotion.dev/docs/license/faq)).
- **Voice: Kokoro.** Free, runs locally, Apache-2.0. Its authors grade the Hindi voices we checked only C ([source](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)), so listen before choosing it for Hindi.
- **Computer:** ffmpeg and an RTX 4070 Ti SUPER (16 GB) are present. Kokoro is already installed for another project of the owner.
- **Posting: direct to YouTube and Instagram.** Postiz supports many more platforms but is a separate service to run or pay for.

## What our app has, and what is missing

Has: teams with a lead and a checker, a board with order of work, plan approval, "allow this?" questions, encrypted key storage, a media team (producer, script writer, visual planner, fact checker) and the 3D marketing studio.

Missing: a calendar and scheduled work, an agent that builds the video, a player to watch and approve it, account connections, posting, and results. Two limits matter: a goal stops at 20 tasks or 40 agent runs, so each video must be its own goal; and work runs one step at a time per project, so a week of videos is made one after another.

## Proposed video studio

1. **Show setup, once.** Topic, audience, language, look, voice, platforms, posting days and times.
2. **Plan days.** Choose 3, 7 or 14 days. The producer researches and fills a calendar: idea, opening line, format, platform and time for each video. The owner edits and approves the plan.
3. **Make.** For each video: script with sources, fact check, still pictures of each scene, voice, animation, render.
4. **Check.** The app checks size, length, sound and file. The checker agent looks at frames and wording.
5. **Approve.** The owner watches the video in the app and says yes or asks for changes.
6. **Post.** The app posts approved videos at their time, with the AI label. If a time was missed, it asks instead of posting late.
7. **Learn.** Views and watch time feed the next plan.

Posting is done by the app's own code, never by an agent. An agent therefore cannot post something the owner did not approve, and never sees the account keys. A per-show "post without asking me" switch can come once the results are trusted.

## Build order

1. **Calendar and planning (built):** show setup, plan 3, 7 or 14 days, approve, one goal per video. See [VIDEO-CALENDAR.md](VIDEO-CALENDAR.md).
2. **Making videos:** the existing maker or HyperFrames, Kokoro for the voice, a choice of looks from sample pictures, the file check, watch and approve in the app. Proof: one real finished video.
3. **YouTube posting:** connect, upload privately first, then scheduled.
4. **Instagram posting.**
5. **Results feeding the next plan** (compare each video with the account's usual after a few days: new openings for a hit, one lesson from a miss), **and the 3D video studio room.**

## Not verified

- No outside project was installed or run, and no video was made for this research.
- How much of a Claude subscription one video uses.
- Instagram posting with an unreviewed app on a real account.
- Hindi voice quality by ear.
