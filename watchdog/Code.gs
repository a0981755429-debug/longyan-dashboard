function watchdogDecision(age, active, sinceAttempt, alerted) {
  const valid=Number.isFinite(age)&&age>=0;
  return {dispatch:valid&&age>90&&!active&&sinceAttempt>=60,alert:valid&&age>240&&!alerted,healthy:valid&&age<=90};
}

function incidentDecision(now, since, bad, alerted) {
  if(!bad) return {since:null,alert:false,reset:true};
  const start=Number.isFinite(since)&&since>0&&since<=now?since:now;
  return {since:start,alert:now-start>240*60000&&!alerted,reset:false};
}

function validateWatchdogMeta(meta,now) {
  const keys=["todo","mtg","cal","doc","ev","lunar","rec"];
  const age=(now-Date.parse(meta.at))/60000;
  if(!Number.isFinite(age)||age<0||!meta.sheets||keys.some(k=>!meta.sheets[k]||!["ok","failed","fallback"].includes(meta.sheets[k].status))) throw new Error("Invalid metadata");
  return {age,bad:keys.filter(k=>meta.sheets[k].status!=="ok")};
}

function watchdogTick() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000)) return;
  try {
    const p=PropertiesService.getScriptProperties(), live=p.getProperty("WATCHDOG_MODE")==="LIVE", now=Date.now(), prefix=live?"LIVE_":"TEST_";
    const base="https://api.github.com/repos/a0981755429-debug/longyan-dashboard/actions/workflows/deploy.yml";
    const token=p.getProperty("GITHUB_TOKEN");
    const headers={Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
    if(token) headers.Authorization="Bearer "+token;
    const read=(url,h)=>{
      const r=UrlFetchApp.fetch(url,{headers:h||{},muteHttpExceptions:true,followRedirects:false});
      if(r.getResponseCode()!==200) throw new Error("Read HTTP "+r.getResponseCode());
      return JSON.parse(r.getContentText());
    };
    const notify=(subject,body)=>{
      if(live){
        const to=p.getProperty("ADMIN_EMAIL");
        if(!to) throw new Error("ADMIN_EMAIL not configured");
        MailApp.sendEmail(to,subject,body);
      }
      console.log(JSON.stringify({mode:live?"LIVE":"DRY_RUN",notification:subject}));
    };
    let errors=[];
    const incident=(key,bad,subject,body)=>{
      const s=prefix+key+"_SINCE", a=prefix+key+"_ALERTED";
      const d=incidentDecision(now,Number(p.getProperty(s)||0),bad,p.getProperty(a)==="1");
      if(d.reset){p.deleteProperty(s);p.deleteProperty(a);return;}
      p.setProperty(s,String(d.since));
      if(d.alert){try{notify(subject,body);p.setProperty(a,"1");}catch(e){errors.push("Notification failed: "+key);}}
    };
    let meta=null,active=null;
    try{meta=validateWatchdogMeta(read("https://a0981755429-debug.github.io/longyan-dashboard/data/meta.json?t="+now),now);}catch(e){errors.push("Metadata unavailable");}
    try{
      const runs=read(base+"/runs?branch=main&per_page=100",headers).workflow_runs;
      if(!Array.isArray(runs)||runs.some(r=>typeof r.status!=="string")) throw new Error("Invalid workflow response");
      active=runs.some(r=>r.status!=="completed");
    }catch(e){errors.push("GitHub workflow API unavailable");}
    incident("META",!meta,"龍延宮官網健康檢查異常","官網狀態資料持續無法讀取超過240分鐘，請人工查核。");
    incident("API",active===null,"龍延宮部署監控異常","GitHub API 持續無法讀取超過240分鐘，請人工查核。");
    if(meta){
      for(const key of ["todo","mtg","cal","doc","ev","lunar","rec"]){
        incident("SOURCE_"+key,meta.bad.includes(key),"龍延宮資料來源異常："+key,"此資料來源持續異常超過240分鐘，請查閱官網資料健康狀態。");
      }
      const d=watchdogDecision(meta.age,active!==false,(now-Number(p.getProperty(prefix+"ATTEMPT")||0))/60000,p.getProperty(prefix+"ALERTED")==="1");
      if(d.healthy)p.deleteProperty(prefix+"ALERTED");
      if(d.alert){try{notify("龍延宮官網更新異常","官網發布時間已超過240分鐘，請查閱 GitHub Actions。");p.setProperty(prefix+"ALERTED","1");}catch(e){errors.push("Publication notification failed");}}
      if(d.dispatch){
        p.setProperty(prefix+"ATTEMPT",String(now));
        if(live){
          try{
            if(!token)throw new Error("Missing token");
            const r=UrlFetchApp.fetch(base+"/dispatches",{method:"post",contentType:"application/json",headers,payload:JSON.stringify({ref:"main"}),muteHttpExceptions:true,followRedirects:false});
            if(![200,204].includes(r.getResponseCode()))throw new Error("Dispatch failed");
          }catch(e){errors.push("Dispatch failed");}
        }
      }
      console.log(JSON.stringify({mode:live?"LIVE":"DRY_RUN",ageMinutes:Math.round(meta.age),active,abnormalSources:meta.bad,decision:d}));
    }
    if(errors.length)throw new Error(errors.join("; "));
  }finally{lock.releaseLock();}
}

function installWatchdogDryRun(){
  const p=PropertiesService.getScriptProperties();
  if(p.getProperty("WATCHDOG_MODE")==="LIVE")throw new Error("Disable LIVE first");
  p.setProperty("WATCHDOG_MODE","DRY_RUN");
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==="watchdogTick"))ScriptApp.newTrigger("watchdogTick").timeBased().everyMinutes(30).create();
}
