package com.tvremotes.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class TvDevice(
    val id: String,
    val name: String,
    val type: String, // "webos" or "adb"
    val location: String = "Home",
    val ip: String,
    val port: Int,
    val mac: String = "",
    val clientKey: String = "",
    val demoMode: Boolean = false,
    val appOverrides: Map<String, String> = emptyMap()
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("type", type)
        put("location", location.ifBlank { "Home" })
        put("ip", ip)
        put("port", port)
        put("mac", mac)
        put("clientKey", clientKey)
        put("demoMode", demoMode)
        put("appOverrides", JSONObject().apply {
            appOverrides.forEach { (k, v) -> put(k, v) }
        })
    }

    companion object {
        fun fromJson(obj: JSONObject): TvDevice {
            val overrides = mutableMapOf<String, String>()
            val ovrObj = obj.optJSONObject("appOverrides")
            if (ovrObj != null) {
                val keys = ovrObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = ovrObj.optString(k, "").trim()
                    if (v.isNotEmpty()) overrides[k] = v
                }
            }
            val rawType = obj.optString("type")
            val type = if (rawType in listOf("webos", "adb", "roku", "samsung", "bravia")) rawType else "adb"
            val defaultPort = when (type) {
                "webos" -> 3001
                "roku" -> 8060
                "samsung" -> 8002
                "bravia" -> 80
                else -> 5555
            }
            return TvDevice(
                id = obj.optString("id").ifBlank { "tv-${UUID.randomUUID().toString().take(8)}" },
                name = obj.optString("name").ifBlank { if (type == "webos") "LG webOS TV" else "Fire TV / Android TV" },
                type = type,
                location = obj.optString("location", "Home").trim().ifEmpty { "Home" },
                ip = obj.optString("ip", "").trim(),
                port = obj.optInt("port", defaultPort),
                mac = obj.optString("mac", "").trim(),
                clientKey = obj.optString("clientKey", "").trim(),
                demoMode = obj.optBoolean("demoMode", false),
                appOverrides = overrides
            )
        }
    }
}

class DeviceStore(context: Context) {
    private val prefs = context.getSharedPreferences("tv_remotes_store", Context.MODE_PRIVATE)

    private fun starterDevices(): List<TvDevice> = listOf(
        TvDevice(
            id = "lg-tv-1",
            name = "LG TV 1 (192.168.1.70)",
            type = "webos",
            ip = "192.168.1.70",
            port = 3001,
            mac = "A4:36:C7:76:C9:3C",
            demoMode = false
        ),
        TvDevice(
            id = "lg-tv-2",
            name = "LG TV 2 (192.168.1.207)",
            type = "webos",
            location = "Home",
            ip = "192.168.1.207",
            port = 3001,
            mac = "B0:37:95:0F:B0:10",
            demoMode = false
        ),
        TvDevice(
            id = "sony-bravia",
            name = "Sony Bravia (192.168.1.84)",
            type = "bravia",
            location = "Home",
            ip = "192.168.1.84",
            port = 80,
            mac = "E8:9E:B4:49:B2:97",
            clientKey = "0000",
            demoMode = false
        ),
        TvDevice(
            id = "fire-android-tv",
            name = "Fire TV / Android TV",
            type = "adb",
            ip = "",
            port = 5555,
            demoMode = true
        )
    )

    @Synchronized
    fun loadDevices(): List<TvDevice> {
        val raw = prefs.getString("devices_json", null)
        if (!raw.isNullOrBlank()) {
            try {
                val arr = JSONArray(raw)
                val list = mutableListOf<TvDevice>()
                for (i in 0 until arr.length()) {
                    list.add(TvDevice.fromJson(arr.getJSONObject(i)))
                }
                if (list.isNotEmpty()) return list
            } catch (_: Exception) {
                // Fall back to defaults
            }
        }
        val defaults = starterDevices()
        saveDevices(defaults)
        return defaults
    }

