'use strict';
// A bar's time is its opening minute in IST. Only futures HLCV are used.
function sessions(text,regular=false){
  const days=[];
  let day,pv,volume;
  for(const line of text.trim().split(/\r?\n/)){
    const [date,time,h,l,c,v]=line.split(',');
    const t=+time;
    if(regular && (t<555 || t>925)) continue;
    if(!day || day.date!==date){
      day={date,bars:[],signals:[]};
      days.push(day);
      pv=volume=0;
    }
    pv+=(+h + +l + +c)/3*v;
    volume+=+v;
    if(!volume) continue;
    const bar={t,h:+h,l:+l,c:+c,w:pv/volume};
    const prev=day.bars.at(-1);
    if(prev){
      const side=prev.c<=prev.w && bar.c>bar.w ? 1 :
                 prev.c>=prev.w && bar.c<bar.w ? -1 : 0;
      if(side) day.signals.push({i:day.bars.length,side});
    }
    day.bars.push(bar);
  }
  return days.filter(d=>d.bars.length);
}
const round2=n=>Math.round(n*100)/100;
function simulate({bars,date},{i,side},{target,stop,units,fee}){
  const a=bars[i];
  let j=i+1, reason='EOD', pts;
  for(;j<bars.length;j++){
    const b=bars[j];
    // Stop priority when both extremes are reached within the same 5m interval.
    if((side===1 ? a.c-b.l : b.h-a.c)>=stop-1e-8){
      pts=-stop;reason='Stop';break;
    }
    if(target!=null && (side===1 ? b.h-a.c : a.c-b.l)>=target-1e-8){
      pts=target;reason='Target';break;
    }
  }
  if(j===bars.length){
    j--;pts=round2((bars[j].c-a.c)*side);
  }
  return {date,side,signal:a.t,entry:a.c,vwap:round2(a.w),exit:round2(a.c+pts*side),
    exitBar:bars[j].t,reason,pts,fee,net:round2(pts*units-fee)};
}
function backtest(days,options){
  const trades=[];
  for(const day of days){
    // Select the day's first cross BEFORE applying time or direction filters.
    const signals=options.all?day.signals:day.signals.slice(0,1);
    for(const s of signals){
      const bar=day.bars[s.i];
      if(s.i===day.bars.length-1 || (options.side && options.side!==s.side))continue;
      if(options.morning && (bar.t<570 || bar.t>720))continue;
      trades.push(simulate(day,s,options));
    }
  }
  // Independent all-cross trials can overlap. Realized P&L follows exit order.
  if(options.all)trades.sort((a,b)=>a.date.localeCompare(b.date)||a.exitBar-b.exitBar||a.signal-b.signal);
  return {trades,...metrics(days,trades)};
}
function metrics(days,trades){
  let peak=0,dd=0,win=0,loss=0,best=0,worst=0,gain=0,pain=0,wins=0,losses=0,net=0,points=0;
  const daily=new Map(days.map(d=>[d.date,0]));
  const curve=[];
  for(const t of trades){
    const n=t.net;
    daily.set(t.date,daily.get(t.date)+n);
    net=round2(net+n);points+=t.pts;
    peak=Math.max(peak,net);
    dd=Math.min(dd,round2(net-peak));
    curve.push({date:t.date,net,dd:round2(net-peak)});
    if(n>0){wins++;gain+=n;}else if(n<0){losses++;pain-=n;}
    win=n>0?win+1:0; loss=n<0?loss+1:0;
    best=Math.max(best,win);worst=Math.max(worst,loss);
  }
  const mean=net/daily.size;
  const sd=daily.size>1?Math.sqrt([...daily.values()].reduce((v,x)=>v+(x-mean)**2,0)/(daily.size-1)):0;
  return {net,points:round2(points),dd,wins,losses,best,worst,curve,
    profitFactor:pain?gain/pain:gain?Infinity:null,sharpe:sd?mean/sd*Math.sqrt(252):null};
}
function study(days,{target,inclusive=true,includeClose=true,first=false}){
  const out=[];
  for(const {bars,signals,date} of days){
    for(const {i,side} of first?signals.slice(0,1):signals){
      const a=bars[i];
      let mae=0,whip=false,hit=null;
      for(let j=i+1;j<bars.length;j++){
        const b=bars[j];
        const reached=(side===1?b.h-a.w:a.w-b.l)>=target;
        if(!reached||inclusive){
          mae=Math.max(mae,side===1?a.w-b.l:b.h-a.w);
        }
        if((!reached||includeClose) && (b.c-b.w)*side<0)whip=true;
        if(reached){hit=b.t;break;}
      }
      out.push({date,side,signal:a.t,vwap:a.w,target: a.w+side*target,hit,whip,mae});
    }
  }
  return out;
}
function survival(events,limit){
  const winners=events.filter(x=>x.hit!==null);
  const swings=winners.map(x=>x.mae).sort((a,b)=>a-b);
  const count=cap=>swings.filter(x=>x<=cap).length;
  const n=swings.length;
  return {total:events.length,n,whips:winners.filter(x=>x.whip).length,
    kept:count(limit),count,median:n?(swings[(n-1)>>1]+swings[n>>1])/2:null,
    max:n?swings[n-1]:null,avg:n?swings.reduce((a,b)=>a+b,0)/n:null};
}
if(typeof module!=='undefined')module.exports={sessions,backtest,metrics,study,survival};
