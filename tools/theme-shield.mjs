// 生成 css/14-theme-shield.css：让插件的输入框、下拉框、文本框不被酒馆主题的 !important 盖掉。
//
// 为什么要这个文件：
//   酒馆美化（主题 CSS）常给所有 input / textarea / select 写 !important，
//   插件原来的样式没有 !important，会整片输掉（变成主题的灰底、圆角、颜色）。
//
// 做法：
//   把 css/01～13 里「作用在输入控件、插件弹窗外框和底部按钮上」的那几类属性（颜色、背景、边框、圆角、阴影、描边、强调色）
//   原样抄一份，全部加 !important，放进一个 CSS 层 @layer st-theater-shield。
//   层里的 !important 比主题（不在层里）的 !important 优先，和选择器写得多具体无关；
//   层里的规则保持原来的选择器和先后顺序，所以插件自己各种状态之间谁盖谁，和原来一样。
//   原来的 01～13 一行都不改。
//
// 改了 01～13 里输入控件的样式以后，运行：node tools/theme-shield.mjs
// （tests/theme-shield.test.js 会检查这个文件是不是最新的。）

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const SHIELD_FILE = '14-theme-shield.css';
export const SHIELD_LAYER = 'st-theater-shield';

// 主题会改、插件要守住的属性。
export const SHIELD_PROPS = new Set([
    'color', 'caret-color',
    // background 简写会把下面这些一起重置；只抄简写不抄分项，会把插件写的 no-repeat 之类冲掉（5.0.1a 下拉箭头铺满一整框）
    'background', 'background-color', 'background-image', 'background-repeat', 'background-position',
    'background-position-x', 'background-position-y', 'background-size', 'background-clip', 'background-origin',
    'background-attachment', 'backdrop-filter', '-webkit-backdrop-filter',
    'border', 'border-color', 'border-width', 'border-style',
    'border-top', 'border-right', 'border-bottom', 'border-left',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
    'box-shadow', 'text-shadow',
    'outline', 'outline-color', 'outline-width', 'outline-style', 'outline-offset',
    'accent-color', 'filter',
]);

// 插件里放在 input / textarea / select 上的类名（选择器里只写了类名、没写元素名时，靠它认出是输入控件）。
export const CONTROL_CLASSES = new Set([
    'theater-input', 'theater-select', 'theater-textarea', 'theater-number-input',
    'theater-inst-search-input', 'theater-api-mode-select', 'theater-inst-group-select',
    'theater-config-compact-input', 'theater-context-number', 'theater-page-number',
    'theater-default-name', 'theater-css-editor', 'theater-manual-copy-text',
    'theater-wb-entry-filter', 'theater-bulk-tag-mode',
    'ui-input', 'ui-select', 'ui-textarea',
]);

// 插件 CSS 里直接用 id 写样式的输入控件
export const CONTROL_IDS = new Set([
    'theater-instruction', 'theater-dream-next-instruction', 'theater-exclusion-type', 'theater-exclusion-value',
    'theater-source-search', 'theater-source-sort', 'theater-stream-enabled',
]);

// 插件给酒馆弹窗外框和底部按钮（「关闭」「确定」「取消」）写的样式：选择器里带 theater- 时才算插件自己的
export const POPUP_CHROME_CLASSES = new Set([
    'popup', 'popup-body', 'popup-content', 'popup-controls', 'popup-buttons',
    'popup-button-ok', 'popup-button-cancel', 'popup-button-close',
]);

