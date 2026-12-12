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
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.ThumbnailUtils;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Size;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "MediaScanner")
public class MediaScannerPlugin extends Plugin {

    private final ExecutorService thumbExecutor = Executors.newFixedThreadPool(2);

    private FrameLayout surfaceContainer;
    private SurfaceView surfaceView;
    private SurfaceHolder surfaceHolder;
    private MediaPlayer mediaPlayer;
    private long playSessionId = 0;
    private int selectedSubtitleTrackIndex = -1;
    private String currentAspectMode = "fit";
    private int videoWidth = 0;
    private int videoHeight = 0;
    private boolean surfaceReady = false;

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

            surfaceHolder = surfaceView.getHolder();
            surfaceHolder.addCallback(new SurfaceHolder.Callback() {
                @Override
                public void surfaceCreated(SurfaceHolder holder) {
                    surfaceReady = true;
                    if (mediaPlayer != null) {
                        try {
                            mediaPlayer.setDisplay(holder);
                        } catch (Exception ignored) {}
                    }
                }

                @Override
                public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
                    updateSurfaceAspect();
                }

                @Override
                public void surfaceDestroyed(SurfaceHolder holder) {
                    surfaceReady = false;
                    if (mediaPlayer != null) {
                        try {
                            mediaPlayer.setDisplay(null);
                        } catch (Exception ignored) {}
                    }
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

    private JSObject buildAudioTracksResult() {
        JSArray tracks = new JSArray();
        int selectedIndex = -1;
        if (mediaPlayer != null) {
            try {
                MediaPlayer.TrackInfo[] infos = mediaPlayer.getTrackInfo();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    selectedIndex = mediaPlayer.getSelectedTrack(MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO);
                }
                int audioCounter = 0;
                for (int i = 0; i < infos.length; i++) {
                    if (infos[i].getTrackType() == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO) {
                        audioCounter++;
                        String lang = infos[i].getLanguage();
                        String langDisplay = (lang == null || lang.isEmpty() || "und".equalsIgnoreCase(lang))
                            ? "Unknown"
                            : new Locale(lang).getDisplayLanguage();
                        if (langDisplay == null || langDisplay.isEmpty()) langDisplay = lang;
                        JSObject obj = new JSObject();
                        obj.put("index", i);
                        obj.put("language", lang != null ? lang : "und");
                        obj.put("label", "Audio " + audioCounter + " (" + langDisplay + ")");
                        tracks.put(obj);
                    }
                }
            } catch (Exception ignored) {}
        }
        JSObject res = new JSObject();
        res.put("tracks", tracks);
        res.put("selectedIndex", selectedIndex);
        return res;
    }

    private void releasePlayerInternal() {
        if (mediaPlayer != null) {
            MediaPlayer old = mediaPlayer;
            mediaPlayer = null;
            try {
                old.setVolume(0f, 0f);
            } catch (Exception ignored) {}
            try {
                if (old.isPlaying()) old.stop();
            } catch (Exception ignored) {}
            try {
                old.setDisplay(null);
            } catch (Exception ignored) {}
            try {
                old.reset();
                old.release();
            } catch (Exception ignored) {}
        }
        videoWidth = 0;
        videoHeight = 0;
        selectedSubtitleTrackIndex = -1;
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

            try {
                MediaPlayer mp = new MediaPlayer();
                mediaPlayer = mp;

                if (source.startsWith("http://") || source.startsWith("https://") || source.startsWith("content://")) {
                    mp.setDataSource(getContext(), Uri.parse(source));
                } else {
                    mp.setDataSource(source);
                }

                if (surfaceReady && surfaceHolder != null && surfaceHolder.getSurface().isValid()) {
                    mp.setDisplay(surfaceHolder);
                }

                mp.setOnVideoSizeChangedListener((player, w, h) -> {
                    if (mySession != playSessionId || mediaPlayer != player) return;
                    videoWidth = w;
                    videoHeight = h;
                    updateSurfaceAspect();
                });

                mp.setOnTimedTextListener((player, text) -> {
                    if (mySession != playSessionId || mediaPlayer != player) return;
                    JSObject evt = new JSObject();
                    evt.put("type", "subtitle");
                    evt.put("text", text != null && text.getText() != null ? text.getText() : "");
                    notifyListeners("nativePlayerEvent", evt);
                });

                mp.setOnPreparedListener(player -> {
                    if (mySession != playSessionId || mediaPlayer != player) {
                        try {
                            player.setVolume(0f, 0f);
                            player.reset();
                            player.release();
                        } catch (Exception ignored) {}
                        try {
                            call.reject("Playback superseded");
                        } catch (Exception ignored) {}
                        return;
                    }

                    videoWidth = player.getVideoWidth();
                    videoHeight = player.getVideoHeight();
                    updateSurfaceAspect();

                    if (startTimeSec > 0) {
                        int ms = (int) (startTimeSec * 1000);
                        int dur = player.getDuration();
                        if (dur <= 0 || ms < dur - 1000) {
                            player.seekTo(ms);
                        }
                    }

                    player.start();

                    JSObject res = buildAudioTracksResult();
                    res.put("duration", player.getDuration() / 1000.0);
                    res.put("videoWidth", videoWidth);
                    res.put("videoHeight", videoHeight);
                    call.resolve(res);
                });

                mp.setOnCompletionListener(player -> {
                    if (mySession != playSessionId || mediaPlayer != player) return;
                    JSObject evt = new JSObject();
                    evt.put("type", "ended");
                    notifyListeners("nativePlayerEvent", evt);
                });

                mp.setOnErrorListener((player, what, extra) -> {
                    if (mySession != playSessionId || mediaPlayer != player) {
                        try {
                            player.release();
                        } catch (Exception ignored) {}
                        return true;
                    }
                    JSObject evt = new JSObject();
                    evt.put("type", "error");
                    evt.put("what", what);
                    evt.put("extra", extra);
                    notifyListeners("nativePlayerEvent", evt);
                    try {
                        call.reject("MediaPlayer error: " + what + "/" + extra);
                    } catch (Exception ignored) {}
                    return true;
                });

                mp.prepareAsync();
            } catch (Exception e) {
                call.reject("Failed to open video: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void nativePause(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null && mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeResume(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null && !mediaPlayer.isPlaying()) {
                    mediaPlayer.start();
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSeek(PluginCall call) {
        double timeSec = call.getDouble("time", 0.0);
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null) {
                    int ms = Math.max(0, (int) (timeSec * 1000));
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        mediaPlayer.seekTo(ms, MediaPlayer.SEEK_CLOSEST);
                    } else {
                        mediaPlayer.seekTo(ms);
                    }
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSetSpeed(PluginCall call) {
        double speed = call.getDouble("speed", 1.0);
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null) {
                    PlaybackParams params = mediaPlayer.getPlaybackParams();
                    params.setSpeed((float) speed);
                    mediaPlayer.setPlaybackParams(params);
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSetVolume(PluginCall call) {
        double vol = call.getDouble("volume", 1.0);
        float v = (float) Math.max(0.0, Math.min(1.0, vol));
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null) {
                    mediaPlayer.setVolume(v, v);
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void nativeSetLooping(PluginCall call) {
        boolean looping = Boolean.TRUE.equals(call.getBoolean("looping", false));
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null) {
                    mediaPlayer.setLooping(looping);
                }
            } catch (Exception ignored) {}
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
        getActivity().runOnUiThread(() -> {
            call.resolve(buildAudioTracksResult());
        });
    }

    @PluginMethod
    public void nativeSelectAudioTrack(PluginCall call) {
        int index = call.getInt("index", -1);
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null && index >= 0) {
                    mediaPlayer.selectTrack(index);
                }
            } catch (Exception e) {
                call.reject("Failed to switch audio track: " + e.getMessage());
                return;
            }
            call.resolve(buildAudioTracksResult());
        });
    }

