# Request filter lists

Every MKCinema app reads these at start-up and gives an empty answer to any request for a listed domain or one of
its subdomains: the app's page, everything inside it (players, addon pages, pictures, scripts), the Android player,
downloads, recordings and TV servers, and the companion server.

| File | What it is |
| --- | --- |
| `blocklist.txt` | The list the apps ship. Built by `tools/blocklist/update.py`; never edit it by hand. |
| `extra.txt` | MKCinema's own additions (pop-up and redirect ad networks, trackers). |
| `keep.txt` | Never blocked, whatever the lists say: MKCinema and its services, sign-in, title, subtitle, addon and debrid services, and everything the official YouTube, Twitch, Kick and Telegram players load. |

`blocklist.txt` includes [HaGeZi's DNS Blocklists](https://github.com/hagezi/dns-blocklists), Multi NORMAL,
licensed GPL-3.0 like MKCinema. To refresh it: `python3 tools/blocklist/update.py` (also writes the copies in
`windows/filter/`, which the Windows app embeds; CI checks the two match).

Keeping it fresh: the Android and Windows apps ask MKCinema's site for `/filter/blocklist.txt` (this file, published
with each web release) at most once a day and use it when it is a real MKCinema list, holds 50,000+ domains and is not
older than the one they have (`FilterUpdate.java`, `windows/filter/update.go`). `keep.txt` still wins. Mac and Linux
compile the list into WebKit rules when they are packaged, so theirs changes with an app update.

People turn it off and on in Settings › Data › Privacy › Block ads and pop-ups (the apps only), which also shows a count.

Turning it off for testing: `localStorage['mkc:guardOff'] = '1'` in the app's page (Android, Windows, Mac and Linux
apps), `MKC_NO_FILTER=1` for the companion server.
