import {useCallback, useRef, useState} from "react";
import {AppState, FlatList, Platform, View} from "react-native";
import {useFocusEffect} from "expo-router";
import {SafeAreaView} from "react-native-safe-area-context";
import {Button, Divider, Icon, Text, TouchableRipple, useTheme} from "react-native-paper";
import {FacilityActivity, getFacilityActivity} from "../../../services/facilityActivityLog";
import {sendTestNotification} from "../../../services/facilityNotifications";
import {mtrStationInfo} from "../../../data/MTRStationInfo";
import {facilityPlatformLine, formatPlatformDirections} from "../../../data/platformDirections";
import {layout} from "../../theme";

const stageLabels = {started: "Incomplete", requesting: "Incomplete", "feed-read": "Incomplete",
    success: "Check completed", skipped: "Skipped", failed: "Failed"};
const lastStageLabels = {started: "Task started", requesting: "API request started", "feed-read": "Facility feed read",
    success: "Check completed", skipped: "Check skipped", failed: "Check failed"};
const reasonLabels: Record<string, string> = {
    "通知監察已關閉": "Monitoring is off", "通知權限未開啟": "Notification permission is disabled",
    "設施資料格式無效": "Invalid facility feed", "API 請求失敗": "API request failed",
    "讀取設施資料後處理失敗": "Processing failed after reading the feed", "無法開始檢查": "Unable to start check",
    "背景排程已變更": "Background schedule changed", "背景檢查逾時": "Background check timed out",
    "API 暫停接受請求": "API cooldown in effect",
    "通知權限未開啟，請到 Android 設定允許通知。": "Notification permission is disabled. Allow notifications in Android Settings."
};
function hongKongTimestamp(timestamp: number) {
    return new Date(timestamp + 8 * 3600000).toISOString().slice(0, 19).replace("T", " ");
}