    @PluginMethod
    public void nativeGetState(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject res = new JSObject();
            if (mediaPlayer != null) {
                try {
                    res.put("currentTime", mediaPlayer.getCurrentPosition() / 1000.0);
                    res.put("duration", mediaPlayer.getDuration() / 1000.0);
                    res.put("isPlaying", mediaPlayer.isPlaying());
                    res.put("videoWidth", videoWidth);
                    res.put("videoHeight", videoHeight);
                } catch (Exception e) {
                    res.put("currentTime", 0);
                    res.put("duration", 0);
                    res.put("isPlaying", false);
                }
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

    private JSObject buildSubtitleTracksResult() {
        JSArray tracks = new JSArray();
        if (mediaPlayer != null) {
            try {
                MediaPlayer.TrackInfo[] infos = mediaPlayer.getTrackInfo();
                int subCounter = 0;
                for (int i = 0; i < infos.length; i++) {
                    int type = infos[i].getTrackType();
                    if (type == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_TIMEDTEXT
                        || type == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_SUBTITLE) {
                        subCounter++;
                        String lang = infos[i].getLanguage();
                        String langDisplay = (lang == null || lang.isEmpty() || "und".equalsIgnoreCase(lang))
                            ? "Subtitle " + subCounter
                            : new Locale(lang).getDisplayLanguage();
                        if (langDisplay == null || langDisplay.isEmpty()) langDisplay = lang;
                        JSObject obj = new JSObject();
                        obj.put("index", i);
                        obj.put("language", lang != null ? lang : "und");
                        obj.put("label", "Track " + subCounter + " (" + langDisplay + ")");
                        tracks.put(obj);
                    }
                }
            } catch (Exception ignored) {}
        }
        JSObject res = new JSObject();
        res.put("tracks", tracks);
        res.put("selectedIndex", selectedSubtitleTrackIndex);
        return res;
    }

    @PluginMethod
    public void nativeGetSubtitleTracks(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(buildSubtitleTracksResult()));
    }

    @PluginMethod
    public void nativeSelectSubtitleTrack(PluginCall call) {
        int index = call.getInt("index", -1);
        getActivity().runOnUiThread(() -> {
            try {
                if (mediaPlayer != null) {
                    if (selectedSubtitleTrackIndex >= 0 && selectedSubtitleTrackIndex != index) {
                        try {
                            mediaPlayer.deselectTrack(selectedSubtitleTrackIndex);
                        } catch (Exception ignored) {}
                    }
                    if (index >= 0) {
                        mediaPlayer.selectTrack(index);
                        selectedSubtitleTrackIndex = index;
                    } else {
                        selectedSubtitleTrackIndex = -1;
                        JSObject evt = new JSObject();
                        evt.put("type", "subtitle");
                        evt.put("text", "");
                        notifyListeners("nativePlayerEvent", evt);
                    }
                }
            } catch (Exception e) {
                call.reject("Failed to switch subtitle track: " + e.getMessage());
                return;
            }
            call.resolve(buildSubtitleTracksResult());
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
