package com.tvremotes.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject

class TvRemoteWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_KEY = "com.tvremotes.app.WIDGET_KEY"
        const val ACTION_APP = "com.tvremotes.app.WIDGET_APP"
        const val EXTRA_VALUE = "value"

        fun refreshAll(context: Context) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(
                android.content.ComponentName(context, TvRemoteWidgetProvider::class.java)
            )
            if (ids.isNotEmpty()) {
                val intent = Intent(context, TvRemoteWidgetProvider::class.java).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val store = DeviceStore(context)
        val activeName = store.getActiveDevice()?.name ?: "TV Remotes"

        for (widgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_remote)
            views.setTextViewText(R.id.widget_title, activeName)

            val openIntent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            val openPending = PendingIntent.getActivity(
                context,
                10,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_title, openPending)
            views.setOnClickPendingIntent(R.id.w_btn_open, openPending)

            views.setOnClickPendingIntent(R.id.w_btn_power, keyPending(context, 1, "power"))
            views.setOnClickPendingIntent(R.id.w_btn_vol_down, keyPending(context, 2, "vol_down"))
            views.setOnClickPendingIntent(R.id.w_btn_play, keyPending(context, 3, "play_pause"))
            views.setOnClickPendingIntent(R.id.w_btn_vol_up, keyPending(context, 4, "vol_up"))

            views.setOnClickPendingIntent(R.id.w_app_xbox, appPending(context, 11, "xbox"))
            views.setOnClickPendingIntent(R.id.w_app_plex, appPending(context, 12, "plex"))
            views.setOnClickPendingIntent(R.id.w_app_youtube, appPending(context, 13, "youtube"))
            views.setOnClickPendingIntent(R.id.w_app_netflix, appPending(context, 14, "netflix"))

            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }

    private fun keyPending(context: Context, code: Int, action: String): PendingIntent {
        val intent = Intent(context, TvRemoteWidgetProvider::class.java).apply {
            this.action = ACTION_KEY
            putExtra(EXTRA_VALUE, action)
        }
        return PendingIntent.getBroadcast(
            context,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun appPending(context: Context, code: Int, appId: String): PendingIntent {
        val intent = Intent(context, TvRemoteWidgetProvider::class.java).apply {
            this.action = ACTION_APP
            putExtra(EXTRA_VALUE, appId)
        }
        return PendingIntent.getBroadcast(
            context,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val act = intent.action ?: return
        if (act != ACTION_KEY && act != ACTION_APP) return

        val value = intent.getStringExtra(EXTRA_VALUE) ?: return
        val pendingResult = goAsync()

        CoroutineScope(Dispatchers.IO).launch {
            val store = DeviceStore(context.applicationContext)
            val webOS = WebOSDriver()
            val adb = AdbDriver(context.applicationContext)
            var toastMsg = ""
            try {
                val dev = store.getActiveDevice()
                if (dev == null || dev.ip.isBlank() || dev.demoMode) {
                    toastMsg = "Open TV Remotes to configure a live TV"
                } else {
                    val cb: (String) -> Unit = { k ->
                        store.updateDevice(dev.id, JSONObject().put("clientKey", k))
                    }
                    if (act == ACTION_KEY) {
                        val res = runCatching {
                            if (dev.type == "webos") webOS.sendKey(dev, value, cb)
                            else adb.sendKey(dev, value)
                        }
                        if (res.isFailure && value == "power" && dev.type == "webos" && dev.mac.isNotBlank()) {
                            WakeOnLan.send(dev.mac)
                            toastMsg = "Waking ${dev.name}"
                        } else if (res.isFailure) {
                            toastMsg = res.exceptionOrNull()?.message ?: "Command failed"
                        }
                    } else {
                        val appDef = AppCatalog.byId(value)
                        if (appDef != null) {
                            val ovr = dev.appOverrides[appDef.id]
                            val res = runCatching {
                                if (dev.type == "webos") webOS.launchApp(dev, appDef, ovr, cb)
                                else adb.launchApp(dev, appDef, ovr)
                            }
                            toastMsg = if (res.isSuccess) {
                                "Launching ${appDef.name}"
                            } else if (dev.type == "webos" && dev.mac.isNotBlank()) {
                                runCatching { WakeOnLan.send(dev.mac) }
                                "Waking ${dev.name}..."
                            } else {
                                res.exceptionOrNull()?.message ?: "Launch failed"
                            }
                        }
                    }
                }
            } finally {
                webOS.closeAll()
                adb.closeAll()
                if (toastMsg.isNotEmpty()) {
                    CoroutineScope(Dispatchers.Main).launch {
                        Toast.makeText(context.applicationContext, toastMsg, Toast.LENGTH_SHORT).show()
                    }
                }
                pendingResult.finish()
            }
        }
    }
}
