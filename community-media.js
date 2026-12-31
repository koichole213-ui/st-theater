// Parse before truncation. Leave code, escaped markers, unmatched delimiters and logical OR alone.
function parts(input){
 const s=String(input??''),out=[]
 const tokens=/<(script|style|pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>|<[^<>\n]+>|\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\x60\n]*\x60|\\\|\||\|\|/gi
 let from=0,left=-1
 const marks=Array.from(s.matchAll(tokens)).filter(m=>m[0]==='||').map(m=>m.index)
 for(const [index,i] of marks.entries()){
   const before=s.slice(0,i),after=s.slice(i+2)
   // In an expression macros are operands too. In prose let an adjacent macro
   // border a complete spoiler, but never treat a spaced OR as a macro boundary.
   const operand=/[\w$)\]}'"]$/.test(before.trimEnd())&&/^(?:[!+~-]\s*)*[\w$('"\[\x60{/]/.test(after.trimStart())
   if(operand){
     if(/\b(?:if|while|return|const|let|var)\b[^\n;]*$/.test(before))continue
     if(left<0){
       const next=marks[index+1]
       const boundary=/\{\{(?:char|user)\}\}$/i.test(before)||/\s$/.test(before)
       if(!boundary||/^\s/.test(after)||next===undefined||/\s/.test(s[next-1])||/^[\w$]/.test(s.slice(next+2)))continue
     }else if(/\s$/.test(before)||(!/^(?:\s|\{\{(?:char|user)\}\})/i.test(after)&&index+1<marks.length))continue
   }
   if(left<0){
     left=i
   }else{
     const value=s.slice(left+2,i)
     if(value.trim()){
       out.push([s.slice(from,left),false],[value,true])
       from=i+2
     }
     left=-1
   }
 }
 out.push([s.slice(from),false])
 return out
}
export const plainText=s=>parts(s).map(([value])=>value).join('')
const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function masked(s,n=Infinity){
 let result=''
 for(const [value,hidden] of parts(s)){
   if(n<=0)break
   const text=value.slice(0,n)
   result+=hidden?'<span class="qy-veil" role="button" tabindex="0" aria-expanded="false" aria-label="揭开剧透" data-hidden="'+safe(text)+'">剧透内容</span>':safe(text)
   n-=text.length+(hidden?4:0)
 }
 return result
}

export function gallery(post,items){
 if(!items?.length)return ''
 return '<div class="qy-pics" data-post="'+Number(post)+'">'+items.map(x=>
   '<button type="button" data-img="'+safe(x.id)+'" aria-label="'+(x.spoiler?'揭开剧透图片':'查看大图')+'" class="'+(x.spoiler?'covered':'')+'"><img alt=""><span>剧透内容</span></button>').join('')+'</div>'
}
const observers=new WeakMap()
export function mountMedia(root,api,notify,signal){
 observers.get(root)?.disconnect()
 const observer=new IntersectionObserver(rows=>{
   for(const row of rows){
     if(!row.isIntersecting)continue
     const group=row.target
     observer.unobserve(group)
     const buttons=[...group.children]
     api('media',{id:Number(group.dataset.post),ids:buttons.map(x=>x.dataset.img)}).then(images=>{
       if(group.isConnected)buttons.forEach((b,i)=>{b.firstElementChild.src=images[i]})
     }).catch(()=>{for(const b of buttons)b.firstElementChild.alt='图片加载失败'})
   }
 },{rootMargin:'120px'})
 observers.set(root,observer)
 for(const group of root.querySelectorAll('.qy-pics'))observer.observe(group)
 for(const el of root.querySelectorAll('.qy-veil')){
   el.onclick=e=>{
     e.stopPropagation()
     const open=el.getAttribute('aria-expanded')!=='true'
     el.setAttribute('aria-expanded',String(open))
     el.textContent=open?el.dataset.hidden:'剧透内容'
     if(open)el.removeAttribute('aria-label')
     else el.setAttribute('aria-label','揭开剧透')
   }
   el.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();el.click()}}
 }
 for(const b of root.querySelectorAll('[data-img]')){
   b.onclick=e=>{
     e.stopPropagation()
     if(b.classList.contains('covered')){
       b.classList.remove('covered');b.setAttribute('aria-label','查看大图')
     }else lightbox(b,api,notify,signal)
   }
 }
}
function lightbox(button,api,notify,signal){
 const group=button.parentElement,buttons=[...group.children]
 let index=buttons.indexOf(button),version=0,start
 const dlg=document.createElement('dialog')
 dlg.className='qy-lightbox'
 dlg.innerHTML='<button type="button" aria-label="关闭大图">×</button><button type="button" aria-label="上一张">‹</button><img alt="大图"><button type="button" aria-label="下一张">›</button><button type="button" class="qy-reveal">剧透内容</button><small></small>'
 const [exit,prev,next,unmask]=dlg.querySelectorAll('button'),img=dlg.querySelector('img')
 const close=()=>dlg.close()
 signal?.addEventListener('abort',close,{once:true})
 dlg.onclose=()=>{signal?.removeEventListener('abort',close);dlg.remove()}
 async function show(step){
   index=(index+step+buttons.length)%buttons.length
   const b=buttons[index],n=++version
   dlg.querySelector('small').textContent=(index+1)+' / '+buttons.length
   img.removeAttribute('src')
   img.hidden=b.classList.contains('covered')
   unmask.hidden=!img.hidden
   if(img.hidden)return
   try{
     const [data]=await api('media',{id:Number(group.dataset.post),ids:[b.dataset.img],full:true})
     if(n===version&&dlg.open)img.src=data
   }catch(e){if(n===version&&dlg.open){close();notify(e.message)}}
 }
 exit.onclick=close
 img.onclick=close
 prev.hidden=next.hidden=buttons.length===1
 prev.onclick=()=>show(-1)
 next.onclick=()=>show(1)
 unmask.onclick=()=>{buttons[index].click();show(0)}
 dlg.onkeydown=e=>{if(e.key==='ArrowLeft')show(-1);if(e.key==='ArrowRight')show(1)}
 dlg.ontouchstart=e=>{start=e.touches.length===1?e.touches[0].clientX:null}
 dlg.ontouchend=e=>{if(start!=null&&Math.abs(e.changedTouches[0].clientX-start)>50)show(e.changedTouches[0].clientX>start?-1:1)}
 document.body.append(dlg)
 dlg.showModal()
 show(0)
}

