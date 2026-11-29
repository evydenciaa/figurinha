const $=id=>document.getElementById(id);
let originalUrl=null,extAudioUrl=null,sourceVideo=null,sourceDuration=5,isStillImage=false;
let items=[],libFilter='all',currentPreviewId=null,waState=null,waHistory=[],wavePeaks=null,segmentPlaying=false,segmentRaf=0;

const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const url=(m,n)=>'/media/'+m.id+'/'+n;
const api=async(path,options)=>{const r=await fetch(path,options);const b=await r.json();if(!r.ok)throw Error(b.error||'Falha');return b;};
const postJson=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json','X-Figurinha-Local':'1'},body:JSON.stringify(body)});
const patchJson=(path,body)=>api(path,{method:'PATCH',headers:{'Content-Type':'application/json','X-Figurinha-Local':'1'},body:JSON.stringify(body)});
const delJson=(path)=>api(path,{method:'DELETE',headers:{'X-Figurinha-Local':'1'}});

const DELIVERY_LABELS={
 'not-tested':'Envio nativo não testado',
 'pending':'Transmitido — aguardando confirmação sonora',
 'verified-android':'Som confirmado (Android)',
 'verified-ios':'Som confirmado (iOS)',
 'verified-both':'Som confirmado (Android + iOS)',
 'failed-no-sound':'Falha: sem som no receptor',
 'failed-sync':'Falha: áudio dessincronizado',
 'failed-delivery':'Falha na transmissão',
};

function stopSegmentPreview(){
 segmentPlaying=false;
 if(segmentRaf){cancelAnimationFrame(segmentRaf);segmentRaf=0;}
 if(sourceVideo)sourceVideo.pause();
 const ext=$('extAudioPreview');
 ext.pause();
 $('playSegmentBtn').textContent='▶ Tocar trecho';
 $('playhead').hidden=true;
}

function getTrim(){
 const start=Math.max(0,Number($('startNum').value)||0);
 const dur=Math.min(10,Math.max(1,Number($('durNum').value)||5));
 return {start,dur};
}

function updateTrimUI(){
 const {start,dur}=getTrim();
 const total=Math.max(sourceDuration||dur,start+dur,1);
 const maxStart=isStillImage?0:Math.max(0,Math.floor(Math.max(0,sourceDuration-1)*10)/10);
 $('trimStartRange').max=String(maxStart);
 $('trimStartRange').disabled=isStillImage||maxStart===0;
 $('startNum').disabled=isStillImage;
 $('trimStartRange').value=String(Math.min(start,maxStart));
 $('trimDurRange').value=String(dur);
 $('startVal').textContent=start.toFixed(1)+' s';
 $('durVal').textContent=dur.toFixed(1)+' s';
 $('trimSummary').textContent=`${start.toFixed(1)} s → ${(start+dur).toFixed(1)} s (${dur.toFixed(1)} s)`;

 const sel=$('trimSelection');
 const leftPct=Math.min(100,(start/total)*100);
 const widthPct=Math.max(2,Math.min(100-leftPct,(dur/total)*100));
 sel.style.left=leftPct+'%';
 sel.style.width=widthPct+'%';
}

function drawWaveform(peaks,label=''){
 const canvas=$('waveformCanvas');
 const ctx=canvas.getContext('2d');
 const w=canvas.width,h=canvas.height;
 ctx.clearRect(0,0,w,h);
 ctx.fillStyle='#0c1411';
 ctx.fillRect(0,0,w,h);
 ctx.strokeStyle='#24362d';
 ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();

 if(!peaks||!peaks.length){
  $('waveStatus').textContent=label||'Sem onda sonora disponível (modo sem som ou mídia sem faixa decodificável).';
  return;
 }
 const barW=w/peaks.length;
 ctx.fillStyle='#79e7a8';
 for(let i=0;i<peaks.length;i++){
  const amp=Math.max(2,peaks[i]*(h-12));
  ctx.fillRect(i*barW,(h-amp)/2,Math.max(1.5,barW-1),amp);
 }
 $('waveStatus').textContent=label||'Onda sonora real decodificada localmente (clique para mover o início do recorte).';
}

async function decodeWaveformFromFile(file,labelPrefix){
 if(!file){wavePeaks=null;drawWaveform(null);return;}
 $('waveStatus').textContent='Decodificando onda sonora…';
 try{
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtx){drawWaveform(null,'Web Audio indisponível neste navegador.');return;}
  const buf=await file.arrayBuffer();
  const ctx=new AudioCtx();
  try{
   const decoded=await ctx.decodeAudioData(buf.slice(0));
   const ch=decoded.getChannelData(0);
   const buckets=140;
   const step=Math.max(1,Math.floor(ch.length/buckets));
   const peaks=[];
   let peakMax=0.001;
   for(let i=0;i<buckets;i++){
    let m=0;
    const from=i*step,to=Math.min(ch.length,from+step);
    for(let j=from;j<to;j++){const v=Math.abs(ch[j]);if(v>m)m=v;}
    peaks.push(m);
    if(m>peakMax)peakMax=m;
   }
   wavePeaks=peaks.map(v=>v/peakMax);
   drawWaveform(wavePeaks,`${labelPrefix}: ${decoded.duration.toFixed(1)} s · ${decoded.sampleRate} Hz (normalizado para Opus 48 kHz mono)`);
  }finally{await ctx.close().catch(()=>{});}
 }catch{
  wavePeaks=null;
  drawWaveform(null,'Faixa de áudio será extraída pelo FFmpeg na conversão.');
 }
}

