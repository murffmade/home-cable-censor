export function setupPictureInPicture({video,buttons,report,onEnter,onAutoFailure}){
  let wasActive=false;
  let automaticPending=false;
  const standalone=()=>globalThis.navigator?.standalone===true||globalThis.matchMedia?.('(display-mode: standalone)')?.matches===true;
  function explainFailure(error){
    if(standalone()){
      report('iPhone Home Screen mode is blocking Picture in Picture. Open this address directly in Safari to try PiP: '+globalThis.location?.origin);
    }else if(error?.name==='NotAllowedError'){
      report('Your browser requires a tap to start Picture in Picture. Keep this page open, play the channel, then tap PiP.');
    }else{
      report('This browser could not start Picture in Picture. Try this address directly in Safari. The draggable player still works inside Home Cable.');
    }
  }
  const active=()=>document.pictureInPictureElement===video||video.webkitPresentationMode==='picture-in-picture';
  function appleSupported(){try{return typeof video.webkitSetPresentationMode==='function'&&video.webkitSupportsPresentationMode?.('picture-in-picture');}catch{return false;}}
  const supported=()=>appleSupported()||!!(document.pictureInPictureEnabled&&video.requestPictureInPicture);
  function update(){
    const showing=active();document.body.classList.toggle('pip-active',showing);
    const entered=showing&&!wasActive;wasActive=showing;if(entered)onEnter?.();
    for(const button of buttons){button.hidden=!supported();button.disabled=video.readyState<2;button.setAttribute('aria-pressed',String(showing));button.title=showing?'Return video to Home Cable':'Keep watching outside Home Cable';}
  }
  async function exit(){
    if(document.pictureInPictureElement===video)await document.exitPictureInPicture();
    else if(video.webkitPresentationMode==='picture-in-picture')video.webkitSetPresentationMode('inline');
    update();
  }
  async function toggle(){
    try{
      if(active()){await exit();return;}
      if(video.readyState<2)throw Error('Start a channel before using Picture in Picture.');
      if(appleSupported())video.webkitSetPresentationMode('picture-in-picture');
      else if(supported())await video.requestPictureInPicture();
      else throw Error('Picture in Picture is unavailable in this browser. Try opening Home Cable in Safari.');
      update();
    }catch(error){explainFailure(error);update();}
  }
  // This is a hint to supporting browsers, not permission to override iOS.
  if('autoPictureInPicture' in video)video.autoPictureInPicture=true;
  async function autoEnter(){
    if(active()||automaticPending||video.paused||video.ended||video.readyState<2||!supported())return;
    automaticPending=true;
    try{
      if(appleSupported())video.webkitSetPresentationMode('picture-in-picture');
      else await video.requestPictureInPicture();
      update();
      if(!active())onAutoFailure?.();
    }catch{onAutoFailure?.();} // A manual tap remains available if automatic entry is denied.
    finally{automaticPending=false;}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)void autoEnter();});
  for(const button of buttons)button.onclick=toggle;
  for(const event of ['loadedmetadata','loadeddata','canplay','playing','emptied','leavepictureinpicture','webkitpresentationmodechanged'])video.addEventListener(event,update);
  video.addEventListener('enterpictureinpicture',update);
  update();return {active,exit,autoEnter,pending:()=>automaticPending};
}
