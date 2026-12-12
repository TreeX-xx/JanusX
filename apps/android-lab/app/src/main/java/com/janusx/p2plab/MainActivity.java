package com.janusx.p2plab;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.google.zxing.integration.android.IntentIntegrator;
import com.google.zxing.integration.android.IntentResult;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.UUID;

import static com.janusx.p2plab.WebRtcTransport.json;

// Note: .agents/notes/remote/mobile/mobile-conversation-updates.md
public final class MainActivity extends Activity implements LabTransport.Listener {
    private static final int CAMERA_PERMISSION_REQUEST = 2049;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String, JSONObject> sessions = new LinkedHashMap<>();
    private final StringBuilder connectionLog = new StringBuilder();
    private TerminalView terminal;
    private LinearLayout root, recovery;
    private TextView failureText, logView;
    private AlertDialog logDialog;
    private LabTransport transport;
    private SignalNetworkCheck networkCheck;
    private int connectionGeneration, networkCheckGeneration;
    private boolean destroyed, dataOpen;
    private String phase = "idle", screen = "device", notice = "", terminalStatus = "";
    private String workspace = "", desktop = "", selected = "", resumeTerminal = "";
    private String invitation = "", signalUrl = "", deviceId, savedInvite, deviceToken, appearance;
    private JSONObject activePairing;
    private String createRequest = "", createTitle = "", inputRequest = "", inputTerminal = "", inputSubmitted = "";
    private final Runnable timeout = () -> {
        if (transport != null && !approved()) endConnection("timeout", dataOpen ? "电脑未响应设备授权请求，请重新连接。" : transport.timeoutHint());
    };
    private final Runnable approvalExpiry = () -> {
        if ("pending".equals(phase)) endConnection("expired", "请扫描电脑上最新的配对码。");
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        deviceId = getPreferences(0).getString("deviceId", "");
        if (deviceId.isEmpty()) {
            deviceId = UUID.randomUUID().toString();
            getPreferences(0).edit().putString("deviceId", deviceId).apply();
        }
        deviceToken = getPreferences(0).getString("deviceToken", "");
        savedInvite = getPreferences(0).getString("pairedInvite", "");
        appearance = getPreferences(0).getString("appearance", "system");
        invitation = getPreferences(0).getString("pairingPayload", "");
        signalUrl = BuildConfig.DEFAULT_SIGNAL_URL;
        if (BuildConfig.DEBUG && getIntent().hasExtra("invite")) invitation = getIntent().getStringExtra("invite");
        if (BuildConfig.DEBUG && getIntent().hasExtra("signalUrl")) signalUrl = getIntent().getStringExtra("signalUrl");

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return insets;
        });
        recovery = new LinearLayout(this);
        recovery.setOrientation(LinearLayout.VERTICAL);
        recovery.setPadding(dp(20), dp(20), dp(20), 0);
        failureText = new TextView(this);
        recovery.addView(failureText);
        Button retry = new Button(this); retry.setText("同步"); retry.setOnClickListener(v -> terminal.sync()); recovery.addView(retry);
        Button logs = new Button(this); logs.setText("连接记录"); logs.setOnClickListener(v -> showLog()); recovery.addView(logs);
        recovery.setVisibility(View.GONE);
        root.addView(recovery);
        terminal = new TerminalView(this, new TerminalView.Listener() {
            public void ready() { recovery.setVisibility(View.GONE); terminal.setVisibility(View.VISIBLE); render(); }
            public void resync() { subscribe(); }
            public void status(String text) {
                log("TERMINAL " + text);
                if ("terminal".equals(screen) && !selected.isEmpty() && !text.startsWith("WebView=")) { terminalStatus = text; render(); }
            }
            public void failed(String text) {
                log("TERMINAL " + text); failureText.setText(text);
                terminal.setVisibility(View.GONE); recovery.setVisibility(View.VISIBLE);
            }
            public void action(String name, String value) { handleAction(name, value); }
        });
        root.addView(terminal, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        applyAppearance();
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> terminal.back(this::finish));
        if (BuildConfig.DEBUG && getIntent().getBooleanExtra("autoconnect", false)) connect(invitation, true);
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private boolean approved() { return "online".equals(phase); }
    private boolean dark() {
        return "dark".equals(appearance) || ("system".equals(appearance) &&
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
    }
    private void applyAppearance() {
        boolean dark = dark();
        int color = dark ? Color.rgb(15, 15, 15) : Color.WHITE;
        root.setBackgroundColor(color);
        terminal.setBackgroundColor(color);
        failureText.setTextColor(dark ? Color.WHITE : Color.BLACK);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(color);
            getWindow().setNavigationBarColor(color);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), root);
        controller.setAppearanceLightStatusBars(!dark);
        controller.setAppearanceLightNavigationBars(!dark);
        render();
    }
    @Override public void onConfigurationChanged(Configuration config) { super.onConfigurationChanged(config); applyAppearance(); }
    private void render() {
        if (destroyed || terminal == null) return;
        JSONArray rows = new JSONArray();
        for (JSONObject item : sessions.values()) rows.put(item);
        terminal.update(json("phase", phase, "screen", screen, "notice", notice, "terminalStatus", terminalStatus,
            "sessions", rows, "selected", selected, "workspace", workspace, "desktop", desktop, "phone", Build.MODEL,
            "creating", !createRequest.isEmpty(), "sending", !inputRequest.isEmpty(), "lanOnly", BuildConfig.LAN_ONLY,
            "remembered", !savedInvite.isEmpty(), "retryable", !invitation.isEmpty() &&
                ("offline".equals(phase) || "timeout".equals(phase) || "error".equals(phase)),
            "dark", dark(), "appearance", appearance));
    }
    private void handleAction(String name, String value) {
        switch (name) {
            case "appearance":
                if (!("dark".equals(value) || "light".equals(value) || "system".equals(value))) return;
                appearance = value; getPreferences(0).edit().putString("appearance", value).apply(); applyAppearance(); return;
            case "log": showLog(); return;
            case "diagnostics": diagnostics(); return;
            case "device": screen = "device"; render(); return;
            case "disconnect": endConnection("offline", "电脑上的终端仍在运行，可重新连接。"); return;
            case "pairing":
                if (transport == null) { phase = "idle"; notice = ""; render(); } return;
            case "scan": if (transport == null) scanPairing(); return;
            case "pair": if (transport == null) connect(value.trim(), false); return;
            case "reconnect":
                if (transport == null) connect("idle".equals(phase) ? getPreferences(0).getString("pairingPayload", "") : invitation, true);
                return;
        }
        if (!approved()) return;
        switch (name) {
            case "sessions": screen = "sessions"; terminalStatus = ""; render(); break;
            case "create": createTerminal(value); break;
            case "select": if (sessions.containsKey(value)) selectTerminal(value); break;
            case "sync": terminal.sync(); break;
            case "input":
            case "key":
                try {
                    JSONObject command = new JSONObject(value);
                    JSONObject current = sessions.get(selected);
                    if (!"terminal".equals(screen) || current == null || !current.optBoolean("alive") || !selected.equals(command.optString("id"))) return;
                    if ("input".equals(name)) sendInput(command.getString("text"));
                    else send(json("id", requestId(), "method", "key", "terminalId", selected, "key", command.getString("key")));
                } catch (JSONException ignored) { terminalStatus = "输入无效，请重试"; render(); }
        }
    }
    private String requestId() { return UUID.randomUUID().toString(); }
    private boolean send(JSONObject message) {
        if (approved() && transport != null && transport.send(message.toString())) return true;
        terminalStatus = "发送失败，请检查连接后重试"; render(); return false;
    }
    private void createTerminal(String title) {
        if (!createRequest.isEmpty() || title.length() > 80) return;
        String id = requestId();
        if (send(json("id", id, "method", "create", "title", title))) {
            createRequest = id; createTitle = title; terminalStatus = "正在电脑启动 Claude Code…"; render();
        }
    }
    private void selectTerminal(String id) {
        screen = "terminal";
        if (id.equals(selected)) { render(); return; }
        selected = id; terminalStatus = "正在同步电脑输出";
        terminal.select(id); render(); subscribe();
    }
    private void subscribe() {
        if (approved() && sessions.containsKey(selected)) send(json("id", requestId(), "method", "subscribe", "terminalId", selected));
    }
    private void sendInput(String text) {
        if (!inputRequest.isEmpty() || text.trim().isEmpty() || text.length() > 4000) return;
        String id = requestId();
        if (send(json("id", id, "method", "input", "terminalId", selected, "text", text))) {
            inputRequest = id; inputTerminal = selected; inputSubmitted = text; render();
            getSystemService(InputMethodManager.class).hideSoftInputFromWindow(terminal.getWindowToken(), 0);
        }
    }

    private void scanPairing() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA_PERMISSION_REQUEST); return;
        }
        new IntentIntegrator(this).setCaptureActivity(PairingCaptureActivity.class).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
            .setPrompt("将电脑「手机远程」面板中的二维码放入框内").setBeepEnabled(false).setBarcodeImageEnabled(false)
            .setOrientationLocked(false).initiateScan();
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != CAMERA_PERMISSION_REQUEST) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) scanPairing();
        else endConnection("camera", "可在系统设置中允许使用相机，也可以粘贴配对信息。");
    }
    @Override protected void onActivityResult(int code, int resultCode, Intent data) {
        IntentResult result = IntentIntegrator.parseActivityResult(code, resultCode, data);
        if (result == null) { super.onActivityResult(code, resultCode, data); return; }
        if (result.getContents() != null) connect(result.getContents().trim(), false);
        else { notice = "扫码已取消，可重新扫码或粘贴配对信息。"; render(); }
    }
    private JSONObject validatePairing(String payload, boolean reconnect) throws JSONException {
        if (payload.length() > 8192) throw new IllegalArgumentException("配对信息过长");
        JSONObject qr = new JSONObject(payload);
        if (qr.getInt("v") != 1) throw new IllegalArgumentException("不支持的配对版本");
        String url = qr.getString("signalUrl"); Uri uri = Uri.parse(url);
        if (url.length() > 2048 || uri.getHost() == null || uri.getUserInfo() != null ||
            !("wss".equals(uri.getScheme()) || (BuildConfig.DEBUG && "ws".equals(uri.getScheme())))) throw new IllegalArgumentException("信令地址无效");
        if (!qr.getString("invite").matches("[a-f0-9]{48}") || !qr.getString("secret").matches("[a-f0-9]{64}"))
            throw new IllegalArgumentException("不是有效的 JanusX 配对信息");
        String stun = qr.optString("stun", "");
        if (!stun.isEmpty() && !stun.matches("stun:[^\\s]+")) throw new IllegalArgumentException("STUN 地址无效");
        RemoteScope.validate(url, stun);
        if (qr.getLong("expiresAt") <= System.currentTimeMillis() && !(reconnect && !deviceToken.isEmpty() && savedInvite.equals(qr.getString("invite"))))
            throw new IllegalArgumentException("二维码已过期，请扫描电脑上的新配对码");
        return qr;
    }
    private void connect(String payload, boolean reconnect) {
        if (payload == null) return;
        JSONObject qr;
        try { qr = validatePairing(payload, reconnect); }
        catch (JSONException e) { notice = "配对信息格式不正确，请粘贴完整的 JanusX 配对 JSON。"; render(); return; }
        catch (IllegalArgumentException e) {
            notice = e.getMessage();
            if (notice.contains("已过期")) phase = "expired";
            log(notice); render(); return;
        }
        stopNetworkCheck();
        disconnect();
        invitation = payload; activePairing = qr; signalUrl = qr.optString("signalUrl");
        phase = "signal"; screen = "device"; notice = ""; render();
        final int generation = connectionGeneration;
        try {
            transport = new WebRtcTransport(this, new LabTransport.Listener() {
                public void onStatus(String text) { handler.post(() -> { if (generation == connectionGeneration && !destroyed) MainActivity.this.onStatus(text); }); }
                public void onMessage(String message) { handler.post(() -> { if (generation == connectionGeneration && !destroyed) MainActivity.this.onMessage(message); }); }
            });
            transport.connect(signalUrl, qr.optString("invite"), qr.optString("stun"), qr.optString("secret"));
            handler.postDelayed(timeout, 75000);
        } catch (RuntimeException e) { endConnection("error", "连接失败，请检查配对信息和信令地址。"); }
    }
    private void disconnect() {
        connectionGeneration++;
        handler.removeCallbacks(timeout); handler.removeCallbacks(approvalExpiry);
        if (!selected.isEmpty()) resumeTerminal = selected;
        dataOpen = false; activePairing = null;
        if (transport != null) { transport.close(); transport = null; }
        createRequest = ""; inputRequest = ""; inputSubmitted = ""; inputTerminal = "";
        sessions.clear(); selected = ""; workspace = ""; desktop = ""; terminalStatus = "";
        if (terminal != null) terminal.select("");
    }
    private void endConnection(String next, String message) {
        boolean unconfirmed = !inputRequest.isEmpty();
        disconnect();
        phase = next; screen = "device";
        notice = message + (unconfirmed ? " 输入是否送达尚未确认，请在重连后检查终端。" : "");
        log(notice); render();
    }

    @Override public void onStatus(String status) {
        log(status);
        if (status.equals("DATA OPEN") && activePairing != null) {
            dataOpen = true;
            String token = savedInvite.equals(activePairing.optString("invite")) ? deviceToken : "";
            if (!transport.send(json("type", "hello", "id", "hello-" + deviceId, "deviceId", deviceId, "name", "Android",
                    "secret", activePairing.optString("secret"), "token", token).toString())) endConnection("error", "设备授权请求发送失败，请重试。");
        } else if (status.contains("DATA CLOSED") || status.contains("PEER FAILED") || status.contains("ICE FAILED") || status.contains("Desktop left")
                || status.startsWith("SIGNAL failed") || status.startsWith("SIGNAL rejected") || status.startsWith("SIGNAL closed")) {
            if (dataOpen && status.startsWith("SIGNAL")) return;
            if (status.startsWith("SIGNAL rejected")) endConnection("error", "信令服务拒绝了配对信息，请扫描电脑当前的配对码。");
            else if (status.startsWith("SIGNAL")) endConnection("offline", transport.timeoutHint());
            else endConnection("offline", "与电脑的直连已断开。请检查两端网络后重新连接。");
        } else if ("signal".equals(phase) && (status.startsWith("SIGNAL joined") || status.startsWith("SDP desktop verified"))) {
            phase = "direct"; render();
        }
    }
    @Override public void onMessage(String raw) {
        try {
            JSONObject data = new JSONObject(raw);
            String type = data.optString("type");
            Log.i("JanusXP2P", "RECV " + type);
            switch (type) {
                case "approved": if (activePairing != null && dataOpen) welcome(data); return;
                case "pending":
                    if (activePairing == null || !dataOpen || approved()) return;
                    log("设备已申请配对，等待电脑批准");
                    phase = "pending"; handler.removeCallbacks(timeout); handler.removeCallbacks(approvalExpiry);
                    long remaining = activePairing.optLong("expiresAt") - System.currentTimeMillis();
                    handler.postDelayed(approvalExpiry, Math.max(0, Math.min(remaining, Integer.MAX_VALUE))); render(); return;
                case "revoked":
                    if (activePairing != null && savedInvite.equals(activePairing.optString("invite"))) {
                        savedInvite = ""; deviceToken = "";
                        getPreferences(0).edit().remove("pairedInvite").remove("deviceToken").remove("pairingPayload").apply();
                    }
                    resumeTerminal = ""; invitation = ""; endConnection("revoked", "如需再次访问，请在电脑端重新配对。"); return;
                case "rejected": endConnection("denied", "请与电脑端确认后重新配对。"); return;
                case "error":
                    if (!approved()) endConnection("error", data.optString("message", "电脑返回错误"));
                    else { terminalStatus = data.optString("message", "电脑返回错误"); render(); }
                    return;
            }
            if (!approved()) return;
            String id = data.optString("terminalId");
            if (type.equals("result")) result(data);
            if ((type.equals("output") || type.startsWith("replay-")) && selected.equals(id)) terminal.receive(data);
            if ((type.equals("exit") || (type.equals("replay-end") && !data.optBoolean("alive", true))) && sessions.containsKey(id)) {
                sessions.get(id).put("alive", false);
                if (selected.equals(id)) terminalStatus = "终端已退出，可查看历史输出";
                render();
            }
        } catch (JSONException e) { log("RECV invalid application message"); }
    }
    private void welcome(JSONObject data) throws JSONException {
        handler.removeCallbacks(timeout); handler.removeCallbacks(approvalExpiry);
        workspace = data.optString("workspaceName", data.getString("workspaceId"));
        desktop = data.optString("desktopName", "JanusX 桌面");
        savedInvite = activePairing.getString("invite"); deviceToken = data.getString("token");
        getPreferences(0).edit().putString("deviceToken", deviceToken).putString("pairedInvite", savedInvite).putString("pairingPayload", invitation).apply();
        sessions.clear();
        JSONArray items = data.optJSONArray("terminals");
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            addSession(item.getString("id"), item.optInt("pid"), item.optString("title"), item.optBoolean("alive"));
        }
        phase = "online"; screen = "device"; notice = ""; terminalStatus = "";
        log("电脑已授权工作区「" + workspace + "」");
        if (sessions.containsKey(resumeTerminal)) selectTerminal(resumeTerminal);
        else render();
        resumeTerminal = "";
    }
    private void addSession(String id, int pid, String title, boolean alive) {
        sessions.put(id, json("id", id, "pid", pid, "alive", alive, "title", title.trim().isEmpty() ? "Claude · " + pid : title));
    }
    private void result(JSONObject reply) throws JSONException {
        String id = reply.optString("id");
        if (id.isEmpty()) return;
        boolean ok = reply.optBoolean("ok");
        if (id.equals(createRequest)) {
            createRequest = "";
            JSONObject item = reply.optJSONObject("value");
            if (ok && item != null && item.optInt("pid") > 0) {
                String terminalId = item.getString("terminalId");
                addSession(terminalId, item.getInt("pid"), item.optString("title", createTitle), true);
                selectTerminal(terminalId);
                log("TERMINAL created " + terminalId + " pid=" + item.getInt("pid"));
            }
        } else if (id.equals(inputRequest)) {
            inputRequest = "";
            if (ok) {
                terminal.delivered(inputTerminal, inputSubmitted);
                if ("terminal".equals(screen) && selected.equals(inputTerminal)) terminalStatus = "输入已送达电脑";
            }
            inputTerminal = ""; inputSubmitted = "";
        }
        if (!ok) { terminalStatus = "电脑返回错误：" + reply.optString("error", "请求失败"); log(terminalStatus); }
        render();
    }

    private void diagnostics() {
        EditText address = new EditText(this);
        address.setSingleLine(); address.setHint("信令地址"); address.setText(signalUrl);
        new AlertDialog.Builder(this).setTitle("连接诊断").setView(address).setNegativeButton("关闭", null)
            .setNeutralButton("检查 UDP 路径", (d, w) -> { showLog(); if (transport != null) transport.inspectPath(); else log("请连接电脑后检查 UDP 路径"); })
            .setPositiveButton("检查信令网络", (d, w) -> checkNetwork(address.getText().toString().trim())).show();
    }
    private void checkNetwork(String url) {
        showLog();
        if (transport != null) { log("请先断开，再检查信令网络"); return; }
        stopNetworkCheck();
        try {
            RemoteScope.validate(url, "");
            final int generation = networkCheckGeneration;
            networkCheck = new SignalNetworkCheck(this, text -> handler.post(() -> {
                if (!destroyed && generation == networkCheckGeneration) log(text);
            }));
            networkCheck.start(url);
        } catch (IllegalArgumentException e) { stopNetworkCheck(); log("NET 地址无效，请检查信令地址"); }
    }
    private void stopNetworkCheck() {
        networkCheckGeneration++;
        if (networkCheck != null) { networkCheck.close(); networkCheck = null; }
    }
    private void log(String text) {
        Log.i("JanusXP2P", text); connectionLog.append(text).append('\n');
        if (connectionLog.length() > 24000) connectionLog.delete(0, connectionLog.indexOf("\n", connectionLog.length() - 24000) + 1);
        if (logView != null) logView.setText(connectionLog.toString());
    }
    private void showLog() {
        if (logDialog != null && logDialog.isShowing()) return;
        ScrollView scroll = new ScrollView(this); logView = new TextView(this);
        logView.setTextSize(13); logView.setPadding(dp(16), dp(12), dp(16), dp(12)); logView.setTextIsSelectable(true);
        logView.setText(connectionLog.length() == 0 ? "暂无连接记录" : connectionLog.toString()); scroll.addView(logView);
        logDialog = new AlertDialog.Builder(this).setTitle("连接记录 · " + BuildConfig.VERSION_NAME).setView(scroll)
            .setPositiveButton("关闭", null).setNeutralButton("复制全部", null).create();
        logDialog.setOnDismissListener(d -> { logView = null; logDialog = null; }); logDialog.show();
        logDialog.getWindow().setLayout(-1, (int) (getResources().getDisplayMetrics().heightPixels * 0.85));
        logDialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("JanusX 连接记录", "Android " + BuildConfig.VERSION_NAME + "\n" + connectionLog));
            Toast.makeText(this, "已复制完整连接记录", Toast.LENGTH_SHORT).show();
        });
    }
    @Override public void onBackPressed() { terminal.back(super::onBackPressed); }
    @Override public void onStop() {
        stopNetworkCheck();
        if (transport != null) endConnection("offline", "已暂停连接，返回后可重新连接电脑。");
        super.onStop();
    }
    @Override public void onDestroy() {
        destroyed = true; if (logDialog != null) logDialog.dismiss();
        stopNetworkCheck(); disconnect();
        if (terminal != null) { root.removeView(terminal); terminal.destroy(); }
        super.onDestroy();
    }
}
