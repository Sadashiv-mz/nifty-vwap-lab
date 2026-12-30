"""Minimal Fyers API v3 client (auth + historical candles)."""

from __future__ import annotations

import hashlib
import json
import re
import time
from datetime import date, datetime
from typing import Any
from urllib.parse import parse_qs, unquote, urlencode, urlparse

import requests

import csv
import io
import os
from types import SimpleNamespace
from datetime import timezone, timedelta
from pathlib import Path

DEFAULT_API_BASE = "https://api-t1.fyers.in/api/v3"
DEFAULT_DATA_BASE = "https://api-t1.fyers.in/data"
IST = timezone(timedelta(hours=5, minutes=30), name="IST")
ACTIVE_SYMBOL_MASTER_URL = "https://public.fyers.in/sym_details/NSE_FO.csv"
_MONTH_CODES = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()
FUTURES_SYMBOL_RE = re.compile(r"^NSE:NIFTY([0-9]{2})(" + "|".join(_MONTH_CODES) + r")FUT$")
FuturesContract = SimpleNamespace


class CredentialStore:
    """Read local config or environment overrides without persisting new tokens."""
    def __init__(self, fallback):
        self.path = Path(__file__).with_name("credentials.json")
        if not self.path.is_file():
            self.path = fallback / "credentials.json"

    def load(self):
        import json
        raw = json.loads(self.path.read_text(encoding="utf-8-sig")) if self.path.is_file() else {}
        values = {key: os.environ.get("FYERS_" + key.upper(), raw.get(key, "")).strip()
                  for key in ("app_id", "secret_key", "redirect_uri", "access_token")}
        return SimpleNamespace(**values)


AUTH_ERROR_CODES = {-8, -15, -16, -17}
RATE_LIMIT_CODES = {-429, "-429", -360, "-360"}
USER_AGENT = "vwap-lab/1.0"
DEFAULT_TIMEOUT = 15