async function refreshWaveform(){
 const mode=$('mode').value;
 if(mode==='none'){wavePeaks=null;drawWaveform(null,'Modo sem som selecionado.');return;}
 if(mode==='external'){
  const af=$('audio').files[0];
  if(!af){wavePeaks=null;drawWaveform(null,'Selecione um arquivo de áudio externo para ver a onda sonora.');return;}
  await decodeWaveformFromFile(af,'Áudio externo');
 }else{
  const vf=$('visual').files[0];
  if(!vf||vf.type.startsWith('image/')){wavePeaks=null;drawWaveform(null,'Mídia visual sem áudio nativo — selecione áudio externo ou modo sem som.');return;}
  await decodeWaveformFromFile(vf,'Áudio original');
 }
}

function updateStageFit(fit){
 $('fitInput').value=fit;
 for(const b of document.querySelectorAll('[data-fit]'))b.classList.toggle('active',b.dataset.fit===fit);
 const media=$('stageMedia').firstElementChild;
 if(media)media.style.objectFit=fit;
}

function updateCaptionPreview(){
 const txt=$('captionText').value.trim();
 const pos=$('captionPos').value;
 const style=$('captionStyle').value;
 $('captionOpts').hidden=!txt;
 const node=$('stageCaption');
 node.hidden=!txt;
 node.textContent=txt;
 node.className=`stage-caption pos-${pos} style-${style}`;
}

async function renderOverlayPngBlob(){
 const txt=$('captionText').value.trim();
 if(!txt)return null;
 const pos=$('captionPos').value;
 const style=$('captionStyle').value;
 const canvas=document.createElement('canvas');
 canvas.width=512;canvas.height=512;
 const ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,512,512);
 ctx.textAlign='center';
 ctx.textBaseline='middle';
 const fontSize=txt.length>28?36:txt.length>18?44:52;
 ctx.font=`900 ${fontSize}px system-ui, "Segoe UI", sans-serif`;

 // Word wrap cleanly within 456px.
 const words=txt.split(/\s+/);
 const lines=[];
 let current='';
 for(const w of words){
  const test=current?current+' '+w:w;
  if(ctx.measureText(test).width>456&&current){lines.push(current);current=w;}
  else current=test;
 }
 if(current)lines.push(current);
 const lineH=Math.round(fontSize*1.2);
 const blockH=lines.length*lineH;
 let startY=pos==='top'?52+lineH/2:pos==='center'?256-blockH/2+lineH/2:468-blockH+lineH/2;

 if(style==='badge'){
  const maxW=Math.min(480,Math.max(...lines.map(l=>ctx.measureText(l).width))+44);
  const bx=(512-maxW)/2,by=startY-lineH/2-10,bh=blockH+20;
  ctx.fillStyle='rgba(10, 18, 15, 0.82)';
  ctx.beginPath();ctx.roundRect(bx,by,maxW,bh,14);ctx.fill();
  ctx.fillStyle='#ffffff';
  lines.forEach((l,i)=>ctx.fillText(l,256,startY+i*lineH));
 }else{
  ctx.lineJoin='round';
  ctx.lineWidth=10;
  ctx.strokeStyle='#0a0f0d';
  ctx.fillStyle=style==='yellow'?'#ffe359':'#ffffff';
  lines.forEach((l,i)=>{
   const y=startY+i*lineH;
   ctx.strokeText(l,256,y);
   ctx.fillText(l,256,y);
  });
 }
 return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Falha ao gerar camada de texto.')),'image/png'));
}

function loadSourceMedia(){
 stopSegmentPreview();
 if(originalUrl)URL.revokeObjectURL(originalUrl);
 const f=$('visual').files[0];
 $('stageWrap').hidden=!f;
 $('stageMedia').replaceChildren();
 sourceVideo=null;
 if(!f)return;
 originalUrl=URL.createObjectURL(f);
 $('sourceMeta').textContent=`${f.name} · ${Math.round(f.size/1024)} KiB`;
 isStillImage=f.type.startsWith('image/')&&f.type!=='image/gif';

 if(f.type.startsWith('image/')){
  const img=el('img');img.src=originalUrl;img.alt='Prévia original';img.style.objectFit=$('fitInput').value;
  $('stageMedia').append(img);
  sourceDuration=10;
  $('startNum').value='0';
  $('durNum').value='5';
  if(isStillImage&&$('mode').value==='original'){$('mode').value='external';$('mode').onchange();}
  updateTrimUI();
  refreshWaveform();
 }else{
  const v=el('video');v.src=originalUrl;v.preload='metadata';v.playsInline=true;v.style.objectFit=$('fitInput').value;
  sourceVideo=v;
  $('stageMedia').append(v);
  v.onloadedmetadata=()=>{
   sourceDuration=Number.isFinite(v.duration)&&v.duration>0?v.duration:5;
   $('startNum').value='0';
   $('durNum').value=String(Math.max(1,Math.min(10,Math.floor(sourceDuration*10)/10)));
   updateTrimUI();
  };
  v.onended=stopSegmentPreview;
  updateTrimUI();
  refreshWaveform();
 }
}

