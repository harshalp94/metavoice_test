# Sugar log · साखर नोंद

A phone app for blood sugar readings (mg/dL) in English and Marathi. It runs in your own Google account and keeps the readings in your own Google Sheet.

- People sign in with a **name and PIN** made in the app. Nobody needs a Claude or Google account to add readings.
- Each person gets **a tab of their own**, and any number of readings fits in a day.
- Food, insulin units, medicines and notes are optional.
- Readings go out as **Excel (.xlsx), Google Sheet or CSV**, by email, or on paper.

![The app: adding a reading, readings, sharing, and Marathi](screens.png)

## Set it up (once, about 10 minutes, on a computer)

1. Open [sheets.new](https://sheets.new) and name the new Google Sheet, for example `Sugar log`.
2. In its menu, choose **Extensions → Apps Script**.
3. Delete what is in `Code.gs` and paste all of this folder's [`Code.gs`](Code.gs).
4. Press **+** beside *Files*, choose **HTML**, and name it exactly `Index`. Delete what is in it and paste all of [`Index.html`](Index.html). Press the save icon.
5. Press **Deploy → New deployment**. Press the gear and choose **Web app**. Set:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone** (not "Anyone with Google account")
6. Press **Deploy**, then **Authorize access**, and pick your account. Google warns that it hasn't verified the app, because the app is your own: press **Advanced → Go to … (unsafe) → Allow**. It asks to work with your Google Sheets and to send email as you, which the exports need.
7. Open the **Web app** link that Google shows. Go back to your Google Sheet: it now has a **Setup** tab with your family code and a link to send to your family. If the *App link* cell is empty, paste the Web app link into it.

On each phone, open that family link, press **Create my log**, and add the page to the Home Screen from the browser's menu.

## Look after it

| To do this | Do this in the Google Sheet |
| --- | --- |
| Reset a forgotten PIN, or unlock a name | Type a new PIN of 4 to 6 digits beside the name in the **People** tab. It works at the next sign-in. |
| Remove a person | Delete their row in **People**. Delete their tab too if the readings should go. |
| Stop new people joining | Change the family code in **Setup**. |
| Correct a reading | Change it in the app or in the person's tab. |

To install a newer version of these files, paste them again, then **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The link stays the same.

## Good to know

- **Who can see readings:** in the app, each person sees only their own. Everyone who can open the Google Sheet sees them all, so share the Sheet itself with care.
- **Keep the family link in the family.** Anyone who has it can make a log. Five wrong PINs lock a name for 15 minutes, then for longer each time, up to a day.
- **Google Sheet copies** are made in your Google Drive and shared with the one address that was typed in. If Google cannot share one, a file named *Sugar log (blank copy)* stays there. You can delete it.
- **iPhones may ask for the name and PIN each time.** Safari often forgets what a page inside Google's frame has stored. Android phones mostly stay signed in.
- **Limits a day:** 10 emails and Google Sheet copies for one person, 50 for the family, and 20 new people. A long email shows the newest 100 readings, and its attached files hold them all.
- **Low, Normal and High** start from common limits: below 70 is low, above 130 before meals and from 180 after meals is high. Each person can change them in Settings to the numbers from their doctor. The app keeps a record. It does not give medical advice.

## For developers

```
npm install && npx playwright install chromium   # once, for the phone screen tests
npm test                                         # Node 22; the Excel tests need Python with openpyxl
npm run preview                                  # the app at localhost:8123
```

- `test/code.test.js`: sign-in, readings, limits, exports.
- `test/phone-screen.test.js`: the app used in a phone-sized browser. Skipped without Playwright.
- `test/same-moment.test.js`: several phones saving at once, each in its own thread.

All of them run the real `Code.gs` and `Index.html` with stand-ins for Google's services (`dev/fake-google.js`), so also try a new version on a real phone.
