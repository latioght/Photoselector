package com.latioght.photoselector;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Parcelable;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 포토 셀렉터 v8 — Android WebView 래퍼
 *
 * - 앱 소스(index.html/*.js/*.css/manifest/icons)는 빌드 시 assets/ 로 복사되어
 *   https://photoselector.local/ 가상 출처로 서빙된다 → IndexedDB·localStorage 등
 *   보안 출처(secure origin) 기능이 정상 동작하고 오프라인에서도 즉시 실행된다.
 * - WebView 파일 선택기 (v6): ACTION_GET_CONTENT + Intent.createChooser 로 열고,
 *   삼성 갤러리(com.sec.android.gallery3d)가 설치돼 있으면 Chooser 최상단 우선 옵션
 *   (EXTRA_INITIAL_INTENTS)으로 넣는다 → Google Photos가 강제 기본으로 뜨지 않음.
 *   다중 선택(EXTRA_ALLOW_MULTIPLE), image/*, .zip 지원 유지.
 * - 폴더 선택(webkitdirectory): ACTION_OPEN_DOCUMENT_TREE 로 실제 폴더 통째로 불러오기
 * - 저장: blob:/data: 다운로드(PNG·CSV·TXT·JSON·OBJ·ZIP)를 Download/PhotoSelector/ 에 저장
 * - v8: JS 브리지 window.PSAndroid.startAnalysisProgress / updateAnalysisProgress /
 *   finishAnalysisProgress / cancelAnalysisProgress → AnalysisForegroundService 로
 *   상단 알림바 진행률(포토 셀렉터 분석 중 · 142 / 2,000장) + WakeLock 으로
 *   백그라운드에서도 분석이 이어진다.
 * - v12 (보안·노출계):
 *   · usesCleartextTraffic=false 유지 + WebView 파일 URL 접근 차단(setAllowFileAccessFromFileURLs/UniversalAccess=false)
 *   · WebViewClient: photoselector.local 가상 출처만 앱 에셋 서빙, 외부 요청은 Firebase/Google 허용 호스트 외 403 차단,
 *     외부 http/https 링크는 WebView 밖 브라우저 Intent 로 분리(http 링크는 차단)
 *   · 모든 파일·앨범 이름은 sanitizeName() 으로 경로 순회(..)·구분자(/ \)·제어문자 제거 후 사용
 *   · CAMERA 런타임 권한(PSAndroid.requestCameraPermission / hasCameraPermission) + onPermissionRequest 영상 캡처 허용
 * - v9: JS 브리지 window.PSAndroid.saveToGalleryAlbum(albumName, filename, dataUrlOrBase64)
 *   → MediaStore.Images.Media(RELATIVE_PATH = "Pictures/포토셀렉터/<앨범명>") 로 실제 갤러리 앨범에 저장.
 *   Android 10+ Scoped Storage 대응(IS_PENDING) + 9 이하는 WRITE_EXTERNAL_STORAGE 확인 후 MediaScanner 등록.
 *   폴더 선택 한도 MAX_FOLDER_FILES 1500 → 10000 (10,000장 일괄 가져오기).
 */
public class MainActivity extends Activity {

    private static final String VIRTUAL_HOST = "photoselector.local";
    private static final String START_URL = "https://photoselector.local/index.html";
    private static final String DOWNLOAD_SUBDIR = "PhotoSelector";
    /** v9: 커스텀 앨범을 저장할 갤러리 루트 — Pictures/포토셀렉터/<앨범명>/ */
    private static final String GALLERY_ROOT = "포토셀렉터";
    private static final String SAMSUNG_GALLERY_PKG = "com.sec.android.gallery3d";

    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_FOLDER_TREE = 1002;
    private static final int REQ_STORAGE_WRITE = 1003;
    private static final int REQ_NOTIFICATIONS = 1004;
    private static final int REQ_CAMERA = 1005;

    /** v12: 외부 요청을 허용하는 HTTPS 호스트 — Firebase SDK(설정에서 켰을 때만)와 Google API 만 통과 */
    private static final String[] ALLOWED_HOSTS = {
            "www.gstatic.com",
            "firestore.googleapis.com",
            "identitytoolkit.googleapis.com",
            "securetoken.googleapis.com",
            "firebaseinstallations.googleapis.com",
            "firebasestorage.googleapis.com",
            "storage.googleapis.com",
            "www.googleapis.com"
    };

    private static final int MAX_FOLDER_FILES = 10000;
    private static final int MAX_FOLDER_DEPTH = 12;

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileChooser;
    /** v8: 분석 Foreground Service 가 진행 중인지 (JS 브리지에서 갱신) */
    private volatile boolean analysisActive = false;

    /** token -> (relative path -> PickedFile) — ACTION_OPEN_DOCUMENT_TREE 로 고른 폴더의 사진 목록 */
    private final Map<String, LinkedHashMap<String, PickedFile>> pickedFolders = new ConcurrentHashMap<>();

    /** 진행 중인 저장 한 건의 상태 (JS 브리지 스레드에서만 접근, dlLock 으로 보호) */
    private final Object dlLock = new Object();
    private OutputStream dlOut;
    private Uri dlMediaUri;
    private File dlFile;
    private String dlDisplayName = "";

    private static class PickedFile {
        String rel;
        String path;
        String name;
        String mime;
        long mtime;
        Uri uri;
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor("#0E0F12"));
        w.setNavigationBarColor(Color.parseColor("#0E0F12"));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0E0F12"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0E0F12"));
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        // v12: file:// URL 에서 다른 파일/모든 URL 로 넘어가는 접근 차단 (에셋은 shouldInterceptRequest 로만 서빙)
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);

        webView.addJavascriptInterface(new Bridge(), "AndroidDownload");
        webView.addJavascriptInterface(new PsAndroidBridge(), "PSAndroid");
        webView.setWebChromeClient(new ChromeClient());
        webView.setWebViewClient(new Client());
        webView.setDownloadListener(new DlListener());

        if (savedInstanceState != null) {
            if (webView.restoreState(savedInstanceState) == null) {
                webView.loadUrl(START_URL);
            }
        } else {
            webView.loadUrl(START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    /* ================================================================== */
    /* v8: 백그라운드 분석 지속 — onPause 에서도 WebView 타이머를 죽이지 않는다 */
    /* ================================================================== */

    @Override
    protected void onPause() {
        super.onPause();
        // webView.onPause()/pauseTimers() 를 부르지 않는다 → 화면을 내려도 홈페이지의
        // 분석 루프(MessageChannel/Worker)가 계속 돈다. WakeLock 은 AnalysisForegroundService
        // 가 분석 중일 때만 잡고 완료되는 즉시 해제한다.
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            try { webView.onResume(); webView.resumeTimers(); } catch (Exception e) { }
        }
    }

    @Override
    protected void onDestroy() {
        // 분석이 남아 있으면 Activity 종료 시에도 서비스를 정리한다
        if (analysisActive) {
            analysisActive = false;
            try {
                Intent i = new Intent(this, AnalysisForegroundService.class);
                i.setAction(AnalysisForegroundService.ACTION_CANCEL);
                startService(i);
            } catch (Exception e) { }
        }
        super.onDestroy();
    }

    /* ================================================================== */
    /* WebViewClient: 가상 출처 서빙 + 링크 처리                            */
    /* ================================================================== */

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return null;
            String scheme0 = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            String host0 = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
            if (!("https".equalsIgnoreCase(scheme0) && VIRTUAL_HOST.equalsIgnoreCase(host0))) {
                // v12: 외부 요청은 허용 호스트(HTTPS)만 통과, 나머지 http/https 요청은 403 으로 차단
                if ("https".equalsIgnoreCase(scheme0) && isAllowedHost(host0)) return null;
                if ("http".equalsIgnoreCase(scheme0) || "https".equalsIgnoreCase(scheme0)) return blocked();
                return null;
            }
            String path = u.getPath();
            if (path == null || path.isEmpty()) path = "/index.html";
            if (path.startsWith("/__picked/")) return servePicked(path);
            return serveAsset(path);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return false;
            if (VIRTUAL_HOST.equalsIgnoreCase(u.getHost())) return false;
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            if (scheme.equals("about") || scheme.equals("javascript") || scheme.equals("data") || scheme.equals("blob")) {
                return false;
            }
            if (scheme.equals("prompt")) {
                // Pickle 앱 전용 prompt: 링크 (인스타 수동 새로고침 등)
                toast("이 버튼은 Pickle 앱의 Photoselector에서 사용할 수 있어요");
                return true;
            }
            if (scheme.equals("http")) {
                // v12: 평문 http 링크는 보안상 열지 않는다
                toast("보안상 http 링크는 열 수 없어요");
                return true;
            }
            if (scheme.equals("https")) {
                // v12: 외부 https 링크는 WebView 밖 브라우저 Intent 로 분리 (외부 호스트는 웹뷰에서 탐색하지 않음)
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception e) {
                    toast("브라우저를 열 수 없어요");
                }
                return true;
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            injectShim();
        }
    }

    /** assets/ps-android-shim.js 를 페이지에 주입 (blob 다운로드·폴더 선택 브리지) */
    private void injectShim() {
        try {
            InputStream in = getAssets().open("ps-android-shim.js");
            byte[] buf = readAll(in);
            in.close();
            String js = new String(buf, StandardCharsets.UTF_8);
            webView.evaluateJavascript("(function(){\n" + js + "\n})();", null);
        } catch (Exception e) {
            // 셰임이 없어도 앱 자체는 동작한다.
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] tmp = new byte[8192];
        int n;
        while ((n = in.read(tmp)) > 0) bos.write(tmp, 0, n);
        return bos.toByteArray();
    }

    private Map<String, String> responseHeaders() {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-cache");
        return h;
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                responseHeaders(), new ByteArrayInputStream(new byte[0]));
    }

    /** v12: 허용 목록에 없는 외부 호스트 요청 차단 응답 */
    private WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                responseHeaders(), new ByteArrayInputStream(new byte[0]));
    }

    private static boolean isAllowedHost(String host) {
        if (host == null) return false;
        for (String h : ALLOWED_HOSTS) {
            if (h.equalsIgnoreCase(host)) return true;
        }
        return false;
    }

    private WebResourceResponse serveAsset(String path) {
        String assetPath = path;
        while (assetPath.startsWith("/")) assetPath = assetPath.substring(1);
        if (assetPath.isEmpty()) assetPath = "index.html";
        if (assetPath.contains("..")) return notFound();
        try {
            InputStream in = getAssets().open(assetPath);
            return new WebResourceResponse(mimeOf(assetPath), charsetOf(assetPath), 200, "OK",
                    responseHeaders(), in);
        } catch (IOException e) {
            return notFound();
        }
    }

    private WebResourceResponse servePicked(String path) {
        // /__picked/<token>/<relative path>
        String rest = path.substring("/__picked/".length());
        int slash = rest.indexOf('/');
        if (slash <= 0) return notFound();
        String token = rest.substring(0, slash);
        String rel = rest.substring(slash + 1);
        if (rel.contains("..")) return notFound();          // v12: 경로 순회 차단
        LinkedHashMap<String, PickedFile> map = pickedFolders.get(token);
        if (map == null) return notFound();

        if (rel.equals("manifest.json")) {
            StringBuilder sb = new StringBuilder("[");
            boolean first = true;
            for (PickedFile f : map.values()) {
                if (!first) sb.append(',');
                first = false;
                sb.append("{\"name\":\"").append(jsonEsc(f.name)).append("\",")
                  .append("\"rel\":\"").append(jsonEsc(f.rel)).append("\",")
                  .append("\"path\":\"").append(jsonEsc(f.path)).append("\",")
                  .append("\"mime\":\"").append(jsonEsc(f.mime == null ? "" : f.mime)).append("\",")
                  .append("\"mtime\":").append(f.mtime).append('}');
            }
            sb.append(']');
            byte[] bytes = sb.toString().getBytes(StandardCharsets.UTF_8);
            return new WebResourceResponse("application/json", "utf-8", 200, "OK",
                    responseHeaders(), new ByteArrayInputStream(bytes));
        }

        PickedFile pf = map.get(rel);
        if (pf == null) {
            String decoded = Uri.decode(rel);
            pf = map.get(decoded);
        }
        if (pf == null) return notFound();
        try {
            InputStream in = getContentResolver().openInputStream(pf.uri);
            if (in == null) return notFound();
            String mime = (pf.mime != null && !pf.mime.isEmpty()) ? pf.mime : mimeOf(pf.name);
            return new WebResourceResponse(mime, null, 200, "OK", responseHeaders(), in);
        } catch (Exception e) {
            return notFound();
        }
    }

    private static String jsonEsc(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) sb.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.toString();
    }

    private static String mimeOf(String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        int q = n.indexOf('?');
        if (q >= 0) n = n.substring(0, q);
        if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".js") || n.endsWith(".mjs")) return "application/javascript";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".gif")) return "image/gif";
        if (n.endsWith(".heic")) return "image/heic";
        if (n.endsWith(".heif")) return "image/heif";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".txt")) return "text/plain";
        if (n.endsWith(".webmanifest")) return "application/manifest+json";
        if (n.endsWith(".wasm")) return "application/wasm";            // v13: 온디바이스 YuNet (ONNX Runtime Web WASM)
        if (n.endsWith(".onnx")) return "application/octet-stream";     // v13: YuNet 모델 파일
        return "application/octet-stream";
    }

    private static String charsetOf(String name) {
        String m = mimeOf(name);
        if (m.startsWith("text/") || m.equals("application/javascript") || m.equals("application/json")
                || m.equals("image/svg+xml") || m.equals("application/manifest+json")) {
            return "utf-8";
        }
        return null;
    }

    /* ================================================================== */
    /* WebChromeClient: 파일 선택기 (다중 선택·accept·zip)                  */
    /* ================================================================== */

    private class ChromeClient extends WebChromeClient {
        /** v12: 노출계 getUserMedia — 앱 가상 출처에서 영상 캡처만 허용 (CAMERA 권한 보유 시) */
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Uri origin = request.getOrigin();
                        boolean fromApp = origin != null && VIRTUAL_HOST.equalsIgnoreCase(origin.getHost());
                        boolean wantsVideo = false;
                        String[] res = request.getResources();
                        if (res != null) {
                            for (String r : res) {
                                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsVideo = true;
                            }
                        }
                        if (fromApp && wantsVideo && hasCameraPermission()) {
                            request.grant(new String[]{ PermissionRequest.RESOURCE_VIDEO_CAPTURE });
                        } else {
                            request.deny();
                        }
                    } catch (Exception e) {
                        try { request.deny(); } catch (Exception e2) { }
                    }
                }
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback,
                                         FileChooserParams fileChooserParams) {
            if (pendingFileChooser != null) {
                try { pendingFileChooser.onReceiveValue(null); } catch (Exception e) { }
                pendingFileChooser = null;
            }
            pendingFileChooser = filePathCallback;
            try {
                startActivityForResult(buildChooserIntent(fileChooserParams), REQ_FILE_CHOOSER);
                return true;
            } catch (ActivityNotFoundException e1) {
                // ACTION_GET_CONTENT 를 받는 앱이 없으면 예전 방식(OPEN_DOCUMENT)으로 한 번 더
                try {
                    startActivityForResult(buildDocumentIntent(fileChooserParams), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e2) {
                    pendingFileChooser = null;
                    try { filePathCallback.onReceiveValue(null); } catch (Exception e3) { }
                    toast("파일 선택기를 열 수 없어요");
                    return false;
                }
            } catch (Exception e) {
                pendingFileChooser = null;
                try { filePathCallback.onReceiveValue(null); } catch (Exception e2) { }
                toast("파일 선택기를 열지 못했어요");
                return false;
            }
        }
    }

    /** accept 목록 → MIME 목록 (image/*, application/zip 등) */
    private static List<String> mimesOf(WebChromeClient.FileChooserParams params) {
        List<String> mimes = new ArrayList<>();
        if (params == null) return mimes;
        String[] accept = params.getAcceptTypes();
        if (accept == null) return mimes;
        for (String a : accept) {
            if (a == null) continue;
            String al = a.trim().toLowerCase(Locale.ROOT);
            if (al.isEmpty()) continue;
            if (al.startsWith(".")) {
                String m = extToMime(al);
                if (!mimes.contains(m)) mimes.add(m);
            } else {
                int semi = al.indexOf(';');
                if (semi > 0) al = al.substring(0, semi).trim();
                if (!al.isEmpty() && !mimes.contains(al)) mimes.add(al);
            }
        }
        return mimes;
    }

    private static boolean acceptsImages(List<String> mimes) {
        if (mimes.isEmpty()) return true;
        for (String m : mimes) {
            if ("*/*".equals(m) || m.startsWith("image/")) return true;
        }
        return false;
    }

    private boolean isPackageInstalled(String pkg) {
        try {
            getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static void applyMimes(Intent intent, List<String> mimes) {
        if (mimes.isEmpty() || mimes.contains("*/*")) {
            intent.setType("*/*");
        } else if (mimes.size() == 1) {
            intent.setType(mimes.get(0));
        } else {
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        }
    }

    /**
     * v6 파일 선택기: ACTION_GET_CONTENT + Intent.createChooser.
     * 삼성 갤러리(com.sec.android.gallery3d)가 설치돼 있고 image/* 요청을 받을 수 있으면
     * Chooser 의 최상단 우선 옵션(EXTRA_INITIAL_INTENTS)으로 넣는다.
     */
    private Intent buildChooserIntent(WebChromeClient.FileChooserParams params) {
        List<String> mimes = mimesOf(params);
        Intent base = new Intent(Intent.ACTION_GET_CONTENT);
        base.addCategory(Intent.CATEGORY_OPENABLE);
        base.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        applyMimes(base, mimes);
        boolean multiple = params != null && params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        if (multiple) base.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

        ArrayList<Intent> initial = new ArrayList<>();
        if (acceptsImages(mimes)) {
            try {
                if (isPackageInstalled(SAMSUNG_GALLERY_PKG)) {
                    Intent sg = new Intent(base);
                    sg.setPackage(SAMSUNG_GALLERY_PKG);
                    List<ResolveInfo> ris = getPackageManager().queryIntentActivities(sg, PackageManager.MATCH_DEFAULT_ONLY);
                    if (ris != null && !ris.isEmpty()) initial.add(sg);
                }
            } catch (Exception e) { /* 갤러리 조회 실패해도 Chooser 는 그대로 연다 */ }
        }
        Intent chooser = Intent.createChooser(base, "사진 선택");
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (!initial.isEmpty()) {
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, initial.toArray(new Parcelable[0]));
        }
        return chooser;
    }

    /** ACTION_GET_CONTENT 를 받는 앱이 없을 때의 예전 방식 폴백 */
    private Intent buildDocumentIntent(WebChromeClient.FileChooserParams params) {
        List<String> mimes = mimesOf(params);
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        applyMimes(intent, mimes);
        if (params != null && params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        return intent;
    }

    private static String extToMime(String ext) {
        if (ext.equals(".zip")) return "application/zip";
        if (ext.equals(".jpg") || ext.equals(".jpeg")) return "image/jpeg";
        if (ext.equals(".png")) return "image/png";
        if (ext.equals(".webp")) return "image/webp";
        if (ext.equals(".heic")) return "image/heic";
        if (ext.equals(".heif")) return "image/heif";
        if (ext.equals(".gif")) return "image/gif";
        return "*/*";
    }

    /* ================================================================== */
    /* Activity 결과                                                       */
    /* ================================================================== */

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> cb = pendingFileChooser;
            pendingFileChooser = null;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                results = parseChooserResult(data);
                if (results != null) {
                    for (Uri uri : results) {
                        try {
                            getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        } catch (Exception e) { }
                    }
                }
            }
            if (cb != null) cb.onReceiveValue(results);
            return;
        }

        if (requestCode == REQ_FOLDER_TREE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                final Uri treeUri = data.getData();
                try {
                    getContentResolver().takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception e) { }
                final String token = UUID.randomUUID().toString().replace("-", "");
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        enumerateFolder(treeUri, token);
                    }
                }).start();
            } else {
                callJs("window.__psOnFolderCancel && window.__psOnFolderCancel()");
            }
            return;
        }

        if (requestCode == REQ_STORAGE_WRITE) {
            toast("저장 권한이 허용됐어요. 저장 버튼을 다시 눌러 주세요.");
        }
        if (requestCode == REQ_NOTIFICATIONS) {
            // 알림 권한 결과 — 거부해도 분석은 그대로 진행되고 알림만 표시되지 않는다
        }
    }

    /** v12: 런타임 권한 결과 — CAMERA 는 웹 노출계로 결과를 돌려준다 */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA) {
            boolean granted = grantResults != null && grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            callJs("window.__psOnCameraPermission && window.__psOnCameraPermission(" + (granted ? "true" : "false") + ")");
        }
    }

    private boolean hasCameraPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private Uri[] parseChooserResult(Intent data) {
        ClipData clip = null;
        try { clip = data.getClipData(); } catch (Exception e) { }
        if (clip != null && clip.getItemCount() > 0) {
            List<Uri> list = new ArrayList<>();
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) list.add(u);
            }
            if (!list.isEmpty()) return list.toArray(new Uri[0]);
        }
        Uri single = null;
        try { single = data.getData(); } catch (Exception e) { }
        if (single != null) return new Uri[]{ single };
        return null;
    }

    /* ================================================================== */
    /* 폴더 선택 (ACTION_OPEN_DOCUMENT_TREE)                                 */
    /* ================================================================== */

    private void enumerateFolder(Uri treeUri, String token) {
        LinkedHashMap<String, PickedFile> map = new LinkedHashMap<>();
        try {
            String rootId = DocumentsContract.getTreeDocumentId(treeUri);
            String rootName = queryDisplayName(treeUri, rootId);
            if (rootName == null || rootName.isEmpty()) rootName = "폴더";
            collectChildren(treeUri, rootId, rootName, map, 0);
        } catch (Exception e) {
            // 빈 목록으로 처리
        }
        pickedFolders.clear();
        pickedFolders.put(token, map);
        callJs("window.__psOnFolderPicked && window.__psOnFolderPicked('" + token + "')");
    }

    private String queryDisplayName(Uri treeUri, String docId) {
        Cursor c = null;
        try {
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            c = getContentResolver().query(docUri,
                    new String[]{ DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception e) {
        } finally {
            if (c != null) c.close();
        }
        String tail = docId == null ? "" : docId;
        int colon = tail.indexOf(':');
        if (colon >= 0) tail = tail.substring(colon + 1);
        int slash = tail.lastIndexOf('/');
        if (slash >= 0) tail = tail.substring(slash + 1);
        return tail;
    }

    private void collectChildren(Uri treeUri, String docId, String parentRel,
                                 LinkedHashMap<String, PickedFile> out, int depth) {
        if (out.size() >= MAX_FOLDER_FILES || depth > MAX_FOLDER_DEPTH) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId);
        Cursor c = null;
        try {
            c = getContentResolver().query(childrenUri, new String[]{
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED
            }, null, null, null);
            if (c == null) return;
            while (c.moveToNext() && out.size() < MAX_FOLDER_FILES) {
                String id = c.getString(0);
                String name = c.getString(1);
                String mime = c.getString(2);
                long mtime = c.isNull(3) ? 0L : c.getLong(3);
                if (id == null || name == null) continue;
                String rel = parentRel + "/" + name;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    collectChildren(treeUri, id, rel, out, depth + 1);
                } else if (isImage(mime, name)) {
                    PickedFile pf = new PickedFile();
                    pf.rel = rel;
                    pf.path = rel;
                    pf.name = name;
                    pf.mime = mime;
                    pf.mtime = mtime;
                    pf.uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, id);
                    out.put(rel, pf);
                }
            }
        } catch (Exception e) {
        } finally {
            if (c != null) c.close();
        }
    }

    private static boolean isImage(String mime, String name) {
        if (mime != null && mime.toLowerCase(Locale.ROOT).startsWith("image/")) return true;
        String n = name.toLowerCase(Locale.ROOT);
        return n.endsWith(".jpg") || n.endsWith(".jpeg") || n.endsWith(".png") || n.endsWith(".webp")
                || n.endsWith(".heic") || n.endsWith(".heif") || n.endsWith(".gif") || n.endsWith(".bmp")
                || n.endsWith(".tif") || n.endsWith(".tiff") || n.endsWith(".dng");
    }

    private void callJs(final String js) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }
        });
    }

    /* ================================================================== */
    /* DownloadListener (blob:/data:/http 링크 폴백)                          */
    /* ================================================================== */

    private class DlListener implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                    String mimetype, long contentLength) {
            if (url == null) return;
            if (url.startsWith("blob:") || url.startsWith("data:")) {
                String js = "window.__psSaveUrl && window.__psSaveUrl("
                        + jsString(url) + "," + jsString(mimetype == null ? "" : mimetype) + ")";
                callJs(js);
                return;
            }
            if (url.startsWith("http://") || url.startsWith("https://")) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    toast("다운로드를 열 수 없어요");
                }
            }
        }
    }

    private static String jsString(String s) {
        if (s == null) return "\"\"";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\u2028': sb.append("\\u2028"); break;
                case '\u2029': sb.append("\\u2029"); break;
                default:
                    if (c < 0x20) sb.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        sb.append('"');
        return sb.toString();
    }

    /* ================================================================== */
    /* JS 브리지: 저장 + 폴더 선택 + 토스트                                 */
    /* ================================================================== */

    private class Bridge {

        @JavascriptInterface
        public boolean beginDownload(String filename, String mime) {
            synchronized (dlLock) {
                closeLocked(true);
                String safe = sanitizeName(filename);
                if (safe.isEmpty()) safe = "photo-selector.bin";
                String mimeType = (mime == null || mime.trim().isEmpty()) ? "application/octet-stream" : mime.trim();
                int semi = mimeType.indexOf(';');
                if (semi > 0) mimeType = mimeType.substring(0, semi).trim();
                if (mimeType.isEmpty()) mimeType = "application/octet-stream";
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                        cv.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                        cv.put(MediaStore.MediaColumns.RELATIVE_PATH,
                                Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR);
                        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                        if (uri == null) return false;
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        if (os == null) {
                            try { getContentResolver().delete(uri, null, null); } catch (Exception e) { }
                            return false;
                        }
                        dlOut = os;
                        dlMediaUri = uri;
                        dlFile = null;
                        dlDisplayName = safe;
                        return true;
                    } else {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                                != PackageManager.PERMISSION_GRANTED) {
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    requestPermissions(new String[]{
                                            android.Manifest.permission.WRITE_EXTERNAL_STORAGE
                                    }, REQ_STORAGE_WRITE);
                                }
                            });
                            return false;
                        }
                        File dir = new File(
                                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                                DOWNLOAD_SUBDIR);
                        if (!dir.exists() && !dir.mkdirs()) return false;
                        File f = uniqueFile(dir, safe);
                        dlOut = new FileOutputStream(f);
                        dlFile = f;
                        dlMediaUri = null;
                        dlDisplayName = f.getName();
                        return true;
                    }
                } catch (Exception e) {
                    closeLocked(true);
                    return false;
                }
            }
        }

        @JavascriptInterface
        public void writeChunk(String base64) {
            synchronized (dlLock) {
                if (dlOut == null) throw new IllegalStateException("저장이 시작되지 않았어요");
                byte[] data;
                try {
                    data = Base64.decode(base64, Base64.DEFAULT);
                } catch (Exception e) {
                    throw new IllegalStateException("인코딩 오류");
                }
                try {
                    dlOut.write(data);
                } catch (IOException e) {
                    throw new IllegalStateException("파일 쓰기 실패");
                }
            }
        }

        @JavascriptInterface
        public String finishDownload() {
            synchronized (dlLock) {
                if (dlOut == null) return null;
                try {
                    dlOut.flush();
                    dlOut.close();
                    dlOut = null;
                    if (dlMediaUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues cv = new ContentValues();
                        cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
                        getContentResolver().update(dlMediaUri, cv, null, null);
                    }
                    return Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR + "/" + dlDisplayName;
                } catch (Exception e) {
                    return null;
                } finally {
                    dlMediaUri = null;
                    dlFile = null;
                    dlDisplayName = "";
                }
            }
        }

        @JavascriptInterface
        public void cancelDownload() {
            synchronized (dlLock) {
                closeLocked(true);
            }
        }

        @JavascriptInterface
        public void toast(String msg) {
            MainActivity.this.toast(msg);
        }

        @JavascriptInterface
        public void pickFolder() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                        startActivityForResult(intent, REQ_FOLDER_TREE);
                    } catch (Exception e) {
                        toast("폴더 선택기를 열 수 없어요");
                        callJs("window.__psOnFolderCancel && window.__psOnFolderCancel()");
                    }
                }
            });
        }
    }

    /* ================================================================== */
    /* v8 JS 브리지: window.PSAndroid — 분석 진행률 알림 + 백그라운드 유지     */
    /* ================================================================== */

    private void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{ android.Manifest.permission.POST_NOTIFICATIONS }, REQ_NOTIFICATIONS);
                }
            } catch (Exception e) { }
        }
    }

    private void startAnalysisService(String action, int done, int total) {
        try {
            Intent i = new Intent(MainActivity.this, AnalysisForegroundService.class);
            i.setAction(action);
            i.putExtra(AnalysisForegroundService.EXTRA_DONE, done);
            i.putExtra(AnalysisForegroundService.EXTRA_TOTAL, total);
            if (AnalysisForegroundService.ACTION_START.equals(action)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(i);
                else startService(i);
            } else {
                startService(i);
            }
            return;
        } catch (Exception e) {
            // 서비스가 이미 내려간 뒤의 update 등은 startForegroundService 로 한 번 더 시도
            try {
                Intent i2 = new Intent(MainActivity.this, AnalysisForegroundService.class);
                i2.setAction(action);
                i2.putExtra(AnalysisForegroundService.EXTRA_DONE, done);
                i2.putExtra(AnalysisForegroundService.EXTRA_TOTAL, total);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(i2);
                else startService(i2);
            } catch (Exception e2) { }
        }
    }

    private class PsAndroidBridge {

        /** 분석 시작: 알림 권한 확인 → Foreground Service 시작(+WakeLock) */
        @JavascriptInterface
        public void startAnalysisProgress(final int done, final int total) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    analysisActive = true;
                    ensureNotificationPermission();
                    startAnalysisService(AnalysisForegroundService.ACTION_START, done, total);
                }
            });
        }

        /** 진행률 갱신: "포토 셀렉터 분석 중 · 142 / 2,000장" + 진행률 바 */
        @JavascriptInterface
        public void updateAnalysisProgress(final int done, final int total) {
            if (!analysisActive) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!analysisActive) return;
                    startAnalysisService(AnalysisForegroundService.ACTION_UPDATE, done, total);
                }
            });
        }

        /** 분석 완료: 100% 완료 알림 남기고 WakeLock 해제 + stopSelf */
        @JavascriptInterface
        public void finishAnalysisProgress(final int done, final int total) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!analysisActive) return;
                    analysisActive = false;
                    startAnalysisService(AnalysisForegroundService.ACTION_FINISH, done, total);
                }
            });
        }

        /** 분석 취소: 알림 제거 + WakeLock 해제 + stopSelf */
        @JavascriptInterface
        public void cancelAnalysisProgress() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!analysisActive) return;
                    analysisActive = false;
                    startAnalysisService(AnalysisForegroundService.ACTION_CANCEL, 0, 0);
                }
            });
        }

        /** v12: 노출계용 카메라 권한 보유 여부 */
        @JavascriptInterface
        public boolean hasCameraPermission() {
            return MainActivity.this.hasCameraPermission();
        }

        /** v12: 노출계용 CAMERA 런타임 권한 요청 — 결과는 window.__psOnCameraPermission(granted) 로 콜백 */
        @JavascriptInterface
        public void requestCameraPermission() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        if (hasCameraPermission()) {
                            callJs("window.__psOnCameraPermission && window.__psOnCameraPermission(true)");
                            return;
                        }
                        requestPermissions(new String[]{ android.Manifest.permission.CAMERA }, REQ_CAMERA);
                    } catch (Exception e) {
                        callJs("window.__psOnCameraPermission && window.__psOnCameraPermission(false)");
                    }
                }
            });
        }

        /**
         * v9: 커스텀 앨범 → 실제 갤러리 앨범 저장.
         *  - Android 10+ (Q): MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
         *    RELATIVE_PATH = "Pictures/포토셀렉터/" + sanitize(albumName), IS_PENDING 1 → 0
         *  - Android 9 이하: WRITE_EXTERNAL_STORAGE 확인 → Pictures/포토셀렉터/<앨범명>/ 파일 저장 + MediaScanner 등록
         *
         * @param albumName       사용자 커스텀 앨범 이름 (예: "여수 밤바다")
         * @param filename        저장할 파일 이름 (예: "IMG_1234.jpg")
         * @param dataUrlOrBase64 "data:image/webp;base64,...." 또는 순수 base64
         * @return 1 저장 성공 / 0 실패 (권한 요청 중 포함)
         */
        @JavascriptInterface
        public int saveToGalleryAlbum(String albumName, String filename, String dataUrlOrBase64) {
            try {
                if (dataUrlOrBase64 == null || dataUrlOrBase64.isEmpty()) return 0;
                String mime = "image/jpeg";
                String b64 = dataUrlOrBase64;
                if (dataUrlOrBase64.startsWith("data:")) {
                    int comma = dataUrlOrBase64.indexOf(',');
                    if (comma < 0) return 0;
                    String head = dataUrlOrBase64.substring(5, comma);
                    int semi = head.indexOf(';');
                    if (semi > 0) {
                        String m = head.substring(0, semi).trim();
                        if (!m.isEmpty()) mime = m;
                    }
                    b64 = dataUrlOrBase64.substring(comma + 1);
                }
                byte[] bytes;
                try {
                    bytes = Base64.decode(b64, Base64.DEFAULT);
                } catch (Exception e) {
                    return 0;
                }
                if (bytes == null || bytes.length == 0) return 0;

                String album = sanitizeName(albumName == null ? "" : albumName.trim());
                if (album.isEmpty()) album = "기본 앨범";
                if (album.length() > 60) album = album.substring(0, 60);
                String fname = sanitizeName(
                        (filename == null || filename.trim().isEmpty())
                                ? ("photo_" + System.currentTimeMillis() + ".jpg") : filename);
                if (fname.isEmpty()) fname = "photo_" + System.currentTimeMillis() + ".jpg";

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Images.Media.DISPLAY_NAME, fname);
                    cv.put(MediaStore.Images.Media.MIME_TYPE, mime);
                    cv.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/" + GALLERY_ROOT + "/" + album);
                    cv.put(MediaStore.Images.Media.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return 0;
                    OutputStream os = null;
                    try {
                        os = getContentResolver().openOutputStream(uri);
                        if (os == null) {
                            try { getContentResolver().delete(uri, null, null); } catch (Exception e) { }
                            return 0;
                        }
                        os.write(bytes);
                        os.flush();
                        os.close();
                        os = null;
                        ContentValues done = new ContentValues();
                        done.put(MediaStore.Images.Media.IS_PENDING, 0);
                        getContentResolver().update(uri, done, null, null);
                        return 1;
                    } catch (Exception e) {
                        if (os != null) { try { os.close(); } catch (Exception e2) { } }
                        try { getContentResolver().delete(uri, null, null); } catch (Exception e3) { }
                        return 0;
                    }
                } else {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                            != PackageManager.PERMISSION_GRANTED) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                requestPermissions(new String[]{
                                        android.Manifest.permission.WRITE_EXTERNAL_STORAGE
                                }, REQ_STORAGE_WRITE);
                            }
                        });
                        return 0;
                    }
                    File dir = new File(
                            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                            GALLERY_ROOT + "/" + album);
                    if (!dir.exists() && !dir.mkdirs()) return 0;
                    File f = uniqueFile(dir, fname);
                    FileOutputStream fos = null;
                    try {
                        fos = new FileOutputStream(f);
                        fos.write(bytes);
                        fos.flush();
                        fos.close();
                        fos = null;
                        try {
                            MediaScannerConnection.scanFile(MainActivity.this,
                                    new String[]{ f.getAbsolutePath() }, new String[]{ mime }, null);
                        } catch (Exception eScan) { }
                        return 1;
                    } catch (Exception e) {
                        if (fos != null) { try { fos.close(); } catch (Exception e2) { } }
                        return 0;
                    }
                }
            } catch (Throwable t) {
                return 0;
            }
        }
    }

    private void closeLocked(boolean deletePartial) {        if (dlOut != null) {
            try { dlOut.close(); } catch (Exception e) { }
            dlOut = null;
        }
        if (dlMediaUri != null) {
            try { getContentResolver().delete(dlMediaUri, null, null); } catch (Exception e) { }
            dlMediaUri = null;
        }
        if (deletePartial && dlFile != null) {
            try { dlFile.delete(); } catch (Exception e) { }
        }
        dlFile = null;
        dlDisplayName = "";
    }

    /**
     * v12: 파일·앨범 이름 정제 — @JavascriptInterface 로 들어온 모든 이름에 적용한다.
     * 제어문자 제거, 경로 구분자(/ \\)·예약문자 '_' 치환, '..' 경로 순회 제거, 앞쪽 점 제거, 120자 제한.
     * 정제 후 비면 빈 문자열을 돌려주고 호출부가 기본 이름을 붙인다.
     */
    private static String sanitizeName(String name) {
        String s = name == null ? "" : name.trim();
        if (s.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) continue;
            if (c == '\\' || c == '/' || c == ':' || c == '*' || c == '?'
                    || c == '"' || c == '<' || c == '>' || c == '|') {
                sb.append('_');
            } else {
                sb.append(c);
            }
        }
        String out = sb.toString();
        while (out.contains("..")) out = out.replace("..", ".");   // 상위 경로 이동 불가
        out = out.trim();
        while (out.startsWith(".")) out = out.substring(1);
        if (out.isEmpty()) return "";
        if (out.length() > 120) {
            String ext = "";
            int dot = out.lastIndexOf('.');
            if (dot > 0 && out.length() - dot <= 10) ext = out.substring(dot);
            out = out.substring(0, Math.max(1, 120 - ext.length())) + ext;
        }
        return out;
    }

    private static File uniqueFile(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        String base = name;
        String ext = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0) {
            base = name.substring(0, dot);
            ext = name.substring(dot);
        }
        for (int i = 1; i < 10000; i++) {
            File cand = new File(dir, base + " (" + i + ")" + ext);
            if (!cand.exists()) return cand;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + ext);
    }

    /* ================================================================== */
    /* 공통                                                                */
    /* ================================================================== */

    private void toast(final String msg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
                } catch (Exception e) { }
            }
        });
    }

    /** 뒤로가기: 열린 시트/상세를 먼저 닫고, 없으면 WebView 히스토리 → 앱 종료 */
    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        final String js = "(function(){try{"
                + "var ids=['backdrop','addBackdrop','filterBackdrop','burstBackdrop','albumBackdrop'];var open=false;"
                + "for(var i=0;i<ids.length;i++){var el=document.getElementById(ids[i]);if(el&&!el.hidden)open=true;}"
                + "if(document.querySelector('dialog[open]'))open=true;"
                + "if(document.body&&document.body.classList.contains('sheet-open'))open=true;"
                + "if(!open){var q=document.querySelector('.sheet:not([hidden]), .modal:not([hidden])');if(q)open=true;}"
                + "if(open){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return 'closed';}"
                + "return 'exit';}catch(e){return 'exit';}})()";
        webView.evaluateJavascript(js, new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (value != null && value.indexOf("closed") >= 0) return;
                moveTaskToBack(true);
            }
        });
    }
}
