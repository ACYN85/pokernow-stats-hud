# Privacy and local data

PokerNow Stats HUD observes the two HTTPS PokerNow game-page origins listed in its manifest. The extension's page hook observes the site's existing WebSocket traffic. Relevant fields include game and hand identifiers, player identifiers and names, seats, stacks, actions, visible card and board evidence, settlement and lifecycle state. The extension also reads page elements used for identity presentation, rendering and supported diagnostics.

Session history and bounded recovery state use local Chrome extension storage. Career contributions and metadata use local IndexedDB. Preferences, widget state, player notes, assigned names and account links use the corresponding local extension stores. The extension code contains no external upload or analytics endpoint. PokerNow continues to operate its own network connections. Local page-world scripts can observe page message traffic.

The public package omits the automatic DEV source flight recorder and its retention and export plumbing. User-triggered troubleshooting can still collect game, player and transport details. Opt-in deep pause diagnostics may observe additional categories of page request and message data. Review exported diagnostics before sharing. Backups, CSV files and copies can contain player names, typed IDs or statistics. Keep private exports under your control.

| Permission | Use |
| --- | --- |
| storage | Session data and settings |
| unlimitedStorage | Local Career and other durable extension data |
| alarms | Background maintenance and recovery |
| activeTab | Existing popup actions and messaging to the active table |

Page injection is limited to `https://pokernow.com/games/*` and `https://www.pokernow.com/games/*`. The manifest has no external backend host permission, externally connectable API or web-accessible resource registration.

Career backups can preserve Career history. The supported Person + Career format can also preserve portable identity metadata. Notes, settings and live Session checkpoints require separate protection. A changed extension identity, clearing local data, removing the browser profile or uninstalling can cause loss of access to saved data.
