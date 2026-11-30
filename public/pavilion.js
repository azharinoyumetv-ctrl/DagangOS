// Depth is measured relative to the front elevation. Glazing recedes behind the
// two facade piers and floor slabs. At the establishing pose every vertex maps
// to the corresponding pixel of the photograph.
function facadeRenderer(canvas, photo) {
  const gl = canvas.getContext('webgl', {alpha:false, depth:false, powerPreference:'low-power'});
  if (!gl) return null;
  const program = gl.createProgram();
  const stages = [[gl.VERTEX_SHADER, `
    attribute vec2 uv;
    uniform vec3 camera;
    varying vec2 texel;
    float band(float x, float a, float b) {
      return smoothstep(a-.01,a+.01,x)*(1.-smoothstep(b-.01,b+.01,x));
    }
    void main() {
      float glass = (band(uv.x,.105,.374)+band(uv.x,.63,.88)) *
        (band(uv.y,.395,.525)+band(uv.y,.562,.65)+band(uv.y,.685,.89));
      float depth = 1.+glass*.075;
      vec2 pos = (uv-.5)*vec2(2.,-2.)*depth;
      float distance = depth-camera.z;
      gl_Position = vec4(pos+camera.xy,0.,distance);
      texel=uv;
    }`],[gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec2 texel;
    uniform sampler2D facade;
    void main(){gl_FragColor=texture2D(facade,texel);}`]];
  for (const [type,source] of stages) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const grid = [];
  for (let y=0; y<40; y++) {
    for (let x=0; x<80; x++) {
      for (const [dx,dy] of [[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]) grid.push((x+dx)/80,(y+dy)/40);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(grid),gl.STATIC_DRAW);
  const uv = gl.getAttribLocation(program,'uv');
  gl.enableVertexAttribArray(uv);
  gl.vertexAttribPointer(uv,2,gl.FLOAT,false,0,0);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,photo);
  const camera = gl.getUniformLocation(program,'camera');
  return (scale,x,y) => {
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.uniform3f(camera,2*x/scale,-2*y/scale,1-1/scale);
    gl.drawArrays(gl.TRIANGLES,0,grid.length/2);
  };
}

const destinations = [
  null,
  {x:.24, y:.79, alt:'Kasir Geraina POS di toko berwarna hijau.'},
  {x:.76, y:.79, alt:'Koki menyiapkan pesanan di dapur DapurOS.'},
  {x:.75, y:.465, alt:'Studio DagangOS Web di lantai atas.'},
];
const smooth = value => {
  const t = Math.max(0,Math.min(1,value));
  return t*t*(3-2*t);
};

export async function mountPavilion(stage) {
  const overview = stage.querySelector('[data-overview]');
  const poster = overview.querySelector('img');
  const canvas = overview.querySelector('canvas');
  const shots = [overview,...stage.querySelectorAll('[data-room]')];
  const controls = stage.querySelector('.scene-controls');
  const choices = [...controls.querySelectorAll('[data-view]')];
  const toggle = controls.querySelector('.motion-switch');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const loads = [];
  let render, travel, timer, frame, lastFrame;
  let current=0, desired=0, paused=false, visible=false, selectWhilePaused=false;
  let pose={scale:1,x:0,y:0};
  stage.dataset.settledView='0';

  function paint() {
    const {scale,x,y}=pose;
    if (render) render(scale,x,y);
    else poster.style.transform='translate('+x*100+'%,'+y*100+'%) scale('+scale+')';
  }
  function resetCamera() {
    pose={scale:1,x:0,y:0};
    paint();
  }
  function resize() {
    if (!render) return;
    const ratio=Math.min(devicePixelRatio || 1,3);
    canvas.width=Math.max(1,Math.round(stage.clientWidth*ratio));
    canvas.height=Math.max(1,Math.round(stage.clientHeight*ratio));
    paint();
  }
  async function prepareFacade() {
    try {
      await poster.decode();
      render=facadeRenderer(canvas,poster);
      if (render) resize();
    } catch { render=null; }
    canvas.hidden=!render;
    poster.hidden=Boolean(render);
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',poster.alt);
    canvas.removeAttribute('aria-hidden');
    stage.classList.toggle('uses-canvas',Boolean(render));
  }
  function loadRoom(index) {
    if (loads[index]) return loads[index];
    const shot=shots[index], image=new Image();
    image.width=1672; image.height=941;
    image.alt=destinations[index].alt;
    image.sizes=poster.sizes;
    const base='/assets/atelier/'+shot.dataset.room;
    image.srcset=base+'-800.webp 800w, '+base+'.webp 1672w';
    image.src=base+'.webp';
    shot.querySelector('.scene-surface').prepend(image);
    loads[index]=image.decode().catch(error=>{
      loads[index]=null;
      image.remove();
      throw error;
    });
    return loads[index];
  }
  function display(index) {
    travel=null;
    selectWhilePaused=false;
    current=index;
    stage.dataset.settledView=String(index);
    shots.forEach((shot,i)=>{
      shot.hidden=i!==index;
      shot.style.removeProperty('clip-path');
    });
    if (!index) resetCamera();
  }
  function drawTravel() {
    const {room,entering,progress}=travel;
    const t=entering ? progress : 1-progress;
    const move=smooth(t/.77);
    const {x,y}=destinations[room];
    const scale=1+.54*move;
    const offsetX=(.5-x)*.78*move, offsetY=(.5-y)*.78*move;
    pose={scale,x:offsetX,y:offsetY};
    paint();
    // Open the view from the window's projected position. The interior stays
    // opaque and decoded throughout the handoff in both directions.
    const windowX=.5+(x-.5)*scale+offsetX;
    const windowY=.5+(y-.5)*scale+offsetY;
    const closed=1-smooth((t-.53)/.47);
    const inset=[windowY,1-windowX,1-windowY,windowX].map(v=>(v*closed*100).toFixed(3)+'%');
    shots[room].style.clipPath='inset('+inset.join(' ')+')';
  }
  function playing() {return visible && !document.hidden && !paused && !reduced.matches;}
  function tick(now) {
    frame=0;
    const dt=lastFrame ? Math.min(now-lastFrame,100) : 0;
    lastFrame=now;
    travel.progress=Math.min(1,travel.progress+dt/(travel.entering?1800:1250));
    drawTravel();
    if (travel.progress<1) frame=requestAnimationFrame(tick);
    else {
      display(travel.entering ? travel.room : 0);
      sync();
    }
  }
  async function approach() {
    const target=desired;
    if (target) {
      try { await loadRoom(target); }
      catch { if (target===desired) select(current); return; }
    }
    if (target!==desired || current===target || travel) return;
    if (paused && !selectWhilePaused && !reduced.matches) return;
    if (reduced.matches || selectWhilePaused) {
      display(target); sync(); return;
    }
    const room=current || target;
    travel={room,entering:current===0,progress:0};
    overview.hidden=false;
    shots[room].hidden=false;
    drawTravel();
    sync();
  }
  function sync() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame=0; lastFrame=0;
    if (travel && reduced.matches) display(travel.entering ? travel.room : 0);
    if (travel) {
      if (playing()) frame=requestAnimationFrame(tick);
    } else if (current!==desired) {
      void approach();
    } else if (playing()) {
      timer=setTimeout(()=>select((current+1)%shots.length),current ? 5200 : 4600);
    }
  }
  function select(index) {
    desired=index;
    choices.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    if (travel && paused) display(current);
    selectWhilePaused=paused;
    sync();
  }
  function buttons() {
    const name=paused ? 'Lanjutkan animasi' : 'Jeda animasi';
    toggle.setAttribute('aria-label',name);toggle.title=name;
    toggle.dataset.paused=String(paused);
    toggle.hidden=reduced.matches;
  }
  choices.forEach((button,i)=>button.addEventListener('click',()=>select(i)));
  toggle.addEventListener('click',()=>{paused=!paused;selectWhilePaused=false;buttons();sync();});
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    render=null; canvas.hidden=true; poster.hidden=false;
    stage.classList.remove('uses-canvas'); paint();
  });
  canvas.addEventListener('webglcontextrestored',prepareFacade);
  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();}).observe(stage);
  document.addEventListener('visibilitychange',sync);
  reduced.addEventListener('change',()=>{buttons();sync();});
  controls.hidden=false; buttons();
  await prepareFacade();
}
