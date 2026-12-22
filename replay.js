'use strict';
// Talishar V2: ReplayLibraries.php, ParseGamestate.php and Constants.php.
// Replay data always stays in the browser. No HTML from the log is executed.
const $ = id => document.getElementById(id);
const node = (tag,cls='',value='') => {
  const e=document.createElement(tag);
  e.className=cls; e.textContent=value; return e;
};
const decoder=new TextDecoder();
const speeds=[0.5,0.75,1,1.25,1.5,1.75,2,3];
for(const n of speeds) $('speed').add(new Option(n+'×',n,false,n===1));
let game, pos=0, camera=2, timer=null, revision=0, loading=0;
const local=location.protocol==='http:' && location.hostname==='127.0.0.1';
const width={1:1,2:1,3:16,5:7,6:14,7:15,8:3,9:2,10:3,13:1,16:15,17:4};
function parts(line,n) {
  // Empty tokens are real fields, e.g. the fifth field of an attack.
  if(!line.trim()) return [];
  const a=line.trim().split(' '),result=[];
  if(a.length%n) throw Error('录像中的区域字段不兼容，请检查录像版本');
  for(let i=0;i<a.length;i+=n) result.push(a.slice(i,i+n));
  return result;
}
// BuildGameState.php emits the bottom layer first. Keep the topmost one last.
const specialLayers=new Set(['LAYER','TRIGGER','MELD','PRETRIGGER','ABILITY','ATTACK']);
function parseLayers(line){
  const groups=[];
  for(const [kind,owner,source,,extra] of parts(line,7).reverse()){
    let id=specialLayers.has(kind)?source:kind;
    const usurped=id==='USURPED';
    if(usurped)id=extra;
    const last=groups.at(-1);
    if(last && last.id===id && last.owner===owner && last.usurped===usurped)last.count++;
    else groups.push({id,owner,usurped,count:1});
  }
  return groups;
}
function parseState(data){
  const lines=decoder.decode(data).split(/\r?\n/);
  const hp=lines[0].split(' ');
  if(lines.length<60 || !/^[12]$/.test(lines[54]) || !/^\d+$/.test(lines[41]) ||
     hp.length!==2 || hp.some(v=>!/^[-]?\d+$/.test(v))) throw Error('快照数据不完整');
  return {lines, hp, turn:+lines[41], player:+lines[54], phase:lines[42].split(' ')[0],
          layers:parseLayers(lines[52]),chain:parts(lines[44],12),stats:lines[45].split(' ')};
}
function zones(state,p){
  const result={},offset=(p-1)*18;
  for(const [i,n] of Object.entries(width)) result[i]=parts(state.lines[offset+Number(i)],n);
  result.energy=state.lines[offset+4].split(' ')[0];
  return result;
}
async function check(data,expected,name) {
  if(!data || !expected) throw Error('缺少 '+name+' 或校验值');
  const hash=await crypto.subtle.digest('SHA-256',data);
  if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==expected)
    throw Error(name+' 校验失败，请重新下载录像');
}
function clean(text,names){
  return text.replace(/<PLAYER[12]COLOR>/g,'').replace(/<[^>]*>/g,'')
    .replace(/\[\[TURN_START:\d+:\d+\]\]/g,'').replace(/&amp;/g,'&')
    .replace(/&#0?39;/g,"'").replace(/&quot;/g,'"').replace(/&nbsp;/g,' ')
    .replace(/\bPlayer[ \t]*([12])\b/gi,(_,id)=>names[id]).trim();
}
async function readReplay(file,job){
  if(!file || file.size>64*1024*1024) throw Error('请选择 64 MB 以内的 Talishar 录像 ZIP');
  let bytes=0,zip;
  try {
    zip=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>{
      if(!/^(replay(Metadata|Format)\.json|replayLog\.txt|origGamestate\.txt|replayState_\d+\.txt\.gz)$/.test(e.name)) return false;
      bytes+=e.originalSize;
      if(bytes>96*1024*1024) throw Error();
      return true;
    }});
  } catch {throw Error('无法解压，请选择完整的 Talishar 录像 ZIP')}
  if(!zip['replayFormat.json']) throw Error('未找到 V2 快照索引，请选择网站下载的原始 ZIP');
  const f=JSON.parse(decoder.decode(zip['replayFormat.json']));
  const meta=JSON.parse(decoder.decode(zip['replayMetadata.json']));
  const names=['',String(meta.p1DisplayName??'').trim()||'P1',String(meta.p2DisplayName??'').trim()||'P2'];
  if(f.version!==2 || f.storage!=='state-snapshots' || !Array.isArray(f.steps) ||
    !f.steps.length || f.steps.length>10000) throw Error('仅支持 Talishar V2 快照录像');
  const log=zip['replayLog.txt'], first=zip['origGamestate.txt'];
  await check(first,f.initialStateHash,'初始状态');
  if(f.logHash) await check(log,f.logHash,'对战记录');
  const frames=[],turns=[],events=[];
  let end=0,total=0;
  for(let i=-1;i<f.steps.length;i++){
    if(job!==loading) return;
    const step=i<0?0:f.steps[i];
    let data=first;
    if(i>=0){
      if(!Number.isSafeInteger(step)||step<1||(i>0 && step<=f.steps[i-1])) throw Error('录像步骤顺序异常');
      const gz=zip['replayState_'+step+'.txt.gz'];
      if(!gz) throw Error('缺少快照 #'+step);
      const len=new DataView(gz.buffer,gz.byteOffset).getUint32(gz.length-4,true);
      total+=len;
      if(len>2e6 || total>128e6) throw Error('录像快照过大');
      data=fflate.gunzipSync(gz,{out:new Uint8Array(len)});
      await check(data,f.stateHashes?.[step],'快照 #'+step);
    }
    const frame=parseState(data);
    // Validate all zones before replacing a working game.
    zones(frame,1);zones(frame,2);
    if(frame.turn!==turns.at(-1)?.turn || frame.player!==turns.at(-1)?.player)
      turns.push({turn:frame.turn,player:frame.player,index:frames.length});
    frame.t=turns.length-1;
    frame.step=step;
    frame.start=events.length;
    const next=f.logOffsets?.[step]??end;
    if(log && next>end){
      const text=clean(decoder.decode(log.subarray(end,next)),names);
      if(text) events.push(...text.split(/\r?\n/).filter(Boolean));
      end=next;
    }
    frame.end=events.length;
    frames.push(frame);
    if(i%80===0) await new Promise(requestAnimationFrame);
  }
  return {frames,turns,events,names,
          pov:Number(meta.savedByPlayerID)===1?1:2};
}
function card(id,badge=''){
  const el=node('div','card');
  if(!id){el.classList.add('back');return el}
  const name=id.replaceAll('_',' ');
  el.append(node('span','',name));
  if(/^[A-Za-z0-9_-]+$/.test(id)){
    const img=node('img');
    img.alt=name;
    img.onerror=()=>{img.remove();el.querySelector('.foot')?.remove();el.title=name+' · 本地卡图缺失，请更新卡图'};
    img.src='english/'+id+'.webp'+(revision?'?v='+revision:'');
    el.append(img);
    // Reproduce Talishar's square board crop using the original local face.
    // The hover preview and the fanned hands retain the full portrait.
    if(!/^[A-Z]+$/.test(id)){
      const foot=node('i','foot');
      foot.style.backgroundImage='url("'+img.src+'")';
      el.append(foot);
    }
  }
  if(badge) el.append(node('b','badge',badge));
  return el;
}
function fit(el){
  const n=el.children.length;
  if(!n) return;
  const w=el.firstElementChild.offsetWidth;
  const hand=el.classList.contains('hand');
  const gap=hand? -w*.19:3;
  el.style.setProperty('--overlap',Math.min(gap,(el.clientWidth-n*w)/Math.max(1,n-1))+'px');
  if(hand)Array.from(el.children).forEach((c,i)=>{
    const center=i-(n-1)/2;
    const tilt=center/Math.max(1.5,(n-1)/2);
    c.style.setProperty('--tilt',(el.id==='top'?-1:1)*tilt*7+'deg');
    c.style.setProperty('--lift',(el.id==='top'?-1:1)*tilt*tilt*7+'%');
  });
}
function group(area,label='',cls=''){
  const el=node('div','zone '+cls);
  el.style.setProperty('--area',area);
  el.classList.add(area);
  if(label) {el.classList.add('slot');el.dataset.label=label}
  $('board').append(el);return el;
}
function symbol(name,label){
  const img=node('img','symbol');
  img.src='symbol-'+name+'.png';img.alt=label;img.title=label;
  return img;
}
function renderHand(hand,cards,hidden){
  // Keep the current cards (and hover target) across unrelated replay steps.
  const faces=cards.map(([id])=>hidden?null:id);
  const key=JSON.stringify([loading,revision,faces]);
  if(hand.dataset.key===key)return;
  hand.replaceChildren(...faces.map(id=>card(id)));
  hand.dataset.key=key;
}
function side(state,p,lower){
  const z=zones(state,p), prefix=lower?'pOne':'pTwo';
  const hidden=!lower && $('hide').checked;
  renderHand($(lower?'bottom':'top'),z[1],hidden);
  const eq=z[3].filter(a=>a[0]!=='NONE00');
  const slots={Head:'头',Chest:'胸',Arms:'臂',Legs:'腿',Hero:'英雄',LWep:'武器',RWep:'副手'};
  const grid={Arms:'Hands',LWep:'WeaponLZone',RWep:'WeaponRZone'};
  for(const [slot,title] of Object.entries(slots)){
    const item=eq.find(a=>a[15]===slot || (slot==='RWep'&&a[15]==='Off-Hand'));
    const el=group(prefix+(grid[slot]||slot),title);
    if(item) el.append(card(item[0],+item[4]?item[4]:''));
  }
  const info=group(prefix+'Count','','info');
  const resources=node('span','resources');
  resources.append(symbol('resource','资源'),z.energy);
  info.append('手牌 '+z[1].length,resources);
  const arsenal=group(prefix+'Arsenal','备牌区','stack');
  arsenal.title='Arsenal · 备牌区';
  for(const a of z[5]) arsenal.append(card(hidden && a[1]==='DOWN'?null:a[0]));
  for(const [i,key,title] of [[8,'Graveyard','墓地'],[9,'Pitch','Pitch'],[10,'Banish','放逐'],[2,'Deck','牌库']]){
    const list=z[i],el=group(prefix+key,title);
    if(list.length) el.append(card(i===2?null:list.at(-1)[0]),node('b','pile',list.length));
  }
  const field=group(prefix+'Permanents','','stack');
  field.style.setProperty('--items',Math.max(1,z[16].length+z[6].length+z[7].length+z[17].length));
  for(const i of [16,6,7,17]) for(const a of z[i]){
    const el=card(a[0],i===16?a[2]:'');
    if(i===16)el.querySelector('.badge')?.prepend(symbol('health','生命'));
    field.append(el);
  }
}
const layersBox=node('section','activeLayersBox');
const layerTitle=node('header','layerTitle');
const layersList=node('div','activeLayersContents');
layersBox.hidden=true;
layersBox.append(layerTitle,layersList);
document.querySelector('main').append(layersBox);
let drag;
layerTitle.onpointerdown=e=>{
  if(e.button!==0)return;
  const rect=layersBox.getBoundingClientRect();
  drag=[e.clientX-rect.left,e.clientY-rect.top];
  layerTitle.setPointerCapture(e.pointerId);
};
layerTitle.onlostpointercapture=()=>{drag=null};
layerTitle.onpointermove=e=>{
  if(!drag)return;
  const bounds=layersBox.parentElement.getBoundingClientRect();
  layersBox.style.left=Math.max(0,Math.min(bounds.width-layersBox.offsetWidth,e.clientX-bounds.left-drag[0]))+'px';
  layersBox.style.top=Math.max(0,Math.min(bounds.height-layersBox.offsetHeight,e.clientY-bounds.top-drag[1]))+'px';
};
function renderLayers(groups){
  layersBox.hidden=!groups.length;
  layersList.replaceChildren();
  if(!groups.length)return;
  layersBox.style.setProperty('--num',groups.length);
  layerTitle.textContent='堆叠 · '+groups.reduce((n,g)=>n+g.count,0);
  layerTitle.title='拖动标题移动堆叠 · 最右侧先结算';
  for(const {id,owner,count,usurped} of groups){
    const el=card(id,'P'+owner);
    el.title=(game.names[owner]||'P'+owner)+' · '+id.replaceAll('_',' ')+(usurped?' · Usurped':'');
    if(count>1)el.append(node('b','groupedCardCountBadge','×'+count));
    layersList.append(el);
  }
  const bounds=layersBox.parentElement;
  if(layersBox.offsetLeft+layersBox.offsetWidth>bounds.clientWidth)
    layersBox.style.left=Math.max(0,bounds.clientWidth-layersBox.offsetWidth)+'px';
  if(layersBox.offsetTop+layersBox.offsetHeight>bounds.clientHeight)
    layersBox.style.top=Math.max(0,bounds.clientHeight-layersBox.offsetHeight)+'px';
  fit(layersList);
}
function render(){
  const s=game.frames[pos],t=s.t;
  $('board').replaceChildren();
  side(s,3-camera,false);side(s,camera,true);
  if(!document.querySelector('.hand .card:hover > img'))$('preview').hidden=true;
  const vitals=node('div','vitals');
  function life(p){
    const box=node('div',p===s.player?'active':'');
    box.append(node('span','name',game.names[p]));
    box.append(node('b','',s.hp[p-1]));return box;
  }
  const phase={M:'主阶段',A:'攻击反应',B:'防御',D:'防御反应',INSTANT:'瞬间',OVER:'结束',P:'支付',ARS:'备牌',PDECK:'回合结束'}[s.phase]||'选择';
  const turn=node('div','turnPhase');
  turn.append(node('strong','','T'+s.turn),node('span','',phase));
  const ap=node('small','actionPointCounter'+(s.player!==camera?' actionPointRed':''),s.lines[43]+' AP');
  ap.title='行动点';
  turn.append(ap);
  vitals.append(life(3-camera),turn,life(camera));
  $('board').append(vitals);
  const chain=group('combatChain','','combat');
  if(s.chain.length){
    const attack=node('div','currentAttack'),row=node('div','attDefRow');
    row.append(node('span','attDiv',s.stats[22]),symbol('attack','攻击'),symbol('defense','防御'),node('span','defDiv',s.stats[23]));
    const [first,...others]=s.chain;
    attack.append(row,card(first[0],'P'+first[1]));
    chain.append(attack);
    for(const a of others)chain.append(card(a[0],'P'+a[1]));
  }
  renderLayers(s.layers);
  if(s.phase==='OVER') chain.append(node('strong','result',game.names[s.lines[38]]?game.names[s.lines[38]]+' 获胜':'对局结束'));
  $('count').textContent=pos+' / '+(game.frames.length-1);
  $('seek').value=pos;
  $('camera').textContent='视角 · '+game.names[camera];
  $('turn').textContent='T'+s.turn+' · '+game.names[s.player];
  $('jump').value=t;
  const marker=$('timeline').children[t];
  if(!marker.classList.contains('activeTurn')){
    $('timeline').querySelector('.activeTurn')?.classList.remove('activeTurn');
    marker.classList.add('activeTurn');
    $('timeline').scrollLeft=marker.offsetLeft-$('timeline').offsetLeft-20;
  }
  $('before').disabled=!t;$('after').disabled=t===game.turns.length-1;
  $('prev').disabled=!pos;$('next').disabled=pos===game.frames.length-1;
  const log=$('log');
  log.replaceChildren();
  for(let i=Math.max(0,s.end-55);i<s.end;i++) log.append(node('p',i>=s.start?'new':'',game.events[i]));
  log.scrollTop=log.scrollHeight;
  document.querySelectorAll('.stack,.hand').forEach(fit);
  const others=chain.querySelectorAll(':scope > .card');
  if(others.length>1){
    const space=chain.clientWidth-chain.firstElementChild.offsetWidth-32;
    chain.style.setProperty('--chain-gap',Math.min(5,(space-others.length*others[0].offsetWidth)/(others.length-1))+'px');
  }
  if($('next').disabled) pause();
  if(chain.scrollWidth>chain.clientWidth) chain.classList.add('overflow');
}
const draw=new Audio('drawing_cards.wav'),clash=new Audio('sword-clash.wav');
function advance(){
  if(pos>=game.frames.length-1)return pause();
  const old=game.frames[pos],s=game.frames[++pos];
  render();
  if($('mute').checked)return;
  const sound=s.chain.length && !old.chain.length ? clash :
    [2,20].some(i=>parts(old.lines[i],1).length>parts(s.lines[i],1).length && parts(old.lines[i-1],1).length<parts(s.lines[i-1],1).length)?draw:null;
  if(sound){sound.currentTime=0;sound.volume=.28;sound.play().catch(()=>{})}
}
$('mute').onchange=()=>{draw.pause();clash.pause()};
function pause(){
  clearInterval(timer);timer=null;
  $('play').textContent='▶ 播放';
}
function toggle(){
  if(timer) return pause();
  if(pos===game.frames.length-1) seek(0);
  $('play').textContent='Ⅱ 暂停';
  timer=setInterval(advance,1000/Number($('speed').value));
}
function seek(n){
  pause();pos=Math.max(0,Math.min(game.frames.length-1,n));render();
}
function goTurn(t){if(game.turns[t])seek(game.turns[t].index)}
const mobile=matchMedia('(max-width: 850px)');
const controls=['before','transport','after','seek','count','speed','jump','flip'];
const homes=controls.map(id=>{
  const home=document.createComment(id);
  $(id).before(home);
  return home;
});
function panel(open){
  $('panel').hidden=!open;$('tab').hidden=open;document.body.classList.toggle('wide',!open);
  const compact=game && !open;
  controls.forEach((id,i)=>{
    if(compact)$('mini').append($(id));
    else homes[i].after($(id));
  });
  $('mini').hidden=!compact;
  if(open)$('panel').querySelector('.header').insertBefore($('full'),$('close'));
  else $('dock').append($('full'));
  $('dock').hidden=open;
  layersBox.style.removeProperty('top');
  layersBox.style.removeProperty('left');
  if(game)render();
}
let restorePanel=true;
function fullscreenChanged(){
  const active=!!document.fullscreenElement;
  const label=active?'退出全屏':'全屏';
  $('full').querySelector('span').textContent=label;
  $('full').title=label+' (F)';
  $('full').setAttribute('aria-label',label);
  $('full').setAttribute('aria-pressed',String(active));
  panel(active?false:restorePanel);
}
async function fullscreen(){
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else{
      restorePanel=!$('panel').hidden;
      await document.documentElement.requestFullscreen();
    }
  }catch{
    notice('浏览器未允许全屏，可使用 F11 并收起面板');
    setTimeout(()=>notice(''),3500);
  }
}
$('full').onclick=fullscreen;
document.addEventListener('fullscreenchange',fullscreenChanged);
mobile.addEventListener('change',()=>{if(!document.fullscreenElement)panel(!mobile.matches)});
function notice(msg){
  $('error').hidden=!msg;$('error').textContent=msg;
}
async function importFile(file){
  pause(); const job=++loading;
  notice('正在校验录像…');
  try{
    const data=await readReplay(file,job);
    if(job!==loading)return;
    game=data;camera=game.pov;pos=0;
    $('welcome').hidden=true;
    $('controls').disabled=false;
    $('seek').max=game.frames.length-1;
    $('timeline').replaceChildren();$('jump').replaceChildren();
    game.turns.forEach(({turn,player},i)=>{
      const button=node('button','turnMarker');
      button.append(node('b','turnNumber','T'+turn),node('span','turnPlayer',game.names[player]));
      button.onclick=()=>goTurn(i);$('timeline').append(button);
      $('jump').add(new Option('第 '+turn+' 回合 · '+game.names[player],i));
    });
    document.body.classList.add('loaded');
    panel(!mobile.matches && !document.fullscreenElement);
    notice('');
  }catch(e){
    if(job===loading)notice('导入失败 · '+e.message);
  }
}
$('pick').onclick=$('open').onclick=()=>$('file').click();
$('file').onchange=e=>{if(e.target.files.length)importFile(e.target.files[0]);e.target.value=''};
document.ondragover=e=>e.preventDefault();
document.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)importFile(e.dataTransfer.files[0])};
$('tab').onclick=()=>panel(true);$('close').onclick=()=>panel(false);
$('play').onclick=toggle;
$('prev').onclick=()=>seek(pos-1);
$('next').onclick=()=>{pause();advance()};
$('speed').onchange=()=>{if(timer){pause();toggle()}};
$('reset').onclick=()=>seek(0);
$('seek').oninput=e=>seek(+e.target.value);
$('hide').onchange=render;
$('flip').onclick=()=>{camera=3-camera;render()};
$('jump').onchange=e=>goTurn(+e.target.value);
$('before').onclick=()=>goTurn(game.frames[pos].t-1);
$('after').onclick=()=>goTurn(game.frames[pos].t+1);
window.onresize=()=>{if(game)render()};
document.onkeydown=e=>{
  if(e.code==='KeyF' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat){
    e.preventDefault();fullscreen();return;
  }
  if(!game||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.target.matches('select') && e.code!=='Space')return;
  if(e.code==='Space'){
    e.preventDefault();
    if(!e.repeat){
      if($('single').checked){pause();advance()}else toggle();
    }
  }else if(['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();seek(pos+(e.key==='ArrowRight'?1:-1));
  }
};
document.onmouseover=e=>{
  const img=e.target.closest('.card')?.querySelector(':scope > img'),preview=$('preview');
  preview.hidden=!img;
  if(img){
    preview.classList.toggle('square',img.naturalWidth===img.naturalHeight);
    preview.src=img.src;preview.style.left=e.clientX>innerWidth/2?'4vw':'auto';
    preview.style.right=e.clientX>innerWidth/2?'auto':'4vw';
  }
};
document.onmouseout=e=>{if(!e.relatedTarget)$('preview').hidden=true};
function showProgress(s){
  $('update').disabled=s.running;
  if(s.error) $('status').textContent=s.error;
  else if(s.total){
    $('status').textContent=(s.running?'检查中 ':'已检查 ')+s.done+' / '+s.total+' · 更新 '+s.new+' 张'+(s.failed?' · 失败 '+s.failed+' 张，请重试':'');
    if(!s.running && s.new && !revision){revision=Date.now();if(game)render()}
  }else if(s.running)$('status').textContent='正在获取英文卡图清单…';
}
let syncing=false;
async function poll(start=false){
  if(syncing)return;
  syncing=true;
  let delay=45000;
  try{
    const res=await fetch(start?'/update':'/status',start?{method:'POST',headers:{'X-Replay':'local'}}:{});
    if(!res.ok)throw Error();
    const s=await res.json();
    if(s.running) delay=1000;
    showProgress(s);
  }catch{
    $('status').textContent='卡图服务未连接，请重新打开 Talishar Replay.cmd';
    $('update').disabled=false;
  }finally{
    syncing=false;clearTimeout(poll.id);poll.id=setTimeout(poll,delay);
  }
}
$('update').onclick=()=>{
  if(local){revision=0;poll(true)}
  else $('status').textContent='请双击同目录的 Talishar Replay.cmd，在打开的页面中点击更新卡图。';
};
if(local)poll();
panel(!mobile.matches);
