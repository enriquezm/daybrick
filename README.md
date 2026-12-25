# Daybrick

A daily tracker. Pick something to track, open ended or with a number of completed days to reach, and mark each day done or missed. Every completed day lays a brick: goals build a house, open-ended trackers build a tower.

Plain HTML, CSS and JavaScript with no build step and no database.

## Run it

```sh
npm start   # http://localhost:8000
npm test    # needs Node 20+
```

## Deploy to GitHub Pages

Push to `main`, then in the repo go to **Settings > Pages**, choose **Deploy from a branch**, and select `main` and `/ (root)`.

## How it works

- `logic.js` has the date, streak and validation functions, with tests in `test/`.
- `build.js` works out the bricks. Any goal from 1 to 1,000 gets a house with exactly that many.
- Finished houses are kept in `street`, separate from `trackers`, so they stay after a tracker starts over or is deleted.
- `app.js` handles rendering and saving.
- `sw.js` makes it work offline. Add new files to its `FILES` list.
- Data is saved in `localStorage` under `daybrick:data`, in one browser on one device. Use **Export backup** to move or keep it.
- A goal counts total completed days, so a missed day doesn't reset progress.

The Archivo font is used under the SIL Open Font License (`fonts/OFL.txt`).
