import test from 'node:test';
import assert from 'node:assert/strict';
import { createStoryRetry, storyRetryHTML, storyRetryOptions } from '../story-retry.js';
import { createLongDreamRecord } from '../long-dream.js';
import { createLongDreamGenerationController } from '../long-dream-generation.js';

function run(options={}, controller=new AbortController()) {
    const retry=createStoryRetry({enabled:true,delay:0,...options});
    return request=>retry(request,{signal:controller.signal,owns:()=>true,text:v=>v,live:()=>''});
}
test('默认关闭，开关保持独立，计数跨轮次共享',async()=>{
    for (const enabled of [false,true]) {
        const html = storyRetryHTML({enabled});
        assert.doesNotMatch(html,/hidden|theater-pvp-options/);
        assert.equal(html.match(/class="theater-config-setting-row"/g).length,5);
        assert.equal(/data-pvp="enabled" type="checkbox" checked/.test(html),enabled);
    }
    for(const opts of [{enabled:false},{empty:false}]) {
        let n=0;
        await run(opts)(async()=>{n++;return ''});
        assert.equal(n,1);
    }
    let n=0;
    const retry=run();
    await retry(async()=>++n===1?'':'字'.repeat(50));
    await retry(async()=>{n++;return ''});
    assert.equal(n,4);
});
test('只按长度判断，默认 50，旧拒答开关无效',async()=>{
    assert.deepEqual(storyRetryOptions(),{enabled:false,empty:true,minimum:50,attempts:2,delay:3});
    assert.doesNotMatch(storyRetryHTML({refusal:true}),/道歉|拒答|refusal/);
    for(const [line,opts,expected] of [
        ['对不起，我不能继续爱你了。',{},2],
        ['字'.repeat(49),{},2],
        ['字'.repeat(50),{},1],
        ['抱歉，我无法满足这个请求。'.repeat(6),{refusal:true},1],
        ['抱歉。',{minimum:0},1],
        ['短',{empty:false},2],
        ['', {minimum:0},2],
        ['字'.repeat(6),{minimum:6},1],
    ]){
        let n=0;
        await run(opts)(async()=>++n===1?line:'字'.repeat(80));
        assert.equal(n,expected,line);
    }
});
test('停止时取消等待，不重试网络错误',async()=>{
    const c=new AbortController();
    let n=0;
    const pending=run({delay:2},c)(async()=>{n++;return ''});
    setTimeout(()=>c.abort(),8);
    await assert.rejects(pending,{name:'AbortError'});
    await assert.rejects(run()(async()=>{n++;throw Error('网络错误')}),/网络错误/);
    assert.equal(n,2);
});
test('长梦同一轮短流、空回、成功不串稿，只排版一次',async()=>{
    const record=createLongDreamRecord({title:'列车',canon:'下雨',source:{text:'第一章。',html:'<p>第一章。</p>'}});
    const requests=[];
    let renders=0;
    const controller=createLongDreamGenerationController({
        requestChapter:async args=>{
            requests.push(args.userPrompt);
            if(requests.length===1){args.onChunk('短');return {text:'短'}}
            if(requests.length===2)throw Object.assign(Error('空回'),{code:'THEATER_RESPONSE_EMPTY'});
            return {text:'列车缓缓驶入站台。',stopReason:'stop'};
        },
        renderChapter:async ({text})=>{renders++;assert.equal(text,'列车缓缓驶入站台。');return {html:'<p>'+text+'</p>',mode:'html'}},
    });
    await controller.run({record,instruction:'列车靠站',targetChars:1000,storyRetry:{enabled:true,minimum:5,delay:0}});
    assert.equal(requests.length,3);
    assert.equal(new Set(requests).size,1);
    assert.equal(renders,1);
});
