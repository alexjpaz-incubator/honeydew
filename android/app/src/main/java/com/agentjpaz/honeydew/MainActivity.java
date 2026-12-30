package com.agentjpaz.honeydew;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.agentjpaz.updater.UpdateNow;
import java.io.File;
import java.util.Arrays;
import java.util.UUID;

/** The web app, full screen. Signing in here also signs in the widget and the reminder. */
public final class MainActivity extends Activity {
    private static final int PICK_PHOTO = 1;
    private static final int TAKE_PHOTO = 2;
    private static final int ALLOW_NOTIFICATIONS = 3;
    private static final int ALLOW_LIVE_CAMERA = 4;
    private static final int ALLOW_CAMERA_APP = 5;

    private WebView web;
    private ValueCallback<Uri[]> photoCallback;
    private Uri photo;
    private PermissionRequest cameraRequest;

    static PendingIntent open(Context context) {
        return PendingIntent.getActivity(
                context, 0, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    }

    /** Opens one page of the app, such as "/?space=1#tasks". */
    static PendingIntent open(Context context, String path) {
        Intent intent = new Intent(context, MainActivity.class).setData(Uri.parse(BuildConfig.BASE_URL + path));
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    /** The page an intent asks for. Any app can send one, so only our own address counts. */
    static String pageOf(Intent intent) {
        Uri url = intent.getData();
        return url != null && isApp(url) ? url.toString() : null;
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        // Tells the page that this app shows notifications itself.
        settings.setUserAgentString(settings.getUserAgentString() + " HoneydewAndroid/" + BuildConfig.VERSION_CODE);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        FrameLayout frame = new FrameLayout(this);
        frame.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        keepClearOfSystemBars(frame);
        setContentView(frame);

        if (state == null || web.restoreState(state) == null) {
            String page = pageOf(getIntent());
            web.loadUrl(page == null ? BuildConfig.BASE_URL + "/" : page);
        }
        RefreshWorker.schedule(this);
    }

    /** A notification was tapped while the app was open. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String page = pageOf(intent);
        if (page != null) web.loadUrl(page);
    }

    /** From Android 15 apps draw under the status bar and keyboard unless they make room. */
    private static void keepClearOfSystemBars(FrameLayout frame) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        web.saveState(state);
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        // The list may have changed on another device; the page reloads it when it becomes visible.
        web.onResume();
        // They may come from the phone's notification settings.
        RefreshWorker.now(this);
    }

    @Override
    protected void onStop() {
        super.onStop();
        web.onPause();
        // Save the sign-in, and show on the widget what was just changed.
        CookieManager.getInstance().flush();
        RefreshWorker.now(this);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    static boolean isApp(Uri url) {
        Uri base = Uri.parse(BuildConfig.BASE_URL);
        return "https".equals(url.getScheme()) && base.getAuthority().equals(url.getAuthority());
    }

    private void askForNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ALLOW_NOTIFICATIONS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == ALLOW_NOTIFICATIONS) RefreshWorker.now(this);
        if (request == ALLOW_LIVE_CAMERA) answerCamera();
        if (request == ALLOW_CAMERA_APP) {
            if (mayUseCamera()) {
                takePhoto();
            } else {
                Toast.makeText(this, R.string.camera_off, Toast.LENGTH_LONG).show();
                finishPhoto(null);
            }
        }
    }

    /** "Update now" on the People screen. The app also updates by itself, while it isn't used. */
    private void updateNow() {
        Toast.makeText(this, R.string.update_looking, Toast.LENGTH_SHORT).show();
        UpdateNow.check(this, state -> Toast.makeText(this, updateMessage(state), Toast.LENGTH_LONG).show());
    }

    static int updateMessage(int state) {
        switch (state) {
            case UpdateNow.NEWEST: return R.string.update_newest;
            case UpdateNow.INSTALLING: return R.string.update_installing;
            case UpdateNow.OFF: return R.string.update_off;
            default: return R.string.update_failed;
        }
    }

