export const videoFormats = new Map([
  ['.mp4','mp4'],['.m4v','mp4'],['.mov','mov'],['.mkv','mkv'],['.avi','avi'],['.vob','vob'],['.webm','webm'],['.wmv','wmv'],['.mpg','mpeg'],['.mpeg','mpeg'],['.m2v','mpeg'],['.ts','ts'],['.m2ts','ts'],['.mts','ts'],['.flv','flv'],['.ogv','ogv'],['.3gp','3gp'],['.3g2','3gp'],['.m3u8','hls']
]);
export const supportedFormats = [...new Set(videoFormats.values())];
export const fileFormat = name => videoFormats.get(/\.[^.\/\\]+$/.exec(name.toLowerCase())?.[0]);
export const isVideoFile = name => !!fileFormat(name);
export const isDvdMenu = name => /^(VIDEO_TS|VTS_\d{2}_0)\.VOB$/i.test(name);
