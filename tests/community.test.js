import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createCompleteBackup, parseCompleteBackup } from '../backup-data.js';
import { createInstructionBackup, parseInstructionBackup } from '../instruction-backup.js';
import { findWork, storeInstruction, workSource, savedInTavern } from '../community-library.js';
import { communityClient, visiblePosts } from '../community-client.js';
import { createContinuationSession, appendContinuationVersion, selectContinuationVersion } from '../continuation-session.js';
import { interests, rankFeed, recordSignal } from '../community-ranking.js';
import { recentTags, mergeCreatorTags } from '../community-tags.js';

test('按时间合并本机和已发布标签，大小写去重、同次录入顺序稳定、最多保留 12 个', () => {
    const local = [{ name: 'bg', at: 2 }, { name: '同人', at: 3 }];
    const published = [{ name: '纯爱', at: 4 }, { name: 'BG', at: 4 }];
    const tags = recentTags(local, published, [null, {}, { name: ' ', at: 5 }]);
    assert.deepEqual(tags.map(t => t.name), ['纯爱', 'BG', '同人']);
    const old = Array.from({ length: 20 }, (_, i) => ({ name: '旧标签' + i, at: 1 }));
    assert.equal(recentTags(old, ...tags).length, 12);
    assert.equal(recentTags(old, ...tags)[11].name, '旧标签8');
});

test('最近用过的四个关系向统一大写，旧记录去重且不改变其他标签', () => {
    const local = ['bg', 'Gb', 'bL', 'gl', 'bgm', 'GL向', 'mIx'].map(name => ({ name, at: 2 }));
    const history = recentTags(local, [{ name: 'GB', at: 1 }]);
    assert.deepEqual(history.map(t => t.name), ['BG', 'GB', 'BL', 'GL', 'bgm', 'GL向', 'mIx']);
    assert.equal(history[1].at, 2);
    assert.equal(local[1].name, 'Gb');
});

test('原创模板和键入的关系向统一拼写，同一组仅保留最后一次选择', () => {
    const dims = [['BG', 'BL', 'GL'], ['现代', '科幻']];
    const preset = mergeCreatorTags([], ['纯爱', 'bg', '同人', 'BG', '现代'], dims);
    assert.deepEqual(preset.tags, ['纯爱', 'BG', '同人', '现代']);
    const typed = mergeCreatorTags(preset.tags, ['bg', 'BL', '科幻', '同人'], dims);
    assert.deepEqual(typed.tags, ['纯爱', '同人', 'BL', '科幻']);
    assert.deepEqual([...typed.choices], [[0, 'BL'], [1, '科幻']]);
});

test('主站不可达才检查备用站，配对只发一次，连接和投稿固定在选定站点', async t => {
    const client = communityClient();
    const main = 'https://qianye.lumeng.xyz';
    const backup = 'https://qianye-dream.pages.dev';
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const body = JSON.parse(options.body);
        const site = new URL(url).origin;
        calls.push([site, body.action]);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.referrerPolicy, 'no-referrer');
        assert.equal(options.redirect, 'error');
        if (body.action === 'snapshot' && !options.headers['X-Session']) {
            assert.deepEqual(body, { action: 'snapshot' });
            if (site === main) throw new TypeError('offline');
            return Response.json({ error: true }, { status: 401 });
        }
        assert.equal(site, backup);
        if (body.action === 'pair') return Response.json({ticket: 'fixture'});
        assert.equal(options.headers['X-Session'], 'fixture');
        if (body.action === 'publish') throw new TypeError('offline');
        return Response.json({});
    });
    await client.call('pair', {code:'fixture'});
    assert.equal(client.site, backup);
    await client.call('snapshot');
    await assert.rejects(client.call('publish'), /发送结果未知/);
    assert.deepEqual(calls, [[main,'snapshot'], [backup,'snapshot'], [backup,'pair'], [backup,'snapshot'], [backup,'publish']]);
});

test('配对已经发出后即使断网也不重试，两个站均不可用或取消时不发码', async t => {
    const cancel = new AbortController();
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const {action} = JSON.parse(options.body);
        calls.push(action);
        if (calls.length === 1) return Response.json({ error: true }, {status:401});
        if (calls.length === 5) cancel.abort();
        throw new TypeError('offline');
    });
    await assert.rejects(communityClient().call('pair'), /配对结果未知/);
    await assert.rejects(communityClient().call('pair'), /连不上/);
    await assert.rejects(communityClient().call('pair', {}, cancel.signal), /连接已改变/);
    assert.deepEqual(calls, ['snapshot','pair','snapshot','snapshot','snapshot']);
});

