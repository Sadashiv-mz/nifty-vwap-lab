"""Download a fresh continuous futures series from FYERS without any local price inputs."""
import base64
import tkinter as tk
from tkinter import ttk
from urllib.parse import urlsplit
import json
import secrets
import sys
import time
import webbrowser
from datetime import datetime, date, time as wall_time, timedelta

from build import ROOT, OUTPUT, candle, build

CONNECTOR = ROOT.parent / "fyers-candle-body"
from fyers_history import IST, CredentialStore, fetch_active_futures_master, FyersClient, FyersError, parse_auth_input

DAY = timedelta(days=1)


def status(message):
    # Only fixed progress descriptions are written here. Never log callback URLs.
    (ROOT / "refresh-status.txt").write_text(
        f"{datetime.now(IST):%Y-%m-%d %H:%M IST}  {message}\n", encoding="utf8")
    print(message, flush=True)


def ranges(today, through):
    try:
        earliest = today.replace(year=today.year - 9)
    except ValueError:
        earliest = today.replace(year=today.year - 9, day=28)
    start = earliest
    while start <= through:
        stop = min(start + 89 * DAY, through)
        yield start, stop
        start = stop + DAY


def expired(token):
    if not token:
        return True
    try:
        segment = token.split('.')[1]
        expiry = json.loads(base64.urlsafe_b64decode(segment + '==='))['exp']
        return float(expiry) < time.time() + 60
    except (ValueError, IndexError, KeyError, TypeError):
        return False  # Let FYERS validate opaque tokens.


def check_redirect(text, redirect, state):
    address = urlsplit(text.strip())
    expected = urlsplit(redirect)
    if (address.scheme, address.netloc, address.path.rstrip('/')) != (expected.scheme, expected.netloc, expected.path.rstrip('/')):
        raise ValueError("Copy the full address from the FYERS redirect page.")
    code, returned = parse_auth_input(text.strip())
    if not returned or not returned.isascii() or not secrets.compare_digest(returned, state):
        raise ValueError("This link belongs to a different login. Use the newest FYERS tab.")
    return code


def prompt_redirect(redirect, state):
    window = tk.Tk()
    window.title("VWAP Lab | FYERS sign-in")
    window.resizable(False, False)
    frame = ttk.Frame(window, padding=22)
    frame.pack()
    ttk.Label(frame, text="Finish your FYERS sign-in", font=("Segoe UI", 15, "bold")).pack(anchor="w")
    ttk.Label(frame, text="On the new redirect page, press Ctrl+L and Ctrl+C.\nReturn here and click Paste URL. The address stays masked.").pack(anchor="w", pady=12)
    field = tk.StringVar()
    entry = ttk.Entry(frame, width=62, show="*", textvariable=field)
    entry.pack(fill="x")
    status = ttk.Label(frame, text="Waiting for the redirect URL…", wraplength=420)
    status.pack(anchor="w", pady=12)
    answer = []

    def validate(*args):
        submit.configure(state="disabled")
        try:
            check_redirect(field.get(), redirect, state)
        except (FyersError, ValueError) as exc:
            status.configure(text=str(exc) if isinstance(exc, ValueError) else "Copy the entire redirect URL including the authorization code.", foreground="#aa3929")
            return
        status.configure(text="URL received. Login matches. Click Download history.", foreground="#00745e")
        submit.configure(state="normal")

    def paste():
        try:
            field.set(window.clipboard_get().strip())
        except tk.TclError:
            status.configure(text="No text on the clipboard. Copy the browser address first.")

    def finish():
        if submit.instate(["!disabled"]):
            answer.append(check_redirect(field.get(), redirect, state))
            window.destroy()

    ttk.Button(frame, text="Paste URL", command=paste).pack(side="left")
    submit = ttk.Button(frame, text="Download history", command=finish, state="disabled")
    submit.pack(side="right")
    field.trace_add("write", validate)
    window.bind("<Return>", lambda event: finish())
    entry.focus_set()
    window.mainloop()
    if not answer:
        raise ValueError("Login cancelled.")
    return answer[0]


