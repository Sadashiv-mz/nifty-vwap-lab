'use strict';
const $=id=>document.getElementById(id);
const icons={
 chart:'M3 3v18h18 M7 15l4-5 4 2 6-8',
 cross:'M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 3-1 4-3m4-6c1-2 3-3 4-3h3m-4-4 4 4-4 4',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01',
 calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18',
 chevron:'M6 9l6 6 6-6',right:'M9 6l6 6-6 6',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
 settings:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 play:'M6 4v16l13-8z',book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
 rupee:'M5 4h14M5 9h14M6 4h4a5 5 0 0 1 0 10H6l9 7',
 target:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 12h.1',
 bars:'M4 20v-6m5 6V9m5 11V5m5 15V2',
 down:'M3 5l7 7 4-4 7 10m-7 0h7v-7',
 wave:'M2 12h5l4-9 4 18 3-9h4', list:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
 best:'M6 13l6-6 6 6M6 19l6-6 6 6', worst:'M6 5l6 6 6-6M6 11l6 6 6-6'
};
const svg=k=>`<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
document.querySelectorAll('i[data-icon]').forEach(el=>el.innerHTML=svg(el.dataset.icon));
const data=$('candles').textContent.trim(),firstDate=data.slice(0,10),lastDate=data.slice(data.lastIndexOf('\n')+1).slice(0,10);
let sessionType=0,allDays=sessions(data),from=firstDate,to=lastDate,days=allDays;
const fmt=(n,d=0)=>n==null?'—':n.toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=(a,b)=>b?fmt(a/b*100,1)+'%':'—';
const cash=n=>(n<0?'−':'')+'₹'+fmt(Math.abs(n),Number.isInteger(n)?0:2);
const pretty=(s,short=false)=>new Date(s+'T00:00:00').toLocaleDateString('en-GB',{day:short?undefined:'numeric',month:'short',year:'numeric'});
const clock=t=>t==null?'—':String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const tone=n=>n>0?'pos':n<0?'neg':'';
const signed=(n,label)=>`<span class="${tone(n)}">${label}</span>`;
const sideText=s=>s===1?'Up':'Down';
const val=id=>$(id).querySelector('.active')?.dataset.value;
function choose(id,v){
  $(id).querySelectorAll('button').forEach(b=>{
    const on=b.dataset.value===String(v);
    b.classList.toggle('active',on);b.setAttribute('aria-pressed',on);
  });
}
function segment(id,fn){
  choose(id,val(id));
  $(id).onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    choose(id,b.dataset.value);fn(b.dataset.value);
  };
}
const table=(heads,rows)=>`<table><thead><tr>${heads.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows.length?rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+heads.length+'">No observations for these settings.</td></tr>'}</tbody></table>`;
let cross=false,result,events,bt,studyOpts,page=0,series=[],dirty=[false,false];
const presets={base:[-1,60,40],a:[-1,null,25],b:[0,null,60],c:[-1,100,40],c120:[-1,120,40],c150:[-1,150,40],both:[0,null,40]};
function preset(id){
  if(id==='custom')return;
  const [s,t,l]=presets[id];
  $('preset').value=id;choose('direction',s);$('target').value=t??60;
  $('stop').value=l;$('rule').value=id==='b'?'morning':'first';$('hold').checked=t==null;
  $('target').disabled=t==null;
}
function mark(custom=false){
  if(custom)$('preset').value='custom';
  dirty[+cross]=true;$('pending').hidden=false;
}
$('controls').oninput=e=>{
  const k=e.target.id;
  if(k==='preset')preset(e.target.value);
  if(k==='hold')$('target').disabled=$('hold').checked;
  if(k==='move')choose('quick',+$('move').value);
  mark(['target','stop','rule','hold'].includes(k));
};
segment('direction',()=>mark(true));
segment('quick',v=>{$('move').value=v;mark()});
choose('quick',50);
segment('chartMode',drawChart);
segment('view',()=>{page=0;renderLog()});
segment('split',renderSurvival);
$('reset').onclick=()=>{
  if(cross){
    $('move').value=50;$('limit').value=20;$('intrabar').value='include';$('scope').value='all';$('includeClose').checked=true;
    choose('split',0);choose('quick',50);
  }else{preset('base');$('fee').value=60;$('units').value=65;}
  run();
};
function readBacktest(){
  return {target:$('hold').checked?null:+$('target').value,stop:+$('stop').value,
    units:+$('units').value,fee:+$('fee').value,side:+val('direction'),
    morning:$('rule').value==='morning',all:$('rule').value==='all'};
}
function readStudy(){
  return {target:+$('move').value,limit:+$('limit').value,inclusive:$('intrabar').value==='include',includeClose:$('includeClose').checked,first:$('scope').value==='first'};
}
bt=readBacktest();studyOpts=readStudy();
function run(){
  if(cross)studyOpts=readStudy();else bt=readBacktest();
  dirty[+cross]=false;render();
}
$('controls').onsubmit=e=>{e.preventDefault();run()};
function route(){
  cross=location.hash==='#crosses';
  $('pageTitle').textContent=cross?'VWAP cross analysis':'Strategy backtest';
  $('backNav').classList.toggle('active',!cross);$('crossNav').classList.toggle('active',cross);
  $('performance').hidden=$('strategy').hidden=cross;
  $('movement').hidden=$('analysis').hidden=!cross;
  for(const id of ['strategy','movement'])$(id).querySelectorAll('input').forEach(el=>el.disabled=$(id).hidden||(el.id==='target'&&$('hold').checked));
  $('apply').lastElementChild.textContent=cross?'Run analysis':'Run backtest';
  render();window.scrollTo(0,0);
}
function render(){
  page=0;
  $('pending').hidden=!dirty[+cross];
  $('days').textContent=fmt(days.length)+' sessions'+(sessionType?' · Regular hours':'');
  $('rangeText').textContent=pretty(from)+' – '+pretty(to);
  if(cross)renderStudy();else renderStrategy();
}
function metric(icon,label,v,note,color=''){
  return `<div class="metric"><div class="name"><i>${svg(icon)}</i>${label}</div><div class="value ${color} ${String(v).length>12?'large':''}">${v}</div><div class="detail">${note}</div></div>`;
}
function renderStrategy(){
  result=backtest(days,bt);
  const {trades,net,dd,points,profitFactor,sharpe,wins,losses,best,worst}=result;
  const n=trades.length,targets=trades.filter(t=>t.reason==='Target').length;
  $('metrics').innerHTML=[
    metric('rupee','Net P&L',cash(net),cash(round2(n*bt.fee))+' in costs',tone(net)),
    metric('target','Win rate',pct(wins,n),fmt(wins)+' wins · '+fmt(losses)+' losses'),
    metric('bars','Profit factor',fmt(profitFactor,2),'After costs'),
    metric('down','Max drawdown',cash(dd),'Peak to trough',tone(dd)),
    metric('wave','Sharpe ratio',fmt(sharpe,2),'Annualized · 252 days'),
    metric('list','Total trades',fmt(n),bt.target==null?'Open target':pct(targets,n)+' target hits'),
    metric('best','Consecutive wins',fmt(best),'Longest streak','pos'),
    metric('worst','Consecutive losses',fmt(worst),'Longest streak','neg')
  ].join('');
  $('foot').textContent=(bt.all?'Overlapping signals are simulated independently. ':'First cross only. ')+
    'Entry at the signal close. Stops take priority on ties. '+(sessionType?'Regular session only.':'EOD uses the last available candle, including extended sessions.')+' Times are IST.';
  drawChart();renderLog();
}
function renderLog(){
  const view=val('view'),trades=result.trades;
  let rows=[],headers;
  if(view==='trades'){
    headers=['Date','Signal','Side','Entry','Exit bar','Exit','Reason','Points','Net P&L'];
    rows=trades.slice().reverse().map(t=>[t.date,clock(t.signal),signed(t.side,sideText(t.side)),fmt(t.entry,2),clock(t.exitBar),fmt(t.exit,2),t.reason,fmt(t.pts,2),signed(t.net,cash(t.net))]);
    $('recordInfo').textContent='Bar starts · IST';
  }else{
    headers=[view==='year'?'Year':'Month','Trades','Targets','Stops','EOD','Win rate','Gross pts','Net P&L'];
    const map=new Map();
    for(const t of trades){
      const k=t.date.slice(0,view==='year'?4:7);
      if(!map.has(k))map.set(k,{n:0,w:0,net:0,pts:0,Target:0,Stop:0,EOD:0});
      const g=map.get(k);g.n++;g.w+=t.net>0;g.net+=t.net;g.pts+=t.pts;g[t.reason]++;
    }
    rows=[...map].reverse().map(([k,g])=>[view==='year'?k:pretty(k+'-01',true),fmt(g.n),g.Target,g.Stop,g.EOD,pct(g.w,g.n),fmt(g.pts,2),signed(round2(g.net),cash(round2(g.net)))]);
    $('recordInfo').textContent=fmt(result.points,2)+' gross pts';
  }
  const size=12,pages=Math.ceil(rows.length/size);
  $('breakdown').innerHTML=table(headers,rows.slice(page*size,(page+1)*size));
  if(view!=='trades' && trades.length){
    const n=trades.length,exits=reason=>fmt(trades.filter(t=>t.reason===reason).length);
    const totals=['Full period',fmt(n),exits('Target'),exits('Stop'),exits('EOD'),pct(result.wins,n),fmt(result.points,2),signed(result.net,cash(result.net))];
    $('breakdown').querySelector('table').insertAdjacentHTML('beforeend','<tfoot><tr>'+totals.map(x=>'<td>'+x+'</td>').join('')+'</tr></tfoot>');
  }
  $('pager').hidden=pages<=1;$('prev').disabled=page===0;$('next').disabled=page>=pages-1;
  $('pageNo').textContent='Page '+(page+1)+' of '+pages;
}
$('prev').onclick=()=>{page--;renderLog()};
$('next').onclick=()=>{page++;renderLog()};
function drawChart(){
  if(!result||cross)return;
  const plot=$('plot'),mode=val('chartMode'),dd=mode==='dd';
  $('chartTitle').textContent=dd?'Drawdown':'Equity curve';
  $('chartNote').textContent=dd?'Decline from the highest closed P&L':'Cumulative net P&L after costs';
  if(!result.curve.length){plot.onpointermove=plot.onpointerleave=null;plot.textContent='No trades in this period.';return;}
  series=[{date:from,net:0,dd:0},...result.curve];
  const W=plot.clientWidth,H=plot.clientHeight,L=W>500?69:52,R=W-12,T=12,B=H-32;
  const values=series.map(p=>p[mode]),min=Math.min(...values),max=Math.max(...values);
  const raw=(max-min||1)/5,scale=10**Math.floor(Math.log10(raw));
  const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(q=>q*scale>=raw)*scale;
  const low=Math.floor(min/step)*step,high=Math.ceil(max/step)*step||(!min?step:0);
  const x=i=>L+i*(R-L)/(series.length-1),y=n=>T+(high-n)*(B-T)/(high-low);
  const color=dd?'#d95561':'#00977a';
  const compact=n=>{
    const a=Math.abs(n),u=a>=1e6?1e6:a>=1000?1000:1;
    return (n<0?'−':'')+'₹'+Number((a/u).toFixed(2))+(u===1e6?'M':u===1000?'k':'');
  };
  let grid='';
  for(let j=0;j<=Math.round((high-low)/step);j++){
    const n=round2(low+j*step),h=y(n);
    grid+=`<path d="M${L} ${h}H${R}" stroke="${n?'#e2e8ee':'#bdc9d3'}" stroke-dasharray="${n?'3 4':'none'}"/><text x="${L-10}" y="${h+4}" text-anchor="end">${compact(n)}</text>`;
  }
  const years=from.slice(0,4)!==to.slice(0,4)&&+to.slice(0,4)-+from.slice(0,4)>2;
  const stride=years?4:7,marks=[];
  series.forEach((p,i)=>{
    if(i&&p.date.slice(0,stride)!==series[i-1].date.slice(0,stride))marks.push(i);
  });
  const long=years?48:80;
  let last=-100;
  for(const i of marks.length>=2?marks:[0,series.length-1]){
    const label=marks.length<2?pretty(series[i].date):years?series[i].date.slice(0,4):pretty(series[i].date,true);
    const at=Math.min(R-label.length*3,x(i));
    if(at-last>=(marks.length<2?90:long)){grid+=`<text x="${at}" y="${H-6}" text-anchor="middle">${label}</text>`;last=at;}
  }
  const path=values.map((v,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(v).toFixed(2)).join('');
  plot.innerHTML=`<svg role="img" aria-label="${$('chartTitle').textContent} by closed trade" viewBox="0 0 ${W} ${H}" fill="none">
    <defs><linearGradient id="wash" x1="0" x2="0" y1="${dd?1:0}" y2="${dd?0:1}"><stop stop-color="${color}" stop-opacity=".2"/><stop offset="1" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs>
    <g fill="#78869a" font-size="11.5">${grid}</g><path d="${path}L${R} ${y(0)}H${L}Z" fill="url(#wash)"/>
    <path d="${path}" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="${R}" cy="${y(values.at(-1))}" r="4.2" fill="${color}" stroke="white" stroke-width="1.5"/>
    <g id="marker" visibility="hidden"><path d="M0 ${T}V${B}" stroke="#80909f" stroke-dasharray="4 3"/><circle id="spot" r="4" fill="${color}" stroke="white" stroke-width="1.5"/></g></svg><div id="tip" hidden></div>`;
  plot.onpointermove=e=>{
    const i=Math.min(series.length-1,Math.max(0,Math.round((e.clientX-plot.getBoundingClientRect().left-L)/(R-L)*(series.length-1))));
    $('marker').setAttribute('visibility','visible');$('marker').setAttribute('transform','translate('+x(i)+',0)');
    $('spot').setAttribute('cy',y(values[i]));
    const tip=$('tip');tip.hidden=false;tip.innerHTML='<small>'+pretty(series[i].date)+'</small>'+cash(values[i]);
    tip.style.left=(x(i)>W/2?x(i)-tip.offsetWidth-12:x(i)+12)+'px';
  };
  plot.onpointerleave=()=>{$('tip').hidden=true;$('marker').setAttribute('visibility','hidden')};
}
new ResizeObserver(()=>{if(!cross)drawChart()}).observe($('plot'));
function renderStudy(){
  events=study(days,studyOpts);
  const {target,limit,inclusive,first}=studyOpts;
  $('hitsTitle').textContent=target+'-point moves from VWAP';
  const rows=[1,-1,0].map(s=>{
    const a=survival(s?events.filter(x=>x.side===s):events,limit);
    return [s?signed(s,sideText(s)):'Both',fmt(a.total),fmt(a.n),pct(a.n,a.total),fmt(a.n-a.whips),fmt(a.whips),fmt(a.kept)];
  });
  $('hits').innerHTML=table(['Direction','Crosses','Reached','Hit rate','Clean','Whipsawed','≤ '+limit+' pts'],rows);
  $('foot').textContent=(first?'First daily cross only. ':'Each cross is counted independently, including overlapping signals. ')+
    'Measurement starts on the next bar. Whipsaws count closes back across the moving VWAP '+(studyOpts.includeClose?'through':'before')+
    ' the target bar. Swings use highs and lows against the original VWAP '+(inclusive?'through':'before')+' the target bar. Last-bar crosses count as misses.';
  renderSurvival();
}
function renderSurvival(){
  const s=+val('split'),{limit,target}=studyOpts;
  const a=survival(s?events.filter(x=>x.side===s):events,limit);
  const caps=[...new Set([0,10,15,20,25,30,40,50,...(target===50?[]:[60]),75,100,limit])].sort((a,b)=>a-b);
  $('callout').innerHTML=a.n?`<strong>${fmt(a.kept)} of ${fmt(a.n)} winners (${pct(a.kept,a.n)})</strong> moved at most ${limit} pts against the signal on the way to ${target} pts.`:'No winners in this selection.';
  const rows=caps.map(c=>{
    const n=a.count(c),p=pct(n,a.n);
    return [c?'≤ '+c+' pts':'0 pts <span>· No adverse move</span>',fmt(n),`<div class="percent"><div class="track"><div style="width:${a.n?p:'0%'}"></div></div><b>${p}</b></div>`];
  });
  $('survival').innerHTML=table(['Max swing against you from VWAP','Winners surviving','% of all '+fmt(a.n)+' winners'],rows);
  $('survival').querySelectorAll('tbody tr')[caps.indexOf(limit)].className='selected';
  $('swingStats').textContent='Adverse swing in points   ·   Median '+fmt(a.median,1)+'   ·   Average '+fmt(a.avg,1)+'   ·   Maximum '+fmt(a.max,1);
}
$('rangeBtn').onclick=()=>{
  for(const id of ['start','end']){$(id).min=firstDate;$(id).max=lastDate;}
  $('start').value=from;$('end').value=to;$('regular').value=sessionType;
  $('end').setCustomValidity('');choose('period',from===firstDate&&to===lastDate?0:'');$('dates').showModal();
};
segment('period',v=>{
  const d=new Date(lastDate+'T00:00:00Z');
  d.setUTCFullYear(d.getUTCFullYear()-Number(v));d.setUTCDate(d.getUTCDate()+1);
  const iso=d.toISOString().slice(0,10);
  $('start').value=+v&&iso>firstDate?iso:firstDate;$('end').value=lastDate;$('end').setCustomValidity('');
});
$('dateForm').oninput=e=>{$('end').setCustomValidity('');if(e.target.type==='date')choose('period','')};
$('dateForm').onsubmit=e=>{
  e.preventDefault();
  const a=$('start').value,b=$('end').value,r=+$('regular').value;
  const next=r===sessionType?allDays:sessions(data,r),range=next.filter(day=>day.date>=a&&day.date<=b);
  if(!range.length){
    $('end').setCustomValidity(a>b?'Choose a date on or after the start date.':'No sessions available. Expand the date range.');
    $('end').reportValidity();return;
  }
  from=a;to=b;days=range;allDays=next;sessionType=r;
  $('dates').close();render();
};
document.querySelectorAll('.x').forEach(b=>b.onclick=()=>b.closest('dialog').close());
function explain(source){
  $('infoTitle').textContent=source?'Historical data':'How it works';
  $('infoText').innerHTML=source?`
    <p><strong>NIFTY active continuous futures</strong><br>${pretty(firstDate)} – ${pretty(lastDate)} · ${fmt(data.split('\n').length)} five-minute bars</p>
    <p id="sourceDetail"></p>
    <p><strong>Fresh FYERS download</strong><br>Run <strong>Refresh FYERS.cmd</strong> in the dashboard folder. It requests up to nine years of five-minute futures candles from scratch. The new dashboard opens after a successful download. No old candles or saved results are merged.</p>
    <p>All calculations run locally. This dashboard has no order entry or live price feed.</p>`:`
    <p><strong>Signals</strong><br>VWAP resets each IST date. It weights (high + low + close) / 3 by futures volume. An up cross closes above VWAP after a close at or below it. Down reverses the inequality. Signals require two valid bars.</p>
    <p><strong>Backtest</strong><br>The first cross is selected before direction and morning filters. Morning refers to bar starts from 09:30 through 12:00. Enter at the crossing close. Evaluate exits from the next candle. A tie goes to the stop. Any remaining position exits at the last close. Signals with no next bar are skipped.</p>
    <p><strong>Net results</strong><br>Points × fixed units less one round-trip charge. No extra slippage. Win rate and streaks use net profit including EOD exits. Flat trades break streaks. Target-hit rate counts only target exits. Profit factor divides net gains by absolute net losses. Drawdown starts at zero and uses closed trades.</p>
    <p><strong>Sharpe</strong><br>Mean daily net P&amp;L divided by its sample standard deviation, multiplied by √252. Constant capital, zero risk-free rate, and zero P&amp;L on idle sessions. Undefined results show a dash.</p>
    <p><strong>Cross analysis</strong><br>Each target starts at the signal's fixed VWAP. A whipsaw is a close back across the evolving VWAP. A wick can give an adverse swing even on a clean hit. The swing cap includes equality and counts all qualifying winners. It is a research filter, not a simulated stop.</p>
    <p>Five-minute candles cannot establish intrabar order. Including the target bar gives the larger adverse swing estimate. Excluding it gives the smaller estimate.</p>
    <p><strong>Matching the guide</strong><br>Include the full target candle for swing measurements. Count recrosses at the target close for the 50-point table. Clear that checkbox to reproduce the 60- and 100-point whipsaw counts. This changes only the clean and whipsawed split.</p>
    <p>Historical results cannot predict future performance.</p>`;
  if(source)$('sourceDetail').textContent=document.body.dataset.source;
  $('info').showModal();
}
$('dataBtn').onclick=()=>explain(true);$('methodBtn').onclick=$('helpBtn').onclick=()=>explain(false);
$('exportBtn').onclick=()=>{
  const {target,limit,inclusive}=studyOpts;
  let rows;
  if(cross){
    rows=[['Date','Signal bar IST','Direction','VWAP','Target points','Target price','Hit bar IST','Reached','Whipsaw','Max adverse pts','Swing cap','Survived','Include hit bar extremes','Include hit bar close'],
      ...events.map(e=>[e.date,clock(e.signal),sideText(e.side),e.vwap,target,e.target,e.hit==null?'':clock(e.hit),e.hit!=null,e.whip,e.mae,limit,e.hit!=null&&e.mae<=limit,inclusive,studyOpts.includeClose])];
  }else{
    rows=[['Date','Signal bar IST','Direction','VWAP','Entry close','Exit bar IST','Exit price','Reason','Target pts','Stop pts','Gross pts','Units','Round trip INR','Net INR','Cumulative INR','Drawdown INR'],
      ...result.trades.map((t,i)=>[t.date,clock(t.signal),sideText(t.side),t.vwap,t.entry,clock(t.exitBar),t.exit,t.reason,bt.target??'EOD',bt.stop,t.pts,bt.units,t.fee,t.net,result.curve[i].net,result.curve[i].dd])];
  }
  const blob=new Blob([rows.map(r=>r.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='Nifty_'+(cross?'crosses':'trades')+'_'+from+'_'+to+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
};
window.addEventListener('hashchange',route);route();
