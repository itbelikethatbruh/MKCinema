package filter

// Keeping the list fresh without an app update (Windows 1.8+; the same rules as the Android app's FilterUpdate.java).
// Ad and pop-up networks move to new domains every day, and the list built into the app only changed with a new
// version. Once a day at most the app asks MKCinema's own site (where the web app comes from, nothing else) for
// /filter/blocklist.txt, the same file as blocklist/blocklist.txt, published with each web release. Only a changed
// file is downloaded (If-None-Match). It is used only when it is a real MKCinema list (first line), holds at least
// MinDomains and is not older than the list in use ("# version" line). The keep list (keep.txt: MKCinema, sign-in,
// debrid, subtitles, the official YouTube, Twitch and Kick players) still wins over any list.

import (
	"bytes"
	"compress/gzip"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

const (
	head       = "# MKCinema blocklist"
	MinDomains = 50000
	maxBytes   = 16 << 20
	day        = 24 * time.Hour
)

var (
	// URL is where the list is asked for (tests point it at a local server).
	URL = "https://mkcinema.pages.dev/filter/blocklist.txt"
	version atomic.Pointer[string]
)

// Version is the "# version" of the list in use ("" when unknown).
func Version() string {
	if v := version.Load(); v != nil {
		return *v
	}
	return ""
}

func setVersion(v string) { version.Store(&v) }

func versionOf(b []byte) string {
	if len(b) > 2048 {
		b = b[:2048]
	}
	if !bytes.HasPrefix(b, []byte(head)) {
		return ""
	}
	i := bytes.Index(b, []byte("# version "))
	if i < 0 {
		return ""
	}
	b = b[i+10:]
	e := 0
	for e < len(b) && (b[e] == '.' || b[e] >= '0' && b[e] <= '9') {
		e++
	}
	return string(b[:e])
}

// cmpVersion orders "2026.1205.1502.31"-style versions part by part; "" is the oldest.
func cmpVersion(a, b string) int {
	var x, y []string
	if a != "" {
		x = strings.Split(a, ".")
	}
	if b != "" {
		y = strings.Split(b, ".")
	}
	for i := 0; i < len(x) || i < len(y); i++ {
		p, q := int64(-1), int64(-1)
		if i < len(x) {
			if n, err := strconv.ParseInt(x[i], 10, 64); err == nil {
				p = n
			}
		}
		if i < len(y) {
			if n, err := strconv.ParseInt(y[i], 10, 64); err == nil {
				q = n
			}
		}
		if p != q {
			if p < q {
				return -1
			}
			return 1
		}
	}
	return 0
}

// use swaps in list b when it is a usable list at least as new as the one in use.
func use(b []byte) error {
	v := versionOf(b)
	if v == "" {
		return errors.New("not an MKCinema list")
	}
	if cmpVersion(v, Version()) < 0 {
		return fmt.Errorf("older (%s) than the list in use (%s)", v, Version())
	}
	h := parse(b)
	if len(h) < MinDomains {
		return fmt.Errorf("only %d domains", len(h))
	}
	hashes.Store(&h)
	setVersion(v)
	return nil
}

// Refresh runs once at start, after Load, in its own goroutine: a newer list saved in dir is used, then (at most
// once a day) the site is asked for a newer one. Returns what happened, for the log.
func Refresh(dir string) string {
	Load()
	saved := filepath.Join(dir, "blocklist.txt")
	note := ""
	if b, err := os.ReadFile(saved); err == nil {
		if use(b) == nil {
			note = "using the saved list " + Version() + "; "
		}
	}
	stamp := filepath.Join(dir, "checked")
	if st, err := os.Stat(stamp); err == nil && time.Since(st.ModTime()) < day {
		return note + "asked the site less than a day ago"
	}
	r, ok := fetch(dir, saved)
	if ok {
		_ = os.MkdirAll(dir, 0o755)
		now := time.Now()
		if os.WriteFile(stamp, nil, 0o644) == nil {
			_ = os.Chtimes(stamp, now, now)
		}
	}
	return note + r
}

func fetch(dir, saved string) (string, bool) {
	req, err := http.NewRequest("GET", URL, nil)
	if err != nil {
		return err.Error(), false
	}
	tag := filepath.Join(dir, "etag")
	if _, err := os.Stat(saved); err == nil {
		if t, err := os.ReadFile(tag); err == nil && len(t) < 200 {
			req.Header.Set("If-None-Match", strings.TrimSpace(string(t)))
		}
	}
	c := &http.Client{Timeout: 45 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := c.Do(req)
	if err != nil {
		return "list update: " + err.Error(), false // offline: asked again at the next start
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusNotModified:
		return "list is up to date (" + Version() + ")", true
	case http.StatusOK:
	default:
		return "list update: HTTP " + res.Status, res.StatusCode == http.StatusNotFound
	}
	var body io.Reader = res.Body
	if strings.EqualFold(res.Header.Get("Content-Encoding"), "gzip") {
		z, err := gzip.NewReader(res.Body)
		if err != nil {
			return "list update: " + err.Error(), true
		}
		body = z
	}
	b, err := io.ReadAll(io.LimitReader(body, maxBytes+1))
	if err != nil {
		return "list update: " + err.Error(), false
	}
	if len(b) > maxBytes {
		return "list update: too big", true
	}
	if err := use(b); err != nil {
		return "list update: not used: " + err.Error(), true
	}
	if err := os.MkdirAll(dir, 0o755); err == nil {
		part := saved + ".part"
		if os.WriteFile(part, b, 0o644) == nil && os.Rename(part, saved) == nil {
			if et := res.Header.Get("ETag"); et != "" && len(et) < 200 {
				_ = os.WriteFile(tag, []byte(et), 0o644)
			}
		}
	}
	return fmt.Sprintf("new list %s: %d domains", Version(), Size()), true
}
