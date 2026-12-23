import { isOutdated } from "../features/storage";
import React, { useContext } from "react";
import { useTranslation } from "./helper";
import { createLogger } from "../utils/logger";
import { createDateString, dismissalText, formatTimestamp, getDaysUntil, getEntities, updateIsReadFlag } from "../utils";

const logger = createLogger('main');
import { EntityUnion, EntryTab, EntryUnion, MemoAddInfo, dueTone } from "./entryTab";
import { SettingsChange, SettingsTab } from "./settings";
import { SubmittedEntryList } from "./submittedEntryList";
import { EntryActions, EntryCourses, EntryWithCourse } from "./entryRow";
import _ from "lodash";
import { icon } from "../features/shared/icons";
import { MaxTimestamp } from "../constant";
import { applyColorSettings, toggleMiniSakai } from "../minisakai";
import { Settings } from "../features/setting/types";
import { getStoredSettings } from "../features/setting/getSetting";
import { saveSetting } from "../features/setting/saveSetting";
import { addFavoritedCourseSites } from "../features/favorite";
import { getBaseURL } from "../features/api/fetch";
import { v4 as uuidv4 } from "uuid";
import { MemoEntry } from "../features/entity/memo/types";
import { removeMemoEntry, saveNewMemoEntry } from "../features/entity/memo/saveMemo";
import { createFavoritesBar, dueByCourse, resetFavoritesBar } from "./favoritesBar";
import { getSakaiCourses } from "../features/course/getCourse";
import { DatepickerModal } from "./datepickerModal";
import { i18nMessage } from "../features/chrome/index";

export const MiniSakaiContext = React.createContext<{
    settings: Settings;
}>({
    settings: new Settings()
});

type MiniSakaiRootProps = { subset: boolean; hostname: string };
/**
 * -----------------------------------------------------------------
 * Modified by: roz
 * Date       : 2025-05-19
 * Changes    : 提出済み・非表示タブのステート対応を追加
 * Category   : タイプ拡張
 * -----------------------------------------------------------------
 */
type MiniSakaiRootState = {
    settings: Settings;
    entities: EntityUnion[];
    loading: boolean;
    refreshing: boolean;
    loadFailed: boolean;
    shownTab: "assignment" | "settings" | "submitted" | "dismissed";
    memoBoxShown: boolean;
    /**
     * -----------------------------------------------------------------
     * Modified by: roz
     * Date       : 2025-05-20
     * Changes    : 提出済みタブ用のメモボックス表示状態を追加
     * Category   : 状態管理
     * -----------------------------------------------------------------
     */
    submittedMemoBoxShown: boolean; // 提出済みタブ用のメモボックス表示状態
    currentEntry: EntryUnion | null; // 日付設定対象のエントリ
    undo: { message: string; restore: () => Promise<void> } | null; // 直前に消した・隠したもの
};

export class MiniSakaiRoot extends React.Component<MiniSakaiRootProps, MiniSakaiRootState> {
    private clock?: number;
    private undoTimer?: number;
    /** 後から始めた読み込みの結果を、先に始めた分で上書きしない */
    private loads = 0;
    private barState = "";
    private handleSubmittedTabClick: () => void;
    private handleDismissedTabClick: () => void;

    constructor(props: MiniSakaiRootProps) {
        super(props);
        this.state = {
            settings: new Settings(),
            entities: new Array<EntityUnion>(),
            loading: true,
            refreshing: false,
            loadFailed: false,
            shownTab: "assignment",
            memoBoxShown: false,
            submittedMemoBoxShown: false,
            currentEntry: null,
            undo: null
        };

        this.onMemoAdd = this.onMemoAdd.bind(this);
        this.onSettingsChange = this.onSettingsChange.bind(this);

        this.handleSubmittedTabClick = () => { this.setState({ shownTab: "submitted" }); };
        this.handleDismissedTabClick = () => { this.setState({ shownTab: "dismissed" }); };
    }

