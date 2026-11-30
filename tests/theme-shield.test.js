import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildThemeShield, readPluginCss, isControlSelector, isShieldSelector, SHIELD_FILE, SHIELD_LAYER } from '../tools/theme-shield.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shield = readFileSync(join(root, 'css', SHIELD_FILE), 'utf8');

test('主题隔离层是最新的（改了 01～13 的输入控件样式后要运行 node tools/theme-shield.mjs）', () => {
    assert.equal(shield, buildThemeShield(readPluginCss(root)));
});

test('主题隔离层最后加载，整段放在 @layer 里', () => {
    const imports = [...readFileSync(join(root, 'style.css'), 'utf8').matchAll(/^@import url\('([^']+)'\);$/gm)].map(m => m[1]);
    assert.equal(imports.at(-1), `css/${SHIELD_FILE}`);
    assert.match(shield, new RegExp(`^@layer ${SHIELD_LAYER} \\{`, 'm'));
});

test('隔离层里每一条声明都带 !important', () => {
    const body = shield.replace(/\/\*[\s\S]*?\*\//g, '');
    const decls = [...body.matchAll(/\{([^{}]*)\}/g)].flatMap(m => m[1].split(';')).map(s => s.trim()).filter(s => s.includes(':'));
    assert.ok(decls.length > 50);
    for (const decl of decls) assert.match(decl, /!important$/, decl);
});

test('输入框、下拉框、文本框的基础样子在隔离层里', () => {
    assert.match(shield, /\.theater-textarea,\s*\.theater-input,\s*\.theater-select \{\s*border: 1px solid var\(--t-border\) !important;/);
    assert.match(shield, /\.theater-popup \.fa-floppy-disk::before \{ content: "\\f0c7" !important; \}/);
    // 酒馆给 textarea 占位字写了 !important，插件原来就没盖过，隔离层也不去盖
    assert.doesNotMatch(shield, /\.theater-textarea::placeholder/);
});

test('认得出哪些选择器是在给输入控件写样式', () => {
    for (const sel of [
        '.theater-select',
        '.theater-popup:not([data-skin="theater"]) .theater-input:focus',
        '.theater-dream-memory-flow-entry :is(input,textarea,select)',
        '.theater-config-switch input:checked',
        '.theater-input::placeholder',
        '.theater-popup #theater-source-search::placeholder',
    ]) assert.equal(isControlSelector(sel), true, sel);
    for (const sel of [
        '.theater-tag-choice:has(input:checked)',
        '.theater-config-switch input:checked + span',
        '.theater-btn',
        'label.theater-input-row',
        '.theater-target-input-wrap',
    ]) assert.equal(isControlSelector(sel), false, sel);
});

test('background 简写和分项一起抄：下拉框箭头不会铺满整框（5.0.1a 复现过）', () => {
    const rule = shield.match(/\.theater-popup #theater-source-sort \{[^}]*\}/)[0];
    assert.match(rule, /background-image: url\(/);
    assert.match(rule, /background-repeat: no-repeat !important/);
    assert.match(rule, /background-position: right 10px center !important/);
});

test('插件弹窗的底部按钮也守住（「关闭」不再变成美化的样子）', () => {
    assert.equal(isShieldSelector('body .popup:has(.theater-popup:not([data-skin="theater"])) .popup-button-ok'), true);
    assert.equal(isShieldSelector('body dialog.popup:has(.theater-popup) :is(.popup-controls, .popup-buttons)'), true);
    // 酒馆自己的弹窗（选择器里没有插件的类名）不管
    assert.equal(isShieldSelector('.popup .popup-button-ok'), false);
    assert.match(shield, /\.popup-button-cancel \{\s*background: linear-gradient\(135deg, #B07A4A 0%, #6B4423 100%\) !important;/);
    assert.match(shield, /:is\(\.popup-button-ok, \.popup-button-cancel\) \{\s*filter: grayscale\(0\.5\) !important;/);
});
