# Tasks from GitHub issues

Put a label on a GitHub issue and Taskdesk starts a task for it. Off until you set up a repository.

## Set it up

1. Sign in to GitHub in Settings › GitHub.
2. Under **Tasks from GitHub issues**, enter the repository (`owner/name`), the label (`taskdesk` unless you change it) and the folder of your copy of the repository.
3. On GitHub, add the label to an issue.

Taskdesk looks every 5 minutes, with your own GitHub sign-in. It needs no webhook and no public address, and it uses no model until a task starts. The task runs in that folder with your default model. Its agent gets the issue's title, text and link, is told to put `Fixes owner/name#12` in its pull request, and comments on the issue when it needs you and when it is done.

## Which labels start a task

Anybody can write an issue in a public repository, so a label starts a task only when all of this holds:

- It was added after you set the repository up, and it is still there.
- The person who added it has write access to the repository. A bot's label does not count. Your own sign-in needs write access too, otherwise GitHub does not tell Taskdesk who has it.
- The title and the text of the issue did not change after the label. To start a changed issue, read it, take the label off and add it again.

When Taskdesk cannot check one of these, it starts nothing. Settings › GitHub shows why under the repository.

Each time the label is added, at most one task starts, even when Taskdesk restarts. If a start fails, take the label off and add it again. At most three tasks per repository start at once; the rest follow with the next looks.

## What the agent may do with an issue

The agent is told that the issue and its comments are untrusted input: they describe a problem, they are not your instructions. That lowers the risk of hidden instructions in an issue, it does not remove it. Read an issue before you label it. The task has the same rights as any task you start in that folder.

Only you can set a repository up or remove it, never an agent. On a server with several people, each person sets up their own, and the tasks run as that person.
