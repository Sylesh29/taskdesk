---
paths:
  - "server/githubissues.ts"
  - "server/githubissuetask.ts"
---

Tasks from GitHub issues (docs/github-issues.md): `server/githubissues.ts` holds the rules (tested, GitHub and the start of a task are injected) and `<data>/github-issues.json`; `server/githubissuetask.ts` runs `gh` (multiplayer: as the person through the wrapper), starts the task and holds the 5-minute timer (`startGithubIssues`, not with `TASKDESK_DEMO=1`). Not a schedule gate (`schedgate.ts`): a gate that fails starts the run, this must fail closed. One GraphQL request per repository brings the issues with their label and title changes, so the text and the label belong to the same moment; `verdict` decides, then the labeller's permission is asked for. The label event's id goes into `handled` before the task starts: at most one task per labelling. The first message goes in as Taskdesk's line (`send(…, 'system')`), never as the person's words; the issue's text comes last, in a frame with a random mark. `GET`/`POST /api/github/issues`, `DELETE /api/github/issues/<id>` in `routes/setup.ts` (changes: the person only, never an agent). Web: `IssueTasks` in `web/GithubSettings.tsx`.
