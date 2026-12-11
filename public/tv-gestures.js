export function setupTVGestures({surface,stage,enabled,toggleControls,changeChannel}) {
  let gesture=null;
  const interactive=target=>target.closest('button,input,select,label,a,dialog,[role="button"],.tv-guide');
  surface.addEventListener('pointerdown',event=>{
    if(gesture){gesture=null;return;}
    if(!enabled()||!event.isPrimary||event.button!==0||interactive(event.target))return;
    const transform=new DOMMatrixReadOnly(getComputedStyle(stage).transform);
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,time:event.timeStamp,inverse:transform.inverse()};
    surface.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  surface.addEventListener('pointerup',event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    const start=gesture;gesture=null;
    if(surface.hasPointerCapture(event.pointerId))surface.releasePointerCapture(event.pointerId);
    if(!enabled())return;
    const dx=event.clientX-start.x,dy=event.clientY-start.y,elapsed=event.timeStamp-start.time;
    // Interpret "up" relative to the picture, including our rotated fallback.
    const x=start.inverse.a*dx+start.inverse.c*dy,y=start.inverse.b*dx+start.inverse.d*dy;
    if(Math.abs(y)>=55&&Math.abs(y)>Math.abs(x)*1.35&&elapsed<=900)changeChannel(y<0?1:-1);
    else if(Math.hypot(dx,dy)<=10&&elapsed<=500)toggleControls();
    event.preventDefault();
  });
  for(const name of ['pointercancel','lostpointercapture'])surface.addEventListener(name,()=>gesture=null);
}
