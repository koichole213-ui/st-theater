// Pure ranking shared with the independent community's library.js (395e11e).
// Personalized ordering operates only on posts the reader can currently see.
// Persist references, never a search string, author name, tag text or post body.
const day = 86400000
const weights = {view:1,expand:3,like:5,search:6,save:8,obtain:10,more:14,skip:-15,less:-12}
export function recentSignals(rows,now=Date.now()){
    if(!Array.isArray(rows))return []
    return rows.slice(-500).filter(r=>r && Object.hasOwn(weights,r.kind) &&
        Number.isSafeInteger(r.at) && r.at<=now && now-r.at<30*day)
}

export function recordSignal(rows,p,kind,{index,remove=false,now=Date.now()}={}){
    const recent=recentSignals(rows,now)
    const match=r=>kind==='less' ? r.kind===kind && r.author===p.a :
        r.id===p.id && (r.kind===kind && (kind!=='search'||r.index===index) ||
        ['more','skip'].includes(kind) && ['more','skip'].includes(r.kind))
    const old=recent.find(match)
    if(!remove && old && now-old.at<day && old.created===p.created && old.kind===kind)return recent
    const next=recent.filter(r=>!match(r))
    if(!remove)next.push({id:p.id,created:p.created,author:p.a,kind,index,at:now,version:p.version})
    return next.slice(-500)
}

export function interests(visible,rows,now=Date.now()){
    const preferred=new Set(),strong=new Set(),anchors=new Map()
    const posts=new Map(visible.map(p=>[p.id,p]))
    const tags=new Map(),authors=new Map(),seen=new Set(),skipped=new Set()
    const active=recentSignals(rows,now).filter(r=>{
        const p=posts.get(r.id)
        return p && r.created===p.created && r.author===p.a && r.version===p.version
    })
    for(const r of active){
        if(r.kind==='skip')skipped.add(r.id)
        if(r.kind==='less')authors.set(r.author,0)
    }
    for(const r of active){
        const p=posts.get(r.id)
        const weight=weights[r.kind]*2**((r.at-now)/(7*day))
        if(r.kind==='less'){authors.set(p.a,weight);continue}
        if(skipped.has(p.id)&&r.kind!=='skip')continue
        if(r.kind==='more')preferred.add(p.id)
        if(['view','expand','like','save','obtain'].includes(r.kind))seen.add(p.id)
        if(['save','obtain'].includes(r.kind))strong.add(p.id)
        if(!p.group&&!authors.has(p.a)&&['like','save'].includes(r.kind))anchors.set(p.id,Math.max(anchors.get(p.id)||0,weight))
        for(const tag of r.kind==='search'?[p.tags[r.index]]:new Set(p.tags)){
            if(typeof tag==='string')tags.set(tag,(tags.get(tag)||0)+weight)
        }
    }
    return {tags,authors,seen,skipped,strong,anchors,preferred}
}

// Each 20 slots target 7 interest, 5 shared, 3 adjacent, 2 fresh, 2 popular and 1 discovery.
const fallback=['direct','related','direct','hot','new','direct','related','direct','hot','direct',
    'discover','direct','related','direct','new','direct','related','direct','hot','direct']
const lanes=['direct','peer','related','hot','direct','new','peer','direct','related','direct',
    'discover','peer','direct','new','peer','hot','related','direct','peer','direct']
export function rankFeed(candidates,profile,now=Date.now(),{picks=[],round=0}={}){
    const hot=(a,b)=>b.likes-a.likes
    if(!profile)return [...candidates].sort(hot)
    const {tags,authors,seen,skipped,strong,anchors,preferred}=profile
    const list=candidates.filter(p=>!skipped.has(p.id))
    if(!tags.size&&!authors.size&&!skipped.size&&list.length<8)return [...list].sort(hot)
    const freq=new Map(),neighbors=new Map(),peers=new Map()
    for(const p of list)for(const t of p.tags)freq.set(t,(freq.get(t)||0)+1)
    const strength=t=>(tags.get(t)||0)/Math.sqrt(freq.get(t)||1)
    for(const p of list){
        const best=Math.max(0,...p.tags.map(strength))
        if(best>0 && !authors.has(p.a))for(const t of p.tags)if(!tags.has(t))
            neighbors.set(t,Math.max(neighbors.get(t)||0,best/Math.sqrt(freq.get(t))))
    }
    for(const [id,related] of picks){
        const weight=anchors.get(id)
        if(!weight)continue
        related.forEach((other,i)=>peers.set(other,(peers.get(other)||0)+weight/(1+i*0.18)))
    }
    // One small, reproducible perturbation per visit. Reading a card never reshuffles the feed.
    const jitter=id=>{
        let x=Math.imul(id+1,0x9e3779b1)^Math.imul(round+1,0x85ebca6b)
        x=Math.imul(x^(x>>>16),0x7feb352d)
        x=Math.imul(x^(x>>>15),0x846ca68b)
        return ((x^(x>>>16))>>>0)/4294967296
    }
    const scored=list.map(p=>{
        const direct=p.tags.reduce((sum,t)=>sum+strength(t),0)
        const related=Math.max(0,...p.tags.map(t=>neighbors.get(t)||0))
        const penalty=(authors.get(p.a)||0)+Math.min(0,direct)
        const tier=penalty<0?3:strong.has(p.id)?2:seen.has(p.id)?1:0
        return {p,direct,related,peer:p.group?0:peers.get(p.id)||0,penalty,tier,noise:jitter(p.id)}
    })
    const result=[],used=new Set()
    for(const tier of [0,1,2,3]){
        const pool=scored.filter(x=>x.tier===tier)
        if(!pool.length)continue
        const variable=pool.length>=8&&round>0
        const score=(x,k)=>x[k]*(variable?0.81+0.38*x.noise:1)
        const by=k=>(a,b)=>Number(preferred.has(a.p.id))-Number(preferred.has(b.p.id))||score(b,k)-score(a,k)||hot(a.p,b.p)
        const popular=(a,b)=>hot(a.p,b.p)||(variable?b.noise-a.noise:0)
        const queues={
            direct:pool.filter(x=>x.direct>0).sort(by('direct')),
            peer:pool.filter(x=>x.peer>0).sort(by('peer')),
            related:pool.filter(x=>!x.direct&&x.related>0).sort(by('related')),
            hot:[...pool].sort(popular),
            new:[...pool].sort((a,b)=>b.p.created-a.p.created),
            discover:pool.filter(x=>!x.direct&&!x.related&&!x.peer).sort((a,b)=>b.noise-a.noise),
            last:[...pool].sort((a,b)=>b.penalty-a.penalty||popular(a,b))
        }
        for(const [name,q] of Object.entries(queues)){
            // Rotate within the best few matches, never through the entire catalog.
            if(variable&&q.length>2&&name!=='last'&&name!=='discover'){
                const offset=(round-1)%Math.min(4,q.length)
                if(offset)q.unshift(q.splice(offset,1)[0])
            }
            q.reverse()
        }
        function take(name){
            const q=queues[name]
            while(q.length){
                const {p}=q.pop()
                if(!used.has(p.id))return p
            }
        }
        for(let i=0;i<pool.length;i++){
            const lane=(peers.size?lanes:fallback)[i%lanes.length]
            const p=tier===3?take('last'):take(lane)||take('direct')||take('related')||take('hot')
            used.add(p.id)
            result.push(p)
        }
    }
    return result
}