async function compress(file){
 if(!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>20*1024*1024)throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP 图片')
 const image=await createImageBitmap(file).catch(()=>{throw Error('无法读取这张图片')})
 try{
   const render=(side,quality)=>{
     const c=document.createElement('canvas'),r=Math.min(1,side/Math.max(image.width,image.height))
     c.width=Math.max(1,Math.round(image.width*r));c.height=Math.max(1,Math.round(image.height*r))
     const ctx=c.getContext('2d')
     ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height)
     return c.toDataURL('image/jpeg',quality)
   }
   let full=render(2048,.87)
   if(full.length>1600000)full=render(1440,.78)
   if(full.length>1600000)full=render(960,.74)
   if(full.length>1600000)throw Error('图片过大，请缩小后再试')
   return {image:full,thumb:render(320,.68),spoiler:false}
 }finally{image.close()}
}
const editors=new WeakMap()
export function selectedMedia(el){
 const state=editors.get(el)
 if(state?.busy)throw Error('正在处理图片，请稍候')
 return state?.items??[]
}
export function composeMedia(el,notify,api,items=[],post){
 const state={items:items.map(x=>({...x})),busy:false}
 editors.set(el,state)
 const tray=document.createElement('div')
 tray.className='qy-picker'
 tray.innerHTML='<div><button type="button">＋ 图片</button><button type="button">|| 剧透 ||</button><small></small></div><div class="qy-strip"></div><input hidden type="file" multiple accept="image/png,image/jpeg,image/webp">'
 const [add,spoiler]=tray.querySelectorAll('button'),input=tray.querySelector('input'),strip=tray.querySelector('.qy-strip')
 const anchor=el.closest('.row,label,.writing')??el
 if(anchor.classList.contains('writing'))anchor.append(tray)
 else anchor.after(tray)
 const thumbs=new Map()
 const paint=()=>{
   tray.querySelector('small').textContent=state.busy?'正在处理…':state.items.length+' / 4'
   add.disabled=state.busy||state.items.length===4
   strip.replaceChildren()
   state.items.forEach((item,i)=>{
     const box=document.createElement('div')
     box.className=item.spoiler?'covered':''
     box.innerHTML='<img alt=""><span>剧透内容</span><button type="button" aria-pressed="'+item.spoiler+'" aria-label="'+(item.spoiler?'取消剧透':'标记剧透')+'"><svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>'+(item.spoiler?'<path d="M2 2L22 22"/>':'')+'</svg></button><button type="button" aria-label="移除图片">×</button>'
     const thumb=item.thumb||thumbs.get(item.id)
     if(thumb)box.firstChild.src=thumb
     const [eye,remove]=box.querySelectorAll('button')
     eye.onclick=()=>{item.spoiler=!item.spoiler;paint()}
     remove.onclick=()=>{state.items.splice(i,1);paint()}
     strip.append(box)
   })
 }
 async function load(files){
   if(state.busy)return
   if(files.length+state.items.length>4)return notify('最多添加 4 张图片')
   state.busy=true;paint()
   try{for(const file of files)state.items.push(await compress(file))}
   catch(e){notify(e.message)}
   finally{state.busy=false;paint()}
 }
 input.onchange=()=>{load([...input.files]);input.value=''}
 add.onclick=()=>input.click()
 el.onpaste=e=>{
   const files=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'))
   if(files.length){e.preventDefault();load(files)}
 }
 spoiler.onclick=()=>{
   const start=el.selectionStart,end=el.selectionEnd
   if(el.value.length+4>el.maxLength)return notify('剩余字数不足')
   el.setRangeText('||'+el.value.slice(start,end)+'||',start,end)
   el.focus();el.setSelectionRange(start+2,end+2);el.dispatchEvent(new Event('input',{bubbles:true}))
 }
 paint()
 const ids=items.map(x=>x.id).filter(Boolean)
 if(ids.length)api('media',{id:post,ids}).then(images=>{ids.forEach((id,i)=>thumbs.set(id,images[i]));paint()}).catch(e=>notify(e.message))
}
