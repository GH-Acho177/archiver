'use strict';
const $ = id => document.getElementById(id);
let posts = [], position = 0, mediaIndex = 0, offset = 0, total = 0, filter = 'all', account = null, day = '', seed = '', generation = 0, busy = false;
let month = new Date(); month.setDate(1);
let accountData = [], noticeTimer, refreshTimer;
function notice(message) { $('notice').textContent = message; $('notice').hidden = false; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('notice').hidden = true, 6000); }
function stopVideo() { $('media').querySelectorAll('video').forEach(video => video.pause()); }
function unpair() { stopVideo(); $('player').hidden = true; $('app').hidden = true; $('pairing').hidden = false; }
async function api(url, body) {
  const response = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (response.status === 401) unpair();
  if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(typeof error.detail === 'string' ? error.detail : `Request failed (${response.status})`); }
  return response.json();
}
function dateKey(date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
function reset() { clearTimeout(refreshTimer); generation++; posts=[];offset=0;total=0;busy=false;seed=String(Date.now())+Math.random();$('grid').replaceChildren();$('empty').hidden=true; }
async function load() {
  if (busy) return;
  const current = generation; busy=true; $('more').disabled=true;
  try {
    const query=new URLSearchParams({filter,seed,offset:String(offset),limit:'12',day,platform:account?.platform||'all',account_id:account?.account_id||''});
    const result=await api('/api/feed?'+query);
    if(current!==generation)return;
    total=result.total;offset=result.next_offset??offset+result.items.length;
    result.items.forEach(post=>{const index=posts.length;posts.push(post);const button=document.createElement('button');
      const image=post.media.find(item=>item.kind==='image');
      if(image){const cover=document.createElement('img');cover.className='cover';cover.src='/api/media/'+encodeURIComponent(image.token);cover.loading='lazy';cover.alt='';button.append(cover);}
      else {const cover=document.createElement('div');cover.className='video-cover';cover.textContent='▶';button.append(cover);}
      const caption=document.createElement('span');caption.className='caption';const title=document.createElement('strong');title.textContent=post.title;const meta=document.createElement('small');meta.textContent=`${post.account} · ${post.media.length} media`;caption.append(title,meta);button.append(caption);button.onclick=()=>openPost(index);$('grid').append(button);
    });
    $('empty').hidden=posts.length>0||result.refreshing;
    $('more').hidden=offset>=total&&!result.refreshing;
    if(result.refreshing)refreshTimer=setTimeout(load,1500);
  }catch(error){notice(error.message);}finally{if(current===generation){busy=false;$('more').disabled=false;}}
}
function stateButtons() {const post=posts[position];if(!post)return;$('like').setAttribute('aria-pressed',String(post.state?.reaction==='like'));$('save').setAttribute('aria-pressed',String(!!post.state?.saved));}
async function saveState(post, values) {try{const result=await api('/api/state',{key:post.key,...values});post.state=result.state;stateButtons();}catch(error){notice(error.message);}}
function renderMedia() {
  stopVideo(); const post=posts[position], item=post?.media[mediaIndex]; if(!item)return;
  const element=document.createElement(item.kind==='video'?'video':'img');element.src='/api/media/'+encodeURIComponent(item.token);element.alt=post.title;
  $('media').replaceChildren(element);$('playHint').hidden=true;
  if(item.kind==='video'){element.controls=true;element.playsInline=true;element.preload='metadata';element.play().catch(()=>{$('playHint').hidden=false;});}
  element.onerror=()=>notice('This format may not be supported by your phone, or the file is unavailable.');
  $('title').textContent=post.title;$('person').textContent=post.account;$('counter').textContent=`${mediaIndex+1} / ${post.media.length}`;
  $('prevMedia').disabled=mediaIndex===0;$('nextMedia').disabled=mediaIndex===post.media.length-1;$('prevPost').disabled=position===0;$('nextPost').disabled=position===posts.length-1&&offset>=total;stateButtons();
}
function openPost(index) {position=index;mediaIndex=0;$('player').hidden=false;renderMedia();void saveState(posts[position],{viewed:true});}
async function nextPost(delta){let next=position+delta;if(next>=posts.length&&offset<total)await load();if(next>=0&&next<posts.length)openPost(next);}
async function closePlayer(){stopVideo();if(document.fullscreenElement)await document.exitFullscreen().catch(()=>{});$('player').hidden=true;}
async function selectView(view){await closePlayer();filter=['liked','saved'].includes(view)?view:'all';account=null;day='';reset();document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===view)));
  $('calendar').hidden=view!=='daily';$('accounts').hidden=view!=='accounts';$('library').hidden=view==='accounts'||view==='daily';
  if(view==='accounts'){try{accountData=(await api('/api/accounts')).accounts;renderAccounts();}catch(error){notice(error.message);}}
  else if(view==='daily')await calendar();else{$('heading').textContent={all:'Home',liked:'Liked',saved:'Saved'}[view]||'Home';await load();}}
