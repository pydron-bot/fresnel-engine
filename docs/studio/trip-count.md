# Translate a trip count

Let the language choose the right word for a number. You can test a missing translation here before changing a table in [Languages](../../examples/studio/languages.html).

## Try three requests

Choose **Run on this page**. With **Requested language** set to en, move **Trips** from 1 to 2. The message changes from “1 trip” to “2 trips”.

Choose es-MX. The table has Spanish, so the reader uses that row. Try fr. This table has no French row and starts with English. The result falls back to English. The line below the example shows the language requested and the one actually selected.

## Edit the practice sheet

1. In Studio open **More editors** and **Languages**. Choose **example.count**.
2. Set **Preview** to en. Enter “{count} trip” under **one** and “{count} trips” under **other**.
3. Change **Count** between 0, 1 and 2. Keep the braces around the number in each version.
4. Remove a placeholder in one form and check the issues list. Use **Undo**. Save a copy before editing a game’s own table.

## Check the longest line

Translation tables take little space compared with a second set of images. Text baked into a picture still needs a new picture. Put the words in the interface when you can. Try a long translation on a narrow screen. Other languages can need more forms than the two in this example.

See [Language tables](../roadmap/studio-languages.md) for CSV and game integration.
