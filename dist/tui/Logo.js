import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, Text } from "ink";
// A small three-row "w" mark next to the wordmark. The old five-row block
// letters filled the whole launch screen; this keeps the landing compact.
const MARK = ["█     █", "█  █  █", " ██ ██ "];
export function Logo({ compact = false, width = 80 }) {
    if (compact || width < 44) {
        return (_jsxs(Box, { children: [_jsx(Text, { bold: true, children: "weocode" }), !compact && _jsx(Text, { dimColor: true, children: " \u2014 terminal coding agent" })] }));
    }
    return (_jsxs(Box, { flexDirection: "row", alignItems: "center", children: [_jsx(Box, { flexDirection: "column", marginRight: 2, children: MARK.map((line, index) => (_jsx(Text, { bold: true, children: line }, index))) }), _jsx(Text, { bold: true, children: "weocode" })] }));
}
