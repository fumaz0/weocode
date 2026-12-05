import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, Text } from "ink";
import { MAX_INPUT_LINES, symbols } from "./theme.js";
export function InputBox({ value, cursor, placeholder, disabled = false }) {
    const lines = value.split("\n");
    const beforeCursor = value.slice(0, cursor);
    const cursorLine = beforeCursor.split("\n").length - 1;
    const lineStart = beforeCursor.lastIndexOf("\n") + 1;
    const cursorColumn = cursor - lineStart;
    let start = Math.max(0, cursorLine - (MAX_INPUT_LINES - 1));
    if (cursorLine < start + MAX_INPUT_LINES) {
        start = Math.min(start, Math.max(0, lines.length - MAX_INPUT_LINES));
    }
    const end = Math.min(lines.length, start + MAX_INPUT_LINES);
    const visible = lines.slice(start, end);
    return (_jsxs(Box, { flexDirection: "column", borderStyle: "round", borderColor: "gray", borderDimColor: !disabled, paddingX: 1, width: "100%", flexShrink: 0, children: [start > 0 ? (_jsxs(Text, { dimColor: true, children: ["  ", symbols.up, " ", start, " more line", start === 1 ? "" : "s"] })) : null, value.length === 0 ? (_jsxs(Text, { wrap: "wrap", children: [_jsxs(Text, { dimColor: true, children: [symbols.pointer, " "] }), _jsx(Text, { inverse: true, children: " " }), _jsxs(Text, { dimColor: true, children: [" ", placeholder] })] })) : (visible.map((line, index) => {
                const absolute = start + index;
                const prefix = absolute === 0 ? `${symbols.pointer} ` : "  ";
                const prefixNode = (_jsx(Text, { dimColor: absolute === 0 ? false : true, children: prefix }));
                if (absolute !== cursorLine) {
                    return (_jsxs(Text, { wrap: "wrap", children: [prefixNode, line || " "] }, absolute));
                }
                const atCursor = line[cursorColumn] ?? " ";
                const before = line.slice(0, cursorColumn);
                const after = line.slice(cursorColumn + 1);
                return (_jsxs(Text, { wrap: "wrap", children: [prefixNode, before, _jsx(Text, { inverse: true, children: atCursor }), after] }, absolute));
            }))] }));
}
