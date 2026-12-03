'use strict';
(function(root) {
  const {escape:esc,number:num,finite,clamp}=root.AtlasCharts;
  const toolbar=label=>`<div class="plot-toolbar"><div><time class="chart-date"></time><span>${esc(label)}</span></div><div class="plot-actions"><button data-map-action="out" aria-label="缩小">−</button><button data-map-action="in" aria-label="放大">＋</button><button data-map-action="reset">复原</button><button data-map-action="expand">⛶ 全屏</button></div></div>`;
  function rgb(text){if(text.trim().startsWith('#')){let h=text.trim().slice(1);if(h.length===3)h=[...h].map(c=>c+c).join('');return[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));}return(text.match(/[\d.]+/g)||[0,0,0]).slice(0,3).map(Number);}
  const heatSortOptions={'20':'近20日相对收益','5':'近5日相对收益','1':'当日相对收益',path:'区间累计相对收益'};
  function heatSortValues(market,history,industry,sort){
    const last=a=>a?.at(-1),difference=(a,b)=>finite(a)&&finite(b)?a-b:null,field=sort==='path'?'path':'momentum';
    if(history){const sector=market.sectors.find(s=>s.name===industry),base=last(sector?.series[field]);return new Map(history.stocks.map(s=>[s.code,difference(last(s.tracks[field]),base)]));}
    const base=last(market.pool[field]);return new Map(market.sectors.map(s=>[s.name,difference(last(s.series[field]),base)]));
  }
  function rankHeatRows(rows,scores){return root.AtlasCharts.rankLatest(rows,r=>scores.get(r.id||r.name));}
  // Viewport coordinates keep labels complete while ticks retain their true date positions.
  function heatAxisLabels(dates,cell,left,width,measure){
    if(!dates.length||!(cell>0)||!(width>0))return [];
    const n=dates.length,first=clamp(Math.ceil(left/cell-.5),0,n-1),last=clamp(Math.floor((left+width)/cell-.5),first,n-1);
    function label(i){const text=dates[i].slice(2),w=measure(text),tick=clamp((i+.5)*cell-left,0,width),x=clamp(tick,w/2+2,Math.max(w/2+2,width-w/2-2));return {i,text,tick,x,w};}
    const a=label(first),b=label(last);if(a.w+4>width)return [];
    if(first===last||b.x-b.w/2<a.x+a.w/2+8)return [last===n-1?b:a];
    const out=[a],gap=8,stride=Math.max(1,Math.ceil(82/cell));
    for(let i=first+stride;i<last;i+=stride){const c=label(i),prev=out.at(-1);if(c.x-c.w/2>=prev.x+prev.w/2+gap&&c.x+c.w/2+gap<=b.x-b.w/2)out.push(c);}
    out.push(b);return out;
  }
  class Heatmap {
    constructor(host,options) {
      this.host=host;Object.assign(this,{rowHeight:30,index:options.dates.length-1},options);this.readoutMode='cell';this.fitted=false;this.firstPosition=true;this.rowType=this.rowType||'行业';this.abort=new AbortController();host.classList.add('heatmap-host');
      host.innerHTML=toolbar('时间轴滚轮或双指缩放 · 向左浏览历史')+'<div class="chart-readout"></div><p class="heat-empty plot-empty" hidden>当前样本没有可显示数据，请调整区间或样本口径。</p><div class="heat-layout"><div class="heat-corner">行业</div><div class="heat-head" title="在时间轴上滚轮缩放日期"><canvas></canvas></div><div class="heat-names"><div></div></div><div class="heat-scroll"><div class="heat-stage"><canvas aria-label="完整行业时间热力图" tabindex="0"></canvas><div class="heat-cursor"></div><div class="heat-selection" hidden></div></div></div></div><p class="map-caption"></p>';
      if(this.sort&&this.onSort){
        const bar=document.createElement('div');bar.className='heat-sortbar';
        bar.innerHTML='<label>排序<select aria-label="热力图排序" data-heat-sort>'+['20','5','1','path'].map(k=>'<option value="'+k+'">'+heatSortOptions[k]+'</option>').join('')+'</select></label><span class="heat-sort-note">降序 · '+esc(this.dates.at(-1))+'</span><span class="heat-sort-status" role="status"></span>';
        host.querySelector('.chart-readout').before(bar);this.sortBar=bar;this.sortSelect=bar.querySelector('select');this.sortSelect.value=this.sort;
        this.sortSelect.addEventListener('change',()=>this.changeSort(this.sortSelect.value),{signal:this.abort.signal});
      }
      this.surface=host.querySelector('.heat-scroll');this.canvas=this.surface.querySelector('canvas');this.stage=this.surface.firstElementChild;this.header=host.querySelector('.heat-head canvas');this.names=host.querySelector('.heat-names>div');root.AtlasInspector.mount(this);
      this.renderNames();this.names.addEventListener('click',e=>{const b=e.target.closest('[data-heat-row]');if(b)this.onOpenSeries?.(this.rows[Number(b.dataset.heatRow)].id||this.rows[Number(b.dataset.heatRow)].name);},{signal:this.abort.signal});
      host.querySelector('.heat-corner').textContent=this.rowType;
      host.addEventListener('click',e=>{const a=e.target.closest('[data-map-action]')?.dataset.mapAction;if(a==='in')this.zoom(1.8);if(a==='out')this.zoom(1/1.8);if(a==='reset')this.reset();if(a==='expand')root.AtlasFullscreen.open(host,this.label||this.rowType+'时间热力图');},{signal:this.abort.signal});
      this.surface.addEventListener('scroll',()=>{if(this.scrollFrame)return;this.scrollFrame=requestAnimationFrame(()=>{this.scrollFrame=0;this.drawHeader();this.names.style.transform=`translateY(${-this.surface.scrollTop}px)`;this.navigator?.update();});},{passive:true,signal:this.abort.signal});
       this.wheelBatch=root.AtlasWheelBatch((factor,p)=>this.zoom(factor,p));
       host.querySelector('.heat-head').addEventListener('wheel',e=>{if(!e.deltaY)return;e.preventDefault();this.wheelBatch.push(Math.exp(-e.deltaY*.002),{x:e.clientX,y:e.clientY});},{passive:false,signal:this.abort.signal});
       this.surface.addEventListener('wheel',e=>{if((!e.ctrlKey&&!e.metaKey)||!e.deltaY)return;e.preventDefault();this.wheelBatch.push(Math.exp(-e.deltaY*.002),{x:e.clientX,y:e.clientY});},{passive:false,signal:this.abort.signal});
      this.gesture=new root.AtlasGesture(this.surface,{owner:this,dismiss:keep=>this.clearInspection(keep),wheel:false,inspect:p=>this.inspect(p),tap:p=>this.select(p),immediateTap:true,end:(p,start)=>{if(start&&Math.hypot(p.x-start.x,p.y-start.y)<7)this.select(p);},zoom:(f,p)=>this.zoom(f,p),reset:()=>this.reset(),canPan:()=>false});
      this.canvas.addEventListener('keydown',e=>{if(e.key==='Escape'){this.clearInspection();return;}if(e.key==='Enter'&&this.rows[this.row]){e.preventDefault();this.onOpenSeries?.(this.rows[this.row].id||this.rows[this.row].name);return;}if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();this.inspectionActive=true;if(e.key==='ArrowUp'||e.key==='ArrowDown')this.pinned=null;this.index=clamp(this.index+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0),0,this.dates.length-1);this.row=clamp((this.row??0)+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0),0,this.rows.length-1);this.onInspect?.(this.index,this);this.updateCursor();const r=this.surface.getBoundingClientRect();this.show({x:r.left+r.width/2,y:r.top+50});},{signal:this.abort.signal});
      this.observer=new ResizeObserver(()=>{this.draw();this.navigator?.update();});this.observer.observe(this.surface);window.addEventListener('resize',()=>{this.draw();this.navigator?.update();},{signal:this.abort.signal});this.draw();this.navigator=new root.AtlasTimeNavigator(host,{getRange:()=>this.visibleRange(),getLength:()=>this.dates.length,getDates:()=>this.dates,onChange:(a,b,mode)=>this.navigate(a,b,mode)});
    }
    destroy(){this.wheelBatch?.cancel();if(this.scrollFrame)cancelAnimationFrame(this.scrollFrame);this.navigator?.destroy();this.gesture.destroy();this.observer.disconnect();this.abort.abort();}
    setIndex(index){this.index=clamp(index,0,this.dates.length-1);this.updateCursor();if(this.firstPosition&&this.cellWidth){this.resetIndex=this.dates.length-1;this.surface.scrollLeft=Math.max(0,this.surface.scrollWidth-this.surface.clientWidth);this.firstPosition=false;this.drawHeader();}this.navigator?.update();}
    visibleRange(){if(this.dates.length<2)return[0,0];const width=this.surface.clientWidth,cell=this.cellWidth||1,n=this.dates.length,start=clamp(this.surface.scrollLeft/cell,0,n-1);return[start,Math.max(start,clamp((this.surface.scrollLeft+width)/cell-1,0,n-1))];}
    navigate(a,b,mode){const width=this.surface.clientWidth,n=this.dates.length;if(!width||!n)return;if(mode==='left'||mode==='right'){const fit=width/n;this.cellWidth=clamp(width/Math.max(1,b-a+1),fit,40);this.fitted=this.cellWidth<=fit+.001;this.draw();}this.surface.scrollLeft=a*this.cellWidth;const index=clamp(Math.floor((this.surface.scrollLeft+width-.1)/this.cellWidth),0,n-1);if(index!==this.index){this.index=index;this.onInspect?.(index,this);this.updateCursor();}this.navigator?.update();}
    async changeSort(sort){
      if(!Object.hasOwn(heatSortOptions,sort)||sort===this.sort)return;
      const select=this.sortSelect,status=this.sortBar.querySelector('.heat-sort-status');select.disabled=true;status.textContent='排序中…';
      try{const rows=await this.onSort(sort);if(this.abort.signal.aborted)return;this.sort=sort;this.setRows(rows);this.onSorted?.(sort);status.textContent='';}
      catch(error){if(this.abort.signal.aborted)return;select.value=this.sort;status.textContent='排序失败，请重试';}
      finally{if(!this.abort.signal.aborted)select.disabled=false;}
    }
    drawHeader(){
      const width=this.surface.clientWidth;if(!width||!this.cellWidth)return;
      const dpr=Math.min(devicePixelRatio||1,2);this.header.width=Math.ceil(width*dpr);this.header.height=28*dpr;this.header.style.width=width+'px';this.header.style.height='28px';this.header.style.transform='';
      const c=this.header.getContext('2d');c.scale(dpr,dpr);c.font='11px "Segoe UI","Microsoft YaHei"';c.fillStyle=getComputedStyle(this.host).getPropertyValue('--muted');c.textAlign='center';
      this.headerLabels=heatAxisLabels(this.dates,this.cellWidth,this.surface.scrollLeft,width,t=>c.measureText(t).width);
      for(const label of this.headerLabels){c.fillText(label.text,label.x,17);c.fillRect(label.tick,23,1,4);}
      this.header.setAttribute('aria-label',this.headerLabels.map(l=>this.dates[l.i]).join('，'));
    }
    renderNames(){this.names.innerHTML=this.rows.map((r,i)=>`<button data-heat-row="${i}" title="查看${esc(r.name)} ${esc(r.detail||'')}">${esc(r.name)} ↗</button>`).join('');}
    setRows(rows){const id=this.pinned||(this.inspectionActive&&(this.rows[this.row]?.id||this.rows[this.row]?.name));this.rows=rows;if(!rows.some(r=>(r.id||r.name)===this.pinned))this.pinned=null;const row=id?rows.findIndex(r=>(r.id||r.name)===id):-1;this.row=row<0?undefined:row;this.renderNames();this.draw();}
    draw() {
      const empty=!this.rows.length;this.host.querySelector('.heat-empty').hidden=!empty;this.host.querySelector('.heat-layout').hidden=empty;if(empty){this.host.dataset.columns=this.dates.length;this.host.dataset.rows='0';this.row=undefined;this.focus=null;root.AtlasInspector.render(this,{date:this.dates[this.index],rows:this.inspectionRows(this.index)});return;}
      const width=this.surface.clientWidth;if(!width)return;
      const fit=width/this.dates.length;if(!this.cellWidth){this.cellWidth=fit>=4?fit:Math.max(5,Math.min(8,width/60));this.fitted=this.cellWidth<=fit+.001;}else if(this.fitted)this.cellWidth=fit;
      const w=Math.max(width,Math.ceil(this.cellWidth*this.dates.length)),h=this.rows.length*this.rowHeight;
      const style=getComputedStyle(this.host),base=rgb(style.getPropertyValue('--surface')),rise=rgb(style.getPropertyValue('--rise')),fall=rgb(style.getPropertyValue('--fall'));
      this.canvas.width=w;this.canvas.height=h;this.canvas.style.width=w+'px';this.canvas.style.height=h+'px';this.stage.style.width=w+'px';this.stage.style.height=h+'px';
      const ctx=this.canvas.getContext('2d'),limit=this.window===1?5:18,missing=style.getPropertyValue('--subtle').trim();
      // Cache data colors at one pixel per date, with the original row height
      // and row gap. Scale only horizontally; never interpolate heat colors.
      const stamp=JSON.stringify([base,rise,fall,missing,this.metric,this.window,this.rowHeight,this.dates.length]);
      if(!this.heatRaster||this.rasterRows!==this.rows||this.rasterStamp!==stamp){
        const raster=this.heatRaster||document.createElement('canvas');raster.width=this.dates.length;raster.height=h;
        const c=raster.getContext('2d');
        for(let r=0;r<this.rows.length;r++)for(let d=0;d<this.dates.length;d++){const value=this.rows[r].values[d],strength=this.metric==='breadth'?(value-50)/50:value/limit,t=finite(value)?Math.min(1,Math.abs(strength))*.8+.08:0,to=strength>=0?rise:fall;c.fillStyle=finite(value)?`rgb(${base.map((v,i)=>Math.round(v+(to[i]-v)*t)).join(',')})`:missing;c.fillRect(d,r*this.rowHeight,1,this.rowHeight-3);}
        this.heatRaster=raster;this.rasterRows=this.rows;this.rasterStamp=stamp;
      }
      ctx.imageSmoothingEnabled=false;ctx.drawImage(this.heatRaster,0,0,this.cellWidth*this.dates.length,h);
      this.drawHeader();
      this.host.querySelector('.map-caption').textContent=`${this.dates[0]} — ${this.dates.at(-1)} · ${this.dates.length}个交易日 × ${this.rows.length}${this.rowType==='股票'?'只股票':'个行业'} · ${this.metric==='relative'?'绿色落后，红色领先':this.metric==='breadth'?'以50%为中心，红色较高':'绿色下跌，红色上涨'}`;
      if(this.host.classList.contains('is-fullscreen')){const h=Math.max(160,this.host.parentElement.clientHeight-215-this.readout.getBoundingClientRect().height-(this.sortBar?.getBoundingClientRect().height||0));this.surface.style.maxHeight=h+'px';this.names.parentElement.style.maxHeight=h+'px';}else{this.surface.style.maxHeight='';this.names.parentElement.style.maxHeight='';}
      this.host.dataset.columns=this.dates.length;this.host.dataset.rows=this.rows.length;this.updateCursor();this.navigator?.update();
    }
    reset(){this.wheelBatch?.cancel();const width=this.surface.clientWidth;if(!width||!this.dates.length)return;const fit=width/this.dates.length;this.cellWidth=fit>=4?fit:Math.max(5,Math.min(8,width/60));this.fitted=this.cellWidth<=fit+.001;this.draw();this.surface.scrollLeft=Math.max(0,this.surface.scrollWidth-this.surface.clientWidth);this.surface.scrollTop=0;this.drawHeader();this.navigator?.update();}
    zoom(factor,p) {
      const r=this.surface.getBoundingClientRect(),x=p?clamp(p.x-r.left,0,r.width):r.width,anchor=(this.surface.scrollLeft+x)/this.cellWidth;
      const min=this.surface.clientWidth/this.dates.length;this.cellWidth=clamp(this.cellWidth*factor,min,40);this.fitted=this.cellWidth<=min+.001;this.draw();this.surface.scrollLeft=anchor*this.cellWidth-x;this.drawHeader();this.navigator?.update();
    }
    updateCursor(){this.host.querySelector('.chart-date').textContent=this.dates[this.index];this.surface.querySelector('.heat-cursor').hidden=!this.inspectionActive;this.surface.querySelector('.heat-cursor').style.left=(this.index+.5)*this.cellWidth+'px';const cell=this.surface.querySelector('.heat-selection');cell.hidden=!this.inspectionActive||this.row===undefined;if(this.row!==undefined){Object.assign(cell.style,{left:this.index*this.cellWidth+'px',top:this.row*this.rowHeight+'px',width:Math.max(2,this.cellWidth)+'px',height:this.rowHeight-3+'px'});}this.focus=this.rows[this.row]?.id||this.rows[this.row]?.name;const activeFocus=this.inspectionActive?this.focus:null;root.AtlasInspector.render(this,{date:this.dates[this.index],rows:this.inspectionRows(this.index,this.row),focus:activeFocus,detailFocus:activeFocus});}
    clearInspection(keepReadout=false){
      const wasInspecting=!!this.inspectionActive;
      if(keepReadout&&this.pinned){
        const row=this.rows.findIndex(r=>(r.id||r.name)===this.pinned);
        this.row=row>=0?row:undefined;this.inspectionActive=row>=0;
      }else{
        this.inspectionActive=false;
        this.row=undefined;this.focus=null;
        if(!keepReadout)this.pinned=null;
        if(wasInspecting&&this.index!==this.dates.length-1){
          this.index=this.dates.length-1;this.onInspect?.(this.index,this);
        }
      }
      this.updateCursor();
    }
    select(p){
      const previous={index:this.index,row:this.row,focus:this.focus,pinned:this.pinned,inspectionActive:this.inspectionActive};
      this.inspect(p,true);
      if(this.pinned&&this.pinned===this.focus)this.clearInspection();
      else{this.pinned=this.focus||null;this.updateCursor();}
      return ()=>{Object.assign(this,previous);this.onInspect?.(this.index,this);this.updateCursor();};
    }
    inspect(p,force=false){this.inspectionActive=true;const r=this.surface.getBoundingClientRect();this.index=clamp(Math.floor((p.x-r.left+this.surface.scrollLeft)/this.cellWidth),0,this.dates.length-1);this.row=!force&&this.pinned?this.rows.findIndex(row=>(row.id||row.name)===this.pinned):clamp(Math.floor((p.y-r.top+this.surface.scrollTop)/this.rowHeight),0,this.rows.length-1);this.onInspect?.(this.index,this);this.updateCursor();this.show(p);}
    show(p){root.AtlasInspector.show(this,{date:this.dates[this.index],rows:this.inspectionRows(this.index,this.row),x:p.x,y:p.y});}
  }
  function rotationSettings(window){return{lag:window===1?1:5,trailStep:window<=5?1:window===10?2:5};}
  // Sample actual observations; daily mode remains available without artificial smoothing.
  function rotationTrail(row,index,step=5,count=5){
    const out=[];for(let n=count-1;n>=0;n--){const i=index-n*step;if(i>=0)out.push({index:i,x:row.x[i],y:row.y[i]});}return out;
  }
  let scatterId=0;
  class Scatter {
    constructor(host,options) {
      this.host=host;Object.assign(this,options);Object.assign(this,rotationSettings(this.lookback));this.index=this.dates.length-1;this.independentDate=true;this.id=++scatterId;this.abort=new AbortController();
      host.classList.add('scatter-host');
      host.innerHTML=toolbar('行业强弱与变化方向').replace('<div class="plot-actions">','<div class="plot-actions">'+root.AtlasAxisControls('value'))+`<div class="rotation-controls"><div class="rotation-pickers"><label><span class="sr-only">轮动观察窗口</span><select class="rotation-window">${[1,5,10,20,60].map(n=>`<option value="${n}" ${this.lookback===n?'selected':''}>${n===1?'当日':n+'日'}轮动</option>`).join('')}</select></label><label><span class="sr-only">固定观察行业</span><select class="rotation-industry"><option value="">指向行业查看轨迹</option></select></label></div><div class="rotation-timeline"><button data-time="prev" aria-label="前一交易日">‹</button><button data-time="play" aria-label="播放行业轮动">播放</button><button data-time="next" aria-label="后一交易日">›</button><input type="range" min="0" max="${this.dates.length-1}" step="1" value="${this.index}" aria-label="轮动时间"><span class="timeline-extent">${this.dates[0].slice(0,7)} — ${this.dates.at(-1).slice(0,7)}</span></div></div><div class="chart-readout"></div><div class="chart-canvas"><svg class="atlas-scatter" tabindex="0" role="img"></svg><div class="rotation-input" aria-hidden="true"></div></div><p class="rotation-explanation">横轴：近${this.lookback}日行业收益减股票池收益；纵轴：这项超额近${this.lag}日的变化。右侧跑赢，上方改善。仅展示当前观察行业的轨迹，每${this.trailStep}个交易日一个点，箭头指向当前日期。拖动上方时间轴可跨月查看。</p>`;
      this.surface=host.querySelector('.chart-canvas');this.svg=host.querySelector('svg');this.timeline=host.querySelector('input[type=range]');this.zoomAxis='both';root.AtlasInspector.mount(this);
      this.fillIndustryPicker();
      host.addEventListener('click',e=>{const mode=e.target.closest('[data-zoom-axis]');if(mode){this.zoomAxis=mode.dataset.zoomAxis;root.AtlasApplyZoomAxis(host,this.zoomAxis);return;}const a=e.target.closest('[data-map-action]')?.dataset.mapAction;if(a==='in')this.zoom(1.6,null,this.zoomAxis);if(a==='out')this.zoom(1/1.6,null,this.zoomAxis);if(a==='reset')this.reset();if(a==='expand')root.AtlasFullscreen.open(host,'行业轮动 · 独立时间轴');const t=e.target.closest('[data-time]')?.dataset.time;if(t==='play')this.play();if(t==='prev'||t==='next'){this.pause();this.setIndex(this.index+(t==='prev'?-1:1));}},{signal:this.abort.signal});
      this.timelineBatch=root.AtlasFrameLatest(i=>this.setIndex(i));
      this.timeline.addEventListener('input',()=>{this.pause();this.timelineBatch.push(Number(this.timeline.value));},{signal:this.abort.signal});
      this.timeline.addEventListener('change',()=>this.timelineBatch.flush(),{signal:this.abort.signal});
      host.querySelector('.rotation-window').addEventListener('change',e=>{this.pause();this.onWindow(Number(e.target.value));},{signal:this.abort.signal});
      host.querySelector('.rotation-industry').addEventListener('change',e=>{this.pinned=e.target.value;this.focus=this.pinned;this.inspectionActive=!!this.focus;this.draw();},{signal:this.abort.signal});
      this.gesture=new root.AtlasGesture(this.surface,{owner:this,dismiss:keep=>this.clearInspection(keep),touchInspect:true,scrub:true,batchDrag:true,start:()=>{this.dragDomain=this.domain&&[...this.domain];this.dragOffset=null;},inspect:p=>this.inspect(p),tap:p=>this.pick(p),immediateTap:true,end:()=>this.finishPan(),finishTouch:()=>this.finishPan(),cancel:()=>this.cancelPan(),drag:(p,start)=>{if(this.zoomed&&this.dragDomain)this.previewPan(p.x-start.x,p.y-start.y);else this.inspect(p);},canPan:()=>this.zoomed,zoom:(f,p,wheel)=>this.zoom(f,p,wheel?this.axisAt(p):this.zoomAxis),pinch:(f,from,to)=>this.zoom(f,from,this.zoomAxis,to),reset:()=>this.reset()});
      this.svg.addEventListener('keydown',e=>{if(e.key==='Escape'){this.clearInspection();return;}if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();this.pause();this.setIndex(this.index+(e.key==='ArrowLeft'?-1:1));}if(e.key==='0')this.reset();const name=e.target.closest('[data-point]')?.dataset.point;if(name&&['Enter',' '].includes(e.key)){e.preventDefault();this.pinned=name;this.focus=name;this.inspectionActive=true;this.draw();}},{signal:this.abort.signal});
      this.observer=new ResizeObserver(()=>this.draw());this.observer.observe(this.surface);window.addEventListener('resize',()=>this.draw(),{signal:this.abort.signal});this.draw();
    }
    destroy(){this.pause();this.timelineBatch?.cancel();this.gesture.destroy();this.observer.disconnect();this.abort.abort();}
    pause(){clearInterval(this.timer);this.timer=null;const b=this.host.querySelector('[data-time=play]');if(b){b.textContent='播放';b.setAttribute('aria-pressed','false');}}
    play(){if(this.timer){this.pause();return;}if(this.index===this.dates.length-1){const first=this.dates.findIndex((_,i)=>this.rows.some(r=>finite(r.x[i])&&finite(r.y[i])));this.setIndex(Math.max(0,first));}const b=this.host.querySelector('[data-time=play]');b.textContent='暂停';b.setAttribute('aria-pressed','true');this.timer=setInterval(()=>{if(this.index>=this.dates.length-1){this.pause();return;}this.setIndex(this.index+1);},320);}
    setIndex(i){this.index=clamp(i,0,this.dates.length-1);this.timeline.value=this.index;this.timeline.setAttribute('aria-valuetext',this.dates[this.index]);this.onDate?.(this.dates[this.index]);this.fillIndustryPicker();if(!this.zoomed)this.domain=null;this.draw();}
    fillIndustryPicker(){const el=this.host.querySelector('.rotation-industry');el.innerHTML='<option value="">指向行业查看轨迹</option>'+root.AtlasCharts.rankLatest(this.rows.filter(r=>this.selected.has(r.name)&&r.first>=0&&r.first<=this.index),r=>r.x[this.index]).map(r=>`<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('');el.value=this.pinned||'';}
    setSelection(selected){this.selected=selected;if(!selected.has(this.focus)){this.focus='';this.pinned='';}this.domain=null;this.zoomed=false;this.zoomedAxes={x:false,y:false};this.fillIndustryPicker();this.draw();}
    previewPan(dx,dy){
      if(!this.g||!this.dragDomain)return;
      const x=this.zoomedAxes?.x?dx:0,y=this.zoomedAxes?.y?dy:0;
      this.dragOffset=[x,y];
      this.svg.querySelector('.rotation-data')?.setAttribute('transform',`translate(${x} ${y})`);
      const label=this.svg.querySelector('.point-label');if(label)label.style.opacity='0';
    }
    cancelPan(){this.dragOffset=null;this.svg.querySelector('.rotation-data')?.removeAttribute('transform');const label=this.svg.querySelector('.point-label');if(label)label.style.opacity='';}
    finishPan(){
      const offset=this.dragOffset,start=this.dragDomain;this.cancelPan();
      if(!offset||!start||!this.g||!offset.some(Boolean))return;
      const dx=offset[0]/this.g.width*(start[1]-start[0]),dy=offset[1]/this.g.height*(start[3]-start[2]);
      this.domain=[start[0]-dx,start[1]-dx,start[2]+dy,start[3]+dy];this.draw();
    }
    reset(){this.cancelPan();this.zoomed=false;this.zoomedAxes={x:false,y:false};this.domain=null;this.draw();}
    axisAt(p){if(!p||!this.g)return this.zoomAxis;const r=this.surface.getBoundingClientRect(),x=p.x-r.left,y=p.y-r.top;if(x<this.g.left)return 'y';if(y>this.g.bottom)return 'x';return this.zoomAxis;}
    zoom(factor,p,axis='both',to=p){if(!this.domain||!finite(factor)||factor<=0)return;const r=this.surface.getBoundingClientRect(),fx=p?clamp((p.x-r.left-this.g.left)/this.g.width,0,1):.5,fy=p?clamp((this.g.bottom-(p.y-r.top))/this.g.height,0,1):.5,[a,b,c,d]=this.domain,x=a+(b-a)*fx,y=c+(d-c)*fy,w=axis==='y'?b-a:(b-a)/factor,h=axis==='x'?d-c:(d-c)/factor;if(w<.001||h<.001||w>1e5||h>1e5)return;const dx=p&&to&&axis!=='y'?(to.x-p.x)/this.g.width*w:0,dy=p&&to&&axis!=='x'?(to.y-p.y)/this.g.height*h:0;this.domain=[x-w*fx-dx,x+w*(1-fx)-dx,y-h*fy+dy,y+h*(1-fy)+dy];this.zoomed=true;this.zoomedAxes=this.zoomedAxes||{x:false,y:false};if(axis!=='y')this.zoomedAxes.x=true;if(axis!=='x')this.zoomedAxes.y=true;this.draw();}
    draw(){
      this.w=Math.round(this.surface.getBoundingClientRect().width);if(this.w<100)return;
      this.h=360;
      if(this.host.classList.contains('is-fullscreen')){let used=20;for(const child of this.host.children)if(child!==this.surface)used+=child.getBoundingClientRect().height;this.h=Math.max(160,this.host.parentElement.clientHeight-used);}
      this.surface.style.height=this.h+'px';this.svg.setAttribute('viewBox',`0 0 ${this.w} ${this.h}`);this.g=root.AtlasCharts.geometry(this.w,this.h);
      const visible=this.rows.filter(r=>this.selected.has(r.name));
      this.points=visible.map(row=>({...row,x:row.x[this.index],y:row.y[this.index]})).filter(p=>finite(p.x)&&finite(p.y));
      if(!this.domain){let x=1,y=1;for(const row of visible)for(let i=Math.max(0,this.index-this.trailStep*4);i<=this.index;i++){if(finite(row.x[i]))x=Math.max(x,Math.abs(row.x[i]));if(finite(row.y[i]))y=Math.max(y,Math.abs(row.y[i]));}const nice=v=>{const n=v*1.1,p=10**Math.floor(Math.log10(n));return([1,2,3,5,8,10].find(k=>k>=n/p)||10)*p;};x=nice(x);y=nice(y);this.domain=[-x,x,-y,y];}
      const [a,b,c,d]=this.domain;this.g=root.AtlasCharts.geometry(this.w,this.h,root.AtlasCharts.measureAxis(root.AtlasCharts.ticks(c,d,3).map(root.AtlasCharts.axisNumber)));this.g.top=24;this.g.height=this.g.bottom-this.g.top;const g=this.g;this.X=x=>g.left+(x-a)/(b-a)*g.width;this.Y=y=>g.bottom-(y-c)/(d-c)*g.height;
      const clip='rotationClip'+this.id,arrow='rotationArrow'+this.id;
      let html=`<defs><clipPath id="${clip}"><rect x="${g.left}" y="${g.top}" width="${g.width}" height="${g.height}"/></clipPath><marker id="${arrow}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0L10,5L0,10" fill="var(--plot-gold)"/></marker></defs>`;
      for(const v of root.AtlasCharts.ticks(a,b,3))html+=`<path class="grid-line" d="M${this.X(v)},${g.top}V${g.bottom}"/><text class="axis-label" x="${this.X(v)}" y="${this.h-10}" text-anchor="${this.X(v)<g.left+24?'start':this.X(v)>g.right-24?'end':'middle'}">${root.AtlasCharts.axisNumber(v)}</text>`;
      for(const v of root.AtlasCharts.ticks(c,d,3))html+=`<path class="grid-line" d="M${g.left},${this.Y(v)}H${g.right}"/><text class="axis-label" x="${g.left-7}" y="${this.Y(v)+4}" text-anchor="end">${root.AtlasCharts.axisNumber(v)}</text>`;
      if(a<=0&&b>=0)html+=`<path class="zero-line" d="M${this.X(0)},${g.top}V${g.bottom}"/>`;if(c<=0&&d>=0)html+=`<path class="zero-line" d="M${g.left},${this.Y(0)}H${g.right}"/>`;
      html+=`<text class="axis-unit" x="${g.left}" y="13">超额改善 / 百分点</text><text class="axis-unit" x="${g.right}" y="${this.h-26}" text-anchor="end">${this.lookback}日超额 / 百分点</text>`;
      const quadrant=(x,y,text)=>`<text class="quadrant-label" x="${x}" y="${y}">${text}</text>`;
      html+=quadrant(g.left+8,g.top+18,'落后改善')+quadrant(g.right-70,g.top+18,'领先增强')+quadrant(g.left+8,g.bottom-13,'落后走弱')+quadrant(g.right-70,g.bottom-13,'领先减弱');
      html+=`<g clip-path="url(#${clip})"><g class="rotation-data">`;
      const row=this.inspectionActive&&visible.find(r=>r.name===this.focus);this.trail=row?rotationTrail(row,this.index,this.trailStep):[];
      if(row){let trail='',open=false;for(const p of this.trail){if(!finite(p.x)||!finite(p.y)){open=false;continue;}trail+=(open?'L':'M')+this.X(p.x)+','+this.Y(p.y);open=true;}html+=`<path class="rotation-trail" d="${trail}" fill="none" stroke="var(--plot-gold)" stroke-width="1.8" marker-end="url(#${arrow})"/>`;for(const p of this.trail)if(finite(p.x)&&finite(p.y))html+=`<circle class="trail-sample" cx="${this.X(p.x)}" cy="${this.Y(p.y)}" r="2.8" fill="var(--plot-gold)"/>`;}
      for(const p of [...this.points.filter(p=>p.name!==this.focus),...this.points.filter(p=>p.name===this.focus)]){const x=this.X(p.x),y=this.Y(p.y),chosen=this.inspectionActive&&p.name===this.focus;html+=`<g data-point="${esc(p.name)}" role="button" tabindex="0" aria-label="${esc(p.name)}，超额${num(p.x)}，改善${num(p.y)}" aria-pressed="${chosen}"><circle cx="${x}" cy="${y}" r="${chosen?6:3.5}" fill="${chosen?'var(--plot-gold)':'var(--plot-blue)'}" opacity="${chosen?1:.55}"/></g>`;}
      html+='</g></g>';
      const point=this.points.find(p=>p.name===this.focus);if(point&&this.inspectionActive)html+=`<text class="point-label" x="${clamp(this.X(point.x)+10,g.left,g.right-95)}" y="${clamp(this.Y(point.y)-10,g.top+32,g.bottom-28)}">${esc(point.name)}</text>`;
      if(!this.points.length)html+=`<text class="axis-label" x="${(g.left+g.right)/2}" y="${(g.top+g.bottom)/2}" text-anchor="middle">${visible.length?'历史不足，向后选择交易日':'请在行业对比中选择行业'}</text>`;
      this.svg.innerHTML=html;this.svg.dataset.date=this.dates[this.index];this.svg.dataset.focus=this.inspectionActive?this.focus||'':'';this.svg.setAttribute('aria-label','行业轮动：右侧跑赢，上方改善；移动查看行业，点按固定，时间轴独立于其他图表。');
      this.host.querySelector('.rotation-industry').value=this.pinned||'';
      root.AtlasInspector.render(this,{date:this.dates[this.index],rows:point?[{id:point.name,canOpen:!!this.onOpenSeries,openLabel:'进入行业',name:point.name+' · '+this.lookback+'日超额',value:point.x,unit:'个百分点',color:'var(--plot-gold)'},{name:'近'+this.lag+'日超额改善',value:point.y,unit:'个百分点',color:'var(--plot-gold)'}]:[{name:'移动指针或拖动查看行业',value:null}],focus:this.inspectionActive?this.focus:null,detailFocus:this.focus});
    }
    nearest(p,radius=28){const r=this.surface.getBoundingClientRect(),x=p.x-r.left,y=p.y-r.top;let best=null,distance=Infinity;for(const point of this.points){const px=this.X(point.x),py=this.Y(point.y);if(px<this.g.left||px>this.g.right||py<this.g.top||py>this.g.bottom)continue;const d=Math.hypot(px-x,py-y);if(d<distance){distance=d;best=point;}}return distance<=radius?best:null;}
    clearInspection(keepReadout=false){
      if(keepReadout&&this.pinned){this.focus=this.pinned;this.inspectionActive=true;}
      else{this.inspectionActive=false;if(!keepReadout){this.focus='';this.pinned='';}}
      this.draw();
    }
    pick(p){
      const previous={pinned:this.pinned,focus:this.focus,inspectionActive:this.inspectionActive};
      const point=this.nearest(p,32);
      if(!point||this.pinned===point.name)this.clearInspection();
      else{this.pinned=point.name;this.focus=point.name;this.inspectionActive=true;this.draw();}
      return ()=>{Object.assign(this,previous);this.draw();};
    }
    inspect(p){
      if(this.pinned){if(!this.inspectionActive||this.focus!==this.pinned){this.focus=this.pinned;this.inspectionActive=true;this.draw();}return;}
      const point=this.nearest(p),active=!!point,focus=point?.name||'';
      if(this.inspectionActive!==active||this.focus!==focus){this.inspectionActive=active;this.focus=focus;this.draw();}
    }
  }
  root.AtlasMaps={Heatmap,Scatter,rotationTrail,rotationSettings,heatSortOptions,heatSortValues,rankHeatRows,heatAxisLabels};
  if(typeof module!=='undefined')module.exports={rotationTrail,rotationSettings,heatSortValues,rankHeatRows,heatAxisLabels};
})(globalThis);
