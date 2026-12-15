function watchdogDecision(age,active,sinceAttempt,alerted){
  const valid=Number.isFinite(age)&&age>=0;
  return {dispatch:valid&&age>90&&!active&&sinceAttempt>=60,alert:valid&&age>240&&!alerted,healthy:valid&&age<=90};
}

function incidentDecision(now,since,bad,alerted){
  if(!bad)return {since:null,alert:false,reset:true};
  const start=Number.isFinite(since)&&since>0&&since<=now?since:now;
  return {since:start,alert:now-start>240*60000&&!alerted,reset:false};
}

function validateWatchdogMeta(meta,now){
  const keys=["todo","mtg","cal","doc","ev","lunar","rec"];
  const age=(now-Date.parse(meta.at))/60000;
  if(!Number.isFinite(age)||age<0||!meta.sheets||keys.some(k=>!meta.sheets[k]||!["ok","failed","fallback"].includes(meta.sheets[k].status)))throw new Error("Invalid metadata");
  return {age,bad:keys.filter(k=>meta.sheets[k].status!=="ok")};
}

function runWatchdog(env){
  const {now,live,get,set,del,readMeta,readRuns,dispatch,notify,log}=env;
  const prefix=live?"LIVE_":"TEST_", errors=[], pending=[];
  const names={todo:"02P 待辦公開版",mtg:"01 會議記錄",cal:"03P 行事曆公開版",doc:"04 申辦文書",ev:"05 大型活動",lunar:"06 農曆祭典",rec:"09P 公文決議公開版"};
  const incident=(key,bad,label)=>{
    const s=prefix+key+"_SINCE",a=prefix+key+"_ALERTED";
    const d=incidentDecision(now,Number(get(s)||0),bad,get(a)==="1");
    if(d.reset){del(s);del(a);return;}
    set(s,String(d.since));
    if(d.alert)pending.push({flag:a,label,minutes:Math.floor((now-d.since)/60000)});
  };
  let meta=null,active=null,dispatchState="未觸發";
  try{meta=validateWatchdogMeta(readMeta(),now);}catch(e){errors.push("Metadata unavailable");}
  try{
    const runs=readRuns();
    if(!Array.isArray(runs)||runs.some(r=>!r||typeof r.status!=="string"))throw new Error("Invalid workflow response");
    active=runs.some(r=>r.status!=="completed");
  }catch(e){errors.push("GitHub workflow API unavailable");}
  incident("META",!meta,"官網狀態資料無法讀取");
  incident("API",active===null,"GitHub API 無法讀取");
  if(meta){
    for(const key of Object.keys(names))incident("SOURCE_"+key,meta.bad.includes(key),"資料來源異常："+names[key]);
    const d=watchdogDecision(meta.age,active!==false,(now-Number(get(prefix+"ATTEMPT")||0))/60000,get(prefix+"ALERTED")==="1");
    if(d.healthy)del(prefix+"ALERTED");
    if(d.alert)pending.push({flag:prefix+"ALERTED",label:"官網發布逾時",minutes:Math.floor(meta.age)});
    if(d.dispatch){
      set(prefix+"ATTEMPT",String(now));
      try{dispatch();dispatchState=live?"已提出更新請求（尚未確認部署成功）":"模擬提出更新請求";}
      catch(e){errors.push("Dispatch failed");dispatchState="補救請求失敗";}
    }else if(meta.age>90){
      dispatchState=active===null?"API 不可用，暫停補救":active?"已有部署執行中":"冷卻期間";
    }
  }else dispatchState="官網狀態未知，暫停補救";
  let notified=false;
  if(pending.length){
    const body=[
      "檢查時間："+new Date(now).toISOString(),
      "官網發布："+(meta?Math.floor(meta.age)+" 分鐘前":"無法確認"),
      "GitHub API："+(active===null?"異常":active?"正常，已有執行中工作":"正常，無執行中工作"),
      "資料來源："+(meta?meta.bad.length+"/7 異常（"+(meta.bad.map(k=>names[k]).join("、")||"無")+"）":"無法確認"),
      "補救機制："+dispatchState,
      "",
      "本輪新增達通知門檻項目：",
      ...pending.map(x=>"- "+x.label+"（"+x.minutes+" 分鐘）"),
      "",
      "請確認資料來源、權限與部署紀錄。"
    ].join("\n");
    try{
      notify("龍延宮｜系統健康監控異常彙整",body);
      for(const x of pending)set(x.flag,"1");
      notified=true;
    }catch(e){errors.push("Notification failed");}
  }
  const result={mode:live?"LIVE":"DRY_RUN",ageMinutes:meta?Math.round(meta.age):null,active,abnormalSources:meta?meta.bad:null,dispatchState,notificationItems:pending.length,notified,errors};
  log(JSON.stringify(result));
  return result;
}

function watchdogTick(){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return;
  try{
    const p=PropertiesService.getScriptProperties(),live=p.getProperty("WATCHDOG_MODE")==="LIVE";
    const base="https://api.github.com/repos/a0981755429-debug/longyan-dashboard/actions/workflows/deploy.yml";
    const token=p.getProperty("GITHUB_TOKEN");
    const headers={Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
    if(token)headers.Authorization="Bearer "+token;
    const read=(url,h)=>{
      const r=UrlFetchApp.fetch(url,{headers:h||{},muteHttpExceptions:true,followRedirects:false});
      if(r.getResponseCode()!==200)throw new Error("Read HTTP "+r.getResponseCode());
      return JSON.parse(r.getContentText());
    };
    const now=Date.now();
    const result=runWatchdog({
      now,live,get:k=>p.getProperty(k),set:(k,v)=>p.setProperty(k,v),del:k=>p.deleteProperty(k),
      readMeta:()=>read("https://a0981755429-debug.github.io/longyan-dashboard/data/meta.json?t="+now),
      readRuns:()=>read(base+"/runs?branch=main&per_page=100",headers).workflow_runs,
      dispatch:()=>{
        if(!live)return;
        if(!token)throw new Error("Missing token");
        const r=UrlFetchApp.fetch(base+"/dispatches",{method:"post",contentType:"application/json",headers,payload:JSON.stringify({ref:"main"}),muteHttpExceptions:true,followRedirects:false});
        if(![200,204].includes(r.getResponseCode()))throw new Error("Dispatch failed");
      },
      notify:(subject,body)=>{
        if(!live){console.log(JSON.stringify({mode:"DRY_RUN",subject,body}));return;}
        const to=p.getProperty("ADMIN_EMAIL");
        if(!to)throw new Error("ADMIN_EMAIL not configured");
        MailApp.sendEmail(to,subject,body);
      },log:s=>console.log(s)
    });
    if(result.errors.length)throw new Error(result.errors.join("; "));
  }finally{lock.releaseLock();}
}

function installWatchdogDryRun(){
  const p=PropertiesService.getScriptProperties();
  if(p.getProperty("WATCHDOG_MODE")==="LIVE")throw new Error("Disable LIVE first");
  p.setProperty("WATCHDOG_MODE","DRY_RUN");
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==="watchdogTick"))ScriptApp.newTrigger("watchdogTick").timeBased().everyMinutes(30).create();
}