const CONTROL_ELEMENTS = /(^|[\s>+~(,])(input|textarea|select)(?=$|[\s.#\[:>+~),])/;

// ---------- 一个够用的小 CSS 解析器（处理注释、字符串、括号、嵌套 @ 规则） ----------
function stripComments(css) {
    let out = '';
    for (let i = 0; i < css.length; i += 1) {
        const ch = css[i];
        if (ch === '"' || ch === "'") {
            const start = i;
            i += 1;
            while (i < css.length && css[i] !== ch) { if (css[i] === '\\') i += 1; i += 1; }
            out += css.slice(start, i + 1);
        } else if (ch === '/' && css[i + 1] === '*') {
            const end = css.indexOf('*/', i + 2);
            i = end < 0 ? css.length : end + 1;
        } else out += ch;
    }
    return out;
}

function parseBlock(css, start = 0) {
    const nodes = [];
    let i = start;
    let buf = '';
    while (i < css.length) {
        const ch = css[i];
        if (ch === '"' || ch === "'") {
            const s = i;
            i += 1;
            while (i < css.length && css[i] !== ch) { if (css[i] === '\\') i += 1; i += 1; }
            buf += css.slice(s, i + 1);
            i += 1;
        } else if (ch === '{') {
            const prelude = buf.trim();
            buf = '';
            if (prelude.startsWith('@')) {
                const name = prelude.slice(1).split(/[\s(]/)[0].toLowerCase();
                if (['media', 'supports', 'container', 'layer', 'document'].includes(name)) {
                    const [children, next] = parseBlock(css, i + 1);
                    nodes.push({ type: 'at', prelude, children });
                    i = next;
                    continue;
                }
            }
            // 普通规则（或不展开的 @ 规则，如 @keyframes / @font-face）：读到配对的 }
            let depth = 1;
            const s = i + 1;
            i += 1;
            while (i < css.length && depth > 0) {
                const c = css[i];
                if (c === '"' || c === "'") {
                    i += 1;
                    while (i < css.length && css[i] !== c) { if (css[i] === '\\') i += 1; i += 1; }
                } else if (c === '{') depth += 1;
                else if (c === '}') depth -= 1;
                i += 1;
            }
            nodes.push({ type: prelude.startsWith('@') ? 'raw' : 'rule', prelude, body: css.slice(s, i - 1) });
        } else if (ch === '}') {
            return [nodes, i + 1];
        } else if (ch === ';' && buf.trim().startsWith('@')) {
            buf = '';
            i += 1;
        } else {
            buf += ch;
            i += 1;
        }
    }
    return [nodes, i];
}

function splitTopLevel(text, sep) {
    const parts = [];
    let depth = 0;
    let quote = '';
    let cur = '';
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (quote) {
            cur += ch;
            if (ch === '\\') { cur += text[i + 1] || ''; i += 1; } else if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(' || ch === '[') depth += 1;
        if (ch === ')' || ch === ']') depth -= 1;
        if (ch === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
        cur += ch;
    }
    if (cur.trim()) parts.push(cur);
    return parts.map(part => part.trim()).filter(Boolean);
}

// 选择器最后一段（真正被设置样式的那个元素）
function subjectCompound(selector) {
    const parts = splitTopLevel(selector.replace(/\s*([>+~])\s*/g, ' $1 '), ' ').filter(part => !/^[>+~]$/.test(part));
    return parts[parts.length - 1] || '';
}

function ownCompound(selector) {
    return subjectCompound(selector).replace(/::[\w-]+(\([^)]*\))?/g, '').replace(/:(not|has)\((?:[^()]|\([^()]*\))*\)/g, '');
}

// 插件自己的弹窗外框和底部按钮（只认插件选择器里写到的，酒馆其他弹窗不管）
export function isPluginPopupChromeSelector(selector) {
    if (!/\.theater-/.test(selector)) return false;
    const classes = ownCompound(selector).match(/\.[\w-]+/g) || [];
    return classes.some(cls => POPUP_CHROME_CLASSES.has(cls.slice(1)));
}

export function isShieldSelector(selector) {
    return isControlSelector(selector) || isPluginPopupChromeSelector(selector);
}

export function isControlSelector(selector) {
    const subject = subjectCompound(selector);
    // 去掉伪元素和 :not()/:has() 里的内容，只看这个元素自己是什么
    const own = subject.replace(/::[\w-]+(\([^)]*\))?/g, '').replace(/:(not|has)\((?:[^()]|\([^()]*\))*\)/g, '');
    if (CONTROL_ELEMENTS.test(own)) return true;
    if (/^[a-z]/i.test(own) && !/^(input|textarea|select)\b/i.test(own) && !/^:is|^:where/.test(own)) return false;
    const classes = own.match(/\.[\w-]+/g) || [];
    const ids = own.match(/#[\w-]+/g) || [];
    return classes.some(cls => CONTROL_CLASSES.has(cls.slice(1))) || ids.some(id => CONTROL_IDS.has(id.slice(1)));
}

function shieldDeclarations(body) {
    return splitTopLevel(body, ';')
        .map(decl => {
            const colon = decl.indexOf(':');
            if (colon < 0) return null;
            const prop = decl.slice(0, colon).trim().toLowerCase();
            if (!SHIELD_PROPS.has(prop)) return null;
            const value = decl.slice(colon + 1).replace(/!\s*important\s*$/i, '').trim();
            return value ? `${prop}: ${value} !important` : null;
        })
        .filter(Boolean);
}

function shieldNodes(nodes, indent) {
    const out = [];
    for (const node of nodes) {
        if (node.type === 'at') {
            if (/^@layer\b/i.test(node.prelude)) continue;
            const inner = shieldNodes(node.children, `${indent}    `);
            if (inner.length) out.push(`${indent}${node.prelude} {\n${inner.join('\n')}\n${indent}}`);
        } else if (node.type === 'rule') {
            const selectors = splitTopLevel(node.prelude, ',')
                .filter(isShieldSelector)
                // 酒馆给 textarea 的占位字写了 !important（跟着酒馆的强调色走），插件原来就没盖过它，这里也不去盖
                .filter(selector => !(/::placeholder/.test(selector) && /textarea/i.test(subjectCompound(selector))));
            if (!selectors.length) continue;
            const decls = shieldDeclarations(node.body);
            if (!decls.length) continue;
            out.push(`${indent}${selectors.join(`,\n${indent}`)} {\n${decls.map(d => `${indent}    ${d};`).join('\n')}\n${indent}}`);
        }
    }
    return out;
}

export function buildThemeShield(cssFiles) {
    const sections = [];
    for (const { name, css } of cssFiles) {
        const [nodes] = parseBlock(stripComments(css));
        const rules = shieldNodes(nodes, '    ');
        if (rules.length) sections.push(`    /* —— 来自 ${name} —— */\n${rules.join('\n')}`);
    }
    return `/* 千夜浮梦 · 主题隔离层（自动生成，不要手改；改完 01～13 后运行 node tools/theme-shield.mjs）
 *
 * 酒馆美化常给所有输入框、下拉框、文本框、弹窗按钮写 !important，插件的样式会整片输掉。
 * 这里把 01～13 里作用在输入控件、插件弹窗外框和底部按钮上的颜色、背景、边框、圆角、阴影、描边原样再写一遍，都加 !important，
 * 放进 @layer：层里的 !important 比美化里普通的 !important 优先，选择器顺序和原来一样。
 * 不认识 @layer 的老浏览器会整段跳过，和没有这个文件时一样。
 */
@layer ${SHIELD_LAYER} {
${sections.join('\n\n')}

    /* —— 插件弹窗底部按钮的滤镜：插件没写，原来用的是酒馆 .menu_button 的 grayscale(0.5)（css/popup.css 里键盘聚焦时提亮）；
     * 美化写了 filter: none !important，按钮颜色会变艳。这里按酒馆原来的值写回。 —— */
    body :is(.popup, dialog.popup):has(.theater-popup) :is(.popup-button-ok, .popup-button-cancel) {
        filter: grayscale(0.5) !important;
    }
    body :is(.popup, dialog.popup):has(.theater-popup) .popup-controls :is(.popup-button-ok, .popup-button-cancel):hover:focus-visible {
        filter: brightness(1.3) saturate(1.3) !important;
    }

    /* —— 图标：美化把一部分 Font Awesome 图标换成了线条遮罩，插件里写回原来的字形 —— */
${iconRules('    ')}
}
`;
}

// 主题常换的 Font Awesome 图标 → 原字形（Font Awesome 6 Free）
export const FA_GLYPHS = {
    'floppy-disk': 'f0c7', save: 'f0c7', 'file-import': 'f56f', 'file-export': 'f56e',
    'trash-can': 'f2ed', trash: 'f1f8', 'trash-alt': 'f2ed',
    pencil: 'f303', pen: 'f304', 'pencil-alt': 'f303', 'pen-to-square': 'f044', edit: 'f044',
    'file-circle-plus': 'e494', copy: 'f0c5', clone: 'f24d', globe: 'f0ac', star: 'f005',
    rotate: 'f2f1', 'arrows-rotate': 'f021', sync: 'f021', recycle: 'f1b8',
    'circle-info': 'f05a', 'info-circle': 'f05a', info: 'f129',
    'circle-question': 'f059', 'question-circle': 'f059', question: '3f',
    plus: '2b', 'square-plus': 'f0fe', 'magnifying-glass': 'f002', search: 'f002',
    lock: 'f023', unlock: 'f09c', 'lock-open': 'f3c1', link: 'f0c1', eye: 'f06e',
    tag: 'f02b', tags: 'f02c', expand: 'f065', maximize: 'f31e',
    'up-right-and-down-left-from-center': 'f424',
    'triangle-exclamation': 'f071', 'exclamation-triangle': 'f071',
};

function iconRules(indent) {
    const list = Object.keys(FA_GLYPHS).map(name => `.fa-${name}`).join(', ');
    const lines = [];
    // 主题把这些图标的 ::before 改成 inline-block + 固定宽高 + 遮罩；这里写回 Font Awesome 和酒馆原来的样子
    // （vertical-align: middle 是酒馆 style.css 给 .fa-solid::before 写的）
    lines.push(`${indent}.theater-popup :is(${list})::before {`);
    for (const decl of ['display: inline', 'width: auto', 'height: auto', 'vertical-align: middle', 'background: none', '-webkit-mask: none', 'mask: none']) {
        lines.push(`${indent}    ${decl} !important;`);
    }
    lines.push(`${indent}}`);
    for (const [name, code] of Object.entries(FA_GLYPHS)) {
        lines.push(`${indent}.theater-popup .fa-${name}::before { content: "\\${code}" !important; }`);
    }
    return lines.join('\n');
}

export function readPluginCss(root) {
    const dir = join(root, 'css');
    return readdirSync(dir)
        .filter(name => /^\d\d-.*\.css$/.test(name) && name !== SHIELD_FILE)
        .sort()
        .map(name => ({ name, css: readFileSync(join(dir, name), 'utf8') }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const out = buildThemeShield(readPluginCss(root));
    writeFileSync(join(root, 'css', SHIELD_FILE), out);
    console.log(`wrote css/${SHIELD_FILE} (${out.split('\n').length} lines)`);
}