$('playSegmentBtn').onclick=()=>{
 if(segmentPlaying){stopSegmentPreview();return;}
 const {start,dur}=getTrim();
 const end=start+dur;
 const mode=$('mode').value;
 const vol=Math.min(1,Math.max(0,(Number($('volumeRange').value)||100)/100));
 segmentPlaying=true;
 $('playSegmentBtn').textContent='■ Parar trecho';
 $('playhead').hidden=false;

 const ext=$('extAudioPreview');
 const useExt=mode==='external'&&extAudioUrl;
 if(sourceVideo){
  sourceVideo.muted=mode!=='original';
  sourceVideo.volume=vol;
  sourceVideo.currentTime=start;
  sourceVideo.play().catch(()=>{});
 }
 if(useExt){
  ext.volume=vol;
  ext.currentTime=0;
  ext.play().catch(()=>{});
 }
 const t0=performance.now();
 const total=Math.max(sourceDuration||dur,end,1);
 const tick=()=>{
  if(!segmentPlaying)return;
  const elapsed=(performance.now()-t0)/1000;
  const current=sourceVideo?sourceVideo.currentTime:(start+elapsed);
  $('playhead').style.left=Math.min(100,(current/total)*100)+'%';
  if(elapsed>=dur||current>=end){stopSegmentPreview();return;}
  segmentRaf=requestAnimationFrame(tick);
 };
 segmentRaf=requestAnimationFrame(tick);
};

$('waveWrap').addEventListener('click',e=>{
 if(isStillImage)return;
 const rect=$('waveWrap').getBoundingClientRect();
 const ratio=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
 const maxStart=Math.max(0,(sourceDuration||5)-1);
 const next=Math.round(Math.min(maxStart,ratio*(sourceDuration||5))*10)/10;
 $('startNum').value=String(next);
 updateTrimUI();
 if(sourceVideo)sourceVideo.currentTime=next;
});

$('trimStartRange').addEventListener('input',e=>{
 $('startNum').value=e.target.value;
 updateTrimUI();
 if(sourceVideo)sourceVideo.currentTime=Number(e.target.value)||0;
});
$('startNum').addEventListener('input',()=>{updateTrimUI();if(sourceVideo)sourceVideo.currentTime=Number($('startNum').value)||0;});
$('trimDurRange').addEventListener('input',e=>{$('durNum').value=e.target.value;updateTrimUI();});
$('durNum').addEventListener('input',updateTrimUI);

$('volumeRange').addEventListener('input',e=>{
 const v=Number(e.target.value);
 $('volumeVal').textContent=v+'%';
 const clamped=Math.min(1,v/100);
 if(sourceVideo)sourceVideo.volume=clamped;
 $('extAudioPreview').volume=clamped;
});

for(const btn of document.querySelectorAll('[data-fit]'))btn.onclick=()=>updateStageFit(btn.dataset.fit);
for(const id of ['captionText','captionPos','captionStyle'])$(id).addEventListener('input',updateCaptionPreview);

$('visual').addEventListener('change',loadSourceMedia);
$('audio').addEventListener('change',()=>{
 if(extAudioUrl)URL.revokeObjectURL(extAudioUrl);
 const f=$('audio').files[0];
 extAudioUrl=f?URL.createObjectURL(f):null;
 $('extAudioPreview').src=extAudioUrl||'';
 refreshWaveform();
});

for(const event of ['dragover','dragenter'])$('drop').addEventListener(event,e=>{e.preventDefault();$('drop').classList.add('drag');});
$('drop').addEventListener('dragleave',()=>$('drop').classList.remove('drag'));
$('drop').addEventListener('drop',e=>{
 e.preventDefault();$('drop').classList.remove('drag');
 if(e.dataTransfer.files.length){const dt=new DataTransfer();dt.items.add(e.dataTransfer.files[0]);$('visual').files=dt.files;loadSourceMedia();}
});

function upload(visual,audio,overlay,settings){
 if(!visual?.size||visual.size>16*1024*1024||audio&&(!audio.size||audio.size>16*1024*1024))throw Error('Arquivo vazio ou maior que 16 MiB.');
 const meta=new TextEncoder().encode(JSON.stringify({visualBytes:visual.size,audioBytes:audio?.size||0,overlayBytes:overlay?.size||0,settings}));
 if(meta.length>16384)throw Error('Metadados excedem limite.');
 const prefix=new Uint8Array(4);new DataView(prefix.buffer).setUint32(0,meta.length);
 return new Blob([prefix,meta,visual,...(audio?[audio]:[]),...(overlay?[overlay]:[])],{type:'application/octet-stream'});
}

function links(m,includeTech=false){
 const d=el('div');d.className='links';
 const list=[['sticker.webp','Baixar WebP'],...(m.hasAudio?[['sound.ogg','Baixar Áudio']]:[]),['preview.mp4','Baixar MP4']];
 if(includeTech)list.push(['manifest.json','Dados JSON']);
 for(const [n,t] of list){
  const a=el('a',t);a.href=url(m,n);a.download=n;d.append(a);
 }
 return d;
}

