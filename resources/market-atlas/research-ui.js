'use strict';
(function(root){
  const {escape:esc,number:num,finite,rankLatest}=AtlasCharts;
  const pct=v=>finite(v)?num(v)+'%':'—';
  const wins=v=>finite(v)?v+' / 20':'—';
  const diff=(x,y)=>finite(x)&&finite(y)?x-y:null;
  function option(value,label,selected){
    return `<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`;
  }
  function extent(values){
    let lo=0,hi=0;
    for(const v of values)if(finite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}
    const margin=Math.max((hi-lo)*.05,.5);return [lo-margin,hi+margin];
  }
  function records(data,meta){
    return data.points.map(([i,value,groupWins,marketWins])=>({...meta.stocks[i],i,value,groupWins,marketWins}));
  }
  // The shared percentage mapping is used by the header and every row.
  const distributionX=(v,domain)=>100*(v-domain[0])/(domain[1]-domain[0]);
  const within=(v,domain)=>finite(v)&&v>=domain[0]&&v<=domain[1];
  const at=(v,domain)=>'left:'+distributionX(v,domain)+'%';
  function distributionTicks(domain){
    return AtlasCharts.ticks(domain[0],domain[1],4).filter(v=>within(v,domain));
  }
  function distributionAxis(domain){
    return `<div class="dist-axis" tabindex="0" role="group" aria-label="20日收益共享横轴">${distributionTicks(domain).map(v=>`<span style="${at(v,domain)}">${num(v,1)}%</span>`).join('')}</div>`;
  }
  // Transform one shared domain. The original anchor remains under the pointer,
  // unless the requested view would extend beyond the complete data range.
  function distributionView(view,full,factor,from=.5,to=from){
    if(!finite(factor)||factor<=0)return [...full];
    const total=full[1]-full[0],span=view[1]-view[0];
    const width=Math.max(Math.min(1,total),Math.min(total,span/factor));
    if(width>=total)return [...full];
    const pivot=view[0]+span*from;
    const left=Math.max(full[0],Math.min(full[1]-width,pivot-width*to));
    return [left,left+width];
  }
  function distributionPan(view,full,deltaFraction){
    const total=full[1]-full[0],span=view[1]-view[0];
    if(!finite(deltaFraction)||span>=total-1e-9)return [...full];
    const left=Math.max(full[0],Math.min(full[1]-span,view[0]-deltaFraction*span));
    return [left,left+span];
  }
  function validDistributionDomain(saved,full){
    if(!Array.isArray(saved)||saved.length!==2||!saved.every(finite))return [...full];
    if(saved[0]<full[0]-1e-6||saved[1]>full[1]+1e-6)return [...full];
    const a=Math.max(full[0],saved[0]),b=Math.min(full[1],saved[1]);
    return b-a>=Math.min(1,full[1]-full[0])?[a,b]:[...full];
  }
  function distributionRank(group,pool,sort){
    if(sort==='wins')return group.wins.at(-1);
    if(sort==='excess')return diff(group.sector.at(-1),pool);
    if(sort==='excess5')return group.excess5.at(-1);
    if(sort==='breadth'){const count=group.count.at(-1);return count?group.up.at(-1)/count:null;}
    return 0;
  }
  // Pointer capture is on the stable container for mouse/pen, while touch uses
  // non-passive TouchEvents to lock horizontal pan at 3px without vertical scroll
  // interference or mid-swipe pointercancel, plus natural flick inertia.
  function bindDistributionGestures(body,{getView,getWidth,full,setView,onPoint,pointAt,onSettle,raf=root.requestAnimationFrame||(fn=>setTimeout(()=>fn(performance.now()),16)),caf=root.cancelAnimationFrame||clearTimeout,now=()=>performance.now()}){
    const active=new Map(),hasTouchEvents=typeof body.addEventListener==='function',touchAbort=new AbortController();
    let gesture=null,touchState=null,pending=null,tapTimer=null,inertiaFrame=0;
    const clearTap=()=>{clearTimeout(tapTimer);pending=null;};
    const stopInertia=()=>{if(!inertiaFrame)return false;caf(inertiaFrame);inertiaFrame=0;return true;};
    const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
    const fraction=(x,r)=>clamp((x-r.left)/Math.max(1,r.width),0,1);
    const coord=e=>({x:e.clientX,y:e.clientY});
    const canPan=()=>{const v=getView();return v[1]-v[0]<full[1]-full[0]-1e-9;};
    function targetCell(target,x){
      const direct=target?.closest?.('.dist-plot,.dist-axis,.structure-rows .sr-dist');
      if(direct)return direct;
      const row=target?.closest?.('.structure-row'),sr=row?.querySelector?.('.sr-dist');
      if(!sr)return null;
      const r=sr.getBoundingClientRect();
      return r.width>0&&x>=r.left&&x<=(r.right??r.left+r.width)?sr:null;
    }
    const resolveId=(target,p,type)=>pointAt?pointAt(target,p,type):target?.closest?.('[data-point-id]')?.dataset.pointId;
    const transform=(view,factor,from,to)=>setView(distributionView(view,full,factor,from,to));
    const reset=()=>{stopInertia();clearTap();setView([...full]);};
    function startInertia(samples){
      if(!samples||samples.length<2||!canPan())return false;
      const last=samples.at(-1);if(now()-last.t>65)return false;
      let first=samples[0];for(let i=samples.length-2;i>=0;i--)if(last.t-samples[i].t<=90)first=samples[i];
      const dt=last.t-first.t;if(dt<8)return false;
      let velocity=clamp((last.x-first.x)/dt,-4.5,4.5);if(Math.abs(velocity)<=.14)return false;
      let prev=last.t;
      const step=ts=>{
        const elapsed=Math.min(48,Math.max(1,ts-prev));prev=ts;
        const decay=Math.pow(.92,elapsed/16.667),movePx=velocity*elapsed*(1+decay)*.5;
        velocity*=decay;
        const w=Math.max(1,(getWidth&&getWidth())||1),before=getView(),next=distributionPan(before,full,movePx/w);
        if(next[0]!==before[0]||next[1]!==before[1])setView(next);
        if(Math.abs(velocity)<.02||Math.abs(next[0]-before[0])<1e-7||body.isConnected===false){inertiaFrame=0;onSettle?.();return;}
        inertiaFrame=raf(step);
      };
      inertiaFrame=raf(step);return true;
    }
    function queueTap(p,type,id){
      const previous=pending,radius=type==='touch'?24:8,delay=type==='touch'?280:450;
      if(previous&&previous.type===type&&previous.id===id&&Math.hypot(p.x-previous.x,p.y-previous.y)<radius){reset();return;}
      if(previous)clearTap();
      if(id!=null&&body.isConnected!==false)onPoint(id);
      pending={...p,type,id};tapTimer=setTimeout(clearTap,delay);
    }
    function pinch(){
      const [a,b]=active.values();return {x:(a.x+b.x)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
    }
    function beginPinch(){
      stopInertia();clearTap();const p=pinch();
      gesture={...gesture,mode:'pinch',view:[...getView()],anchor:fraction(p.x,gesture.rect),distance:p.d,moved:true};
    }
    if(hasTouchEvents){
      const signal=touchAbort.signal,pinchPair=touches=>{const [a,b]=touches;return {x:(a.clientX+b.clientX)/2,d:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))};};
      body.addEventListener('touchstart',e=>{
        if(e.touches.length===2){
          const [a,b]=e.touches,target=touchState?.target||targetCell(e.target,a.clientX)||targetCell(typeof document!=='undefined'?document.elementFromPoint?.(b.clientX,b.clientY):null,b.clientX);
          if(!target)return;
          stopInertia();clearTap();body.classList.remove('dist-dragging');
          if(e.cancelable)e.preventDefault();
          const rect=target.getBoundingClientRect(),center=pinchPair(e.touches);
          touchState={mode:'pinch',target,rect,view:[...getView()],anchor:fraction(center.x,rect),distance:center.d,moved:true};
          return;
        }
        if(e.touches.length!==1)return;
        const t=e.touches[0],p=coord(t),target=targetCell(e.target,p.x);
        if(!target){touchState=null;return;}
        const wasGliding=stopInertia();if(wasGliding)clearTap();
        touchState={mode:'single',target,start:p,last:p,width:(getWidth&&getWidth())||0,lock:'',moved:wasGliding,samples:[]};
      },{passive:false,signal});
      body.addEventListener('touchmove',e=>{
        if(!touchState)return;
        if(touchState.mode==='pinch'&&e.touches.length===2){
          if(e.cancelable)e.preventDefault();
          const center=pinchPair(e.touches);
          transform(touchState.view,center.d/touchState.distance,touchState.anchor,fraction(center.x,touchState.rect));
          return;
        }
        if(touchState.mode!=='single'||e.touches.length!==1)return;
        const p=coord(e.touches[0]),dx=p.x-touchState.start.x,dy=p.y-touchState.start.y,t=now();
        if(!touchState.lock){
          if(Math.hypot(dx,dy)<3)return;
          if(canPan()&&Math.abs(dx)>Math.abs(dy)*.75){
            touchState.lock='x';touchState.moved=true;clearTap();
            body.classList.add('dist-dragging');
            touchState.last={x:touchState.start.x+Math.sign(dx)*Math.min(Math.abs(dx),3),y:p.y};
            touchState.samples=[{x:touchState.last.x,t}];
          }else{
            touchState.lock='y';touchState.moved=true;clearTap();return;
          }
        }
        if(touchState.lock!=='x')return;
        if(e.cancelable)e.preventDefault();
        const w=Math.max(1,(getWidth&&getWidth())||touchState.width||(touchState.width=touchState.target.getBoundingClientRect().width));
        const delta=(p.x-touchState.last.x)/w;
        touchState.last=p;
        touchState.samples.push({x:p.x,t});
        while(touchState.samples.length>6&&t-touchState.samples[0].t>90)touchState.samples.shift();
        if(delta)setView(distributionPan(getView(),full,delta));
      },{passive:false,signal});
      body.addEventListener('touchend',e=>{
        if(!touchState)return;
        if(touchState.mode==='pinch'){
          if(e.touches.length){touchState={mode:'ended',moved:true};return;}
          touchState=null;onSettle?.();return;
        }
        if(e.touches.length)return;
        const finished=touchState;touchState=null;body.classList.remove('dist-dragging');
        if(finished.mode==='single'){
          if(!finished.moved)queueTap(finished.last,'touch',resolveId(finished.target,finished.last,'touch'));
          else if(finished.lock!=='x'||!startInertia(finished.samples))onSettle?.();
        }
      },{signal});
      body.addEventListener('touchcancel',()=>{stopInertia();clearTap();touchState=null;body.classList.remove('dist-dragging');onSettle?.();},{signal});
    }
    body.onpointerdown=e=>{
      if(hasTouchEvents&&e.pointerType==='touch')return;
      const p=coord(e),target=targetCell(e.target,p.x);if(!target||e.button!==0||active.size>=2)return;
      target.closest?.('.dist-axis')?.classList.add('pointer-focused');
      if(active.size&&e.pointerType!=='touch')return;
      stopInertia();
      active.set(e.pointerId,p);
      body.setPointerCapture(e.pointerId);
      if(active.size===2){beginPinch();return;}
      const rect=target.getBoundingClientRect();
      gesture={mode:'single',type:e.pointerType,target,rect,view:[...getView()],start:p,last:p,anchor:fraction(p.x,rect),moved:false,panning:false};
    };
    body.onpointermove=e=>{
      if(hasTouchEvents&&e.pointerType==='touch')return;
      if(!active.has(e.pointerId)||!gesture)return;
      const p=coord(e);active.set(e.pointerId,p);
      if(gesture.mode==='pinch'&&active.size===2){
        const center=pinch();transform(gesture.view,center.d/gesture.distance,gesture.anchor,fraction(center.x,gesture.rect));return;
      }
      if(gesture.mode!=='single')return;
      const dx=p.x-gesture.start.x,dy=p.y-gesture.start.y,threshold=gesture.type==='touch'?4:2.5;
      if(!gesture.moved&&Math.hypot(dx,dy)>threshold){gesture.moved=true;clearTap();}
      if(!gesture.moved)return;
      if(!gesture.panning){
        if(gesture.type==='touch'&&Math.abs(dx)<=Math.abs(dy))return;
        gesture.panning=true;
        gesture.last={x:gesture.start.x+Math.sign(dx)*Math.min(Math.abs(dx),threshold),y:gesture.start.y};
      }
      const delta=(p.x-gesture.last.x)/Math.max(1,(getWidth&&getWidth())||gesture.rect.width);
      gesture.last=p;
      const current=getView();
      if(current[1]-current[0]<full[1]-full[0]-1e-9)body.classList.add('dist-dragging');
      setView(distributionPan(current,full,delta));
    };
    const end=(e,cancel=false)=>{
      if(hasTouchEvents&&e.pointerType==='touch')return;
      if(!active.has(e.pointerId))return;
      active.delete(e.pointerId);
      if(body.hasPointerCapture(e.pointerId))body.releasePointerCapture(e.pointerId);
      if(!gesture)return;
      if(cancel){clearTap();gesture.moved=true;}
      if(active.size){gesture.mode='ended';return;}
      const finished=gesture;gesture=null;body.classList.remove('dist-dragging');
      if(!cancel&&finished.mode==='single'&&!finished.moved){const p=coord(e);queueTap(p,finished.type,resolveId(finished.target,p,finished.type));}
      else if(finished.panning)onSettle?.();
    };
    body.onpointerup=e=>end(e);
    body.onpointercancel=e=>end(e,true);
    body.onlostpointercapture=e=>end(e,true);
    // Only the actual plotting surfaces need a non-passive wheel listener.
    // The rest of the table can scroll natively without waiting for this handler.
    const wheel=e=>{
      const target=e.currentTarget;
      if(!e.ctrlKey||!e.deltaY)return;
      e.preventDefault();stopInertia();clearTap();
      const rect=target.getBoundingClientRect(),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?Math.max(1,rect.width):1);
      const anchor=fraction(e.clientX,rect);
      transform(getView(),Math.exp(clamp(-delta*.002,-2,2)),anchor,anchor);
    };
    const attachWheel=target=>target.addEventListener('wheel',wheel,{passive:false});
    body.ondblclick=e=>{if(targetCell(e.target,e.clientX)){e.preventDefault();reset();}};
    body.onkeydown=e=>{
      const axis=e.target.closest('.dist-axis');if(!axis)return;
      axis.classList.remove('pointer-focused');
      const key=e.key;if(!['+','=','-','0','ArrowLeft','ArrowRight'].includes(key))return;
      e.preventDefault();stopInertia();clearTap();
      if(key==='0'){reset();return;}
      const view=getView();
      if(key==='ArrowLeft'||key==='ArrowRight')transform(view,1,.5,key==='ArrowLeft'?.7:.3);
      else transform(view,key==='-'?1/1.6:1.6,.5,.5);
    };
    function cancel(){stopInertia();clearTap();touchState=null;for(const id of active.keys()){active.delete(id);if(body.hasPointerCapture(id))body.releasePointerCapture(id);}gesture=null;body.classList.remove('dist-dragging');}
    return {attachWheel,isGliding:()=>!!inertiaFrame,cancel,destroy(){cancel();touchAbort.abort();}};
  }
  function heatAxis(dates){
    const n=dates.length,indices=[...new Set([0,Math.round((n-1)/3),Math.round((n-1)*2/3),n-1])];
    return `<div class="heat-axis">${indices.map((i,j)=>`<span class="${j===0?'first':j===indices.length-1?'last':''}" style="left:${100*(i+.5)/n}%">${dates[i].slice(5)}</span>`).join('')}</div>`;
  }
  function distribution(group){
    return `<canvas class="dist-plot" role="img" aria-label="${esc(group.name)} 20日成分股收益分布"></canvas><span class="dist-hover-marker" hidden aria-hidden="true"></span><span class="dist-selected-marker" hidden aria-hidden="true"></span>`;
  }
  // Both overlays use the same return mapping as the canvas and update without repainting it.
  function placeDistributionMarker(marker,point,domain){
    const visible=!!point&&!!domain&&within(point.value,domain);
    marker.hidden=!visible;
    if(visible)marker.style.left=distributionX(point.value,domain)+'%';
  }
  function syncDistributionSelection(entry,selected,domain){
    const chosen=selected?.industry===entry.group.name;
    entry.row.classList.toggle('dist-row-selected',chosen);
    placeDistributionMarker(entry.marker,chosen?selected:null,domain);
  }
  function lowerBound(sorted,target){
    let lo=0,hi=sorted.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(sorted[mid]<target)lo=mid+1;else hi=mid;}
    return lo;
  }
  function paintDistribution(ctx,width,height,points,group,market,domain,ticks,colors,sortedValues=null){
    const X=v=>distributionX(v,domain)*width/100;
    const guide=(v,color,lineWidth,alpha=1,dash=[],top=0,bottom=height)=>{
      if(!within(v,domain))return;
      ctx.strokeStyle=color;ctx.lineWidth=lineWidth;ctx.globalAlpha=alpha;ctx.setLineDash(dash);
      ctx.beginPath();ctx.moveTo(X(v),top);ctx.lineTo(X(v),bottom);ctx.stroke();
    };
    ctx.clearRect(0,0,width,height);
    if(ticks.length){
      ctx.strokeStyle=colors.muted;ctx.lineWidth=1;ctx.globalAlpha=.13;ctx.setLineDash([]);
      ctx.beginPath();for(const v of ticks)if(within(v,domain)){const x=X(v);ctx.moveTo(x,0);ctx.lineTo(x,height);}ctx.stroke();
    }
    guide(0,colors.muted,1,.65,[4,3]);
    guide(market,colors.teal,1.5,1,[1.5,2.5]);
    ctx.setLineDash([]);ctx.globalAlpha=.55;ctx.fillStyle=colors.range||colors.blue;
    const lo=group.p10.at(-1),hi=group.p90.at(-1);
    if(finite(lo)&&finite(hi)){
      const a=Math.max(lo,domain[0]),b=Math.min(hi,domain[1]);
      if(a<b){const x=X(a),w=X(b)-x;ctx.beginPath();ctx.roundRect(x,15,w,4,Math.min(2,w/2));ctx.fill();}
    }
    const ringCenters=distributionOverlapCenters(points,domain,width,2.2,5.5,sortedValues);
    if(ringCenters.length){
      ctx.strokeStyle=colors.slate;ctx.lineWidth=1;ctx.globalAlpha=.52;
      ctx.beginPath();for(const cx of ringCenters){ctx.moveTo(cx+4.3,17);ctx.arc(cx,17,4.3,0,Math.PI*2);}ctx.stroke();
    }
    ctx.fillStyle=colors.slate;ctx.globalAlpha=.8;
    // Batch disjoint circles into one fill call; flush only when circles overlap so stacked alpha stays exact.
    if(sortedValues){
      let open=false,prevX=-Infinity,samePixel=0;
      for(let i=lowerBound(sortedValues,domain[0]);i<sortedValues.length;i++){
        const v=sortedValues[i];if(v>domain[1])break;
        const cx=X(v),gap=cx-prevX;
        if(gap<.1){if(++samePixel>4)continue;}else samePixel=1;
        if(open&&gap<4.45){ctx.fill();open=false;}
        if(!open){ctx.beginPath();open=true;}
        ctx.moveTo(cx+2.2,17);ctx.arc(cx,17,2.2,0,Math.PI*2);
        prevX=cx;
      }
      if(open)ctx.fill();
    }else{
      for(const p of points)if(within(p.value,domain)){ctx.beginPath();ctx.arc(X(p.value),17,2.2,0,Math.PI*2);ctx.fill();}
    }
    guide(group.median.at(-1),colors.main,2.5,1,[],11,23);
    const sector=group.sector.at(-1);
    if(within(sector,domain)){const x=X(sector),r=3*Math.SQRT2;ctx.fillStyle=colors.gold;ctx.globalAlpha=1;ctx.beginPath();ctx.moveTo(x,4-r);ctx.lineTo(x+r,4);ctx.lineTo(x,4+r);ctx.lineTo(x-r,4);ctx.closePath();ctx.fill();}
    ctx.globalAlpha=1;ctx.setLineDash([]);
  }
  // Points share a single horizontal line. Use a generous horizontal
  // snap radius and the entire plotting row as the vertical target, rather
  // than requiring the pointer to land on a tiny painted circle.
  function distributionHit(points,domain,width,x,y,radius=12){
    if(!width||x<0||x>width||y<0||y>28)return null;
    let result=null,best=radius;
    for(const p of points){if(!within(p.value,domain))continue;const d=Math.abs(distributionX(p.value,domain)*width/100-x);if(d<=best){best=d;result=p;}}
    return result;
  }
  function resolveClusterHover(cluster,hit,selectedCode){
    if(!hit)return null;
    return (selectedCode&&cluster.find(p=>p.code===selectedCode))||hit;
  }
  function resolveClusterTap(cluster,hit,selectedCode){
    if(!hit)return null;
    const index=selectedCode?cluster.findIndex(p=>p.code===selectedCode):-1;
    return index>=0&&cluster.length>1?cluster[(index+1)%cluster.length]:hit;
  }
  function distributionCluster(points,domain,width,hit,tol=3){
    if(!hit||!width)return hit?[hit]:[];
    const hx=distributionX(hit.value,domain)*width/100;
    return points.filter(p=>within(p.value,domain)&&Math.abs(distributionX(p.value,domain)*width/100-hx)<=tol);
  }
  function distributionOverlapCenters(points,domain,width,tol=2.2,clearance=5.5,sortedValues=null){
    if(!width)return [];
    const xs=[];
    if(sortedValues){for(let i=lowerBound(sortedValues,domain[0]);i<sortedValues.length;i++){const v=sortedValues[i];if(v>domain[1])break;xs.push(distributionX(v,domain)*width/100);}}
    else{for(const p of points)if(within(p.value,domain))xs.push(distributionX(p.value,domain)*width/100);xs.sort((a,b)=>a-b);}
    const centers=[];
    for(let i=0;i<xs.length;){
      let j=i+1;
      while(j<xs.length&&xs[j]-xs[i]<=tol)j++;
      if(j-i>1&&(i===0||xs[i]-xs[i-1]>clearance)&&(j===xs.length||xs[j]-xs[j-1]>clearance))centers.push((xs[i]+xs[j-1])/2);
      i=j;
    }
    return centers;
  }
  function scatterCluster(painted,hit,tol=3.5){
    if(!hit)return [];
    return painted.filter(d=>Math.hypot(d.x-hit.x,d.y-hit.y)<=tol).map(d=>d.p);
  }
  function scatterOverlapCenters(painted,tol=3,clearance=8){
    if(painted.length>256)return [];
    const used=new Uint8Array(painted.length),centers=[];
    for(let i=0;i<painted.length;i++){
      if(used[i])continue;
      const group=[i];used[i]=1;
      for(let j=i+1;j<painted.length;j++)if(!used[j]&&Math.hypot(painted[j].x-painted[i].x,painted[j].y-painted[i].y)<=tol){used[j]=1;group.push(j);}
      if(group.length<2)continue;
      const cx=group.reduce((s,k)=>s+painted[k].x,0)/group.length,cy=group.reduce((s,k)=>s+painted[k].y,0)/group.length;
      if(painted.every((d,k)=>group.includes(k)||Math.hypot(d.x-cx,d.y-cy)>=clearance))centers.push({x:cx,y:cy});
    }
    return centers;
  }
  function paintHeat(canvas,values,colors){
    canvas.width=values.length;canvas.height=1;
    const ctx=canvas.getContext('2d');
    values.forEach((v,i)=>{
      ctx.fillStyle=finite(v)?v>=0?colors.rise:colors.fall:colors.missing;
      ctx.globalAlpha=finite(v)?Math.min(1,Math.abs(v)/18)*.8+.08:1;
      ctx.fillRect(i,0,1,1);
    });
  }
  function market(host,options){
    const {state:s,data,graph,openIndustry,persist}=options,{summary}=data;
    const points=records(data,s.meta),byGroup=new Map(summary.groups.map(g=>[g.name,[]]));
    for(const p of points)byGroup.get(p.industry)?.push(p);
    const pool=summary.pool.at(-1);
    host.innerHTML=`<div class="structure-toolbar"><label>范围 <select data-scope>${option('industry','行业结构',s.structureScope)}${option('stocks','全池个股',s.structureScope)}</select></label><span data-scope-controls></span></div><div id="marketParticipation"></div><div id="structureBody"></div>`;
    graph('marketParticipation',{dates:summary.dates,series:[{id:'up',name:'当日上涨比例',values:s.market.pool.up,color:'var(--plot-blue)'}],unit:'%',domain:[0,100],label:'股票池上涨比例',compact:true,pinObservation:true});
    const controls=host.querySelector('[data-scope-controls]'),body=host.querySelector('#structureBody');
    const fullDomain=extent(points.map(p=>p.value).concat(summary.groups.map(g=>g.sector.at(-1)),pool));
    let domain=validDistributionDomain(s.distributionDomain,fullDomain);
    const zoomed=()=>Math.abs(domain[0]-fullDomain[0])>1e-9||Math.abs(domain[1]-fullDomain[1])>1e-9;
    const groupByName=new Map(summary.groups.map(g=>[g.name,g]));
    const colorTokens={muted:'--muted',teal:'--plot-teal',blue:'--plot-blue',range:'--plot-range',slate:'--plot-slate',main:'--plot-main',gold:'--plot-gold'};
    const pointById=new Map(points.map(p=>[String(p.i),p]));
    let frame=0,rows=null,entries=[],width=0,rowsHeight=0,dpr=1,colors=null,paintedDomain=null,paintedTicks=[],revision=0,observer=null,scatterCleanup=null;
    let selectedPoint=null,hoveredEntry=null,selectedHeat='',lastBadge='';
    const entryByName=new Map();
    const selectionAbort=new AbortController();
    function overlapBadge(point){
      const entry=point&&entryByName.get(point.industry),activeDomain=paintedDomain||domain;
      if(!entry||!width||!activeDomain)return '';
      const cluster=distributionCluster(entry.points,activeDomain,width,point);
      return cluster.length>1?`　<span class="overlap-note">${cluster.indexOf(point)+1}/${cluster.length} · 再点切换</span>`:'';
    }
    function renderStructureReadout(){
      const read=body.querySelector('.structure-selection');if(!read)return;
      const point=hoveredEntry?.hover||selectedPoint;
      const locked=point===selectedPoint;
      read.classList.toggle('is-preview',!!point&&!locked);
      read.setAttribute('aria-live',point&&!locked?'off':'polite');
      if(!point){lastBadge='';read.textContent=selectedHeat;return;}
      lastBadge=overlapBadge(point);
      read.innerHTML=`<span>${pointRead(point,summary)}${lastBadge}</span><button class="point-open"${locked?'':' disabled'}>查看日线 ↗</button>`;
      if(locked)read.querySelector('.point-open').onclick=()=>options.openStock(point.code);
    }
    function setHoveredPoint(entry,point=null){
      const next=point?entry:null;
      if(hoveredEntry===next&&(next?.hover??null)===point)return false;
      for(const item of new Set([hoveredEntry,next])){
        if(!item)continue;
        item.hover=item===next?point:null;
        item.canvas.style.cursor=item.hover?'pointer':'';
        placeDistributionMarker(item.hoverMarker,item.hover,paintedDomain);
      }
      hoveredEntry=next;
      return true;
    }
    function selectPoint(p,scroll=false){
      const read=body.querySelector('.structure-selection');if(!p||!read)return;
      body.querySelector('.structure-heat-marker')?.remove();
      selectedHeat='';
      setHoveredPoint(null);
      const previous=selectedPoint;selectedPoint=p;s.structurePoint=p.code;persist();
      // Commit the visible selection synchronously; do not wait for a
      // Canvas refresh, scroll event, or hover event on a touch device.
      for(const name of new Set([previous?.industry,p.industry])){
        const entry=entryByName.get(name);if(entry)syncDistributionSelection(entry,selectedPoint,paintedDomain||domain);
      }
      renderStructureReadout();
      // The selection readout is below the list; do not scroll the touched plot away.
      if(scroll&&matchMedia('(hover:hover) and (pointer:fine)').matches)read.scrollIntoView({block:'nearest'});
    }
    function clearStructureSelection(){
      const previous=selectedPoint,changed=!!(previous||s.structurePoint);
      selectedPoint=null;s.structurePoint='';selectedHeat='';
      const entry=entryByName.get(previous?.industry);if(entry)syncDistributionSelection(entry,null,paintedDomain||domain);
      body.querySelector('.structure-heat-marker')?.remove();
      setHoveredPoint(null);
      renderStructureReadout();
      if(changed)persist();
    }
    // Use a completed click/tap rather than a touch start, so page scrolling
    // does not inadvertently discard the selected stock.
    document.addEventListener('click',e=>{
      if(s.structureScope!=='industry'||!body.isConnected)return;
      // Pointer capture can retarget the synthesized click to the container.
      // Hit-test its actual screen position before deciding it was outside.
      const target=(e.detail>0?document.elementFromPoint(e.clientX,e.clientY):null)||e.target;
      if(body.contains(target)&&target.closest('.dist-plot,.dist-axis,.sr-dist,.structure-heat,.structure-selection'))return;
      gestures.cancel();clearStructureSelection();
    },{capture:true,signal:selectionAbort.signal});
    function requestPaint(){if(!frame)frame=requestAnimationFrame(refreshDistribution);}
    function paintEntry(entry){
      if(!width||entry.revision===revision||!paintedDomain)return;
      const {canvas}=entry,pw=Math.max(1,Math.round(width*dpr)),ph=Math.round(28*dpr);
      if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
      const ctx=entry.ctx||(entry.ctx=canvas.getContext('2d'));
      ctx.setTransform(pw/width,0,0,ph/28,0,0);
      paintDistribution(ctx,width,28,entry.points,entry.group,pool,paintedDomain,paintedTicks,colors,entry.sortedValues);
      entry.revision=revision;
    }
    function measureDistribution(){
      if(!body.isConnected||!rows)return;
      const axis=rows.querySelector('.dist-axis'),next=axis?.clientWidth||0,ratio=Math.min(window.devicePixelRatio||1,2);
      rowsHeight=rows.clientHeight;
      // Read layout before drawing; all rows have one shared grid column.
      for(const entry of entries){entry.top=entry.row.offsetTop;entry.bottom=entry.top+entry.row.offsetHeight;}
      if(next!==width||ratio!==dpr){width=next;dpr=ratio;revision++;}
      requestPaint();
    }
    function refreshDistribution(){
      frame=0;if(!body.isConnected||s.structureScope!=='industry'||!rows||!width)return;
      // Read scroll geometry before any DOM mutation to avoid forced synchronous reflow.
      const scrollTop=rows.scrollTop,viewHeight=rowsHeight||rows.clientHeight;
      const axis=rows.querySelector('.dist-axis');
      if(!paintedDomain||paintedDomain[0]!==domain[0]||paintedDomain[1]!==domain[1]){
        paintedDomain=[...domain];paintedTicks=distributionTicks(paintedDomain);revision++;
        const isZoomed=zoomed();
        if(rows.classList.contains('is-zoomed')!==isZoomed)rows.classList.toggle('is-zoomed',isZoomed);
        const chosen=entryByName.get(selectedPoint?.industry);if(chosen)syncDistributionSelection(chosen,selectedPoint,paintedDomain);
        const activePoint=hoveredEntry?.hover||selectedPoint;
        if(activePoint&&overlapBadge(activePoint)!==lastBadge)renderStructureReadout();
        const title=rows.querySelector('.structure-columns .sr-dist .structure-col-title'),label='20日个股收益分布（%）'+(isZoomed?' · 缩放中':'');
        if(title.textContent!==label)title.textContent=label;
        // Reuse tick span nodes directly without HTML parsing during continuous pan.
        while(axis.children.length>paintedTicks.length)axis.lastElementChild.remove();
        while(axis.children.length<paintedTicks.length)axis.append(document.createElement('span'));
        for(let i=0;i<paintedTicks.length;i++){
          const tick=axis.children[i],v=paintedTicks[i],text=num(v,1)+'%';
          if(tick.textContent!==text)tick.textContent=text;
          tick.style.left=distributionX(v,domain)+'%';
        }
      }
      const activePan=body.classList.contains('dist-dragging')||gestures.isGliding();
      const pad=activePan?16:96,top=scrollTop-pad,bottom=scrollTop+viewHeight+pad;
      // Render visible rows tightly during active swipes; overscan catches up on settle/scroll.
      for(const entry of entries)if(entry.bottom>=top&&entry.top<=bottom)paintEntry(entry);
    }
    function locate(target,p,type){
      const canvas=target?._distributionEntry?target:target?.querySelector?.('canvas');
      const entry=canvas?._distributionEntry;
      if(!entry||!paintedDomain)return null;
      const r=canvas.getBoundingClientRect(),rawY=p.y-r.top;
      const y=type==='touch'&&rawY>=-4&&rawY<=32?Math.max(0,Math.min(28,rawY)):rawY;
      return distributionHit(entry.points,paintedDomain,r.width,p.x-r.left,y,type==='touch'?18:12);
    }
    const gestures=bindDistributionGestures(body,{getView:()=>domain,getWidth:()=>width,full:fullDomain,onSettle:requestPaint,setView:next=>{
      if(next[0]===domain[0]&&next[1]===domain[1])return;
      domain=next;
      s.distributionDomain=zoomed()?[...domain]:null;
      if(setHoveredPoint(null))renderStructureReadout();
      const hadFrame=!!frame;
      requestPaint();
      if(!hadFrame)persist();
    },pointAt:(target,p,type)=>locate(target,p,type)?.i,onPoint:id=>{
      const hit=pointById.get(String(id));if(!hit)return;
      const entry=entryByName.get(hit.industry);
      const cluster=entry&&paintedDomain?distributionCluster(entry.points,paintedDomain,width,hit):[hit];
      selectPoint(resolveClusterTap(cluster,hit,selectedPoint?.industry===hit.industry?selectedPoint.code:''),true);
    }});
    function setupDistribution(){
      rows=body.querySelector('.structure-rows');if(!rows)return;
      const style=getComputedStyle(host);colors=Object.fromEntries(Object.entries(colorTokens).map(([key,token])=>[key,style.getPropertyValue(token).trim()]));
      entries=[...rows.querySelectorAll('[data-dist-group]')].map(el=>{
        const name=el.dataset.distGroup,canvas=el.querySelector('canvas'),pts=byGroup.get(name)||[],sortedValues=pts.map(p=>p.value).filter(finite).sort((a,b)=>a-b),entry={canvas,ctx:canvas.getContext('2d'),marker:el.querySelector('.dist-selected-marker'),hoverMarker:el.querySelector('.dist-hover-marker'),row:el.parentElement,group:groupByName.get(name),points:pts,sortedValues,revision:-1,hover:null};
        canvas._distributionEntry=entry;gestures.attachWheel(canvas);
        canvas.onpointerenter=canvas.onpointermove=e=>{
          if(e.buttons||e.pointerType==='touch')return;
          const hit=locate(canvas,{x:e.clientX,y:e.clientY},e.pointerType);
          const cluster=hit?distributionCluster(entry.points,paintedDomain,canvas.clientWidth||width,hit):[];
          const p=resolveClusterHover(cluster,hit,selectedPoint?.industry===entry.group.name?selectedPoint.code:'');
          if(setHoveredPoint(entry,p))renderStructureReadout();
        };
        canvas.onpointerleave=()=>{if(hoveredEntry===entry&&setHoveredPoint(null))renderStructureReadout();};
        return entry;
      });
      for(const entry of entries)entryByName.set(entry.group.name,entry);
      const axis=rows.querySelector('.dist-axis');
      gestures.attachWheel(axis);
      axis.onblur=()=>axis.classList.remove('pointer-focused');
      rows.addEventListener('scroll',requestPaint,{passive:true});
      observer=new ResizeObserver(measureDistribution);observer.observe(rows);
      paintedDomain=null;revision++;measureDistribution();
    }
    function disposeDistribution(){
      scatterCleanup?.();scatterCleanup=null;gestures.cancel();if(frame){cancelAnimationFrame(frame);frame=0;}
      observer?.disconnect();observer=null;rows=null;rowsHeight=0;entries=[];entryByName.clear();paintedDomain=null;
      hoveredEntry=null;selectedHeat='';lastBadge='';
    }
    function draw(){
      const scroll=body.querySelector('.structure-rows')?.scrollTop||0;disposeDistribution();body.dataset.mobileMode=s.structureMobile;
      if(s.structureScope==='stocks'){
        controls.innerHTML=`<label><input type="checkbox" data-weak ${s.weakOnly?'checked':''}> 仅行业20日落后于池</label>`;
        controls.querySelector('input').onchange=e=>{s.weakOnly=e.target.checked;s.pointBrush=null;persist();draw();};
        const weak=new Set(summary.groups.filter(g=>finite(g.sector.at(-1))&&finite(pool)&&g.sector.at(-1)<pool).map(g=>g.name));
        scatterCleanup=scatter(body,s.weakOnly?points.filter(p=>weak.has(p.industry)):points,options);
        return;
      }
      controls.innerHTML=`<label>行序 <select data-sort>${option('wins','20日领先天数',s.structureSort)}${option('excess5','5日超额收益',s.structureSort)}${option('excess','20日超额收益',s.structureSort)}${option('breadth','20日上涨占比',s.structureSort)}${option('name','行业名称',s.structureSort)}</select></label>`;
      controls.querySelector('select').onchange=e=>{s.structureSort=e.target.value;persist();draw();};
      const known=new Set(s.market.sectors.filter(g=>g.series.price_count.some(n=>n>0)).map(g=>g.name));
      const groups=rankLatest(summary.groups.filter(g=>known.has(g.name)),g=>distributionRank(g,pool,s.structureSort));
      body.innerHTML=`<div class="structure-mode"><button data-mobile="dist" aria-pressed="${s.structureMobile!=='heat'}">成分分布</button><button data-mobile="heat" aria-pressed="${s.structureMobile==='heat'}">强弱历史</button></div>
        <div class="structure-legend structure-legend-inline">
          <span class="sr-heat heat-legend"><i class="heat-key"></i> 落后 / 领先</span>
          <span class="sr-dist dist-legend"><span><i class="legend-point"></i>个股</span><span><i class="legend-range"></i>中间约80%</span><span><i class="legend-median"></i>中位数</span><span><i class="legend-diamond"></i>行业收益</span><span><i class="legend-market"></i>股票池收益</span><span><i class="legend-zero"></i>零收益</span></span>
          <details class="structure-method"><summary>统计口径</summary><div>5日超额为行业与股票池5日收益之差（百分点）；颜色饱和于 ±18。P10–P90 为第10至90百分位（中间约80%的成分股收益范围）。个股20日累计收益须有21个连续有效收盘价；行业收益仅对同一窗口内这些有效成分股每日等权、逐日复利，无有效样本则留空。股票池参考线、5日超额、20日领先天数仍按每日有效样本计算。上涨占比为正收益家数 / 有效家数。点行业深入、点个股查值；顶部选择观察日。成分分布：普通滚轮上下翻行，Ctrl + 滚轮或双指横向缩放，横向拖动平移，双击复原。20日领先天数统计行业日收益超过股票池日收益的天数；20日超额为同样本行业收益与股票池20日收益之差；各排序均基于当前观察日。</div></details>
        </div>
        <div class="structure-rows${zoomed()?' is-zoomed':''}" data-mobile-mode="${esc(s.structureMobile)}"><div class="structure-row structure-columns"><span>行业</span><div class="sr-heat"><div class="structure-col-title">5日超额收益（百分点）</div>${heatAxis(summary.dates)}</div><div class="sr-dist"><div class="structure-col-title">20日个股收益分布（%）${zoomed()?' · 缩放中':''}</div>
          <span class="dist-wheel-hint" aria-hidden="true"><span class="dist-wheel-scroll">滚轮滚动列表</span><span class="dist-wheel-zoom">Ctrl + 滚轮缩放</span></span>
          ${distributionAxis(domain)}</div><span>20日上涨占比</span></div>${groups.map(g=>{
          return `<div class="structure-row"><button class="structure-name" data-group="${esc(g.name)}" title="${esc(g.name)} · 20日领先 ${wins(g.wins.at(-1))} 天 · 5日超额 ${finite(g.excess5.at(-1))?num(g.excess5.at(-1))+' 个百分点':'—'} · 20日超额 ${finite(diff(g.sector.at(-1),pool))?num(diff(g.sector.at(-1),pool))+' 个百分点':'—'} · 行业 ${pct(g.sector.at(-1))}">${esc(g.name)}</button><div class="sr-heat"><canvas class="structure-heat" data-heat-group="${esc(g.name)}" aria-label="5日超额历史"></canvas></div><div class="sr-dist" data-dist-group="${esc(g.name)}">${distribution(g)}</div><span class="structure-up" title="近20日正收益家数 / 有效家数">${g.count.at(-1)?num(100*g.up.at(-1)/g.count.at(-1),1)+'%':'—'} <small>(${g.up.at(-1)}/${g.count.at(-1)})</small></span></div>`;
        }).join('')}</div><div class="structure-selection" aria-live="polite"></div>`;
      const style=getComputedStyle(host),colors={rise:style.getPropertyValue('--rise'),fall:style.getPropertyValue('--fall'),missing:style.getPropertyValue('--subtle')};
      const groupMap=new Map(groups.map(g=>[g.name,g]));
      const column=(canvas,event)=>Math.max(0,Math.min(summary.dates.length-1,Math.floor((event.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth*summary.dates.length)));
      body.querySelectorAll('[data-heat-group]').forEach(canvas=>{
        const values=groupMap.get(canvas.dataset.heatGroup).excess5;
        paintHeat(canvas,values,colors);
        canvas.onpointermove=e=>{const i=column(canvas,e);canvas.title=summary.dates[i]+' · '+num(values[i])+' 个百分点';};
        canvas.onclick=e=>{
          const i=column(canvas,e);
          clearStructureSelection();const mark=document.createElement('span');mark.className='structure-heat-marker';mark.style.left=100*i/summary.dates.length+'%';mark.style.width=100/summary.dates.length+'%';canvas.parentElement.append(mark);
          selectedHeat=gLabel(canvas.dataset.heatGroup,summary.dates[i],values[i]);
          renderStructureReadout();
        };
      });
      const gLabel=(name,date,value)=>name+' · '+date+' · 5日超额 '+(finite(value)?num(value)+' 个百分点':'—');
      body.querySelector('.structure-rows').scrollTop=scroll;
      setupDistribution();
      selectPoint(points.find(p=>p.code===s.structurePoint));
      body.onclick=e=>{
        const button=e.target.closest('[data-group]'),mobile=e.target.closest('[data-mobile]');
        if(button)openIndustry(button.dataset.group);
        if(mobile){s.structureMobile=mobile.dataset.mobile;persist();draw();}
      };
    }
    host.querySelector('[data-scope]').onchange=e=>{s.structureScope=e.target.value;s.pointBrush=null;body.onclick=null;persist();draw();};
    draw();return ()=>{selectionAbort.abort();disposeDistribution();gestures.destroy();};
  }
  function pointRead(p,summary){
    const sector=summary.groups.find(g=>g.name===p.industry)?.sector.at(-1),market=summary.pool.at(-1);
    return `<b>${esc(p.name)} · ${esc(p.code)}</b>　${esc(p.industry)}　20日 ${pct(p.value)}　行业 ${pct(sector)}　股票池 ${pct(market)}　跑赢行业 ${wins(p.groupWins)} 天　跑赢池 ${wins(p.marketWins)} 天`;
  }
  function scatterRange(view,base,factor,from=.5,to=from,minSpan=1){
    const total=base[1]-base[0],span=view[1]-view[0];
    if(!finite(factor)||factor<=0)return [...base];
    const width=Math.max(Math.min(minSpan,total),Math.min(total,span/factor));
    if(width>=total)return [...base];
    const left=Math.max(base[0],Math.min(base[1]-width,view[0]+span*from-width*to));
    return [left,left+width];
  }
  // Keep reference labels distinct even when their underlying values coincide.
  function scatterLabels(labels,top,bottom,gap=17){
    const sorted=labels.map(l=>({...l})).sort((a,b)=>a.y-b.y);
    if(!sorted.length)return sorted;
    gap=Math.min(gap,(bottom-top)/Math.max(1,sorted.length-1));
    for(let i=0;i<sorted.length;i++)sorted[i].labelY=Math.max(top,sorted[i].y,i?sorted[i-1].labelY+gap:top);
    if(sorted.at(-1).labelY>bottom){
      sorted.at(-1).labelY=bottom;
      for(let i=sorted.length-2;i>=0;i--)sorted[i].labelY=Math.min(sorted[i].labelY,sorted[i+1].labelY-gap);
    }
    return sorted;
  }
  // Keep labels in a dedicated right gutter, outside all data and grid lines.
  // Reserve space for the longest label even if a reference is outside the
  // current zoom range, so the plot geometry is stable while zooming.
  function scatterReferenceLayout(width,left,labelWidth){
    const right=Math.max(left+1,width-6-Math.ceil(labelWidth)-24);
    return {right,labelX:right+22,leaderStart:right+4,leaderBend:right+10,leaderEnd:right+17};
  }
  let pointChartId=0;
  function scatter(host,points,{state:s,data,openStock,persist},group){
    host.onclick=null;
    const rows=points.filter(p=>finite(p.groupWins)),market=data.summary.pool.at(-1),sector=group?.sector.at(-1);
    const domain=extent(rows.map(p=>p.value).concat(market,sector)),base=[0,20,...domain];
    const clamp=AtlasCharts.clamp,axisNum=AtlasCharts.axisNumber,clip='pointClip'+(++pointChartId);
    // Persist only a valid view of this chart's data.
    let view=Array.isArray(s.pointBrush)&&s.pointBrush.length===4&&s.pointBrush.every(finite)&&s.pointBrush[0]<s.pointBrush[1]&&s.pointBrush[2]<s.pointBrush[3]&&s.pointBrush[0]>=0&&s.pointBrush[1]<=20&&s.pointBrush[2]>=base[2]&&s.pointBrush[3]<=base[3]?[...s.pointBrush]:[...base];
    host.classList.add('point-chart-host');
    host.innerHTML=`<div class="plot-toolbar point-toolbar"><div><span class="chart-label">成分股 · 20日收益与领先比例</span><span class="point-date">${esc(data.summary.dates.at(-1))}</span></div><div class="plot-actions"><button data-expand aria-label="全屏成分股图">⛶ 全屏</button></div></div><div class="point-surface"><svg class="point-plot" tabindex="0" role="img" aria-label="20日累计收益与跑赢本行业天数占比" aria-description="滚轮缩放；拖动平移；Shift 加拖动框选；双击或按 0 复原"></svg></div><div class="point-controls"><label>查找 <input type="search" placeholder="股票名称或代码" aria-label="查找散点股票"></label><select aria-label="选择散点股票"></select></div><div class="point-detail" aria-live="polite"></div>`;
    const surface=host.querySelector('.point-surface'),svg=surface.querySelector('svg'),search=host.querySelector('input'),list=host.querySelector('select'),detail=host.querySelector('.point-detail');
    // Dense plots need thousands of marks, not thousands of DOM nodes.
    const rasterDots=rows.length>256?document.createElement('canvas'):null;
    if(rasterDots){rasterDots.className='point-dots';rasterDots.setAttribute('aria-hidden','true');surface.insertBefore(rasterDots,svg);}
    let W=0,H=0,g=null,drawFrame=0,settleTimer=0,searchText='',choices=[],hover=null,drag=null,brushBox=null,painted=[],lastRead=null,lastList='',dead=false;
    const X=v=>g.left+(v-view[0])*g.width/(view[1]-view[0]),Y=v=>g.bottom-(v-view[2])*g.height/(view[3]-view[2]);
    const visible=p=>finite(p.groupWins)&&p.groupWins>=view[0]&&p.groupWins<=view[1]&&p.value>=view[2]&&p.value<=view[3];
    const pointMap=new Map(points.map(p=>[p.code,p]));
    const isZoomed=()=>view.some((v,i)=>v!==base[i]);
    function read(p){
      const item=p&&painted.find(d=>d.p===p);
      const cluster=item?scatterCluster(painted,item):[];
      const badge=cluster.length>1?`${cluster.indexOf(p)+1}/${cluster.length} · 再点切换`:'';
      const key=p?p.code+'|'+badge:'';
      if(key===lastRead&&detail.firstChild)return;lastRead=key;
      if(!p){detail.textContent=points.length?'有效收益 '+points.length+' 只，可比较领先天数 '+rows.length+' 只。悬停查值，单击固定；重合点可再次点击切换或通过选择框查看。':'当前观察日没有完整20日收益。';return;}
      const industry=data.summary.groups.find(v=>v.name===p.industry)?.sector.at(-1);
      const metrics=[['20日收益',pct(p.value)],['行业收益',pct(industry)],['股票池收益',pct(market)],['跑赢行业',wins(p.groupWins)+' 天'],['跑赢股票池',wins(p.marketWins)+' 天']];
      detail.innerHTML=`<div class="point-identity"><b>${esc(p.name)} · ${esc(p.code)}</b><span>${esc(p.industry)}</span>${badge?`<span class="overlap-note">${badge}</span>`:''}<button class="point-open">查看日线 ↗</button></div><div class="point-metrics">${metrics.map(([label,value])=>`<div><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`;
      detail.querySelector('button').onclick=()=>openStock(p.code);
    }
    function highlight(){
      const selected=pointMap.get(s.structurePoint),layer=svg.querySelector('.point-highlight-layer');
      if(layer){
        const markers=[hover,selected].filter((p,i,a)=>p&&a.indexOf(p)===i).map(p=>painted.find(d=>d.p===p)).filter(Boolean);
        layer.innerHTML=markers.map(({p,x,y})=>`<circle cx="${x}" cy="${y}" r="${p===selected?5:4.2}" class="${p===selected?'chosen':'point-hover'}"/>`).join('');
      }
      read(hover||selected||null);
    }
    function fill(matches){
      choices=matches||points.filter(p=>(!isZoomed()||visible(p))&&(!searchText||(p.name+p.code).toLowerCase().includes(searchText)));
      const stamp=choices.map(p=>p.code).join(',');
      if(stamp!==lastList||!list.options.length){list.innerHTML=option('','选择股票（'+choices.length+'）','')+choices.map(p=>option(p.code,p.name+' '+p.code,s.structurePoint)).join('');lastList=stamp;}
      list.value=choices.some(p=>p.code===s.structurePoint)?s.structurePoint:'';
    }
    function select(code){s.structurePoint=pointMap.has(code)?code:'';hover=null;persist();list.value=s.structurePoint;highlight();}
    function schedule(){if(!drawFrame&&!dead)drawFrame=requestAnimationFrame(()=>{drawFrame=0;draw();});}
    function setView(next){
      if(next.every((v,i)=>v===view[i]))return;
      view=next;hover=null;s.pointBrush=isZoomed()?[...view]:null;schedule();
      clearTimeout(settleTimer);settleTimer=setTimeout(()=>{if(!dead){fill();persist();}},100);
    }
    function paintDots(){
      if(!rasterDots)return;
      const dpr=Math.min(window.devicePixelRatio||1,2),w=Math.max(1,Math.round(W*dpr)),h=Math.max(1,Math.round(H*dpr));
      if(rasterDots.width!==w||rasterDots.height!==h){rasterDots.width=w;rasterDots.height=h;}
      const ctx=rasterDots.getContext('2d');if(!ctx)return;
      ctx.setTransform(w/W,0,0,h/H,0,0);ctx.clearRect(0,0,W,H);
      ctx.fillStyle=getComputedStyle(host).getPropertyValue('--plot-blue').trim();ctx.globalAlpha=.82;
      for(const {x,y} of painted){ctx.beginPath();ctx.arc(x,y,3.2,0,Math.PI*2);ctx.fill();}
      ctx.globalAlpha=1;
    }
    function draw(){
      if(dead||!host.isConnected)return;
      W=Math.round(surface.clientWidth);if(W<100)return;
      H=AtlasCharts.chartHeight(W,window.innerHeight);
      if(host.classList.contains('is-fullscreen'))H=Math.max(190,Math.floor(host.parentElement.clientHeight-host.querySelector('.point-toolbar').offsetHeight-host.querySelector('.point-controls').offsetHeight-detail.offsetHeight-48));
      // Match the actual CSS pixel dimensions. No fixed-ratio letterboxing.
      surface.style.height=H+'px';svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
      const [xl,xr,yl,yr]=view,yt=AtlasCharts.ticks(yl,yr,W<500?5:6).filter(v=>v>=yl&&v<=yr);
      const referenceSpecs=[{v:0,label:'零收益',cls:'dist-zero',color:'var(--muted)'},{v:market,label:'股票池 '+pct(market),cls:'dist-market',color:'var(--plot-teal)'},{v:sector,label:'行业 '+pct(sector),cls:'point-sector',color:'var(--plot-gold)'}].filter(r=>finite(r.v));
      g=AtlasCharts.geometry(W,H,AtlasCharts.measureAxis(yt.map(v=>axisNum(v)+'%')));
      const referenceLayout=scatterReferenceLayout(W,g.left,AtlasCharts.measureAxis(referenceSpecs.map(r=>r.label)));
      g.right=referenceLayout.right;g.width=Math.max(1,g.right-g.left);
      g.top=24;g.bottom=H-46;g.height=Math.max(1,g.bottom-g.top);
      const span=xr-xl,step=span>12?5:span>5?2:1,xt=[];
      for(let v=Math.ceil(xl/step)*step;v<=xr+1e-8;v+=step)xt.push(v);
      const refs=referenceSpecs.filter(r=>r.v>=yl&&r.v<=yr).map(r=>({...r,y:Y(r.v)}));
      const labels=scatterLabels(refs,g.top+9,g.bottom-9,18);
      painted=rows.filter(visible).map(p=>({p,x:X(p.groupWins),y:Y(p.value)}));
      const overlapRings=scatterOverlapCenters(painted);
      svg.innerHTML=`<defs><clipPath id="${clip}"><rect x="${g.left-5}" y="${g.top-5}" width="${g.width+10}" height="${g.height+10}"/></clipPath></defs>
        <text class="axis-unit" x="${g.left}" y="13">20日累计收益率</text>
        ${yt.map(v=>`<path class="grid-line" d="M${g.left},${Y(v)}H${g.right}"/><text class="axis-label" x="${g.left-7}" y="${Y(v)+4}" text-anchor="end">${axisNum(v)}%</text>`).join('')}
        ${xt.map(v=>`<text class="axis-label" x="${X(v)}" y="${g.bottom+18}" text-anchor="${v===xl?'start':v===xr?'end':'middle'}">${v*5}%</text>`).join('')}
        <text class="axis-label" x="${(g.left+g.right)/2}" y="${H-7}" text-anchor="middle">20日内跑赢本行业的天数占比</text>
        ${refs.map(r=>`<line x1="${g.left}" x2="${g.right}" y1="${r.y}" y2="${r.y}" class="${r.cls}"/>`).join('')}
        <g clip-path="url(#${clip})">${overlapRings.map(({x,y})=>`<circle cx="${x}" cy="${y}" r="5.6" class="point-overlap-ring"/>`).join('')}${rasterDots?'':painted.map(({p,x,y})=>`<circle cx="${x}" cy="${y}" r="3.2" data-dot="${p.i}"/>`).join('')}<g class="point-highlight-layer" pointer-events="none"></g></g>
        ${labels.map(r=>`<g class="point-reference" style="color:${r.color}"><path d="M${g.right},${r.y}H${referenceLayout.leaderStart}L${referenceLayout.leaderBend},${r.labelY}H${referenceLayout.leaderEnd}" fill="none" stroke="currentColor"/><text x="${referenceLayout.labelX}" y="${r.labelY}" dominant-baseline="central" text-anchor="start">${esc(r.label)}</text></g>`).join('')}
        <rect class="brush-box" width="0" height="0"/>`;
      paintDots();
      surface.classList.toggle('can-pan',isZoomed());
      highlight();
    }
    function local(p){const r=surface.getBoundingClientRect();return {x:p.x-r.left,y:p.y-r.top};}
    function fractions(p){const q=local(p);return [clamp((q.x-g.left)/g.width,0,1),clamp((g.bottom-q.y)/g.height,0,1)];}
    function nearest(p,radius=12){
      if(!g)return null;const q=local(p);let best=radius,found=null;
      for(const d of painted){const dist=Math.hypot(d.x-q.x,d.y-q.y);if(dist<=best){best=dist;found=d;}}
      return found;
    }
    function inspect(p){
      const hit=nearest(p);
      const next=hit?resolveClusterHover(scatterCluster(painted,hit),hit.p,s.structurePoint):null;
      if(next===hover)return;hover=next;
      surface.style.cursor=next?'pointer':'';highlight();
    }
    function dismiss(keep=false){
      hover=null;surface.style.cursor='';
      if(!keep&&s.structurePoint){select('');fill();}else highlight();
    }
    function pick(p,type){
      const hit=nearest(p,type==='touch'?18:12);if(!hit){dismiss(false);return;}
      const previous=s.structurePoint,previousChoices=[...choices];
      const chosen=resolveClusterTap(scatterCluster(painted,hit),hit.p,previous);
      const near=painted.filter(d=>Math.hypot(d.x-hit.x,d.y-hit.y)<=7).map(d=>d.p);
      fill(near.length>1?near:null);select(chosen.code);
      return ()=>{fill(previousChoices);select(previous);};
    }
    function begin(p,shift){if(!g)return;drag={start:shift?local(p):null,last:p,moved:false,shift};hover=null;}
    function move(p,start){
      if(!drag||!g)return;
      if(!drag.moved){
        if(Math.hypot(p.x-start.x,p.y-start.y)<(drag.shift?6:3))return;
        drag.moved=true;drag.last=p;
      }
      if(drag.shift){
        const q=local(p),a=drag.start||q,b={x:clamp(q.x,g.left,g.right),y:clamp(q.y,g.top,g.bottom)},c={x:clamp(a.x,g.left,g.right),y:clamp(a.y,g.top,g.bottom)};
        brushBox=[c,b];const rect=svg.querySelector('.brush-box');
        for(const [k,v] of Object.entries({x:Math.min(c.x,b.x),y:Math.min(c.y,b.y),width:Math.abs(c.x-b.x),height:Math.abs(c.y-b.y)}))rect?.setAttribute(k,v);
        return;
      }
      if(!isZoomed())return;
      const dx=(p.x-drag.last.x)/Math.max(1,g.width),dy=(drag.last.y-p.y)/Math.max(1,g.height);
      drag.last=p;
      setView([...scatterRange(view.slice(0,2),base.slice(0,2),1,0,dx),...scatterRange(view.slice(2),base.slice(2),1,0,dy)]);
    }
    function cancel(){drag=null;brushBox=null;const rect=svg.querySelector('.brush-box');rect?.setAttribute('width',0);rect?.setAttribute('height',0);}
    function finish(){
      if(brushBox&&g){
        const [a,b]=brushBox;
        if(Math.abs(a.x-b.x)>7&&Math.abs(a.y-b.y)>7){
          const ix=x=>view[0]+(x-g.left)/g.width*(view[1]-view[0]),iy=y=>view[2]+(g.bottom-y)/g.height*(view[3]-view[2]);
          const x0=ix(Math.min(a.x,b.x)),x1=ix(Math.max(a.x,b.x)),y0=iy(Math.max(a.y,b.y)),y1=iy(Math.min(a.y,b.y));
          if(x1-x0>=1&&y1-y0>=1)setView([x0,x1,y0,y1]);
        }
      }
      cancel();
    }
    function zoom(factor,p,wheel){
      if(!g)return;
      const [fx,fy]=fractions(p),q=local(p),xOnly=wheel&&q.y>g.bottom,yOnly=wheel&&q.x<g.left;
      setView([...(yOnly?view.slice(0,2):scatterRange(view.slice(0,2),base.slice(0,2),factor,fx)),...(xOnly?view.slice(2):scatterRange(view.slice(2),base.slice(2),factor,fy))]);
    }
    function pinch(factor,from,to){
      if(!g)return;const a=fractions(from),b=fractions(to);
      setView([...scatterRange(view.slice(0,2),base.slice(0,2),factor,a[0],b[0]),...scatterRange(view.slice(2),base.slice(2),factor,a[1],b[1])]);
    }
    function reset(){cancel();hover=null;setView([...base]);fill();highlight();persist();}
    const gesture=new root.AtlasGesture(surface,{inspect,dismiss:()=>dismiss(true),tap:pick,immediateTap:true,start:begin,drag:move,end:finish,cancel,finishTouch:finish,canPan:isZoomed,canPanY:isZoomed,zoom,pinch,reset,startPinch:cancel});
    const selectionAbort=new AbortController();
    document.addEventListener('click',e=>{
      if(!host.isConnected)return;
      const target=e.target;
      if(host.contains(target)&&target.closest('.point-surface,.point-controls,.point-detail,.plot-actions'))return;
      gesture.clearTap();gesture.clearHover();dismiss(false);
    },{capture:true,signal:selectionAbort.signal});
    // Suppress the browser's pointer-focus rectangle without removing
    // keyboard focus or its visible accessibility cue.
    surface.addEventListener('pointerdown',()=>svg.classList.add('pointer-focused'));
    svg.addEventListener('blur',()=>svg.classList.remove('pointer-focused'));
    svg.addEventListener('keydown',e=>{
      svg.classList.remove('pointer-focused');
      if(e.key==='Escape'){gesture.clearTap();dismiss(false);return;}if(e.key==='0'){e.preventDefault();reset();return;}
      if(!g)return;
      const r=surface.getBoundingClientRect();
      if(['+','=','-'].includes(e.key)){e.preventDefault();zoom(e.key==='-'?1/1.6:1.6,{x:r.left+g.left+g.width/2,y:r.top+g.top+g.height/2},false);}
    });
    search.oninput=()=>{searchText=search.value.trim().toLowerCase();fill();if(searchText&&choices.length===1)select(choices[0].code);};
    list.onchange=()=>select(list.value);
    host.querySelector('[data-expand]').onclick=()=>root.AtlasFullscreen.open(host,'成分股收益与领先天数');
    const observer=new ResizeObserver(schedule);observer.observe(surface);
    window.addEventListener('resize',schedule);
    draw();fill();highlight();
    return ()=>{dead=true;selectionAbort.abort();gesture.destroy();observer.disconnect();window.removeEventListener('resize',schedule);if(drawFrame)cancelAnimationFrame(drawFrame);clearTimeout(settleTimer);host.classList.remove('point-chart-host');};
  }
  function industry(host,options){
    const {state:s,data,graph}=options,{summary}=data,g=summary.groups.find(g=>g.name===s.industry);
    if(!g)return;
    host.innerHTML=`<div class="structure-legend">浅带 P10–P90（第10至90百分位） · 中位数、行业等权（同样本）、股票池等权（每日有效样本） · 20日上涨 ${g.up.at(-1)} / ${g.count.at(-1)} 只</div><div id="industryBand"></div><details class="breadth-details"><summary>上涨家数历史</summary><p class="structure-legend">较前一交易日，共同样本转为正收益 ${g.gained.at(-1)??'—'} 只，转为非正 ${g.lost.at(-1)??'—'} 只；窗口样本新增 ${g.joined.at(-1)??'—'} 只、退出 ${g.left.at(-1)??'—'} 只。</p><div id="industryParticipation"></div></details><div id="industryPoints"></div>`;
    const series=[['median','成分中位数','blue',''],['sector','行业等权（同样本）','gold',''],['pool','股票池等权','benchmark','6 4']].map(([id,name,color,dash])=>({id,name,color:'var(--plot-'+color+')',dash,values:id==='pool'?summary.pool:g[id]}));
    graph('industryBand',{dates:summary.dates,series,band:[g.p10,g.p90],unit:'%',label:s.industry+' · 20日收益分布',keepSeriesVisible:true});
    const details=host.querySelector('details');
    details.open=!!s.showBreadth;
    const breadth=()=>graph('industryParticipation',{dates:summary.dates,series:[{id:'participation',name:'20日正收益占比',color:'var(--plot-teal)',values:g.up.map((v,i)=>g.count[i]?100*v/g.count[i]:null)}],domain:[0,100],unit:'%',label:'20日上涨比例',compact:true});
    if(details.open)breadth();
    details.ontoggle=()=>{s.showBreadth=details.open;options.persist();if(host.isConnected&&details.open&&!host.querySelector('#industryParticipation svg'))breadth();};
    return scatter(host.querySelector('#industryPoints'),records(data,s.meta).filter(p=>p.industry===s.industry),options,g);
  }
  function linkage(host,market,s,persist){
    const sectors=market.sectors.filter(g=>g.series.count.some(n=>n>0));
    if(sectors.length<2){host.textContent='当前区间至少需要两个有效行业。';return;}
    const names=sectors.map(g=>g.name);
    if(!names.includes(s.pairA))s.pairA=names[0];
    if(!names.includes(s.pairB)||s.pairA===s.pairB)s.pairB=names.find(n=>n!==s.pairA);
    host.innerHTML=`<div class="structure-toolbar"><label>行业 A <select data-a>${names.map(n=>option(n,n,s.pairA)).join('')}</select></label><label>行业 B <select data-b>${names.filter(n=>n!==s.pairA).map(n=>option(n,n,s.pairB)).join('')}</select></label></div><div data-pair-results></div>`;
    const a=sectors.find(g=>g.name===s.pairA).series.ret,b=sectors.find(g=>g.name===s.pairB).series.ret;
    const relative=v=>v.map((x,i)=>diff(x,market.pool.ret[i])),x=relative(a),y=relative(b);
    const raw=AtlasStructure.correlation(a,b),net=AtlasStructure.correlation(x,y);
    const bars=Array.from({length:11},(_,i)=>AtlasStructure.correlation(x,y,i-5));
    host.querySelector('[data-pair-results]').innerHTML=`<p>日收益相关 <b>${num(raw.value,3)}</b>（${raw.n} 对）　减去股票池后 <b>${num(net.value,3)}</b>（${net.n} 对）</p><svg class="lag-plot" viewBox="0 0 550 120" aria-label="相对日收益滞后相关，从负5到正5个交易日"><path class="dist-zero" d="M10,52H540"/>${bars.map((p,i)=>`<g><title>${i-5}日：${num(p.value,3)}，${p.n} 对</title>${finite(p.value)?`<rect x="${18+i*48}" y="${52-Math.max(0,p.value)*42}" width="21" height="${Math.max(1,Math.abs(p.value)*42)}" fill="var(--plot-blue)"/>`:''}<text x="${28+i*48}" y="112" text-anchor="middle">${i-5}</text></g>`).join('')}</svg><p class="structure-legend">共同有效交易日 · 滞后为正表示 A 先于 B。图示样本相关；没有做显著性或预测检验。</p>`;
    for(const [key,field] of [['a','pairA'],['b','pairB']])host.querySelector('[data-'+key+']').onchange=e=>{s[field]=e.target.value;persist();linkage(host,market,s,persist);};
  }
  root.AtlasResearch={market,industry,linkage,distributionX,distributionTicks,distributionAxis,distributionView,distributionPan,validDistributionDomain,distributionRank,bindDistributionGestures,distributionHit,distributionCluster,distributionOverlapCenters,scatterCluster,scatterOverlapCenters,resolveClusterHover,resolveClusterTap,paintDistribution,syncDistributionSelection,scatterRange,scatterLabels,scatterReferenceLayout};
})(globalThis);
