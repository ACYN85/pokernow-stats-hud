# V1.7.1 release notes

- **HUD and Settings.** Refined appearance and visibility controls, including separate background opacity for the Seat HUD and Leaderboard. Improved panel sizing and position behavior across browser zoom levels.
- **Widgets.** Added the Clock widget with Clock and Timer modes, including editable milliseconds for the countdown. Refined the Random number, Click counter and Mini Roulette controls. Widget settings and positions are saved per table.
- **Hand capture.** An equivalent replacement on the same verified connection and source clock preserves already observed actions. A cleared ante no longer leaves an obsolete amount in effect when the opening independently proves zero funding.
- **Session and Career.** The extension coordinates same-room Session writes. Independently accepted hands survive concurrent saves, and repeated observations of the same finalized hand are deduplicated. A recoverable Career write accompanies a durable Session publication.
- **Player notes.** Concurrent changes to different notes are preserved. If two tabs edit the same saved revision, the first durable change wins. The other tab keeps its draft and shows the current saved note. A stale edit cannot restore a cleared note.
- **Privacy.** The public runtime uses the ordinary WebSocket observation path. It does not include the optional DEV recorder or its consent and export controls. Broader page-network interception and raw frame logging have been removed.

## Upgrading from V1.7.0 or V1.6

For an unpacked installation, keep the existing folder and extension ID. Extract the ZIP first, back up the old runtime, and update the files in the existing loaded directory. The new manifest uses `compatibilityWorkerV171.js` in place of `compatibilityWorkerRC44.js`. Remove the retired entry as part of the runtime update. In Chrome, reload the extension and refresh the table between hands.

Career Backup v1/v2 covers Career history. Supported Person + Career Backup includes portable identity metadata. Notes, preferences, widget positions and live Session checkpoints stay in the existing local installation. Uninstalling the extension or clearing its data can make those records unavailable.

See [Compatibility](COMPATIBILITY.md) for configurations that can withhold a hand or delay its publication.