    componentDidMount() {
        /**
         * -----------------------------------------------------------------
         * Modified by: roz
         * Date       : 2025-05-19
         * Changes    : タブクリックイベントリスナーの追加
         * Category   : イベント処理
         * -----------------------------------------------------------------
         */
        // 提出済みタブクリック時のイベントリスナーを登録
        document.addEventListener('submittedTabClick', this.handleSubmittedTabClick);

        // 非表示タブクリック時のイベントリスナーを登録
        document.addEventListener('dismissedTabClick', this.handleDismissedTabClick);
        
        document.addEventListener('cs-mini-open', this.refreshTime);
        this.clock = window.setInterval(() => {
            if (!this.props.subset && this.barState !== this.dueState()) this.drawBar();
            if (this.props.subset || document.getElementById("miniSakai")?.classList.contains("cs-show")) {
                this.forceUpdate();
            }
        }, 60000);
        getStoredSettings(this.props.hostname).then(settings => {
            applyColorSettings(settings, this.props.subset);
            this.setState({ settings }, () => this.reloadEntities());
        }).catch(this.handleLoadError);
    }

    componentWillUnmount() {
        /**
         * -----------------------------------------------------------------
         * Modified by: roz
         * Date       : 2025-05-19
         * Changes    : イベントリスナーのクリーンアップ
         * Category   : イベント処理
         * -----------------------------------------------------------------
         */
        window.clearInterval(this.clock);
        window.clearTimeout(this.undoTimer);
        document.removeEventListener('cs-mini-open', this.refreshTime);
        document.removeEventListener('submittedTabClick', this.handleSubmittedTabClick);
        document.removeEventListener('dismissedTabClick', this.handleDismissedTabClick);
    }

    /** 開いた時は、ほかのタブや画面で変わった分を読み直す。 */
    private refreshTime = () => {
        this.forceUpdate();
        if (!this.state.loading) this.reloadEntities();
    };

    private dueState = () => JSON.stringify(Array.from(dueByCourse(this.state.settings, this.state.entities).entries()));
    private drawBar(): void {
        this.barState = this.dueState();
        resetFavoritesBar();
        createFavoritesBar(this.state.settings, this.state.entities);
    }

    private handleLoadError = (error: unknown) => {
        logger.error("Failed to load entities:", error);
        this.setState({ loading: false, loadFailed: true });
    };

    /** 取り置きを使わず、いま取り直す */
    private refresh = () => this.setState({ refreshing: true }, () => {
        this.reloadEntities(false, true).finally(() => this.setState({ refreshing: false }));
    });

    private reloadEntities(cacheOnly = this.props.subset, force = false): Promise<void> {
        const load = ++this.loads;
        return getEntities(this.state.settings, getSakaiCourses(), cacheOnly, force).then(async fetched => {
            // 通信を待つ間に、別のタブでメモや非表示の印が変わっていることがある。
            const entities = cacheOnly ? fetched : await getEntities(this.state.settings, getSakaiCourses(), true);
            const settings = await getStoredSettings(this.props.hostname);
            // 取り直す間にメモの追加などがあれば、その変更と合わせて読み直す。
            if (load !== this.loads) return cacheOnly ? undefined : this.reloadEntities(true);
            updateIsReadFlag(window.location.href, entities.assignment, this.props.hostname);
            this.setState({
                settings,
                entities: [...entities.assignment, ...entities.quiz, ...entities.memo],
                loading: false,
                loadFailed: false
            });
        }).catch(this.handleLoadError);
    }

    private async setDismissal(entry: EntryUnion, date: string | undefined) {
        const updated = _.cloneDeep(entry);
        updated.checkTimestamp = date;
        await updated.save(this.props.hostname);
    }

    /** 変更を保存して一覧を読み直す。undo を渡すと「元に戻す」をしばらく出す。 */
    private change(save: Promise<void>, undo: MiniSakaiRootState["undo"] = null) {
        window.clearTimeout(this.undoTimer);
        save.then(() => {
            if (undo) this.undoTimer = window.setTimeout(() => this.setState({ undo: null }), 10000);
            this.setState({ currentEntry: null, undo }, () => this.reloadEntities(true));
        }).catch(this.handleLoadError);
    }

