# V1.7.1 privacy and local data

PokerNow Stats HUD processes existing PokerNow WebSocket observations on the `pokernow.com` and `www.pokernow.com` HTTPS game pages. The local relay can include game and hand IDs, player IDs and names, seats, stacks, betting actions, public board and shown-card evidence, and settlement and lifecycle information. The HUD reads relevant page elements for layout and player mapping. Ordinary page traffic still goes to PokerNow.

The public compatibility runtime does not add fetch, XMLHttpRequest, beacon, arbitrary-message or custom-event capture. It does not log raw WebSocket frames. The optional Diagnostic DEV recorder, its consent controls, and private diagnostic data are excluded.

Chrome extension storage retains preferences, widget positions, player notes, live Session data and recoverable Career writes. Extension-origin IndexedDB retains Career records and supported identity information. Storage is scoped to the extension and browser profile. Chrome permissions are storage, alarms, unlimited storage and active tab. The active-tab permission supports the popup's interaction with the current PokerNow tab.

Backups, CSV downloads and supported local exports are user-initiated. Career and Person backups have different scopes, and both exclude player notes, preferences and live Session checkpoints. Exported files are readable by whoever receives them. Review them before sharing.

The extension does not upload its stored statistics or notes. Communication between the page hook and isolated extension code uses page messages observable by scripts on that page.
