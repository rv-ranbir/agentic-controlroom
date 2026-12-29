# Video calendar

Plans short videos for the coming days. Open a project and choose **videos**.

1. **Describe your videos** once: topic, audience, look, accounts to learn from, language, length, posting days and time.
2. **Plan days:** 3, 7 or 14 days. The media team is added if it is missing. The producer puts one idea on each empty posting day.
3. **Decide:** open an idea to change it, move it, ask for another one, remove it or approve it.
4. After approval the video becomes its own goal on the board: script, check, storyboard, check, closing look by the producer. Files go in `videos/<date>-<title>-<id>/` in the project.

The app does not make or post the video yet. See the build order in [VIDEO-STUDIO-RESEARCH.md](VIDEO-STUDIO-RESEARCH.md).

## Rules

- No script is written before the owner approves the idea.
- The producer can only fill empty days (`board_video_ideas`), and only while it is asked to. It cannot change or approve an idea. A repeated title is refused.
- The calendar is kept in the app's data folder (`video-plans.json`), not in the project, so an agent that edits project files cannot approve a video.
- Videos are prepared one after another, because one agent works at a time in a project.
- After the app closes, nothing continues until the owner presses **continue**.
- Whether the producer can see an account's numbers depends on the site: many Instagram pages need a login. It is told to say so and not to guess.
