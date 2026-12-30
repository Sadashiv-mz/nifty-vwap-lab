const strict=require('node:assert/strict');
const {sessions,backtest,metrics,study,survival}=require('./engine');
const csv=require('zlib').gunzipSync(require('fs').readFileSync(__dirname+'/futures.csv.gz')).toString();
const original=sessions(csv).filter(d=>d.date>='2018-11-01'&&d.date<='2026-12-24');
const bt={target:60,stop:40,units:65,fee:60,side:-1};
const result=backtest(original,bt);
strict.equal(original.length,2020);
strict.deepEqual([result.trades.length,result.points,result.net,result.dd,result.wins,result.losses,result.best,result.worst],
                 [1007,4212.85,213415.25,-80233.5,456,551,11,10]);
strict.deepEqual(['Target','Stop','EOD'].map(reason=>result.trades.filter(t=>t.reason===reason).length),[409,514,84]);
strict.equal(backtest(original,{...bt,units:1,fee:0}).dd,-1107.90);
strict.equal(backtest(original,{...bt,side:0,all:true}).trades.length,12799);
strict.equal(backtest(original,{...bt,side:0}).trades.length,1912);
strict.equal(backtest(original,{...bt,target:null,stop:25}).points,5762.6);
strict.equal(backtest(original,{...bt,target:null,stop:60,side:0,morning:true}).trades.length,841);
strict.equal(backtest(sessions(csv,true).filter(d=>d.date>='2018-11-01'&&d.date<='2026-12-24'),bt).trades.length,1005);
for(const [target,up,down,whips,survivors] of [
 [50,3278,3273,3323,[2041,3642,4185,4606,4961,5251,5652,5929,6279,6417]],
 [60,2827,2836,2972,[1702,3056,3533,3903,4204,4469,4830,5067,5398,5538]],
 [100,1405,1619,1672,[916,1605,1840,2022,2177,2310,2521,2663,2848,2926]]
]){
  const events=study(original,{target,includeClose:target===50});
  strict.equal(events.length,12869);
  const a=survival(events,20);
  strict.equal(a.whips,whips);
  strict.equal(a.n,up+down);
  strict.equal(survival(events.filter(e=>e.side===1),20).n,up);
  strict.deepEqual([0,10,15,20,25,30,40,50,75,100].map(a.count),survivors);
}
// Synthetic cases for equality, a late opposite cross, same-bar ties and daily reset.
const data=sessions([
 '2020-01-01,555,100,100,100,10',
 '2020-01-01,560,120,95,110,10',
 '2020-01-01,565,110,80,85,10',
 '2020-01-01,570,220,20,100,10',
 '2020-01-02,555,100,100,100,10',
 '2020-01-02,560,200,10,80,10',
 '2020-01-02,565,130,15,100,10',
 '2020-01-03,555,150,150,150,10',
 '2020-01-03,560,155,130,140,10'
].join('\n'));
const short=backtest(data,bt);
strict.equal(short.trades.length,1);
strict.equal(short.trades[0].date,'2020-01-02');
strict.equal(short.trades[0].reason,'Stop');
strict.equal(short.net,-2660);
strict.equal(short.dd,-2660);
strict.equal(backtest(data,{...bt,morning:true}).trades.length,0);
strict.equal(study(data,{target:50,first:true}).length,3);
const swing=a=>study(data,{target:50,inclusive:a,first:true})[1];
strict.ok(swing(true).mae>30);
strict.equal(swing(false).mae,0);
strict.equal(survival([swing(false)],0).kept,1);
strict.equal(metrics([],[]).sharpe,null);
strict.equal(metrics(data,[]).profitFactor,null);
console.log('Guide benchmarks, survival tables and synthetic edge cases passed.');

