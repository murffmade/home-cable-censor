export function setupFloatingPlayer({player,handle,isFloating}){
  let drag=null,position=null,suppressClick=false;
  function bounds(){
    const viewport=window.visualViewport,box=player.getBoundingClientRect();
    const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
    let bottom=top+(viewport?.height||innerHeight)-8;
    for(const item of document.querySelectorAll('header nav,#managerSelection')){
      const rect=item.getBoundingClientRect();
      if(rect.height&&getComputedStyle(item).position==='fixed'&&rect.top>top)bottom=Math.min(bottom,rect.top-8);
    }
    return {left:left+8,top:top+8,right:Math.max(left+8,left+(viewport?.width||innerWidth)-box.width-8),bottom:Math.max(top+8,bottom-box.height)};
  }
  function place(x,y){
    const limit=bounds();position={x:Math.max(limit.left,Math.min(limit.right,x)),y:Math.max(limit.top,Math.min(limit.bottom,y))};
    player.style.setProperty('--mini-left',`${position.x}px`);player.style.setProperty('--mini-top',`${position.y}px`);player.dataset.miniPositioned='true';
  }
  function fit(){if(position&&isFloating())place(position.x,position.y);}
  handle.addEventListener('pointerdown',event=>{
    if(!isFloating()||!event.isPrimary||event.button!==0)return;
    const box=player.getBoundingClientRect();suppressClick=false;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:box.left,top:box.top,moved:false};
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const x=event.clientX-drag.x,y=event.clientY-drag.y;
    if(!drag.moved&&Math.hypot(x,y)<7)return;
    drag.moved=true;player.classList.add('mini-dragging');place(drag.left+x,drag.top+y);event.preventDefault();
  });
  function finish(event){
    if(!drag||drag.id!==event.pointerId)return;
    suppressClick=drag.moved;drag=null;player.classList.remove('mini-dragging');
    if(handle.hasPointerCapture(event.pointerId))handle.releasePointerCapture(event.pointerId);
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(name,finish);
  handle.addEventListener('click',event=>{if(suppressClick&&event.detail!==0){suppressClick=false;event.preventDefault();event.stopImmediatePropagation();}},true);
  window.addEventListener('resize',fit);window.visualViewport?.addEventListener('resize',fit);window.visualViewport?.addEventListener('scroll',fit);
  new MutationObserver(fit).observe(document.body,{attributes:true,attributeFilter:['class']});
  new ResizeObserver(fit).observe(player);
}
