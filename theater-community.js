import {masked,gallery,mountMedia,composeMedia,selectedMedia,plainText} from './community-media.js';
import { communityClient, visiblePosts } from './community-client.js';
import { cleanSource, findWork, workSource, storeInstruction, savedInTavern } from './community-library.js';
import { rankFeed, interests, recordSignal } from './community-ranking.js';
import { avatar, bookArt } from './community-art.js';
import { attachTagField, tagField } from './community-tags.js';
import { normalizeTagList } from './tag-system.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const ic=k=>'<i class="fa-solid fa-'+k+'" aria-hidden="true"></i>'
function b(action,html,cls='btn',label=''){
 return '<button type="button" class="'+cls+'" data-do="'+esc(action)+'" '+(label?'aria-label="'+esc(label)+'" title="'+esc(label)+'"':'')+'>'+html+'</button>'
}
const icon=(a,k,l,c='')=>b(a,ic(k),'icon '+c,l)
const join=(list,fn)=>list.map(fn).join('')
const pill=(a,t,on)=>b(a,esc(t),'pill'+(on?' on':''))
const tags=(p,n=4)=>'<div class="tags">'+join(p.tags.slice(0,n),(t,i)=>b('tag:'+t,esc(t),'tag t'+(i%4)))+'</div>'
const modes=[['关系向','BG','GB','BL','GL','无 CP','不限向'],['题材','现代','校园','古风','西幻','科幻','末世'],['形式','纯文字','HTML','论坛体','聊天记录'],['分级','全年龄','成人']]
const permissions=[['personalEdit','个人修改'],['repost','转载'],['shareExcerpt','片段分享']]
const strokes={
 personalEdit:'<path d="m15 5 4 4M5 15l-1 5 5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0ZM13 20h8"/>',
 repost:'<path d="M9 6H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4M10 14 21 3m-8 0h8v8"/>',
 shareExcerpt:'<path d="M4 4h11a3 3 0 0 1 3 3v4M4 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6M6 9h8M6 13h4M15 15v2c0 2-1 3-2 4M21 15v2c0 2-1 3-2 4"/>',
 yes:'<path d="m5 12 5 5L20 6"/>',no:'<path d="M6 6l12 12m0-12L6 18"/>',neutral:'<path d="M5 12h14"/>',
 book:'<path d="M12 7Q7 3 2 5v14q6-2 10 1 4-3 10-1V5Q17 3 12 7Zm0 0v13M5 9l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1"/>'
}
const lineIcon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" fill="none">'+strokes[k]+'</svg>'
const keyText=(key,title)=>'<span class="right-key"><i>'+lineIcon(key)+'</i>'+esc(title)+'</span>'
const rightsHero=(p,name)=>'<div class="right-intro"><i>'+lineIcon('book')+'</i><div><strong>'+esc(p.title)+'</strong><small>'+esc(name)+'</small></div></div>'
const licenseChoices=['未声明','允许','不允许']
const statuses=['neutral','yes','no']
function rightsText(rights){
 return '<div class="right-lines">'+join(permissions,([key,name])=>{
    const index=rights?.[key]===true?1:rights?.[key]===false?2:0
    return '<div class="right-line">'+keyText(key,name)+'<span class="status-chip '+statuses[index]+'">'+lineIcon(statuses[index])+licenseChoices[index]+'</span></div>'
 })+'</div>'
}
function rightsEditor(){
 return '<div class="right-lines set-rights">'+join(permissions,([key,name])=>
   '<div class="right-line">'+keyText(key,name)+
   '<div class="set-track" role="radiogroup" aria-label="'+name+'">'+join(licenseChoices,(label,i)=>
      '<label class="pick '+statuses[i]+'"><input type="radio" name="qy-permit-'+key+'" value="'+i+'"'+(i===0?' checked':'')+'><span>'+label+'</span></label>'
   )+'</div></div>'
 )+'</div>'
}
function readRights(dialog){
 return Object.fromEntries(permissions.map(([key])=>{
   const selected=dialog.querySelector('input[name="qy-permit-'+key+'"]:checked')
   return [key,[null,true,false][selected?.value]??null]
 }))
}
const option=(a,i,t)=>b(a,ic(i)+esc(t)+ic('angle-right'),'option')
const client=communityClient()
const link=(title,hash='',site=client.site)=>'<a href="'+site+'/'+esc(hash)+'" target="_blank" rel="noreferrer noopener">'+esc(title)+' ↗</a>'
const usage=new Map()
const checked=(arr,t)=>{if(arr.includes(t))arr.splice(arr.indexOf(t),1);else arr.push(t)}
const original=t=>!t.source