export default function DeveloperScreen() {
    const {colors} = useTheme();
    const [rows, setRows] = useState<FacilityActivity[]>([]);
    const [expanded, setExpanded] = useState<string>();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string>();
    const [feedback, setFeedback] = useState<string>();
    const [testDelay, setTestDelay] = useState<0 | 10>();
    const testing = useRef(false);
    const reading = useRef(false);
    const load = useCallback(async (showLoading = true) => {
        if (reading.current) return;
        reading.current = true;
        if (showLoading) {
            setLoading(true);
            setError(undefined);
        }
        try {
            const history = await getFacilityActivity();
            setRows(history);
            setExpanded(current => history.some(row => row.id === current) ? current : undefined);
            setError(undefined);
        }
        catch { setError("Unable to read facility activity. Refresh to try again."); }
        finally {
            reading.current = false;
            if (showLoading) setLoading(false);
        }
    }, []);
    useFocusEffect(useCallback(() => {
        if (Platform.OS !== "android") return;
        void load();
        const subscription = AppState.addEventListener("change", state => { if (state === "active") void load(); });
        // A headless check may still be saving a run when the app returns to the foreground.
        const refresh = setInterval(() => {
            if (AppState.currentState === "active") void load(false);
        }, 3000);
        return () => {
            subscription.remove();
            clearInterval(refresh);
        };
    }, [load]));
    const test = async (delay: 0 | 10) => {
        if (testing.current) return;
        testing.current = true;
        setTestDelay(delay);
        setFeedback(undefined);
        try {
            await sendTestNotification(delay);
            setFeedback(delay ? "Test notification scheduled for 10 seconds from now. You can leave the app." : "Test notification submitted.");
        } catch (reason) {
            setFeedback(reason instanceof Error ? reason.message : "無法傳送Test notification，請重試。");
        } finally { testing.current = false; setTestDelay(undefined); }
    };
    return <SafeAreaView edges={["left", "right", "bottom"]} style={[layout.screen, {backgroundColor: colors.background}]}>
        {Platform.OS !== "android" ? <View style={layout.content}>
            <Text variant="bodyLarge">Notification tests and facility diagnostics require Android.</Text>
        </View> : <FlatList data={rows} extraData={expanded} keyExtractor={item => item.id} contentContainerStyle={layout.content}
            ListHeaderComponent={<View style={layout.section}>
                <Text variant="titleLarge" accessibilityRole="header">Notification tests</Text>
                <Button mode="outlined" icon="bell-outline" contentStyle={layout.button}
                    loading={testDelay === 0} disabled={testDelay !== undefined} onPress={() => void test(0)}>Test notification</Button>
                <Button mode="outlined" icon="bell-outline" contentStyle={layout.button}
                    loading={testDelay === 10} disabled={testDelay !== undefined} onPress={() => void test(10)}>Test notification in 10 seconds</Button>
                {feedback && <Text accessibilityLiveRegion="polite">{feedback}</Text>}
                <Text variant="titleLarge" accessibilityRole="header">Facility activity · Latest 30 runs</Text>
                <Text variant="bodyMedium" style={{color: colors.onSurfaceVariant}}>
                    Foreground fetches and background checks are recorded. Android may delay scheduled runs. All times are Hong Kong time (UTC+08:00).
                </Text>
                <Button icon="reload" loading={loading} disabled={loading} contentStyle={layout.button}
                    onPress={() => void load()}>Refresh</Button>
                {error && <Text accessibilityRole="alert" style={{color: colors.error}}>{error}</Text>}
            </View>}
            ListEmptyComponent={!loading && !error ? <Text variant="bodyLarge">No facility activity recorded.</Text> : undefined}
            renderItem={({item}) => {
                const timestamp = hongKongTimestamp(item.startedAt);
                const origin = item.origin === "foreground" ? "Foreground" : "Background";
                const title = `${timestamp} · ${origin} · ${stageLabels[item.stage]}`;
                const open = expanded === item.id;
                return <View>
                    <Divider/>
                    <TouchableRipple accessibilityRole="button" accessibilityLabel={`${timestamp}, ${origin}, ${stageLabels[item.stage]}`}
                        accessibilityHint={open ? "Hide run details" : "Show run details"}
                        accessibilityState={{expanded: open}} onPress={() => setExpanded(open ? undefined : item.id)}>
                        <View style={[layout.heading, {paddingVertical: 16, minHeight: 56}]}>
                            <Text variant="titleMedium" style={layout.grow}>{title}</Text>
                            <Icon source={open ? "chevron-up" : "chevron-down"} size={24} color={colors.onSurfaceVariant}/>
                        </View>
                    </TouchableRipple>
                    {open && <View style={[layout.section, {paddingBottom: 16}]}>
                        <Text>{timestamp} (Hong Kong time)</Text>
                        <Text>{lastStageLabels[item.stage]}</Text>
                        <Text>Origin · {origin}</Text>
                        {item.trigger && <Text>Trigger · {item.trigger}</Text>}
                        {!!item.reason && <Text>{reasonLabels[item.reason] ?? item.reason}</Text>}
                        {item.scheduler && <Text>Scheduler · {item.scheduler === "alarm" ? "AlarmManager" : "Expo BackgroundTask"}</Text>}
                        {item.interval !== undefined && <Text>Requested interval · {item.interval} min</Text>}
                        <Text>Monitored scope · {item.scope === "all" ? "All stations" : item.scope === "favorites" ? "Favorite stations" : "Not read yet"}</Text>
                        <Text>MTR facility API · {item.apiCalled ? "Request started" : "Not called"}</Text>
                        {item.stationsChecked !== undefined && <Text>Facility feed read · {item.stationsChecked} stations checked</Text>}
                        <Text>Notifications submitted · {item.notifications}</Text>
                        {item.facilities?.length === 0 && <Text>No relevant outage notices</Text>}
                        {item.facilities?.map((facility, index) => {
                            const field = (key: "name" | "location" | "message") => {
                                if (facility.english?.[key]) return facility.english[key];
                                const value = formatPlatformDirections(facility[key], facility.stationCode, facilityPlatformLine(facility.stationCode, facility));
                                return value === facility[key] ? `Source text · ${value}` : value;
                            };
                            return <View key={index} style={{gap: 4}}>
                                <Text variant="titleSmall">{mtrStationInfo[facility.stationCode]?.englishName ?? facility.stationCode} · {field("name")}</Text>
                                {!!(facility.location || facility.english?.location) && <Text>{field("location")}</Text>}
                                <Text style={{color: colors.onSurfaceVariant}}>{field("message")}</Text>
                            </View>;
                        })}
                    </View>}
                </View>;
            }}/>}
    </SafeAreaView>;
}