function show(m){
 currentPreviewId=m.id;
 const visual=el('img');visual.src=url(m,'sticker.webp');visual.alt='Figurinha WebP final';visual.className='alpha-preview bg-checker';

 const bgBar=el('div');bgBar.className='seg-toggle preview-bg-bar';bgBar.setAttribute('role','group');bgBar.setAttribute('aria-label','Fundo da prévia transparente');
 for(const [cls,label] of [['bg-checker','Quadriculado'],['bg-wa-light','WhatsApp Claro'],['bg-wa-dark','WhatsApp Escuro']]){
  const btn=el('button',label);btn.type='button';btn.className='seg-btn'+(cls==='bg-checker'?' active':'');
  btn.onclick=()=>{
   visual.className='alpha-preview '+cls;
   for(const b of bgBar.querySelectorAll('button'))b.classList.toggle('active',b===btn);
  };
  bgBar.append(btn);
 }

 const syncWrap=el('div');syncWrap.className='sync-audio-wrap';
 if(m.hasAudio){
  const audio=el('audio');audio.src=url(m,'sound.ogg');audio.controls=true;audio.preload='metadata';
  const playSync=el('button','▶ Tocar figurinha transparente com som');playSync.type='button';playSync.className='btn-secondary';
  playSync.onclick=()=>{
   visual.src=url(m,'sticker.webp')+'?sync='+Date.now();
   audio.currentTime=0;
   audio.play().catch(()=>{});
  };
  syncWrap.append(playSync,audio);
 }

 const actual=el('p',m.hasAlpha
  ?`WebP transparente final (${m.animationFrames||'?'} quadros · ${((m.animationDurationMs||m.duration*1000)/1000).toFixed(2)} s)`+(m.autoCrop?' · enquadramento otimizado':'')
  :'WebP final · sem canal alfa sinalizado.');
 actual.className='note';
 const info=el('p',`${m.name} · ${Math.round(m.webpBytes/1000)} KB · ${m.duration.toFixed(1)} s`+(m.hasAudio?` · áudio ${Math.round(m.audioBytes/1000)} KB`:' · sem som'));

 const actions=el('div');actions.className='preview-actions';
 if(m.hasAudio){
  const waBtn=el('button','Enviar no WhatsApp');waBtn.type='button';waBtn.onclick=()=>selectForWhatsApp(m.id);
  actions.append(waBtn);
 }

 const mp4Details=el('details');mp4Details.className='advanced compact-adv';
 mp4Details.append(el('summary','Prévia MP4 de conferência (sem transparência)'));
 const mp4Body=el('div');mp4Body.className='advanced-body';
 const video=el('video');video.src=url(m,'preview.mp4');video.controls=true;video.playsInline=true;video.preload='metadata';
 mp4Body.append(video);
 mp4Details.append(mp4Body);

 const tech=el('details');tech.className='advanced compact-adv';
 tech.append(el('summary','Detalhes técnicos'));
 const techBody=el('div');techBody.className='advanced-body';
 techBody.append(
  el('p',`Compressão: ${m.compression?.fps??'?'} fps · qualidade ${m.compression?.quality??'?'} · ${m.compression?.workSize??512} px · ${m.compression?.attempts??1} tentativa(s)`+(m.timings?` · ${(m.timings.totalMs/1000).toFixed(2)} s`:'')+(m.autoCrop?` · crop ${m.autoCrop.w}×${m.autoCrop.h}`:'')),
  links(m,true),
 );
 tech.append(techBody);
 $('preview').replaceChildren(bgBar,visual,actual,syncWrap,info,actions,links(m,false),mp4Details,tech);
}

function selectForWhatsApp(id){
 $('waProject').value=id;
 updateWaControls();
 $('whatsappSection').scrollIntoView({behavior:'smooth',block:'start'});
}

function syncWaProjectSelect(){
 const sel=$('waProject'),prev=sel.value;
 const soundItems=items.filter(m=>m.hasAudio);
 sel.replaceChildren(el('option','Selecione uma figurinha com áudio…'));
 sel.firstChild.value='';
 for(const m of soundItems){
  const opt=el('option',`${m.name} (${m.duration.toFixed(1)}s · ${Math.round(m.webpBytes/1000)} KB WebP + ${Math.round(m.audioBytes/1000)} KB Opus)`);
  opt.value=m.id;
  sel.append(opt);
 }
 if(prev&&soundItems.some(m=>m.id===prev))sel.value=prev;
 else if(!prev&&soundItems.length)sel.value=soundItems[0].id;
 updateWaControls();
}

async function refresh(){items=await api('/api/library');render();syncWaProjectSelect();}