// Mount only inside the current popup. Tab switches keep the list and search intact.
export function mountCommunity(runtime) {
 const root=document.querySelector('.theater-main-popup')
 const feed=root?.querySelector('.qy-feed')
 if(!feed)return
 const dlg=root.querySelector('.qy-dialogs dialog')
 const tools=document.createElement('div')
 tools.className='qy-community qy-tools'
 tools.hidden=true
 root.querySelector('.theater-page-head-text')?.after(tools)
 const life=new AbortController()
 const {signal}=life
 const api=(a,data)=>client.call(a,data,signal)
 const $=s=>dlg.querySelector(s)||feed.querySelector(s)
 const value=id=>$('#qy-'+id).value
 const templates=()=>runtime.settings.instructionTemplates
 const numbers=new Intl.NumberFormat('zh-CN',{notation:'compact'})
 let state,user,people=new Map(),posts=[],queue=[],followers,starred,liked,local
 let q='',tab='推荐',chosen=[],profile=null,filterDraft=[],saveForm,pendingUse,limit=20,round=0
 let busy=false,opened=false,restoring=false,resumeAfterAction=false,active=false,initialTemplate=null
 // Only the current popup can resume an interrupted submission, and only as its owner.
 const interrupted=new Map()
 const get=id=>posts.find(p=>p.id===Number(id))
 const inLib=p=>findWork(templates(),p)
 const who=a=>people.get(a)?.name||'社区读者'
 const follow=a=>a===user?'':b('follow:'+a,followers.has(a)?ic('check')+' 已关注':ic('plus')+' 关注','follow'+(followers.has(a)?' yes':''))
 const author=(p,time=true)=>b('author:'+p.a,avatar(people.get(p.a)?.face??0)+'<span class="name">'+esc(who(p.a))+(time?'<small>'+esc(p.time)+' · '+esc(p.scope)+'</small>':'')+'</span>','author')
 const reactions=p=>'<div class="react">'+b('like:'+p.id,ic('heart')+' '+numbers.format(p.likes),'stat heart'+(liked.has(p.id)?' on':''),liked.has(p.id)?'取消点赞':'点赞')+b('star:'+p.id,ic('bookmark')+' '+numbers.format(p.saves),'stat mark'+(starred.has(p.id)?' on':''),starred.has(p.id)?'取消收藏':'收藏')+b('reply:'+p.id,ic('comment')+' '+numbers.format(p.comments.length),'stat','评论')+'</div>'
const actions=p=>'<div class="actions">'+(inLib(p)?b('rules',ic('check')+' 已入库','btn soft'):b('add:'+p.id,ic('plus')+' 加入指令库','btn'))+b('use:'+p.id,ic('wand-magic-sparkles')+' 立即使用','btn primary')+'</div>'
const byline=p=>'<div class="row">'+author(p)+follow(p.a)+icon('more:'+p.id,'ellipsis','更多操作')+'</div>'
function card(p){
 return '<article class="tile post">'+byline(p)+b('view:'+p.id,'<h2>'+esc(p.title)+'</h2><p class="lead">'+masked(p.body,160)+'</p>','openpost')+gallery(p.id,p.media)+tags(p)+'<div class="row bottom">'+reactions(p)+actions(p)+'</div></article>'
}
 function full(p){
 return '<div class="full">'+byline(p)+'<h2>'+esc(p.title)+'</h2>'+tags(p)+'<p class="bodytext">'+masked(p.body)+'</p>'+gallery(p.id,p.media)+'<div class="row minor">'+reactions(p)+b('rights:'+p.id,'创作许可 '+ic('angle-right'),'textbtn')+'</div></div>'
}
const blank=(text,act='clear',label='查看推荐')=>'<div class="empty"><div>'+ic('feather-pointed')+'</div><p>'+text+'</p>'+b(act,label)+'</div>'
 function aside(){
   const scores=new Map()
   for(const p of posts)for(const t of p.tags)scores.set(t,(scores.get(t)||0)+1+p.likes)
   const topics=[...scores].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([t])=>t)
   const recommended=[...new Set(posts.filter(p=>p.a!==user).sort((a,b)=>b.likes-a.likes).map(p=>p.a))].sort((a,b)=>Number(followers.has(a))-Number(followers.has(b))).slice(0,3)
 return '<aside class="extras"><section class="tile profileBox">'+bookArt+'<h3>我的社区</h3><small>'+ esc(who(user)+' · '+state.zone)+'</small><div class="figures">'+join([['mine','投稿',posts.filter(p=>p.a===user).length],['tab:关注','关注',followers.size],['tab:收藏','收藏',starred.size]],([a,t,n])=>b(a,'<strong>'+n+'</strong>'+t,'figure'))+'</div></section><section class="tile trend"><h3>'+ic('fire-flame-curved')+' 热门标签</h3><div class="topics">'+join(topics,t=>b('tag:'+t,'<em>#</em> '+esc(t),'pill'))+'</div></section><section class="tile rec"><h3>'+ic('user-pen')+' 推荐作者</h3>'+join(recommended,i=>'<div class="row">'+author({a:i},false)+follow(i)+'</div>')+'</section></aside>'
 }
