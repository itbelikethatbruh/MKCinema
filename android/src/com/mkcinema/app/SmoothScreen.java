package com.mkcinema.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Build;
import android.os.PowerManager;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

/**
 * 1.19.4 Smooth screen, phones and tablets only (TVs keep TvExtras / PlayerActivity frame-rate matching, and nothing
 * here runs on a TV). Many phones let an app drop to 60 Hz whenever nobody is touching the screen, and some hold
 * every app they don't know at 60 Hz. With Smooth screen on, MKCinema asks for the screen's highest refresh rate at the
 * current resolution (90, 120, 144 Hz), so menus, rows, the Home banner and films stay at it. Battery Saver wins: the
 * request is dropped while it is on. Off (the default) leaves the choice to the phone.
 * Films in the MKCinema player: the page measures the film's frame rate and calls film(); the screen then runs at a
 * whole multiple of it (24 fps on a 60/120 Hz phone = 120 Hz), so pans don't judder. Phone panels switch rates without
 * a blank, unlike TVs over HDMI. fps 0 (the film closed) goes back to the Smooth screen choice.
 */
final class SmoothScreen {
    private SmoothScreen() {}

    static boolean tv(Context c) {
        UiModeManager ui = (UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE);
        return (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || c.getPackageManager().hasSystemFeature("android.software.leanback")
                || c.getPackageManager().hasSystemFeature("amazon.hardware.fire_tv");
    }

    static boolean on(Context c) { return c.getSharedPreferences("mk", Context.MODE_PRIVATE).getBoolean("hz", false); }

    @SuppressWarnings("deprecation")
    private static Display display(Activity a) { return a.getWindowManager().getDefaultDisplay(); }

    /** modes at the current resolution, or an empty list (API < 23 has no modes) */
    private static java.util.List<Display.Mode> modes(Activity a) {
        java.util.List<Display.Mode> out = new java.util.ArrayList<>();
        if (Build.VERSION.SDK_INT < 23) return out;
        try {
            Display d = display(a); Display.Mode cur = d.getMode();
            for (Display.Mode m : d.getSupportedModes())
                if (m.getPhysicalWidth() == cur.getPhysicalWidth() && m.getPhysicalHeight() == cur.getPhysicalHeight()) out.add(m);
        } catch (Exception ignored) { }
        return out;
    }

    /** the highest refresh rate at the current resolution (0 when unknown) */
    static float max(Activity a) {
        float best = 0; for (Display.Mode m : modes(a)) best = Math.max(best, m.getRefreshRate());
        return best;
    }

    private static Display.Mode top(Activity a) {
        Display.Mode best = null;
        for (Display.Mode m : modes(a)) if (best == null || m.getRefreshRate() > best.getRefreshRate()) best = m;
        return best;
    }

    private static boolean saver(Context c) {
        try { PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE); return pm != null && pm.isPowerSaveMode(); }
        catch (Exception e) { return false; }
    }

    /** 1.19.7: the page's WebView, so Android 15+ also hears a "high frame rate" vote from the view that draws. Some
        phones (adaptive refresh rate) let each view's own vote pull the drawing rate back to 60 even when the window
        asked for a 120 Hz mode. */
    private static java.lang.ref.WeakReference<View> view = new java.lang.ref.WeakReference<>(null);
    static void view(View v) { view = new java.lang.ref.WeakReference<>(v); }

    private static void ask(Activity a, int modeId) {
        Window w = a.getWindow(); WindowManager.LayoutParams lp = w.getAttributes();
        float rate = 0;
        if (modeId != 0) for (Display.Mode m : modes(a)) if (m.getModeId() == modeId) rate = m.getRefreshRate();
        // 1.19.7: preferredRefreshRate too (some phone makers' rate rules read it and ignore the mode id)
        if (lp.preferredDisplayModeId != modeId || lp.preferredRefreshRate != rate) { lp.preferredDisplayModeId = modeId; lp.preferredRefreshRate = rate; w.setAttributes(lp); }
        View v = view.get();
        if (v != null && Build.VERSION.SDK_INT >= 35) {
            boolean high = modeId != 0 && on(a) && !saver(a);
            try { v.setRequestedFrameRate(high ? View.REQUESTED_FRAME_RATE_CATEGORY_HIGH : View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT); } catch (Throwable ignored) { }
        }
    }

    /** 1.19.7: the rate the screen really runs at for this app right now (0 when unknown) and whether Battery Saver is on.
        Battery Saver (and the phone's own "Smooth display" / "Motion smoothness" setting at 60) cap every app at 60 Hz;
        no app can go past them, so the page says so instead of claiming 120. */
    @SuppressWarnings("deprecation")
    static float now(Activity a) { try { return display(a).getRefreshRate(); } catch (Exception e) { return 0; } }
    static boolean saverOn(Context c) { return saver(c); }

    /** the film's frame rate while the page plays one (0: no film), so refresh() can put it back */
    private static float filmFps = 0;

    /** 1.19.7: run the last request again: on return to the app and when Battery Saver turns on or off (it used to be
        read only when the app started, so turning Battery Saver off left the screen at 60 Hz until a restart) */
    static void refresh(Activity a) { if (filmFps > 0) film(a, filmFps); else apply0(a); }

    /** puts the window back to the Smooth screen choice: highest rate when on, the phone's own choice when off */
    static void apply(Activity a) { filmFps = 0; apply0(a); }

    private static void apply0(Activity a) {
        if (a == null || Build.VERSION.SDK_INT < 23 || tv(a)) return;
        Display.Mode m = on(a) && !saver(a) ? top(a) : null;
        ask(a, m == null ? 0 : m.getModeId());
    }

    static void set(Activity a, boolean v) {
        a.getSharedPreferences("mk", Context.MODE_PRIVATE).edit().putBoolean("hz", v).apply();
        apply(a);
    }

    /** a film of fps frames a second plays: run the screen at a whole multiple of it (lowest one, or the highest one with
        Smooth screen on). No multiple, or fps <= 0: back to the Smooth screen choice. */
    static void film(Activity a, float fps) {
        if (a == null || Build.VERSION.SDK_INT < 23 || tv(a)) return;
        filmFps = fps >= 20 && fps <= 70 ? fps : 0;
        if (fps < 20 || fps > 70 || saver(a)) { apply0(a); return; }
        final float want = Math.abs(fps - 24) < 0.6 ? 23.976f : fps;
        final boolean high = on(a);
        Display.Mode best = null;
        for (Display.Mode m : modes(a)) {
            float r = m.getRefreshRate() / want;
            if (Math.round(r) < 1 || Math.abs(r - Math.round(r)) >= 0.01f) continue;
            if (best == null || (high ? m.getRefreshRate() > best.getRefreshRate() : m.getRefreshRate() < best.getRefreshRate())) best = m;
        }
        if (best == null) { apply0(a); return; }
        ask(a, best.getModeId());
    }
}
