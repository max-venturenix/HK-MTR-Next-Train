# Architecture

[Documentation index](../README.md#project-documentation)

## Runtime and routing

The project uses Expo SDK 58, React Native 0.88, React 19.3, and Expo Router.
Expo-compatible native module versions take precedence over independent npm latest tags,
so JavaScript and native binaries remain compatible. npm records exact resolutions in the lockfile.

`app/_layout.tsx` owns the root Stack, preference-selected Paper theme,
icon provider and status bar. Shared tokens live in `ui/theme.ts`. Native appearance
uses SDK-matched `expo-system-ui`; app configuration permits landscape. Rebuild native
clients after these configuration changes.

The tabs use Expo Router JavaScript tabs and Paper's labeled `BottomNavigation.Bar`.
Favorites open first. Native controls, platform back gestures and safe areas remain intact.
Web uses a centered content column of at most 720 units.

| URL | Screen | Purpose |
| --- | --- | --- |
| `/` | FrequentStationScreen | Saved stations, first saved station initially expanded |
| `/search` | SelectStationScreen | Select line/station and view arrivals |
| `/favorites` | Redirect | Compatibility redirect to `/` |
| `/settings` | SettingsScreen | Appearance preference, Android facility alerts, version and credit |
| `/dev` | DeveloperScreen | English developer tools, Android notification tests and the latest 30 foreground/background facility runs |
| `/station/[stationCode]` | NextTrainByStationScreen | Arrivals and favorite toggle |
| `/facilities` | FacilityOutageScreen | Facility notices or official-site web fallback |
| `/station/[stationCode]/facilities` | FacilityOutageScreen | Station-scoped facility notices |

Route files are thin wrappers around `ui/screen/`. Shared UI is in `ui/component/`.
Details sit above tabs, so back restores the originating tab. The root anchor supplies
home beneath directly opened detail routes. The URL scheme is `mtr-next-train`.
Invalid station parameters show a Chinese error and link to search before any data access.
Station detail instances are keyed by station code; request generations discard stale results.

## Data flow

1. `data/json/` contains line and station metadata, exposed through typed modules in `data/`.
2. Search supplies a station code to the detail route. Expanded favorites provide a visible details button for the same route.
3. `api/MTRApi.ts` requests the public endpoint
   `https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php` with `line` and `sta` parameters.
4. `useStationArrivals` requests serving lines independently, keyed by line/station. It polls every
   10 seconds only while the route is focused and AppState is active. Favorites request only the
   expanded station; focus and manual refresh reload the saved list. Cancellation and generation
   guards prevent obsolete results, and overlapping refreshes share the active request.
5. Requests use Traditional Chinese, a 10-second timeout, and HTTP 429 cooldowns (`Retry-After`,
   default 30 seconds). Failed lines retain labeled stale results; successful alerts/empty schedules
   replace old arrivals. Both surfaces provide refresh buttons and pull-to-refresh. Countdown
   parsing uses explicit Hong Kong UTC+08:00; East Rail arrival/departure and Racecourse routing
   appear in rows. The metadata includes all ten supported lines and Racecourse.
6. Favorites reload on focus, including when returning from a detail screen.

## Persistence and boundaries

`api/FrequentStationsApi.ts` uses AsyncStorage key `favorite_station_list`, storing a JSON
array of station-code strings. Keep that key and representation compatible across upgrades.
Paper renders controls and typography. Expo vector icons supply Paper icons and the standard tab icons.

`AppearanceProvider` owns the session appearance. `system` follows the device; `light`, `dark`,
and `little-twin-stars` are fixed overrides. The Little Twin Stars option uses a light Paper palette
and the corresponding dark status-bar icons. `LittleTwinStarsArtwork` selects a bundled 3:1 JPEG
cover for each tab through its `cover` prop. Each cover fills the content width at a 3:1 aspect ratio. Settings
and station-specific screens use the official portrait PNG. See the [asset notes](../assets/themes/little-twin-stars/README.md)
for image sources. The shared SVG background stays behind content, with an 88-unit railway strip
reserved below the scroller. `LittleTwinStarsTabIcon` draws 24-unit SVGs combining Kiki or Lala
with the star, magnifier and wheelchair symbols. Paper supplies the tab labels and selected
indicators. AsyncStorage key `appearance_preference` stores the selected string
independently of favorites. Missing/invalid values use `system`; read failures use system
with feedback, and save failures keep the current session choice with retry guidance.
Settings controls wait for their initial read. Subsequent edits update the controls immediately
and save silently. Each preference finishes its active write and skips superseded choices.
The Android notification switch and scope save together, then reload the actual settings and
permission state. Theme changes update
the existing navigation tree rather than remounting it. Settings is pushed from the Favorites
header, preserving the expanded station underneath. Android notification settings are described below.

This is an Expo managed project: native projects are generated when needed, not maintained
in this repository. `eas.json` holds existing build profiles; `app.json` holds app identity and
EAS linkage. No backend or authentication service is required.

## Search selection sheets

`ui/component/SelectionSheet.tsx` supplies the themed field and React Native Modal sheet.
Line/station wrappers supply ordered metadata options and selection callbacks. Station
filtering is local to the selected line and matches Chinese/English names or station codes.
Changing lines selects its first station; reselecting the current line preserves the station.
Search resets on open, the selected row is revealed, and route blur dismisses the sheet.
The screen keeps handled keyboard taps so choosing a result works with the IME open.
No API, route, favorite storage, or dependency changes are required.

## Facility outage notices

`/facilities` is the third bottom tab. Station details link to
`/station/[stationCode]/facilities`, reusing the outage screen with a validated station scope.
Native apps request `https://tnews.mtr.com.hk/facility/outage.xml` through
`api/FacilityOutageApi.ts`. The XML parser validates records and decodes character references
inside CDATA. Notices are grouped by station; the default accessibility filter includes
MTR's AJ/VJ/HJ/MJ families. All facilities also includes escalators and unknown types.

Numbered platforms in Traditional Chinese facility notices and Android outage/recovery alerts
use the same offline lookup in `data/json/platform_directions.json`. Its keys are the outage
station code and physical platform number. At 九龍塘 and 美孚 both lines reuse numbers 1 and 2,
so a third key identifies the line. The app checks the facility name, location, and MTR's
`platform_tc` field. A destination attached to the affected platform can identify its line.
The alternative route is formatted independently. Android retains the resolved line for recovery alerts. When the notice leaves the line unclear, the app and
Android alerts list each matching line and its direction, joined by「或」. Missing entries retain MTR's wording.
Platforms that share a direction can share one label, e.g. 火炭「3號及4號月台（往金鐘方向）」.
Arrival-only and reserve platforms carry their role. The app formats the text for display and
keeps the original location in the alert baseline so saved recoveries also use the current lookup.

Update the bundled table when a station opens, a platform is renumbered, or its usual direction
or boarding role changes. The initial reference was checked on 2026-12-09 using the
[MTR Next Train dataset](https://data.gov.hk/tc-data/dataset/mtr-data2-nexttrain-data) and
text station tables for branch services, termini and less frequently used platforms. For example,
see [火炭](https://en.wikipedia.org/wiki/Fo_Tan_station#Station_layout),
[羅湖](https://zh.wikipedia.org/wiki/羅湖站_(香港)) and
[馬場](https://zh.wikipedia.org/wiki/馬場站_(香港)). A single train may terminate early.
Use the usual passenger direction when maintaining the table. Facility refreshes need only the outage XML.

The outage hook refreshes on focus/foreground return, on the selected interval while focused
and active, and through manual refresh. Settings saves one of 1, 5, 10, 15 or 30 minutes under
`facility_polling_interval`, separately from bookmarks and alert state. Missing or invalid values
default to 15 minutes. The outage screen and Android monitor share concurrent feed requests
and can cancel independently. Requests have a 10-second timeout, overlap protection,
cancellation/generation guards and HTTP 429 cooldowns. Failures retain explicitly stale
results. Dates are interpreted as Hong Kong time; restoration wording comes from MTR's
message. Empty feeds are not evidence that all facilities are operating.

The source does not currently permit browser cross-origin requests. Web therefore shows
an explanation and an official MTR facility-information link, without requesting the XML.
No backend, persistent outage cache or change to favorites storage is introduced.

## Android facility alerts

`index.js` imports the platform notification service before Expo Router, registering both
headless handlers. Android uses Expo BackgroundTask / WorkManager for 15 and 30 minutes
and a repeating inexact AlarmManager task via React Native Background Fetch for 1, 5 and
10 minutes. The service cancels the old schedule before switching. Both handlers read the
saved settings and skip obsolete work. Android restores scheduled work after reboot and
unlock, subject to battery and network restrictions. Force-stop suspends work until the app
is opened again. Android prebuild excludes the exact-alarm permission from the merged manifest.
`plugins/withWorkManagerKeepRules.js` preserves the generated Room database constructor
used reflectively by WorkManager. The rule is applied during Android prebuild so optimized
release builds can initialize background scheduling at startup.

Settings defaults alerts off and scope to favorites. The independent AsyncStorage key
`facility_alert_state_v1` stores enabled/scope preferences and per-station observed facility
keys, plus optional facility name/location metadata for recovery notifications. Older key-only states
remain readable. Existing `favorite_station_list` remains a JSON string array. Successful bookmark
writes invalidate removed stations' baselines. Newly monitored stations silently establish
baselines on their first successful check. Re-enabling alerts starts fresh baselines.
The Android service serializes preference changes, bookmark invalidation and checks.
Foreground startup/resume reconciles registration and checks enabled alerts. Facilities-screen focus, manual and automatic refreshes also check enabled alerts, independent of background registration success. An active-app
timer follows the same interval even outside the Facilities screen.

The existing XML parser and AJ/VJ/HJ/MJ classifier supply observations. Station/facility ID
identifies an ongoing outage, falling back to notice ID. Failed requests and malformed XML
preserve observations. A facility absent from a successful valid feed, including a valid empty feed,
generates a recovery
notification and clears the observed outage so recurrence can alert. Presence is checked against the
complete feed, so classification changes alone do not indicate recovery. Each station's new outages
and recovered facilities form separate Traditional Chinese local notifications. Recovery uses saved
names/locations, with generic wording for older states without metadata. All-stations monitoring
retains previously observed station codes, even when absent from metadata and the latest feed.
A high-importance channel requests sound and a banner, subject to system settings.
The notifications config plugin bundles `assets/notification-icon.png` as the small icon
for facility alerts and test messages. Android tints the train glyph in the status bar and
on the left of each notification. Rebuild the native app to apply it.
Tapping an outage/recovery alert or either developer-screen test notification opens the main 設施 tab (`/facilities`).
No push token or backend is required. Other platforms show Android availability information.

Before each outage or recovery notification submission, its state transition is persisted to avoid
repeating an alert
if Android terminates the process after submission. A rejected submission restores that
event's previous snapshot for retry, while successful events and other stations retain their progress. A process
termination between persistence and submission can lose that alert. Storage and Android's
notification service cannot commit atomically. Reinstalling or clearing app data resets history.

## Developer diagnostics

A normal Favorites gear tap opens Settings; long press or its named accessibility action pushes
`/dev`. Both preserve the Favorites screen underneath. Settings reads the version from
`Constants.expoConfig.version` and shows `Development by Max Wong`.

Android's foreground facility coordinator and background callbacks write `facility_activity_log_v1`, separate from alert
preferences and baselines. Each run persists start, request and parsed-feed stages, followed by
success, skip or failure. Entries retain the monitored scope, API-call indicator, station count,
accessible outage details and successfully submitted notification count. New runs also record the
requested interval and scheduler. API request failures,
invalid feeds and post-feed processing failures have distinct reasons. An unfinished entry shows
its last recorded stage. Diagnostic write failures do not change monitor outcomes. Foreground runs record an origin and
trigger (startup, resume, monitor timer, settings, screen focus, manual refresh or screen interval).
Legacy records without an origin are displayed as background. Notification tests do not create records.

Foreground screen and monitor callers share an in-flight run with independent cancellation; the last
reader leaving cancels the request. Fetches and alert comparisons use the same serialization queue as
background checks and preference changes, preventing older observations from overwriting newer ones.
Screen refreshes fetch and log even with alerts off or permission denied, without changing baselines.
Valid feeds remain available to the screen when notification processing fails; failed events retry
on a later check. The existing Android banner/sound handler presents foreground alerts using the
same channel, scope and silent initial baseline as background alerts.

History retains up to 30 runs regardless of age and is pruned when runs are saved. The viewer reads
without writing, orders runs newest first and renders Hong Kong timestamps. It reads on focus,
foreground return or refresh and checks for new entries every three seconds while visible in the
foreground. It never requests the facility feed. No entries can be recovered
from before installation of this logging feature. Notification tests retain their existing
Android behavior, while iOS/web explain Android availability.

The Developer Tools screen uses English labels and diagnostics. Facility runs initially show foreground/background origin alongside
a Hong Kong date, time and short outcome. Tapping a row expands its saved details, with one row
open at a time. Local refresh preserves the expanded run until it is evicted. New records retain
MTR's English facility text alongside the existing fields. Older records fall back to labeled
source text, and known persisted Chinese diagnostic reasons are displayed in English.
