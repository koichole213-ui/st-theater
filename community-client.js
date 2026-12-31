// Only the scoped community endpoint accepts SillyTavern origins.
export const COMMUNITY_SITE = 'https://qianye.lumeng.xyz';
const backupSite = 'https://qianye-dream.pages.dev';
const transport = { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' };

// An anonymous snapshot must be rejected by this endpoint. No code, device or user data
// is sent until the browser can reach the selected site and read its CORS response.
async function chooseSite(signal) {
    // The isolated local demonstration must never fall through to production.
    if (COMMUNITY_SITE.startsWith('http://127.0.0.1:')) return COMMUNITY_SITE;
    for (const site of [COMMUNITY_SITE, backupSite]) {
        if (signal?.aborted) throw Error('连接已改变');
        const timer = new AbortController();
        const cancel = () => timer.abort();
        signal?.addEventListener('abort', cancel);
        const timeout = setTimeout(cancel, site === COMMUNITY_SITE ? 4500 : 9000);
        try {
            const res = await fetch(site + '/plugin', {
                ...transport, method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'snapshot' }), signal: timer.signal,
            });
            if (res.status === 401 && (await res.json())?.error === true && !timer.signal.aborted) return site;
        } catch { /* Only this anonymous check may try the next site. */ }
        finally {
            clearTimeout(timeout);
            signal?.removeEventListener('abort', cancel);
        }
    }
    throw Error(signal?.aborted ? '连接已改变' : '社区暂时连不上，未发送配对码，请稍后重试');
}

// Keep the restricted device connection out of Tavern settings, exports and sync.
// IndexedDB belongs to this Tavern origin. Each signed-in Tavern account has its own entry.
export async function deviceStore(loadUser = () => import('/scripts/user.js')) {
    const user = await loadUser();
    const handle = user.getCurrentUserHandle?.();
    const key = user.accountsEnabled === false ? 'single'
        : typeof handle === 'string' && handle ? 'account:' + handle : null;
    if (!key) throw Error('无法识别酒馆账号');
    const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('qianye.community.devices', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('connections');
        request.onerror = request.onblocked = () => reject(Error('无法打开本机存储'));
        request.onsuccess = () => resolve(request.result);
    });
    db.onversionchange = () => db.close();
    function access(change) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction('connections', change ? 'readwrite' : 'readonly');
            const store = tx.objectStore('connections');
            const read = store.get(key);
            if (change) read.onsuccess = () => change(store, read.result);
            tx.oncomplete = () => resolve(read.result);
            tx.onabort = () => reject(Error('本机存储不可用'));
        });
    }
    return {
        read: () => access(),
        save: row => access(store => store.put(row, key)),
        remove: ticket => access((store, row) => {
            if (row?.ticket === ticket) store.delete(key);
        }),
    };
}

