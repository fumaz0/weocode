import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Box, Text } from "ink";
import { sanitizeTerminalText } from "../util.js";
function renderInline(text) {
    const parts = text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\n]+\))/g);
    const nodes = [];
    for (const [index, part] of parts.entries()) {
        if (!part)
            continue;
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
            nodes.push(_jsx(Text, { inverse: true, children: part.slice(1, -1) }, index));
        }
        else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
            nodes.push(_jsx(Text, { bold: true, children: part.slice(2, -2) }, index));
        }
        else if (part.startsWith("*") &&
            part.endsWith("*") &&
            part.length > 2 &&
            !part.startsWith("**")) {
            nodes.push(_jsx(Text, { italic: true, children: part.slice(1, -1) }, index));
        }
        else if (part.startsWith("[")) {
            const match = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
            if (match) {
                nodes.push(_jsx(Text, { underline: true, children: match[1] }, `${index}-label`));
                if (match[1] !== match[2]) {
                    nodes.push(_jsxs(Text, { dimColor: true, children: [" ", "(", match[2], ")"] }, `${index}-url`));
                }
            }
            else {
                nodes.push(_jsx(Text, { children: part }, index));
            }
        }
        else {
            nodes.push(_jsx(Text, { children: part }, index));
        }
    }
    return nodes;
}
function CodeBlock({ language, lines }) {
    const max = 60;
    const visible = lines.slice(0, max);
    return (_jsxs(Box, { flexDirection: "column", marginY: 0, children: [_jsx(Text, { dimColor: true, children: `  ╭─${language ? ` ${language}` : ""}` }), visible.map((line, index) => (_jsx(Text, { dimColor: true, wrap: "wrap", children: `  │ ${line}` }, index))), lines.length > max && _jsx(Text, { dimColor: true, children: `  │ … ${lines.length - max} more lines` }), _jsx(Text, { dimColor: true, children: "  \u2570\u2500" })] }));
}
function proseLine(line, index) {
    if (line.trim() === "") {
        return _jsx(Text, { children: " " }, index);
    }
    if (/^(\s*)([-*_])(\s*\2){2,}\s*$/.test(line)) {
        return (_jsx(Text, { dimColor: true, children: "─".repeat(44) }, index));
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
        return (_jsx(Text, { bold: true, children: renderInline(heading[2]) }, index));
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
        return (_jsxs(Text, { dimColor: true, children: ["│ ", renderInline(quote[1])] }, index));
    }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
        return (_jsxs(Text, { wrap: "wrap", children: [`${bullet[1]}• `, renderInline(bullet[2])] }, index));
    }
    const numbered = /^(\s*)(\d+[.)])\s+(.*)$/.exec(line);
    if (numbered) {
        return (_jsxs(Text, { wrap: "wrap", children: [`${numbered[1]}${numbered[2]} `, renderInline(numbered[3])] }, index));
    }
    return (_jsx(Text, { wrap: "wrap", children: renderInline(line) }, index));
}
export function Markdown({ text }) {
    const lines = sanitizeTerminalText(text).split("\n");
    const blocks = [];
    let code = null;
    for (const [index, line] of lines.entries()) {
        const fence = /^```(.*)$/.exec(line);
        if (fence) {
            if (code) {
                blocks.push(_jsx(CodeBlock, { language: code.language, lines: code.lines }, `code-${index}`));
                code = null;
            }
            else {
                code = { language: fence[1].trim(), lines: [] };
            }
            continue;
        }
        if (code) {
            code.lines.push(line);
        }
        else {
            blocks.push(proseLine(line, index));
        }
    }
    if (code) {
        blocks.push(_jsx(CodeBlock, { language: code.language, lines: code.lines }, "code-end"));
    }
    return _jsx(Box, { flexDirection: "column", children: blocks });
}
