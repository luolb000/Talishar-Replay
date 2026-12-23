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
let english=false;
const tr=(zh,en)=>english?en:zh;
const cardCount=n=>tr(n+' 张',n+(n===1?' card':' cards'));
const turnLabel=(turn,p)=>tr('第 '+turn+' 回合','Turn '+turn)+' · '+game.names[p];

// Capture static copy once. Both languages use the same controls and event handlers.
const labels=[];
for(const attr of ['','aria-label','title','alt']){
  const key=attr?'data-en-'+attr:'data-en';
  for(const el of document.querySelectorAll('['+key+']')){
    const zh=attr?el.getAttribute(attr):el.textContent,en=el.getAttribute(key);
    labels.push(()=>attr?el.setAttribute(attr,tr(zh,en)):el.textContent=tr(zh,en));
  }
}
const languageKey='talisharReplayLanguage';
function savedLanguage(){
  try{
    // The loopback launcher uses a different port on each start.
    if(local)return document.cookie.split('; ').find(v=>v.startsWith(languageKey+'='))?.split('=')[1];
    return localStorage.getItem(languageKey);
  }catch{return null}
}
function setLanguage(code){
  english=code==='en';
  $('language').value=document.documentElement.lang=english?'en':'zh-CN';
  labels.forEach(update=>update());
  fullLabel();
  playLabel();
  if(noticeText)notice(noticeText);
  if(updateText)$('status').textContent=updateText();
  if(game){
    game.turns.forEach(({turn,player},i)=>$('jump').options[i].text=turnLabel(turn,player));
    const selected=document.querySelector('.chainLink[aria-pressed="true"]');
    const scroll=$('log').scrollTop;
    render(selected?Array.from(selected.parentElement.children).indexOf(selected):undefined);
    $('log').scrollTop=scroll;
  }
}
$('language').onchange=()=>{
  const code=$('language').value;
  setLanguage(code);
  try{
    if(local)document.cookie=languageKey+'='+code+'; Max-Age=31536000; Path=/; SameSite=Strict';
    else localStorage.setItem(languageKey,code);
  }catch{} // Private browsing may disable storage.
  $('language').blur();
};
function playLabel(){
  $('play').textContent=timer?tr('Ⅱ 暂停','Ⅱ Pause'):tr('▶ 播放','▶ Play');
}
class ReplayError extends Error{
  constructor(zh,en){
    super(tr(zh,en));
    this.describe=()=>tr(zh,en);
  }
}
const width={1:1,2:1,3:16,5:7,6:14,7:15,8:3,9:2,10:3,13:1,16:15,17:4};
function parts(line,n) {
  // Empty tokens are real fields, e.g. the fifth field of an attack.
  if(!line.trim()) return [];
  const a=line.trim().split(' '),result=[];
  if(a.length%n) throw new ReplayError('录像中的区域字段不兼容，请检查录像版本','Incompatible zone data. Check the replay version.');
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
// ParseGamestate: resolved links precede a single row of per-link summaries.
// Use only this snapshot so seeking, undo and closing the chain cannot leak links.
function resolvedLinks(lines){
  const count=Number(lines[56]);
  if(!Number.isSafeInteger(count)||count<1||57+count>=lines.length)return [];
  const summary=lines[57+count].trim().split(' ');
  const stride=summary.length/count;
  const links=[];
  for(let i=0;i<count;i++){
    const record=lines[57+i];
    // Unsupported history must not prevent playback of the active link.
    if(!record.trim()||record.trim().split(' ').length%10)return [];
    const cards=parts(record,10);
    const data=stride===10||stride===9?summary.slice(i*stride,(i+1)*stride):[];
    const values=data[9]?.split(',')||[];
    const attacker=cards[0][1];
    let block=0;
    for(const [j,entry] of cards.entries()){
      if(entry[1]!==attacker){
        if(!/^-?\d+$/.test(values[j])){block='—';break}
        block+=Number(values[j]);
      }
    }
    links.push({cards,values,power:data[1]||'—',block,damage:data[0]||'—',
      hit:data.length?data[5]==='1'||Number(data[0])>0:null,
      draconic:data[2]?.split(',').includes('DRACONIC')});
  }
  return links;
}
function parseState(data){
  const lines=decoder.decode(data).split(/\r?\n/);
  const hp=lines[0].split(' ');
  if(lines.length<60 || !/^[12]$/.test(lines[54]) || !/^\d+$/.test(lines[41]) ||
     hp.length!==2 || hp.some(v=>!/^[-]?\d+$/.test(v))) throw new ReplayError('快照数据不完整','Incomplete snapshot');
  return {lines, hp, turn:+lines[41], player:+lines[54], phase:lines[42].split(' ')[0],
          links:resolvedLinks(lines),layers:parseLayers(lines[52]),chain:parts(lines[44],12),stats:lines[45].split(' ')};
}
function zones(state,p){
  const result={},offset=(p-1)*18;
  for(const [i,n] of Object.entries(width)) result[i]=parts(state.lines[offset+Number(i)],n);
  result.energy=state.lines[offset+4].split(' ')[0];
  return result;
}
async function check(data,expected,zh,en) {
  if(!data || !expected) throw new ReplayError('缺少 '+zh+' 或校验值','Missing '+en+' or checksum');
  const hash=await crypto.subtle.digest('SHA-256',data);
  if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==expected)
    throw new ReplayError(zh+' 校验失败，请重新下载录像','Checksum failed for '+en+'. Download the replay again.');
}
function clean(text,names){
  return text.replace(/<PLAYER[12]COLOR>/g,'').replace(/<[^>]*>/g,'')
    .replace(/\[\[TURN_START:\d+:\d+\]\]/g,'').replace(/&amp;/g,'&')
    .replace(/&#0?39;/g,"'").replace(/&quot;/g,'"').replace(/&nbsp;/g,' ')
    .replace(/\bPlayer[ \t]*([12])\b/gi,(_,id)=>names[id]).trim();
}
async function readReplay(file,job){
  if(!file || file.size>64*1024*1024) throw new ReplayError('请选择 64 MB 以内的 Talishar 录像 ZIP','Choose a Talishar replay ZIP up to 64 MB');
  let bytes=0,zip;
  try {
    zip=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>{
      if(!/^(replay(Metadata|Format)\.json|replayLog\.txt|origGamestate\.txt|replayState_\d+\.txt\.gz)$/.test(e.name)) return false;
      bytes+=e.originalSize;
      if(bytes>96*1024*1024) throw Error();
      return true;
    }});
  } catch {throw new ReplayError('无法解压，请选择完整的 Talishar 录像 ZIP','Cannot unzip this file. Choose a complete Talishar replay ZIP.')}
  if(!zip['replayFormat.json']) throw new ReplayError('未找到 V2 快照索引，请选择网站下载的原始 ZIP','Missing V2 snapshot index. Choose the original ZIP from Talishar.');
  const f=JSON.parse(decoder.decode(zip['replayFormat.json']));
  const meta=JSON.parse(decoder.decode(zip['replayMetadata.json']));
  const names=['',String(meta.p1DisplayName??'').trim()||'P1',String(meta.p2DisplayName??'').trim()||'P2'];
  if(f.version!==2 || f.storage!=='state-snapshots' || !Array.isArray(f.steps) ||
    !f.steps.length || f.steps.length>10000) throw new ReplayError('仅支持 Talishar V2 快照录像','Only Talishar V2 snapshot replays are supported');
  const log=zip['replayLog.txt'], first=zip['origGamestate.txt'];
  await check(first,f.initialStateHash,'初始状态','initial state');
  if(f.logHash) await check(log,f.logHash,'对战记录','game log');
  const frames=[],turns=[],events=[];
  let end=0,total=0;
  for(let i=-1;i<f.steps.length;i++){
    if(job!==loading) return;
    const step=i<0?0:f.steps[i];
    let data=first;
    if(i>=0){
      if(!Number.isSafeInteger(step)||step<1||(i>0 && step<=f.steps[i-1])) throw new ReplayError('录像步骤顺序异常','Replay steps are out of order');
      const gz=zip['replayState_'+step+'.txt.gz'];
      if(!gz) throw new ReplayError('缺少快照 #'+step,'Missing snapshot #'+step);
      const len=new DataView(gz.buffer,gz.byteOffset).getUint32(gz.length-4,true);
      total+=len;
      if(len>2e6 || total>128e6) throw new ReplayError('录像快照过大','Replay snapshots are too large');
      data=fflate.gunzipSync(gz,{out:new Uint8Array(len)});
      await check(data,f.stateHashes?.[step],'快照 #'+step,'snapshot #'+step);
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
  // Talishar tracks the equipment half separately, with the same printed card.
  if(id==='teklovossen_the_mechropotentb')id='teklovossen_the_mechropotent';
  const name=id.replaceAll('_',' ');
  el.append(node('span','',name));
  if(/^[A-Za-z0-9_-]+$/.test(id)){
    const img=node('img');
    img.alt=name;
    img.onerror=()=>{img.remove();el.querySelector('.foot')?.remove();el.title=name+tr(' · 本地卡图缺失，请更新卡图',' · Missing image. Update cards to download it.')};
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
function group(area,label='',cls='',tag='div'){
  const el=node(tag,'zone '+cls);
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
  const key=JSON.stringify([loading,revision,english,faces]);
  if(hand.dataset.key===key)return;
  hand.replaceChildren(...faces.map(id=>card(id)));
  hand.dataset.key=key;
}
// Talishar UILibraries.php: isFaceDownMod, excluding any suffix on the modifier.
const faceDownMods=new Set(['INT','DOWN','UZURI','NTSTONERAIN','STONERAIN','TRAPDOOR']);
const pileViewer=$('pileViewer');
function openPile(title,faces){
  pause();
  $('preview').hidden=true;
  pileViewer.append($('preview'));
  $('pileTitle').textContent=title;
  $('pileTotal').textContent=cardCount(faces.length);
  const cards=$('pileCards');
  cards.replaceChildren();
  for(let i=faces.length-1;i>=0;i--){
    const {id,down}=faces[i];
    const el=card(id,down && id?tr('暗置','Face down'):'');
    if(!id)el.append(node('span','',tr('暗置','Face down')));
    cards.append(el);
  }
  if(!faces.length)cards.append(node('p','',tr('这里还没有牌','No cards here yet')));
  pileViewer.showModal();
  cards.scrollTop=0;
}
$('pileClose').onclick=()=>pileViewer.close();
pileViewer.onclick=e=>{
  if(e.target===pileViewer)pileViewer.close();
};
pileViewer.onclose=()=>{
  if(pileViewer.open)return;
  $('preview').hidden=true;
  document.body.append($('preview'));
  $('pileCards').replaceChildren();
};
const tekloHeroes=new Set(['teklovossen','teklovossen_esteemed_magnate','professor_teklovossen']);
// Also show an empty soul on these heroes before their first charge.
const soulHeroes=new Set(['boltyn','ser_boltyn_breaker_of_dawn','prism','prism_sculptor_of_arc_light',
  'prism_advent_of_thrones','prism_awakener_of_sol','teklovossen_the_mechropotent']);
function subcards(item){
  return item[10].split(',').filter(id=>id && id!=='-');
}
function inspectPile(el,label,faces){
  el.title=tr('查看 '+label+'（'+faces.length+' 张）','View '+label+' ('+cardCount(faces.length)+')');
  el.setAttribute('aria-label',el.title);
  el.setAttribute('aria-haspopup','dialog');
  el.onclick=()=>openPile(label,faces);
}
// Keep the top card in its slot. Only the title strips fan out on hover.
function showStack(el,top,under,pitch=false){
  el.append(top);
  if(!under.length)return;
  el.classList.add(pitch?'pitchStack':'gearStack');
  el.style.setProperty('--rows',pitch?under.length:1);
  for(const [index,id] of under.entries()){
    const strip=card(id);
    strip.classList.add('underCard');
    strip.style.setProperty('--index',index);
    strip.querySelector('.foot')?.remove();
    el.append(strip);
  }
}
function side(state,p,lower){
  const z=zones(state,p), prefix=lower?'pOne':'pTwo';
  const hidden=!lower && $('hide').checked;
  renderHand($(lower?'bottom':'top'),z[1],hidden);
  const eq=z[3].filter(a=>a[0]!=='NONE00');
  const teklo=eq.some(a=>a[15]==='Hero' && tekloHeroes.has(a[0]));
  const slots=english?{Head:'Head',Chest:'Chest',Arms:'Arms',Legs:'Legs',Hero:'Hero',LWep:'Weapon',RWep:'Off-hand'}:
    {Head:'头',Chest:'胸',Arms:'臂',Legs:'腿',Hero:'英雄',LWep:'武器',RWep:'副手'};
  const grid={Arms:'Hands',LWep:'WeaponLZone',RWep:'WeaponRZone'};
  for(const [slot,title] of Object.entries(slots)){
    const item=eq.find(a=>a[15]===slot || (slot==='RWep'&&a[15]==='Off-Hand'));
    const armor=['Head','Chest','Arms','Legs'].includes(slot);
    const under=item && armor?subcards(item):[];
    const el=group(prefix+(grid[slot]||slot),title,under.length?'inspectPile':'',under.length?'button':'div');
    if(item){
      const equipment=card(item[0]);
      if(+item[4]){
        const counter=node('b','defCounter',item[4]);
        counter.setAttribute('aria-label',tr('防御修正 ','Defense modifier ')+item[4]);
        equipment.append(counter);
      }
      if(slot==='Hero' && (z[13].length || soulHeroes.has(item[0]))){
        // Mechropotent also records Soul under the hero. Its printed counter stays
        // at the transformation total even as cards leave, so never use item[2].
        const count=z[13].length || (item[0]==='teklovossen_the_mechropotent'?subcards(item).length:0);
        const badge=node('b','badge soulCount',String(count));
        badge.setAttribute('aria-label','Soul · '+cardCount(count));
        equipment.title=badge.getAttribute('aria-label');
        equipment.append(badge);
      }
      if(armor && (teklo || under.length)){
        // CharacterPieces[10] lists cards underneath, including duplicate names.
        const count=1+under.length;
        const badge=node('b','badge equipmentCount',String(count));
        badge.setAttribute('aria-label',tr('装备共 '+count+' 张，含当前装备',cardCount(count)+' including the top equipment'));
        equipment.append(badge);
      }
      // CharacterPieces[6] remains set after defending until the equipment leaves the chain.
      if(item[6]==='1'){
        const mark=symbol('onChain',tr('仍在战斗链上','On the combat chain'));
        mark.classList.add('onChain');
        equipment.append(mark);
        equipment.title=tr('仍在战斗链上','On the combat chain');
      }
      showStack(el,equipment,under);
      if(under.length){
        const faces=[...under].reverse().map(id=>({id}));
        faces.push({id:item[0]});
        inspectPile(el,game.names[p]+' · '+title,faces);
      }
    }
  }
  const info=group(prefix+'Count','','info');
  const resources=node('span','resources');
  resources.append(symbol('resource',tr('资源','Resources')),z.energy);
  info.append(tr('手牌 ','Hand ')+z[1].length,resources);
  const arsenal=group(prefix+'Arsenal',tr('备牌区','Arsenal'),'stack');
  arsenal.title=tr('Arsenal · 备牌区','Arsenal');
  for(const a of z[5]) arsenal.append(card(hidden && a[1]==='DOWN'?null:a[0]));
  for(const [i,key,title] of [[8,'Graveyard',tr('墓地','Graveyard')],[9,'Pitch','Pitch'],[10,'Banish',tr('放逐','Banished')],[2,'Deck',tr('牌库','Deck')]]){
    const list=z[i];
    if(i!==2){
      const el=group(prefix+key,title,'inspectPile','button');
      const faces=list.map(([name,mod])=>{
        const down=i===10 && faceDownMods.has(mod.split('-')[0]);
        const concealed=hidden && (down || (i===9 && state.phase==='PDECK'));
        return {id:concealed?null:name,down};
      });
      const label=game.names[p]+' · '+title;
      inspectPile(el,label,faces);
      if(faces.length){
        const under=i===9?faces.slice(-4,-1).reverse().map(face=>face.id):[];
        showStack(el,card(faces.at(-1).id),under,i===9);
        el.append(node('b','pile',faces.length));
      }
      continue;
    }
    const el=group(prefix+key,title);
    if(list.length)el.append(card(null),node('b','pile',list.length));
  }
  const field=group(prefix+'Permanents','','stack');
  field.style.setProperty('--items',Math.max(1,z[16].length+z[6].length+z[7].length+z[17].length));
  for(const i of [16,6,7,17]) for(const a of z[i]){
    const el=card(a[0],i===16?a[2]:'');
    if(i===16)el.querySelector('.badge')?.prepend(symbol('health',tr('生命','Life')));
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
  layerTitle.textContent=tr('堆叠','Stack')+' · '+groups.reduce((n,g)=>n+g.count,0);
  layerTitle.title=tr('拖动标题移动堆叠 · 最右侧先结算','Drag to move the stack · Rightmost resolves first');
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
function showLink(body,link){
  const attack=node('div','chainSide attackSide'),defense=node('div','chainSide defenseSide');
  const totals=node('div','attDefRow');
  for(const [icon,label,value,cls] of [['attack',tr('攻击','Attack'),link.power,'attDiv'],['defense',tr('防御','Defense'),link.block,'defDiv']]){
    const stat=node('div',cls);
    stat.append(symbol(icon,label),String(value));
    totals.append(stat);
  }
  const attacker=link.cards[0][1];
  for(const [i,[id,owner]] of link.cards.entries()){
    const side=owner===attacker?attack:defense;
    const el=card(id,'P'+owner);
    const value=link.values?.[i];
    el.title=[game.names[owner],id.replaceAll('_',' '),value==null?'':(side===attack?tr('攻击','Attack'):tr('防御','Defense'))+' '+value].filter(Boolean).join(' · ');
    side.append(el);
  }
  body.replaceChildren(attack,totals,defense);
  // Share spare width with the side that has more cards before overlapping them.
  body.style.removeProperty('--card-size');
  body.style.removeProperty('grid-template-columns');
  const preferred=attack.firstElementChild.offsetWidth;
  const available=attack.clientWidth+defense.clientWidth;
  const need=side=>1+Math.min(3,Math.max(0,side.children.length-1))*.58;
  const left=need(attack),right=need(defense);
  const size=Math.min(preferred,Math.floor(available/(left+right)));
  const split=Math.max(left*size,Math.min(available/2,available-right*size));
  body.style.gridTemplateColumns=split+'px auto minmax(0,1fr)';
  body.style.setProperty('--card-size',size+'px');
  for(const side of [attack,defense]){
    const n=side.children.length;
    if(n>1){
      // Keep each side independently inspectable even on very long links.
      const gap=Math.max(-size*.77,Math.min(5,(side.clientWidth-n*size)/(n-1)));
      side.style.setProperty('--overlap',gap+'px');
      if(size*n+gap*(n-1)>side.clientWidth+1)side.classList.add('scrollable');
    }
  }
}
function linkLabel(link){
  if(link.active)return tr('当前','Current');
  if(link.hit==null)return tr('已结算','Resolved');
  return link.hit?tr('命中','Hit'):tr('未命中','No hit');
}
function renderCombat(chain,s,selectedIndex){
  if(!s.links.length&&!s.chain.length)return;
  const links=s.links.slice();
  if(s.chain.length)links.push({cards:s.chain,power:s.stats[22],block:s.stats[23],active:true});
  const bar=node('div','chainBar'),rail=node('div','chainRail'),status=node('span','chainStatus');
  const body=node('div','chainBody');
  rail.setAttribute('aria-label',tr('战斗链','Combat chain'));
  rail.setAttribute('role','group');
  rail.addEventListener('wheel',event=>{
    if(!event.deltaY||event.ctrlKey||rail.scrollWidth<=rail.clientWidth)return;
    event.preventDefault();
    rail.scrollLeft+=event.deltaY;
  },{passive:false});
  bar.append(node('span','chainLabel',tr('战斗链','Combat chain')),rail,status);
  chain.append(bar,body);
  let selected=selectedIndex??links.length-1,shown=-1;
  function display(index){
    if(index===shown)return;
    shown=index;
    const link=links[index];
    status.textContent=link.hit?tr('命中 · '+link.damage+' 伤害','Hit · '+link.damage+' damage'):linkLabel(link);
    status.classList.toggle('hit',!!link.hit);
    for(const [i,button] of Array.from(rail.children).entries()){
      button.classList.toggle('shown',i===index);
      button.setAttribute('aria-pressed',String(i===selected));
    }
    showLink(body,link);
  }
  for(const [i,link] of links.entries()){
    const button=node('button','chainLink',String(i+1));
    const label=linkLabel(link);
    if(!link.active&&link.hit!=null)button.append(symbol(link.hit?'hit':'defense',label));
    if(link.draconic)button.append(symbol('draconic',tr('龙族','Draconic')));
    button.setAttribute('aria-label',tr('第 '+(i+1)+' 链节','Link '+(i+1))+' · '+label+' · '+tr('攻击 ','Attack ')+link.power+' · '+tr('防御 ','Defense ')+link.block);
    // Rebuilding the translated bar under a stationary cursor also fires pointerenter.
    button.onpointermove=e=>{if(e.pointerType==='mouse')display(i)};
    button.onpointerleave=()=>display(selected);
    button.onclick=()=>{
      pause();
      rail.children[selected].setAttribute('aria-pressed','false');
      selected=i;
      button.setAttribute('aria-pressed','true');
      display(i);
    };
    rail.append(button);
  }
  display(selected);
  rail.scrollLeft=selected===links.length-1?rail.scrollWidth:0;
  if(selectedIndex!=null)rail.children[selected].scrollIntoView({block:'nearest',inline:'nearest'});
}
// Pitch entries include instance IDs, while the deck stores only card names.
// Only number cards when the next deck bottom confirms the entire transfer.
function pitchOrder(cards,next,offset){
  if(!next)return [];
  if(new Set(cards.map(([,uid])=>uid)).size!==cards.length)return [];
  const remaining=new Set(parts(next.lines[offset+9],2).map(([,uid])=>uid));
  const moved=cards.filter(([,uid])=>!remaining.has(uid));
  if(!moved.length || moved.length+remaining.size!==cards.length)return [];
  const bottom=parts(next.lines[offset+2],1).slice(-moved.length);
  if(bottom.length!==moved.length)return [];
  const order=[];
  for(const [id] of bottom){
    const index=moved.findIndex(card=>card[0]===id);
    if(index===-1)return [];
    order.push(moved.splice(index,1)[0][1]);
  }
  return order;
}
function renderPitchReturn(state,next){
  // The acting player can change mid-cleanup while the turn owner stays the same.
  const player=Number(state.lines[40]);
  if(player!==1 && player!==2)return;
  const offset=(player-1)*18;
  const cards=parts(state.lines[offset+9],2);
  if(!cards.length)return;
  const hidden=player!==camera && $('hide').checked;
  const order=hidden?[]:pitchOrder(cards,next,offset);
  const box=node('section','pitchReturn'),header=node('header'),row=node('div','pitchCards');
  const label=order.length>1?tr('数字为本步放回顺序','Numbers show return order'):order.length?tr('金框为本步放回的牌','Gold border marks the returned card'):tr('共 ','')+cardCount(cards.length);
  header.append(node('strong','',game.names[player]+tr(' 将 Pitch 牌放回牌库底',' returns pitched cards to the bottom of the deck')),node('span','',label));
  for(const [id,uid] of cards){
    const n=order.indexOf(uid)+1;
    const el=card(hidden?null:id,n && order.length>1?String(n):'');
    if(n)el.classList.add('returning');
    row.append(el);
  }
  box.append(header,row);
  $('board').append(box);
}
function render(selectedIndex){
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
  const phases=english?
    {M:'Main',A:'Atk. reaction',B:'Defend',D:'Def. reaction',INSTANT:'Instant',OVER:'Game over',P:'Pitch',ARS:'Arsenal',PDECK:'Pitch order'}:
    {M:'主阶段',A:'攻击反应',B:'防御',D:'防御反应',INSTANT:'瞬间',OVER:'结束',P:'支付',ARS:'备牌',PDECK:'放回牌底'};
  const phase=phases[s.phase]||tr('选择','Choose');
  const turn=node('div','turnPhase');
  turn.append(node('strong','','T'+s.turn),node('span','',phase));
  const ap=node('small','actionPointCounter'+(s.player!==camera?' actionPointRed':''),s.lines[43]+' AP');
  ap.title=tr('行动点','Action points');
  turn.append(ap);
  vitals.append(life(3-camera),turn,life(camera));
  $('board').append(vitals);
  const chain=group('combatChain','','combat');
  renderLayers(s.layers);
  renderCombat(chain,s,selectedIndex);
  if(s.phase==='PDECK')renderPitchReturn(s,game.frames[pos+1]);
  if(s.phase==='OVER') chain.append(node('strong','result',game.names[s.lines[38]]?game.names[s.lines[38]]+tr(' 获胜',' wins'):tr('对局结束','Game over')));
  $('count').textContent=pos+' / '+(game.frames.length-1);
  $('seek').value=pos;
  $('camera').textContent=tr('视角 · ','View · ')+game.names[camera];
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
  if($('next').disabled) pause();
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
  playLabel();
}
function toggle(){
  if(timer) return pause();
  if(pos===game.frames.length-1) seek(0);
  timer=setInterval(advance,1000/Number($('speed').value));
  playLabel();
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
  if(open)$('close').before($('language'),$('full'));
  else $('dock').append($('language'),$('full'));
  $('dock').hidden=open;
  layersBox.style.removeProperty('top');
  layersBox.style.removeProperty('left');
  if(game)render();
}
let restorePanel=true;
function fullLabel(){
  const active=!!document.fullscreenElement;
  const label=active?tr('退出全屏','Exit fullscreen'):tr('全屏','Fullscreen');
  $('full').querySelector('span').textContent=label;
  $('full').title=label+' (F)';
  $('full').setAttribute('aria-label',label);
  $('full').setAttribute('aria-pressed',String(active));
}
function fullscreenChanged(){
  fullLabel();
  panel(document.fullscreenElement?false:restorePanel);
}
async function fullscreen(){
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else{
      restorePanel=!$('panel').hidden;
      await document.documentElement.requestFullscreen();
    }
  }catch{
    notice(()=>tr('浏览器未允许全屏，可使用 F11 并收起面板','Fullscreen unavailable. Press F11 and collapse the panel.'));
    setTimeout(()=>notice(''),3500);
  }
}
$('full').onclick=fullscreen;
document.addEventListener('fullscreenchange',fullscreenChanged);
mobile.addEventListener('change',()=>{if(!document.fullscreenElement)panel(!mobile.matches)});
let noticeText,updateText;
function notice(message){
  noticeText=message;
  $('error').hidden=!message;$('error').textContent=message?message():'';
}
async function importFile(file){
  if(pileViewer.open)pileViewer.close();
  pause(); const job=++loading;
  notice(()=>tr('正在校验录像…','Verifying replay…'));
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
      $('jump').add(new Option(turnLabel(turn,player),i));
    });
    document.body.classList.add('loaded');
    panel(!mobile.matches && !document.fullscreenElement);
    notice('');
  }catch(e){
    if(job===loading)notice(()=>tr('导入失败 · ','Import failed · ')+(e.describe?.()??tr('录像文件无效，请重新下载','Invalid replay. Download the file again.')));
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
$('hide').onchange=()=>render();
$('flip').onclick=()=>{camera=3-camera;render()};
$('jump').onchange=e=>goTurn(+e.target.value);
$('before').onclick=()=>goTurn(game.frames[pos].t-1);
$('after').onclick=()=>goTurn(game.frames[pos].t+1);
window.onresize=()=>{if(game)render()};
document.onkeydown=e=>{
  if(pileViewer.open || e.target===$('language'))return;
  if(e.code==='KeyF' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat){
    e.preventDefault();fullscreen();return;
  }
  if(!game||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.target.matches('select') && e.code!=='Space')return;
  if(e.target.matches('.chainLink') && e.code==='Space')return;
  if(e.code==='Space'){
    e.preventDefault();
    if(!e.repeat){
      if($('single').checked){pause();advance()}else toggle();
    }
  }else if(['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();seek(pos+(e.key==='ArrowRight'?1:-1));
  }
};
function showPreview(e){
  const img=e.target.closest('.card')?.querySelector(':scope > img:not(.symbol)'),preview=$('preview');
  preview.hidden=!img;
  if(img){
    preview.classList.toggle('square',img.naturalWidth===img.naturalHeight);
    preview.src=img.src;preview.style.left=e.clientX>innerWidth/2?'4vw':'auto';
    preview.style.right=e.clientX>innerWidth/2?'auto':'4vw';
  }
}
document.onmouseover=e=>{
  if(pileViewer.open && matchMedia('(pointer:coarse)').matches)return;
  showPreview(e);
};
$('pileCards').onclick=e=>showPreview(e);
$('preview').onclick=()=>$('preview').hidden=true;
$('pileCards').onscroll=()=>$('preview').hidden=true;
document.onmouseout=e=>{if(!e.relatedTarget)$('preview').hidden=true};
function updateStatus(message){
  updateText=message;
  $('status').textContent=message();
}
function showProgress(s){
  $('update').disabled=s.running;
  if(s.error)updateStatus(()=>tr('无法更新，请检查网络和 Python requests 依赖后重试','Update failed. Check your connection and the Python requests package.'));
  else if(s.total){
    updateStatus(()=>(s.running?tr('检查中 ','Checking '):tr('已检查 ','Checked '))+s.done+' / '+s.total+
      tr(' · 更新 '+s.new+' 张',' · '+s.new+' updated')+(s.failed?tr(' · 失败 '+s.failed+' 张，请重试',' · '+s.failed+' failed. Try again.') : ''));
    if(!s.running && s.new && !revision){revision=Date.now();if(game)render()}
  }else if(s.running)updateStatus(()=>tr('正在获取英文卡图清单…','Fetching the English card list…'));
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
    updateStatus(()=>tr('卡图服务未连接，请重新打开 Talishar Replay.cmd','Card service offline. Reopen Talishar Replay.cmd.'));
    $('update').disabled=false;
  }finally{
    syncing=false;clearTimeout(poll.id);poll.id=setTimeout(poll,delay);
  }
}
$('update').onclick=()=>{
  if(local){revision=0;poll(true)}
  else updateStatus(()=>tr('请双击同目录的 Talishar Replay.cmd，在打开的页面中点击更新卡图。','Open Talishar Replay.cmd in this folder, then click Update cards on the new page.'));
};
setLanguage(savedLanguage());
if(local)poll();
panel(!mobile.matches);