function render(){
 const q=$('search').value.trim().toLocaleLowerCase('pt-BR');
 const data=items.filter(m=>{
  if(!m.name.toLocaleLowerCase('pt-BR').includes(q))return false;
  if(libFilter==='favorites'&&!m.favorite)return false;
  if(libFilter==='sound'&&!m.hasAudio)return false;
  return true;
 });
 $('library').replaceChildren();
 if(!data.length){$('library').append(el('p','Nenhuma figurinha encontrada neste filtro.'));return;}
 for(const m of data){
  const card=el('article');card.className='item';
  const topBar=el('div');topBar.className='item-top';
  const favBtn=el('button',m.favorite?'★':'☆');favBtn.type='button';favBtn.className='icon-btn'+(m.favorite?' fav-on':'');
  favBtn.title=m.favorite?'Remover dos favoritos':'Favoritar figurinha';
  favBtn.setAttribute('aria-label',favBtn.title);
  favBtn.onclick=async()=>{
   favBtn.disabled=true;
   try{
    const updated=await patchJson('/api/projects/'+m.id,{favorite:!m.favorite});
    items=items.map(x=>x.id===m.id?updated:x);
    render();
   }catch(err){$('status').textContent=err.message;}
   finally{favBtn.disabled=false;}
  };
  const badge=el('span',m.hasAudio?'🔊 Som':'Mudo');badge.className='mini-tag';
  topBar.append(badge,favBtn);

  const img=el('img');img.src=url(m,'sticker.webp');img.alt=m.name;img.loading='lazy';
  const title=el('h3',m.name);
  const meta=el('p',`${m.duration.toFixed(1)} s · ${Math.round(m.webpBytes/1000)} KB`+(m.hasAudio?` · Opus ${Math.round(m.audioBytes/1000)} KB`:''));

  const editBox=el('div');editBox.className='inline-edit';editBox.hidden=true;
  const nameIn=el('input');nameIn.type='text';nameIn.maxLength=80;nameIn.value=m.name;
  const saveName=el('button','Salvar');saveName.type='button';saveName.className='btn-compact';
  const cancelName=el('button','Cancelar');cancelName.type='button';cancelName.className='btn-ghost btn-compact';
  saveName.onclick=async()=>{
   saveName.disabled=true;
   try{
    const updated=await patchJson('/api/projects/'+m.id,{name:nameIn.value});
    items=items.map(x=>x.id===m.id?updated:x);
    if(currentPreviewId===m.id)show(updated);
    render();syncWaProjectSelect();
   }catch(err){$('status').textContent=err.message;}
   finally{saveName.disabled=false;}
  };
  cancelName.onclick=()=>{editBox.hidden=true;};
  editBox.append(nameIn,saveName,cancelName);

  const delConfirm=el('div');delConfirm.className='inline-del';delConfirm.hidden=true;
  const delYes=el('button','Confirmar exclusão');delYes.type='button';delYes.className='btn-danger btn-compact';
  const delNo=el('button','Cancelar');delNo.type='button';delNo.className='btn-ghost btn-compact';
  delYes.onclick=async()=>{
   delYes.disabled=true;
   try{
    await delJson('/api/projects/'+m.id);
    items=items.filter(x=>x.id!==m.id);
    if(currentPreviewId===m.id){currentPreviewId=null;$('preview').replaceChildren(el('p','Sua figurinha convertida aparecerá aqui para revisão com áudio.'));}
    render();syncWaProjectSelect();
   }catch(err){$('status').textContent=err.message;}
  };
  delNo.onclick=()=>{delConfirm.hidden=true;};
  delConfirm.append(delYes,delNo);

  const btns=el('div');btns.className='item-actions';
  const openBtn=el('button','Abrir prévia');openBtn.type='button';openBtn.onclick=()=>show(m);
  btns.append(openBtn);
  if(m.hasAudio){
   const waBtn=el('button','Enviar no WhatsApp');waBtn.type='button';waBtn.className='btn-secondary';
   waBtn.onclick=()=>selectForWhatsApp(m.id);
   btns.append(waBtn);
  }
  const manage=el('div');manage.className='item-manage';
  const renBtn=el('button','Renomear');renBtn.type='button';renBtn.className='btn-ghost btn-compact';
  renBtn.onclick=()=>{editBox.hidden=!editBox.hidden;delConfirm.hidden=true;if(!editBox.hidden)nameIn.focus();};
  const delBtn=el('button','Excluir');delBtn.type='button';delBtn.className='btn-ghost btn-compact';
  delBtn.onclick=()=>{delConfirm.hidden=!delConfirm.hidden;editBox.hidden=true;};
  manage.append(renBtn,delBtn);

  card.append(topBar,img,title,meta);
  if(m.hasAudio&&m.nativeDelivery&&m.nativeDelivery!=='not-tested'){
   const st=el('p',DELIVERY_LABELS[m.nativeDelivery]||m.nativeDelivery);st.className='delivery-tag';
   card.append(st);
  }
  card.append(editBox,delConfirm,btns,manage,links(m,false));
  $('library').append(card);
 }
}

for(const b of document.querySelectorAll('#libFilterGroup [data-filter]')){
 b.onclick=()=>{
  libFilter=b.dataset.filter;
  for(const o of document.querySelectorAll('#libFilterGroup [data-filter]'))o.classList.toggle('active',o===b);
  render();
 };
}

$('search').addEventListener('input',render);
$('mode').onchange=()=>{
 const v=$('mode').value;
 $('audioLabel').hidden=v!=='external';
 $('audio').required=v==='external';
 $('volumeWrap').hidden=v==='none';
 refreshWaveform();
};

function setProgressUI(p){
 const active=p&&(p.busy||p.percent>0&&p.phase!=='idle');
 $('progressWrap').hidden=!active;
 if(active){
  $('progressBar').style.width=Math.max(4,Math.min(100,p.percent||0))+'%';
  $('progressLabel').textContent=`${p.percent||0}% · ${p.label||'Processando…'}`;
 }
}

$('form').onsubmit=async e=>{
 e.preventDefault();stopSegmentPreview();
 $('convert').disabled=true;$('status').textContent='Preparando conversão…';
 setProgressUI({busy:true,percent:5,label:'Preparando mídia e camada de texto…'});
 try{
  const settings=Object.fromEntries(new FormData(e.target));
  settings.start=$('startNum').value;
  settings.duration=$('durNum').value;
  if(settings.fitWhole==='1'){settings.start='0';settings.duration='9.9';}
  const overlayBlob=await renderOverlayPngBlob();
  const m=await api('/api/projects',{
   method:'POST',
   headers:{'Content-Type':'application/octet-stream','X-Figurinha-Local':'1'},
   body:upload($('visual').files[0],settings.audioMode==='external'?$('audio').files[0]:null,overlayBlob,settings),
  });
  show(m);
  $('status').textContent=m.hasAudio?'Figurinha sonora gerada! Pronta para prévia e envio na seção WhatsApp.':'Figurinha gerada (sem áudio).';
  items=[m,...items.filter(x=>x.id!==m.id)];
  render();syncWaProjectSelect();
 }catch(err){$('status').textContent=err.message;}
 finally{$('convert').disabled=false;setProgressUI({busy:false,phase:'idle',percent:0});}
};

const CONN_LABELS={
 unavailable:'Transporte indisponível',
 disconnected:'Desconectado',
 connecting:'Conectando…',
 qr:'Aguardando leitura do QR Code',
 connected:'Conectado (conta secundária)',
 sending:'Transmitindo figurinha…',
 error:'Erro de conexão',
};