test('Discord 限流时显示等待秒数，保留插件配对，恢复后不重发配对码', async t => {
    const client = communityClient();
    let pairs = 0, reads = 0;
    t.mock.method(globalThis, 'fetch', async (_, options) => {
        if (JSON.parse(options.body).action === 'pair') {
            pairs++;
            return Response.json({ ticket: 'fixture' });
        }
        if (!options.headers['X-Session']) return Response.json({error:true}, {status:401});
        if (++reads === 1) return Response.json({error:true, retryAfter:12}, {status:503});
        if (reads === 2) return Response.json({error:true}, {status:503});
        return Response.json({ok:true});
    });
    await client.call('pair');
    await assert.rejects(client.call('snapshot'), e => e.retryAfter === 12 && /Discord.*12 秒.*重新加载/.test(e.message));
    assert.ok(client.connected);
    await assert.rejects(client.call('snapshot'), /Discord.*稍后/);
    assert.ok((await client.call('snapshot')).ok);
    assert.equal(pairs, 1);
});

test('上一账号的最近标签请求迟到，不能断开新配对', async t => {
    const client = communityClient();
    let finish;
    let n = 0;
    t.mock.method(globalThis, 'fetch', async (_, options) => {
        const { action } = JSON.parse(options.body);
        if (action === 'snapshot' && !options.headers['X-Session']) return Response.json({error:true}, {status:401});
        if (action === 'pair') return Response.json({ ticket: 'test-' + ++n });
        if (action === 'creatorTags') return new Promise(resolve => { finish = resolve; });
        return Response.json({});
    });
    await client.call('pair');
    for (const status of [401, 423]) {
        const slow = client.call('creatorTags');
        await client.call('disconnect');
        await client.call('pair');
        finish(Response.json({}, { status }));
        await assert.rejects(slow, /连接已改变/);
        assert.equal(client.connected, true);
        await client.call('snapshot');
    }
});

const post = {
    id: 0, a: 4, version: 1, created: 10, title: '海边', raw: '写一段海边的对话。',
    likes: 2, tags: ['现代', '治愈'], roles: [], comments: [], zone: '女性向',
};
const received = { raw: post.raw, version: 1, authorName: '原作者', rights: { personalEdit: true } };
function fixture() {
    const settings = { instructionTemplates: [], instructionTags: ['旧标签'] };
    return { settings, knownInstructionTags: () => settings.instructionTags, save() {}, refreshInstUI() {} };
}

test('社区入库只加入自选标签，空选为未分类，编辑过的本地稿不能替代待收原文', () => {
    const runtime = fixture();
    const library = runtime.settings.instructionTemplates;
    const add = tags => storeInstruction(runtime, post, received, post.title, tags);
    const item = add([]);
    assert.deepEqual(item.tags, []);
    assert.deepEqual(runtime.settings.instructionTags, ['旧标签']);
    assert.equal(add(['其他']), item);
    assert.equal(library.length, 1);
    assert.equal(item.content, post.raw);
    assert.equal(item.source.workId, 'local_0');
    item.content = '我调整过的文字';
    item.source.localEdited = true;
    assert.equal(findWork(library, post), undefined);
    const original = add(['旧标签', '治愈', '治愈', '周末']);
    assert.equal(library.length, 2);
    assert.equal(library[0].content, '我调整过的文字');
    assert.deepEqual(original.tags, ['旧标签', '治愈', '周末']);
    assert.deepEqual(runtime.settings.instructionTags, original.tags);
    assert.equal(findWork(library, post), original);
    assert.equal(findWork(library, { ...post, a: 3 }), undefined);
    assert.equal(findWork(library, { ...post, version: 2 }), undefined);
});

test('酒馆回读之前原地改写正文，不能把修改稿确认为已收原文', async t => {
    const runtime = fixture();
    const item = storeInstruction(runtime, post, received, post.title, []);
    const prior = globalThis.SillyTavern;
    globalThis.SillyTavern = { getContext: () => ({ getRequestHeaders: () => ({}) }) };
    t.after(() => {
        if (prior === undefined) delete globalThis.SillyTavern;
        else globalThis.SillyTavern = prior;
    });
    let reads = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        reads++;
        assert.equal(url, '/api/settings/get');
        assert.equal(options.body, '{}');
        const settings = JSON.stringify({ extension_settings: { theater_generator: runtime.settings } });
        return Response.json({ settings });
    });
    const pending = savedInTavern(item, new AbortController().signal);
    item.content = '已经改写';
    item.source.localEdited = true;
    assert.equal(await pending, false);
    assert.equal(reads, 1);
    assert.equal(findWork(runtime.settings.instructionTemplates, post), undefined);
});

test('版本冲突和本地写入失败时保留原库、原标签', () => {
    const runtime = fixture();
    assert.throws(() => workSource(post, { ...received, version: 2 }), /刷新/);
    runtime.save = () => { throw Error('写入失败'); };
    assert.throws(() => storeInstruction(runtime, post, received, '作品', ['新标签']), /尚未保存/);
    assert.deepEqual(runtime.settings, fixture().settings);
});

