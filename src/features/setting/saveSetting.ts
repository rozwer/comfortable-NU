import _ from "lodash";
import { updateStorage } from "../storage";
import { SettingsStorage } from "../../constant";

/** 変えた項目だけを書き、別のタブで変えた設定を残す。 */
export const saveSetting = async (hostname: string, path: string, value: unknown): Promise<void> => {
    await updateStorage<object>(hostname, SettingsStorage, {}, stored => _.set(_.cloneDeep(stored), path, value));
};