export function communityClient(openStore = deviceStore) {
    let storage, restoring;
    function restore() {
        return restoring ??= (async () => {
            try {
                const store = await openStore();
                const row = await store.read();
                storage = store;
                if (!device && row && [COMMUNITY_SITE, backupSite].includes(row.site)
                    && typeof row.ticket === 'string' && row.ticket) {
                    device = row.ticket;
                    site = row.site;
                }
            } catch { /* Restricted storage must not prevent temporary pairing. */ }
        })();
    }
    async function forget(ticket) {
        device = '';
        try { await storage?.remove(ticket); } catch { /* Server-side revocation is authoritative. */ }
    }
    let device = '';
    let site = COMMUNITY_SITE;
    let pending;
    function checkSite(signal) {
        if (device) return Promise.resolve(site);
        if (pending && pending.signal === signal) return pending.promise;
        const promise = chooseSite(signal).finally(() => {
            if (pending?.promise === promise) pending = undefined;
        });
        pending = { signal, promise };
        return promise;
    }
    async function call(action, body = {}, signal) {
        const pairing = action === 'pair';
        const current = device;
        if (!pairing && !current) throw Error('请先连接社区');
        const target = pairing ? await checkSite(signal) : site;
        if (signal?.aborted || current !== device) throw Error('连接已改变');
        const headers = { 'Content-Type': 'application/json' };
        if (!pairing) headers['X-Session'] = current;
        const timer = new AbortController();
        const cancel = () => timer.abort();
        if (signal?.aborted) cancel();
        signal?.addEventListener('abort', cancel);
        const timeout = setTimeout(cancel, 18000);
        try {
            const res = await fetch(target + '/plugin', {
                ...transport, method: 'POST', headers,
                body: JSON.stringify({ ...body, action }), signal: timer.signal,
            });
            // A delayed response from a previous account must not disconnect a new pairing.
            if (signal?.aborted || current !== device) throw Error('连接已改变');
            if (res.status === 401 || res.status === 423) await forget(current);
            if (res.status === 503 && !pairing) {
                const wait = (await res.json().catch(() => null))?.retryAfter;
                if (signal?.aborted || current !== device) throw Error('连接已改变');
                const reason = Number.isSafeInteger(wait) && wait > 0
                    ? 'Discord 身份验证请求过于频繁，请在 ' + wait + ' 秒后'
                    : '暂时无法验证 Discord 身份，请稍后';
                const error = Error(action === 'snapshot' ? '已配对，无需重新取码。' + reason + '重新加载社区' : reason + '重试');
                if (Number.isSafeInteger(wait) && wait > 0) error.retryAfter = wait;
                throw error;
            }
            if (!res.ok) throw Error(({
                401: '连接已过期，请重新配对',
                403: pairing ? '请使用两分钟内获取的小剧场社区配对码' : '当前账号无权执行此操作',
                404: '作品已不可用，请刷新社区',
                409: '作品有变化，请刷新后重试',
                423: '此账号当前不可用',
                429: '操作过于频繁，请稍后再试',
                428: '请在网页版账号与安全中用 Discord 刷新身份',
                504: 'Discord 身份验证超时，请稍后重试',
            })[res.status] || '操作未完成，请核对内容后重试');
            const data = await res.json();
            if (signal?.aborted || current !== device) throw Error('连接已改变');
            if (pairing && data.ticket) {
                device = data.ticket;
                site = target;
                if (body.remember && data.remembered && storage) {
                    try { await storage.save({ ticket: device, site }); }
                    catch { data.remembered = false; }
                } else data.remembered = false;
            }
            if (action === 'disconnect') await forget(current);
            return data;
        } catch (e) {
            if (e instanceof TypeError || e instanceof SyntaxError || timer.signal.aborted) {
                if (pairing) throw Error('配对结果未知，请重新获取配对码后再试');
                throw Error(action === 'publish' || action === 'reply' ? '发送结果未知，请刷新核对后再操作' : '社区暂时连不上，请稍后重试');
            }
            throw e;
        } finally {
            clearTimeout(timeout);
            signal?.removeEventListener('abort', cancel);
        }
    }
    async function forgetDevice() {
        const current = device;
        try { await storage?.remove(current); }
        catch { throw Error('本机存储不可用，请在网页中断开设备'); }
        if (device === current) device = '';
    }
    return { call, checkSite, restore, forgetDevice, get canRemember() { return !!storage; }, get site() { return site; }, get connected() { return !!device; } };
}

export function visiblePosts({ posts, profiles, prefs }, muted) {
    const people = new Map(profiles.map(p => [p.id, p]));
    const hidden = new Set([...(prefs.hidden || []), ...muted]);
    return posts.filter(p => {
        const person = people.get(p.a);
        const fields = [p.title, p.raw, p.extra, ...p.tags, ...p.roles, person?.name, person?.handle, p.theme, p.format, p.age];
        return !hidden.has(p.a) &&
            ![...p.tags, p.theme, p.format, p.age].some(t => prefs.blocked?.includes(t)) &&
            !p.roles.some(t => prefs.roles?.includes(t)) &&
            !prefs.words?.some(w => fields.some(t => String(t || '').toLowerCase().includes(w.toLowerCase())));
    }).map(p => ({
        ...p, body: p.raw, lead: String(p.raw || '').slice(0, 160),
        scope: p.group || p.zone + '专区', time: new Date(p.created).toLocaleDateString('zh-CN'),
        comments: p.comments.filter(([id]) => !hidden.has(id)),
    }));
}