test('指令备份与完整备份均保留必要来源及许可，丢弃额外属性，不改变正文和旧模板', async () => {
    const source = { ...workSource(post, received), localEdited: true };
    const old = { name: '旧模板', content: '旧内容', tags: [] };
    const work = { name: '自用', content: post.raw, tags: ['治愈'] };
    const templates = [old, { ...work, source: { ...source, unexpected: '不要备份' } }];
    const expected = [old, { ...work, source }];
    const simple = parseInstructionBackup(createInstructionBackup([], templates));
    assert.deepEqual(simple.templates, expected);
    const full = await createCompleteBackup({ instructions: templates }, { sourceId: '0123456789abcdef' });
    const restored = await parseCompleteBackup(JSON.parse(JSON.stringify(full)));
    assert.deepEqual(restored.data.instructions, expected);
    assert.throws(() => createInstructionBackup([], [{ ...work, source: { provider: 'community' } }]), /来源/);
});

test('社区推荐先执行屏蔽规则，不记录用户输入和正文', () => {
    const snapshot = {
        profiles: [{ id: 4, name: received.authorName }],
        posts: [post, { ...post, id: 1, a: 3 }, { ...post, id: 2, tags: ['屏蔽'] },
            { ...post, id: 3, raw: '包含屏蔽词' }, { ...post, id: 4, a: 7 }],
        prefs: { blocked: ['屏蔽'], words: ['屏蔽词'], hidden: [3] },
    };
    const visible = visiblePosts(snapshot, new Set([7]));
    const rows = recordSignal([], post, 'like');
    assert.ok(!JSON.stringify(rows).includes(post.raw));
    assert.deepEqual(rankFeed(visible, interests(visible, rows)).map(p => p.id), [0]);
});

test('插件不带网页凭据，配对失效后停止使用旧连接', async t => {
    const client = communityClient();
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.ok(url.endsWith('/plugin'));
        assert.equal(options.credentials, 'omit');
        assert.equal(options.referrerPolicy, 'no-referrer');
        assert.equal(options.redirect, 'error');
        requests++;
        assert.equal(new URL(url).origin, 'https://qianye.lumeng.xyz');
        if (requests === 2) return Response.json({ ticket: 'fixture' });
        return Response.json({error:true}, { status: 401 });
    });
    await client.call('pair', {});
    assert.ok(client.connected);
    await assert.rejects(client.call('snapshot'), /过期/);
    assert.equal(client.connected, false);
    await assert.rejects(client.call('snapshot'), /先连接/);
    assert.equal(requests, 3);
});

test('切换社区与原创续写版本再重写，最后指令与来源同步，写入前停止测试，不请求模型', async () => {
    const session = createContinuationSession({ sourceText: '前文' });
    const source = workSource(post, received);
    appendContinuationVersion(session, { html: '第一版', direction: post.raw, directionSource: source });
    appendContinuationVersion(session, { html: '第二版', direction: '自己写的' });
    const code = readFileSync(new URL('../theater-generation.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    const extract = name => code.split('// @theater-source-begin ' + name + '\n')[1].split('// @theater-source-end')[0];
    let input = '';
    const stop = Error('保存后终止');
    const runtime = {
        continuationSession: session, longDreamCanonSuggestionState: {}, settings: {},
        setActiveInstructionTags() {}, showInIframe() {}, updateRecentNav() {}, scheduleTokenEstimate() {},
        save() { throw stop; },
    };
    const scope = {
        runtime, selectContinuationVersion, updateContinueHint() {},
        $: () => ({ length: 0, show() {}, val(v) { if (v !== undefined) input = v; return input; } }),
    };
    runInNewContext(extract('showContinuationVersion') + '\n' + extract('generateTheater'), scope);
    for (const i of [0, 1, 0]) {
        assert.equal(scope.showContinuationVersion(i), true);
        await assert.rejects(scope.generateTheater(), e => e === stop);
        assert.equal(runtime.settings.lastInstruction, session.versions[i].direction);
        assert.equal(runtime.settings.lastInstructionSource, i === 0 ? source : undefined);
    }
});

test('刷新自动恢复同站设备，退出清除，临时模式和不可信地址不恢复', async t => {
    let row;
    const store = {
        read: () => row, save: value => { row = value; },
        remove: ticket => { if (row?.ticket === ticket) row = undefined; },
    };
    const fresh = async () => {
        const client = communityClient(() => store);
        await client.restore();
        return client;
    };
    let status = 200;
    t.mock.method(globalThis, 'fetch', async (_, options) => {
        const { action, remember } = JSON.parse(options.body);
        if (action === 'pair') return Response.json({ ticket: 'test-only', remembered: remember });
        if (!options.headers['X-Session']) return Response.json({ error: true }, { status: 401 });
        return Response.json({}, { status });
    });
    const a = await fresh();
    await a.call('pair', { remember: true });
    assert.deepEqual(Object.keys(row).sort(), ['site', 'ticket']);
    const b = await fresh();
    assert.ok(b.connected);
    await b.call('disconnect');
    assert.equal((await fresh()).connected, false);
    await b.call('pair', { remember: false });
    assert.equal((await fresh()).connected, false);
    await a.call('pair', { remember: true });
    status = 401;
    await assert.rejects(a.call('snapshot'), /重新配对/);
    assert.equal(row, undefined);
    row = { site: 'https://example.invalid', ticket: 'fixture' };
    assert.equal((await fresh()).connected, false);
});
