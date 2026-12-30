/**
 * @jest-environment jsdom
 */

import { mockAssignmentEntry } from "./mock/generator";
import { Settings } from "../features/setting/types";
import { decodeSettings } from "../features/setting/decode";
import { getClosestTime } from "../utils";
import { EntryProtocol } from "../features/entity/type";
import { MaxTimestamp } from "../constant";

const mockVersion = jest.fn();
jest.mock("../constant", () => ({
    get VERSION() {
        return mockVersion();
    },
    get MaxTimestamp() {
        return 99999999999999;
    }
}));
describe("getFetchTime(showCompleted)", () => {
    test("All greater than or equal to currentTime", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: false,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 100;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 300, false),
            mockAssignmentEntry("id2", 200, 300, false),
            mockAssignmentEntry("id3", 100, 300, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(100);
    });

    test("All greater than or equal to currentTime(showLate)", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: true,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 100;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 300, false),
            mockAssignmentEntry("id2", 200, 300, false),
            mockAssignmentEntry("id3", 100, 300, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(100);
    });

    test("Some older than currentTime", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: false,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 100;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 300, false),
            mockAssignmentEntry("id2", 200, 250, false),
            mockAssignmentEntry("id3", 50, 250, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(200);
    });

    test("Some older than currentTime(showLate)", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: true,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 100;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 300, false),
            mockAssignmentEntry("id2", 200, 250, false),
            mockAssignmentEntry("id3", 50, 250, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(200);
    });

    test("All older than currentTime", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: false,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 500;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 600, false),
            mockAssignmentEntry("id2", 200, 600, false),
            mockAssignmentEntry("id3", 50, 600, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(MaxTimestamp);
    });

    test("All older than currentTime(showLate)", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: true,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 500;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 600, false),
            mockAssignmentEntry("id2", 200, 600, false),
            mockAssignmentEntry("id3", 50, 600, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(600);
    });

    test("All older than currentTime(show Late)", () => {
        const settings = new Settings();
        settings.miniSakaiOption = {
            showCompletedEntry: true,
            showLateAcceptedEntry: true,
            hideUnpublishedAssignments: true,
            overlayFullScreen: false,
            downloadAsZip: false
        };
        settings.appInfo.currentTime = 500;
        const input: Array<EntryProtocol> = [
            mockAssignmentEntry("id1", 300, 600, false),
            mockAssignmentEntry("id2", 200, 700, false),
            mockAssignmentEntry("id3", 50, 800, false)
        ];
        const output = getClosestTime(settings, input);
        expect(output).toBe(600);
    });
});

test("取り置き時間に保存された空欄（null）や負の数は、初めの値に戻す", () => {
    const initial = new Settings().cacheInterval;
    expect(decodeSettings({ cacheInterval: { assignment: null, quiz: -5 } }).cacheInterval).toEqual(initial);
    expect(decodeSettings({ cacheInterval: { assignment: 0, quiz: 30 } }).cacheInterval).toEqual({ assignment: 0, quiz: 30 });
    expect(decodeSettings({}).cacheInterval).toEqual(initial);
});
