import {useCallback, useRef, useState} from "react";
import {AppState, Linking, Platform, View} from "react-native";
import {useFocusEffect} from "expo-router";
import {Button, RadioButton, Switch, Text, TouchableRipple, useTheme} from "react-native-paper";
import {getAlertSettings, setAlertSettings} from "../../services/facilityNotifications";
import {latestPreferenceWriter} from "../../services/latestPreferenceWriter";
import {AlertScope} from "../../data/facilityAlertMonitor";
import {layout} from "../theme";

type NotificationSettings = Awaited<ReturnType<typeof getAlertSettings>>;
type Choice = Pick<NotificationSettings, "enabled" | "scope">;
const writer = latestPreferenceWriter(({enabled, scope}: Choice) => setAlertSettings(enabled, scope));

export default function FacilityNotificationSettings() {
    const {colors} = useTheme();
    const [settings, setSettings] = useState<NotificationSettings>();
    const [error, setError] = useState<string>();
    const pending = useRef<Choice | undefined>(undefined);
    const readVersion = useRef(0);
    const load = useCallback(async () => {
        if (pending.current) return; // The latest save will refresh permission and actual settings.
        const version = ++readVersion.current;
        try {
            await writer.whenSettled();
            const stored = await getAlertSettings();
            if (version === readVersion.current) setSettings(stored);
        } catch {
            if (version === readVersion.current) {
                setSettings(undefined);
                setError(previous => previous ?? "無法讀取通知設定，請重試。");
            }
        }
    }, []);
    useFocusEffect(useCallback(() => {
        if (Platform.OS !== "android") return;
        void load();
        const subscription = AppState.addEventListener("change", state => { if (state === "active") void load(); });
        return () => subscription.remove();
    }, [load]));
    const change = async (update: (current: Choice) => Choice) => {
        if (!settings) return;
        const next = update(pending.current ?? settings);
        ++readVersion.current;
        pending.current = next;
        setSettings({...settings, ...next});
        setError(undefined);
        try {
            await writer.save(next);
        } catch (reason) {
            if (pending.current === next) {
                setError(reason instanceof Error ? reason.message : "無法儲存通知設定，請重試。");
            }
        }
        if (pending.current === next) {
            pending.current = undefined;
            await load();
        }
    };
    if (Platform.OS !== "android") return <View style={layout.section}>
        <Text variant="titleLarge" accessibilityRole="header">通知</Text>
        <Text variant="bodyLarge" style={{color: colors.onSurfaceVariant}}>無障礙設施停用及恢復通知現時支援 Android。</Text>
    </View>;
    return <View style={layout.section}>
        <Text variant="titleLarge" accessibilityRole="header">通知</Text>
        <TouchableRipple accessibilityRole="switch" accessibilityLabel="無障礙設施停用及恢復通知"
            accessibilityState={{checked: settings?.enabled ?? false, disabled: !settings}}
            disabled={!settings} onPress={() => void change(({enabled, scope}) => ({enabled: !enabled, scope}))}>
            <View style={[layout.heading, {minHeight: 64, backgroundColor: colors.surface, padding: 16, gap: 16}]}>
                <Text variant="bodyLarge" style={layout.grow}>無障礙設施停用及恢復通知</Text>
                <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <Switch value={settings?.enabled ?? false} disabled={!settings}/>
                </View>
            </View>
        </TouchableRipple>
        <Text variant="bodyMedium" style={{color: colors.onSurfaceVariant}}>
            首次檢查只記錄現有停用設施，其後新停用及恢復服務各通知一次。已記錄的設施停用通告從有效資料中消失時，視為恢復服務並通知。
        </Text>
        <Text variant="titleMedium">通知範圍</Text>
        <RadioButton.Group value={settings?.scope ?? "favorites"}
            onValueChange={value => void change(({enabled}) => ({enabled, scope: value as AlertScope}))}>
            <RadioButton.Item label="收藏車站" value="favorites" disabled={!settings} style={{minHeight: 56}}/>
            <RadioButton.Item label="所有車站" value="all" disabled={!settings} style={{minHeight: 56}}/>
        </RadioButton.Group>
        {settings?.scope === "favorites" && settings.empty && <Text variant="bodyMedium">
            你尚未收藏車站。新增收藏後，系統會開始監察該車站，首次檢查只記錄現有停用設施。
        </Text>}
        {settings && !settings.permitted && <>
            <Text variant="bodyMedium">Android 通知權限尚未開啟。啟用通知時會要求權限，也可到系統設定允許。</Text>
            <Button onPress={() => void Linking.openSettings().catch(() => setError("無法開啟 Android 設定，請手動開啟。"))}
                contentStyle={{minHeight: 48}}>開啟 Android 設定</Button>
        </>}
        {settings && !settings.available && <Text variant="bodyMedium">背景檢查受限制，請檢查 Android 的電池及背景活動設定。</Text>}
        {!settings && !error && <Text accessibilityLiveRegion="polite">正在讀取通知設定…</Text>}
        {error && <Text accessibilityRole="alert" style={{color: colors.error}}>{error}</Text>}
        {error && <Button onPress={() => { setError(undefined); void load(); }} contentStyle={{minHeight: 48}}>重新讀取設定</Button>}
    </View>;
}