    @Synchronized
    fun saveDevices(devices: List<TvDevice>) {
        val arr = JSONArray()
        devices.forEach { arr.put(it.toJson()) }
        prefs.edit().putString("devices_json", arr.toString()).apply()
    }

    @Synchronized
    fun getDevice(id: String): TvDevice? = loadDevices().firstOrNull { it.id == id }

    @Synchronized
    fun createDeviceWithDedup(input: JSONObject): JSONObject {
        val list = loadDevices().toMutableList()
        val rawType = input.optString("type")
        val type = if (rawType in listOf("webos", "adb", "roku", "samsung", "bravia")) rawType else "adb"
        val ip = input.optString("ip", "").trim()
        val mac = WakeOnLan.normalizeMac(input.optString("mac", ""))
        val location = input.optString("location", "Home").trim().ifEmpty { "Home" }
        val defaultPort = when (type) {
            "webos" -> 3001
            "roku" -> 8060
            "samsung" -> 8002
            "bravia" -> 80
            else -> 5555
        }
        val port = input.optInt("port", defaultPort).let { if (it > 0) it else defaultPort }

        if (mac.isNotEmpty()) {
            val idx = list.indexOfFirst { WakeOnLan.normalizeMac(it.mac) == mac }
            if (idx != -1) {
                var existing = list[idx]
                var updatedIp = false
                if (ip.isNotEmpty() && existing.ip != ip) {
                    existing = existing.copy(ip = ip, port = port, demoMode = false)
                    list[idx] = existing
                    saveDevices(list)
                    updatedIp = true
                }
                return JSONObject()
                    .put("device", existing.toJson())
                    .put("devices", toJsonArray())
                    .put("duplicate", true)
                    .put("updatedIp", updatedIp)
            }
        }

        if (ip.isNotEmpty()) {
            val existing = list.firstOrNull {
                it.type == type && it.ip == ip && it.location.equals(location, ignoreCase = true)
            }
            if (existing != null) {
                return JSONObject()
                    .put("device", existing.toJson())
                    .put("devices", toJsonArray())
                    .put("duplicate", true)
                    .put("updatedIp", false)
            }
        }

        val demoMode = if (input.has("demoMode")) input.optBoolean("demoMode") else ip.isEmpty()
        val overrides = mutableMapOf<String, String>()
        input.optJSONObject("appOverrides")?.let { ovr ->
            val keys = ovr.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val v = ovr.optString(k, "").trim()
                if (v.isNotEmpty()) overrides[k] = v
            }
        }

