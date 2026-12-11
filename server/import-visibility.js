export function publicImportState(state,sources){
 const hidden=sources.filter(s=>s.private===true);
 const privateName=text=>hidden.some(s=>text?.startsWith(s.name+' /')||text?.startsWith(s.name+':'));
 const privateUrl=url=>hidden.some(s=>url?.startsWith(`/media/@sources/${s.id}/`));
 return {...state,current:privateName(state.current)?'Importing private channel content…':state.current,failed:(state.failed||[]).filter(f=>!privateName(f.name)&&!privateUrl(f.url)),warnings:(state.warnings||[]).filter(w=>!privateName(w))};
}
