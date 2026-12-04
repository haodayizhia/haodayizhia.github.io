'use strict';
(function(root) {
  const finite=v=>typeof v==='number'&&Number.isFinite(v);
  const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number=(v,d=2)=>finite(v)?v.toLocaleString('zh-CN',{maximumFractionDigits:d,minimumFractionDigits:d}):'—';
  const axisNumber=v=>finite(v)?v.toLocaleString('zh-CN',{maximumFractionDigits:12}):'—';
  function candleColor(open,close,daily){
    if(!finite(open)||!finite(close))return 'var(--muted)';
    const diff=Math.abs(close-open)<1e-6?(finite(daily)?daily:0):close-open;
    return diff>0?'var(--candle-rise)':diff<0?'var(--candle-fall)':'var(--muted)';
  }
  let axisContext;
  function measureAxis(labels){
    const size=root.innerWidth<=760?11:12;
    if(!axisContext&&root.document)axisContext=document.createElement('canvas').getContext('2d');
    if(axisContext)axisContext.font=size+'px Inter,"Segoe UI","Microsoft YaHei",sans-serif';
    return Math.max(0,...labels.map(label=>axisContext?axisContext.measureText(label).width:String(label).length*size*.62));
  }
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function bounds(series,padding=.1) {
    let lo=Infinity,hi=-Infinity;
    for(const s of series)for(const v of s.values||[])if(finite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}
    if(!finite(lo))return [-1,1];
    if(lo===hi){const pad=Math.max(Math.abs(lo)*.02,1);lo-=pad;hi+=pad;}
    const pad=(hi-lo)*padding;return [lo-pad,hi+pad];
  }
  function ticks(lo,hi,count=4) {
    const raw=(hi-lo)/count,p=10**Math.floor(Math.log10(raw||1)),r=raw/p,step=(r<=1?1:r<=2?2:r<=5?5:10)*p,out=[];
    for(let v=Math.ceil(lo/step)*step;v<=hi+step*.001;v+=step)out.push(Math.abs(v)<1e-9?0:v);
    return out;
  }
  // Keep the price pane tall enough on wide screens without making short viewports unusable.
  function chartHeight(width,viewportHeight,kind='lines',compact=false){
    if(compact)return width<600?130:164;
    const vh=finite(viewportHeight)&&viewportHeight>0?viewportHeight:900;
    if(kind==='candles')return Math.round(width<=760?clamp(vh*.60,420,520):clamp(Math.min(width*.44,vh*.72),500,700));
    return Math.round(width<=760?350:clamp(Math.min(width*.38,vh*.62),400,580));
  }
  function volumeReserve(plotHeight){
    return Math.round(Math.min(plotHeight*.30,clamp(plotHeight*.20,44,132)));
  }
  // Only label actual visible OHLC extrema; never infer high/low from the close.
  function visibleExtremes(stock,start,end,include=()=>true){
    let high=null,low=null;
    for(let i=start;i<=end;i++){
      if(!include(i))continue;
      const h=stock.high[i],l=stock.low[i];
      if(finite(h)&&(!high||h>high.value))high={index:i,value:h};
      if(finite(l)&&(!low||l<low.value))low={index:i,value:l};
    }
    return {high,low};
  }
  // Oblique L-leader labels point to the exact extremum from the clear outer margin,
  // falling back to the candle's outer side edge only when zoomed tight against plot bounds.
  function extremeLabel(x,y,width,g,isHigh,obstacles=[],barHalf=0){
    const half=6,margin=3,dir=isHigh?-1:1;
    if(y<g.top+half||y>g.bottom-half)return null;
    const outerY=clamp(y+dir*9,g.top+half,g.bottom-half);
    const modes=Math.abs(outerY-y)>=7?[outerY,y]:[y];
    let best=null;
    for(const ly of modes){
      const oblique=ly!==y,startOffset=oblique?0:barHalf+2;
      for(const side of (isHigh?[1,-1]:[-1,1]))for(const length of (oblique?[14,22,32]:[12,20,30])){
        const x0=x+side*startOffset,y0=oblique?y+dir*1.5:y;
        const elbowX=oblique?x+side*5.5:x0,tailX=x0+side*length,tx=tailX+side*3.5;
        const left=side===1?tx:tx-width,right=side===1?tx+width:tx;
        if(left<g.left+margin||right>g.right-margin)continue;
        let cost=(oblique?0:2.5)+(length-(oblique?14:12))*.08+(side===(isHigh?1:-1)?0:.15);
        const lineLeft=Math.min(x0,tx),lineRight=Math.max(x0,tx),lineTop=Math.min(y0,ly),lineBottom=Math.max(y0,ly);
        for(const r of obstacles){
          if(r.bottom>=ly-half&&r.top<=ly+half&&r.right>=left-2&&r.left<=right+2)cost+=12;
          else if(r.bottom>=lineTop&&r.top<=lineBottom&&r.right>=lineLeft&&r.left<=lineRight)cost+=2;
        }
        const guide=oblique?`M${x0.toFixed(2)},${y0.toFixed(2)}L${elbowX.toFixed(2)},${ly.toFixed(2)}H${tailX.toFixed(2)}`:`M${tailX.toFixed(2)},${ly.toFixed(2)}H${x0.toFixed(2)}`;
        if(!best||cost<best.cost)best={side,length,tx,ly,oblique,guide,left,right,top:ly-half,bottom:ly+half,cost};
      }
    }
    return best;
  }
  function returnToLatest(close,latestClose){
    return finite(close)&&close>0&&finite(latestClose)&&latestClose>0?(latestClose/close-1)*100:null;
  }
  function geometry(width,height,labelWidth=24) {
    const left=Math.max(30,Math.ceil(labelWidth+8)),right=width-6,top=12,bottom=height-30;
    return {left,right,top,bottom,width:Math.max(1,right-left),height:Math.max(1,bottom-top)};
  }
  function path(values,X,Y,start=0,end=values.length-1) {
    let d='',open=false;
    for(let i=start;i<=end;i++){const v=values[i];if(!finite(v)){open=false;continue;}const x=X(i),y=Y(v);if(!finite(y)){open=false;continue;}d+=(open?'L':'M')+x.toFixed(2)+','+y.toFixed(2);open=true;}
    return d;
  }
  const linePatterns=['','8 3','3 3','10 3 2 3','1 3','12 4','6 3 1 3','2 2 8 2'];
  function seriesStyle(index){return{color:`var(--plot-c${index%12+1})`,dash:linePatterns[Math.floor(index/12)%linePatterns.length]};}
  // Consistent chart styling, independent of the number of stocks.
  // Only deliberate focus changes stroke intensity; benchmarks are not preselected.
  const traceWidth=(reference=false,focused=false)=>focused?2.5:1.2;
  function traceOpacity(count,focus,reference,active){
    if(active)return 1;
    if(!focus)return count<=1?1:0.48;
    return reference?1:0.16;
  }
  // Use full-opacity semantic benchmarks in the light theme, while leaving
  // ordinary series and the established dark theme rendering unchanged.
  function chartTraceOpacity({stock=false,keepSeriesVisible=false,compact=false,count=0,focus=false,reference=false,active=false,dark=false}){
    if(stock)return 1;
    if(keepSeriesVisible)return active||!dark?1:.88;
    if(compact)return focus&&!active?.2:1;
    if(reference&&!dark)return 1;
    return traceOpacity(count,focus,reference,active);
  }
  function rankLatest(items,value){return [...items].sort((a,b)=>{const x=value(a),y=value(b);return(finite(y)?1:0)-(finite(x)?1:0)||(finite(x)&&finite(y)?y-x:0)||String(a.name||a.code||'').localeCompare(String(b.name||b.code||''),'zh-CN');});}
  function zoomDomain(range,factor,anchor=.5){
    if(!range?.every(finite)||range[1]<=range[0]||!finite(factor)||factor<=0)return range&&[...range];
    anchor=clamp(anchor,0,1);const width=clamp((range[1]-range[0])/factor,1e-9,1e12),pivot=range[0]+(range[1]-range[0])*anchor;
    return[pivot-width*anchor,pivot+width*(1-anchor)];
  }

  // Measure the mouse/touch distance to actual painted segments, not only daily samples.
  // A missing endpoint breaks the polyline (exactly as the SVG path() function does).
  function nearestPolylineSegment(series, X, Y, x, y, fractionalIndex, count, radius=12){
    if(!finite(fractionalIndex)||count<1)return null;
    let best=null;
    const consider=(s,x0,y0,x1,y1)=>{
      if(![x0,y0,x1,y1].every(finite))return;
      const dx=x1-x0,dy=y1-y0,scale=dx*dx+dy*dy;
      const t=scale>0?clamp(((x-x0)*dx+(y-y0)*dy)/scale,0,1):0;
      const distance=Math.hypot(x-(x0+t*dx),y-(y0+t*dy));
      if(distance<=radius&&(!best||distance<best.distance))best={id:s.id,series:s,distance};
    };
    const start=Math.max(0,Math.floor(fractionalIndex)-1);
    const end=Math.min(count-2,Math.ceil(fractionalIndex)+1);
    for(const s of series){
      if(s.reference||!s.id)continue;
      const v=s.values;if(!v)continue;
      if(count===1&&finite(v[0]))consider(s,X(0),Y(v[0]),X(0),Y(v[0]));
      for(let i=start;i<=end;i++){
        if(!finite(v[i])||!finite(v[i+1]))continue;
        consider(s,X(i),Y(v[i]),X(i+1),Y(v[i+1]));
      }
    }
    return best;
  }
  // Prefer the whole selected research interval. Only crop to the latest sessions
  // when individual dates would become too narrow to read.
  function autoVisibleRange(count,width,kind='lines') {
    const end=Math.max(0,count-1);
    if(count<=1)return[0,end];
    const pixelsPerDay=kind==='candles'?11:2;
    const capacity=Math.max(12,Math.floor(Math.max(0,width)/pixelsPerDay));
    return[Math.max(0,count-capacity),end];
  }
  let chartId=0;
  class Chart {
    constructor(host,options) {
      this.host=host;Object.assign(this,{unit:'%',label:'',kind:'lines',stock:null,log:false,compact:false,zeroGuide:false,onInspect:()=>{},onRange:()=>{},onYRange:()=>{},inspectionActive:false},options);
      this.zoomAxis='both';this.id=++chartId;this.index=this.dates.length-1;this.view=[0,Math.max(0,this.dates.length-1)];this.resetView=[...this.view];this.axisValue=null;this.revision=0;
      this.abort=new AbortController();
      host.classList.add('chart-host');
      const heading=escape(this.label)+(this.unit?`<small class="chart-unit">（${escape(this.unit)}）</small>`:'');
      host.innerHTML=`${this.compact?`<header class="mini-chart-head"><h3>${heading}${this.readoutHost?'':'<time class="chart-date mini-chart-date"></time>'}</h3><dl class="chart-values"></dl>${this.readoutHost||this.pinObservation?'':'<button type="button" class="mini-chart-unpin" data-chart-action="unpin" aria-label="取消当前关注" title="取消当前关注" disabled>×</button>'}</header>`:`<div class="plot-toolbar"><div><span class="chart-label" title="${escape(this.label)}（${escape(this.unit)}）">${heading}</span><span class="chart-window"></span></div><div class="plot-actions">${root.AtlasAxisControls('time')}<button data-chart-action="out" aria-label="缩小图表" title="按所选方向缩小">−</button><button data-chart-action="in" aria-label="放大图表" title="按所选方向放大">＋</button><button data-chart-action="reset">复原</button><button data-chart-action="expand">⛶ 全屏</button></div></div><div class="chart-readout"></div>`}<div class="chart-canvas"><svg class="atlas-chart" tabindex="0" role="img"></svg><div class="chart-input" aria-hidden="true"></div></div>`;
      this.surface=host.querySelector('.chart-canvas');this.svg=host.querySelector('svg');this.values=host.querySelector('.chart-values');root.AtlasInspector.mount(this,this.readoutHost);
      host.addEventListener('click',e=>{const mode=e.target.closest('[data-zoom-axis]');if(mode){this.zoomAxis=mode.dataset.zoomAxis;root.AtlasApplyZoomAxis(host,this.zoomAxis);return;}const action=e.target.closest('[data-chart-action]')?.dataset.chartAction;if(action==='in')this.zoom(1.7,null,this.zoomAxis);if(action==='out')this.zoom(1/1.7,null,this.zoomAxis);if(action==='reset')this.reset();if(action==='unpin'){this.clearInspection();this.onDismiss?.(false,this);}if(action==='expand')root.AtlasFullscreen.open(this.host,this.label);const remove=e.target.closest('[data-remove-series]');if(remove)this.onRemove?.(remove.dataset.removeSeries);},{signal:this.abort.signal});
      this.svg.addEventListener('keydown',e=>this.key(e),{signal:this.abort.signal});
      this.gesture=new root.AtlasGesture(this.surface,{
        owner:this,dismiss:(keep,target)=>{const inSibling=!keep&&target&&this.inSiblingChart?.(target);this.clearInspection(keep,!inSibling);this.onDismiss?.(keep,this,target);},inspect:(p,opts)=>this.inspect(p,false,false,!!opts?.longPress),tap:(p,pointerType)=>this.select(p,pointerType),immediateTap:true,
        tapKey:(this.pinObservation||this.stock)?p=>this.hasData?this.indexAt(this.local(p).x):null:null,
        start:()=>{this.dragView=[...this.view];this.dragY=[this.lo,this.hi];this.panMove=null;},
        drag:(p,start)=>{if(start.shift){this.brush=[this.local(start).x,this.local(p).x];this.updateOverlay();}else if(this.canPan())this.previewPan(p.x-start.x,p.y-start.y);else this.inspect(p);},
        end:(p,start)=>{const distance=start?Math.hypot(p.x-start.x,p.y-start.y):0;
          if(start?.shift&&this.brush&&Math.abs(this.brush[1]-this.brush[0])>12){this.cancelPan();const a=this.indexAt(Math.min(...this.brush)),b=this.indexAt(Math.max(...this.brush));this.setRange(a,b,true);}
          else if(start&&distance<7){this.cancelPan();if(!start.shift)this.select(p);}
          else this.finishPan();
          this.brush=null;this.updateOverlay();
        },
        cancel:()=>{this.brush=null;this.cancelPan();},finishTouch:()=>this.finishPan(),canPan:()=>this.canPan(),canPanY:()=>!!this.yView,zoom:(factor,p,wheel)=>this.zoom(factor,p,wheel?this.axisAt(p):this.zoomAxis),pinch:(factor,from,to)=>this.pinch(factor,from,to),reset:()=>this.reset()
      });
      this.observer=new ResizeObserver(()=>{this.draw();this.navigator?.update();});this.observer.observe(this.surface);
      window.addEventListener('resize',()=>{this.draw();this.navigator?.update();},{signal:this.abort.signal});this.draw();if(!this.compact)this.navigator=new root.AtlasTimeNavigator(host,{getRange:()=>this.view,getLength:()=>this.dates.length,getDates:()=>this.dates,onChange:(a,b)=>this.setRange(a,b,true)});
    }
    destroy(){this.cancelPan();this.navigator?.destroy();this.gesture.destroy();this.observer.disconnect();this.abort.abort();}
    defaultView(){return autoVisibleRange(this.dates.length,this.plotXWidth??this.g?.width??this.w,this.kind);}
    canPan(){return this.canPanX()||!!this.yView;}
    canPanX(){return this.view[1]-this.view[0]<this.dates.length-1-.1;}

    // Move painted geometry at animation-frame rate; synchronize axes on release.
    previewPan(dx,dy){
      if(Math.hypot(dx,dy)<3)return;
      this.panMove={dx,dy};
      if(this.panFrame)return;
      this.panFrame=requestAnimationFrame(()=>{
        this.panFrame=0;const move=this.panMove;if(!move||!this.g)return;
        const width=this.plotXWidth||this.g.width,span=this.dragView[1]-this.dragView[0];
        const offset=this.canPanX()&&span>0?(this.dragView[0]-clamp(this.dragView[0]-move.dx/width*span,0,this.dates.length-1-span))/span*width:0;
        this.svg.querySelector('.plot-data')?.setAttribute('transform','translate('+offset+' '+move.dy+')');
        this.svg.querySelector('.plot-volume')?.setAttribute('transform','translate('+offset+' 0)');
        this.surface.classList.add('is-panning');
        const overlay=this.svg.querySelector('.plot-overlay');if(overlay)overlay.style.opacity='0';
      });
    }
    finishPan(){
      const move=this.panMove;
      if(this.panFrame){cancelAnimationFrame(this.panFrame);this.panFrame=0;}
      this.panMove=null;this.surface.classList.remove('is-panning');
      const overlay=this.svg.querySelector('.plot-overlay');if(overlay)overlay.style.opacity='';
      if(move&&Math.hypot(move.dx,move.dy)>=3)this.pan(move.dx,this.dragView,move.dy,this.dragY);
      else this.resetPanPreview();
    }
    resetPanPreview(){
      this.svg.querySelector('.plot-data')?.removeAttribute('transform');
      this.svg.querySelector('.plot-volume')?.removeAttribute('transform');
    }
    cancelPan(){
      if(this.panFrame){cancelAnimationFrame(this.panFrame);this.panFrame=0;}
      this.panMove=null;this.surface?.classList.remove('is-panning');
      const overlay=this.svg?.querySelector('.plot-overlay');if(overlay)overlay.style.opacity='';
      this.resetPanPreview();
    }
    local(p){const r=this.surface.getBoundingClientRect();return {x:p.x-r.left,y:p.y-r.top};}
    axisAt(p){if(!p||!this.g)return this.zoomAxis;const q=this.local(p);if(q.x<this.g.left)return 'y';if(q.y>(this.stock?this.h-32:this.g.bottom))return 'x';return this.zoomAxis;}
    indexAt(x){return clamp(Math.round(this.view[0]+(x-(this.plotXLeft??this.g.left))/(this.plotXWidth??this.g.width)*(this.view[1]-this.view[0])),Math.ceil(this.view[0]),Math.floor(this.view[1]));}
    setRange(a,b,notify=false) {
      a=clamp(a,0,this.dates.length-1);b=clamp(b,a,this.dates.length-1);
      if(b-a<1&&this.dates.length>1)return;
      const previous=this.index,changed=!this.view||a!==this.view[0]||b!==this.view[1];
      if(notify){this.index=clamp(this.index,Math.ceil(a),Math.floor(b));if(this.index!==previous)this.axisValue=null;}
      this.view=[a,b];this.draw();if(changed)this.navigator?.update();
      if(notify){if(changed)this.onRange(this.dates[Math.floor(a)],this.dates[Math.ceil(b)]);if(this.index!==previous)this.onInspect(this.index,this);}
    }
    setDateRange(start,end){const a=this.dates.indexOf(start),b=this.dates.indexOf(end);if(a>=0&&b>=a)this.setRange(a,b);}
    setYRange(range,notify=false){this.yView=range&&[...range];this.sceneKey='';this.draw();if(notify)this.onYRange(this.yView);}
    zoom(factor,p,axis){
      if(!this.hasData||!this.g)return;axis=axis||'both';
      const q=p&&this.local(p);
      if(axis!=='x'){const anchor=q?clamp((this.g.bottom-q.y)/this.g.height,0,1):.5;this.yView=zoomDomain([this.lo,this.hi],factor,anchor);this.sceneKey='';}
      if(axis!=='y'){
        const anchor=q?clamp((q.x-(this.plotXLeft??this.g.left))/(this.plotXWidth??this.g.width),0,1):clamp((this.index-this.view[0])/(this.view[1]-this.view[0]||1),0,1);
        this.setRange(...root.AtlasZoomRange(this.view,this.dates.length,factor,anchor),true);
      }else this.draw();
      if(axis!=='x')this.onYRange(this.yView);
    }
    pinch(factor,from,to){
      if(!this.hasData||!this.g||!finite(factor)||factor<=0)return;
      const a=this.local(from),b=this.local(to),g=this.g,axis=this.zoomAxis;
      const xLeft=this.plotXLeft??g.left,xWidth=this.plotXWidth??g.width;
      if(axis!=='x'){
        const y=clamp((g.bottom-a.y)/g.height,0,1),range=zoomDomain([this.lo,this.hi],factor,y);
        const shift=(b.y-a.y)/g.height*(range[1]-range[0]);
        this.yView=range.map(v=>v+shift);
      }
      if(axis!=='y'){
        const anchor=clamp((a.x-xLeft)/xWidth,0,1),range=root.AtlasZoomRange(this.view,this.dates.length,factor,anchor),span=range[1]-range[0];
        const left=clamp(range[0]-(b.x-a.x)/xWidth*span,0,Math.max(0,this.dates.length-1-span));
        this.setRange(left,left+span,true);
      }else this.draw();
      if(axis!=='x')this.onYRange(this.yView);
    }
    zoomY(factor,p){this.zoom(factor,p,'y');}
    pan(dx,start,dy=0,yStart){
      if(!start)return;const span=start[1]-start[0],a=clamp(start[0]-dx/(this.plotXWidth??this.g.width)*span,0,this.dates.length-1-span);
      if(yStart&&Math.abs(dy)>2){const shift=dy/this.g.height*(yStart[1]-yStart[0]);this.yView=yStart.map(v=>v+shift);this.onYRange(this.yView);}
      if(this.canPanX()&&Math.abs(this.view[0]-a)>1e-5)this.setRange(a,a+span,true);else{this.sceneKey='';this.draw();}
    }
    reset(){
      this.cancelPan();this.yView=null;this.onYRange(null);
      if(this.pinObservation||this.stock){this.clearInspection();this.onDismiss?.(false,this);}
      const [a,b]=this.resetView||[0,this.dates.length-1];this.setRange(a,b,true);this.onReset?.(this);
    }
    setSeries(series){if(!series.some(s=>s.id===this.pinned)){this.pinned=null;this.pinnedIndex=null;}if(!series.some(s=>s.id===this.focus))this.focus=null;this.series=series;this.revision++;this.sceneKey='';this.draw();}
    setIndex(index,{reveal=false}={}) {
      this.index=clamp(index,0,this.dates.length-1);this.axisValue=null;
      if((this.pinObservation||this.stock)&&this.pinned)this.pinnedIndex=this.index;
      if(reveal&&(index<this.view[0]||index>this.view[1])){const span=this.view[1]-this.view[0],a=clamp(index-span/2,0,this.dates.length-1-span);this.setRange(a,a+span,true);}
      this.updateOverlay();this.updateValues();
    }
    getRows() {
      if(this.inspectionRows)return this.inspectionRows(this.index);
      if(this.stock) {
        const s=this.stock,i=this.index,hasVolume=s.volume.some(finite);
        return [['开盘',s.open[i],'元'],['最高',s.high[i],'元'],['最低',s.low[i],'元'],['收盘',s.close[i],'元'],['涨跌',s.daily[i],'%'],['距今涨幅',returnToLatest(s.close[i],this.latestClose),'%',{signed:true,title:'选中日收盘价至数据源最新交易日'+(this.latestDate?'（'+this.latestDate+'）':'')+'收盘价的涨幅'}],[hasVolume?'成交量':'成交额',hasVolume?s.volume[i]:s.amount[i],hasVolume?'万股':'亿元'],...this.series.filter(s=>s.id!=='price').map(s=>[s.name,s.values[i],'元',{color:s.color}])].map(([name,value,unit,extra])=>({name,value,unit,...extra}));
      }
      return this.series.map(s=>({id:s.id,name:s.name,detail:s.detail,reference:!!s.reference,canOpen:!!this.onOpenSeries&&!s.reference,openLabel:this.openLabel,value:s.values[this.index],color:s.color,dash:s.dash,unit:this.unit}));
    }
    clearInspection(keepReadout=false,syncDate=true){
      const returnLatest=!keepReadout||!this.pinned;
      const shouldSync=syncDate&&returnLatest&&(this.inspectionActive||!!this.pinned||this.index!==this.dates.length-1);
      this.inspectionActive=false;this.axisValue=null;this.brush=null;
      if(!keepReadout){this.pinned=null;this.pinnedIndex=null;this.focus=null;}
      else if(this.pinned)this.focus=this.pinned;
      // Keep the last hovered detail action, but never treat it as a visual pin.
      // Exiting an inspection restores the latest session, without reacting to every
      // unrelated click elsewhere on the page (such as a comparison checkbox).
      if(shouldSync){
        this.index=this.dates.length-1;
        this.onInspectionEnd?.(this);
      }
      this.updateOverlay();this.updateValues();
    }
    // Do not open the readout on an empty click: doing so changed the layout between
    // the first and second click and prevented the native dblclick reset gesture.
    select(p,pointerType='mouse'){
      if(!this.hasData)return;
      const index=this.indexAt(this.local(p).x);
      if(this.stock){
        const previous={index:this.index,axisValue:this.axisValue,focus:this.focus,pinned:this.pinned,pinnedIndex:this.pinnedIndex,inspectionActive:this.inspectionActive};
        const undo=()=>{Object.assign(this,previous);this.onInspect(this.index,this);this.updateOverlay();this.updateValues();};
        if(this.pinned==='price'&&(previous.pinnedIndex??previous.index)===index){this.clearInspection();this.onDismiss?.(false,this);return undo;}
        this.pinned='price';this.pinnedIndex=index;this.focus=null;this.axisValue=null;this.inspectionActive=false;this.index=index;
        this.onInspect(this.index,this);this.updateOverlay();this.updateValues();
        return undo;
      }
      const hit=this.hitSeries(p,pointerType==='touch'?32:12);
      if(this.pinObservation&&(!hit||!finite(hit.series.values[index])))return;
      const previous={index:this.index,axisValue:this.axisValue,focus:this.focus,pinned:this.pinned,pinnedIndex:this.pinnedIndex,inspectionActive:this.inspectionActive};
      const undo=()=>{Object.assign(this,previous);this.onInspect(this.index,this);this.updateOverlay();this.updateValues();};
      // Clicking another day on a pinned curve moves the inspection, rather
      // than clearing the newly requested date.
      if(hit&&this.pinned===hit.id&&(previous.pinnedIndex??previous.index)===index){this.clearInspection();return undo;}
      if(hit){this.pinned=hit.id;this.pinnedIndex=index;}
      // Commit the pin before inspection: linked charts and the readout are
      // updated once, without the transient hover-only render.
      this.inspect(p,true,true);
      return undo;
    }
    hitSeries(p,radius=12){
      if(!this.g||!this.hasData)return null;
      const q=this.local(p),g=this.g,edge=this.pinObservation?1:0;
      if(q.x<g.left-edge||q.x>g.right+edge||q.y<g.top-edge||q.y>g.bottom+edge)return null;
      const fractional=clamp(this.view[0]+(q.x-(this.plotXLeft??g.left))/(this.plotXWidth??g.width)*(this.view[1]-this.view[0]),0,this.dates.length-1);
      // The candle's price is a bar, not a connecting line; exclude it from line hits.
      const visible=this.kind==='candles'?this.series.filter(s=>s.id!=='price'):this.series;
      return nearestPolylineSegment(visible,this.X,this.Y,q.x,q.y,fractional,this.dates.length,radius);
    }
    focusSeries(id){
      const series=this.series.find(s=>s.id===id);if(!series)return;
      if(this.pinned===id){this.clearInspection();return;}
      this.inspectionActive=true;this.focus=id;this.pinned=id;this.pinnedIndex=this.index;
      const value=series.values[this.index];this.axisValue=finite(value)?value:null;
      this.updateOverlay();this.updateValues();
    }
    inspect(p,force=false,selection=false,longPress=false) {
      if(!this.hasData||!this.g||((this.pinObservation||this.stock)&&this.pinned&&!selection&&!longPress))return;
      const q=this.local(p);
      if(q.x<0||q.x>this.w||q.y<0||q.y>this.h)return;
      const index=this.indexAt(q.x);
      const segment=selection||this.stock?null:this.hitSeries(p,13);
      if(this.pinObservation&&!selection&&!longPress&&(!segment||!finite(segment.series.values[index]))){
        if(this.inspectionActive)this.clearInspection(true);
        return;
      }
      if(this.pinObservation&&longPress&&!this.series.some(s=>finite(s.values[index])))return;
      this.inspectionActive=true;this.index=index;
      if((this.pinObservation||this.stock)&&this.pinned&&longPress)this.pinnedIndex=index;
      const t=clamp((this.g.bottom-q.y)/this.g.height,0,1);this.axisValue=this.inverse(this.lo+t*(this.hi-this.lo));
      // Keep the original nearest-day fallback for readouts away from a line; when
      // near a visible segment, the interpolated geometric hit always takes priority.
      this.focus=this.stock?null:selection?(this.pinned||null):!force&&this.pinned?this.pinned:segment?.id||(this.strictHit?null:
        this.series.filter(s=>!s.reference&&finite(s.values[this.index])&&this.Y(s.values[this.index])>=this.g.top&&this.Y(s.values[this.index])<=this.g.bottom)
          .sort((a,b)=>Math.abs(this.Y(a.values[this.index])-q.y)-Math.abs(this.Y(b.values[this.index])-q.y))[0]?.id);
      this.onInspect(this.index,this);this.updateOverlay();this.updateValues();
      root.AtlasInspector.show(this,{date:this.dates[this.index],rows:this.getRows(),x:p.x,y:p.y,axis:`纵轴 ${number(this.axisValue)}${this.unit}`});
    }
    key(e) {
      if(e.key==='Enter'&&this.focus&&this.onOpenSeries){e.preventDefault();this.onOpenSeries(this.focus);return;}
      if(e.key==='Escape'){this.clearInspection();this.onDismiss?.(false,this);return;}
      if(['+','=','-','0','f'].includes(e.key)){e.preventDefault();if(e.key==='0')this.reset();else if(e.key==='f')root.AtlasFullscreen.open(this.host,this.label);else this.zoom(e.key==='-'?1/1.7:1.7);return;}
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
      this.inspectionActive=true;e.preventDefault();if(e.key==='ArrowLeft'||e.key==='ArrowRight')this.setIndex(this.index+(e.key==='ArrowLeft'?-1:1),{reveal:true});
      else this.axisValue=(this.axisValue??this.series[0]?.values[this.index]??0)+(e.key==='ArrowUp'?1:-1)*(this.hi-this.lo)/100;
      this.onInspect(this.index,this);this.updateOverlay();this.updateValues();const r=this.surface.getBoundingClientRect();root.AtlasInspector.show(this,{date:this.dates[this.index],rows:this.getRows(),x:r.right-30,y:r.top+60,axis:`纵轴 ${number(this.axisValue)}${this.unit}`});
    }
    measure() {
      this.w=Math.round(this.surface.getBoundingClientRect().width);let h=chartHeight(this.w,root.innerHeight,this.kind,this.compact);
      const expanded=this.host.closest('.is-fullscreen');
      if(expanded){const stage=expanded.parentElement.getBoundingClientRect().height,readout=this.readout?.getBoundingClientRect().height||0;h=this.compact?Math.max(95,(stage-120-readout)/3-34):Math.max(190,stage-130-readout);}
      this.h=Math.round(h);this.surface.style.height=this.h+'px';this.svg.setAttribute('viewBox',`0 0 ${this.w} ${this.h}`);
      this.g=geometry(this.w,this.h,this.axisLabelWidth);if(this.compact){this.g.top=12;if(this.hideDates)this.g.bottom=this.h-12;}if(this.kind==='candles')this.g.bottom-=volumeReserve(this.g.bottom-this.g.top);
      this.g.height=Math.max(1,this.g.bottom-this.g.top);
    }
    draw() {
      this.measure();if(this.w<100||!this.dates.length)return;
      const key=JSON.stringify([this.w,this.h,this.view,this.yView,this.revision,this.log,document.documentElement.dataset.theme]);
      if(this.sceneKey===key){this.updateOverlay();this.updateValues();return;}this.sceneKey=key;
      this.transform=v=>this.log?(v>-100?Math.log1p(v/100):NaN):v;this.inverse=v=>this.log?Math.expm1(v)*100:v;
      const a=Math.max(0,Math.floor(this.view[0])),b=Math.min(this.dates.length-1,Math.ceil(this.view[1]));
      const data=[...this.series,...(this.band||[]).map(values=>({values})),...(this.stock&&this.kind==='candles'?[{values:this.stock.high},{values:this.stock.low}]:[])];
      this.hasData=this.stock?this.stock.close.slice(a,b+1).some(finite):data.some(s=>s.values.slice(a,b+1).some(v=>finite(v)&&finite(this.transform(v))));
      if(!this.hasData){this.svg.innerHTML=`<text class="axis-label" x="${this.w/2}" y="${this.h/2}" text-anchor="middle">当前区间缺少有效数据</text>`;if(this.values)this.values.innerHTML='';root.AtlasInspector.render(this,{date:this.dates[this.index],rows:[]});this.svg.dataset.axisValue='';return;}
      const extent=data.map(s=>({values:s.values.slice(a,b+1).map(v=>finite(v)?this.transform(v):null)}));if(this.zeroGuide)extent.push({values:[this.transform(0)]});
      [this.lo,this.hi]=this.yView|| (this.domain?this.domain.map(this.transform):bounds(extent,this.kind==='candles'?.065:this.stock ? .05 : this.compact ? .10 : .08));
      const axisTicks=ticks(this.lo,this.hi,this.compact?2:Math.max(4,Math.min(6,Math.floor(this.g.height/65)))),axisLabels=axisTicks.map(v=>axisNumber(this.inverse(v)));
      this.axisLabelWidth=measureAxis(axisLabels);this.g.left=geometry(this.w,this.h,this.axisLabelWidth).left;this.g.width=Math.max(1,this.g.right-this.g.left);
      // Leave room for readable candle bodies at the first and last trading dates.
      const g=this.g,edgeInset=this.stock?(this.kind==='candles'?21:9):0;this.plotXLeft=g.left+edgeInset;this.plotXWidth=Math.max(1,g.width-2*edgeInset);this.X=i=>this.plotXLeft+(this.view[1]===this.view[0]?.5:(i-this.view[0])/(this.view[1]-this.view[0]))*this.plotXWidth;
      this.Y=v=>g.bottom-(this.transform(v)-this.lo)/(this.hi-this.lo)*g.height;
      let html=`<defs><clipPath id="plotClip${this.id}"><rect x="${g.left}" y="${g.top}" width="${g.width}" height="${g.height}"/></clipPath></defs>`;
      for(const v of axisTicks){const y=g.bottom-(v-this.lo)/(this.hi-this.lo)*g.height;html+=`<path class="grid-line" d="M${g.left},${y}H${g.right}"/><text class="axis-label" x="${g.left-7}" y="${y+4}" text-anchor="end">${axisNumber(this.inverse(v))}</text>`;}
      if(this.zeroGuide&&this.lo<=0&&this.hi>=0){const y=this.Y(0);html+=`<path class="zero-guide" d="M${g.left},${y}H${g.right}" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="4 5" opacity=".58"/>`;}
      if(!this.hideDates){const n=this.w<500?3:5;for(let k=0;k<n;k++){const i=clamp(Math.round(this.view[0]+k/(n-1)*(this.view[1]-this.view[0])),0,this.dates.length-1);html+=`<text class="axis-label" x="${g.left+k/(n-1)*g.width}" y="${this.h-9}" text-anchor="${k===0?'start':k===n-1?'end':'middle'}">${this.dates[i].slice(2)}</text>`;}}
      html+=`<g clip-path="url(#plotClip${this.id})"><g class="plot-data">`;
      if(this.band){
        const [low,high]=this.band;
        let lower=[],upper=[];
        const flush=()=>{if(lower.length)html+='<path class="quantile-band" d="M'+lower.concat(upper.reverse()).join('L')+'Z"/>';lower=[];upper=[];};
        for(let i=a;i<=b;i++){
          if(!finite(low[i])||!finite(high[i])){flush();continue;}
          lower.push(this.X(i)+','+this.Y(low[i]));upper.push(this.X(i)+','+this.Y(high[i]));
        }
        flush();
      }
      const completeBar=(i,width)=>this.X(i)-width/2>=g.left+.5&&this.X(i)+width/2<=g.right-.5;
      if(this.kind==='candles'&&this.stock) {
        // On a 20-day desktop chart, thin capped bars otherwise sit far apart.
        // Widen short-range candles while keeping dense histories separated.
        const s=this.stock,cw=Math.max(1,Math.min(38,this.plotXWidth/Math.max(1,this.view[1]-this.view[0]+1)*.75));
        for(let i=a;i<=b;i++){
          if(!completeBar(i,cw))continue;
          const c=s.close[i],o=s.open[i],h=s.high[i],l=s.low[i],color=candleColor(o,c,finite(s.daily?.[i])?s.daily[i]:s.quoted?.[i]);
          if([c,o,h,l].every(finite)){
            const x=this.X(i),yo=this.Y(o),yc=this.Y(c),top=Math.min(yo,yc),bottom=Math.max(yo,yc);
            html+=`<path d="M${x},${this.Y(h)}V${top} M${x},${bottom}V${this.Y(l)}" stroke="${color}" stroke-width="1.1"/>`;
            if(bottom-top<1)html+=`<path d="M${x-cw/2},${top}H${x+cw/2}" stroke="${color}" stroke-width="1.2"/>`;
            else html+=`<rect x="${x-cw/2}" y="${top}" width="${cw}" height="${bottom-top}" fill="${c>o&&cw>=3?'none':color}" stroke="${color}" stroke-width="1.1"/>`;
          }else if(finite(c))html+=`<circle cx="${this.X(i)}" cy="${this.Y(c)}" r="1.6" fill="${color}"/>`;
        }
      }
      for(const s of this.series){if(this.kind==='candles'&&s.id==='price')continue;html+=`<path class="data-line" d="${path(s.values,this.X,this.Y,Math.max(0,a-1),Math.min(this.dates.length-1,b+1))}" data-series="${escape(s.id)}" data-reference="${!!s.reference}" stroke-dasharray="${s.dash||''}" stroke="${s.color||'var(--plot-main)'}" stroke-width="${traceWidth(!!s.reference)}"/>`;}
      if(this.kind==='candles'&&this.stock){
        const s=this.stock,cw=Math.max(1,Math.min(38,this.plotXWidth/Math.max(1,this.view[1]-this.view[0]+1)*.75));
        const {high,low}=visibleExtremes(s,Math.max(0,Math.ceil(this.view[0])),Math.min(this.dates.length-1,Math.floor(this.view[1])),i=>completeBar(i,cw)&&[s.open[i],s.close[i],s.high[i],s.low[i]].every(finite));
        const labels=[];
        for(const [point,isHigh] of [[high,true],[low,false]]){
          if(!point||(!isHigh&&high&&point.value===high.value))continue;
          const k=point.index,x=this.X(k),y=this.Y(point.value),label=number(point.value),width=measureAxis([label])+2;
          const bodyEdge=this.Y(isHigh?Math.max(s.open[k],s.close[k]):Math.min(s.open[k],s.close[k]));
          const barHalf=Math.abs(bodyEdge-y)<4?cw/2:.8;
          const obstacles=[...labels];
          for(let i=a;i<=b;i++){
            const px=this.X(i);if(Math.abs(px-x)>width+60)continue;
            if(i!==k&&finite(s.high[i])&&finite(s.low[i]))obstacles.push({left:px-cw/2,right:px+cw/2,top:this.Y(s.high[i]),bottom:this.Y(s.low[i])});
            for(const line of this.series){
              if(line.id==='price'||i>=b||!finite(line.values[i])||!finite(line.values[i+1]))continue;
              const y0=this.Y(line.values[i]),y1=this.Y(line.values[i+1]);
              obstacles.push({left:px,right:this.X(i+1),top:Math.min(y0,y1),bottom:Math.max(y0,y1)});
            }
          }
          const placement=extremeLabel(x,y,width,g,isHigh,obstacles,barHalf);if(!placement)continue;
          const {side,tx,ly,guide,left,right,top,bottom}=placement;
          html+=`<path class="candle-extreme-guide" d="${guide}"/><text class="candle-extreme" x="${tx}" y="${ly}" dominant-baseline="central" text-anchor="${side===1?'start':'end'}">${label}</text>`;
          labels.push({left,right,top,bottom});
        }
      }
      html+='</g></g>';
      if(this.stock&&this.kind==='candles') {
        const s=this.stock,hasVolume=s.volume.some(finite),volume=hasVolume?s.volume:s.amount;
        const unit=hasVolume?'成交量 / 万股':'成交额 / 亿元',top=g.bottom+10,bottom=this.h-34;
        let max=0;
        for(let i=a;i<=b;i++)if(finite(volume[i]))max=Math.max(max,volume[i]);
        html+=`<text class="axis-unit" x="${g.left}" y="${top+10}">${unit}</text><g class="plot-volume">`;
        const cw=Math.max(1,Math.min(34,this.plotXWidth/Math.max(1,this.view[1]-this.view[0]+1)*.70));
        const availableHeight=Math.max(0,bottom-top-14);
        if(max>0)for(let i=a;i<=b;i++){
          if(!finite(volume[i])||!completeBar(i,cw))continue;
          const h=volume[i]/max*availableHeight,color=candleColor(s.open[i],s.close[i],finite(s.daily?.[i])?s.daily[i]:s.quoted?.[i]);
          html+=`<rect x="${this.X(i)-cw/2}" y="${bottom-h}" width="${cw}" height="${h}" fill="${color}" opacity=".45"/>`;
        }
        html+='</g>';
      }
      this.lastStyleKey=null;this.svg.innerHTML=html+'<g class="plot-overlay"></g>';this.surface.classList.toggle('can-pan',this.canPan());this.surface.classList.toggle('can-pan-y',!!this.yView);this.svg.setAttribute('aria-label',this.label+'；点按或长按查值，双指或滚轮缩放，双击复原。');
      this.svg.dataset.start=String(this.view[0]);this.svg.dataset.end=String(this.view[1]);this.updateOverlay();this.updateValues();
    }
    updateOverlay() {
      const layer=this.svg.querySelector('.plot-overlay');if(!layer||!this.hasData)return;
      const locked=(this.pinObservation||!!this.stock)&&this.pinned&&this.pinnedIndex===this.index;
      const preview=this.inspectionActive&&!locked;
      const i=this.index,g=this.g,focus=this.stock?null:(this.inspectionActive?this.focus:null)||this.pinned||null,value=preview?(this.axisValue??this.series[0]?.values[i]):null;let html='';
      if((preview||locked)&&i>=this.view[0]&&i<=this.view[1]){
        const x=this.X(i);
        if(this.series.length>6)for(const s of this.series)if(s.reference||s.id===focus)html+=`<path class="focus-trace" d="${path(s.values,this.X,this.Y,Math.max(0,Math.floor(this.view[0])-1),Math.min(this.dates.length-1,Math.ceil(this.view[1])+1))}" clip-path="url(#plotClip${this.id})" fill="none" stroke="${s.color||'var(--plot-main)'}" stroke-width="${traceWidth(!!s.reference,s.id===focus)}" stroke-dasharray="${s.dash||''}"/>`;
        if(preview||(this.stock&&locked))html+=`<path class="crosshair${locked?' is-locked':''}" d="M${x},${g.top}V${this.stock?this.h-34:g.bottom}"/>`;
        const marks=this.series.filter(s=>(this.series.length<=8||s.reference||s.id===focus)&&(!this.stock||s.id!=='price')&&finite(s.values[i])&&this.Y(s.values[i])>=g.top&&this.Y(s.values[i])<=g.bottom);
        // Draw the focused observation last, even when several values coincide.
        for(const s of [...marks.filter(s=>s.id!==focus),...marks.filter(s=>s.id===focus)])html+=`<circle cx="${x}" cy="${this.Y(s.values[i])}" r="${s.id===focus?(locked?5.5:4.5):3.2}" fill="${s.color||'var(--plot-main)'}" stroke="var(--bg)" stroke-width="${s.id===focus?1.8:1.3}"${s.id===focus?' class="selected-observation"':''}/>`;
      }
      if(finite(value)&&this.Y(value)>=g.top&&this.Y(value)<=g.bottom){const y=this.Y(value),tagWidth=Math.max(g.left-5,Math.ceil(measureAxis([number(value)])+10));html+=`<path class="crosshair" d="M${g.left},${y}H${g.right}"/><rect class="axis-tag" x="0" y="${y-11}" width="${tagWidth}" height="22" rx="2"/><text class="axis-tag-text" x="${tagWidth-5}" y="${y+4}" text-anchor="end">${number(value)}</text>`;}
      if(this.brush){const left=clamp(Math.min(...this.brush),g.left,g.right),right=clamp(Math.max(...this.brush),g.left,g.right);html+=`<rect class="zoom-brush" x="${left}" y="${g.top}" width="${right-left}" height="${g.height}"/>`;}
      layer.innerHTML=html;const dark=document.documentElement.dataset.theme==='dark',styleKey=this.revision+'|'+focus+'|'+dark;if(this.lastStyleKey!==styleKey){const references=new Set(this.series.filter(s=>s.reference).map(s=>s.id));for(const line of this.svg.querySelectorAll('[data-series]')){const active=line.dataset.series===focus,reference=references.has(line.dataset.series);line.style.opacity=String(chartTraceOpacity({stock:!!this.stock,keepSeriesVisible:this.keepSeriesVisible,compact:this.compact,count:this.series.length,focus:!!focus,reference,active,dark}));line.style.strokeWidth=active?String(traceWidth(reference,true)):'';}this.lastStyleKey=styleKey;}this.svg.dataset.date=this.dates[i];this.svg.dataset.axisValue=finite(value)?String(value):'';
    }
    updateValues() {
      const i=this.index,time=this.host.querySelector('.chart-date');if(time){time.textContent=this.dates[i];time.dateTime=this.dates[i];}
      const unpin=this.host.querySelector('.mini-chart-unpin');if(unpin){unpin.disabled=!this.pinned;unpin.style.visibility=this.pinned?'visible':'hidden';}
      const range=this.host.querySelector('.chart-window');if(range)range.textContent=this.canPanX()?`${this.dates[Math.ceil(this.view[0])]} — ${this.dates[Math.floor(this.view[1])]}`:'';
      root.AtlasInspector.render(this,{date:this.dates[i],rows:this.getRows(),focus:this.pinned||(this.inspectionActive?this.focus:null),detailFocus:this.focus});
      if(!this.values)return;
      this.values.innerHTML=this.series.map(s=>`<div><dt><i style="background:${s.color||'var(--plot-main)'}"></i>${escape(s.name)}</dt><dd>${number(s.values[i])}<small>${finite(s.values[i])?escape(this.unit):''}</small></dd>${s.removable?`<button data-remove-series="${escape(s.id)}" aria-label="移除${escape(s.name)}">×</button>`:''}</div>`).join('');
    }
  }
  root.AtlasCharts={candleColor,chartTraceOpacity,Chart,geometry,axisNumber,measureAxis,bounds,ticks,path,escape,number,finite,clamp,rankLatest,seriesStyle,traceWidth,traceOpacity,zoomDomain,nearestPolylineSegment,autoVisibleRange,chartHeight,volumeReserve,visibleExtremes,extremeLabel,returnToLatest};
  if(typeof module!=='undefined')module.exports={candleColor,chartTraceOpacity,Chart,geometry,axisNumber,bounds,ticks,path,rankLatest,seriesStyle,traceWidth,traceOpacity,zoomDomain,nearestPolylineSegment,autoVisibleRange,chartHeight,volumeReserve,visibleExtremes,extremeLabel,returnToLatest};
})(globalThis);
