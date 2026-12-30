// Shared by the two independent clients. Only the server supplies published history.
// Confirmed local tags are scoped to the current origin, client and community identity.
const keyOf = text => text.trim().toLowerCase();
const limit = 12;

export function relationTag(name) {
    const text = name.trim();
    return /^(?:bg|gb|bl|gl)$/i.test(text) ? text.toUpperCase() : name;
}

export function recentTags(...groups) {
    const seen = new Set();
    return groups.flat().filter(item => typeof item?.name === 'string' &&
        item.name.trim() && item.name.length <= 18 && Number.isFinite(item.at))
        .sort((a, b) => b.at - a.at)
        .filter(({ name }) => {
            const key = keyOf(name);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        }).slice(0, limit).map(item => ({ ...item, name: relationTag(item.name) }));
}

// A prefilled library template must obey the same rules as a typed chip.
// If a template contains conflicting choices, the last explicit dimension wins.
export function mergeCreatorTags(current, names, dimensions, canonical = name => name) {
    const groupOf = name => dimensions.findIndex(group => group.some(x => keyOf(x) === keyOf(name)));
    const choices = new Map();
    let next = [...current];
    for (const value of names) {
        const raw = value.trim();
        if (!raw) continue;
        const index = groupOf(raw);
        const name = dimensions[index]?.find(t => keyOf(t) === keyOf(raw)) || canonical(raw);
        if (index >= 0) {
            choices.set(index, name);
            next = next.filter(t => groupOf(t) !== index || t === name);
        }
        if (!next.some(t => keyOf(t) === keyOf(name))) next.push(name);
    }
    return { tags: next, choices };
}

export function tagField(inputId) {
    return '<div class="composer-tags"><div class="ct-line"><div class="ct-wrap">' +
        '<input type="text" id="' + inputId + '" autocomplete="off" aria-label="标签" placeholder="输入标签，按回车添加">' +
        '</div><button type="button" data-do="add:tags" class="ct-add" aria-label="添加标签">＋</button></div>' +
        '<div class="ct-history" hidden><div class="ct-heading">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2 8M3 5v5h5M12 7v5l3 2"/></svg>' +
        '最近用过</div><div class="ct-recent"></div></div><div class="ct-error" role="status"></div></div>';
}

export function attachTagField(input, { accountKey, initial = [], published, dimensions, setDimension,
    canonical = name => name, change = () => {} }) {
    const owner = input.closest('.composer-tags');
    const recent = owner.querySelector('.ct-recent');
    const note = owner.querySelector('.ct-error');
    const storageKey = 'qianye.composer-tags.v1:' + accountKey;
    const loadLocal = () => {
        try { return recentTags(JSON.parse(localStorage.getItem(storageKey) || '[]')); }
        catch { return []; }
    };
    const saveLocal = names => {
        if (!names.length) return;
        const at = Date.now();
        try {
            const rows = recentTags(names.map(name => ({ name, at })), loadLocal());
            localStorage.setItem(storageKey, JSON.stringify(rows));
        } catch { /* Storage is optional. The form must still work in private mode. */ }
    };
    const local = loadLocal();
    let previous = local;
    const preset = mergeCreatorTags([], initial, dimensions);
    let selected = preset.tags;
    for (const [index, name] of preset.choices) setDimension(index, name);
    const groupOf = name => dimensions.findIndex(group => group.some(x => keyOf(x) === keyOf(name)));
    const has = name => selected.some(x => keyOf(x) === keyOf(name));

    function button(name, action) {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = name;
        el.addEventListener('click', () => { action(); input.focus({ preventScroll: true }); });
        return el;
    }

    function drawRecent() {
        recent.replaceChildren(...previous.map(({ name }) => {
            const el = button(name, () => has(name) ? remove(name) : commit(name));
            el.setAttribute('aria-pressed', String(has(name)));
            return el;
        }));
        recent.parentElement.hidden = previous.length === 0;
    }

    function draw() {
        owner.querySelectorAll('.ct-token').forEach(el => el.remove());
        for (const name of selected) {
            const el = button(name, () => remove(name));
            el.className = 'ct-token';
            el.setAttribute('aria-label', '移除标签 ' + name);
            input.before(el);
        }
        drawRecent();
        change([...selected]);
    }

    function remove(name) {
        note.textContent = '';
        selected = selected.filter(tag => keyOf(tag) !== keyOf(name));
        draw();
    }

    function commit(choice, replaceQuery = false) {
        const names = choice === undefined
            ? input.value.split(/[,，、/／]+/).map(x => x.trim().replace(/^#/, '').trim()).filter(Boolean)
            : [choice];
        if (!names.length) return true;
        const { tags: next, choices } = mergeCreatorTags(selected, names, dimensions, canonical);
        if (names.some(name => name.length > 18)) {
            note.textContent = '每个标签最多 18 字';
            return false;
        }
        if (next.length > 30) {
            note.textContent = '最多 30 个标签';
            return false;
        }
        selected = next;
        for (const [index, name] of choices) setDimension(index, name);
        if (choice === undefined || replaceQuery || input.value.trim().toLowerCase() === keyOf(choice)) input.value = '';
        note.textContent = '';
        const requested = new Set(names.map(keyOf));
        saveLocal(selected.filter(t => requested.has(keyOf(t))));
        draw();
        return true;
    }

    input.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.stopPropagation();
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        commit();
    });
    input.addEventListener('input', () => { note.textContent = ''; });
    owner.querySelector('.ct-add').addEventListener('click', event => {
        event.stopPropagation();
        commit();
        input.focus({ preventScroll: true });
    });
    draw();
    if (published) published.then(items => {
        if (!owner.isConnected) return;
        previous = recentTags(local, items);
        drawRecent();
    }).catch(() => { /* Keep local suggestions when the server is unavailable. */ });
    return {
        commit,
        get tags() { return [...selected]; },
        selectDimension(index, name) {
            selected = selected.filter(tag => groupOf(tag) !== index || tag === name);
            draw();
        },
    };
}
