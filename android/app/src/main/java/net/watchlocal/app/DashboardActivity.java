package net.watchlocal.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.HttpAuthHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.net.UnknownHostException;

/** Shows the WatchLocal dashboard, and only that: no other site can load here. */
public class DashboardActivity extends Activity {
    private Settings settings;
    private WebView web;
    private LinearLayout problem;
    private TextView message;

    @Override
    @SuppressLint("SetJavaScriptEnabled") // the dashboard is the user's own server
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        settings = new Settings(this);
        if (getActionBar() != null) getActionBar().setDisplayHomeAsUpEnabled(true);

        message = new TextView(this, null, 0, R.style.Body);
        message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE);
        Button retry = new Button(this);
        retry.setText(R.string.reload);
        retry.setAllCaps(false);
        retry.setOnClickListener(v -> load());
        problem = new LinearLayout(this);
        problem.setOrientation(LinearLayout.VERTICAL);
        int pad = Math.round(16 * getResources().getDisplayMetrics().density);
        problem.setPadding(pad, pad, pad, pad);
        problem.addView(message);
        problem.addView(retry);

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale));
        web.setWebViewClient(new Client());

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.addView(problem);
        root.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        load();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    private void load() {
        problem.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        String server = settings.server();
        new Thread(() -> {
            int error = 0;
            try {
                if (!ServerAddress.isSafe(server)) error = R.string.not_private;
            } catch (UnknownHostException e) {
                error = R.string.unreachable;
            }
            int found = error;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                if (found == 0) web.loadUrl(server + "/");
                else show(found);
            });
        }).start();
    }

    private void show(int text) {
        web.setVisibility(View.GONE);
        problem.setVisibility(View.VISIBLE);
        message.setText(text);
    }

    private boolean isServer(Uri uri) {
        return settings.server().equalsIgnoreCase(uri.getScheme() + "://" + uri.getAuthority());
    }

    private final class Client extends WebViewClient {
        private boolean sentPassword;

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isServer(request.getUrl());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return isServer(request.getUrl()) ? null : new WebResourceResponse("text/plain", "utf-8", null);
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) { sentPassword = false; }

        @Override
        public void onReceivedHttpAuthRequest(WebView view, HttpAuthHandler handler, String host, String realm) {
            // useHttpAuthUsernamePassword() is false once the server has refused these credentials.
            boolean ours = host.split(":")[0].equalsIgnoreCase(Uri.parse(settings.server()).getHost());
            if (ours && (!sentPassword || handler.useHttpAuthUsernamePassword())) {
                sentPassword = true;
                handler.proceed(Uploader.USER, settings.password());
            } else {
                handler.cancel();
                show(R.string.wrong_password);
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) show(R.string.unreachable);
        }
    }
}
