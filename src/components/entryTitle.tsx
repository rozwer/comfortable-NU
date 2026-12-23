/** 課題名。押すと TACT の提出画面（小テストは講義サイト）を開く。 */
import React, { useState } from "react";
import { openAssignment } from "../features/tact/coursework";
import { createLogger } from "../utils/logger";
import { AssignmentEntry } from "../features/entity/assignment/types";
import { QuizEntry } from "../features/entity/quiz/types";
import { EntryUnion } from "./entryTab";

const logger = createLogger("entryTitle");

export function EntryTitle({ entry, courseID, isSubset }: { entry: EntryUnion; courseID: string; isSubset: boolean }) {
    const [opening, setOpening] = useState(false);
    const site = `/portal/site/${courseID}`;
    // 拡張のポップアップは TACT の外にあり、提出画面の場所を調べられない。
    if (isSubset || !(entry instanceof AssignmentEntry || entry instanceof QuizEntry)) return <>{entry.title}</>;
    if (entry instanceof QuizEntry) return <a className="cs-entry-link" href={site} title="講義サイトを開く">{entry.title}</a>;
    const open = async () => {
        setOpening(true);
        try {
            await openAssignment(courseID, entry.id);
        } catch (error) {
            logger.warn("課題のページを開けませんでした", error);
            window.location.href = site;
        } finally {
            setOpening(false);
        }
    };
    return <button type="button" className="cs-entry-link" title="TACTの課題を開く" disabled={opening} onClick={() => void open()}>{entry.title}</button>;
}
