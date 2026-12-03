# Up next widget (iPhone, free)

A home-screen and lock-screen widget that shows what's due now in Elevate, what's next, and a Done button that ticks it off. It runs in [Scriptable](https://apps.apple.com/app/scriptable/id1405459188), a free app, so there's no App Store build or developer account.

## How it works

1. Whenever the app is open, it saves a small copy of today's and tomorrow's timeline to your account (`widget/today`).
2. The widget reads only that copy and works out "now" and "next" from the times on its own, so it keeps moving through the day without the app being open.
3. Tapping **Done** on the widget leaves a note in your account (`widget/ticks`) and shows the item as done straight away. The next time the app opens, it ticks the item off exactly as its own Done button would (supplement stock, compound stock and skincare uses included) and deletes the note.

Something not ticked off within 2 hours of its time counts as missed and drops off "Now", so one forgotten item doesn't stick at the top all day. The large widget says how many were missed.

## Set it up

You only do this once. The app update must be live first, and you need to open the app once after that so it saves today's copy.

1. Install **Scriptable** from the App Store.
2. Copy the script. On your iPhone, open `<your app address>/widget/elevate-widget.js` in Safari, select all, and copy.
3. Open Scriptable, tap **+**, paste, then tap the title at the top and rename it **Elevate**.
4. Tap the ▶︎ button. Sign in with your Elevate email and password. Your password isn't kept: only the sign-in token, in the iPhone Keychain.
5. Tapping the widget opens the app at https://my-supp-app.vercel.app. If your app lives at a different address, run the script and pick **Set the app's web address**.
6. Home screen widget: touch and hold the home screen, tap **Edit**, then **Add Widget**, find **Scriptable**, choose the **Medium** size and tap **Add Widget**. Then touch and hold the new widget, tap **Edit Widget**, and set **Script** to **Elevate**. Small and Large work the same way.
7. Lock screen (optional): touch and hold the lock screen, tap **Customize**, then **Lock Screen**, tap the widget area, add Scriptable widgets (the round one shows doses, the wide one shows what's due now), and set each one's script to **Elevate**. The slot above the clock works too.

8. **Tick off without leaving the home screen (recommended).** iPhone widgets made in Scriptable can't run anything in place, so the Done button on the widget has to open Scriptable for a moment. A Shortcuts button can do it in the background instead:
   1. Open the **Shortcuts** app, tap **+**, then **Add Action**, search for **Scriptable** and choose **Run Script**.
   2. Tap **Script** and pick **Elevate**. Tap the arrow to show more, set **Parameter** to `done`, and make sure **Run In App** is off.
   3. Rename the shortcut **Tick off now** (tap its name at the top), and tap **Done**.
   4. On the home screen, add a **Shortcuts** widget (the small size) next to the Elevate widget, then hold it, tap **Edit Widget** and choose **Tick off now**.

   Tapping it ticks off whatever the Elevate widget shows as Now or Up next, stays on the home screen, and shows a small "Done: Chicken and rice" banner.

## Good to know

* The **Done** button on the widget itself opens Scriptable for a moment to send the tick. Swipe home after. The Tick off now button above avoids that.
* The app takes in ticks from the widget when it opens or comes back on screen, and updates stock the same way its own Done button does. iOS decides when the widget redraws, usually within a few minutes.
* With no signal, Done is kept on the phone and sent the next time the widget refreshes.
* "Open Elevate to update" means the app hasn't saved a copy for today yet. Opening the app fixes it.
* To sign out, run the script in Scriptable and pick **Sign out**.