let waProvider='evogo';
let evogoState={configured:false,baseUrl:'',tokenMasked:null,allowedHosts:[],diag:null,busy:false};

function updateWaControls(){
 $('evogoConfigCard').hidden=waProvider!=='evogo';
 $('baileysConfigCard').hidden=waProvider!=='baileys';
 for(const b of document.querySelectorAll('#waProviderGroup [data-provider]'))b.classList.toggle('active',b.dataset.provider===waProvider);

 const singleOk=$('waConfirmSingle').checked;
 const phoneDigits=$('waRecipient').value.replace(/\D/g,'');
 const phoneValid=/^[1-9]\d{9,14}$/.test(phoneDigits);
 const projectValid=Boolean($('waProject').value);
 const badge=$('waStatusBadge');
 const acc=$('waAccount');

 if(waProvider==='evogo'){
  const cfgOk=Boolean(evogoState.configured);
  const instConn=Boolean(evogoState.diag?.instanceConnected);
  badge.textContent=cfgOk?(instConn?'Evolution Go conectada':'Evolution Go configurada'):'Evolution Go não configurada';
  badge.className='badge '+(instConn?'badge-ok':cfgOk?'badge-warn':'badge-muted');
  acc.hidden=!evogoState.diag?.instanceName&&!evogoState.tokenMasked;
  acc.textContent=evogoState.diag?.instanceName
   ?`Instância: ${evogoState.diag.instanceName} (${evogoState.tokenMasked||'token oculto'})`
   :(evogoState.tokenMasked?'Token: '+evogoState.tokenMasked:'');
  $('waTransport').textContent='Motor de transporte: Evolution Go REST (POST /send/sound-sticker · multipart/form-data · sem QR quando conectada)';
  if(evogoState.baseUrl&&!$('evogoUrl').value)$('evogoUrl').value=evogoState.baseUrl;
  $('evogoSaveBtn').disabled=evogoState.busy;
  $('evogoCheckBtn').disabled=!cfgOk||evogoState.busy;
  $('waDiagnoseBtn').disabled=!cfgOk||evogoState.busy;
  $('waSendBtn').disabled=!cfgOk||evogoState.busy||!singleOk||!phoneValid||!projectValid;
  return;
 }

 const st=waState||{available:false,connection:'disconnected',busy:false};
 const conn=st.connection||'disconnected';
 badge.textContent=CONN_LABELS[conn]||conn;
 badge.className='badge '+(conn==='connected'?'badge-ok':conn==='qr'||conn==='connecting'||conn==='sending'?'badge-warn':conn==='error'||conn==='unavailable'?'badge-err':'badge-muted');

 acc.hidden=!st.accountMasked;
 if(st.accountMasked)acc.textContent='Conta: '+st.accountMasked;
 $('waTransport').textContent=st.transport?`Motor de transporte: ${st.transport}`+(st.hasSavedSession?' · Sessão local salva em data/wa-test-auth':' · Nenhuma sessão salva'):'';

 const qrBox=$('waQrBox');
 if(conn==='qr'&&st.qrDataUrl){
  qrBox.hidden=false;
  $('waQrImg').src=st.qrDataUrl;
  $('waQrTime').textContent=st.qrUpdatedAt?'QR gerado às '+new Date(st.qrUpdatedAt).toLocaleTimeString('pt-BR'):'';
 }else{
  qrBox.hidden=true;
  $('waQrImg').removeAttribute('src');
 }
 if(st.lastError)$('waConnMsg').textContent=st.lastError;
 else if(conn==='connected')$('waConnMsg').textContent='Conta secundária conectada. Selecione uma figurinha, execute o diagnóstico e confirme o envio individual.';
 else if(conn==='qr')$('waConnMsg').textContent='Aguardando leitura do QR Code na conta secundária.';
 else if(conn==='disconnected')$('waConnMsg').textContent='Desconectado. Marque a confirmação de conta secundária e clique em Conectar.';

 const secOk=$('waConfirmSecondary').checked;
 $('waConnectBtn').disabled=!st.available||st.busy||conn==='connected'||conn==='connecting'||!secOk;
 $('waDisconnectBtn').disabled=!st.available||st.busy||(conn==='disconnected'&&!st.hasSavedSession);
 $('waResetBtn').disabled=!st.available||st.busy||(conn==='disconnected'&&!st.hasSavedSession);
 $('waDiagnoseBtn').disabled=!st.available||!projectValid;
 $('waSendBtn').disabled=!st.available||st.busy||conn!=='connected'||!secOk||!singleOk||!phoneValid||!projectValid;
}

