import platformDirections from "./json/platform_directions.json";
import type {FacilityOutage} from "./type/FacilityOutage";
import {mtrStationInfo} from "./MTRStationInfo";

type PlatformLabel = string | Record<string, string>;
const stations: Record<string, Record<string, PlatformLabel>> = platformDirections;
const stationCodes = new Map(Object.values(mtrStationInfo).filter(station => station.code)
    .map(station => [station.chineseName, station.code]));
const namedStation = new RegExp(`(${[...stationCodes.keys()].join("|")})站(?:的)?(?:[\\u4e00-\\u9fff]{1,4}[綫線])?\\s*(?:第)?$`);
// A number attached to a Latin letter can be a lift or exit ID (e.g. B2).
const numberToken = /(?:\b[0-9]+|[０-９一二三四五六七八九十]+)/.source;
const platformPattern = `(?:${numberToken}\\s*(?:號\\s*)?(?:及|和|與|、|[／/＆&]|至|到|[-–])\\s*)*${numberToken}\\s*號\\s*月台`;
const destination = /往[\u4e00-\u9fff／/、]+?/.source;
const platformReference = new RegExp(
    `(${destination}(?:方向的?|的)\\s*(?:第)?)?(${platformPattern})(\\s*(?:[（(]\\s*${destination}(?:方向)?\\s*[）)]|${destination}方向))?`, "g");
const platformNumber = /[0-9０-９一二三四五六七八九十]+/g;

function platformKey(raw: string): string {
    const number = raw.normalize("NFKC");
    const digit = "〇一二三四五六七八九十".indexOf(number);
    return digit > 0 ? String(digit) : number;
}

// Require every destination supplied by MTR to belong to the same line on every named platform.
function destinationLine(code: string, reference: string, direction: string): string | undefined {
    const places = direction.replace(/^.*?往/, "").replace(/(?:方向|的|[）)]).*$/, "").trim().split(/[／/、]/);
    const numbers = reference.match(platformNumber) ?? [];
    const labels = numbers.map(number => stations[code]?.[platformKey(number)]);
    const first = labels[0];
    if (!first || typeof first === "string") return;
    const matches = Object.keys(first).filter(line => labels.every(label => {
        if (!label || typeof label === "string") return false;
        const usual = label[line]?.slice(1, -2).split("／");
        return places.every(place => usual?.includes(place));
    }));
    return matches.length === 1 ? matches[0] : undefined;
}

type FacilityLineEvidence = Pick<FacilityOutage, "name" | "location" | "platform"> & {message?: string};

const routeAdvice = /請|建議|其他|如需|如要|乘客[可應]|[可應](?:以)?(?:改|選擇|使用|乘搭|經|前往)|轉乘|改用|替代/;

export function facilityPlatformLine(code: string, facility: FacilityLineEvidence): string | undefined {
    const labels = stations[code]?.["1"];
    if (!labels || typeof labels === "string") return;
    const lines = new Set<string>();
    for (const key of ["name", "location", "platform", "message"] as const) {
        // Only the primary description concerns the failed facility. Later instructions can name other platforms.
        const primary = facility[key]?.split(key === "message" ? /[，,。；;\n]/ : /[。；\n]/, 1)[0].split(routeAdvice, 1)[0] ?? "";
        if (key === "message" && !/停用|暫停|維修|保養|故障|更換|翻新/.test(primary)) continue;
        if (primary.includes("站") && [...stationCodes].some(([station, other]) => code !== other && primary.includes(station + "站"))) continue;
        const normalized = primary.replace(/線/g, "綫");
        if (key !== "message") {
            for (const line of Object.keys(labels)) if (normalized.includes(line)) lines.add(line);
        }
        for (const [, prefix, reference, suffix] of normalized.matchAll(platformReference)) {
            const direction = prefix || suffix;
            const line = direction && destinationLine(code, reference, direction);
            if (line) lines.add(line);
        }
        // MTR can supply just the destination in the dedicated platform field.
        if (key === "platform" && /^往[^（）()\s]+方向$/.test(normalized)) {
            for (const reference of facility.location.matchAll(platformReference)) {
                const line = destinationLine(code, reference[2], normalized);
                if (line) lines.add(line);
            }
        }
    }
    return lines.size === 1 ? [...lines][0] : undefined;
}

export function formatPlatformDirections(text: string, stationCode: string, facilityLine?: string): string {
    let previousCode = stationCode, previousEnd = 0;
    return text.replace(platformReference, (whole: string, prefixDirection: string | undefined,
        reference: string, suffixDirection: string | undefined, offset: number) => {
        const before = text.slice(0, offset);
        const after = text.slice(offset + whole.length);
        const clause = before.split(/[。；，\n]/).pop() ?? "";
        const named = clause.match(namedStation);
        const continuesList = /^\s*(?:及|和|與|、|[／/＆&]|至|到|[-–])\s*$/.test(text.slice(previousEnd, offset));
        const code = named ? stationCodes.get(named[1])! : continuesList ? previousCode : stationCode;
        previousCode = code;
        previousEnd = offset + whole.length;
        const direction = prefixDirection || suffixDirection;
        if (direction) {
            const line = destinationLine(code, reference, direction);
            const preceding = clause.trimEnd();
            if (!line || /[綫線](?:的)?$/.test(preceding) || (prefixDirection && suffixDirection)) return whole;
            return suffixDirection?.trimStart().startsWith("往") ? line + whole : whole.replace("往", line + "往");
        }
        // Keep directions already supplied by MTR, including temporary service arrangements.
        if (/往[^，。；、（）()月台\s]{1,12}(?:方向的?|的)[）)]?\s*(?:第)?$/.test(before) ||
            /^\s*[（(]\s*(?:(?:[^（）()，。；]{1,5}[綫線])?往|落客專用|備用月台)/.test(after) ||
            /^\s*往[^，。；、（）()月台\s]{1,10}方向/.test(after)) return reference;

        if (!Object.hasOwn(stations, code)) return reference;
        const numbers = reference.match(platformNumber)!;
        // A range can include intermediate platforms serving other destinations.
        if (/[至到–-]/.test(reference)) {
            const first = Number(platformKey(numbers[0])), last = Number(platformKey(numbers[1]));
            if (numbers.length !== 2 || !(first < last && last <= 9)) return reference;
            numbers.splice(0, 2, ...Array.from({length: last - first + 1}, (_, i) => String(first + i)));
        }
        const labels = numbers.map(number => {
            const label = stations[code][platformKey(number)];
            if (!label || typeof label === "string") return label;
            // Some interchanges reuse the same numbers on different lines.
            const prefix = clause.replace(/線/g, "綫").trimEnd();
            const lines = Object.keys(label);
            const adjacent = lines.find(name => prefix.endsWith(name) || prefix.endsWith(name + "的") ||
                after.trimStart().replace(/線/g, "綫").startsWith(`（${name}）`));
            if (adjacent) return label[adjacent];
            if (code === stationCode && facilityLine && lines.includes(facilityLine) && !routeAdvice.test(before)) {
                return facilityLine + label[facilityLine];
            }
            return lines.map(line => line + label[line]).join("或");
        });
        if (labels.every(label => label === labels[0])) {
            return labels[0] ? `${reference}（${labels[0]}）` : reference;
        }
        return numbers.map((number, index) => `${number}號月台${labels[index] ? `（${labels[index]}）` : ""}`).join("及");
    });
}
