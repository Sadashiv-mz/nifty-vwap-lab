# Nifty VWAP Lab

A two-page local NIFTY futures research dashboard. See [change history](CHANGELOG.md).

![Backtest preview](backtest.png)

## First run on Windows

1. Install Python 3.12 with Tcl/Tk. From this folder run `python -m pip install -r requirements.txt`.
2. Copy `example-config.json` to `credentials.json` and fill in the FYERS app ID, secret and registered redirect URI. Existing installations can keep using the sibling fyers-candle-body/data/credentials.json file. Environment overrides are FYERS_APP_ID, FYERS_SECRET_KEY, FYERS_REDIRECT_URI and FYERS_ACCESS_TOKEN.
3. Run **Refresh FYERS.cmd**. Follow the sign-in steps below. A successful download builds the HTML file and opens it automatically.

Private credentials, redirected URLs, local archives, CSV exports and the generated HTML containing raw candles stay off GitHub. The source template, scripts, dashboard screenshots and tests are versioned. The included previews show the reference dataset.

## Existing installation

Open **Nifty VWAP Lab.html** directly in Edge or Chrome. It is a standalone offline dashboard with no installation, server, or broker sign-in needed to run the included history.

## Backtest

Choose a playbook, customize the parameters, and click **Run backtest**. The default uses the first VWAP cross of the day, short only, 60 pts target, 40 pts stop, 65 fixed units and ₹60 total round-trip cost. Units are a constant research assumption across all dates. The date picker sets the period and trading session on both pages. **Export CSV** saves the current run's underlying trades or cross events. Pending form changes apply when you run the calculation.

When the header says **Offline CSV**, the bundled file uses only the futures columns of nifty_5m_active_futures_with_spot.csv from Downloads. The original file is untouched. It covers 2,020 IST dates and 151,076 bars from 1 Nov 2018 to 24 Dec 2026. All recorded bars are included by default to match the guides, including special sessions and candles after 15:25. The regular session option filters to 09:15–15:25 bar starts. Data gaps are not interpolated. EOD uses the final available close.

VWAP uses cumulative HLC3 times volume divided by cumulative volume, reset daily. Entry occurs at the crossing candle close. Exit checks begin with the next candle, stop first on ties, exact level fills even on gaps. The morning rule uses 09:30–12:00 IST bar starts inclusive. First-cross filtering happens before time and direction filtering. Every-cross mode allows independent overlapping signals. Account capacity and margin are not simulated.

Net win rate includes profitable EOD exits. The separate target-hit rate reproduces the DOWN guide's definition. Profit factor and longest streaks use realized net results. Maximum drawdown measures the peak-to-trough change in closed net P&L from an initial zero. Sharpe uses daily net P&L at constant capital, zero risk-free rate, idle trading sessions included, sample standard deviation and √252 annualization.

## Cross analysis

![Cross analysis preview](analysis.png)

Change the target and adverse swing, then click **Run analysis**. Each signal is followed independently from the next bar to the first target touch or session end. Targets and swings use the original VWAP. A recross uses the moving VWAP at each close. Last-bar signals count as misses. A winner survives if the maximum opposing swing is at most the selected amount, including equality. These are descriptive counts, not stop-order fills. Filter the survival table with Both, Up or Down. CSV includes both sides.

The screenshot matches when the full target candle is included. Its high and low do not reveal which happened first. Exclude the target candle to see the lower estimate. The guide's 50-point clean/whipsawed counts match with the recross checkbox on. For 60 and 100 points, turn it off to reproduce that split. Total hits and swing counts are unaffected by this checkbox.

## Run a fresh FYERS backtest

1. Double-click **Refresh FYERS.cmd**. When prompted, complete the FYERS login in the browser.
2. In the newest redirect tab press **Ctrl+L**, then **Ctrl+C**. Switch to **VWAP Lab | FYERS sign-in** with Alt+Tab.
3. Click **Paste URL** or press Ctrl+V inside the field. Asterisks hide the address. Green confirmation means the redirect belongs to this login. Click **Download history**.
4. Watch the terminal or refresh-status.txt for progress. If a previous login is still open, use only the newest redirect. If the code expired, rerun the command. Never share the URL or a screenshot of the browser address.

The client reads login details locally. It does not persist new tokens or submit trades.

Each run starts with zero candles and requests the entire nine-year window in 90-day chunks using the nearest active NIFTY future with continuous history enabled. Today is excluded before 20:00 IST. Actual coverage depends on FYERS. Empty request periods appear in the data details. No cached price observations, past trades or benchmark results are used by the downloader.

A successful fetch writes fyers-only.csv.gz and rebuilds Nifty VWAP Lab.html. The page opens automatically. Look for **FYERS API** in the header and click it to inspect the contract, timestamp and coverage. Refresh an already open tab to load the new build. A failed request leaves the previous dashboard in place. The original futures.csv.gz is separate. The old template.html address now redirects to the finished dashboard.

[Official FYERS History API reference](https://support.fyers.in/portal/en/kb/articles/how-can-i-get-historical-data-for-a-symbol-over-a-specific-date-range-using-the-history-api)

## Development

- `python build.py` restores the Offline CSV version of the HTML from the original local cache, replacing the current HTML. On first build without a cache it reads the original file from Downloads.
- `node engine-test.cjs` checks the guides and synthetic price paths.
- `python -B -m unittest test_refresh` checks the download windows, candle validation and login state with mocks.
- `node browser-test.cjs` requires Playwright and Edge. Its benchmarks use the original coverage. It writes three preview PNG files.

Historical research only. The calculation does not model extra slippage, changing lot sizes or contract roll execution.


## Private GitHub backup

On the original PC, run **Publish GitHub.cmd** after signing in to GitHub CLI. It creates a private nifty-vwap-lab repository under the signed-in account on first publish and pushes committed changes from main. It stops on a different origin or public visibility. It never force-pushes. A fresh machine needs Git and GitHub CLI installed.

For later changes, review `git status` and `git diff`, stage the intended files with `git add`, review `git diff --cached`, then commit with `git commit -m "Describe the change"` and rerun the publisher. Keep credentials and screenshots of login pages out of commits.
