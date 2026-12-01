# V1.7.0 compatibility

V1.7.0 counts supported Hold'em hands on desktop Chrome when the source proves the opening, decisions, players and ordinary settlement. The ten statistics are Hands, VPIP, PFR, AF, 3Bet, F3B, CBet, FCB, WTSD and W$SD. Session, Career and analysis exports use the recorded populations and opportunities. Older records retain their original counters.

| Configuration | Scope and evidence |
| --- | --- |
| Standard no-ante, single-board Hold'em with ordinary blinds | Supported for qualified heads-up and multiway play. Genuine retained recordings cover ordinary play, all-ins and a split showdown. |
| Uniform regular ante | Supported when the opening proves all eligible players funded the same ante and the blind and action sequence is complete. Controlled checks cover whole units, integer cents and exact hundredths. The live 7–2 export includes accepted play with a positive ante setting. The export omits the details needed to reconstruct every debit or verify all ante formats. |
| 7–2 enabled with no identified payout | Conditional on complete ordinary action and settlement evidence. The null-ante opening can qualify with proved zero ante funding. Genuine capture and immediate terminal commits were observed in TEST with 7–2 enabled. Complete payout classification was outside that export's scope. |
| Separated 7–2 payout | Controlled replay only. It requires a separately observed and fully reconciled side transfer with an independently established ordinary settlement. Actual payout handling in genuine PokerNow play remains unverified. An ambiguous or combined result can cause the entire hand to be withheld. |
| Single-board splits, side pots and uncalled returns | Supported where membership, gross contested awards and returns can be distinguished. Arbitrary compound, incremental and mixed-board settlements remain unverified. |
| Straddles, missed or unusual blind posts, dead button, irregular or capped forced bets, bomb pots and multiple boards or runouts | Outside this release's supported scope, along with other poker variants and untested platforms. |

When the extension attaches mid-hand or loses a necessary source update, it may withhold the hand. A full replacement can remove the betting evidence needed to count a hand even if the connection shows no sequence gap. Unsupported openings, unresolved returns and ambiguous settlements can also be withheld. A subsequent qualified deal can resume counting. Saved Session and Career totals and CSV exports reflect accepted hands only.

On a 7–2-enabled table, a fully proved foldout can publish at the ordinary terminal. Potential showdowns wait for the next qualified consecutive deal because the extension must distinguish a contested poker award from a side payment before recording W$SD. A table pause can leave the hand pending. Closing, refreshing, disconnecting or replacing the source before the next qualified deal can leave it uncounted. Bounty income, profit and net winnings are outside these ten statistics.

Official desktop Chrome is the verified browser family. Current-site interoperability with every native panel layout, spoken screen-reader output and native Chrome popup zoom at 125% and 150% remain unverified. Capture rates on other tables and future PokerNow versions are unknown.
