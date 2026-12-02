// WebGL adaptation of Shader Lab 3.1.0's luminance ASCII pass, from the supplied export (see README.md).
export const vertexShader = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`

export const analysisShader = `
uniform sampler2D image;
uniform vec2 grid, analysisSize, viewport, cursor;
uniform float blackPoint, whitePoint, hoverWhite, hoverRadius, hoverStrength;
varying vec2 vUv;
void main() {
  vec2 cell = floor(vec2(vUv.x, 1.0-vUv.y)*analysisSize);
  vec3 color = vec3(0.0);
  for(int y=0;y<3;y++) for(int x=0;x<3;x++) {
    vec2 p = (cell+(vec2(float(x),float(y))+0.5)/3.0)/grid;
    vec3 c = texture2D(image,vec2(p.x,1.0-p.y)).rgb;
    float influence = (1.0-smoothstep(hoverRadius*0.35,hoverRadius,length((p-cursor)*viewport)))*hoverStrength;
    float localWhite = mix(whitePoint,max(blackPoint+0.001,hoverWhite),influence);
    float lum = dot(c,vec3(0.2126,0.7152,0.0722));
    float remapped = max(blackPoint+(lum-blackPoint)*max(whitePoint-blackPoint,0.001)/max(localWhite-blackPoint,0.001),0.0);
    color += c * mix(1.0,remapped/max(lum,0.00001),step(0.000001,influence));
  }
  gl_FragColor=vec4(color/9.0,1.0);
}`

export const presentShader = `
uniform sampler2D image, atlas, analysis;
uniform vec2 grid, analysisSize, atlasSize, atlasPad, atlasInner, viewport, cursor;
uniform float cursorRadius, cursorFeather;
uniform float reveal, rampCount, boldness, cellHeight, pixelRatio, blackPoint, whitePoint, inverted, sourceColor, breakLevels, breakThreshold, rowWarp;
uniform vec3 background, tint;
varying vec2 vUv;
vec3 cellColor(vec2 cell) {
  vec2 p=clamp((cell+0.5)/analysisSize,0.0,1.0);
  return texture2D(analysis,vec2(p.x,1.0-p.y)).rgb;
}
float luma(vec3 c) { return dot(c,vec3(0.2126,0.7152,0.0722)); }
float signal(vec3 c) {
  float s=clamp((luma(c)-blackPoint)/max(whitePoint-blackPoint,0.001),0.0,1.0);
  return mix(s,1.0-s,inverted);
}
vec4 glyphAt(vec2 cell,vec2 p,out vec2 glyphId) {
  float span=1.0;
  for(int level=4;level>=1;level--) {
    if(float(level)>breakLevels) continue;
    float s=exp2(float(level)); vec2 origin=floor(cell/s)*s;
    float low=1e9; float high=-1e9;
    for(int y=0;y<2;y++) for(int x=0;x<2;x++) {
      float l=luma(cellColor(origin+(vec2(float(x),float(y))+0.5)*(s*0.5)));
      low=min(low,l); high=max(high,l);
    }
    if(high-low<=breakThreshold) { span=s; break; }
  }
  vec2 origin=floor(cell/span)*span;
  glyphId=origin;
  vec3 c=cellColor(origin+span*0.5-0.5);
  float s=signal(c);
  float index=floor(s*(rampCount-1.0)+0.5);
  vec2 local=(p*grid-origin-vec2((s-0.5)*rowWarp*span,0.0))/span;
  float inside=step(0.0,local.x)*step(local.x,1.0)*step(0.0,local.y)*step(local.y,1.0);
  vec2 tile=vec2(mod(index,atlasSize.x),floor(index/atlasSize.x));
  vec2 uv=(tile+atlasPad+clamp(local,0.0,1.0)*atlasInner)/atlasSize;
  float distance=(texture2D(atlas,uv).r-0.5)*8.0+boldness*2.0;
  float ink=smoothstep(-0.5,0.5,distance*cellHeight*span*pixelRatio/64.0)*inside;
  return vec4(c,ink);
}
void main() {
  vec4 original=texture2D(image,vUv);
  // Outside the model there is nothing: the page's dots show through.
  if(original.a<=0.0) { gl_FragColor=vec4(0.0); return; }
  vec2 p=vec2(vUv.x,1.0-vUv.y);
  vec2 cell=floor(p*grid);
  vec2 glyphId;
  vec4 best=glyphAt(cell,p,glyphId);
  if(rowWarp>0.0) {
    vec2 leftId, rightId;
    vec4 left=glyphAt(cell-vec2(1.0,0.0),p,leftId);
    vec4 right=glyphAt(cell+vec2(1.0,0.0),p,rightId);
    if(left.a>best.a) { best=left; glyphId=leftId; }
    if(right.a>best.a) { best=right; glyphId=rightId; }
  }
  vec3 ascii=mix(background,mix(tint*signal(best.rgb),best.rgb,sourceColor),best.a);
  float distanceToCursor=length((p-cursor)*viewport);
  float feather=min(cursorFeather,cursorRadius);
  float circle=feather<0.001 ? 1.0-step(cursorRadius,distanceToCursor)
    : 1.0-smoothstep(cursorRadius-feather,cursorRadius,distanceToCursor);
  float mask=circle*reveal;
  gl_FragColor=vec4(ascii,1.0);
  #include <colorspace_fragment>
  // Laid over the chrome already on the canvas: colour = ascii * coverage * mask + chrome * (1 - mask). See pass.ts.
  gl_FragColor=vec4(gl_FragColor.rgb*original.a*mask,mask);
}`
