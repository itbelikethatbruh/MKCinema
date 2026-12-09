package filter

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestList(t *testing.T) {
	var m0, m1 runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&m0)
	n := Load()
	runtime.GC()
	runtime.ReadMemStats(&m1)
	t.Logf("%d domains, read in %v, heap %d KB", n, LoadTime, (int64(m1.HeapAlloc)-int64(m0.HeapAlloc))/1024)
	if n < 100000 {
		t.Fatalf("only %d domains", n)
	}
	for _, h := range []string{"popads.net", "c1.popads.net", "WWW.Google-Analytics.com.", "www.googletagmanager.com"} {
		if !Blocked(h) {
			t.Errorf("%s should be blocked", h)
		}
	}
	never := []string{"app.mkcinema.app", "mkcinema.pages.dev", "wogffhgdixgrayowewnf.supabase.co", "image.tmdb.org",
		"www.youtube-nocookie.com", "rr1---sn-a.googlevideo.com", "googleads.g.doubleclick.net", "player.twitch.tv",
		"usher.ttvnw.net", "player.kick.com", "telegram.org", "static.cloudflareinsights.com", "api.real-debrid.com",
		"opensubtitles-v3.strem.io", "cdn.jsdelivr.net", "api.trakt.tv", "graphql.anilist.co", "com", "", "notpopads.net"}
	for _, h := range never {
		if Blocked(h) {
			t.Errorf("%q must never be blocked", h)
		}
	}
	if !BlockedURL("https://c.popads.net/x") || BlockedURL("https://api.themoviedb.org/3") || BlockedURL("mailto:a@popads.net") {
		t.Error("BlockedURL")
	}
	if !Kept("x.y.youtube.com") || Kept("popads.net") {
		t.Error("Kept")
	}
}

func TestLines(t *testing.T) {
	h := parse([]byte("# note\n\n  popads.net  \n0.0.0.0 tracker.example\n*.wild.example\n.dot.example # x\nexample\nhttp://bad.example/p\n"))
	if len(h) != 4 {
		t.Fatalf("got %d hashes, want 4", len(h))
	}
	if lineHash([]byte("Popads.NET")) != hash("popads.net") {
		t.Error("case")
	}
}

func TestBlockedIn(t *testing.T) {
	if BlockedIn(`{"url":"https://a.popads.net/f.mkv","subs":[{"url":"https://x.org/s.srt"}]}`) == "" ||
		BlockedIn(`{"url":"https://dl.real-debrid.com/f.mkv"}`) != "" || BlockedIn("https://c.popads.net/") == "" {
		t.Error("BlockedIn")
	}
}

// Refresh: the saved list, the daily ask to the site (a local server here), and what is refused.
func TestRefresh(t *testing.T) {
	Load()
	v0 := Version()
	if v0 == "" {
		t.Fatal("the built-in list has no version line")
	}
	newer := append(bytes.Replace(listText, []byte("# version "+v0), []byte("# version 2099.1.1.1"), 1), []byte("\nnew-ad-network.example\n")...)
	served, etag, asks := newer, `"v2"`, 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asks++
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", etag)
		w.Write(served)
	}))
	defer srv.Close()
	URL = srv.URL + "/filter/blocklist.txt"
	dir := t.TempDir()
	t.Log(Refresh(dir))
	if !Blocked("x.new-ad-network.example") || Version() != "2099.1.1.1" || Blocked("googleads.g.doubleclick.net") {
		t.Fatal("first start: the newer list from the site should be used, kept domains still open")
	}
	n := asks
	t.Log(Refresh(dir))
	if asks != n {
		t.Error("asked the site twice in a day")
	}
	old := time.Now().Add(-48 * time.Hour)
	os.Chtimes(filepath.Join(dir, "checked"), old, old)
	t.Log(Refresh(dir))
	if asks != n+1 || !Blocked("x.new-ad-network.example") {
		t.Error("a day later: one ask, 304, saved list kept")
	}
	for name, b := range map[string][]byte{"html": []byte("<!doctype html><html></html>"), "short": []byte("# MKCinema blocklist\n# version 2100.1.1.1\npopads.net\n"),
		"older": bytes.Replace(listText, []byte("# version "+v0), []byte("# version 2000.1.1.1"), 1)} {
		served, etag = b, `"`+name+`"`
		os.Chtimes(filepath.Join(dir, "checked"), old, old)
		t.Log(Refresh(dir))
		if !Blocked("x.new-ad-network.example") || Version() != "2099.1.1.1" || Size() < MinDomains {
			t.Errorf("%s: should be refused, the list in use kept", name)
		}
	}
	if cmpVersion("2026.1205.1502.31", "2026.1209.1.1") >= 0 || cmpVersion("", "1") >= 0 || cmpVersion("1.2", "1.2") != 0 {
		t.Error("cmpVersion")
	}
}
