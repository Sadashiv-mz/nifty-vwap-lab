# Change history

## Initial dashboard

- Added first-cross short, morning, fixed target and end-of-day playbooks with adjustable direction, quantity, target, stop and round-trip cost.
- Added net P&L, drawdown, profit factor, Sharpe, streaks, win rate, equity curve, breakdowns, trade log and CSV exports.
- Added independent cross measurements with configurable adverse swings, both directions and separate controls for the target candle range and close.
- Reproduced the reference tables using the original dataset. Reference numbers are only test expectations.

## Chrome and data source changes

- Moved the unbuilt template into dashboard.html.in. Opening template.html redirects to the built page.
- Replaced incremental merging with a clean FYERS download. Each request covers at most 90 calendar days. Old candles are never mixed into an API run.
- Added source and date information to the dashboard. Empty API request windows are listed in the source details.

## Windows sign-in and portability

- Replaced hidden terminal input with a masked desktop field, Paste URL button and feedback for invalid or mismatched redirects.
- Bundled the history client and symbol parser. Existing local configuration remains supported.
- Added local download progress, authentication tests and repository exclusions for secrets and market data.
- Fixed FYERS callback parsing when the HTTP status parameter precedes the authorization code. Added a regression test.
