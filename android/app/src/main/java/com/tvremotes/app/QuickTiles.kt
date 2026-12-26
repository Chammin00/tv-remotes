package com.tvremotes.app

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject

class AllTvsOffTileService : TileService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = "All TVs Off"
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        qsTile?.apply {
            state = Tile.STATE_ACTIVE
            updateTile()
        }

        scope.launch {
            val store = DeviceStore(applicationContext)
            val webOS = WebOSDriver()
            val adb = AdbDriver(applicationContext)
            val live = store.loadDevices().filter { it.ip.isNotBlank() && !it.demoMode }
            var count = 0
            try {
                live.forEach { dev ->
                    val cb: (String) -> Unit = { k ->
                        store.updateDevice(dev.id, JSONObject().put("clientKey", k))
                    }
                    val ok = runCatching {
                        if (dev.type == "webos") webOS.sendKey(dev, "power", cb)
                        else adb.sendKey(dev, "power")
                    }.isSuccess
                    if (ok) count++
                }
            } finally {
                webOS.closeAll()
                adb.closeAll()
            }

            val msg = if (live.isEmpty()) {
                "No live TVs configured"
            } else {
                "Powered off $count of ${live.size} TV${if (live.size == 1) "" else "s"}"
            }

            launch(Dispatchers.Main) {
                Toast.makeText(applicationContext, msg, Toast.LENGTH_SHORT).show()
                qsTile?.apply {
                    state = Tile.STATE_INACTIVE
                    updateTile()
                }
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
    }
}

class OpenRemoteTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = "TV Remotes"
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pending = PendingIntent.getActivity(
                this,
                1001,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            startActivityAndCollapse(pending)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}
