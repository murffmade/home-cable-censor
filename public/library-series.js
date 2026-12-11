import {televisionSeries,episodeInfo,seriesEpisodes} from './tv-series.js';
export function channelTapeIds(channel,media){return new Set([...channel.playlist,...(channel.seriesSchedules||[]).flatMap(rule=>seriesEpisodes(rule,media).map(item=>item.id))]);}
export function episodeTitle(item){
  if(item.episodeTitle&&item.titleSource!=='manual')return item.episodeTitle;
  const title=item.title,match=/(?:\bS\d{1,2}[ ._-]*E\d{1,3}|\b\d{1,2}x\d{1,3})\b/i.exec(title);
  if(!match)return title;
  const suffix=title.slice(match.index+match[0].length).replace(/^[\s._–—-]+/,'').replace(/\b(?:480|720|1080|2160)p\b.*$/i,'').replace(/[._]/g,' ').replace(/[\s–—-]+$/,'').trim();
  return suffix||'Episode '+episodeInfo(item)?.episode;
}
export function setupLibrarySeries({getLibrary,selected,chooseChannel,scheduleSeries,paintSelection,refresh,editMovie,poster,length,el,button}){
  let active=null,season='all',limit=40,overviewScroll=0;
  function open(key){overviewScroll=window.scrollY;active=key;season='all';limit=40;refresh();document.getElementById('mediaList').scrollIntoView({block:'start'});}
  function artwork(series){const art=poster({posterUrl:series.posterUrl});if(!series.posterUrl){art.classList.add('library-series-cover');art.firstChild.textContent=series.name.split(/\s+/).slice(0,2).map(w=>w[0]).join('');let hue=0;for(const ch of series.name)hue=(hue*31+ch.charCodeAt(0))%360;art.style.setProperty('--series-hue',hue);art.append(el('small','TV COLLECTION'));}return art;}
  function group(){return televisionSeries(getLibrary().media).find(s=>s.key===active);}
  function scope(items){if(!active)return items;const ids=new Set(items.map(item=>item.id));return (group()?.episodes||[]).filter(e=>(season==='all'||e.season===Number(season))&&ids.has(e.item.id)).map(e=>e.item);}
  function render(list,items,kind){
    if(active&&!group())active=null;
    if(active){
      const series=group(),header=el('div',null,'library-series-header');
      header.append(button('← All series',()=>{active=null;season='all';refresh();window.scrollTo({top:overviewScroll});},'mm-back'));
      const top=el('div',null,'library-series-top'),art=artwork(series),copy=el('div');copy.append(el('span','TV SERIES','eyebrow'),el('h3',series.name),el('p',`${series.seasons.length} seasons · ${series.episodes.length} episodes`));top.append(art,copy);header.append(top);
      if(series.description)header.append(el('p',series.description,'library-series-description'));
      const actions=el('div',null,'library-series-actions');actions.append(button('Add entire series to channel',()=>chooseChannel(series.episodes.map(e=>e.item.id)),'primary'),button('Schedule series',()=>scheduleSeries(series,season==='all'?undefined:[Number(season)])));header.append(actions);
      const seasons=el('div',null,'manager-chips');for(const [value,name] of [['all','All seasons'],...series.seasons.map(s=>[String(s),s===0?'Specials':`Season ${s}`])]){const b=button(name,()=>{season=value;limit=40;refresh();});b.setAttribute('aria-pressed',season===value);seasons.append(b);}header.append(seasons);
      if(season!=='all'){const ids=series.episodes.filter(e=>e.season===Number(season)).map(e=>e.item.id);header.append(button(`Add ${season==='0'?'specials':'season '+season} to channel`,()=>chooseChannel(ids),'mm-show-more'));}
      const count=el('p',`${items.length} matching episode${items.length===1?'':'s'} · Season & episode order`,'hint');header.append(count);list.append(header);
      const ids=new Set(items.map(m=>m.id)),episodes=series.episodes.filter(e=>ids.has(e.item.id));
      const rows=el('div',null,'library-episodes');
      for(const entry of episodes.slice(0,limit)){
        const {item}=entry,row=el('article',null,'library-episode'),check=el('input');check.type='checkbox';check.checked=selected.has(item.id);check.setAttribute('aria-label',`Select ${item.title}`);check.onchange=()=>{check.checked?selected.add(item.id):selected.delete(item.id);paintSelection();};
        const checkbox=el('label',null,'library-episode-select');checkbox.append(check);const info=el('div',null,'library-episode-copy');
        info.append(el('small',`S${String(entry.season).padStart(2,'0')} · E${String(entry.episode).padStart(2,'0')} · ${length(item.duration)}${item.subtitleTracks?.length?' · CC':''}`),button(episodeTitle(item),()=>editMovie(item.id),'library-episode-title'));
        if(item.description)info.append(el('p',item.description,'library-episode-description'));
        const add=button('＋',()=>chooseChannel([item.id]),'library-episode-add');add.setAttribute('aria-label',`Add ${item.title} to channel`);row.append(checkbox,info,add);rows.append(row);
      }
      if(!episodes.length)rows.append(el('p','No episodes match your search or filters.','mm-empty-small'));
      list.append(rows);if(episodes.length>limit)list.append(button(`Show more episodes · ${episodes.length-limit} remaining`,()=>{limit+=40;refresh();},'mm-show-more'));
      return null;
    }
    if(!['all','series'].includes(kind))return items;
    const groups=televisionSeries(items),allGroups=televisionSeries(getLibrary().media);
    if(groups.length&&kind==='all')list.append(el('h3','TV series','library-shelf-heading'));
    for(const series of groups){
      const full=allGroups.find(s=>s.key===series.key),card=el('article',null,'mm-tape library-series-card');
      const art=button('',()=>open(series.key),'mm-art-button');art.setAttribute('aria-label',`Browse ${series.name}`);art.append(artwork(full));
      const info=el('div',null,'mm-tape-info');info.append(el('span','TV SERIES','eyebrow'),el('h3',full.name),el('p',`${full.seasons.length} seasons · ${full.episodes.length} episodes`));if(full.episodes.length!==series.episodes.length)info.append(el('small',`${series.episodes.length} matching episodes`));
      const actions=el('div',null,'mm-tape-actions');actions.append(button('Browse episodes',()=>open(series.key)),button('＋',()=>chooseChannel(full.episodes.map(e=>e.item.id))));actions.lastChild.setAttribute('aria-label',`Add ${full.name} series to channel`);card.append(art,info,actions);list.append(card);
    }
    const rest=items.filter(m=>!episodeInfo(m));if(rest.length&&groups.length)list.append(el('h3','Movies & other tapes','library-shelf-heading'));
    return kind==='series'?[]:rest;
  }
  return {scope,render,reset(){active=null;season='all';limit=40;}};
}
