# V1.7.1 compatibility

Use desktop Chrome with supported PokerNow Hold'em tables. The HUD records Hands, VPIP, PFR, AF, 3Bet, F3B, CBet, FCB, WTSD and W$SD from eligible evidence. Older records retain their recorded definitions and counters.

| Configuration | Support and verification |
| --- | --- |
| No-ante, single-board Hold'em with ordinary blinds | Supported when player, action and settlement evidence is complete. Historical retained recordings cover ordinary play, all-ins and a split showdown. |
| Uniform regular ante | Supported when the opening proves equal funding, ordinary blinds and complete betting evidence. Controlled tests cover cleared, inherited, changed and funded ante states. |
| 7–2 enabled with no identified side payout | Conditional on proving the ordinary hand. A complete foldout can publish at its ordinary terminal. |
| Separated 7–2 payout | Controlled replay coverage when the side transfer and ordinary settlement reconcile independently. Genuine payouts on the corrected build remain unverified. |
| Single-board splits, side pots and uncalled returns | Supported when membership, contested gross awards and returns can be distinguished. Arbitrary compound, incremental and mixed-board settlements remain unverified. |
| Straddles, unusual or missed blind posts, dead button, irregular forced bets, bomb pots, multiple boards or runouts | Outside the verified scope, along with other poker variants, mobile and other browsers. |

Attaching mid-hand, missing a betting decision, or encountering ambiguous returns or settlement can leave a hand uncounted. An equivalent same-clock replacement can preserve evidence already observed. The extension does not reconstruct unseen actions. A later qualified deal can resume counting.

Potential showdowns on a 7–2 table may stay pending until the next qualified consecutive deal so a side payment can be distinguished from an ordinary award. Pausing, refreshing or disconnecting before that boundary can leave the hand uncounted. W$SD reflects supported positive contested awards.

Physical trackpad pinch zoom can still cause minor HUD or widget positioning drift. A Career row with an unresolved identity can display zero hands even when that player's history was not queried.

The latest corrections were tested with controlled inputs and disposable Chrome. The historical diagnostic with 165 withheld hands does not establish how many were eligible. Genuine live capture reliability on the corrected build remains unverified.