    /** 1 回押すだけで非表示にする。締切が延びても戻ってこないよう、受付終了の 1 年後までとする。 */
    private dismiss = ({ entry }: EntryWithCourse) => {
        const close = entry.getCloseDate();
        const until = new Date(Math.max(Date.now(), close === MaxTimestamp ? 0 : close * 1000));
        until.setFullYear(until.getFullYear() + 1);
        this.change(this.setDismissal(entry, dismissalText(until)), {
            message: i18nMessage("entry_dismissed", [entry.title]),
            restore: () => this.setDismissal(entry, entry.checkTimestamp)
        });
    };

    private deleteMemo = ({ entry, course }: EntryWithCourse) => {
        const { hostname } = this.props, memo = entry as MemoEntry;
        this.change(removeMemoEntry(hostname, memo), {
            message: i18nMessage("memo_deleted", [memo.title]),
            restore: () => saveNewMemoEntry(hostname, memo, course)
        });
    };

    private snooze(entry: EntryUnion, date: Date) {
        const message = i18nMessage("entry_snoozed", [entry.title, createDateString(date.getTime() / 1000)]);
        this.change(this.setDismissal(entry, dismissalText(date)), { message, restore: () => this.setDismissal(entry, entry.checkTimestamp) });
    }

    private entryActions = (entry: EntryUnion): EntryActions => ({
        left: [
            { icon: "minus", label: i18nMessage("dismiss_entry"), run: this.dismiss },
            { icon: "clock", label: i18nMessage("snooze_entry"), run: ({ entry }) => this.setState({ currentEntry: entry }) },
        ],
        right: entry instanceof MemoEntry ? { icon: "close", label: i18nMessage("delete_memo"), run: this.deleteMemo } : undefined
    });

    private hiddenActions = (): EntryActions => ({
        left: [{ icon: "undo", label: i18nMessage("restore_entry"), run: ({ entry }) => this.change(this.setDismissal(entry, undefined)) }]
    });

    /** 保存できたら true。できなければ、書いた内容を欄に残す。 */
    private async onMemoAdd(memo: MemoAddInfo): Promise<boolean> {
        if (!(memo.due > Date.now() / 1000)) {
            alert(i18nMessage("future_date_required"));
            return false;
        }
        const newMemo = new MemoEntry(uuidv4(), memo.content, memo.due, false);
        try {
            await saveNewMemoEntry(this.state.settings.appInfo.hostname, newMemo, memo.course);
        } catch (error) {
            logger.error("Failed to save memo:", error);
            alert(i18nMessage("memo_save_failed"));
            return false;
        }
        this.setState({ memoBoxShown: false, submittedMemoBoxShown: false }, () => this.reloadEntities(true));
        return true;
    }

    private onSettingsChange(change: SettingsChange) {
        const [path, value] = change.type === "reset-color" ? ["color", new Settings().color] : [change.id, change.newValue];
        const newSettings = _.cloneDeep(this.state.settings);
        _.set(newSettings, path, value);
        saveSetting(this.props.hostname, path, value).then(() => {
            this.setState({ settings: newSettings });
            applyColorSettings(newSettings, this.props.subset);
            // 時間割モーダルにも色設定を適用
            this.applyColorsToTimetableModal(newSettings);
        }).catch(error => {
            logger.error("Failed to save settings:", error);
            alert(i18nMessage("settings_save_failed"));
        });
    }

    /**
     * 時間割モーダルに色設定を適用する
     */
    private applyColorsToTimetableModal(settings: Settings) {
        const timetableModal = document.querySelector('.cs-timetable-modal') as HTMLElement;
        if (timetableModal) {
            for (const colorName of Object.getOwnPropertyNames(settings.color)) {
                // @ts-ignore
                const color = settings.color[colorName];
                timetableModal.style.setProperty(`--${colorName}`, color);
            }
            logger.debug(i18nMessage('color_settings_updated'));
        }
    }

