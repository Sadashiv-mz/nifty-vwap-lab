"""Exercise date boundaries and data integrity without a network call or credentials."""
import unittest
from datetime import date, datetime
from unittest.mock import Mock, patch
import refresh as r


class TestRefresh(unittest.TestCase):
    def test_windows(self):
        today = date(2026, 12, 30)
        windows = list(r.ranges(today, today-r.DAY))
        self.assertEqual(windows[0][0], date(2017, 12, 30))
        self.assertEqual(windows[-1][1], today-r.DAY)
        for a, b in windows:
            self.assertLess((b-a).days, 90)
        for left, right in zip(windows, windows[1:]):
            self.assertEqual(left[1]+r.DAY, right[0])

    def test_api_only(self):
        api_bars = {('2025-01-01', 555): (31, 20, 25, 200)}
        with patch.object(r, 'CredentialStore') as store, patch.object(r,'expired',return_value=False), \
             patch.object(r,'FyersClient'), patch.object(r,'fetch_active_futures_master',return_value=[Mock(expiry=date.max,symbol='TEST')]), \
             patch.object(r,'fetch',return_value=api_bars), patch.object(r,'build') as build, \
             patch.object(r.webbrowser,'open'), patch.object(r.time,'sleep'), patch.object(r,'status'), patch('builtins.print'):
            r.main()
            self.assertEqual(build.call_args.args[0],api_bars)
            self.assertEqual(build.call_args.args[1],'FYERS API')

    def test_fetch(self):
        start = date(2026, 12, 28)
        ts = int(datetime(2026, 12, 28, 9, 15, tzinfo=r.IST).timestamp())
        api = Mock()
        api.history.return_value = [[ts-86400, 30, 31, 20, 23, 100], [ts, 30, 31, 20, 25, 200]]
        self.assertEqual(r.fetch(api, 'NIFTY', start, start),
                         {('2026-12-28', 555): (31, 20, 25, 200)})
        api.history.return_value = [[ts, 20, 30, 10, 25, 0]]
        with self.assertRaises(ValueError):
            r.fetch(api, 'NIFTY', start, start)

    def test_login_state(self):
        url = 'https://example.test/?s=ok&code=200&auth_code=fake&state=good'
        self.assertEqual(r.check_redirect(url,'https://example.test','good'),'fake')
        with self.assertRaises(ValueError):
            r.check_redirect(url,'https://example.test','wrong')
        with self.assertRaises(ValueError):
            r.check_redirect(url,'https://wrong.test','good')


if __name__ == '__main__':
    unittest.main()