    private boolean mayUseCamera() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    /** Tells the page whether it gets the live camera. It gets nothing else, such as the microphone. */
    private void answerCamera() {
        if (cameraRequest == null) return;
        if (mayUseCamera()) cameraRequest.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else cameraRequest.deny();
        cameraRequest = null;
    }

    private final class Client extends WebViewClient {
        private boolean signedIn;

        /** Sign-in pages stay here. A link from the app to somewhere else opens in the browser. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            // The button on the People screen.
            if ("honeydew:notifications".equals(url.toString())) {
                startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                return true;
            }
            if ("honeydew:update".equals(url.toString())) {
                updateNow();
                return true;
            }
            String from = view.getUrl();
            boolean leaving = request.hasGesture() && from != null && isApp(Uri.parse(from)) && !isApp(url);
            boolean download = isApp(url) && url.getPath() != null && url.getPath().endsWith(".apk");
            if (!request.isForMainFrame() || (!leaving && !download)) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException e) {
                return false;
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (signedIn || !isApp(Uri.parse(url))) return;
            signedIn = true;
            CookieManager.getInstance().flush();
            // Someone else may have signed in, so the server is told again whose phone this is.
            new Store(MainActivity.this).setPushStale();
            askForNotifications();
            RefreshWorker.now(MainActivity.this);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame() || isFinishing()) return;
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(R.string.offline)
                    .setPositiveButton(R.string.try_again, (dialog, which) -> view.reload())
                    .show();
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (!isApp(request.getOrigin())
                    || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                request.deny();
                return;
            }
            if (cameraRequest != null) cameraRequest.deny();
            cameraRequest = request;
            if (mayUseCamera()) answerCamera();
            else requestPermissions(new String[] {Manifest.permission.CAMERA}, ALLOW_LIVE_CAMERA);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == cameraRequest) cameraRequest = null;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            finishPhoto(null);
            photoCallback = callback;
            try {
                if (!params.isCaptureEnabled()) {
                    startActivityForResult(params.createIntent().putExtra(
                            Intent.EXTRA_ALLOW_MULTIPLE,
                            params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE), PICK_PHOTO);
                } else if (mayUseCamera()) {
                    takePhoto();
                } else {
                    // The camera app needs it too, because the manifest names it.
                    requestPermissions(new String[] {Manifest.permission.CAMERA}, ALLOW_CAMERA_APP);
                }
            } catch (ActivityNotFoundException e) {
                finishPhoto(null);
            }
            return true;
        }
    }

    private void takePhoto() {
        File folder = new File(getCacheDir(), "photos");
        folder.mkdirs();
        // The page has read the earlier ones by now.
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        photo = FileProvider.getUriForFile(
                this, getPackageName() + ".photos", new File(folder, UUID.randomUUID() + ".jpg"));
        try {
            startActivityForResult(new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, photo)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION), TAKE_PHOTO);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_camera, Toast.LENGTH_LONG).show();
            finishPhoto(null);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_PHOTO) finishPhoto(picked(result, data));
        if (request == TAKE_PHOTO) finishPhoto(result == RESULT_OK ? new Uri[] {photo} : null);
    }

    /** parseResult reads only one photo, and several come as a clip. */
    static Uri[] picked(int result, Intent data) {
        if (result != RESULT_OK || data == null) return null;
        ClipData clip = data.getClipData();
        if (clip == null) return WebChromeClient.FileChooserParams.parseResult(result, data);
        Uri[] photos = new Uri[clip.getItemCount()];
        for (int i = 0; i < photos.length; i++) photos[i] = clip.getItemAt(i).getUri();
        return photos;
    }

    /** The page can't open another chooser until it gets an answer, even an empty one. */
    private void finishPhoto(Uri[] photos) {
        if (photoCallback != null) photoCallback.onReceiveValue(photos);
        photoCallback = null;
    }
}