    componentDidUpdate(prevProps: MiniSakaiRootProps, prevState: MiniSakaiRootState) {
        if (!_.isEqual(prevState.entities, this.state.entities)) {
            addFavoritedCourseSites(getBaseURL()).then(() => {
                this.drawBar();
            }).catch((err) => {
                logger.error("Failed to add favorited course sites:", err);
            });
        }
        if (!_.isEqual(prevState.settings, this.state.settings)) {
            this.drawBar();
            applyColorSettings(this.state.settings, this.props.subset);
        }
    }

    render(): React.ReactNode {

        if (isOutdated()) return null; // 拡張が更新され、画像や文言を読めない
        const entryTabShown = this.state.shownTab === "assignment";
        const settingsTabShown = this.state.shownTab === "settings";

        const { shownTab, entities, settings, currentEntry, loading, loadFailed, undo } = this.state;
        const now = Date.now() / 1000;
        // 講義を後から ID で引き直すと、課題とクイズの ID が重なったときに取り違える。
        const selected = entryTabShown || settingsTabShown ? [] : entities.flatMap(entity => {
            const entries: EntryUnion[] = entity.getEntries();
            return entries
                .filter(entry => getDaysUntil(now, entry.dueTime, entry) === shownTab &&
                    entry.getCloseDate() > now)
                .map(entry => ({ entry, course: entity.getCourse() }));
        });
        const incomplete = settings.fetchTime.assignment === null || settings.fetchTime.quiz === null;
        const showMemo = shownTab === "submitted" ? this.state.submittedMemoBoxShown : this.state.memoBoxShown;

        return (
            <MiniSakaiContext.Provider value={{ settings }}>
                <MiniSakaiLogo />
                <MiniSakaiVersion />
                {!this.props.subset && <MiniSakaiClose onClose={() => toggleMiniSakai()} />}
                {!this.props.subset && (
                    <MiniSakaiTabs
                        onAssignment={() => this.setState({ shownTab: "assignment" })}
                        onSubmitted={this.handleSubmittedTabClick}
                        onDismissed={this.handleDismissedTabClick}
                        onSettings={() => this.setState({ shownTab: "settings" })}
                        selection={shownTab}
                    />
                )}
                <div className="cs-panel-content">
                    {!settingsTabShown && !loading && (loadFailed || incomplete) && (
                        <p className="cs-refresh-error" role="status">{i18nMessage(loadFailed ? "load_failed" : "refresh_failed")}</p>
                    )}
                    {loading && !settingsTabShown && <p role="status" className="cs-empty-message">{i18nMessage("loading_entries")}</p>}
                    {!this.props.subset && !settingsTabShown && (
                        <div className="cs-panel-tools">
                        {(entryTabShown || shownTab === "submitted") && (
                            <button type="button" id="cs-add-memo-btn" aria-expanded={showMemo}
                                aria-label={i18nMessage("todo_box_add")} title={i18nMessage("todo_box_add")}
                                onClick={() => shownTab === "submitted"
                                    ? this.setState({ submittedMemoBoxShown: !showMemo })
                                    : this.setState({ memoBoxShown: !showMemo })}>
                                +
                            </button>
                        )}
                            <MiniSakaiRefresh busy={loading || this.state.refreshing} onRefresh={this.refresh} />
                        </div>
                    )}
                    {entryTabShown && !loading && (
                        <EntryTab
                            showMemoBox={this.state.memoBoxShown}
                            isSubset={this.props.subset}
                            showEmpty={!loadFailed && !incomplete}
                            entities={this.state.entities}
                            settings={this.state.settings}
                            actions={this.entryActions}
                            onMemoAdd={this.onMemoAdd}
                        />
                    )}
                    {settingsTabShown ? (
                        <SettingsTab settings={this.state.settings} onSettingsChange={this.onSettingsChange} />
                    ) : null}

                    {shownTab === "submitted" && !loading && (
                        <>
                            <SubmittedEntryList
                                entriesWithCourse={selected}
                                isSubset={this.props.subset}
                                showMemoBox={this.state.submittedMemoBoxShown}
                                onMemoAdd={this.onMemoAdd}
                                onToggleMemoBox={show => this.setState({ submittedMemoBoxShown: show })}
                            />
                            {!selected.length && !loadFailed && !incomplete &&
                                <div className="cs-tab-content-panel"><div className="cs-empty-message">{i18nMessage("no_submissions")}</div></div>}
                        </>
                    )}
                    {shownTab === "dismissed" && !loading && (
                        <EntryCourses rows={selected} tone={dueTone} isSubset={this.props.subset} actions={this.hiddenActions} />
                    )}
                    {shownTab === "dismissed" && !loading && !selected.length && !loadFailed && !incomplete &&
                        <div className="cs-tab-content-panel"><div className="cs-empty-message">{i18nMessage("no_hidden")}</div></div>}
                </div>
                {undo && (
                    <div className="cs-undo" role="status">
                        <span>{undo.message}</span>
                        <button type="button" onClick={() => this.change(undo.restore())}>{i18nMessage("undo")}</button>
                    </div>
                )}
                {currentEntry && <DatepickerModal
                    onClose={() => this.setState({ currentEntry: null })}
                    due={currentEntry.dueTime}
                    onSave={date => this.snooze(currentEntry, date)}
                    overlayFullScreen={settings.miniSakaiOption.overlayFullScreen}
                    dark={settings.appInfo.useDarkTheme}
                />}
            </MiniSakaiContext.Provider>
        );
    }
}

