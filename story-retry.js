const bounded = (value, fallback, min, max) =>
    Number.isInteger(value) ? Math.max(min, Math.min(max, value)) : fallback;

export function storyRetryOptions(raw = {}) {
    return {
        enabled: raw?.enabled === true,
        empty: raw?.empty !== false,
        minimum: bounded(raw?.minimum, 50, 0, 10000),
        attempts: bounded(raw?.attempts, 2, 1, 10),
        delay: bounded(raw?.delay, 3, 0, 300),
    };
}

export function storyRetryHTML(raw) {
    const opts = storyRetryOptions(raw);
    const row = (key, title, note, min, max) => {
        const input = 'theater-pvp-' + key;
        const value = opts[key];
        const control = typeof value === 'boolean'
            ? '<label class="theater-config-switch" aria-label="'+title+'"><input id="'+input+'" data-pvp="'+key+'" type="checkbox" '+(value?'checked':'')+'><span></span></label>'
            : '<div class="theater-config-stepper" role="group" aria-label="'+title+'">'+
              '<button type="button" data-theater-number-step="-1" data-theater-number-target="'+input+'" aria-label="减少'+title+'">−</button>'+
              '<input id="'+input+'" data-pvp="'+key+'" class="theater-input theater-number-input" type="number" inputmode="numeric" min="'+min+'" max="'+max+'" step="1" value="'+value+'" aria-label="'+title+'">'+
              '<button type="button" data-theater-number-step="1" data-theater-number-target="'+input+'" aria-label="增加'+title+'">＋</button></div>';
        return '<div class="theater-config-setting-row"><span class="theater-config-setting-copy"><b>'+title+'</b><small>'+note+'</small></span>'+control+'</div>';
    };
    return row('enabled','自动PVP','正文空回或回复过短时重试，可能额外计费')+
        row('empty','空回时重试','没有收到有效正文')+
        row('minimum','最短回复字数','低于此字数重试，0 为关闭',0,10000)+
        row('attempts','最多重试次数','一次生成共用，手动停止后不再重试',1,10)+
        row('delay','重试间隔（秒）','每次重试前的等待时间',0,300);
}

function waitForRetry(ms, signal) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
        function stop() {
            clearTimeout(timer);
            reject(new DOMException('Aborted','AbortError'));
        }
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once:true });
    });
}

// One budget per generation, shared across its writing rounds. Never retry transport errors.
export function createStoryRetry(raw, notify = () => {}) {
    const opts = storyRetryOptions(raw);
    let used = 0;
    return async function retry(request, { signal, owns, text, live }) {
        if (!opts.enabled || used >= opts.attempts) return request();
        function check() {
            if (signal.aborted || !owns()) throw new DOMException('Aborted','AbortError');
        }
        let fallback;
        for (;;) {
            check();
            let result, failure;
            let received = false;
            const hasBody = () => received && live()?.trim();
            try { result = await request(() => { received = true; }); }
            catch (error) {
                check();
                if (!['THEATER_RESPONSE_EMPTY','THEATER_STREAM_EMPTY','THEATER_STORY_EMPTY'].includes(error?.code) || hasBody()) throw error;
                failure = error;
            }
            check();
            const body = failure ? '' : String(text(result) ?? '').trim();
            const reason = !body ? (opts.empty && !hasBody() && '空回')
                : opts.minimum && Array.from(body.replace(/\s/g,'')).length < opts.minimum ? '回复过短' : '';
            if (!reason || used >= opts.attempts) {
                if (!body && fallback && !hasBody()) return fallback;
                if (failure) throw failure;
                return result;
            }
            if (body) fallback = result;
            notify('自动PVP · ' + reason + '，' + opts.delay + ' 秒后重试（' + (++used) + '/' + opts.attempts + '）');
            await waitForRetry(opts.delay * 1000, signal);
        }
    };
}
