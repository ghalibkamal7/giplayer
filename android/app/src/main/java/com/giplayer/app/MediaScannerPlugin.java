package com.giplayer.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.media.ThumbnailUtils;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Log;
import android.util.Size;
import android.view.Gravity;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.OptIn;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackGroup;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.text.Cue;
import androidx.media3.common.text.CueGroup;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.extractor.DefaultExtractorsFactory;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "MediaScanner")
public class MediaScannerPlugin extends Plugin {

    private static class TrackEntry {
        final TrackGroup group;
        final int trackIndex;
        final String language;
        final String label;
        final boolean selected;

        TrackEntry(TrackGroup group, int trackIndex, String language, String label, boolean selected) {
            this.group = group;
            this.trackIndex = trackIndex;
            this.language = language;
            this.label = label;
            this.selected = selected;
        }
    }

    private final ExecutorService thumbExecutor = Executors.newFixedThreadPool(2);

    private FrameLayout surfaceContainer;
    private SurfaceView surfaceView;
    private ExoPlayer exoPlayer;
    private PluginCall pendingPlayCall;
    private long playSessionId = 0;
    private long lastSeekTargetMs = -1;
    private long lastSeekTimestampMs = 0;
    private String currentAspectMode = "fit";
    private int videoWidth = 0;
    private int videoHeight = 0;
    private final List<TrackEntry> audioTrackEntries = new ArrayList<>();
    private final List<TrackEntry> subtitleTrackEntries = new ArrayList<>();