        val dev = TvDevice(
            id = "tv-${UUID.randomUUID().toString().take(8)}",
            name = input.optString("name", "").trim().ifEmpty {
                if (type == "webos") "LG webOS TV" else "Fire TV"
            },
            type = type,
            location = location,
            ip = ip,
            port = port,
            mac = mac,
            clientKey = input.optString("clientKey", "").trim(),
            demoMode = demoMode,
            appOverrides = overrides
        )
        list.add(dev)
        saveDevices(list)
        return JSONObject()
            .put("device", dev.toJson())
            .put("devices", toJsonArray())
            .put("duplicate", false)
            .put("updatedIp", false)
    }

    @Synchronized
    fun updateDevice(id: String, patch: JSONObject): TvDevice? {
        val list = loadDevices().toMutableList()
        val idx = list.indexOfFirst { it.id == id }
        if (idx == -1) return null

        val cur = list[idx]
        val nextType = when (patch.optString("type")) {
            "webos" -> "webos"
            "adb" -> "adb"
            "roku" -> "roku"
            "samsung" -> "samsung"
            "bravia" -> "bravia"
            else -> cur.type
        }
        val nextIp = if (patch.has("ip")) patch.optString("ip", "").trim() else cur.ip
        val defaultPort = when (nextType) {
            "webos" -> 3001
            "roku" -> 8060
            "samsung" -> 8002
            "bravia" -> 80
            else -> 5555
        }
        val nextPort = if (patch.has("port")) {
            patch.optInt("port", defaultPort).let { if (it > 0) it else defaultPort }
        } else cur.port

        val nextDemo = when {
            patch.has("demoMode") -> patch.optBoolean("demoMode")
            nextIp.isNotEmpty() && cur.ip.isEmpty() -> false
            else -> cur.demoMode
        }

        val nextOverrides = if (patch.has("appOverrides") && patch.optJSONObject("appOverrides") != null) {
            val map = mutableMapOf<String, String>()
            val ovr = patch.getJSONObject("appOverrides")
            val keys = ovr.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val v = ovr.optString(k, "").trim()
                if (v.isNotEmpty()) map[k] = v
            }
            map
        } else cur.appOverrides

        val updated = cur.copy(
            name = if (patch.has("name")) patch.optString("name", "").trim().ifEmpty { cur.name } else cur.name,
            type = nextType,
            location = if (patch.has("location")) patch.optString("location", "Home").trim().ifEmpty { "Home" } else cur.location,
            ip = nextIp,
            port = nextPort,
            mac = if (patch.has("mac")) WakeOnLan.normalizeMac(patch.optString("mac", "")) else cur.mac,
            clientKey = if (patch.has("clientKey")) patch.optString("clientKey", "").trim() else cur.clientKey,
            demoMode = nextDemo,
            appOverrides = nextOverrides
        )
        list[idx] = updated
        saveDevices(list)
        return updated
    }

    @Synchronized
    fun deleteDevice(id: String): Boolean {
        val list = loadDevices().toMutableList()
        val removed = list.removeAll { it.id == id }
        if (removed) saveDevices(list)
        return removed
    }

    @Synchronized
    fun bulkAddDevices(items: JSONArray, defaultLocation: String = "Home"): JSONObject {
        val existing = loadDevices()
        var hasReal = false
        for (i in 0 until items.length()) {
            if (items.optJSONObject(i)?.optString("ip", "")?.isNotBlank() == true) {
                hasReal = true
                break
            }
        }

        val next = if (hasReal) {
            existing.filter { it.ip.isNotBlank() && !it.demoMode }.toMutableList()
        } else {
            existing.toMutableList()
        }

        val added = JSONArray()
        val updated = JSONArray()
        var skipped = 0

        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            val rawType = item.optString("type")
            val type = if (rawType in listOf("webos", "adb", "roku", "samsung", "bravia")) rawType else "adb"
            val ip = item.optString("ip", "").trim()
            if (ip.isEmpty()) continue
            val mac = WakeOnLan.normalizeMac(item.optString("mac", ""))
            val location = item.optString("location", defaultLocation).trim().ifEmpty { defaultLocation }
            val defaultPort = when (type) {
                "webos" -> 3001
                "roku" -> 8060
                "samsung" -> 8002
                "bravia" -> 80
                else -> 5555
            }
            val port = item.optInt("port", defaultPort).let { if (it > 0) it else defaultPort }

            if (mac.isNotEmpty()) {
                val idx = next.indexOfFirst { WakeOnLan.normalizeMac(it.mac) == mac }
                if (idx != -1) {
                    val cur = next[idx]
                    if (cur.ip != ip) {
                        val upd = cur.copy(ip = ip, port = port, demoMode = false)
                        next[idx] = upd
                        updated.put(upd.toJson())
                    } else {
                        skipped++
                    }
                    continue
                }
            }

            val byIpIdx = next.indexOfFirst {
                it.type == type && it.ip == ip && it.location.equals(location, ignoreCase = true)
            }
            if (byIpIdx != -1) {
                val cur = next[byIpIdx]
                if (mac.isNotEmpty() && cur.mac.isBlank()) {
                    next[byIpIdx] = cur.copy(mac = mac)
                }
                skipped++
                continue
            }

            val dev = TvDevice(
                id = "tv-${UUID.randomUUID().toString().take(8)}",
                name = item.optString("name", "").trim().ifEmpty {
                    if (type == "webos") "LG webOS TV ($ip)" else "Fire TV ($ip)"
                },
                type = type,
                location = location,
                ip = ip,
                port = port,
                mac = mac,
                demoMode = false
            )
            next.add(dev)
            added.put(dev.toJson())
        }

        if (next.isNotEmpty()) saveDevices(next)
        return JSONObject()
            .put("added", added)
            .put("updated", updated)
            .put("skipped", skipped)
            .put("devices", toJsonArray())
    }

    @Synchronized
    fun loadProfile(): JSONObject {
        val email = prefs.getString("profile_email", "")?.trim().orEmpty()
        val chipsRaw = prefs.getString("profile_chips", null)
        val chips = try {
            if (!chipsRaw.isNullOrBlank()) JSONArray(chipsRaw) else JSONArray()
        } catch (_: Exception) {
            JSONArray()
        }
        if (chips.length() == 0 && email.isNotEmpty()) {
            chips.put(
                JSONObject()
                    .put("id", "chip-email")
                    .put("label", "Email")
                    .put("value", email)
            )
        }
        return JSONObject()
            .put("email", email)
            .put("chips", chips)
    }

    @Synchronized
    fun saveProfile(patch: JSONObject): JSONObject {
        val cur = loadProfile()
        val nextChips = if (patch.has("chips") && patch.optJSONArray("chips") != null) {
            val clean = JSONArray()
            val arr = patch.getJSONArray("chips")
            for (i in 0 until arr.length()) {
                val c = arr.optJSONObject(i) ?: continue
                val value = c.optString("value", "").trim()
                if (value.isEmpty()) continue
                clean.put(
                    JSONObject()
                        .put("id", c.optString("id").ifBlank { "chip-$i-${System.currentTimeMillis()}" })
                        .put("label", c.optString("label", "Snippet").trim().ifEmpty { "Snippet" })
                        .put("value", value)
                )
            }
            clean
        } else {
            cur.optJSONArray("chips") ?: JSONArray()
        }

        val nextEmail = if (patch.has("email")) {
            patch.optString("email", "").trim()
        } else if (nextChips.length() > 0) {
            nextChips.optJSONObject(0)?.optString("value", "")?.trim().orEmpty()
        } else {
            cur.optString("email", "")
        }

        prefs.edit()
            .putString("profile_email", nextEmail)
            .putString("profile_chips", nextChips.toString())
            .apply()

        return JSONObject()
            .put("email", nextEmail)
            .put("chips", nextChips)
    }

    @Synchronized
    fun getActiveDeviceId(): String {
        return prefs.getString("active_device_id", "")?.trim().orEmpty()
    }

    @Synchronized
    fun setActiveDeviceId(id: String) {
        prefs.edit().putString("active_device_id", id.trim()).apply()
    }

    @Synchronized
    fun getActiveDevice(): TvDevice? {
        val list = loadDevices()
        val activeId = getActiveDeviceId()
        return list.firstOrNull { it.id == activeId }
            ?: list.firstOrNull { it.ip.isNotBlank() && !it.demoMode }
            ?: list.firstOrNull()
    }

    @Synchronized
    fun exportBackup(): JSONObject = JSONObject()
        .put("version", 1)
        .put("devices", toJsonArray())
        .put("profile", loadProfile())

    @Synchronized
    fun importBackup(data: JSONObject): JSONObject {
        val devsArr = data.optJSONArray("devices")
        if (devsArr != null && devsArr.length() > 0) {
            val list = mutableListOf<TvDevice>()
            for (i in 0 until devsArr.length()) {
                val obj = devsArr.optJSONObject(i) ?: continue
                list.add(TvDevice.fromJson(obj))
            }
            if (list.isNotEmpty()) saveDevices(list)
        }
        data.optJSONObject("profile")?.let { saveProfile(it) }
        return JSONObject()
            .put("devices", toJsonArray())
            .put("profile", loadProfile())
    }

    fun toJsonArray(): JSONArray = JSONArray().apply {
        loadDevices().forEach { put(it.toJson()) }
    }
}
