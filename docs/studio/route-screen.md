# Give a menu a way back

Try a small list like the one you might use to choose a chapter. The [Studio](../../examples/studio/home.html) layout check can spot a missing exit before you play.

## Try the list

Choose **Run on this page**. The Route screen has two saved rows and a warning. Choose **Add Back**. The warning should clear.

Change **List source** to **Live rows**. The three new places come from the game. Now choose **Empty live list**. The old rows stay hidden. An empty result is a valid answer. Select **Saved rows** to remove the live value altogether.

## Put it in a menu

1. In an empty Studio project choose **＋** and **HUD & menu**. Under **Screen**, choose **＋ New screen…**. Call it Route and keep the Back button.
2. Add a **List**. Put Station and Harbour on separate lines in **List rows**. Set **Binding** to `stops`.
3. In **Preview rows**, try Market, Pier and Beacon on separate lines. These are practice values. The player needs the game to supply the binding.
4. On the menu add a button that opens Route. Press **Play**, open the screen and return with **Back**. Check the same path with a keyboard and with touch.

## If the last row is hard to reach

The small example checks a portrait layout at 390 by 844. It cannot tell you where a real screen cutout lies. Leave room for Back in landscape too. A long list saves layout space, but you still need to check scrolling and focus at the bottom.

See [Interfaces in Fresnel Studio](../roadmap/studio-ui.md).
