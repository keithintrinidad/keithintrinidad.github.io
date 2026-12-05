# Keith's Apps

The front door for my apps on GitHub Pages. It asks GitHub which of my repositories are published apps, then lists them with each app's own name, icon and description, read from its web app manifest.

It is an installable PWA. It keeps the list and icons on the device, so it opens offline, and it only checks GitHub again every six hours or when you tap refresh.

## Publish it

1. Create a public repository named exactly **`keithintrinidad.github.io`**.
2. Upload these files to it, at the top level.
3. In **Settings → Pages**, set the source to **Deploy from a branch**, branch `main`, folder `/ (root)`.
4. Visit **https://keithintrinidad.github.io/**.

This is your user site, so every other app sits beneath it: `/impeccable/`, `/lodestar/` and so on.

## Choose which apps appear

By default it lists every public repository that has GitHub Pages turned on, leaving out forks, archived repositories and this one.

To choose exactly which ones appear, give them the topic **`pwa`**. On each repository's page, click the gear beside **About**, type `pwa` under **Topics**, and save. Once any repository has the topic, only tagged ones are listed.

## Filter by topic

Any other topics on your repositories become filter buttons across the top, such as **Catholic** or **Word processor**. Tap one to show only those apps, or tap it again (or **All**) to show everything. The launcher remembers your choice.

GitHub topics are lowercase and use hyphens, so `word-processor` shows as "Word processor". To show a topic differently, add it to `topicNames` in `apps.json`, for example `"topicNames": { "word-processor": "Word processors" }`. Apps listed under `extra` can have topics too: add `"topics": ["catholic"]`.

`apps.json` fine-tunes it:

```json
{
  "user": "keithintrinidad",
  "title": "Apps",
  "topic": "pwa",
  "include": ["a-repo-to-show-anyway"],
  "exclude": ["a-repo-to-hide"],
  "topicNames": { "word-processor": "Word processors" },
  "extra": [
    { "name": "An app hosted elsewhere", "url": "https://example.com/", "description": "Shown as well", "topics": ["catholic"] }
  ]
}
```

## Where the details come from

| Shown          | Taken from                                                                                         |
|----------------|----------------------------------------------------------------------------------------------------|
| Name           | The app's manifest `name`, then its page title, then the repository name                           |
| Icon           | The app's manifest icons, then its page icon, otherwise its initials                               |
| Description    | The app's manifest `description`, then its page description, then the repository description      |
| Link           | The repository's **Website** setting if there is one, otherwise `keithintrinidad.github.io/<repo>/` |
| Updated        | The repository's last push                                                                         |

## Light and dark

The button beside refresh cycles through **Automatic** (follows the device), **Light** and **Dark**. The choice is remembered on each device.

## Things to know

- Only public repositories can be listed. Add a private one's app under `extra`.
- GitHub allows 60 requests an hour without signing in, and each check uses two, so this stays well within it.
- Its service worker sits at the root of the site but only answers for its own files, so it never gets in the way of the other apps.
- When you publish a change to this launcher, bump `CACHE` in `sw.js` so installed copies update.

## Licence

MIT
