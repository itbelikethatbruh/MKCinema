package com.mkcinema.app;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** 1.20.0: keeps the request filter's list fresh without an app update. Ad and pop-up networks move to new domains
    every day; the list in the app (assets/blocklist.txt) only changed with a new version.

    Once a day at most, the app asks MKCinema's own site (the same place the web app comes from, nothing else) for
    /filter/blocklist.txt, the same file as blocklist/blocklist.txt in the repo, published with each web release. Only
    a changed file is downloaded (If-None-Match). It is used only when it is a real MKCinema list (first line), holds
    at least MIN domains and is not older than the list already in use (its "# version" line). The kept domains
    (Filter.KEEP: MKCinema, sign-in, debrid, subtitles, the official YouTube, Twitch and Kick players) are never
    blocked whatever any list says, so a list from the site can't break them.

    Plain Java (no Android classes), so tools/android/FilterTest.java can test it. */
final class FilterUpdate {
    private FilterUpdate() { }

    static final String URL_LIST = "https://" + "mkcinema.pages.dev" + "/filter/blocklist.txt";
    /** where the list is asked for (tools/android/FilterTest.java points it at a local server) */
    static String url = URL_LIST;
    static final String HEAD = "# MKCinema blocklist";
    static final int MIN = 50000;
    static final long MAX_BYTES = 16L << 20, DAY = 24L * 3600 * 1000;
    /** the "# version" of the list in use ("" when unknown) */
    static volatile String version = "";

    /** "2026.1205.1502.31" from the list's first lines, or "" */
    static String versionOf(InputStream in) throws IOException {
        byte[] b = new byte[2048]; int n = 0;
        try (InputStream s = in) { for (int r; n < b.length && (r = s.read(b, n, b.length - n)) > 0; ) n += r; }
        String t = new String(b, 0, n, StandardCharsets.UTF_8);
        if (!t.startsWith(HEAD)) return "";
        int i = t.indexOf("# version ");
        if (i < 0) return "";
        int e = i + 10; while (e < t.length() && (Character.isDigit(t.charAt(e)) || t.charAt(e) == '.')) e++;
        return t.substring(i + 10, e);
    }

    /** compares "2026.1205.1502.31"-style versions part by part (numbers), "" is the oldest */
    static int cmp(String a, String b) {
        String[] x = a.isEmpty() ? new String[0] : a.split("\\."), y = b.isEmpty() ? new String[0] : b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long p = i < x.length ? num(x[i]) : -1, q = i < y.length ? num(y[i]) : -1;
            if (p != q) return p < q ? -1 : 1;
        }
        return 0;
    }
    static long num(String s) { try { return Long.parseLong(s); } catch (Exception e) { return -1; } }

    interface Source { InputStream open() throws IOException; }

    /** At start, off the main thread: reads the saved list when it is newer than the app's own (asset), else the
        app's own; then (at most once a day) asks the site for a newer one. dir = the app's private folder for it.
        Never throws. */
    static void run(File dir, Source asset) {
        try {
            File saved = new File(dir, "blocklist.txt");
            String mine = "";
            try { mine = versionOf(asset.open()); } catch (IOException e) { /* no version line */ }
            version = mine;
            boolean used = saved.isFile() && useIfNewer(saved);
            if (!used) { int n = Filter.load(asset.open()); version = mine; android(n + " blocked domains, read in " + Filter.loadMs + " ms"); }
            else android("using the saved list " + version + ": " + Filter.size() + " domains, read in " + Filter.loadMs + " ms");
        } catch (Throwable e) { android("no list: " + e); }
        try {
            File saved = new File(dir, "blocklist.txt");
            File stamp = new File(dir, "checked");
            if (System.currentTimeMillis() - stamp.lastModified() < DAY && stamp.isFile()) return;
            if (!fetch(dir, saved)) return; // offline or the site is down: asked again at the next start
            if (!stamp.isFile()) new FileOutputStream(stamp).close();
            stamp.setLastModified(System.currentTimeMillis());
        } catch (Throwable e) { android("list update: " + e); }
    }

    /** reads file into the filter when it is a usable list at least as new as the one in use */
    static boolean useIfNewer(File f) throws IOException {
        String v = versionOf(new FileInputStream(f));
        if (v.isEmpty() || cmp(v, version) < 0) return false;
        int n = Filter.loadChecked(new FileInputStream(f), MIN);
        if (n < MIN) return false;
        version = v;
        return true;
    }

    /** true when the site answered (a new list, or none newer) */
    static boolean fetch(File dir, File saved) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) return false;
        File tag = new File(dir, "etag"), part = new File(dir, "blocklist.part");
        HttpURLConnection c = (HttpURLConnection) Filter.check(new URL(url)).openConnection();
        try {
            c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept-Encoding", "gzip");
            if (saved.isFile() && tag.isFile()) c.setRequestProperty("If-None-Match", read(tag));
            int code = c.getResponseCode();
            if (code == 304) { android("list is up to date (" + version + ")"); return true; }
            if (code != 200) { android("list update: HTTP " + code); return code == 404; }
            InputStream in = c.getInputStream();
            if ("gzip".equalsIgnoreCase(c.getContentEncoding())) in = new java.util.zip.GZIPInputStream(in);
            long total = 0;
            try (InputStream s = in; OutputStream o = new FileOutputStream(part)) {
                byte[] b = new byte[1 << 16];
                for (int r; (r = s.read(b)) > 0; ) { total += r; if (total > MAX_BYTES) throw new IOException("list too big"); o.write(b, 0, r); }
            }
            String was = version;
            if (!useIfNewer(part)) { android("list update: not used (" + versionOf(new FileInputStream(part)) + " vs " + was + ")"); part.delete(); return true; }
            if (!part.renameTo(saved)) { saved.delete(); if (!part.renameTo(saved)) return true; }
            String et = c.getHeaderField("ETag");
            if (et != null && et.length() < 200) try (OutputStream o = new FileOutputStream(tag)) { o.write(et.getBytes(StandardCharsets.UTF_8)); }
            android("new list " + version + ": " + Filter.size() + " domains");
            return true;
        } finally { c.disconnect(); }
    }

    static String read(File f) throws IOException {
        byte[] b = new byte[(int) Math.min(f.length(), 512)]; int n = 0;
        try (InputStream s = new FileInputStream(f)) { for (int r; n < b.length && (r = s.read(b, n, b.length - n)) > 0; ) n += r; }
        return new String(b, 0, n, StandardCharsets.UTF_8).trim();
    }

    static void android(String m) {
        try { Class.forName("android.util.Log").getMethod("i", String.class, String.class).invoke(null, "MKCFilter", m); }
        catch (Throwable e) { System.out.println("MKCFilter " + m); }
    }
}