function renderWaHistory(){
 const box=$('waHistory');
 box.replaceChildren();
 if(!waHistory.length){box.append(el('p','Nenhum envio registrado ainda.'));return;}
 for(const h of waHistory){
  const row=el('article');row.className='wa-hist-item';
  const top=el('div');top.className='wa-hist-top';
  const title=el('strong',`${h.projectName} → ${h.recipientMasked}`);
  const time=el('span',h.at?new Date(h.at).toLocaleString('pt-BR'):'');time.className='note';
  top.append(title,time);

  const summary=el('p',`Transmissão: ${h.status}${h.messageIdRedacted?' (ID '+h.messageIdRedacted+')':''}`
   +(h.webpBytes?` · WebP ${Math.round(h.webpBytes/1000)} KB`:'')
   +(h.audioBytes?` · Opus ${Math.round(h.audioBytes/1000)} KB`:'')
   +(h.streamingSidecarBytes?` · sidecar ${h.streamingSidecarBytes} B`:''));
  summary.className='note';
  row.append(top,summary);
  if(h.error){const er=el('p','Detalhe: '+h.error);er.className='wa-err';row.append(er);}

  if(h.entryId){
   const controls=el('div');controls.className='wa-verify-row';
   const sel=el('select');
   for(const [val,label] of [
    ['pending','Aguardando verificação física'],
    ['verified-android','Som confirmado (Android)'],
    ['verified-ios','Som confirmado (iOS)'],
    ['verified-both','Som confirmado (Android + iOS)'],
    ['failed-no-sound','Falhou: ícone/sticker sem som'],
    ['failed-sync','Falhou: áudio dessincronizado'],
    ['failed-delivery','Falhou: não entregue'],
   ]){const o=el('option',label);o.value=val;sel.append(o);}
   sel.value=h.playbackStatus||'pending';
   const notes=el('input');notes.type='text';notes.placeholder='Observação (ex.: favoritos e encaminhamento OK)';notes.value=h.playbackNotes||'';notes.maxLength=240;
   const saveBtn=el('button','Salvar verificação');saveBtn.type='button';saveBtn.className='btn-secondary';
   const fb=el('span');fb.className='note';
   saveBtn.onclick=async()=>{
    saveBtn.disabled=true;fb.textContent='Salvando…';
    try{
     await postJson('/api/whatsapp/verify-playback',{entryId:h.entryId,playbackStatus:sel.value,notes:notes.value});
     fb.textContent='Verificação salva.';
     await Promise.all([loadWaHistory(),refresh()]);
    }catch(err){fb.textContent=err.message;}
    finally{saveBtn.disabled=false;}
   };
   controls.append(sel,notes,saveBtn);
   row.append(controls,fb);
  }
  box.append(row);
 }
}

async function loadWaHistory(){
 try{waHistory=await api('/api/whatsapp/history');renderWaHistory();}
 catch(e){$('waHistory').replaceChildren(el('p',e.message));}
}

$('waConfirmSecondary').addEventListener('change',updateWaControls);
$('waConfirmSingle').addEventListener('change',updateWaControls);
$('waRecipient').addEventListener('input',updateWaControls);
$('waProject').addEventListener('change',()=>{$('waDiagOutput').hidden=true;updateWaControls();});

$('waConnectBtn').onclick=async()=>{
 $('waConnMsg').textContent='Iniciando conexão segura para conta secundária…';
 $('waConnectBtn').disabled=true;
 try{waState=await postJson('/api/whatsapp/connect',{confirmSecondary:true,resetSession:false});updateWaControls();}
 catch(e){$('waConnMsg').textContent=e.message;updateWaControls();}
};

$('waDisconnectBtn').onclick=async()=>{
 $('waConnMsg').textContent='Desconectando…';
 try{waState=await postJson('/api/whatsapp/disconnect',{logout:false});updateWaControls();}
 catch(e){$('waConnMsg').textContent=e.message;updateWaControls();}
};

$('waResetBtn').onclick=async()=>{
 $('waConnMsg').textContent='Encerrando e limpando sessão local…';
 try{waState=await postJson('/api/whatsapp/disconnect',{logout:true});updateWaControls();}
 catch(e){$('waConnMsg').textContent=e.message;updateWaControls();}
};

for(const b of document.querySelectorAll('#waProviderGroup [data-provider]')){
 b.onclick=()=>{
  waProvider=b.dataset.provider;
  $('waDiagOutput').hidden=true;
  updateWaControls();
 };
}

$('evogoSaveBtn').onclick=async()=>{
 evogoState.busy=true;updateWaControls();
 $('evogoConnMsg').textContent='Salvando configuração protegida no backend…';
 try{
  const saved=await postJson('/api/evogo/config',{baseUrl:$('evogoUrl').value.trim(),token:$('evogoToken').value.trim()});
  $('evogoToken').value='';
  evogoState={...evogoState,...saved,busy:false};
  $('evogoConnMsg').textContent=`Configuração salva no backend (${saved.baseUrl}, token ${saved.tokenMasked}). Clique em Verificar capabilities.`;
 }catch(e){
  evogoState.busy=false;
  $('evogoConnMsg').textContent='Erro ao salvar: '+e.message;
 }finally{updateWaControls();}
};

async function runEvoGoDiagnose(showInDiagBox=true){
 const box=$('waDiagOutput');
 if(showInDiagBox){box.hidden=false;box.replaceChildren(el('p','Consultando /send/sound-sticker/capabilities na Evolution Go…'));}
 evogoState.busy=true;updateWaControls();
 try{
  const d=await postJson('/api/evogo/diagnose',{projectId:$('waProject').value||undefined});
  evogoState.diag=d;
  evogoState.busy=false;
  const lim=d.capabilities?.limits||{};
  $('evogoConnMsg').textContent=`Evolution Go ${d.capabilities?.version||''} · instância "${d.instanceName||'n/d'}" · ${d.instanceConnected?'Conectada (sem QR)':'Desconectada'}.`;
  if(showInDiagBox){
   const ul=el('ul');
   const rows=[
    [Boolean(d.capabilities?.supported),`Endpoint nativo /send/sound-sticker ativo (${d.capabilities?.version||'n/d'})`],
    [Boolean(d.instanceConnected),`Instância "${d.instanceName||'n/d'}" conectada (sem necessidade de QR Code)`],
    [lim.maxWebpBytes===500000&&lim.maxAudioBytes===256000,`Limites operacionais: WebP ${Math.round((lim.maxWebpBytes||0)/1000)} KB · Opus ${Math.round((lim.maxAudioBytes||0)/1000)} KB · HTTP ${Math.round((lim.maxHttpBodyBytes||0)/1048576)} MiB`],
   ];
   if(d.project){
    rows.push([Boolean(d.project.integrityVerified),`Biblioteca verificada (${d.project.projectName}): WebP ${Math.round(d.project.webpBytes/1000)} KB + Opus ${Math.round(d.project.audioBytes/1000)} KB sem recodificação`]);
   }
   for(const [ok,txt] of rows){const li=el('li',(ok?'✔ ':'✖ ')+txt);li.className=ok?'diag-ok':'diag-fail';ul.append(li);}
   box.replaceChildren(el('strong','Diagnóstico Evolution Go concluído (envio ainda não realizado):'),ul);
  }
 }catch(e){
  evogoState.busy=false;
  $('evogoConnMsg').textContent='Falha no diagnóstico Evolution Go: '+e.message;
  if(showInDiagBox){const p=el('p','✖ Falha: '+e.message);p.className='wa-err';box.replaceChildren(p);}
 }finally{updateWaControls();}
}

