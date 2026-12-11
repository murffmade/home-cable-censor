export function createLoadingEffect(element,{setTimer=setTimeout,clearTimer=clearTimeout,delay=3000}={}){
  let timer=null,active=false;
  return function update(loading){
    if(!loading){active=false;if(timer!==null)clearTimer(timer);timer=null;element.classList.remove('is-loading');return;}
    if(active)return;
    active=true;
    timer=setTimer(()=>{timer=null;if(active&&!element.hidden)element.classList.add('is-loading');},delay);
  };
}
