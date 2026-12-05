import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, Text } from "ink";
import { Markdown } from "./Markdown.js";
import { Logo } from "./Logo.js";
import { formatDuration, sanitizeTerminalText, singleLine } from "../util.js";
import { symbols } from "./theme.js";
function ToolOutput({ text, isError, isDiff, }) {
    const lines = sanitizeTerminalText(text).split("\n");
    const max = 24;
    const visible = lines.slice(0, max);
    return (_jsxs(Box, { flexDirection: "column", marginLeft: 2, marginTop: 0, children: [visible.map((line, index) => {
                const added = isDiff && line.startsWith("+ ");
                const removed = isDiff && line.startsWith("- ");
                return (_jsx(Text, { wrap: "wrap", dimColor: !isError && !added, bold: added, strikethrough: removed, children: line || " " }, index));
            }), lines.length > max && (_jsxs(Text, { dimColor: true, children: [symbols.ellipsis, " ", lines.length - max, " more lines"] }))] }));
}
export function HomeView({ item }) {
    return (_jsxs(Box, { flexDirection: "column", marginBottom: 1, children: [_jsx(Logo, { width: item.width }), _jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: ["terminal coding agent \u00B7 v", item.version] }) }), _jsxs(Box, { marginTop: 1, flexDirection: "column", children: [_jsxs(Text, { children: [_jsx(Text, { dimColor: true, children: "model  " }), sanitizeTerminalText(item.provider), " \u00B7 ", sanitizeTerminalText(item.model)] }), _jsxs(Text, { children: [_jsx(Text, { dimColor: true, children: "cwd    " }), sanitizeTerminalText(item.cwd)] })] }), _jsx(Box, { marginTop: 1, children: _jsx(Text, { dimColor: true, children: "Describe a task, or type /help for commands." }) })] }));
}
export function ItemView({ item }) {
    if (item.kind === "user") {
        return (_jsx(Box, { marginTop: 1, flexDirection: "column", children: _jsxs(Text, { bold: true, children: [_jsxs(Text, { dimColor: true, children: [symbols.pointer, " "] }), sanitizeTerminalText(item.text)] }) }));
    }
    if (item.kind === "assistant") {
        return (_jsxs(Box, { marginTop: 1, flexDirection: "column", children: [_jsx(Text, { bold: true, children: "weocode" }), _jsx(Markdown, { text: item.text })] }));
    }
    if (item.kind === "tool") {
        return (_jsxs(Box, { marginTop: 1, flexDirection: "column", children: [_jsxs(Text, { wrap: "wrap", children: [_jsxs(Text, { dimColor: true, children: [item.isError ? symbols.fail : symbols.ok, " "] }), _jsx(Text, { bold: true, children: item.name }), item.title ? (_jsxs(Text, { dimColor: true, children: [" ", sanitizeTerminalText(item.title)] })) : null, _jsxs(Text, { dimColor: true, children: [" ", symbols.dot, " ", formatDuration(item.durationMs)] })] }), item.output ? (_jsx(ToolOutput, { text: item.output, isError: item.isError, isDiff: item.name === "edit" })) : null] }));
    }
    if (item.kind === "error") {
        return (_jsxs(Box, { marginTop: 1, flexDirection: "column", children: [_jsxs(Text, { bold: true, children: [symbols.fail, " error: ", singleLine(sanitizeTerminalText(item.message), 400)] }), item.hint ? _jsx(Text, { dimColor: true, children: sanitizeTerminalText(item.hint) }) : null] }));
    }
    if (item.kind === "info") {
        return (_jsx(Box, { marginTop: 1, children: _jsx(Markdown, { text: item.text }) }));
    }
    return (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: [symbols.dot, " ", sanitizeTerminalText(item.text)] }) }));
}
export function StaticItem({ item }) {
    if (item.kind === "home")
        return _jsx(HomeView, { item: item });
    return _jsx(ItemView, { item: item });
}
