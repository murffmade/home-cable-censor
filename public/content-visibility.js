export const sharedMedia=media=>media.filter(item=>item.private!==true);
export const channelMedia=(channel,media)=>channel?.adult===true?media:sharedMedia(media);
export const sharedCatalog=library=>({...library,media:sharedMedia(library.media),channels:library.channels.filter(c=>c.adult!==true)});
