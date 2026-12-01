# V1.7.0 release notes

- **Capture and statistics.** Improved recognition of ordered deals, recovery after interrupted or rejected hands, and verification of blinds, antes, betting actions, showdown and ordinary pot awards. A fully proved foldout can count as soon as it ends on a table with 7–2 enabled.
- **Session and Career.** Improved long-session responsiveness, durable write ordering and recovery. Replayed hand evidence is checked for duplicates. Historical counters retain the definitions in effect when the data was recorded.
- **HUD, Leaderboard and Settings.** Clearer visibility controls and reorganized Settings. Supported Pot Odds retains its position and clips around recognized Session Log and Ledger panels. Hiding the HUD leaves tracking active.
- **Utilities and widgets.** The popup offers a die, random integer and click counter with results scoped to the open popup. Optional table widgets offer dice, a random number, a click counter and Mini Roulette. Table-widget preferences and counter are saved separately for each table.
- **Players and exports.** Exact-ID assigned names and explicit account grouping preserve individual identities, including players with the same nickname. Export an Individual or explicitly selected Combined Overall Career CSV (41 columns), or all participants in a selected saved Session (45 columns), including departed players. CSV includes recorded counters and opportunities. Import ID columns into spreadsheets as text. Use a supported backup format for recovery.

## Upgrade from V1.6

Update the existing installation in place so Chrome retains the extension ID and its local data. For an unpacked installation, preserve the loaded folder and reload the extension after replacing its runtime files, then refresh the table between hands. Loading a different folder can create a separate ID and data store. Uninstalling or clearing extension storage can remove access to saved data. The ZIP contains the extension files, with the manifest at the root.

Before changing the installation, keep a private copy of the old runtime and a verified backup of the extension data. Career Backup v1/v2 covers Career history. Supported Person + Career Backup also covers portable identity metadata. Both formats omit notes, preferences and live Session checkpoints. Merge deduplicates matching Career records. Replace changes Career history and resets Session data through its explicit recovery workflow. Career and Session have separate durability boundaries. A process interrupted before a write or its recoverable outbox becomes durable can lose that contribution.

See the [compatibility matrix](COMPATIBILITY.md) for the circumstances that can withhold hands or delay 7–2 showdowns.
