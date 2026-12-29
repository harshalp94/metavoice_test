# Sugar log · साखर नोंद

A phone app for blood sugar readings (mg/dL) in English and Marathi. It runs in your own Google account and keeps the readings in your own Google Sheet.

- People sign in with a **name and PIN** made in the app. PINs are never written to the Google Sheet. Nobody needs a Claude or Google account to add readings.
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
6. Press **Deploy**, then **Authorize access**, and pick your account. Google warns that it hasn't verified the app, because the app is your own: press **Advanced → Go to … (unsafe) → Allow**. It asks to see and change **all** your Google Sheets and to send email as you. The app uses this only for its own Sheet, the copies it makes and the emails people ask for.
7. Open the **Web app** link that Google shows. Go back to your Google Sheet: it now has a **Setup** tab with your family code and a link to send to your family. If the *App link* cell is empty, paste the Web app link into it.

On each phone, open that family link, press **Create my log**, and add the page to the Home Screen from the browser's menu.

## Look after it

| To do this | Do this in the Google Sheet |
| --- | --- |
| Help someone who forgot their PIN or is locked out | They press *Forgot your PIN?* in the app, choose a new PIN, and read you the 3-digit check number that they see. Type that number next to their name in the **People** tab, but **only if you hear it from the person themselves**, not from someone who says they are helping. The cell empties once the app has read it. If they still cannot get in, have them ask again and read you the new number. If the app says that too many new PINs were asked for, type 0 there, which drops them all. The number is not their PIN, and you never see the PIN. |
| Remove a person | Delete their row in **People**, then get a new family code (next line). Delete their tab too if the readings should go. |
| Get a new family code | Delete the code in **Setup**. A new one appears, and the old link stops working. Phones that are signed in go on working. Send the new link to the family, since signing in needs it. Everyone opens it once and adds it to the Home Screen again. |
| A phone is lost | The person signs in on another phone and changes their PIN in Settings, or resets it as above if they forgot it. Either way, the lost phone is signed out. |
| Correct a reading | Change it in the app or in the person's tab. |

**Leave the *Setup* and *People* tabs as they are**, apart from the changes above. If one is renamed or its columns move, the app stops and says so until you undo it. Nothing is lost.

To install a newer version of these files, paste them again, then **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The link stays the same, and so do all readings.

## Good to know

- **Do not make anyone an Editor of the Google Sheet.** Editors can see everyone's readings and the app's inner workings, from which someone with technical skill could work out PINs, although no PIN is in the Sheet. If someone must see it, share it as *Viewer*: they still see all readings.
- **In the app, each person sees only their own readings.**
- **PINs:** nobody should use their bank or phone PIN.
- **Keep the family link in the family.** Anyone who has it can make a log and try PINs. Five wrong PINs lock a name for 15 minutes, and each one after that for twice as long, up to a day. The app tells the person about wrong tries. If someone keeps locking a name, get a new family code: that shuts them out.
- **Google Sheet copies** are made in your Google Drive and shared with the one address that was typed in, to view and copy. They stay in your Drive until you delete them. If Google cannot share one, a file named *Sugar log (blank copy)* stays there. You can delete it.
- **iPhones may ask for the name and PIN each time.** Safari often forgets what a page inside Google's frame has stored. Android phones mostly stay signed in.
- **Limits:** 10 emails and Google Sheet copies a day for one person, to at most 3 different addresses in 30 days. 30 a day for the family, and 10 new people a day. A long email shows the newest 100 readings, and its attached files hold them all.
- **Low, Normal and High** start from common limits: below 70 is low, above 130 before meals and from 180 after meals is high. Each person can change them in Settings to the numbers from their doctor. The app keeps a record. It does not give medical advice.

## For developers

```
npm install && npx playwright install chromium   # once, for the phone screen tests
npm test                                         # Node 22; the Excel tests need Python with openpyxl
npm run preview                                  # the app at localhost:8123
```

- `test/code.test.js`: sign-in, readings, limits, exports.
- `test/security.test.js`: attacks on sign-in, exports and stored data.
- `test/phone-screen.test.js`: the app used in a phone-sized browser. Skipped without Playwright.
- `test/same-moment.test.js`: several phones saving at once, each in its own thread.

All of them run the real `Code.gs` and `Index.html` with stand-ins for Google's services (`dev/fake-google.js`), so also try a new version on a real phone.
