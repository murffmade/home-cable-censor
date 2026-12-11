import {writeFile} from 'node:fs/promises';
// Original instrumental: mellow electric-piano voicings, soft bass, and a light
// brushed rhythm. No recordings, samples, or third-party music are downloaded.
export function weatherMusic(seconds=120,rate=24000){
  const count=Math.round(seconds*rate),left=new Float32Array(count),right=new Float32Array(count);
  const chords=[[60,64,67,71,74],[57,60,64,67,71],[62,65,69,72,76],[55,59,62,64,69],[53,57,60,64,67],[52,55,59,62,66],[62,65,69,72,76],[55,59,62,65,69]];
  const frequency=note=>440*2**((note-69)/12);
  function note(start,midi,duration,gain,pan=0,bass=false){
    const begin=Math.floor(start*rate),frames=Math.ceil(duration*rate),omega=2*Math.PI*frequency(midi)/rate;
    for(let i=0;i<frames;i++){
      const t=i/rate,attack=Math.min(1,t/0.025),release=Math.min(1,(duration-t)/0.18),phase=omega*i;
      const tone=bass?Math.sin(phase)+0.16*Math.sin(phase*2):Math.sin(phase+0.8*Math.exp(-4*t)*Math.sin(phase*2))+0.16*Math.sin(phase*3);
      const value=tone*gain*attack*release*Math.exp(-(bass?1.5:1.1)*t),index=(begin+i)%count;
      left[index]+=value*(1-pan);right[index]+=value*(1+pan);
    }
  }
  let seed=23891;
  for(let bar=0;bar*3<seconds;bar++){
    const chord=chords[bar%chords.length],time=bar*3;
    chord.forEach((pitch,i)=>note(time+i*0.035,pitch,3.7,0.08,(i-2)*0.12));
    note(time,chord[0]-24,1.45,0.15,0,true);note(time+1.5,chord[0]-12,1.4,0.09,0,true);
    for(let beat=0;beat<4;beat++){
      note(time+beat*0.75+0.375,chord[(bar+beat)%chord.length]+12,0.9,0.022,beat%2?0.25:-0.25);
      const begin=Math.floor((time+beat*0.75)*rate);
      for(let i=0;i<rate*0.08;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=(seed/4294967296*2-1)*0.012*Math.exp(-i/rate*60),index=(begin+i)%count;left[index]+=noise;right[index]+=noise;}
    }
  }
  const wave=Buffer.alloc(44+count*4);wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(2,22);wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*4,28);wave.writeUInt16LE(4,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(count*4,40);
  const delayA=Math.floor(rate*0.17),delayB=Math.floor(rate*0.34);let peak=0;
  for(let i=0;i<count;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
  const gain=0.65/Math.max(peak,0.01);
  for(let i=0;i<count;i++){
    const a=(i-delayA+count)%count,b=(i-delayB+count)%count;
    const l=(left[i]+right[a]*0.15+left[b]*0.08)*gain,r=(right[i]+left[a]*0.15+right[b]*0.08)*gain;
    wave.writeInt16LE(Math.round(Math.max(-0.95,Math.min(0.95,l))*32767),44+i*4);wave.writeInt16LE(Math.round(Math.max(-0.95,Math.min(0.95,r))*32767),46+i*4);
  }
  return wave;
}
export async function writeWeatherMusic(file){await writeFile(file,weatherMusic());}