class FyersError(Exception):
    """An error from Fyers or from talking to Fyers.

    kind is one of: input, auth_required, auth, auth_failed, rate_limit,
    network, server, api.
    """

    def __init__(self, message: str, code: Any = None, kind: str = "api", http_status: int | None = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.kind = kind
        self.http_status = http_status


def parse_auth_input(raw: str) -> tuple[str, str | None]:
    """Extract (auth_code, state) from a pasted auth code or redirected URL."""
    text = (raw or "").strip().strip('"').strip("'")
    if not text:
        raise FyersError("Paste the auth code or the full redirected URL.", kind="input")

    looks_like_url = bool(re.search(r"[?&](?:auth_code|code)=", text)) or text.startswith(("auth_code=", "code="))
    if looks_like_url:
        if re.search(r"[?&](?:s|status)=error(?:&|$)", text, flags=re.IGNORECASE):
            raise FyersError("Fyers login did not complete (the redirect reported an error). Try logging in again.", kind="auth_failed")
        # FYERS sends code=200 before auth_code. The status is never a login code.
        match = re.search(r"(?:^|[?&])auth_code=([^&#\s]+)", text)
        if not match:
            raise FyersError("No auth_code was found in that URL. Copy the full URL you were redirected to and try again.", kind="input")
        state_match = re.search(r"[?&]state=([^&#\s]+)", text)
        code = unquote(match.group(1)).strip()
        state = unquote(state_match.group(1)).strip() if state_match else None
        if not code:
            raise FyersError("The auth code in that URL is empty. Please log in again.", kind="input")
        return code, state

    if "?" in text or "&" in text:
        raise FyersError(
            "That doesn't look like an auth code or a Fyers redirect URL. Paste only the auth_code or the full URL from the address bar.",
            kind="input",
        )
    if any(ch.isspace() for ch in text):
        raise FyersError("The auth code should not contain spaces. Paste it again without extra text.", kind="input")
    return text, None


def _safe_json(response: requests.Response) -> Any:
    try:
        return response.json()
    except ValueError:
        return None


def _snippet(response: requests.Response, limit: int = 180) -> str:
    try:
        text = " ".join(response.text.split())
    except Exception:
        return ""
    return text[:limit]


def _error_detail(data: dict) -> str:
    """Combine Fyers' message with field-level details from data.data."""
    message = str(data.get("message") or data.get("error") or "").strip()
    extra = data.get("data")
    parts: list[str] = []
    if isinstance(extra, dict):
        for key, value in extra.items():
            text = str(value).strip() if value is not None else ""
            if text:
                parts.append(f"{key}: {text}")
    elif isinstance(extra, str) and extra.strip():
        parts.append(extra.strip())
    if parts:
        joined = "; ".join(parts)
        return f"{message} ({joined})" if message else joined
    return message


def _error_from_response(response: requests.Response, context: str) -> FyersError | None:
    """Translate a non-success HTTP response or non-ok Fyers payload into FyersError."""
    data = _safe_json(response)
    detail = ""
    code: Any = None
    state = ""
    if isinstance(data, dict):
        detail = _error_detail(data)
        code = data.get("code")
        state = str(data.get("s") or "").strip().lower()
    status = response.status_code

    # Fyers sometimes reports the Standard plan's daily expired-F&O cap as
    # HTTP 422 / code -50 with the explanation inside data.resolution.
    lowered = detail.lower()
    plan_limit = "plan limit" in lowered or "requests/day" in lowered or (
        "standard plan" in lowered and "limit" in lowered
    )
    if status == 429 or code in RATE_LIMIT_CODES or plan_limit:
        msg = detail or "Fyers rate limit reached. Wait a minute, then try again."
        return FyersError(msg, code=code if code is not None else -429, kind="rate_limit", http_status=status)
    if status in (401, 403) or (code in AUTH_ERROR_CODES and state != "ok"):
        msg = "Fyers session is invalid or has expired. Please reconnect your Fyers account."
        if detail:
            msg += f" ({detail})"
        return FyersError(msg, code=code, kind="auth", http_status=status)
    if status >= 500:
        msg = detail or f"Fyers is having trouble right now (HTTP {status}). Try again in a moment."
        return FyersError(msg, code=code, kind="server", http_status=status)
    if state and state != "ok":
        msg = detail or f"Fyers could not return {context} (code {code})."
        return FyersError(msg, code=code, kind="api", http_status=status)
    if status >= 400:
        msg = detail or _snippet(response) or f"Fyers rejected the request (HTTP {status})."
        return FyersError(msg, code=code, kind="api", http_status=status)
    return None


class FyersClient:
    """Thin wrapper around Fyers API v3 endpoints used by this app."""

    def __init__(
        self,
        app_id: str,
        access_token: str = "",
        api_base: str | None = None,
        data_base: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
        session: requests.Session | None = None,
    ):
        self.app_id = (app_id or "").strip()
        self.access_token = (access_token or "").strip()
        self.api_base = (api_base or DEFAULT_API_BASE).rstrip("/")
        self.data_base = (data_base or DEFAULT_DATA_BASE).rstrip("/")
        self.timeout = timeout
        self.session = session or requests.Session()

    # ------------------------------------------------------------------ auth
    @staticmethod
    def build_auth_url(app_id: str, redirect_uri: str, state: str, api_base: str | None = None) -> str:
        base = (api_base or DEFAULT_API_BASE).rstrip("/")
        params = {
            "client_id": (app_id or "").strip(),
            "redirect_uri": (redirect_uri or "").strip(),
            "response_type": "code",
            "state": state,
        }
        return f"{base}/generate-authcode?{urlencode(params)}"

    @staticmethod
    def exchange_auth_code(
        app_id: str,
        secret_key: str,
        auth_code: str,
        api_base: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
        session: requests.Session | None = None,
    ) -> str:
        """Exchange an auth code for an access token. Returns the access token."""
        base = (api_base or DEFAULT_API_BASE).rstrip("/")
        app_id = (app_id or "").strip()
        secret_key = (secret_key or "").strip()
        auth_code = (auth_code or "").strip()
        if not app_id or not secret_key:
            raise FyersError("App ID and secret key are required to log in.", kind="input")
        if not auth_code:
            raise FyersError("Paste the auth code or the full redirected URL.", kind="input")

        app_id_hash = hashlib.sha256(f"{app_id}:{secret_key}".encode("utf-8")).hexdigest()
        payload = {"grant_type": "authorization_code", "appIdHash": app_id_hash, "code": auth_code}
        http = session or requests.Session()
        try:
            response = http.post(
                f"{base}/validate-authcode",
                json=payload,
                headers={"Accept": "application/json", "User-Agent": USER_AGENT},
                timeout=timeout,
            )
        except requests.RequestException:
            raise FyersError("Could not reach Fyers to finish login. Check your internet connection and try again.", kind="network")

        data = _safe_json(response)
        err = _error_from_response(response, "an access token")
        if err:
            if err.kind == "auth":
                # During login, auth-coded errors almost always mean a bad/expired auth code.
                detail = ""
                if isinstance(data, dict):
                    detail = str(data.get("message") or "").strip()
                msg = "Fyers rejected that auth code. Generate a fresh login link, log in again, and paste the new auth code."
                if detail:
                    msg += f" ({detail})"
                raise FyersError(msg, code=err.code, kind="auth_failed", http_status=err.http_status)
            raise err
        if not isinstance(data, dict) or str(data.get("s", "")).lower() != "ok" or not data.get("access_token"):
            detail = data.get("message") if isinstance(data, dict) else ""
            msg = str(detail or "").strip() or "Fyers did not return an access token. Generate a fresh login link and try again."
            raise FyersError(msg, kind="auth_failed")
        return str(data["access_token"]).strip()

    # --------------------------------------------------------------- helpers
    def _auth_headers(self) -> dict[str, str]:
        return {
            "Authorization": f"{self.app_id}:{self.access_token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
            "version": "3",
        }

    def _get(self, url: str, params: dict | None, context: str, retries: int = 1) -> dict:
        if not self.app_id or not self.access_token:
            raise FyersError("Connect your Fyers account first.", kind="auth_required")
        attempt = 0
        while True:
            try:
                response = self.session.get(url, params=params, headers=self._auth_headers(), timeout=self.timeout)
            except requests.RequestException:
                if attempt < retries:
                    attempt += 1
                    time.sleep(0.5)
                    continue
                raise FyersError("Could not reach Fyers. Check your internet connection and try again.", kind="network")

            data = _safe_json(response)
            if response.status_code < 400 and isinstance(data, dict):
                state = str(data.get("s", "")).lower()
                if state == "ok":
                    return data
                if state in ("no_data", "no_data_available"):
                    # Keep response metadata (for example columns) while treating an
                    # empty result like a successful response with no candles.
                    normalized = dict(data)
                    normalized["s"] = "ok"
                    if "candles" not in normalized:
                        normalized["candles"] = []
                    return normalized
            err = _error_from_response(response, context)
            if err is None:
                err = FyersError(f"Unexpected response from Fyers while fetching {context}.", kind="api", http_status=response.status_code)

            if err.kind == "server" and attempt < retries:
                attempt += 1
                time.sleep(0.5)
                continue
            raise err

    # --------------------------------------------------------------- methods
    def history(
        self,
        symbol: str,
        resolution: str,
        range_from: int,
        range_to: int,
        *,
        include_oi: bool = False,
    ) -> list[list[float | None]]:
        """Fetch active-contract history.

        Returns rows of [epoch, open, high, low, close, volume]. When include_oi
        is True, ``oi_flag=1`` is sent and a seventh ``open_interest`` value
        (or None if Fyers omitted it) is appended to each row.
        """
        params = {
            "symbol": symbol,
            "resolution": resolution,
            "date_format": "0",
            "range_from": str(int(range_from)),
            "range_to": str(int(range_to)),
            "cont_flag": "1",
        }
        if include_oi:
            params["oi_flag"] = "1"
        data = self._get(f"{self.data_base}/history", params, "historical candles")
        return _parse_history_rows(data, include_oi=include_oi)

def _optional_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _parse_history_rows(data: dict, *, include_oi: bool = False) -> list[list[float | None]]:
    """Parse Fyers candle rows, reading open_interest by column name when present."""
    candles = data.get("candles")
    if candles is None:
        return []
    if not isinstance(candles, list):
        raise FyersError("Fyers returned historical data in an unexpected format.", kind="api")

    oi_index = 6 if include_oi else None
    columns = data.get("columns")
    if include_oi and isinstance(columns, list):
        for idx, name in enumerate(columns):
            if str(name).strip().lower() == "open_interest":
                oi_index = idx
                break

    rows: list[list[float | None]] = []
    for row in candles:
        if not isinstance(row, (list, tuple)) or len(row) < 6:
            continue
        try:
            core: list[float | None] = [
                int(float(row[0])),
                float(row[1]),
                float(row[2]),
                float(row[3]),
                float(row[4]),
                float(row[5]),
            ]
        except (TypeError, ValueError):
            continue
        if include_oi:
            oi = _optional_float(row[oi_index]) if oi_index is not None and len(row) > oi_index else None
            core.append(oi)
        rows.append(core)
    return rows


def parse_active_futures_master(text: str) -> list[FuturesContract]:
    """Parse NIFTY monthly futures from the public Fyers NSE_FO symbol master."""
    contracts: dict[str, FuturesContract] = {}
    for row in csv.reader(io.StringIO(text)):
        if len(row) <= 13:
            continue
        symbol = row[9].strip().upper()
        match = FUTURES_SYMBOL_RE.match(symbol)
        if not match:
            continue
        if row[13].strip().upper() != "NIFTY":
            continue
        try:
            expiry = datetime.fromtimestamp(int(float(row[8])), tz=IST).date()
        except (TypeError, ValueError, OverflowError, OSError):
            continue
        # Guard against a shifted/renamed column layout: symbol and expiry must agree.
        if match.group(2) != _MONTH_CODES[expiry.month - 1] or int(match.group(1)) != expiry.year % 100:
            continue
        contracts[symbol] = FuturesContract(symbol=symbol, expiry=expiry, source="active")
    return sorted(contracts.values(), key=lambda c: (c.expiry, c.symbol))


def fetch_active_futures_master(
    session: requests.Session | None = None,
    url: str = ACTIVE_SYMBOL_MASTER_URL,
    timeout: float = 30.0,
) -> list[FuturesContract]:
    """Download and parse the public NSE F&O symbol master."""
    http = session or requests.Session()
    try:
        response = http.get(url, timeout=timeout, headers={"User-Agent": "vwap-lab/1.0"})
    except requests.RequestException as exc:
        raise FyersError(
            "Could not download the NSE F&O symbol master. Check your internet connection and try again.",
            kind="network",
        ) from exc
    if response.status_code >= 400:
        raise FyersError(
            f"The NSE F&O symbol master returned HTTP {response.status_code}.",
            kind="server" if response.status_code >= 500 else "api",
            http_status=response.status_code,
        )
    contracts = parse_active_futures_master(response.text)
    if not contracts:
        raise FyersError("The NSE F&O symbol master did not contain any NIFTY futures contracts.", kind="api")
    return contracts