$('evogoCheckBtn').onclick=()=>runEvoGoDiagnose(true);

$('waDiagnoseBtn').onclick=async()=>{
 if(waProvider==='evogo'){await runEvoGoDiagnose(true);return;}
 const box=$('waDiagOutput');box.hidden=false;box.replaceChildren(el('p','Executando preflight e checagem de integridade…'));
 try{
  const d=await postJson('/api/whatsapp/diagnose',{projectId:$('waProject').value});
  const c=d.checks;
  const ul=el('ul');
  for(const [ok,txt] of [
   [c.webpAnimated512,'WebP animado 512 × 512 ('+Math.round(c.webpBytes/1000)+' KB / limite 500 KB)'],
   [c.webpExif0x5741,'Bloco EXIF WhatsApp 0x5741 injetado em memória'],
   [c.soundSha256Match,'EXIF sound-sha256 confere com sound.ogg'],
   [c.audioMime==='audio/ogg; codecs=opus','Áudio Opus mono 48 kHz ('+c.audioSeconds+' s · '+Math.round(c.audioBytes/1000)+' KB · '+c.audioMime+')'],
   [c.reusesOriginalBuffers&&!c.reencodesPreviewMp4,'Reutiliza sticker.webp e sound.ogg diretamente (sem recodificar preview.mp4)'],
   [c.protobufField134Supported&&c.streamingSidecarSupported,'Envelope Protobuf campo 134 + AudioMessage campo 26 + streamingSidecar habilitados'],
  ]){const li=el('li',(ok?'✔ ':'✖ ')+txt);li.className=ok?'diag-ok':'diag-fail';ul.append(li);}
  box.replaceChildren(el('strong','Preflight aprovado (envio ainda não realizado):'),ul);
 }catch(e){
  const p=el('p','✖ Falha no preflight: '+e.message);p.className='wa-err';
  box.replaceChildren(p);
 }
};

$('waSendBtn').onclick=async()=>{
 $('waSendBtn').disabled=true;
 $('waSendResult').textContent='Transmitindo figurinha sonora (envio único, sem reenvio automático)…';
 try{
  let entry;
  if(waProvider==='evogo'){
   evogoState.busy=true;updateWaControls();
   entry=await postJson('/api/evogo/send',{
    projectId:$('waProject').value,
    recipient:$('waRecipient').value.replace(/\D/g,''),
    confirmSingle:$('waConfirmSingle').checked,
   });
   evogoState.busy=false;
  }else{
   entry=await postJson('/api/whatsapp/send',{
    projectId:$('waProject').value,
    recipient:$('waRecipient').value.replace(/\D/g,''),
    confirmSecondary:$('waConfirmSecondary').checked,
    confirmSingle:$('waConfirmSingle').checked,
   });
  }
  $('waConfirmSingle').checked=false;
  $('waSendResult').textContent=`Solicitação transmitida para ${entry.recipientMasked} (ID ${entry.messageIdRedacted||'n/d'}, sidecar ${entry.streamingSidecarBytes??'?'} B). Confirme fisicamente se o som tocou no aparelho receptor e registre abaixo.`;
  await loadWaHistory();
 }catch(e){
  evogoState.busy=false;
  $('waSendResult').textContent='Falha/incerteza na transmissão: '+e.message;
  await loadWaHistory();
 }finally{updateWaControls();}
};

function initStreams(){
 api('/api/evogo/status').then(st=>{evogoState={...evogoState,...st};if(st.configured)runEvoGoDiagnose(false);else updateWaControls();}).catch(()=>{});
 api('/api/whatsapp/status').then(st=>{waState=st;updateWaControls();}).catch(e=>{$('waConnMsg').textContent=e.message;});
 loadWaHistory();
 try{
  const waEs=new EventSource('/api/whatsapp/events');
  waEs.addEventListener('state',ev=>{try{waState=JSON.parse(ev.data);updateWaControls();}catch{}});
  const progEs=new EventSource('/api/progress');
  progEs.addEventListener('progress',ev=>{try{setProgressUI(JSON.parse(ev.data));}catch{}});
 }catch{}
}

api('/api/health').then(r=>{$('health').textContent=r.ok?'Motor FFmpeg disponível':'Instale FFmpeg e FFprobe';if(!r.ok)$('convert').disabled=true;}).catch(e=>$('health').textContent=e.message);
refresh().catch(e=>$('status').textContent=e.message);
initStreams();