def login(creds):
    if not (creds.app_id and creds.secret_key and creds.redirect_uri):
        raise ValueError("Set up credentials.json as described in README.md first.")
    state = secrets.token_urlsafe(24)
    url = FyersClient.build_auth_url(creds.app_id, creds.redirect_uri, state)
    print("Sign in on FYERS in your browser. Copy the final redirected URL, even if the page cannot load.")
    if not webbrowser.open(url):
        print("Open this FYERS sign-in link locally:", url)
    status("Use the VWAP Lab sign-in window to paste the address.")
    code = prompt_redirect(creds.redirect_uri, state)
    status("Validating sign-in with FYERS.")
    return FyersClient.exchange_auth_code(creds.app_id, creds.secret_key, code)


def fetch(client, symbol, start, end):
    epoch = lambda d: int(datetime.combine(d, wall_time(), tzinfo=IST).timestamp())
    rows = client.history(symbol, "5", epoch(start), epoch(end + DAY) - 1)
    new = {}
    for ts, _, high, low, close, vol in rows:
        dt = datetime.fromtimestamp(ts, tz=IST)
        if start <= dt.date() <= end:
            key, v = candle(dt, high, low, close, vol)
            if key in new and v != new[key]:
                raise ValueError(f"Conflicting price rows on {key[0]}.")
            new[key] = v
    if new and not any(v[-1] for v in new.values()):
        raise ValueError("The result has no futures volume. Cache unchanged.")
    return new


def main():
    now = datetime.now(IST)
    today = now.date()
    through = today if now.hour >= 20 else today - DAY
    bars = {}
    windows = list(ranges(today, through))
    creds = CredentialStore(CONNECTOR / 'data').load()
    token = creds.access_token
    renewed = expired(token)
    if renewed:
        token = login(creds)
    api = FyersClient(creds.app_id, token)
    active = [contract for contract in fetch_active_futures_master() if contract.expiry >= today]
    if not active:
        raise ValueError("No active NIFTY future found in the FYERS symbol master.")
    symbol = active[0].symbol
    print(f"Using continuous 5-minute history for {symbol}. Last requested session: {through}.")
    empty = []
    for index, (start, end) in enumerate(windows, 1):
        status(f"Fetching request {index} of {len(windows)}.")
        try:
            chunk = fetch(api, symbol, start, end)
        except FyersError as err:
            if renewed or err.kind not in ('auth', 'auth_required', 'auth_failed'):
                raise
            renewed = True
            api = FyersClient(creds.app_id, login(creds))
            chunk = fetch(api, symbol, start, end)
        print(f"{start} through {end}: {len(chunk):,} candles")
        if not chunk:
            empty.append(f"{start} to {end}")
        bars.update(chunk)
        time.sleep(0.35)
    if not bars:
        raise ValueError("FYERS returned no candles. No new dashboard created.")
    stamp = datetime.now(IST).strftime("%d %b %Y %H:%M IST")
    detail = f"FYERS History only. {symbol}, continuous 5 min. Downloaded {stamp}. Requested {windows[0][0]} through {through}. No CSV data merged."
    if empty:
        detail += " Empty request periods: " + ", ".join(empty)
    build(bars, "FYERS API", detail)
    status(f"Download complete. {len(bars):,} candles.")
    webbrowser.open(OUTPUT.as_uri())


if __name__ == '__main__':
    try:
        main()
    except FyersError as err:
        stage = (ROOT / 'refresh-status.txt').read_text(encoding='utf8')[22:] if (ROOT / 'refresh-status.txt').exists() else 'startup'
        status(f"FYERS request failed ({err.kind}, HTTP {err.http_status}, code {err.code if isinstance(err.code,int) else '-'}). Stage: {stage.strip()[:65]}")
        sys.exit(1)
    except (OSError, ValueError, EOFError, KeyboardInterrupt) as err:
        status("Download stopped. Check the terminal for details.")
        print("Update stopped.", str(err) if isinstance(err, (OSError, ValueError)) else "")
        sys.exit(1)

