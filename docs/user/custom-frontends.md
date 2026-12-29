# Custom frontends on desktop

You can run your own build of Fihriya's window inside the installed app. Your papers, servers and running agents stay as they are. Save any unsent text first, because switching reloads the window.

> **Only use code you trust.** A custom frontend runs with your permissions: it can read your chats and run commands. That includes changes made to it later.

## Choose a frontend

Open **View → Use Custom Frontend…**, then paste one of these and choose **Trust and Use**:

- **Live edits:** run `vp run dev:web` in a checkout of Fihriya and paste the **Local** URL it prints.
- **A build:** paste the full path of the folder that holds `index.html`, such as `~/projects/Fihriya/apps/web/dist`. The window reloads when the build changes.

Use a checkout close to your installed version, shown in **Settings → About**. A newer frontend can expect features your app doesn't have yet. The [development guide](../development.md) explains how to set up a checkout.
