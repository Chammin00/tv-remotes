package com.tvremotes.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.webkit.JavascriptInterface
import androidx.activity.result.contract.ActivityResultContracts
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var webView: WebView
    private lateinit var store: DeviceStore
    private lateinit var adbDriver: AdbDriver
    private lateinit var webOSDriver: WebOSDriver
    private lateinit var rokuDriver: RokuDriver
    private lateinit var samsungDriver: SamsungDriver
    private lateinit var braviaDriver: BraviaDriver

    private val voiceLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            val spoken = matches?.firstOrNull()?.trim().orEmpty()
            if (spoken.isNotEmpty() && ::webView.isInitialized) {
                val quoted = JSONObject.quote(spoken)
                webView.evaluateJavascript("window.__onVoiceResult && window.__onVoiceResult($quoted);", null)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        store = DeviceStore(this)
        adbDriver = AdbDriver(this)
        webOSDriver = WebOSDriver()
        rokuDriver = RokuDriver()
        samsungDriver = SamsungDriver()
        braviaDriver = BraviaDriver()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#111214"))
            webChromeClient = WebChromeClient()
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            settings.allowFileAccess = true
            addJavascriptInterface(AndroidBridge(), "AndroidBridge")
            loadUrl("file:///android_asset/web/index.html")
        }

        setContentView(webView)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.evaluateJavascript("window.__onAppResume && window.__onAppResume();", null)
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            webView.evaluateJavascript("window.__onHardwareVolume && window.__onHardwareVolume('vol_up');", null)
            return true
        }
        if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            webView.evaluateJavascript("window.__onHardwareVolume && window.__onHardwareVolume('vol_down');", null)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
        adbDriver.closeAll()
        webOSDriver.closeAll()
        samsungDriver.closeAll()
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun vibrate() {
            runOnUiThread {
                webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
            }
        }

        @JavascriptInterface
        fun openScreenMirror(): Boolean {
            return try {
                runOnUiThread {
                    val smartView = packageManager.getLaunchIntentForPackage("com.samsung.android.smartmirroring")
                    val intent = smartView ?: Intent(Settings.ACTION_CAST_SETTINGS)
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    runCatching { startActivity(intent) }.onFailure {
                        runCatching {
                            startActivity(Intent(Settings.ACTION_CAST_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                    }
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun getClipboardText(): String {
            return try {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                val clip = cm?.primaryClip
                if (clip != null && clip.itemCount > 0) {
                    clip.getItemAt(0).coerceToText(this@MainActivity)?.toString()?.trim().orEmpty()
                } else {
                    ""
                }
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun startVoiceInput(): Boolean {
            return try {
                runOnUiThread {
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak to search on TV")
                    }
                    runCatching { voiceLauncher.launch(intent) }
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun call(reqId: String, method: String, path: String, bodyJson: String) {
            scope.launch {
                val (ok, payload) = try {
                    val result = dispatch(method.uppercase(), path, bodyJson)
                    true to result.toString()
                } catch (e: Throwable) {
                    val err = JSONObject().put("error", e.message ?: "Command failed")
                    false to err.toString()
                }
                val escapedPayload = JSONObject.quote(payload)
                val escapedId = JSONObject.quote(reqId)
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.__onAndroidResponse($escapedId, $ok, $escapedPayload);",
                        null
                    )
                }
            }
        }
    }

    private fun dispatch(method: String, path: String, bodyJson: String): JSONObject {
        val body = if (bodyJson.isNotBlank()) JSONObject(bodyJson) else JSONObject()

        if (method == "GET" && path == "/api/state") {
            return JSONObject().apply {
                put("devices", store.toJsonArray())
                put("apps", AppCatalog.toJsonArray())
                put("profile", store.loadProfile())
                put("adbAvailable", true)
                put("standaloneApk", true)
                put("lanUrls", JSONArray())
            }
        }

        if (method == "PUT" && path == "/api/profile") {
            return JSONObject().put("profile", store.saveProfile(body))
        }

        if (method == "PUT" && path == "/api/active") {
            val activeId = body.optString("deviceId", "").trim()
            if (activeId.isNotEmpty()) {
                store.setActiveDeviceId(activeId)
                TvRemoteWidgetProvider.refreshAll(this)
            }
            return JSONObject().put("ok", true)
        }

        if (method == "GET" && path == "/api/backup") {
            return store.exportBackup()
        }

        if (method == "POST" && path == "/api/backup") {
            val res = store.importBackup(body)
            TvRemoteWidgetProvider.refreshAll(this)
            return res
        }

        if (method == "POST" && path == "/api/discover") {
            val found = LanDiscovery.discover(this)
            for (i in 0 until found.length()) {
                val item = found.optJSONObject(i) ?: continue
                if (item.optString("mac", "").isBlank()) {
                    val mac = WakeOnLan.lookupMacForIp(item.optString("ip", ""))
                    if (mac.isNotEmpty()) item.put("mac", mac)
                }
            }
            return JSONObject().put("devices", found)
        }

        if (method == "POST" && path == "/api/devices/bulk") {
            val items = body.optJSONArray("devices") ?: JSONArray()
            val location = body.optString("location", "Home").trim().ifEmpty { "Home" }
            for (i in 0 until items.length()) {
                val item = items.optJSONObject(i) ?: continue
                if (item.optString("mac", "").isBlank()) {
                    val mac = WakeOnLan.lookupMacForIp(item.optString("ip", ""))
                    if (mac.isNotEmpty()) item.put("mac", mac)
                }
            }
            return store.bulkAddDevices(items, location)
        }

        if (method == "POST" && path == "/api/devices/all-off") {
            val devices = store.loadDevices()
            val live = devices.filter { it.ip.isNotBlank() && !it.demoMode }
            if (live.isEmpty()) {
                return JSONObject()
                    .put("ok", true)
                    .put("demo", true)
                    .put("message", "[Demo] Sent Power Off to all ${devices.size} remotes.")
            }
            var succeeded = 0
            live.forEach { d ->
                val cb: (String) -> Unit = { k -> store.updateDevice(d.id, JSONObject().put("clientKey", k)) }
                val res = runCatching {
                    when (d.type) {
                        "webos" -> webOSDriver.sendKey(d, "power", cb)
                        "roku" -> rokuDriver.sendKey(d, "power")
                        "samsung" -> samsungDriver.sendKey(d, "power", cb)
                        "bravia" -> braviaDriver.sendKey(d, "power")
                        else -> adbDriver.sendKey(d, "power")
                    }
                }
                if (res.isSuccess) succeeded++
            }
            return JSONObject()
                .put("ok", true)
                .put("count", succeeded)
                .put("message", "Powered off $succeeded of ${live.size} TV${if (live.size == 1) "" else "s"}.")
        }

        if (method == "POST" && path == "/api/devices") {
            if (body.optString("mac", "").isBlank() && body.optString("ip", "").isNotBlank()) {
                val mac = WakeOnLan.lookupMacForIp(body.optString("ip", ""))
                if (mac.isNotEmpty()) body.put("mac", mac)
            }
            return store.createDeviceWithDedup(body)
        }

        val regex = Regex("^/api/devices/([^/]+)(?:/([^/]+))?$")
        val match = regex.matchEntire(path)
            ?: throw IllegalArgumentException("Unknown API route: $path")
        val deviceId = java.net.URLDecoder.decode(match.groupValues[1], "UTF-8")
        val subAction = match.groupValues[2]

        if (method == "PUT" && subAction.isEmpty()) {
            val updated = store.updateDevice(deviceId, body)
                ?: throw IllegalArgumentException("Device not found")
            return JSONObject()
                .put("device", updated.toJson())
                .put("devices", store.toJsonArray())
        }

        if (method == "DELETE" && subAction.isEmpty()) {
            if (!store.deleteDevice(deviceId)) {
                throw IllegalArgumentException("Device not found")
            }
            return JSONObject()
                .put("ok", true)
                .put("devices", store.toJsonArray())
        }

        val device = store.getDevice(deviceId)
            ?: throw IllegalArgumentException("Device not found")

        val saveClientKey: (String) -> Unit = { key ->
            store.updateDevice(device.id, JSONObject().put("clientKey", key))
        }

        if (method == "POST" && subAction == "connect") {
            if (device.demoMode || device.ip.isBlank()) {
                return JSONObject().apply {
                    put("connected", true)
                    put("demo", true)
                    put(
                        "message",
                        if (device.ip.isNotBlank())
                            "Demo Mode active for ${device.name}. Turn off Demo Mode in Settings for live control."
                        else
                            "Demo Mode active. Tap Settings to enter ${device.name}'s IP address."
                    )
                }
            }
            if (device.mac.isBlank() && device.ip.isNotBlank()) {
                val mac = WakeOnLan.lookupMacForIp(device.ip)
                if (mac.isNotEmpty()) store.updateDevice(device.id, JSONObject().put("mac", mac))
            }
            return when (device.type) {
                "webos" -> webOSDriver.connect(device, saveClientKey)
                "roku" -> rokuDriver.connect(device)
                "samsung" -> samsungDriver.connect(device, saveClientKey)
                "bravia" -> braviaDriver.connect(device)
                else -> adbDriver.connect(device)
            }
        }

        if (method == "POST" && subAction == "wake") {
            if (device.demoMode || device.ip.isBlank()) {
                return JSONObject()
                    .put("ok", true)
                    .put("demo", true)
                    .put("message", "[Demo] Sent Wake-on-LAN to ${device.name}")
            }
            if (device.type == "adb") {
                return adbDriver.sendKey(device, "power")
            }
            if (device.type == "bravia") {
                val res = runCatching { braviaDriver.wake(device) }.getOrNull()
                if (res != null) return res
            }
            var mac = device.mac
            if (mac.isBlank()) {
                mac = WakeOnLan.lookupMacForIp(device.ip)
                if (mac.isNotEmpty()) store.updateDevice(device.id, JSONObject().put("mac", mac))
            }
            return WakeOnLan.send(mac)
        }

        if (method == "POST" && subAction == "pointer") {
            val kind = body.optString("kind", "move")
            val dx = body.optDouble("dx", 0.0)
            val dy = body.optDouble("dy", 0.0)
            if (device.demoMode || device.ip.isBlank()) {
                return JSONObject()
                    .put("ok", true)
                    .put("demo", true)
                    .put("message", if (kind == "click") "[Demo] ${device.name}: Tap / Click" else "[Demo] ${device.name}: Pointer")
            }
            return when {
                device.type == "webos" -> webOSDriver.sendPointer(device, kind, dx, dy, saveClientKey)
                kind == "click" -> when (device.type) {
                    "bravia" -> braviaDriver.sendKey(device, "ok")
                    "roku" -> rokuDriver.sendKey(device, "ok")
                    "samsung" -> samsungDriver.sendKey(device, "ok", saveClientKey)
                    else -> adbDriver.sendKey(device, "ok")
                }
                else -> JSONObject().put("ok", true)
            }
        }

        if (method == "POST" && subAction == "key") {
            val action = body.optString("action")
            if (action.isBlank()) throw IllegalArgumentException("Missing key action")
            if (device.demoMode || device.ip.isBlank()) {
                return JSONObject()
                    .put("ok", true)
                    .put("demo", true)
                    .put("message", "[Demo] ${device.name}: ${action.replace('_', ' ').uppercase()}")
            }
            return when (device.type) {
                "webos" -> webOSDriver.sendKey(device, action, saveClientKey)
                "roku" -> rokuDriver.sendKey(device, action)
                "samsung" -> samsungDriver.sendKey(device, action, saveClientKey)
                "bravia" -> braviaDriver.sendKey(device, action)
                else -> adbDriver.sendKey(device, action)
            }
        }

        if (method == "POST" && subAction == "launch") {
            val appId = body.optString("appId")
            val appDef = AppCatalog.byId(appId)
                ?: throw IllegalArgumentException("Unknown app: $appId")
            val overrideTarget = device.appOverrides[appDef.id]
            if (device.demoMode || device.ip.isBlank()) {
                val label = overrideTarget?.ifBlank { null }
                    ?: if (device.type == "webos") appDef.webosIds.first() else appDef.adbPackages.first()
                return JSONObject()
                    .put("ok", true)
                    .put("demo", true)
                    .put("target", label)
                    .put("message", "[Demo] Launching ${appDef.name} on ${device.name} ($label)")
            }
            if (device.type == "webos") {
                return try {
                    webOSDriver.launchApp(device, appDef, overrideTarget, saveClientKey)
                } catch (firstErr: Throwable) {
                    var mac = device.mac
                    if (mac.isBlank() && device.ip.isNotBlank()) {
                        mac = WakeOnLan.lookupMacForIp(device.ip)
                        if (mac.isNotEmpty()) store.updateDevice(device.id, JSONObject().put("mac", mac))
                    }
                    if (mac.isBlank()) throw firstErr

                    WakeOnLan.send(mac)
                    for (attempt in 0 until 4) {
                        Thread.sleep(2200)
                        val retry = runCatching {
                            webOSDriver.launchApp(device, appDef, overrideTarget, saveClientKey)
                        }.getOrNull()
                        if (retry != null) {
                            retry.put("woke", true)
                            retry.put("message", "Woke ${device.name} & launched ${appDef.name}")
                            return retry
                        }
                    }
                    throw IllegalStateException(
                        "Sent Wake-on-LAN to ${device.name}, still waking up—tap ${appDef.name} again in a few seconds."
                    )
                }
            }
            if (device.type == "roku") {
                return rokuDriver.launchApp(device, appDef, overrideTarget)
            }
            if (device.type == "samsung") {
                return samsungDriver.launchApp(device, appDef, overrideTarget, saveClientKey)
            }
            if (device.type == "bravia") {
                return braviaDriver.launchApp(device, appDef, overrideTarget)
            }
            return adbDriver.launchApp(device, appDef, overrideTarget)
        }

        if (method == "POST" && subAction == "text") {
            val text = body.optString("text", "")
            val submit = body.optBoolean("submit", false)
            if (device.demoMode || device.ip.isBlank()) {
                return JSONObject()
                    .put("ok", true)
                    .put("demo", true)
                    .put("message", "[Demo] Sent \"$text\" to ${device.name}")
            }
            return when (device.type) {
                "webos" -> webOSDriver.sendText(device, text, submit, saveClientKey)
                "roku" -> rokuDriver.sendText(device, text, submit)
                "samsung" -> samsungDriver.sendText(device, text, submit, saveClientKey)
                "bravia" -> braviaDriver.sendText(device, text, submit)
                else -> adbDriver.sendText(device, text, submit)
            }
        }

        if (method == "GET" && subAction == "apps") {
            if (device.demoMode || device.ip.isBlank()) {
                val arr = JSONArray()
                AppCatalog.APPS.forEach { a ->
                    arr.put(JSONObject().apply {
                        put("id", if (device.type == "webos") a.webosIds.first() else a.adbPackages.first())
                        put("title", a.name)
                    })
                }
                return JSONObject().put("demo", true).put("apps", arr)
            }
            val apps = when (device.type) {
                "webos" -> webOSDriver.listApps(device, saveClientKey, true)
                "roku" -> rokuDriver.listApps(device)
                "samsung" -> AppCatalog.toJsonArray()
                "bravia" -> braviaDriver.listApps(device)
                else -> adbDriver.listAppsJson(device)
            }
            return JSONObject().put("apps", apps)
        }

        throw IllegalArgumentException("Unknown device endpoint: $path")
    }
}