    @PluginMethod
    public void hasAllFilesPermission(PluginCall call) {
        boolean granted;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            granted = Environment.isExternalStorageManager();
        } else {
            granted = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.READ_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED;
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestAllFilesPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (!Environment.isExternalStorageManager()) {
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                    intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                    getActivity().startActivity(intent);
                } catch (Exception e) {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                    getActivity().startActivity(intent);
                }
            }
            JSObject ret = new JSObject();
            ret.put("granted", Environment.isExternalStorageManager());
            call.resolve(ret);
        } else {
            ActivityCompat.requestPermissions(
                getActivity(),
                new String[]{Manifest.permission.READ_EXTERNAL_STORAGE},
                1001
            );
            JSObject ret = new JSObject();
            ret.put("granted", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void scanVideos(PluginCall call) {
        JSArray videos = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
        String[] projection = {
            MediaStore.Video.Media.DISPLAY_NAME,
            MediaStore.Video.Media.DATA,
            MediaStore.Video.Media.BUCKET_DISPLAY_NAME,
            MediaStore.Video.Media.DATE_MODIFIED,
            MediaStore.Video.Media.SIZE
        };
        String sortOrder = MediaStore.Video.Media.DATE_MODIFIED + " DESC";

        try (Cursor cursor = resolver.query(uri, projection, null, null, sortOrder)) {
            if (cursor != null) {
                int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME);
                int dataCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATA);
                int bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.BUCKET_DISPLAY_NAME);
                int dateCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_MODIFIED);
                int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.SIZE);

                while (cursor.moveToNext()) {
                    String path = cursor.getString(dataCol);
                    if (path == null) continue;
                    File file = new File(path);
                    if (!file.exists()) continue;

                    JSObject item = new JSObject();
                    item.put("name", cursor.getString(nameCol));
                    item.put("path", path);
                    String folder = cursor.getString(bucketCol);
                    if (folder == null && file.getParentFile() != null) {
                        folder = file.getParentFile().getName();
                    }
                    item.put("folderName", folder != null ? folder : "Internal Storage");
                    item.put("lastModified", cursor.getLong(dateCol) * 1000L);
                    item.put("size", cursor.getLong(sizeCol));
                    File thumbFile = getThumbnailCacheFile(path);
                    if (thumbFile != null && thumbFile.exists() && thumbFile.length() > 0) {
                        item.put("thumbnailPath", thumbFile.getAbsolutePath());
                    }
                    videos.put(item);
                }
            }
        } catch (Exception e) {
            call.reject("Failed to scan videos: " + e.getMessage());
            return;
        }

        JSObject ret = new JSObject();
        ret.put("videos", videos);
        call.resolve(ret);
    }

    private File getThumbnailCacheFile(String path) {
        if (path == null || getContext() == null) return null;
        try {
            File dir = new File(getContext().getCacheDir(), "thumbs");
            if (!dir.exists()) dir.mkdirs();
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(path.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return new File(dir, sb.toString() + ".jpg");
        } catch (Exception e) {
            return null;
        }
    }

    private String generateAndCacheThumbnail(String path) {
        File cacheFile = getThumbnailCacheFile(path);
        if (cacheFile == null) return null;
        if (cacheFile.exists() && cacheFile.length() > 0) {
            return cacheFile.getAbsolutePath();
        }

        Bitmap bmp = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                bmp = ThumbnailUtils.createVideoThumbnail(new File(path), new Size(320, 180), null);
            } else {
                bmp = ThumbnailUtils.createVideoThumbnail(path, MediaStore.Images.Thumbnails.MINI_KIND);
            }
        } catch (Exception ignored) {}

        if (bmp == null) {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(path);
                bmp = mmr.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if (bmp == null) {
                    bmp = mmr.getFrameAtTime(-1L);
                }
            } catch (Exception ignored) {
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
        }

        if (bmp == null) return null;

        try {
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (w > 320 && h > 0) {
                int targetH = Math.max(1, (int) Math.round((320.0 / w) * h));
                Bitmap scaled = Bitmap.createScaledBitmap(bmp, 320, targetH, true);
                if (scaled != bmp) bmp.recycle();
                bmp = scaled;
            }
            try (FileOutputStream out = new FileOutputStream(cacheFile)) {
                bmp.compress(Bitmap.CompressFormat.JPEG, 75, out);
            }
            return cacheFile.getAbsolutePath();
        } catch (Exception e) {
            return null;
        } finally {
            if (!bmp.isRecycled()) bmp.recycle();
        }
    }

    @PluginMethod
    public void getThumbnails(PluginCall call) {
        JSArray paths = call.getArray("paths");
        if (paths == null) {
            JSObject ret = new JSObject();
            ret.put("thumbnails", new JSObject());
            call.resolve(ret);
            return;
        }

        thumbExecutor.execute(() -> {
            JSObject map = new JSObject();
            for (int i = 0; i < paths.length(); i++) {
                try {
                    String path = paths.getString(i);
                    if (path == null || path.isEmpty()) continue;
                    String thumbPath = generateAndCacheThumbnail(path);
                    if (thumbPath != null) {
                        map.put(path, thumbPath);
                    }
                } catch (Exception ignored) {}
            }
            JSObject ret = new JSObject();
            ret.put("thumbnails", map);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void setImmersiveMode(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            if (window == null) {
                call.resolve();
                return;
            }
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, window.getDecorView());
            if (enabled) {
                WindowCompat.setDecorFitsSystemWindows(window, false);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = window.getAttributes();
                    lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    window.setAttributes(lp);
                }
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                }
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                WindowCompat.setDecorFitsSystemWindows(window, true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = window.getAttributes();
                    lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                    window.setAttributes(lp);
                }
                if (controller != null) {
                    controller.show(WindowInsetsCompat.Type.systemBars());
                }
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> activity.moveTaskToBack(true));
        }
        call.resolve();
    }

    private void ensureSurfaceSetup() {
        WebView webView = getBridge().getWebView();
        if (webView == null || !(webView.getParent() instanceof ViewGroup)) return;
        ViewGroup parent = (ViewGroup) webView.getParent();

        if (surfaceContainer == null) {
            surfaceContainer = new FrameLayout(getContext());
            surfaceContainer.setBackgroundColor(Color.BLACK);
            surfaceContainer.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            surfaceView = new SurfaceView(getContext());
            FrameLayout.LayoutParams svParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
                Gravity.CENTER
            );
            surfaceView.setLayoutParams(svParams);
            surfaceContainer.addView(surfaceView);

            surfaceContainer.addOnLayoutChangeListener((v, left, top, right, bottom, ol, ot, or, ob) -> {
                if ((right - left) != (or - ol) || (bottom - top) != (ob - ot)) {
                    updateSurfaceAspect();
                }
            });

            parent.addView(surfaceContainer, 0);
        }

        surfaceContainer.setVisibility(View.VISIBLE);
        webView.setBackgroundColor(Color.TRANSPARENT);
    }

    private void updateSurfaceAspect() {
        if (surfaceContainer == null || surfaceView == null) return;
        int cw = surfaceContainer.getWidth();
        int ch = surfaceContainer.getHeight();
        if (cw <= 0 || ch <= 0) return;

        int vw = videoWidth > 0 ? videoWidth : cw;
        int vh = videoHeight > 0 ? videoHeight : ch;

        int targetW = cw;
        int targetH = ch;

        switch (currentAspectMode) {
            case "stretch":
                targetW = cw;
                targetH = ch;
                break;
            case "crop":
            case "fill": {
                double scale = Math.max((double) cw / vw, (double) ch / vh);
                targetW = (int) Math.round(vw * scale);
                targetH = (int) Math.round(vh * scale);
                break;
            }
            case "original":
                targetW = vw;
                targetH = vh;
                break;
            case "16:9": {
                double targetRatio = 16.0 / 9.0;
                double containerRatio = (double) cw / ch;
                if (containerRatio > targetRatio) {
                    targetH = ch;
                    targetW = (int) Math.round(ch * targetRatio);
                } else {
                    targetW = cw;
                    targetH = (int) Math.round(cw / targetRatio);
                }
                break;
            }
            case "4:3": {
                double targetRatio = 4.0 / 3.0;
                double containerRatio = (double) cw / ch;
                if (containerRatio > targetRatio) {
                    targetH = ch;
                    targetW = (int) Math.round(ch * targetRatio);
                } else {
                    targetW = cw;
                    targetH = (int) Math.round(cw / targetRatio);
                }
                break;
            }
            case "fit":
            default: {
                double scale = Math.min((double) cw / vw, (double) ch / vh);
                targetW = (int) Math.round(vw * scale);
                targetH = (int) Math.round(vh * scale);
                break;
            }
        }

        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(targetW, targetH, Gravity.CENTER);
        surfaceView.setLayoutParams(params);
    }

    private String resolvePlayableSource(String rawPath) {
        if (rawPath == null) return "";
        if (rawPath.startsWith("https://localhost/_capacitor_file_")) {
            return rawPath.substring("https://localhost/_capacitor_file_".length());
        }
        if (rawPath.startsWith("http://localhost/_capacitor_file_")) {
            return rawPath.substring("http://localhost/_capacitor_file_".length());
        }
        return rawPath;
    }

    private String formatLanguage(String lang, int fallbackIdx, String prefix) {
        if (lang == null || lang.isEmpty() || "und".equalsIgnoreCase(lang)) {
            return prefix + " " + fallbackIdx;
        }
        String display = new Locale(lang).getDisplayLanguage();
        if (display == null || display.isEmpty()) display = lang;
        return prefix + " " + fallbackIdx + " (" + display + ")";
    }

    private void refreshTrackLists() {
        audioTrackEntries.clear();
        subtitleTrackEntries.clear();
        if (exoPlayer == null) return;

        Tracks tracks = exoPlayer.getCurrentTracks();
        int audioCount = 0;
        int subCount = 0;

        for (Tracks.Group group : tracks.getGroups()) {
            int type = group.getType();
            TrackGroup mediaGroup = group.getMediaTrackGroup();
            if (type == C.TRACK_TYPE_AUDIO) {
                for (int i = 0; i < group.length; i++) {
                    audioCount++;
                    Format fmt = group.getTrackFormat(i);
                    String lang = fmt.language != null ? fmt.language : "und";
                    String label = (fmt.label != null && !fmt.label.isEmpty())
                        ? fmt.label
                        : formatLanguage(lang, audioCount, "Audio");
                    audioTrackEntries.add(new TrackEntry(
                        mediaGroup, i, lang, label, group.isTrackSelected(i)
                    ));
                }
            } else if (type == C.TRACK_TYPE_TEXT) {
                for (int i = 0; i < group.length; i++) {
                    subCount++;
                    Format fmt = group.getTrackFormat(i);
                    String lang = fmt.language != null ? fmt.language : "und";
                    String label = (fmt.label != null && !fmt.label.isEmpty())
                        ? fmt.label
                        : formatLanguage(lang, subCount, "Track");
                    subtitleTrackEntries.add(new TrackEntry(
                        mediaGroup, i, lang, label, group.isTrackSelected(i)
                    ));
                }
            }
        }
    }

    private JSObject buildAudioTracksResult() {
        refreshTrackLists();
        JSArray tracks = new JSArray();
        int selectedIndex = -1;
        for (int i = 0; i < audioTrackEntries.size(); i++) {
            TrackEntry entry = audioTrackEntries.get(i);
            JSObject obj = new JSObject();
            obj.put("index", i);
            obj.put("language", entry.language);
            obj.put("label", entry.label);
            tracks.put(obj);
            if (entry.selected && selectedIndex < 0) {
                selectedIndex = i;
            }
        }
        JSObject res = new JSObject();
        res.put("tracks", tracks);
        res.put("selectedIndex", selectedIndex);
        return res;
    }

    private JSObject buildSubtitleTracksResult() {
        refreshTrackLists();
        JSArray tracks = new JSArray();
        int selectedIndex = -1;
        for (int i = 0; i < subtitleTrackEntries.size(); i++) {
            TrackEntry entry = subtitleTrackEntries.get(i);
            JSObject obj = new JSObject();
            obj.put("index", i);
            obj.put("language", entry.language);
            obj.put("label", entry.label);
            tracks.put(obj);
            if (entry.selected && selectedIndex < 0) {
                selectedIndex = i;
            }
        }
        JSObject res = new JSObject();
        res.put("tracks", tracks);
        res.put("selectedIndex", selectedIndex);
        return res;
    }

    private void releasePlayerInternal() {
        if (pendingPlayCall != null) {
            try {
                pendingPlayCall.reject("Playback superseded");
            } catch (Exception ignored) {}
            pendingPlayCall = null;
        }
        if (exoPlayer != null) {
            ExoPlayer old = exoPlayer;
            exoPlayer = null;
            try {
                old.setVolume(0f);
                old.stop();
                old.clearVideoSurface();
                old.release();
            } catch (Exception ignored) {}
        }
        audioTrackEntries.clear();
        subtitleTrackEntries.clear();
        videoWidth = 0;
        videoHeight = 0;
        lastSeekTargetMs = -1;
        lastSeekTimestampMs = 0;
    }

    @PluginMethod
    public void nativePlay(PluginCall call) {
        String rawPath = call.getString("path");
        double startTimeSec = call.getDouble("startTime", 0.0);
        String aspect = call.getString("aspectMode", "fit");
        if (rawPath == null || rawPath.isEmpty()) {
            call.reject("Missing video path");
            return;
        }

        String source = resolvePlayableSource(rawPath);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            final long mySession = ++playSessionId;
            currentAspectMode = aspect;
            releasePlayerInternal();
            ensureSurfaceSetup();
            pendingPlayCall = call;

            try {
                DefaultTrackSelector trackSelector = new DefaultTrackSelector(getContext());
                DefaultExtractorsFactory extractorsFactory = new DefaultExtractorsFactory()
                    .setConstantBitrateSeekingEnabled(true);
                ExoPlayer player = new ExoPlayer.Builder(getContext())
                    .setTrackSelector(trackSelector)
                    .setMediaSourceFactory(new DefaultMediaSourceFactory(getContext(), extractorsFactory))
                    .build();
                exoPlayer = player;
                player.setVideoSurfaceView(surfaceView);

                player.addListener(new Player.Listener() {
                    @Override
                    public void onVideoSizeChanged(VideoSize size) {
                        if (mySession != playSessionId || exoPlayer != player) return;
                        videoWidth = size.width;
                        videoHeight = size.height;
                        updateSurfaceAspect();
                    }

                    @Override
                    public void onCues(CueGroup cueGroup) {
                        if (mySession != playSessionId || exoPlayer != player) return;
                        StringBuilder sb = new StringBuilder();
                        for (Cue cue : cueGroup.cues) {
                            if (cue.text != null && cue.text.length() > 0) {
                                if (sb.length() > 0) sb.append('\n');
                                sb.append(cue.text.toString());
                            }
                        }
                        JSObject evt = new JSObject();
                        evt.put("type", "subtitle");
                        evt.put("text", sb.toString());
                        notifyListeners("nativePlayerEvent", evt);
                    }

                    @Override
                    public void onTracksChanged(Tracks tracks) {
                        if (mySession != playSessionId || exoPlayer != player) return;
                        refreshTrackLists();
                    }

                    @Override
                    public void onPositionDiscontinuity(
                        Player.PositionInfo oldPosition,
                        Player.PositionInfo newPosition,
                        int reason
                    ) {
                        if (mySession != playSessionId || exoPlayer != player) return;
                        if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                            lastSeekTargetMs = -1;
                        }
                    }

                    @Override
                    public void onPlaybackStateChanged(int playbackState) {
                        if (mySession != playSessionId || exoPlayer != player) return;
                        if (playbackState == Player.STATE_READY && pendingPlayCall == call) {
                            pendingPlayCall = null;
                            long rawDur = player.getDuration();
                            double durSec = rawDur != C.TIME_UNSET && rawDur > 0 ? rawDur / 1000.0 : 0.0;
                            JSObject res = buildAudioTracksResult();
                            res.put("duration", durSec);
                            res.put("videoWidth", videoWidth);
                            res.put("videoHeight", videoHeight);
                            call.resolve(res);
                        } else if (playbackState == Player.STATE_ENDED) {
                            JSObject evt = new JSObject();
                            evt.put("type", "ended");
                            notifyListeners("nativePlayerEvent", evt);
                        }
                    }

                    @Override
                    public void onPlayerError(PlaybackException error) {
                        if (mySession != playSessionId || exoPlayer != player) return;
                        JSObject evt = new JSObject();
                        evt.put("type", "error");
                        evt.put("what", error.errorCode);
                        notifyListeners("nativePlayerEvent", evt);
                        if (pendingPlayCall == call) {
                            pendingPlayCall = null;
                            call.reject("ExoPlayer error: " + error.getMessage());
                        }
                    }
                });

                Uri mediaUri = (source.startsWith("http://") || source.startsWith("https://") || source.startsWith("content://"))
                    ? Uri.parse(source)
                    : Uri.fromFile(new File(source));
                MediaItem item = MediaItem.fromUri(mediaUri);
                player.setMediaItem(item);
                if (startTimeSec > 0) {
                    player.seekTo((long) (startTimeSec * 1000));
                }
                player.setPlayWhenReady(true);
                player.prepare();
            } catch (Exception e) {
                pendingPlayCall = null;
                call.reject("Failed to open video: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void nativePause(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            if (exoPlayer != null) exoPlayer.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeResume(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            if (exoPlayer != null) exoPlayer.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSeek(PluginCall call) {
        double timeSec = 0.0;
        Object rawTime = call.getData().opt("time");
        if (rawTime instanceof Number) {
            timeSec = ((Number) rawTime).doubleValue();
        } else if (rawTime instanceof String) {
            try {
                timeSec = Double.parseDouble((String) rawTime);
            } catch (Exception ignored) {}
        }
        final double finalTimeSec = timeSec;
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            JSObject res = new JSObject();
            if (exoPlayer != null) {
                long beforeMs = Math.max(0L, exoPlayer.getCurrentPosition());
                long durMs = exoPlayer.getDuration();
                boolean seekable = exoPlayer.isCurrentMediaItemSeekable();
                long targetMs = Math.max(0L, Math.round(finalTimeSec * 1000.0));
                if (durMs != C.TIME_UNSET && durMs > 0) {
                    targetMs = Math.min(targetMs, durMs);
                }
                Log.d("GIPlayerSeek", "seek before=" + beforeMs + " target=" + targetMs + " dur=" + durMs + " seekable=" + seekable + " state=" + exoPlayer.getPlaybackState());
                lastSeekTargetMs = targetMs;
                lastSeekTimestampMs = System.currentTimeMillis();
                exoPlayer.seekTo(exoPlayer.getCurrentMediaItemIndex(), targetMs);
                res.put("beforeMs", beforeMs);
                res.put("targetMs", targetMs);
                res.put("durationMs", durMs != C.TIME_UNSET ? durMs : 0);
                res.put("seekable", seekable);
                res.put("afterMs", Math.max(0L, exoPlayer.getCurrentPosition()));
            } else {
                res.put("seekable", false);
                res.put("error", "no_player");
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void nativeSetSpeed(PluginCall call) {
        double speed = call.getDouble("speed", 1.0);
        getActivity().runOnUiThread(() -> {
            if (exoPlayer != null) {
                exoPlayer.setPlaybackParameters(new PlaybackParameters((float) speed));
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSetVolume(PluginCall call) {
        double vol = call.getDouble("volume", 1.0);
        float v = (float) Math.max(0.0, Math.min(1.0, vol));
        getActivity().runOnUiThread(() -> {
            if (exoPlayer != null) {
                exoPlayer.setVolume(v);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSetLooping(PluginCall call) {
        boolean looping = Boolean.TRUE.equals(call.getBoolean("looping", false));
        getActivity().runOnUiThread(() -> {
            if (exoPlayer != null) {
                exoPlayer.setRepeatMode(looping ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSetAspect(PluginCall call) {
        String mode = call.getString("mode", "fit");
        getActivity().runOnUiThread(() -> {
            currentAspectMode = mode != null ? mode : "fit";
            updateSurfaceAspect();
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeGetAudioTracks(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(buildAudioTracksResult()));
    }

    @PluginMethod
    public void nativeSelectAudioTrack(PluginCall call) {
        int index = call.getInt("index", -1);
        getActivity().runOnUiThread(() -> {
            if (exoPlayer != null && index >= 0 && index < audioTrackEntries.size()) {
                TrackEntry entry = audioTrackEntries.get(index);
                exoPlayer.setTrackSelectionParameters(
                    exoPlayer.getTrackSelectionParameters()
                        .buildUpon()
                        .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
                        .setOverrideForType(new TrackSelectionOverride(entry.group, entry.trackIndex))
                        .build()
                );
            }
            call.resolve(buildAudioTracksResult());
        });
    }

    @PluginMethod
    public void nativeGetSubtitleTracks(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(buildSubtitleTracksResult()));
    }

    @PluginMethod
    public void nativeSelectSubtitleTrack(PluginCall call) {
        int index = call.getInt("index", -1);
        getActivity().runOnUiThread(() -> {
            if (exoPlayer != null) {
                if (index < 0) {
                    exoPlayer.setTrackSelectionParameters(
                        exoPlayer.getTrackSelectionParameters()
                            .buildUpon()
                            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                            .build()
                    );
                    JSObject evt = new JSObject();
                    evt.put("type", "subtitle");
                    evt.put("text", "");
                    notifyListeners("nativePlayerEvent", evt);
                } else if (index < subtitleTrackEntries.size()) {
                    TrackEntry entry = subtitleTrackEntries.get(index);
                    exoPlayer.setTrackSelectionParameters(
                        exoPlayer.getTrackSelectionParameters()
                            .buildUpon()
                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                            .setOverrideForType(new TrackSelectionOverride(entry.group, entry.trackIndex))
                            .build()
                    );
                }
            }
            call.resolve(buildSubtitleTracksResult());
        });
    }

    @PluginMethod
    public void nativeGetState(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("currentTime", 0);
            res.put("duration", 0);
            res.put("isPlaying", false);
            call.resolve(res);
            return;
        }
        activity.runOnUiThread(() -> {
            JSObject res = new JSObject();
            if (exoPlayer != null) {
                long rawDur = exoPlayer.getDuration();
                double durSec = rawDur != C.TIME_UNSET && rawDur > 0 ? rawDur / 1000.0 : 0.0;
                long curMs = Math.max(0L, exoPlayer.getCurrentPosition());
                if (lastSeekTargetMs >= 0 && (System.currentTimeMillis() - lastSeekTimestampMs) < 1200) {
                    if (Math.abs(curMs - lastSeekTargetMs) > 1500) {
                        curMs = lastSeekTargetMs;
                    } else {
                        lastSeekTargetMs = -1;
                    }
                } else {
                    lastSeekTargetMs = -1;
                }
                res.put("currentTime", curMs / 1000.0);
                res.put("duration", durSec);
                res.put("isPlaying", exoPlayer.isPlaying());
                res.put("videoWidth", videoWidth);
                res.put("videoHeight", videoHeight);
            } else {
                res.put("currentTime", 0);
                res.put("duration", 0);
                res.put("isPlaying", false);
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void nativeStop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            playSessionId++;
            releasePlayerInternal();
            if (surfaceContainer != null) {
                surfaceContainer.setVisibility(View.GONE);
            }
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                webView.setBackgroundColor(Color.parseColor("#0b0e11"));
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void findSidecarSubtitles(PluginCall call) {
        String rawPath = call.getString("videoPath");
        JSArray files = new JSArray();
        if (rawPath != null && !rawPath.isEmpty()) {
            String path = resolvePlayableSource(rawPath);
            try {
                File videoFile = new File(path);
                File parent = videoFile.getParentFile();
                if (parent != null && parent.isDirectory()) {
                    String name = videoFile.getName();
                    int dot = name.lastIndexOf('.');
                    String baseName = (dot > 0 ? name.substring(0, dot) : name).toLowerCase(Locale.ROOT);
                    File[] children = parent.listFiles();
                    if (children != null) {
                        for (File child : children) {
                            if (!child.isFile()) continue;
                            String cn = child.getName().toLowerCase(Locale.ROOT);
                            if ((cn.endsWith(".srt") || cn.endsWith(".vtt")) && cn.startsWith(baseName)) {
                                JSObject item = new JSObject();
                                item.put("name", child.getName());
                                item.put("path", child.getAbsolutePath());
                                files.put(item);
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}
        }
        JSObject res = new JSObject();
        res.put("files", files);
        call.resolve(res);
    }

    @PluginMethod
    public void readTextFile(PluginCall call) {
        String rawPath = call.getString("path");
        if (rawPath == null || rawPath.isEmpty()) {
            call.reject("Missing file path");
            return;
        }
        String path = resolvePlayableSource(rawPath);
        thumbExecutor.execute(() -> {
            try (FileInputStream fis = new FileInputStream(path);
                 ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int len;
                while ((len = fis.read(buf)) != -1) {
                    bos.write(buf, 0, len);
                }
                JSObject res = new JSObject();
                res.put("content", bos.toString("UTF-8"));
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Failed to read file: " + e.getMessage());
            }
        });
    }
}