function headerTools(){
 return '<div class="toolbar">'+b('inbox',ic('inbox')+'<span>待导入</span>'+(queue.length?'<b>'+queue.length+'</b>':''),'btn soft','待导入')+b('compose',ic('pen')+'<span>投稿</span>','btn primary','投稿')+icon('menu','ellipsis','社区菜单')+'</div>'
}
function top(){
 return '<div class="top"><div class="switches">'+join(['推荐','最新','关注','收藏'],t=>b('tab:'+t,t,'switch'+(tab===t?' active':'')))+'</div>'+headerTools()+'<div class="query"><label>'+ic('magnifying-glass')+'<input aria-label="搜索指令、标签、作者" id="qy-search" placeholder="搜索指令、标签、作者" value="'+esc(q)+'" autocomplete="off">'+icon('clean','xmark','清空搜索',q?'':'invisible')+'</label>'+b('filter',ic('sliders')+' 筛选'+(chosen.length?' '+chosen.length:''),'btn filter'+(chosen.length?' has':''))+'</div></div><div class="qy-results"></div>'
}
 function signalFor(p,kind,remove=false,index){
   if(local.personal)local.rows=recordSignal(local.rows,p,kind,{remove,index})
 }
 // Keep a stable visit order until a new snapshot or an explicit preference change.
 let feedOrder=null
 function subset(){
   const word=q.trim().toLowerCase().replace(/^[@#]/,'')
   const groups=modes.map(([, ...options])=>chosen.filter(t=>options.includes(t)))
   const extra=chosen.filter(t=>!groups.flat().includes(t))
   let list=posts.filter(p=>(profile===null||profile===p.a)&&!local.hidden.has(p.id)&&
      (!word||[p.title,p.body,who(p.a),...p.tags,...p.roles].some(t=>t.toLowerCase().includes(word)))&&
      extra.every(t=>p.tags.includes(t))&&groups.every((values,i)=>
         !values.length||values.includes([p.rel,p.theme,p.format,p.age][i])))
   if(tab==='关注')list=list.filter(p=>followers.has(p.a))
   if(tab==='收藏')list=list.filter(p=>starred.has(p.id))
   if(tab==='推荐'&&profile===null&&!word&&!chosen.length){
      if(!feedOrder){
        const ranked=rankFeed(list,local.personal?interests(list,local.rows):null,Date.now(),{round,picks:state.cohort?.joined?state.cohort.picks:[]})
        feedOrder=new Map(ranked.map((p,i)=>[p.id,i]))
      }
      return list.sort((a,b)=>(feedOrder.get(a.id)??Infinity)-(feedOrder.get(b.id)??Infinity))
   }
   return list.sort((a,b)=>b.created-a.created)
 }
 function flow(){
 const list=subset()
 let scope=profile!==null?'<div class="scope row">'+author({a:profile},false)+follow(profile)+icon('clear','xmark','取消作者筛选')+'</div>':''
 if(chosen.length||q)scope+='<div class="row limits"><span>'+list.length+' 篇 '+esc(chosen.join(' · '))+'</span>'+b('clear','清除条件','textbtn')+'</div>'
   const more=list.length>limit?b('next','加载更多','btn qy-more'):''
   const content=!list.length?blank(tab==='收藏'?'还没有符合条件的收藏':tab==='关注'?'暂时没有关注作者的作品':'暂时没有找到匹配的指令'):'<div class="dual"><div class="stream">'+join(list.slice(0,limit),card)+more+'</div>'+aside()+'</div>'
   $('.qy-results').innerHTML=scope+content
   mountMedia(feed,api,inform,signal)
 }
 function clear(){q='';chosen=[];profile=null;tab='推荐';limit=20}
 function describe(){
   const desc=root.querySelector('.theater-page-desc')
   if(active&&desc)desc.textContent=state?state.zone+'专区':'千夜浮梦指令社区'
 }
 function updateWebLink(web=feed.querySelector('.qy-web')){
   if(!web)return
   const hash=web.dataset.work?'#work-'+web.dataset.work:''
   const title=hash?'查看原帖':'网页版社区'
   web.textContent=title
   client.checkSite(signal).then(site=>{
     if(!signal.aborted&&web.isConnected)web.innerHTML=link(title,hash,site)
   }).catch(()=>{
     if(!signal.aborted&&web.isConnected)web.innerHTML=b(hash?'refreshSource':'refreshLink',hash?'重试查看原帖':'重试连接网页版社区','textbtn')
   })
 }
 function draw(){
   describe()
   tools.hidden=!active||!state
   tools.innerHTML=state?headerTools():''
   if(!state){
     feed.innerHTML='<section class="tile qy-connect"><h2>连接千夜浮梦</h2><p class="note">在<span class="qy-web">网页版社区</span>的「插件连接」获取小剧场社区配对码。</p><div class="qy-code-row"><input id="qy-code" class="field" aria-label="小剧场社区配对码" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="六位配对码">'+b('pasteCode','粘贴','textbtn')+'</div><label class="qy-remember"><input type="checkbox" id="qy-remember" '+(client.canRemember?'checked':'disabled')+'>'+(client.canRemember?'记住这台设备 30 天':'本机存储不可用，仅在当前页面连接')+'</label>'+b('connect','连接社区','btn primary')+'</section>'
     updateWebLink()
     return
   }
   posts=visiblePosts(state,local.muted)
   feed.innerHTML=top()
   flow()
 }
 function closeBox(){if(dlg.open)dlg.close();dlg.replaceChildren()}
 function panel(title,html,buttons='',back='',wide=false){
   dlg.className=wide?'detail':''
   dlg.innerHTML='<div class="row modalHead">'+(back?icon(back,'arrow-left','返回'):'')+'<h3 id="qy-dialog-title">'+esc(title)+'</h3>'+icon('close','xmark','关闭弹窗')+'</div><div class="scroll">'+html+'</div>'+(buttons?'<div class="foot">'+buttons+'</div>':'')
   for(const select of dlg.querySelectorAll('select')){
     select.classList.add('theater-select')
     select.dataset.select2Id=runtime.theaterNativeSelectCompatId()
   }
   if(!dlg.open)dlg.showModal()
   dlg.scrollTop=0
 }
 function inform(message){
   if(signal.aborted)return
   const box=dlg.open?dlg:feed
   let note=box.querySelector('.qy-error')
   if(!note){
      note=document.createElement('div')
      note.className='qy-error'
      note.setAttribute('role','status')
      if(dlg.open)dlg.querySelector('.modalHead').after(note)
      else feed.prepend(note)
   }
   note.textContent=message
   if(!dlg.open)root.querySelector('.theater-panels-wrapper').scrollTop=0
 }
 async function reload(){
   const next=await api('snapshot')
   if(signal.aborted)return
   user=next.uid
   if(!usage.has(user))usage.set(user,{muted:new Set(),hidden:new Set(),personal:true,rows:[]})
   local=usage.get(user)
   people=new Map(next.profiles.map(p=>[p.id,p]))
   followers=new Set(next.mine.follow)
   starred=new Set(next.mine.save)
   liked=new Set(next.mine.like)
   if(next.membershipUnavailable&&!state?.membershipUnavailable)globalThis.toastr?.info('暂时无法验证社群身份，先显示分区公开作品')
   state=next
   queue=next.mine.sent.map(post=>({post}))
   feedOrder=null
   round++
   draw()
 }

function view(p,comments=false,images=[]){
 panel('指令详情',full(p)+'<div class="replies"><h4>评论 · '+p.comments.length+'</h4>'+join(p.comments,([i,t,media])=>'<div class="comment">'+author({a:i},false)+'<p>'+masked(t)+'</p>'+gallery(p.id,media)+'</div>')+'<div class="row"><input class="field" id="qy-reply" placeholder="写下你的评论" maxlength="500">'+b('send:'+p.id,'发送','btn soft')+'</div></div>',actions(p),'',true)
 mountMedia(dlg,api,inform,signal)
 composeMedia($('#qy-reply'),inform,api,images)
 if(comments){$('.scroll').scrollTop=$('.scroll').scrollHeight;$('#qy-reply').focus({preventScroll:true})}
}
function filterPanel(){
 panel('筛选指令',join(modes,([label,...opts])=>'<h4>'+label+'</h4><div class="choices">'+join(opts,t=>pill('choose:'+t,t,filterDraft.includes(t)))+'</div>'),
 b('resetFilters','重置')+b('applyFilters','查看结果','btn primary'))
}
 function menu(){
   panel('我的社区','<div class="accountbox">'+author({a:user},false)+'<small>已连接 · '+esc(state.zone)+'</small></div>'+
    option('inbox','inbox','待导入（'+queue.length+'）')+option('mine','pen','我的投稿')+option('rules','folder-open','指令模板库')+
    option('blocklist','eye-slash','本页屏蔽管理')+option('personal','sliders','本页个性化推荐 · '+(local.personal?'开':'关'))+
    option('refresh','rotate','刷新社区')+option('account','link','账号连接')+link('前往完整社区'))
 }
 function blocklist(){
   panel('本页屏蔽管理',join([...local.muted],a=>option('restore:'+a,'rotate-left','恢复作者 · '+who(a)))+
    join([...local.hidden],i=>option('unhide:'+i,'rotate-left','恢复 · '+(get(i)?.title||'已隐藏的作品')))||'<p class="note">暂无屏蔽</p>','','menu')
 }
 function library(){
   closeBox()
   runtime.activateTheaterTab('rules')
   runtime.refreshInstUI()
   const toggle=root.querySelector('#theater-inst-toggle')
   if(toggle?.nextElementSibling?.style.display==='none')toggle.click()
 }
 async function inbox(){
   queue=await api('queue')
   if(!active||signal.aborted)return
   draw()
   const rows=queue.filter(r=>get(r.post))
   panel('待导入',join(rows,r=>option('receive:'+r.post,'inbox',r.name+' · '+r.authorName+(inLib(get(r.post))?' · 已入库，确认收取':'')))||
     '<p class="note">暂无待导入的指令</p>','','menu')
 }
 function showSave(){
   const localTags=runtime.knownInstructionTags()
 const s=saveForm,p=s.p
 panel(p?'加入指令库':'存为模板','<label class="label">指令名称<input class="field" id="qy-libtitle" maxlength="70" value="'+esc(s.title)+'"></label>'+
 (p?'<div class="row"><h4>社区标签</h4>'+b('adopt','采用全部','textbtn')+'</div><div class="choices">'+join(p.tags,t=>pill('sel:'+t,t,s.tags.includes(t)))+'</div>':'')+
 '<h4>我的标签</h4><div class="choices">'+join([...new Set([...localTags,...s.tags.filter(t=>!p?.tags.includes(t))])],t=>pill('sel:'+t,t,s.tags.includes(t)))+'</div><div class="row newtag"><input class="field" id="qy-extra" maxlength="16" placeholder="新建标签">'+b('extra',ic('plus')+' 添加','btn soft')+'</div><small class="note">保存到　'+esc(s.tags.join(' · ')||'未分类')+'</small>',
 b('close','取消')+b('confirmSave','确认保存','btn primary'),s.prev)
 }
 async function startSave(p,delivery=false){
   if(inLib(p)&&!delivery)return library()
   saveForm={p,title:p.title,tags:[],prev:delivery?'inbox':dlg.open?'view:'+p.id:''}
   if(delivery&&inLib(p))return finishSave()
   showSave()
 }
 async function finishSave(){
   const {p,title,tags}=saveForm
   if(!title.trim())throw Error('请填写指令名称')
   let entry=queue.find(r=>r.post===p.id)
   if(entry&&!entry.id){
     queue=await api('queue')
     entry=queue.find(r=>r.post===p.id)
   }
   let received
   if(entry){
     const r=await api('receive',{id:entry.id})
     if(r.id!=='local_'+p.id||r.authorId!==String(p.a)||r.version!==p.version)throw Error('作品已变更，请刷新社区')
     received={...r,raw:r.content}
   }else received=await api('copy',{id:p.id,version:p.version})
   if(!active||signal.aborted)return
   const retry=entry&&inLib(p)
   const item=storeInstruction(runtime,p,received,title,tags)
   if(retry)runtime.save()
   signalFor(p,'obtain')
   closeBox()
   draw()
   if(entry){
     if(!await savedInTavern(item,signal)||inLib(p)!==item){
       draw()
       return inform('还未确认酒馆已保存原文，待导入已保留。稍后可以重新收取。')
     }
     await api('ack',{id:entry.id,version:p.version})
     queue=queue.filter(r=>r!==entry)
     draw()
   }
   toast('已加入指令库')
 }
 function toast(text){globalThis.toastr?.success(text)}
 function allowedToFill(){
   if(runtime.continuationSession||runtime.continueContext)throw Error('正在续写，请先结束续写，或选择加入指令库')
   if(runtime.isGenerating||runtime.isPreparingGeneration)throw Error('正在生成，请稍后再使用')
 }
 async function use(p){
   allowedToFill()
   const received=await api('copy',{id:p.id,version:p.version})
   if(!active||signal.aborted)return
   const draft=root.querySelector('#theater-instruction').value
   pendingUse={p,text:received.raw,source:workSource(p,received),draft}
   if(draft.trim()&&draft!==received.raw){
   panel('替换当前指令？','<p class="note">生成页里还有内容。替换后可以撤销，其他创作设置保持原样。</p><p class="quote">'+esc(draft.slice(0,100))+'</p>',b('close','取消')+b('replace','替换指令','btn primary'))
   }else applyUse()
 }
 function applyUse(){
   allowedToFill()
   const {p,text,source,draft}=pendingUse
   const input=root.querySelector('#theater-instruction')
   if(input.value!==draft)throw Error('当前指令已变化，请重新选择')
   const settings=runtime.settings
   const old={tags:[...runtime.activeInstructionTags],content:runtime.activeInstructionContent,source:settings.lastInstructionSource}
   function fill(body,metadata){
     input.value=body
     settings.lastInstruction=body
     settings.lastInstructionTags=[]
     if(metadata.source)settings.lastInstructionSource=metadata.source
     else delete settings.lastInstructionSource
     runtime.setActiveInstructionTags(metadata.tags,metadata.content)
     runtime.save()
     runtime.scheduleTokenEstimate()
   }
   closeBox()
   runtime.activateTheaterTab('generate')
   runtime.switchResultWorkspace('generate')
   root.querySelector('.theater-panels-wrapper').scrollTop=0
   fill(text,{tags:[],content:text,source})
   signalFor(p,'obtain')
   root.querySelector('.qy-undo')?.remove()
   if(draft&&draft!==text){
     const undo=document.createElement('button')
     undo.type='button'
     undo.className='theater-btn qy-undo'
     undo.textContent='撤销替换'
     input.after(undo)
     const reset=()=>undo.remove()
     input.addEventListener('input',reset,{once:true,signal})
     undo.addEventListener('click',()=>{
       if(input.value===text&&!runtime.continuationSession&&!runtime.continueContext&&!runtime.isGenerating&&!runtime.isPreparingGeneration){
         fill(draft,old)
         reset()
       }else globalThis.toastr?.warning('当前指令或创作状态已改变')
     },{signal})
   }
   pendingUse=null
   toast('已填入小剧场指令')
 }

 let publishTimer
 function pausePublish(seconds){
   const button=dlg.querySelector('[data-do="post"]')
   if(!button)return
   const until=Date.now()+seconds*1000
   inform('Discord 暂时限制了身份验证。请保留这个窗口，倒计时结束后再发布。')
   clearInterval(publishTimer)
   const update=()=>{
     if(!dlg.open||!button.isConnected||signal.aborted){clearInterval(publishTimer);return}
     const left=Math.max(0,Math.ceil((until-Date.now())/1000))
     button.disabled=left>0
     button.textContent=left?Math.floor(left/60)+':'+String(left%60).padStart(2,'0')+' 后可发布':'确认发布'
     if(!left){
       clearInterval(publishTimer)
       inform('现在可以重试了。')
     }
   }
   publishTimer=setInterval(update,500)
   update()
 }
 let composerTags
 function share(item,restoredTags,images=[]){
   if(!state||!client.connected){
     initialTemplate=item
     closeBox()
     runtime.activateTheaterTab('community')
     return
   }
   if(item&&(!templates().includes(item)||!original(item)))throw Error('请仅投稿自己的原创指令')
   const submitting={title:item?.name||'',body:item?.content||'',tags:restoredTags??item?.tags??[]}
   const scope='<h4>可见范围</h4><p class="note">不选社群则发布到'+esc(state.zone)+'专区</p>'+
     join(state.groups,(g,i)=>'<label class="check"><input type="checkbox" data-group="'+i+'">'+esc(g)+'</label>')
 panel('分享原创指令','<label class="label">作品名称<input id="qy-title" class="field" maxlength="60" placeholder="给它起个名字" value="'+esc(submitting.title)+'"></label><label class="label">指令正文<textarea id="qy-text" class="field" rows="6" maxlength="8000" placeholder="填写要分享的指令">'+esc(submitting.body)+'</textarea></label><label class="label" for="qy-tags">标签</label>'+tagField('qy-tags')+'<div class="formtwo">'+join(modes,([label,...values],i)=>'<label class="label">'+label+'<select class="field" id="qy-dim'+i+'">'+join(values,v=>'<option>'+v+'</option>')+'</select></label>')+'</div>'+scope+'<h4>创作许可</h4>'+rightsEditor()+'<label class="check"><input type="checkbox" id="qy-own"> 我确认这是我的原创指令</label><small class="note">发布账号　'+esc(who(user))+'</small>',b('close','取消')+b('post','确认发布','btn primary'),'',true)
   composeMedia($('#qy-text'),inform,api,images)
   const dimensions=modes.map(([, ...options])=>options)
   const setDimension=(i,name)=>{$('#qy-dim'+i).value=name}
   composerTags=attachTagField($('#qy-tags'),{
     accountKey:['theater',state.discord?'discord':'demo',user].join(':'),
     initial:submitting.tags,dimensions,setDimension,published:api('creatorTags')
   })
   dimensions.forEach((_,i)=>$('#qy-dim'+i).addEventListener('change',e=>{
      composerTags.selectDimension(i,e.target.value)
   }))
 }
 async function publish(){
   if($('#qy-scope-review')&&!$('#qy-scope-review').checked)throw Error('请重新核对可见范围')
   if(!$('#qy-own').checked)throw Error('请确认这是你的原创指令')
   const title=value('title').trim(),raw=value('text')
   if(!title||!raw.trim()||title.length>60||raw.length>8000)throw Error('请填写作品名称（60 字内）和正文（8000 字内）')
   if(!composerTags.commit())return $('#qy-tags').focus()
   const tags=composerTags.tags
   if(tags.length>30||tags.some(t=>t.length>18))throw Error('最多 30 个标签，每个标签不超过 18 字')
   if(runtime.settings.lastInstructionSource&&runtime.settings.lastInstruction?.trim()===raw.trim()||
      templates().some(t=>t.source&&t.content.trim()===raw.trim())||
      state.posts.some(p=>p.a!==user&&plainText(p.raw).trim()===plainText(raw).trim()))throw Error('请勿将社区指令作为自己的原创投稿')
   const rights=readRights(dlg)
   const groups=state.groups.filter((g,i)=>dlg.querySelector('[data-group="'+i+'"]').checked)
   const dims=modes.map((_,i)=>value('dim'+i))
   await api('publish',{title,raw,media:selectedMedia($('#qy-text')),tags,dims,groups,roles:[],rights,original:true})
   closeBox()
   toast('已发布到社区')
   clear()
   profile=user
   await reload()
 }
 function templateMenu(item){
   const source=cleanSource(item.source)
   const index=templates().indexOf(item)
   if(source){
      panel(item.name,'<h4>社区来源</h4><p class="note">'+esc(source.authorName)+' · v'+source.version+(source.localEdited?' · 本地已修改':'')+'</p>'+
       '<span class="qy-source-link" data-work="'+esc(source.workId)+'"></span><h4>创作许可</h4>'+rightsText(source.rights))
      updateWebLink(dlg.querySelector('.qy-source-link'))
   }else if(!item.source)panel(item.name,option('share:'+index,'pen','投稿到社区'))
   else panel(item.name,'<p class="note">来源信息不完整</p>')
 }
 async function action(key){
   const [a,...args]=key.split(':'),k=args.join(':'),id=Number(k),p=get(id)
   switch(a){
   case 'close':return closeBox()
   case 'share':return share(templates()[id])
   case 'forgetDevice':
      if(!globalThis.confirm('忘记本机连接后需要重新配对。原设备仍可在网页「已连接设备」中断开。'))return
      await client.forgetDevice()
      return unplug()
   case 'refreshLink':return updateWebLink()
   case 'refreshSource':return updateWebLink(dlg.querySelector('.qy-source-link'))
   case 'pasteCode':{
      const input=$('#qy-code')
      let code
      try{code=(await navigator.clipboard.readText()).trim()}
      catch{input.focus();throw Error('请在输入框里长按粘贴，或手动输入六位配对码')}
      if(signal.aborted||!input.isConnected)return
      if(!/^\d{6}$/.test(code)){input.focus();throw Error('剪贴板里没有六位配对码')}
      input.value=code
      feed.querySelector('.qy-error')?.remove()
      return
   }
   case 'connect':{
      const code=value('code').trim()
      if(!/^\d{6}$/.test(code))throw Error('请输入六位配对码')
      const remember=$('#qy-remember').checked
      const result=await api('pair',{code,remember})
      if(remember&&!result.remembered)globalThis.toastr?.warning('未能记住设备，本次只在当前页面连接')
      $('#qy-code').value=''
      return action('refresh')
   }
   case 'refresh':
      closeBox()
      await reload()
      if(active&&restoreDraft())return
      if(initialTemplate&&state&&active){
        const template=initialTemplate
        initialTemplate=null
        share(template)
      }
      return
   case 'account':return panel('账号连接','<p class="note">'+esc(who(user))+' · '+esc(state.zone)+'</p>'+option('disconnect','link-slash','断开当前连接'),'','menu')
   case 'disconnect':await api('disconnect');return unplug()
   case 'menu':return menu()
   case 'inbox':return inbox()
   case 'personal':feedOrder=null;local.personal=!local.personal;local.rows=[];draw();return menu()
   case 'rules':return library()
   case 'compose':return panel('投稿',option('new','pen','新建原创指令')+option('selectBook','folder-open','从指令库选择'))
   case 'selectBook':return panel('选择原创指令',join(templates(),(t,i)=>original(t)?option('share:'+i,'file-lines',t.name):'')||'<p class="note">暂无可选的原创指令</p>','','compose')
   case 'new':return share()
   case 'post':return publish()
   case 'next':limit+=20;return flow()
   case 'clean':q='';draw();return $('#qy-search').focus()
   case 'clear':clear();break
   case 'mine':case 'author':clear();profile=a==='mine'?user:id;break
   case 'tab':clear();tab=k;break
   case 'tag':{
     const target=posts.find(t=>t.tags.includes(k))
     if(target)signalFor(target,'search',false,target.tags.indexOf(k))
     clear();chosen=[k];break
   }
   case 'filter':filterDraft=[...chosen];return filterPanel()
   case 'choose':checked(filterDraft,k);return filterPanel()
   case 'resetFilters':filterDraft=[];return filterPanel()
   case 'applyFilters':chosen=filterDraft;limit=20;break
   case 'view':case 'reply':signalFor(p,'view');return view(p,a==='reply')
   case 'rights':return panel('创作许可',rightsHero(p,who(p.a))+rightsText(p.rights),'<div class="originalLink">'+link('查看原帖','#work-local_'+p.id)+'</div>','view:'+id)
   case 'like':case 'star':case 'follow':{
     const target=a==='follow'?followers:a==='like'?liked:starred
     const next=!target.has(id)
     const op=a==='star'?'save':a
     const current=dlg.open?$('#qy-reply')?.value:undefined
     const focus=dlg.open?dlg.querySelector('[data-do^="reply:"]')?.dataset.do:null
     await api(op,{id,value:next})
     if(next)target.add(id)
     else target.delete(id)
     if(op!=='follow'){
        const item=state.posts.find(t=>t.id===id)
        item[op+'s']+=next?1:-1
        signalFor(p,op,!next)
        p[op+'s']=item[op+'s']
        const label=(next?'取消':'')+(op==='like'?'点赞':'收藏')
        for(const btn of root.querySelectorAll('[data-do="'+a+':'+id+'"]')){
          btn.setAttribute('aria-label',label)
          btn.setAttribute('aria-pressed',String(next))
          btn.title=label
          btn.classList.toggle('on',next)
          btn.replaceChildren(btn.querySelector('i'),' '+numbers.format(item[op+'s']))
          if(next&&btn.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
             btn.querySelector('i').animate([{transform:'scale(.87)'},{transform:'scale(1.22)'},{transform:'scale(1)'}],{duration:230})
          }
        }
        const saved=feed.querySelector('.figures [data-do="tab:收藏"] strong')
        if(saved)saved.textContent=starred.size
        return
     }
     draw()
     if(focus&&dlg.open){
        view(get(focus.slice(6)),false,selectedMedia($('#qy-reply')))
        $('#qy-reply').value=current||''
     }
     return
   }
   case 'send':{
      const body=value('reply').trim(),media=selectedMedia($('#qy-reply'))
      if(!body&&!media.length)throw Error('先写一点内容吧')
      const result=await api('reply',{id,body,media})
      state.posts.find(t=>t.id===id).comments.push([user,body,result.media])
      draw()
      return view(get(id),true)
   }
   case 'more':return panel(p.title,option('hide:'+id,'eye-slash','不感兴趣')+(p.a!==user?option('mute:'+id,'user-minus','屏蔽作者')+option('report:'+id,'flag','举报作品'):'')+link('查看原帖','#work-local_'+p.id),'','view:'+id)
   case 'hide':local.hidden.add(id);signalFor(p,'skip');break
   case 'mute':local.muted.add(p.a);break
   case 'blocklist':return blocklist()
   case 'restore':case 'unhide':
      if(a==='restore')local.muted.delete(id)
      else {local.hidden.delete(id);if(p)signalFor(p,'skip',true)}
      draw();return blocklist()
   case 'report':return panel('举报作品','<p>'+esc(p.title)+'</p><textarea class="field" id="qy-reason" rows="4" maxlength="1500" placeholder="填写举报原因"></textarea>',b('close','取消')+b('reportOk:'+id,'提交举报','btn primary'),'view:'+id)
   case 'reportOk':{
      const reason=value('reason').trim()
      if(!reason)throw Error('请填写原因')
      await api('report',{id:p.a,post:id,version:p.version,reason})
      toast('举报已提交');break
   }
   case 'use':return use(p)
   case 'replace':return applyUse()
   case 'receive':case 'add':return startSave(p,a==='receive')
   case 'sel':case 'adopt':case 'extra':case 'confirmSave':{
     saveForm.title=value('libtitle')
     if(a==='confirmSave')return finishSave()
     if(a==='sel')checked(saveForm.tags,k)
     else if(a==='adopt')saveForm.tags=normalizeTagList([...saveForm.tags,...saveForm.p.tags])
     else saveForm.tags=normalizeTagList([...saveForm.tags,value('extra')])
     return showSave()
   }
   default:return
   }
   closeBox()
   draw()
 }
 function keepDraft(){
   if(!dlg.open)return false
   if($('#qy-text')){
     const fields=['title','text','tags',...modes.map((_,i)=>'dim'+i)]
     const values=Object.fromEntries(fields.map(key=>[key,value(key)]))
     const groups=state.groups.filter((_,i)=>dlg.querySelector('[data-group="'+i+'"]').checked)
     interrupted.set(user,{values,media:selectedMedia($('#qy-text')),tags:composerTags.tags,rights:readRights(dlg),groups,review:!!$('#qy-scope-review')})
     return true
   }
   const reply=$('#qy-reply')?.value
   const media=selectedMedia($('#qy-reply'))
   if(!reply?.trim()&&!media.length)return false
   const id=Number(dlg.querySelector('[data-do^="send:"]').dataset.do.slice(5))
   interrupted.set(user,{reply,id,media,version:get(id)?.version})
   return true
 }
 function restoreDraft(){
   const draft=interrupted.get(user)
   if(!draft)return false
   if(draft.values){
     share(undefined,draft.tags,draft.media)
     for(const [key,status] of Object.entries(draft.rights)){
       const index=[null,true,false].indexOf(status)
       dlg.querySelector('input[name="qy-permit-'+key+'"][value="'+index+'"]').checked=true
     }
     for(const [name,text] of Object.entries(draft.values))$('#qy-'+name).value=text
     state.groups.forEach((group,i)=>{
       dlg.querySelector('[data-group="'+i+'"]').checked=draft.groups.includes(group)
     })
     if(draft.review||draft.groups.some(g=>!state.groups.includes(g))){
       $('#qy-own').closest('label').insertAdjacentHTML('beforebegin',
         '<label class="check"><input type="checkbox" id="qy-scope-review">原可见范围已变化，我已重新核对</label>')
     }
   }else{
     const post=get(draft.id)
     if(post&&post.version===draft.version){
       view(post,true,draft.media)
       $('#qy-reply').value=draft.reply
     }else{
       panel('未发送的评论','<p class="note">原作品有变化，请先复制评论。</p><textarea class="field" rows="4" readonly></textarea>')
       dlg.querySelector('textarea').value=draft.reply
     }
   }
   interrupted.delete(user)
   inform('已恢复草稿，尚未发送')
   return true
 }
 function unplug(){
   state=null
   queue=[]
   pendingUse=null
   saveForm=null
   initialTemplate=null
   people.clear()
   posts=[]
   clear()
   closeBox()
   draw()
 }
 async function run(key){
   if(busy||signal.aborted)return
   busy=true
   try{await action(key)}
   catch(error){
     if(signal.aborted)return
     if(key==='post'&&error.retryAfter&&dlg.open)return pausePublish(error.retryAfter)
     if(!client.connected&&state){
       const kept=keepDraft()
       unplug()
       if(!active)runtime.activateTheaterTab('community')
       if(kept)return inform(error.message+'。在本次弹窗内重新连接原账号可恢复草稿。')
     }
     if(!state&&client.connected)feed.innerHTML=blank('暂时无法加载社区','refresh','重新加载')+
       (error.retryAfter?'':b('forgetDevice','忘记本机连接','textbtn'))
     else if(!state&&!$('#qy-code'))draw()
     inform(error.message)
   }finally{
     busy=false
     if(resumeAfterAction)resumeCommunity()
   }
 }
 function resumeCommunity(){
   restoring=false
   resumeAfterAction=false
   if(signal.aborted||!active)return
   // Direct sharing can activate this tab while the template action is still finishing.
   if(busy){resumeAfterAction=true;return}
   if(client.connected)void run('refresh')
   else draw()
 }
 for(const container of [tools,feed,dlg]){
    container.addEventListener('click',event=>{
      const button=event.target.closest('button[data-do]')
      if(button)void run(button.dataset.do)
    },{signal})
 }
 dlg.addEventListener('cancel',event=>{if(busy)event.preventDefault()},{signal})
 feed.addEventListener('input',event=>{
    if(event.target.id!=='qy-search')return
    q=event.target.value
    limit=20
    feed.querySelector('[data-do="clean"]').classList.toggle('invisible',!q)
    flow()
 },{signal})
 return {
    activate(tabName){
       active=tabName==='community'
       tools.hidden=!active||!state
       if(!active){initialTemplate=null;return}
       if(restoring)return
       if(!opened){
          opened=true
          restoring=true
          feed.innerHTML='<p class="note">正在加载社区…</p>'
          client.restore().then(resumeCommunity)
       }else if(!state&&client.connected){
          if(!busy||initialTemplate){
             feed.innerHTML='<p class="note">正在加载社区…</p>'
             resumeCommunity()
          }
       }else if(state||!$('#qy-code'))draw()
    },
    templateMenu,
    resetUndo(){root.querySelector('.qy-undo')?.remove()},
    destroy(){clearInterval(publishTimer);life.abort();interrupted.clear();closeBox();tools.remove()},
 }
}