function MiniSakaiLogo() {
    const src = chrome.runtime.getURL("img/logo.png");
    return <img className='cs-minisakai-logo' alt='Comfortable NU' src={src} />;
}

function MiniSakaiVersion() {
    const ctx = useContext(MiniSakaiContext);
    return <p className='cs-version'>Version {ctx.settings.appInfo.version}</p>;
}

function MiniSakaiClose(props: { onClose: () => void }) {
    return (
        <button type="button" className="closebtn q" onClick={props.onClose}>
            <img src={chrome.runtime.getURL("img/closeBtn.svg")} alt="close" />
        </button>
    );
}

function MiniSakaiTabs(props: {
    onAssignment: () => void;
    onSubmitted: () => void;
    onDismissed: () => void;
    onSettings: () => void;
    selection: "assignment" | "settings" | "submitted" | "dismissed";
}) {
    const assignmentTab = useTranslation("tab_assignments");
    const settingsTab = useTranslation("tab_settings");
    const submittedTab = useTranslation("tab_submitted");
    const dismissedTab = useTranslation("tab_dismissed");

    const tabs: { key: string; label: string; onClick: () => void }[] = [
        { key: "assignment", label: assignmentTab, onClick: props.onAssignment },
        { key: "submitted", label: submittedTab, onClick: props.onSubmitted },
        { key: "dismissed", label: dismissedTab, onClick: props.onDismissed },
        { key: "settings", label: settingsTab, onClick: props.onSettings },
    ];

    return (
        <div className="cs-tab-bar">
            {tabs.map(tab => (
                <label key={tab.key} className={props.selection === tab.key ? "cs-tab-active" : ""}>
                    <input type="radio" name="cs-tab" checked={props.selection === tab.key} onChange={tab.onClick} />
                    {tab.label}
                </label>
            ))}
        </div>
    );
}

/** 取得した時刻と、いま取り直すボタン。課題と小テストで違う時は、古い方を見せる。 */
function MiniSakaiRefresh(props: { busy: boolean; onRefresh: () => void }) {
    const { assignment, quiz } = useContext(MiniSakaiContext).settings.fetchTime;
    const detail = `${i18nMessage("assignment_acquisition_date")}${formatTimestamp(assignment)}\n${i18nMessage("testquiz_acquisition_date")}${formatTimestamp(quiz)}`;
    const label = i18nMessage("refresh");
    const at = assignment == null || quiz == null ? "---" : createDateString(Math.min(assignment, quiz));
    return (
        <div className="cs-refresh">
            <span title={detail}>{props.busy ? i18nMessage("loading_entries") : `${i18nMessage("acquired_at")} ${at}`}</span>
            <button type="button" className="cs-refresh-btn" aria-label={label} title={label} disabled={props.busy}
                onClick={props.onRefresh} dangerouslySetInnerHTML={{ __html: icon("refresh") }} />
        </div>
    );
}
