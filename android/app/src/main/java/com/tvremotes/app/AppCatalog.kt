package com.tvremotes.app

import org.json.JSONArray
import org.json.JSONObject

data class AppDef(
    val id: String,
    val name: String,
    val short: String,
    val accent: String,
    val adbPackages: List<String>,
    val webosIds: List<String>,
    val keywords: List<String>
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("short", short)
        put("accent", accent)
        put("adbPackages", JSONArray(adbPackages))
        put("webosIds", JSONArray(webosIds))
        put("keywords", JSONArray(keywords))
    }
}

object AppCatalog {
    val APPS: List<AppDef> = listOf(
        AppDef(
            id = "xbox",
            name = "Xbox",
            short = "XBOX",
            accent = "#107c10",
            adbPackages = listOf(
                "com.microsoft.xcloud",
                "com.gamepass",
                "com.microsoft.xboxone.smartglass"
            ),
            webosIds = listOf("com.xbox.cloudgaming", "xbox", "com.microsoft.xbox"),
            keywords = listOf("xbox", "xcloud", "gamepass")
        ),
        AppDef(
            id = "plex",
            name = "Plex",
            short = "PLEX",
            accent = "#e5a00d",
            adbPackages = listOf("com.plexapp.android"),
            webosIds = listOf("cdp-30", "com.plexapp.webos"),
            keywords = listOf("plex")
        ),
        AppDef(
            id = "directv",
            name = "DIRECTV",
            short = "DTV",
            accent = "#00a8e0",
            adbPackages = listOf("com.att.tv", "com.directv.dvrscheduler"),
            webosIds = listOf("com.directv.app", "com.att.tv"),
            keywords = listOf("directv", "att.tv")
        ),
        AppDef(
            id = "youtube",
            name = "YouTube",
            short = "YT",
            accent = "#ff0033",
            adbPackages = listOf(
                "com.amazon.firetv.youtube",
                "com.google.android.youtube.tv",
                "com.google.android.youtube"
            ),
            webosIds = listOf("youtube.leanback.v4", "youtube.leanback.v3"),
            keywords = listOf("youtube")
        ),
        AppDef(
            id = "netflix",
            name = "Netflix",
            short = "NFLX",
            accent = "#e50914",
            adbPackages = listOf("com.netflix.ninja", "com.netflix.mediaclient"),
            webosIds = listOf("netflix"),
            keywords = listOf("netflix")
        ),
        AppDef(
            id = "luna",
            name = "Amazon Luna",
            short = "LUNA",
            accent = "#6d4aff",
            adbPackages = listOf("com.amazon.luna", "com.amazon.firetv.luna"),
            webosIds = listOf("com.amazon.luna", "amazon.luna"),
            keywords = listOf("luna")
        ),
        AppDef(
            id = "twitch",
            name = "Twitch",
            short = "TWITCH",
            accent = "#772ce8",
            adbPackages = listOf("tv.twitch.android.app", "tv.twitch.android.viewer"),
            webosIds = listOf("tv.twitch.tv.starfish", "tv.twitch.webos"),
            keywords = listOf("twitch")
        ),
        AppDef(
            id = "crunchyroll",
            name = "Crunchyroll",
            short = "CR",
            accent = "#f47521",
            adbPackages = listOf("com.crunchyroll.crunchyroid", "com.ellation.crunchyroll"),
            webosIds = listOf("com.crunchyroll.webos", "crunchyroll"),
            keywords = listOf("crunchyroll")
        ),
        AppDef(
            id = "prime",
            name = "Prime Video",
            short = "PRIME",
            accent = "#00a8e1",
            adbPackages = listOf("com.amazon.avod", "com.amazon.amazonvideo.livingroom"),
            webosIds = listOf("amazon"),
            keywords = listOf("prime", "amazon video", "avod")
        )
    )

    fun byId(id: String): AppDef? = APPS.firstOrNull { it.id == id }

    fun toJsonArray(): JSONArray = JSONArray().apply {
        APPS.forEach { put(it.toJson()) }
    }
}
