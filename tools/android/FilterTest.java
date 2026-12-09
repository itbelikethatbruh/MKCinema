package com.mkcinema.app;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;

/** Tests the Android app's request filter (android/src/com/mkcinema/app/Filter.java) on any computer with Java:
    sh tools/android/filter-test.sh */
public class FilterTest {
    static int bad;
    static void is(boolean want, boolean got, String what) {
        if (want != got) { bad++; System.out.println("FAIL " + what + ": wanted " + want); } else System.out.println("ok   " + what);
    }
    /* 1.20.0 FilterUpdate: the saved list, the daily ask to the site (a local server here), and what is refused */
    static byte[] served; static String etag = "\"v2\""; static int asks;
    static void update(String listPath) throws Exception {
        byte[] real = java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(listPath));
        String text = new String(real, StandardCharsets.UTF_8), v = FilterUpdate.versionOf(new ByteArrayInputStream(real));
        is(true, !v.isEmpty(), "versionOf reads the list's version (" + v + ")");
        is(true, FilterUpdate.cmp("2026.1205.1502.31", "2026.1209.1.1") < 0 && FilterUpdate.cmp("2026.1209.1.1", "2026.1205.1502.31") > 0
            && FilterUpdate.cmp("2026.1205", "2026.1205") == 0 && FilterUpdate.cmp("", "1") < 0, "cmp orders versions by number");
        // a newer list from the site: same list plus one domain, version a day later
        String newer = text.replace("# version " + v, "# version 2099.1.1.1") + "\nnew-ad-network.example\n";
        com.sun.net.httpserver.HttpServer hs = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        hs.createContext("/filter/blocklist.txt", (x) -> {
            asks++;
            if (etag.equals(x.getRequestHeaders().getFirst("If-None-Match"))) { x.sendResponseHeaders(304, -1); x.close(); return; }
            x.getResponseHeaders().add("ETag", etag); x.sendResponseHeaders(200, served.length); x.getResponseBody().write(served); x.close();
        });
        hs.start();
        FilterUpdate.url = "http://127.0.0.1:" + hs.getAddress().getPort() + "/filter/blocklist.txt";
        java.io.File dir = java.nio.file.Files.createTempDirectory("mkcf").toFile();
        FilterUpdate.Source asset = () -> new ByteArrayInputStream(real);
        served = newer.getBytes(StandardCharsets.UTF_8);
        FilterUpdate.run(dir, asset);
        is(true, Filter.blocked("x.new-ad-network.example"), "first start: the newer list from the site is used");
        is(true, "2099.1.1.1".equals(FilterUpdate.version), "version says which list is in use (" + FilterUpdate.version + ")");
        is(true, new java.io.File(dir, "blocklist.txt").isFile(), "the newer list is saved");
        is(false, Filter.blocked("googleads.g.doubleclick.net"), "kept domains stay open with the site's list");
        int before = asks;
        FilterUpdate.run(dir, asset);
        is(true, asks == before, "second start the same day: the site is not asked again");
        is(true, Filter.blocked("x.new-ad-network.example"), "second start: the saved list is used, not the app's older one");
        new java.io.File(dir, "checked").setLastModified(System.currentTimeMillis() - 2 * FilterUpdate.DAY);
        before = asks; FilterUpdate.run(dir, asset);
        is(true, asks == before + 1 && Filter.blocked("x.new-ad-network.example"), "a day later: asked once, nothing new (304), saved list kept");
        // bad answers are refused and the list in use stays
        String[][] bad = { { "html", "<!doctype html><html>MKCinema</html>" }, { "short", "# MKCinema blocklist\n# version 2100.1.1.1\npopads.net\n" },
            { "older", text.replace("# version " + v, "# version 2000.1.1.1") } };
        for (String[] b : bad) {
            served = b[1].getBytes(StandardCharsets.UTF_8); etag = "\"" + b[0] + "\"";
            new java.io.File(dir, "checked").setLastModified(System.currentTimeMillis() - 2 * FilterUpdate.DAY);
            FilterUpdate.run(dir, asset);
            is(true, Filter.blocked("x.new-ad-network.example") && Filter.size() > FilterUpdate.MIN && "2099.1.1.1".equals(FilterUpdate.version), "refused (" + b[0] + "), the list in use stays");
        }
        // an app update with a newer list than the saved one: the app's own is used
        byte[] newest = text.replace("# version " + v, "# version 2200.1.1.1").getBytes(StandardCharsets.UTF_8);
        FilterUpdate.run(dir, () -> new ByteArrayInputStream(newest));
        is(true, !Filter.blocked("x.new-ad-network.example") && "2200.1.1.1".equals(FilterUpdate.version), "a newer app list wins over an older saved one");
        // offline: nothing breaks, the app's list is used
        hs.stop(0);
        java.io.File dir2 = java.nio.file.Files.createTempDirectory("mkcf").toFile();
        FilterUpdate.run(dir2, asset);
        is(true, Filter.size() > FilterUpdate.MIN && v.equals(FilterUpdate.version) && !new java.io.File(dir2, "checked").isFile(), "offline: the app's own list, asked again next start");
    }

    public static void main(String[] a) throws Exception {
        String list = "# note\n\n  popads.net  \n0.0.0.0 tracker.example\n*.wild.example\n.dot.example # trailing note\n"
            + "doubleclick.net\nads.youtube.com\ncdn.kick.com\nexample\nhttp://bad.example/path\n";
        int n = Filter.load(new ByteArrayInputStream(list.getBytes(StandardCharsets.UTF_8)));
        is(true, n == 7, "reads 7 usable lines (got " + n + ")");
        is(true, Filter.blocked("popads.net"), "listed domain");
        is(true, Filter.blocked("c1.popads.net"), "subdomain of a listed domain");
        is(true, Filter.blocked("A.B.POPADS.NET."), "case and trailing dot");
        is(false, Filter.blocked("notpopads.net"), "a name that only ends the same");
        is(true, Filter.blocked("x.tracker.example"), "hosts-file line");
        is(true, Filter.blocked("deep.wild.example"), "*. line");
        is(true, Filter.blocked("dot.example"), ". line with a note");
        is(false, Filter.blocked("example"), "a bare top-level name is never listed");
        is(false, Filter.blocked("googleads.g.doubleclick.net"), "kept: official players' parts stay, even when listed");
        is(false, Filter.blocked("ads.youtube.com"), "kept: youtube.com covers its subdomains");
        is(false, Filter.blocked("cdn.kick.com"), "kept: kick.com");
        is(false, Filter.blocked(null), "no host");
        is(false, Filter.blocked(""), "empty host");
        is(true, Filter.blockedUrl("https://c1.popads.net/x?y=1"), "blockedUrl: an address on a listed domain");
        is(false, Filter.blockedUrl("https://api.themoviedb.org/3"), "blockedUrl: an address elsewhere");
        is(false, Filter.blockedUrl("not a url"), "blockedUrl: not an address");
        boolean threw = false; try { Filter.check(new java.net.URL("https://x.popads.net/")); } catch (java.io.IOException e) { threw = true; }
        is(true, threw, "check: a connection to a listed domain is refused");
        if (a.length > 1) {
            java.util.Set<String> file = new java.util.TreeSet<>(), code = new java.util.TreeSet<>(java.util.Arrays.asList(Filter.KEEP));
            for (String l : java.nio.file.Files.readAllLines(java.nio.file.Paths.get(a[1]))) { String d = Filter.clean(l); if (d != null) file.add(d); }
            is(true, file.equals(code), "Filter.KEEP is the same as blocklist/keep.txt" + (file.equals(code) ? "" : ": file " + file + " code " + code));
        }
        if (a.length > 0) {
            Runtime rt = Runtime.getRuntime();
            for (int i = 0; i < 3; i++) { System.gc(); Thread.sleep(50); }
            long before = rt.totalMemory() - rt.freeMemory();
            int m = Filter.load(new FileInputStream(a[0]));
            for (int i = 0; i < 3; i++) { System.gc(); Thread.sleep(50); }
            long after = rt.totalMemory() - rt.freeMemory();
            System.out.println("     list: " + m + " domains, read in " + Filter.loadMs + " ms, kept in memory: about " + (m * 8 / 1024) + " KB (heap grew " + ((after - before) / 1024) + " KB)");
            is(true, m > 50, "the app's blocklist.txt reads (" + m + " domains)");
            long t0 = System.nanoTime(); int hitsN = 0;
            for (int i = 0; i < 100000; i++) if (Filter.blocked("img" + (i % 50) + ".cdn.some-film-site" + (i % 7) + ".com")) hitsN++;
            System.out.println("     100,000 lookups of a 4-part host: " + ((System.nanoTime() - t0) / 1000000) + " ms");
            String[] mustPlay = { "app.mkcinema.app", "mkcinema.pages.dev", "wogffhgdixgrayowewnf.supabase.co", "image.tmdb.org", "api.themoviedb.org",
                "www.youtube-nocookie.com", "rr1---sn-a.googlevideo.com", "i.ytimg.com", "googleads.g.doubleclick.net", "player.twitch.tv",
                "video-weaver.fra05.hls.ttvnw.net", "static-cdn.jtvnw.net", "player.kick.com", "kick.com", "telegram.org", "static.cloudflareinsights.com",
                "api.real-debrid.com", "api.alldebrid.com", "www.premiumize.me", "api.torbox.app", "opensubtitles-v3.strem.io", "v3-cinemeta.strem.io",
                "cdn.jsdelivr.net", "api.trakt.tv", "graphql.anilist.co" };
            for (String h : mustPlay) is(false, Filter.blocked(h), "never blocked: " + h);
            for (String h : Filter.KEEP) is(false, Filter.blocked(h), "kept: " + h);
            is(true, Filter.blocked("www.google-analytics.com"), "blocked: www.google-analytics.com");
            is(true, Filter.blocked("c.popads.net"), "blocked: c.popads.net");
        }
        if (a.length > 0) update(a[0]);
        System.out.println(bad == 0 ? "PASS" : bad + " FAILED");
        System.exit(bad == 0 ? 0 : 1);
    }
}
