# Dad's Exercises

Live at https://dads-exercises-6c9d65.web.app (Firebase project `dads-exercises-6c9d65`).

A shared daily exercise tracker for Dad: one static page (no build step), saved to iPhone home screens as an app. No logins; every phone sees the same data live through Firestore.

- `public/`: the website (HTML/CSS/vanilla JS, Firebase SDK vendored in `public/vendor/`, Nunito font in `public/fonts/`)
- `public/firebase-config.js`: the Firebase web config (public values)
- `firestore.rules`: no-auth rules that allow only `log/{date}_{item}` and `plan/main` with the expected fields
- `firebase.json`: Hosting + Firestore config

## Deploy

```bash
npx firebase-tools login
npx firebase-tools deploy
```

## Data

- `log/{YYYY-MM-DD}_{item}`: `{ date, item, value, goal, at }`, where item is `walk`, `stand`, `jenna` or `arms`. Walk and standing values are minutes; the two check items are 0 or 1.
- `plan/main`: `{ standGoal }`
