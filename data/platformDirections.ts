import platformDirections from "./json/platform_directions.json";
import {mtrStationInfo} from "./MTRStationInfo";

type PlatformLabel = string | Record<string, string>;
const stations: Record<string, Record<string, PlatformLabel>> = platformDirections;
const stationCodes = new Map(Object.values(mtrStationInfo).filter(station => station.code)
    .map(station => [station.chineseName, station.code]));
const namedStation = new RegExp(`(${[...stationCodes.keys()].join("|")})站(?:的)?(?:[\\u4e00-\\u9fff]{1,4}[綫線])?\\s*(?:第)?$`);
// A number attached to a Latin letter can be a lift or exit ID (e.g. B2).
const numberToken = /(?:\b[0-9]+|[０-９一二三四五六七八九十]+)/.source;
const platformReference = new RegExp(
    `(?:${numberToken}\\s*(?:號\\s*)?(?:及|和|與|、|[／/＆&]|至|到|[-–])\\s*)*${numberToken}\\s*號\\s*月台`, "g");
const platformNumber = /[0-9０-９一二三四五六七八九十]+/g;

function platformKey(raw: string): string {
    const number = raw.normalize("NFKC");
    const digit = "〇一二三四五六七八九十".indexOf(number);
    return digit > 0 ? String(digit) : number;
}

export function formatPlatformDirections(text: string, stationCode: string, facilityContext = ""): string {
    let previousCode = stationCode, previousEnd = 0;
    return text.replace(platformReference, (reference: string, offset: number) => {
        const before = text.slice(0, offset);
        const after = text.slice(offset + reference.length);
        const clause = before.split(/[。；，\n]/).pop() ?? "";
        const named = clause.match(namedStation);
        const continuesList = /^\s*(?:及|和|與|、|[／/＆&]|至|到|[-–])\s*$/.test(text.slice(previousEnd, offset));
        const code = named ? stationCodes.get(named[1])! : continuesList ? previousCode : stationCode;
        previousCode = code;
        previousEnd = offset + reference.length;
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
            const context = (text + facilityContext).replace(/線/g, "綫");
            const mentioned = lines.filter(name => context.includes(name));
            if (mentioned.length === 1) return label[mentioned[0]];
            return lines.map(line => line + label[line]).join("或");
        });
        if (labels.every(label => label === labels[0])) {
            return labels[0] ? `${reference}（${labels[0]}）` : reference;
        }
        return numbers.map((number, index) => `${number}號月台${labels[index] ? `（${labels[index]}）` : ""}`).join("及");
    });
}
