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
     hp.length!==2 || hp.some(v=>!/^[-]?\d+$/.test(v))) throw Error('快照数据不完整');
  return {lines, hp, turn:+lines[41], player:+lines[54], phase:lines[42].split(' ')[0],
          links:resolvedLinks(lines),layers:parseLayers(lines[52]),chain:parts(lines[44],12),stats:lines[45].split(' ')};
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
  // Talishar tracks the equipment half separately, with the same printed card.
  if(id==='teklovossen_the_mechropotentb')id='teklovossen_the_mechropotent';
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
  const key=JSON.stringify([loading,revision,faces]);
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
  $('pileTotal').textContent=faces.length+' 张';
  const cards=$('pileCards');
  cards.replaceChildren();
  for(let i=faces.length-1;i>=0;i--){
    const {id,down}=faces[i];
    const el=card(id,down && id?'暗置':'');
    if(!id)el.append(node('span','','暗置'));
    cards.append(el);
  }
  if(!faces.length)cards.append(node('p','','这里还没有牌'));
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
function subcardCount(item){
  return item[10].split(',').filter(id=>id && id!=='-').length;
}
function side(state,p,lower){
  const z=zones(state,p), prefix=lower?'pOne':'pTwo';
  const hidden=!lower && $('hide').checked;
  renderHand($(lower?'bottom':'top'),z[1],hidden);
  const eq=z[3].filter(a=>a[0]!=='NONE00');
  const teklo=eq.some(a=>a[15]==='Hero' && tekloHeroes.has(a[0]));
  const slots={Head:'头',Chest:'胸',Arms:'臂',Legs:'腿',Hero:'英雄',LWep:'武器',RWep:'副手'};
  const grid={Arms:'Hands',LWep:'WeaponLZone',RWep:'WeaponRZone'};
  for(const [slot,title] of Object.entries(slots)){
    const item=eq.find(a=>a[15]===slot || (slot==='RWep'&&a[15]==='Off-Hand'));
    const el=group(prefix+(grid[slot]||slot),title);
    if(item){
      const equipment=card(item[0],+item[4]?item[4]:'');
      if(slot==='Hero' && (z[13].length || soulHeroes.has(item[0]))){
        // Mechropotent also records Soul under the hero. Its printed counter stays
        // at the transformation total even as cards leave, so never use item[2].
        const count=z[13].length || (item[0]==='teklovossen_the_mechropotent'?subcardCount(item):0);
        const badge=node('b','badge soulCount',String(count));
        badge.setAttribute('aria-label','Soul · '+count+' 张');
        equipment.title=badge.getAttribute('aria-label');
        equipment.append(badge);
      }
      if(teklo && ['Head','Chest','Arms','Legs'].includes(slot)){
        // CharacterPieces[10] lists cards underneath, including duplicate names.
        const count=1+subcardCount(item);
        const badge=node('b','badge equipmentCount',String(count));
        badge.setAttribute('aria-label','装备共 '+count+' 张，含当前装备');
        equipment.append(badge);
      }
      // CharacterPieces[6] remains set after defending until the equipment leaves the chain.
      if(item[6]==='1'){
        const mark=symbol('onChain','仍在战斗链上');
        mark.classList.add('onChain');
        equipment.append(mark);
        equipment.title='仍在战斗链上';
      }
      el.append(equipment);
    }
  }
  const info=group(prefix+'Count','','info');
  const resources=node('span','resources');
  resources.append(symbol('resource','资源'),z.energy);
  info.append('手牌 '+z[1].length,resources);
  const arsenal=group(prefix+'Arsenal','备牌区','stack');
  arsenal.title='Arsenal · 备牌区';
  for(const a of z[5]) arsenal.append(card(hidden && a[1]==='DOWN'?null:a[0]));
  for(const [i,key,title] of [[8,'Graveyard','墓地'],[9,'Pitch','Pitch'],[10,'Banish','放逐'],[2,'Deck','牌库']]){
    const list=z[i];
    if(i===8 || i===10){
      const el=group(prefix+key,title,'inspectPile','button');
      const faces=list.map(([name,mod])=>{
        const down=i===10 && faceDownMods.has(mod.split('-')[0]);
        return {id:down && hidden?null:name,down};
      });
      const label=game.names[p]+' · '+title;
      el.title='查看 '+label+'（'+list.length+' 张）';
      el.setAttribute('aria-label',el.title);
      el.setAttribute('aria-haspopup','dialog');
      el.onclick=()=>openPile(label,faces);
      if(faces.length)el.append(card(faces.at(-1).id),node('b','pile',faces.length));
      continue;
    }
    const el=group(prefix+key,title);
    const faceDown=i===2 || (i===9 && hidden && state.phase==='PDECK');
    if(list.length) el.append(card(faceDown?null:list.at(-1)[0]),node('b','pile',list.length));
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
function showLink(body,link){
  const attack=node('div','chainSide attackSide'),defense=node('div','chainSide defenseSide');
  const totals=node('div','attDefRow');
  for(const [icon,label,value,cls] of [['attack','攻击',link.power,'attDiv'],['defense','防御',link.block,'defDiv']]){
    const stat=node('div',cls);
    stat.append(symbol(icon,label),String(value));
    totals.append(stat);
  }
  const attacker=link.cards[0][1];
  for(const [i,[id,owner]] of link.cards.entries()){
    const side=owner===attacker?attack:defense;
    const el=card(id,'P'+owner);
    const value=link.values?.[i];
    el.title=[game.names[owner],id.replaceAll('_',' '),value==null?'':(side===attack?'攻击 ':'防御 ')+value].filter(Boolean).join(' · ');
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
function renderCombat(chain,s){
  if(!s.links.length&&!s.chain.length)return;
  const links=s.links.slice();
  if(s.chain.length)links.push({cards:s.chain,power:s.stats[22],block:s.stats[23],active:true});
  const bar=node('div','chainBar'),rail=node('div','chainRail'),status=node('span','chainStatus');
  const body=node('div','chainBody');
  rail.setAttribute('aria-label','战斗链');
  rail.setAttribute('role','group');
  rail.addEventListener('wheel',event=>{
    if(!event.deltaY||event.ctrlKey||rail.scrollWidth<=rail.clientWidth)return;
    event.preventDefault();
    rail.scrollLeft+=event.deltaY;
  },{passive:false});
  bar.append(node('span','chainLabel','战斗链'),rail,status);
  chain.append(bar,body);
  let selected=links.length-1,shown=-1;
  function display(index){
    if(index===shown)return;
    shown=index;
    const link=links[index];
    status.textContent=link.active?'当前':link.hit==null?'已结算':link.hit?'命中 · '+link.damage+' 伤害':'未命中';
    status.classList.toggle('hit',!!link.hit);
    for(const [i,button] of Array.from(rail.children).entries()){
      button.classList.toggle('shown',i===index);
      button.setAttribute('aria-pressed',String(i===selected));
    }
    showLink(body,link);
  }
  for(const [i,link] of links.entries()){
    const button=node('button','chainLink',String(i+1));
    const label=link.active?'当前':link.hit==null?'已结算':link.hit?'命中':'未命中';
    if(!link.active&&link.hit!=null)button.append(symbol(link.hit?'hit':'defense',label));
    if(link.draconic)button.append(symbol('draconic','龙族'));
    button.setAttribute('aria-label','第 '+(i+1)+' 链节 · '+label+' · 攻击 '+link.power+' · 防御 '+link.block);
    button.onpointerenter=e=>{if(e.pointerType==='mouse')display(i)};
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
  rail.scrollLeft=rail.scrollWidth;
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
  const label=order.length>1?'数字为本步放回顺序':order.length?'金框为本步放回的牌':'共 '+cards.length+' 张';
  header.append(node('strong','',game.names[player]+' 将 Pitch 牌放回牌库底'),node('span','',label));
  for(const [id,uid] of cards){
    const n=order.indexOf(uid)+1;
    const el=card(hidden?null:id,n && order.length>1?String(n):'');
    if(n)el.classList.add('returning');
    row.append(el);
  }
  box.append(header,row);
  $('board').append(box);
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
  const phase={M:'主阶段',A:'攻击反应',B:'防御',D:'防御反应',INSTANT:'瞬间',OVER:'结束',P:'支付',ARS:'备牌',PDECK:'放回牌底'}[s.phase]||'选择';
  const turn=node('div','turnPhase');
  turn.append(node('strong','','T'+s.turn),node('span','',phase));
  const ap=node('small','actionPointCounter'+(s.player!==camera?' actionPointRed':''),s.lines[43]+' AP');
  ap.title='行动点';
  turn.append(ap);
  vitals.append(life(3-camera),turn,life(camera));
  $('board').append(vitals);
  const chain=group('combatChain','','combat');
  renderLayers(s.layers);
  renderCombat(chain,s);
  if(s.phase==='PDECK')renderPitchReturn(s,game.frames[pos+1]);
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
  if(pileViewer.open)pileViewer.close();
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
  if(pileViewer.open)return;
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
