import { normalizeTagList } from './tag-system.js';

const validId = s => typeof s==='string' && /^[\w-]{1,80}$/.test(s);
export function cleanSource(s){
    if(s?.provider!=='community'||!validId(s.workId)||!validId(s.authorId)||
       typeof s.authorName!=='string'||!s.authorName.trim()||s.authorName.length>80||
       !Number.isSafeInteger(s.version)||s.version<1)return;
    const rights={};
    for(const k of ['personalEdit','repost','shareExcerpt'])rights[k]=typeof s.rights?.[k]==='boolean'?s.rights[k]:null;
    return {provider:'community',workId:s.workId,authorId:s.authorId,authorName:s.authorName,
        version:s.version,rights,localEdited:s.localEdited===true};
}

export function findWork(templates, post) {
    return templates.find(t => t.source?.provider === 'community' &&
        t.source.workId === 'local_' + post.id && t.source.version === post.version &&
        t.source.authorId === String(post.a) && t.content === plainText(post.raw));
}

export function workSource(post, received) {
    const source = cleanSource({ provider: 'community', workId: 'local_' + post.id,
        authorId: String(post.a), authorName: received.authorName, version: received.version, rights: received.rights });
    if (!source || source.version !== post.version || !received.raw?.trim()) throw Error('作品有变化，请刷新后重试');
    return source;
}

export function storeInstruction(runtime, post, received, title, tags) {
    const settings = runtime.settings;
    const found = findWork(settings.instructionTemplates, post);
    if (found) return found;
    if (!title.trim()) throw Error('请填写指令名称');
    const item = { name: title.trim(), content: received.raw, tags: normalizeTagList(tags), source: workSource(post, received) };
    const oldTags = settings.instructionTags;
    settings.instructionTags = normalizeTagList([...runtime.knownInstructionTags(), ...item.tags]);
    settings.instructionTemplates.push(item);
    try { runtime.save(); }
    catch {
        settings.instructionTemplates.pop();
        settings.instructionTags = oldTags;
        throw Error('尚未保存，请重试');
    }
    runtime.refreshInstUI();
    return item;
}

// saveSettingsDebounced only schedules a write. Confirm the actual stored template on
// this Tavern before acknowledging a web delivery. No settings leave this origin.
export async function savedInTavern(template, signal) {
    // The library editor mutates templates in place while Tavern is saving.
    const item = { name: template.name, content: template.content,
        tags: [...template.tags], source: cleanSource(template.source) };
    if (!item.source) return false;
    const context = globalThis.SillyTavern?.getContext();
    if (!context?.getRequestHeaders) return false;
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timer = setTimeout(stop, 8500);
    signal?.addEventListener('abort', stop);
    try {
        await new Promise(resolve => setTimeout(resolve, 1600));
        if (signal?.aborted) return false;
        const response = await fetch('/api/settings/get', {
            method: 'POST', headers: context.getRequestHeaders(), body: '{}',
            mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) return false;
        const { settings } = await response.json();
        const templates = (typeof settings === 'string' ? JSON.parse(settings) : settings)
            ?.extension_settings?.theater_generator?.instructionTemplates;
        return Array.isArray(templates) && templates.some(t => t.name === item.name && t.content === item.content &&
            JSON.stringify(t.tags) === JSON.stringify(item.tags) &&
            JSON.stringify(cleanSource(t.source)) === JSON.stringify(item.source));
    } catch { return false; }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
    }
}

import {plainText} from './community-media.js';