function renderAccounts(){const query=$('search').value.toLowerCase();$('accountList').replaceChildren();accountData.filter(item=>(item.account+' '+item.group).toLowerCase().includes(query)).forEach(item=>{const button=document.createElement('button'),image=document.createElement('img'),label=document.createElement('span');image.src='/api/avatar/'+encodeURIComponent(item.platform)+'/'+encodeURIComponent(item.account_id);image.alt='';label.textContent=`${item.account} · ${item.posts}`;button.append(image,label);button.onclick=()=>openAccount(item);$('accountList').append(button);});}
async function openAccount(item){await closePlayer();account=item;day='';filter='all';$('accounts').hidden=true;$('calendar').hidden=true;$('library').hidden=false;$('heading').textContent=item.account;reset();await load();}
async function calendar(){const selected=dateKey(month).slice(0,7);$('monthTitle').textContent=month.toLocaleDateString(undefined,{month:'long',year:'numeric'});$('days').replaceChildren();try{const data=await api('/api/calendar?month='+selected);if(dateKey(month).slice(0,7)!==selected)return;
  for(let i=0;i<7;i++){const label=document.createElement('span');label.className='weekday';label.textContent=new Date(2026,0,5+i).toLocaleDateString(undefined,{weekday:'short'});$('days').append(label);}
  for(let i=0;i<(month.getDay()+6)%7;i++)$('days').append(document.createElement('span'));
  for(let n=1;n<=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();n++){const key=selected+'-'+String(n).padStart(2,'0'),button=document.createElement('button'),badge=document.createElement('small');button.textContent=String(n);const unseen=data.days[key]?.unseen||0;badge.textContent=unseen?`${unseen} unseen`:'';button.append(badge);button.disabled=!data.days[key]?.total;button.onclick=()=>{day=key;account=null;filter='all';$('library').hidden=false;$('heading').textContent=key;reset();void load();};$('days').append(button);}
  if(data.refreshing) {clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{if(!$('calendar').hidden)void calendar();},1500);}
}catch(error){notice(error.message);}}
$('pairForm').onsubmit=async event=>{event.preventDefault();$('pairButton').disabled=true;try{await api('/api/pair',{pin:$('pin').value});$('pin').value='';$('pairing').hidden=true;$('app').hidden=false;await selectView('all');}catch(error){notice(error.message);}finally{$('pairButton').disabled=false;}};
$('logout').onclick=async()=>{try{await api('/api/logout',{});unpair();}catch(error){notice(error.message);}};
document.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>selectView(button.dataset.view));
$('search').oninput=renderAccounts;$('more').onclick=load;$('refresh').onclick=()=>{reset();void load();};
$('prevMonth').onclick=()=>{month.setMonth(month.getMonth()-1);void calendar();};$('nextMonth').onclick=()=>{month.setMonth(month.getMonth()+1);void calendar();};
$('back').onclick=closePlayer;$('prevPost').onclick=()=>nextPost(-1);$('nextPost').onclick=()=>nextPost(1);
$('prevMedia').onclick=()=>{if(mediaIndex>0){mediaIndex--;renderMedia();}};$('nextMedia').onclick=()=>{if(mediaIndex<posts[position].media.length-1){mediaIndex++;renderMedia();}};
$('person').onclick=()=>openAccount(posts[position]);$('like').onclick=()=>{const post=posts[position];void saveState(post,{reaction:post.state?.reaction==='like'?null:'like'});};$('save').onclick=()=>{const post=posts[position];void saveState(post,{saved:!post.state?.saved});};
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if($('player').requestFullscreen)await $('player').requestFullscreen();else if($('media').querySelector('video')?.webkitEnterFullscreen)$('media').querySelector('video').webkitEnterFullscreen();else notice('Use your browser’s fullscreen or Add to Home Screen option.');}catch{notice('Fullscreen is unavailable in this browser.');}};
let touchStart;
$('media').addEventListener('touchstart',event=>{const touch=event.changedTouches[0];touchStart={x:touch.clientX,y:touch.clientY};},{passive:true});
$('media').addEventListener('touchend',event=>{if(!touchStart)return;const touch=event.changedTouches[0],dx=touch.clientX-touchStart.x,dy=touch.clientY-touchStart.y;touchStart=null;if(Math.max(Math.abs(dx),Math.abs(dy))<65)return;if(Math.abs(dy)>Math.abs(dx))void nextPost(dy<0?1:-1);else if(dx<0)$('nextMedia').click();else $('prevMedia').click();},{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVideo();});window.addEventListener('pagehide',stopVideo);
api('/api/session').then(()=>{$('pairing').hidden=true;$('app').hidden=false;return selectView('all');}).catch(()=>{});
