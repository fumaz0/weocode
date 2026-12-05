import fs from "node:fs";
import os from "node:os";
import path from "node:path";
export function isHomeDirectory(dir) {
    return path.resolve(dir) === path.resolve(os.homedir());
}
/**
 * Returns directories from the project root down to the working directory.
 * Stops at the nearest git repository root, or at the home directory when the
 * project is not inside a repository.
 */
export function projectDirectories(cwd) {
    const dirs = [];
    let dir = path.resolve(cwd);
    for (;;) {
        dirs.push(dir);
        if (isHomeDirectory(dir))
            break;
        try {
            if (fs.existsSync(path.join(dir, ".git")))
                break;
        }
        catch {
            // Ignore permission errors and keep walking up.
        }
        const parent = path.dirname(dir);
        if (parent === dir)
            break;
        dir = parent;
    }
    return dirs.reverse();
}
