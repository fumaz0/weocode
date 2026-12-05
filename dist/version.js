import { readFileSync } from "node:fs";
function readPackageVersion() {
    try {
        const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
        const data = JSON.parse(raw);
        return typeof data.version === "string" && data.version.trim()
            ? data.version.trim()
            : "0.0.0";
    }
    catch {
        return "0.0.0";
    }
}
export const VERSION = readPackageVersion();
export const APP_NAME = "weocode";
export const CONFIG_DIR_NAME = ".weocode";
