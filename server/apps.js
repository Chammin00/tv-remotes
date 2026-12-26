export const APPS = [
  {
    id: 'xbox',
    name: 'Xbox',
    short: 'XBOX',
    accent: '#107c10',
    adbPackages: [
      'com.microsoft.xcloud',
      'com.gamepass',
      'com.microsoft.xboxone.smartglass'
    ],
    webosIds: ['com.xbox.cloudgaming', 'xbox', 'com.microsoft.xbox'],
    keywords: ['xbox', 'xcloud', 'gamepass']
  },
  {
    id: 'plex',
    name: 'Plex',
    short: 'PLEX',
    accent: '#e5a00d',
    adbPackages: ['com.plexapp.android'],
    webosIds: ['cdp-30', 'com.plexapp.webos'],
    keywords: ['plex']
  },
  {
    id: 'directv',
    name: 'DIRECTV',
    short: 'DTV',
    accent: '#00a8e0',
    adbPackages: ['com.att.tv', 'com.directv.dvrscheduler'],
    webosIds: ['com.directv.app', 'com.att.tv'],
    keywords: ['directv', 'att.tv']
  },
  {
    id: 'youtube',
    name: 'YouTube',
    short: 'YT',
    accent: '#ff0033',
    adbPackages: [
      'com.amazon.firetv.youtube',
      'com.google.android.youtube.tv',
      'com.google.android.youtube'
    ],
    webosIds: ['youtube.leanback.v4', 'youtube.leanback.v3'],
    keywords: ['youtube']
  },
  {
    id: 'netflix',
    name: 'Netflix',
    short: 'NFLX',
    accent: '#e50914',
    adbPackages: ['com.netflix.ninja', 'com.netflix.mediaclient'],
    webosIds: ['netflix'],
    keywords: ['netflix']
  },
  {
    id: 'luna',
    name: 'Amazon Luna',
    short: 'LUNA',
    accent: '#6d4aff',
    adbPackages: ['com.amazon.luna', 'com.amazon.firetv.luna'],
    webosIds: ['com.amazon.luna', 'amazon.luna'],
    keywords: ['luna']
  },
  {
    id: 'twitch',
    name: 'Twitch',
    short: 'TWITCH',
    accent: '#772ce8',
    adbPackages: ['tv.twitch.android.app', 'tv.twitch.android.viewer'],
    webosIds: ['tv.twitch.tv.starfish', 'tv.twitch.webos'],
    keywords: ['twitch']
  },
  {
    id: 'crunchyroll',
    name: 'Crunchyroll',
    short: 'CR',
    accent: '#f47521',
    adbPackages: ['com.crunchyroll.crunchyroid', 'com.ellation.crunchyroll'],
    webosIds: ['com.crunchyroll.webos', 'crunchyroll'],
    keywords: ['crunchyroll']
  },
  {
    id: 'prime',
    name: 'Prime Video',
    short: 'PRIME',
    accent: '#00a8e1',
    adbPackages: ['com.amazon.avod', 'com.amazon.amazonvideo.livingroom'],
    webosIds: ['amazon'],
    keywords: ['prime', 'amazon video', 'avod']
  }
];

export function getAppById(appId) {
  return APPS.find((app) => app.id === appId) || null;
}
