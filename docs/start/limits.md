# What Fresnel does not do

A Fresnel game runs in a browser. Your team ships the page, assets and any servers. The [starter](get-the-engine.md) gives you a working local build. It does not produce native console packages or manage an app store release.

## A graphics API cannot promise a frame rate

The renderer can start on WebGPU or WebGL 2. A device can lack both or take its graphics resources away while another app is open. CPU tests and software rendering help find errors. Only a run on the target device tells you whether a scene meets its frame budget. Safari is outside the automated browser checks.

## Studio and game code

Studio edits supported document types. A model can be visible without game rules, a collider, an animation controller or a driver. A game decides which of those it needs. [Which editor changes what](../studio/which-editor.md) separates project edits from changes to shipped games.

## A browser profile is local

A save can disappear when the player clears site data. An offline copy does not sync progress between devices. Export projects you need to keep. A multiplayer game still needs a host and rules for reconnection, authority and bad input.

## Experimental features

Use [the list of import paths](../reference/import-paths.md) before making an engine feature central to your game. A working example demonstrates a particular scene. Its settings and performance may change when you add shadows, another view or more players.
