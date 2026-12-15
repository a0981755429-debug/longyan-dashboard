function watchdogDecision(age, active, sinceAttempt, alerted) {
  const valid = Number.isFinite(age) && age >= 0;
  return { dispatch: valid && age > 90 && !active && sinceAttempt >= 60,
    alert: valid && age > 240 && !alerted, healthy: valid && age <= 90 };
}

function watchdogTick() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const p = PropertiesService.getScriptProperties();
    const live = p.getProperty("WATCHDOG_MODE") === "LIVE";
    const now = Date.now();
    const base = "https://api.github.com/repos/a0981755429-debug/longyan-dashboard/actions/workflows/deploy.yml";
    const token = p.getProperty("GITHUB_TOKEN");
    const headers = {Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
    if(token) headers.Authorization = "Bearer " + token;
    const read = (url, h) => {
      const r=UrlFetchApp.fetch(url,{headers:h||{},muteHttpExceptions:true,followRedirects:false});
      if(r.getResponseCode()!==200) throw new Error("Read HTTP "+r.getResponseCode());
      return JSON.parse(r.getContentText());
    };
    const meta = read("https://a0981755429-debug.github.io/longyan-dashboard/data/meta.json?t="+now);
    const age = (now-Date.parse(meta.at))/60000;
    if(!Number.isFinite(age)||age<0) throw new Error("Invalid publication timestamp");
    const runs = read(base+"/runs?branch=main&per_page=100",headers).workflow_runs;
    if(!Array.isArray(runs)) throw new Error("Invalid workflow response");
    const active = runs.some(r=>r.status!=="completed");
    const prefix=live?"LIVE_":"TEST_";
    const last = Number(p.getProperty(prefix+"ATTEMPT")||0);
    const decision = watchdogDecision(age,active,(now-last)/60000,p.getProperty(prefix+"ALERTED")==="1");
    const sheets=Object.values(meta.sheets||{});
    console.log(JSON.stringify({mode:live?"LIVE":"DRY_RUN",ageMinutes:Math.round(age),active,abnormalSources:sheets.filter(s=>s.status!=="ok").length,decision}));
    if(decision.healthy) p.deleteProperty(prefix+"ALERTED");
    if(decision.alert) {
      if(live) {
        const to=p.getProperty("ADMIN_EMAIL");
        if(!to) throw new Error("ADMIN_EMAIL not configured");
        MailApp.sendEmail(to,"龍延宮官網更新異常","官網發布時間已超過240分鐘。請查閱 GitHub Actions 與資料健康狀態。");
      }
      p.setProperty(prefix+"ALERTED","1");
    }
    if(decision.dispatch) {
      if(live && !token) throw new Error("GITHUB_TOKEN not configured");
      p.setProperty(prefix+"ATTEMPT",String(now));
      if(live) {
        const r=UrlFetchApp.fetch(base+"/dispatches",{method:"post",contentType:"application/json",headers,payload:JSON.stringify({ref:"main"}),muteHttpExceptions:true,followRedirects:false});
        if(![200,204].includes(r.getResponseCode())) throw new Error("Dispatch HTTP "+r.getResponseCode());
      }
    }
  } finally {lock.releaseLock();}
}

function installWatchdogDryRun() {
  const p=PropertiesService.getScriptProperties();
  if(p.getProperty("WATCHDOG_MODE")==="LIVE") throw new Error("Disable LIVE before installing test trigger");
  p.setProperty("WATCHDOG_MODE","DRY_RUN");
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==="watchdogTick"))
    ScriptApp.newTrigger("watchdogTick").timeBased().everyMinutes(30).create();
}
