import type { Clip } from "./model";
const frag = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 result;
uniform sampler2D tex;
uniform vec4 key;
uniform vec4 grade;
uniform vec2 edge;
uniform int style;
vec2 chroma(vec3 c){float y=dot(c,vec3(.299,.587,.114));return (c.br-y)*vec2(.564,.713);}
void main(){
 vec4 p=texture(tex,uv);vec3 c=p.rgb;
 if(key.a>=0.){
 float d=distance(chroma(c),chroma(key.rgb));
 float mask=smoothstep(key.a,key.a+max(.001,edge.x),d);
 p.a*=mask;
 if(key.g>key.b)c.g=mix(c.g,min(c.g,max(c.r,c.b)),edge.y*(1.-smoothstep(key.a,key.a+edge.x+.3,d)));
 else c.b=mix(c.b,min(c.b,max(c.r,c.g)),edge.y*(1.-smoothstep(key.a,key.a+edge.x+.3,d)));
 }
 c=((c*exp2(grade.x))-.5)*grade.z+.5+grade.w*vec3(.14,0.,-.14);
 float y=dot(c,vec3(.2126,.7152,.0722));
 c=mix(vec3(y),c,grade.y);
 if(style==1)c=vec3(y*1.2-.1);
 if(style==2)c*=vec3(1.14,1.01,.83);
 if(style==3)c=mix(vec3(.06,.12,.2),vec3(1.,.93,.76),y)*.65+c*.35;
 if(style==4)c=mix(vec3(.09,.15,.23),vec3(.98,.94,.85),step(.5+.23*sin(gl_FragCoord.x)*cos(gl_FragCoord.y),y));
 result=vec4(c,p.a);
}`;
function init() {
  const canvas = document.createElement("canvas"),
    gl = canvas.getContext("webgl2", {
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
  if (!gl) throw Error("WebGL 2 unavailable");
  const program = gl.createProgram()!;
  for (const [type, src] of [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
 out vec2 uv;
 void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0,1);}`,
    ],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? "Shader error");
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const loc = (n: string) => gl.getUniformLocation(program, n);
  return (
    el: HTMLImageElement | HTMLVideoElement,
    c: Clip,
    w: number,
    h: number,
  ) => {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
    gl.uniform4f(loc("grade"), c.exposure, c.saturation, c.contrast, c.warmth);
    const rgb = [1, 3, 5].map(
      (i) => parseInt(c.keyColor.slice(i, i + 2), 16) / 255,
    );
    gl.uniform4f(
      loc("key"),
      rgb[0],
      rgb[1],
      rgb[2],
      c.keying ? c.sensitivity : -1,
    );
    gl.uniform2f(loc("edge"), c.smooth, c.spill);
    gl.uniform1i(
      loc("style"),
      ["Natural", "Noir", "Warm", "Documentary", "Halftone"].indexOf(c.filter),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  };
}
let shader: ReturnType<typeof init>;
export function grade(
  el: HTMLImageElement | HTMLVideoElement,
  c: Clip,
  w: number,
  h: number,
) {
  if (
    !c.keying &&
    c.filter === "Natural" &&
    c.exposure === 0 &&
    c.contrast === 1 &&
    c.saturation === 1 &&
    !c.warmth
  )
    return el;
  shader ??= init();
  return shader(el, c, w, h);
}
